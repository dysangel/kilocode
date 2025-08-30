# MashAttention Stateful Protocol Design

## Overview

MashAttention uses a stateful client-server protocol that maintains persistent KV cache across requests using session IDs. Unlike traditional stateless LLM APIs that require sending the entire context with every request, MashAttention only sends what has changed.

## Core Principles

1. **Session-based state management** - Each conversation has a persistent session ID
2. **Incremental updates** - Only send new/changed content after initial setup
3. **Efficient caching** - System prompts, files, and context are cached as shards
4. **Smart synchronization** - Client tracks what server already has in KV cache

## Protocol Flow

### 1. Initial Session Creation

When no session exists, client sends **only relevant context** (not full history):

```json
{
	"session_id": null, // Server will generate
	"request_type": "initial",
	"system_prompt": "Full system prompt text...",
	"task_context": {
		"current_goal": "Implement user authentication",
		"subtask": "Add password validation",
		"relevant_context": "User requested OAuth2 integration"
	},
	"messages": [
		// Only recent messages with IDs
		{ "id": 41, "role": "user", "content": "Add input validation" },
		{ "id": 42, "role": "assistant", "content": "I'll add validation..." },
		{ "id": 43, "role": "user", "content": "Now add password strength check" }
	],
	"message_range": {
		"first_id": 41, // First message ID in this request
		"last_id": 43, // Last message ID in this request
		"total_count": 44, // Total messages in conversation (0-indexed)
		"window_size": 10 // How many we're sending
	},
	"context_files": [
		// Only currently relevant files
		{ "path": "/src/auth.py", "content": "..." }
	],
	"metadata": {
		"mode": "code",
		"task_id": "task_123"
	}
}
```

Server response:

```json
{
	"session_id": "sess_abc123",
	"last_synced_message_id": 43, // Server confirms what it has
	"shards_created": {
		"system": "shard_sys_xyz",
		"files": {
			"/path/to/file": "shard_file_123"
		}
	},
	"tokens_cached": 15000,
	"ready": true
}
```

### 2. Incremental Message Updates

For subsequent requests in the same session:

```json
{
	"session_id": "sess_abc123",
	"request_type": "incremental",
	"last_synced_id": 43, // What server confirmed it has
	"messages": [{ "id": 44, "role": "user", "content": "New user message" }],
	"metadata": {
		"task_id": "task_123"
	}
}
```

Server confirms:

```json
{
	"last_synced_message_id": 44,
	"tokens_generated": 523,
	"ready": true
}
```

### 3. State Updates

When system prompt or context changes:

```json
{
	"session_id": "sess_abc123",
	"request_type": "update",
	"updates": {
		"system_prompt": "Updated system prompt...", // Optional
		"add_files": [
			// Optional
			{ "path": "/new/file", "content": "..." }
		],
		"remove_files": ["/old/file"], // Optional
		"mode": "debug" // Optional
	}
}
```

### 4. Continue Generation

To continue an interrupted generation:

```json
{
	"session_id": "sess_abc123",
	"request_type": "continue",
	"max_tokens": 4096
}
```

## Request Management

### Single Active Request Policy

**Core Rule**: Only ONE request can be active at a time. This prevents:

- Race conditions
- Out-of-order message processing
- Conflicting state updates
- Duplicate message sends

### Implementation:

```typescript
class RequestManager {
	private activeRequest: Promise<void> | null = null
	private isProcessing: boolean = false
	private pendingMessage: string | null = null

	async sendMessage(content: string): Promise<void> {
		if (this.isProcessing) {
			// Update pending message instead of queueing
			this.pendingMessage = content
			console.log("Request in progress. Message updated locally.")
			return
		}

		this.isProcessing = true
		try {
			await this.sendToServer(content)
		} finally {
			this.isProcessing = false

			// Send pending message if exists
			if (this.pendingMessage) {
				const msg = this.pendingMessage
				this.pendingMessage = null
				await this.sendMessage(msg)
			}
		}
	}
}
```

### Message Editing Before Send

If user types multiple messages while waiting for response:

- **Don't queue** - This creates confusion
- **Don't block** - This frustrates users
- **Do update** - Replace pending message with latest

Example flow:

1. User sends: "Write a function"
2. Server processing...
3. User types: "Write a class instead"
4. System updates pending message
5. When server responds, send the updated message

## Client-Side State Tracking

The client maintains:

```typescript
interface ClientSessionState {
	sessionId: string
	lastMessageIndex: number
	systemPromptHash: string // To detect changes
	contextFiles: Map<
		string,
		{
			shardId: string
			contentHash: string // To detect file changes
		}
	>
	serverTokenCount: number // Track server's KV cache size
	mode: string
}
```

## Server-Side State Management

The server maintains:

```python
class ServerSessionState:
    session_id: str
    kv_cache: KVCache           # The actual cached tensors
    shards: Dict[str, Shard]    # All loaded shards
    message_count: int          # Number of messages in cache
    token_count: int            # Total tokens in cache
    sliding_window: SlidingWindow
    last_activity: datetime
```

## Sliding Window Strategy

### Window Size Selection

- **Default**: 10-15 most recent messages
- **Complex tasks**: Up to 20 messages
- **Simple queries**: 5-10 messages
- **Always include**: System prompt + task context

### What to Include in Initial Request

```typescript
function prepareInitialRequest(messages: Message[], taskInfo: TaskInfo) {
	const WINDOW_SIZE = 10

	return {
		// Core context (always send)
		system_prompt: getSystemPrompt(),
		task_context: {
			current_goal: taskInfo.goal,
			subtask: taskInfo.currentSubtask,
			relevant_context: extractRelevantContext(taskInfo),
		},

		// Sliding window (never send full history)
		sliding_window: messages.slice(-WINDOW_SIZE),

		// Active files only
		context_files: getActiveFiles(),

		// Metadata for debugging
		metadata: {
			window_size: WINDOW_SIZE,
			total_messages: messages.length,
			dropped_messages: Math.max(0, messages.length - WINDOW_SIZE),
		},
	}
}
```

### Benefits of Window-First Approach

1. **Prevents broken pipes** - No massive initial requests
2. **Faster startup** - Less data to process initially
3. **Lower memory** - Server doesn't need huge initial allocation
4. **Better relevance** - Focus on recent context

## Optimization Strategies

### 1. System Prompt Deduplication

- Hash system prompts
- Reuse existing shard if hash matches
- Share system prompt shards across sessions

### 2. Smart Message Batching

- Track message boundaries in KV cache
- Only send messages after last cached index
- Support partial message updates

### 3. File Content Caching

- Create shards for frequently used files
- Track file modifications via hash
- Lazy-load file contents only when needed

### 4. Sliding Window Management

```
Initial: [System][Message1][Message2][Message3][Message4][Message5]
After window slides: [System][Message3][Message4][Message5][Message6]
                      ^^^^^^^  ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                      Retained  Active window
```

## Request Examples

### First request in new conversation:

```typescript
{
  session_id: null,
  request_type: "initial",
  system_prompt: "You are a helpful assistant...",
  task_context: {
    current_goal: getCurrentTaskGoal(),
    subtask: getCurrentSubtask(),
    relevant_context: getRelevantContext()
  },
  sliding_window: messages.slice(-10), // Last 10 messages only
  context_files: getCurrentlyRelevantFiles(),
  max_tokens: 4096,
  temperature: 0.7,
  metadata: {
    window_size: 10,
    total_messages: messages.length
  }
}
```

### Follow-up request:

```typescript
{
  session_id: "sess_abc123",
  request_type: "incremental",
  new_messages: [
    {role: "user", content: "Write a function to..."}
  ],
  message_index: 1,
  max_tokens: 4096
}
```

### Adding context file:

```typescript
{
  session_id: "sess_abc123",
  request_type: "update",
  updates: {
    add_files: [
      {path: "src/main.py", content: "def main():..."}
    ]
  }
}
```

## Error Handling

### Session Not Found

If server doesn't recognize session_id, client should:

1. Log warning
2. Resend as "initial" request with full context
3. Update local session_id with response

### Token Limit Exceeded

Server responds with:

```json
{
	"error": "token_limit_exceeded",
	"current_tokens": 30000,
	"max_tokens": 32768,
	"suggested_action": "truncate_history"
}
```

Client should:

1. Remove oldest messages (keeping system prompt)
2. Resend with truncated history

### State Mismatch

If client's message_index doesn't match server:

```json
{
	"error": "state_mismatch",
	"expected_index": 5,
	"received_index": 7,
	"suggested_action": "resync"
}
```

Client should resend full message history.

## Implementation Phases

### Phase 1: Basic Stateful Communication ✅

- [x] Session creation
- [x] Full context sending
- [ ] Session reuse detection

### Phase 2: Incremental Updates 🚧

- [ ] Track message indices
- [ ] Send only new messages
- [ ] Handle continue generation

### Phase 3: Advanced State Management 📋

- [ ] System prompt deduplication
- [ ] File shard management
- [ ] Mode switching optimization
- [ ] Sliding window coordination

### Phase 4: Production Optimizations 📋

- [ ] Compression for large contexts
- [ ] Batch message updates
- [ ] Predictive shard loading
- [ ] Session cleanup/expiry

## Benefits Over Stateless APIs

| Aspect             | Stateless (Current LLMs)           | Stateful (MashAttention)     |
| ------------------ | ---------------------------------- | ---------------------------- |
| Initial Request    | Full history (60-200KB)            | Sliding window only (5-10KB) |
| Follow-up Requests | Full context every time            | Only new messages (0.5-2KB)  |
| Data Transfer      | O(n²) - Full context every request | O(1) - Constant window size  |
| Token Processing   | Reprocess entire context           | Reuse cached KV values       |
| Latency            | High - Full processing             | Low - Incremental only       |
| Memory Usage       | Wasteful - Repeated allocation     | Efficient - Persistent cache |
| Broken Pipe Risk   | High with long conversations       | Low - bounded request size   |

## Coordination Points

### Client Responsibilities:

1. Track what's been sent to server
2. Detect changes in system prompt/files
3. Manage session lifecycle
4. Handle error recovery

### Server Responsibilities:

1. Maintain KV cache per session
2. Manage sliding window
3. Deduplicate shards
4. Report cache status to client

## Testing Strategy

1. **Unit Tests**

    - Session creation
    - Incremental updates
    - State tracking

2. **Integration Tests**

    - Full conversation flow
    - Error recovery
    - Session expiry

3. **Performance Tests**
    - Bandwidth reduction measurement
    - Latency improvement validation
    - Memory usage comparison

## Next Steps

1. **Immediate**: Implement basic session reuse detection
2. **Next Sprint**: Add incremental message sending
3. **Future**: Implement shard deduplication and advanced caching

## Open Questions

1. Should we implement client-side compression for large contexts?
2. How should we handle session expiry/cleanup?
3. Should system prompts be versioned for better caching?
4. How to handle mode switches efficiently?
5. Should we implement predictive shard loading?

---

_This document is a living specification and will be updated as implementation progresses._
