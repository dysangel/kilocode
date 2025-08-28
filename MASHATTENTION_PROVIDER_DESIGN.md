# MashAttention Provider Design

## Overview

MashAttention integrates as a transparent acceleration layer that works with ANY existing provider (LM Studio, Ollama, OpenAI, etc.) by detecting MashAttention support at the configured endpoint and automatically enabling KV cache management when available.

## Key Design Principle

**No new UI needed** - MashAttention automatically detects and enables itself when:

1. User configures any local provider (LM Studio, Ollama, etc.)
2. That provider's endpoint also has MashAttention running (port 8888 by default)
3. The system transparently routes through MashAttention for acceleration

## Architecture

### Provider Detection Flow

```
User configures LM Studio at localhost:1234
                ↓
System checks localhost:8888/health (MashAttention)
                ↓
If available: Route through MashAttention → localhost:1234
If not: Direct to localhost:1234
```

### Implementation Approach

#### 1. Provider Wrapper Pattern

Instead of creating a new provider, we enhance existing providers:

```typescript
// src/api/providers/with-mashattention.ts
export function withMashAttention<T extends BaseProvider>(
	Provider: new (...args: any[]) => T,
	options: ApiHandlerOptions,
): T {
	// Check if MashAttention is available
	const mashAttentionUrl = detectMashAttentionUrl(options)

	if (mashAttentionUrl) {
		// Return MashAttention-enhanced provider
		return new MashAttentionWrapper(Provider, options, mashAttentionUrl)
	}

	// Return original provider
	return new Provider(options)
}
```

#### 2. Automatic Detection

```typescript
// src/services/mashattention/detector.ts
async function detectMashAttentionUrl(options: ApiHandlerOptions): Promise<string | null> {
	// Extract base URL from provider config
	const baseUrl = extractBaseUrl(options)

	// Try common MashAttention ports
	const candidates = [
		`${baseUrl}:8888`, // Default MashAttention port
		`${baseUrl}:8889`, // Alternative port
		`http://localhost:8888`, // Fallback to localhost
	]

	for (const url of candidates) {
		try {
			const response = await fetch(`${url}/health`, {
				timeout: 100, // Fast timeout for detection
			})
			if (response.ok) {
				const data = await response.json()
				if (data.status === "healthy" && data.master_sink) {
					return url
				}
			}
		} catch {
			// Continue checking other candidates
		}
	}

	return null
}
```

#### 3. MashAttention Wrapper

```typescript
// src/api/providers/mashattention-wrapper.ts
class MashAttentionWrapper<T extends BaseProvider> extends BaseProvider {
	private baseProvider: T
	private mashClient: MashAttentionClient
	private sessionId?: string
	private shardCache: Map<string, string> = new Map()

	constructor(ProviderClass: new (...args: any[]) => T, options: ApiHandlerOptions, mashUrl: string) {
		super()
		this.baseProvider = new ProviderClass(options)
		this.mashClient = new MashAttentionClient(mashUrl)
		this.initializeSession()
	}

	async *createMessage(
		systemPrompt: string,
		messages: MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): ApiStream {
		// Ensure system prompt is cached as shard
		await this.ensureSystemShard(systemPrompt)

		// Ensure file context is cached
		await this.ensureFileShards(metadata?.fileContext)

		// Generate through MashAttention
		const stream = await this.mashClient.generate({
			session_id: this.sessionId,
			prompt: messages[messages.length - 1].content,
			stream: true,
		})

		yield* this.transformStream(stream)
	}

	private async ensureSystemShard(prompt: string) {
		const hash = hashContent(prompt)
		if (!this.shardCache.has(hash)) {
			const response = await this.mashClient.createShard({
				name: "system_prompt",
				category: "system",
				content: prompt,
			})
			this.shardCache.set(hash, response.id)
			await this.mashClient.mashShards(this.sessionId, {
				add: [response.id],
			})
		}
	}
}
```

### Provider Integration Points

#### LM Studio

```typescript
// src/api/providers/lm-studio.ts
export class LmStudioHandler extends BaseProvider {
	constructor(options: ApiHandlerOptions) {
		super()
		// Wrap with MashAttention if available
		return withMashAttention(LmStudioHandler, options)
	}
}
```

#### Ollama

```typescript
// src/api/providers/ollama.ts
export class OllamaHandler extends BaseProvider {
	constructor(options: ApiHandlerOptions) {
		super()
		// Wrap with MashAttention if available
		return withMashAttention(OllamaHandler, options)
	}
}
```

## Configuration

### Automatic Configuration

No user configuration needed! MashAttention auto-detects based on:

1. **Same Host Detection**: If LM Studio is at `localhost:1234`, check `localhost:8888`
2. **Network Detection**: If LM Studio is at `192.168.1.100:1234`, check `192.168.1.100:8888`
3. **Docker Detection**: Check common Docker hostnames

### Advanced Configuration (Optional)

For power users, add to settings:

```json
{
	"mashattention.autoDetect": true, // Default: true
	"mashattention.port": 8888, // Default: 8888
	"mashattention.enabled": true // Master switch
}
```

## User Experience

### Scenario 1: User with LM Studio + MashAttention

1. User installs MashAttention alongside LM Studio
2. User configures LM Studio in MashCode as usual
3. MashCode automatically detects MashAttention
4. All requests transparently accelerated
5. User notices instant mode switching

### Scenario 2: User with only LM Studio

1. User configures LM Studio in MashCode
2. MashCode checks for MashAttention (not found)
3. Works normally through LM Studio
4. No change in user experience

### Scenario 3: MashAttention installed later

1. User already using LM Studio
2. User installs MashAttention later
3. Next request automatically detects it
4. Seamlessly starts using acceleration

## Status Indication

### Minimal UI Addition

Add small indicator to existing provider status:

```
Provider: LM Studio (localhost:1234) [⚡ Accelerated]
                                      └─ Only shown when MashAttention active
```

### Debug Information

In verbose/debug mode, show:

- Cache hits/misses
- Shard count
- Switch timing
- Memory usage

## Implementation Phases

### Phase 1: Detection & Wrapper (Day 1-2)

- Implement detection logic
- Create provider wrapper base class
- Test with LM Studio

### Phase 2: Automatic Shard Management (Day 3-4)

- System prompt caching
- File context caching
- Mode shard management
- Session lifecycle

### Phase 3: Provider Integration (Day 5-6)

- Integrate with LM Studio
- Integrate with Ollama
- Integrate with OpenAI-compatible providers

### Phase 4: Polish (Day 7)

- Performance metrics
- Error handling
- Fallback scenarios
- Testing

## Benefits

1. **Zero Configuration**: Works automatically when available
2. **Provider Agnostic**: Works with ANY provider
3. **Transparent**: No changes to existing workflows
4. **Graceful Degradation**: Falls back seamlessly
5. **No UI Changes**: Uses existing provider configuration

## Technical Details

### Shard Management Strategy

```typescript
interface ShardManager {
	// Automatic shard creation
	ensureShard(content: string, category: ShardCategory): Promise<string>

	// Intelligent caching
	getCachedShardId(content: string): string | null

	// Mode management
	switchMode(newMode: string): Promise<void>

	// File management
	includeFile(path: string, content: string): Promise<void>
	excludeFile(path: string): Promise<void>

	// Session management
	resetSession(): Promise<void>
}
```

### Performance Optimizations

1. **Lazy Initialization**: Only connect to MashAttention on first request
2. **Connection Pooling**: Reuse HTTP connections
3. **Parallel Shard Creation**: Create multiple shards concurrently
4. **Background Processing**: Pre-cache shards during idle time

## Error Handling

### Fallback Strategy

```typescript
async function executeWithFallback(mashOperation: () => Promise<T>, fallbackOperation: () => Promise<T>): Promise<T> {
	try {
		return await mashOperation()
	} catch (error) {
		console.debug("[MashAttention] Falling back to direct provider", error)
		return await fallbackOperation()
	}
}
```

### Connection Failures

- Retry with exponential backoff (max 3 attempts)
- Fall back to direct provider after failures
- Re-attempt detection every 5 minutes

## Testing Strategy

### Unit Tests

- Detection logic with mock servers
- Wrapper functionality
- Shard management
- Fallback scenarios

### Integration Tests

- Real LM Studio + MashAttention
- Network failure scenarios
- Performance benchmarks
- Mode switching tests

## Future Enhancements

1. **Multi-Provider Support**: Route different requests to different providers
2. **Smart Routing**: Choose provider based on query type
3. **Distributed Caching**: Share shards across team
4. **Analytics**: Track acceleration metrics
5. **Predictive Caching**: Pre-cache based on usage patterns

## Summary

MashAttention becomes an invisible acceleration layer that:

- Requires NO configuration
- Works with ANY provider
- Detects and enables automatically
- Falls back gracefully
- Provides massive performance gains

The user continues using their preferred provider (LM Studio, Ollama, etc.) exactly as before, but with instant context switching when MashAttention is available.
