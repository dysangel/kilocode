# MashAttention Integration Plan for MashCode

## Overview

This document outlines the integration plan for adding MashAttention KV cache management to MashCode (fork of KiloCode), enabling instant context switching through server-side pre-processed memory shards.

## Core Principle

The client treats the Shard Manager as an infinite, intelligent cache. All memory management, eviction policies, and optimization happens server-side.

## Architecture Overview

### Current MashCode Structure

```
/mashcode/
├── src/
│   ├── api/providers/          # AI provider implementations
│   ├── services/               # Service layer components
│   ├── core/                   # Core business logic
│   ├── integrations/           # Various integrations
│   └── shared/                 # Shared utilities
```

### MashAttention Integration Points

```
/mashcode/src/
├── services/mashattention/     # NEW: MashAttention service layer
│   ├── MashAttentionClient.ts  # Simple HTTP client for Shard Manager
│   ├── MashAttentionService.ts # High-level service operations
│   └── types.ts                # TypeScript definitions
│
├── api/providers/
│   └── mashattention.ts        # NEW: MashAttention provider
│
└── core/kilocode/
    └── MashIntegrationAdapter.ts # NEW: Integration adapter
```

## Implementation Plan (Dependency Ordered)

### Phase 1: Foundation Layer (Days 1-3)

#### 1.1 TypeScript Type Definitions

**File:** `/mashcode/src/services/mashattention/types.ts`
**Dependencies:** None
**Tasks:**

- Define Shard Manager API types
- Define session management interfaces
- Define mash operation types

#### 1.2 Simple HTTP Client

**File:** `/mashcode/src/services/mashattention/MashAttentionClient.ts`
**Dependencies:** types.ts
**Responsibilities:**

```typescript
class MashAttentionClient {
	// Health & Status
	checkHealth(): Promise<HealthStatus>

	// Session operations
	createSession(config: SessionCreateRequest): Promise<SessionResponse>
	getSessionStatus(sessionId: string): Promise<SessionStatus>
	deleteSession(sessionId: string): Promise<void>

	// Shard operations
	createShard(request: ShardCreateRequest): Promise<ShardResponse>
	listShards(filters?: ShardFilters): Promise<ShardList>
	getShard(shardId: string): Promise<ShardDetails>
	mashShards(sessionId: string, ops: MashOperation): Promise<MashResponse>

	// Generation
	generate(request: GenerateRequest): Promise<GenerateResponse | ReadableStream>
}
```

#### 1.3 Service Layer

**File:** `/mashcode/src/services/mashattention/MashAttentionService.ts`
**Dependencies:** MashAttentionClient.ts
**Responsibilities:**

```typescript
class MashAttentionService {
	// High-level operations
	switchMode(mode: string): Promise<void>
	includeFile(path: string, content: string): Promise<void>
	excludeFile(path: string): Promise<void>
	resetConversation(): Promise<void>

	// State tracking (client-side only)
	private currentSession: string
	private activeShards: Map<string, string> // path -> shardId
	private modeShards: Map<string, string> // mode -> shardId
}
```

### Phase 2: Provider Integration (Days 4-5)

#### 2.1 MashAttention Provider

**File:** `/mashcode/src/api/providers/mashattention.ts`
**Dependencies:** Service layer
**Tasks:**

- Extend BaseProvider class
- Implement SingleCompletionHandler interface
- Route requests to Shard Manager
- Handle streaming responses

#### 2.2 Provider Registration

**Files to modify:**

- `/mashcode/src/api/providers/index.ts`
- `/mashcode/src/api/providers/constants.ts`
  **Tasks:**
- Register MashAttention provider
- Add to provider list

### Phase 3: Core Integration (Days 6-8)

#### 3.1 Integration Adapter

**File:** `/mashcode/src/core/kilocode/MashIntegrationAdapter.ts`
**Dependencies:** Provider and service layers
**Responsibilities:**

```typescript
class MashIntegrationAdapter {
	// Intercept operations
	onModeSwitch(mode: string): void
	onFileInclude(path: string, content: string): void
	onFileExclude(path: string): void
	onConversationReset(): void

	// Routing
	shouldUseMashAttention(): boolean
	getFallbackProvider(): Provider
}
```

#### 3.2 Hook into Existing Code

**Files to modify:**

- `/mashcode/src/core/kilocode.ts` - Add adapter hooks
- `/mashcode/src/api/index.ts` - Add routing logic
  **Tasks:**
- Detect MashAttention availability
- Route appropriate requests
- Maintain fallback path

### Phase 4: Automatic Operation (Days 9-10)

#### 4.1 Auto-Processing

**Integration points:**

- Mode switching: Auto-create shard on first use
- File inclusion: Auto-create shard on first include
- Conversation: Auto-manage session lifecycle

#### 4.2 Transparent Fallback

**Behavior:**

- If Shard Manager unavailable: Use traditional provider
- If shard creation fails: Continue without caching
- If session expires: Create new session automatically

### Phase 5: Configuration (Days 11-12)

#### 5.1 Settings Schema

```typescript
"mashattention.enabled": {
    type: "boolean",
    default: true,
    description: "Enable MashAttention acceleration"
},
"mashattention.serverUrl": {
    type: "string",
    default: "http://localhost:8888",
    description: "Shard Manager server URL"
},
"mashattention.fallbackProvider": {
    type: "string",
    default: "anthropic",
    description: "Provider to use when MashAttention unavailable"
}
```

### Phase 6: Testing (Days 13-15)

#### 6.1 Unit Tests

**Directory:** `/mashcode/src/services/mashattention/__tests__/`

- Client connection tests
- Service operation tests
- Provider integration tests

#### 6.2 Integration Tests

- End-to-end workflows
- Fallback scenarios
- Performance benchmarks

## Implementation Order

### Week 1: Core Implementation

1. **Day 1-2:** Types and HTTP client
2. **Day 3:** Service layer
3. **Day 4-5:** Provider implementation
4. **Day 6:** Integration adapter

### Week 2: Integration & Polish

1. **Day 7-8:** Hook into existing code
2. **Day 9-10:** Automatic operation
3. **Day 11:** Configuration
4. **Day 12-13:** Testing
5. **Day 14-15:** Bug fixes and optimization

## API Design (Actual Endpoints from Shard Manager)

### Client → Server Operations

#### 1. Session Management

```typescript
// Create session with optional base shards
POST /sessions/create
{
    "name": "coding_session",
    "project_id": "my_project",
    "context_id": "user_123",
    "base_shards": ["shard_78e7742362af", "shard_46a1297b5f06"],
    "window_size": 16384,
    "auto_reset": false
}
Response: {
    "session_id": "sess_4045deba6d9b",
    "active_shards": [...],
    "total_context_tokens": 36
}

// Get session status
GET /sessions/{session_id}/status

// Delete session
DELETE /sessions/{session_id}
```

#### 2. Shard Operations

```typescript
// Create shard (automatically deduplicates)
POST /shards/create
{
    "name": "main.py",
    "category": "file",  // system, file, goal, task, scratchpad, error
    "content": "file contents here",
    "project_id": "my_project",
    "metadata": {
        "path": "/src/main.py",
        "language": "python"
    }
}
Response: {
    "id": "shard_78e7742362af",  // Deterministic based on content
    "status": "created" | "exists",
    "tokens": 245
}

// List shards (with filters)
GET /shards/list?category=system&project_id=my_project

// Get shard details
GET /shards/{shard_id}

// Mash shards into session (instant context switch)
POST /sessions/{session_id}/mash
{
    "add": ["shard_review_mode123"],
    "remove": ["shard_coding_mode456"]
}
```

#### 3. Generation

```typescript
// Generate text with session context
POST /generate
{
    "session_id": "sess_4045deba6d9b",
    "prompt": "user message",
    "max_tokens": 100,
    "temperature": 0.7,
    "stream": true
}
Response: Server-sent events stream or JSON
```

#### 4. Health Check

```typescript
// Check service status
GET /health
Response: {
    "status": "healthy",
    "model": "../../glm-model",
    "master_sink": {...}
}
```

## Key API Insights

### Automatic Deduplication

- Shards are automatically deduplicated based on content hash
- Same content always produces same shard ID (deterministic)
- Server returns `status: "exists"` if shard already cached

### Shard Categories

- `system`: System prompts and modes
- `file`: Source code and documents
- `goal`: High-level objectives
- `task`: Specific tasks
- `scratchpad`: Working memory
- `error`: Error context

### Instant Mashing

- Mash operations are instant (<100ms)
- Only rearrange pointers, no reprocessing
- Can add and remove multiple shards atomically

## Key Simplifications

### What the Client Does

- Creates sessions
- Creates shards (fire-and-forget)
- Mashes shards into sessions
- Sends completion requests
- Tracks active shard IDs locally

### What the Client Doesn't Do

- ❌ Memory management
- ❌ Cache eviction
- ❌ Shard validation
- ❌ Performance optimization
- ❌ Duplicate detection

### What the Server Handles

- ✅ All memory management
- ✅ Deduplication (same content = same shard)
- ✅ Cache eviction policies
- ✅ Optimization strategies
- ✅ Model-specific adaptations

## Success Criteria

### Performance

- Mode switching: <50ms
- File switching: <50ms
- Zero token re-processing

### Reliability

- Automatic fallback to traditional provider
- No errors on server unavailability
- Seamless recovery

### User Experience

- Completely invisible operation
- Zero configuration required
- No behavioral changes

## Risk Mitigation

### Server Unavailable

- Automatic detection on startup
- Fallback to configured provider
- Periodic retry in background

### Network Issues

- Simple timeout handling
- No complex retry logic (server handles state)
- Clean fallback path

## Testing Strategy

### Mock Server Tests

- Test all client operations
- Simulate server failures
- Validate fallback behavior

### Integration Tests

- Real server connection
- End-to-end workflows
- Performance validation

## Future Enhancements

### V2 Considerations

- Batch shard creation
- Predictive pre-caching hints
- Usage analytics to server

### V3 Possibilities

- Shared team shards
- Cross-project cache
- Cloud sync

## Implementation Notes

### Stateless Client Design

The client maintains minimal state:

- Current session ID
- Map of active resources to shard IDs
- Server availability status

All intelligence lives on the server.

### Fire-and-Forget Shard Creation

When including a file:

1. Send content to server
2. Get shard ID back
3. Mash into session
4. Continue immediately

No waiting for processing, no progress tracking.

### Automatic Everything

- Mode not cached? Create shard automatically
- File not cached? Create shard automatically
- Session expired? Create new one automatically
- Server down? Use fallback automatically

## Summary

This plan focuses on a simple, stateless client that treats the Shard Manager as an infinite, intelligent cache. The client's job is merely to:

1. Send content to be cached
2. Tell the server what to include in context
3. Get completions

All complexity lives server-side, making the client integration clean, maintainable, and robust.
