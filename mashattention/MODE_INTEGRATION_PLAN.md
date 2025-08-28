# MashAttention Mode Integration Plan

## Overview

Integration of MashAttention KV cache management into Kilo Code's mode system, enabling instant context switching through modular shard composition instead of maintaining separate KV cache slots.

## Core Architecture Principles

1. **Shared MasterSink** - All modes share the same 2-4 token attention sink ("System:")
2. **Mode-Specific System Shards** - Each mode gets a pre-computed system prompt shard
3. **Sliding Window (MashCache)** - Recent conversation with efficient rolling buffer
4. **Dynamic Shard Composition** - Add/remove shards based on context needs

## Mode-Specific Shard Configurations

### 1. Architect Mode

- **Purpose**: Planning, design, and strategy
- **System Shard**: Role definition + planning instructions + todo list management
- **Context Shards**:
    - `project_structure` - Project layout overview
    - `existing_architecture` - Current system design docs
    - `todo_list` - Active planning items
    - `requirements_docs` - Relevant documentation

### 2. Code Mode

- **Purpose**: Writing, modifying, and refactoring code
- **System Shard**: Role definition + code patterns + conventions
- **Context Shards**:
    - `current_file` - File being edited
    - `related_files` - Imports/dependencies
    - `project_conventions` - Code style rules
    - `recent_edits` - Last N edits for consistency

### 3. Debug Mode

- **Purpose**: Troubleshooting and fixing issues
- **System Shard**: Role definition + debugging strategies + diagnostic approach
- **Context Shards**:
    - `error_context` - Stack traces, logs
    - `suspect_files` - Files in error path
    - `recent_changes` - Git diff context
    - `debug_history` - Previous debug attempts

### 4. Ask Mode

- **Purpose**: Answering questions and explaining concepts
- **System Shard**: Role definition + explanation style
- **Context Shards**:
    - `question_context` - Related code/docs
    - `knowledge_base` - Relevant documentation
    - `previous_answers` - Conversation continuity

### 5. Orchestrator Mode

- **Purpose**: Coordinating complex multi-step tasks
- **System Shard**: Role definition + delegation rules + workflow management
- **Context Shards**:
    - `active_subtasks` - Current task states
    - `mode_capabilities` - What each mode can do
    - `workflow_state` - Overall progress
    - `task_dependencies` - Task relationships

## Implementation Architecture

### Core Components

```typescript
interface MashAttentionConfig {
	baseUrl: string
	maxWindowTokens: number
	archiveThreshold: number
}

interface ModeShard {
	shardId: string
	category: ShardCategory
	mode: string
	tokenCount: number
}

interface ModeContext {
	systemShard: ModeShard
	contextShards: ModeShard[]
	windowSize: number
}
```

### MashAttentionModeManager

Primary class responsible for mode switching and shard management:

```typescript
class MashAttentionModeManager {
	private currentMode: string
	private sessionId: string
	private shardManager: MashAttentionClient
	private modeShards: Map<string, ModeShard>

	// Core operations
	async switchMode(newMode: string): Promise<void>
	async updateContextShards(mode: string): Promise<void>
	async getOrCreateModeShard(mode: string): Promise<string>
	private getRequiredShardsForMode(mode: string): string[]
}
```

### SlidingWindowManager

Manages the conversation window with automatic archival:

```typescript
class SlidingWindowManager {
	private maxTokens: number
	private buffer: Message[]

	async addMessage(message: Message): Promise<void>
	private calculateTokens(): number
	private shouldArchive(message: Message): boolean
	private createArchiveShard(message: Message): Promise<void>
}
```

## Mode Switching Flow

1. **Pre-switch Analysis**

    - Identify current active shards
    - Determine which shards to keep/remove
    - Check token budget

2. **Shard Swapping**

    - Remove old mode's system shard
    - Add new mode's system shard
    - Update context shards based on new mode requirements

3. **Context Preservation**
    - Keep shared context (project files, recent edits)
    - Archive important conversation segments
    - Maintain continuity across switches

## Integration Points

### 1. Mode Switch Handler

```typescript
// In webviewMessageHandler.ts
case "switchMode": {
  const modeManager = getMashAttentionModeManager()
  await modeManager.switchMode(message.mode)
  // Update UI state
  await provider.postStateToWebview()
}
```

### 2. Message Processing

```typescript
// Before sending to API
async function preprocessWithMashAttention(message: Message) {
	const windowManager = getSlidingWindowManager()
	await windowManager.addMessage(message)

	// Get optimized context from MashAttention
	const context = await mashAttentionManager.getContext()
	return context
}
```

### 3. Context Updates

```typescript
// On file changes, error events, etc.
async function updateModeContext(event: ContextEvent) {
	const modeManager = getMashAttentionModeManager()
	await modeManager.updateContextShards(currentMode)
}
```

## Performance Optimizations

1. **Shard Caching**

    - Pre-compute mode system shards on startup
    - Cache frequently used context shards
    - Lazy-load rarely used shards

2. **Token Budget Management**

    - Track token usage per shard
    - Automatic trimming when approaching limits
    - Priority-based shard retention

3. **Parallel Operations**
    - Batch shard operations
    - Async shard creation/deletion
    - Background archival process

## Benefits Over Traditional Approaches

| Traditional KV Cache Slots              | MashAttention Shards              |
| --------------------------------------- | --------------------------------- |
| Duplicate entire cache per mode         | Share common context across modes |
| Slow mode switching (full re-encoding)  | Instant switching (shard swap)    |
| Memory intensive (N modes × cache size) | Memory efficient (shared shards)  |
| Fixed context per slot                  | Dynamic context composition       |
| No context preservation                 | Automatic archival and retrieval  |

## Implementation Phases

### Phase 1: Core Infrastructure (Week 1)

- [ ] Create MashAttentionModeManager class
- [ ] Implement basic shard creation for each mode
- [ ] Add session management

### Phase 2: Mode Integration (Week 2)

- [ ] Wire up mode switching with shard swapping
- [ ] Implement context shard management
- [ ] Add sliding window manager

### Phase 3: Optimization (Week 3)

- [ ] Add shard caching layer
- [ ] Implement token budget management
- [ ] Add parallel shard operations

### Phase 4: Testing & Refinement (Week 4)

- [ ] Test mode transitions
- [ ] Measure performance improvements
- [ ] Fine-tune shard compositions

## Success Metrics

1. **Mode Switch Time**: < 100ms (vs 20+ seconds traditional)
2. **Memory Usage**: 50-70% reduction vs separate slots
3. **Context Relevance**: 90%+ relevant tokens in active context
4. **Token Efficiency**: < 10% wasted tokens in sliding window

## Future Enhancements

1. **Smart Shard Composition**

    - ML-based shard relevance scoring
    - Automatic shard suggestion based on task
    - Cross-mode shard sharing optimization

2. **Linear Attention Support**

    - Adapt shard system for linear attention models
    - Test with 1M+ token contexts
    - Optimize for streaming generation

3. **Multi-Session Management**
    - Parallel conversation support
    - Shard sharing across sessions
    - Global knowledge base shards

## Conclusion

This architecture leverages MashAttention's modular KV cache composition to create a flexible, efficient mode system that scales to large contexts while maintaining instant switching capabilities. By treating attention as composable blocks rather than monolithic caches, we achieve both performance and flexibility that traditional approaches cannot match.
