# MashAttention Client Update Guide

## Important: Use OpenAI-Compatible Endpoint

The MashAttention server now **only** provides an OpenAI-compatible endpoint at `/v1/chat/completions`. The legacy `/generate` endpoint has been removed.

## Required Changes

### 1. Update Endpoint URL

```typescript
// OLD - No longer works
const url = "http://localhost:8888/generate"

// NEW - Use this
const url = "http://localhost:8888/v1/chat/completions"
```

### 2. Use OpenAI Request Format

```typescript
// Request format
const request = {
	model: "glm-4.5-air", // Optional, server uses configured model
	messages: [
		{ role: "system", content: "You are a helpful assistant" },
		{ role: "user", content: "Hello!" },
		// Send complete conversation history
	],
	max_tokens: 512,
	stream: true, // Recommended for real-time responses

	// Optional MashAttention extensions:
	session_id: sessionId, // Continue existing session
	create_session: true, // Create session if needed
	system_prompt: "Custom prompt", // For new sessions
}
```

### 3. Handle OpenAI Streaming Format

```typescript
async function handleStream(response: Response) {
	const reader = response.body.getReader()
	const decoder = new TextDecoder()

	while (true) {
		const { done, value } = await reader.read()
		if (done) break

		const chunk = decoder.decode(value)
		const lines = chunk.split("\n")

		for (const line of lines) {
			if (line.startsWith("data: ")) {
				const data = line.slice(6)

				// Check for completion
				if (data === "[DONE]") {
					return
				}

				try {
					const json = JSON.parse(data)

					// Extract content from OpenAI format
					const content = json.choices[0]?.delta?.content
					if (content) {
						// Process the content chunk
						console.log(content)
					}

					// Check for session_id in first chunk
					if (json.session_id) {
						sessionId = json.session_id
					}
				} catch (e) {
					// Skip invalid JSON
				}
			}
		}
	}
}
```

### 4. Complete Implementation Example

```typescript
class MashAttentionClient {
	private baseUrl = "http://localhost:8888"
	private sessionId?: string

	async chat(
		messages: Array<{ role: string; content: string }>,
		options: {
			systemPrompt?: string
			maxTokens?: number
			stream?: boolean
		} = {},
	) {
		const request: any = {
			model: "glm-4.5-air",
			messages: messages,
			max_tokens: options.maxTokens || 512,
			stream: options.stream !== false, // Default to streaming
		}

		// Handle session management
		if (this.sessionId) {
			request.session_id = this.sessionId
		} else if (options.systemPrompt) {
			request.create_session = true
			request.system_prompt = options.systemPrompt
		}

		const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(request),
		})

		if (!response.ok) {
			throw new Error(`Request failed: ${response.status}`)
		}

		if (request.stream) {
			return this.handleStream(response)
		} else {
			const json = await response.json()

			// Store session ID if returned
			if (json.session_id) {
				this.sessionId = json.session_id
			}

			return json.choices[0].message.content
		}
	}

	private async handleStream(response: Response): Promise<string> {
		const reader = response.body!.getReader()
		const decoder = new TextDecoder()
		let fullContent = ""

		while (true) {
			const { done, value } = await reader.read()
			if (done) break

			const chunk = decoder.decode(value)
			const lines = chunk.split("\n")

			for (const line of lines) {
				if (line.startsWith("data: ")) {
					const data = line.slice(6)

					if (data === "[DONE]") {
						return fullContent
					}

					try {
						const json = JSON.parse(data)

						// Store session ID from first chunk
						if (json.session_id && !this.sessionId) {
							this.sessionId = json.session_id
						}

						// Extract and accumulate content
						const content = json.choices[0]?.delta?.content
						if (content) {
							fullContent += content
							// Optionally emit content for real-time display
							this.onChunk?.(content)
						}
					} catch (e) {
						// Skip invalid JSON
					}
				}
			}
		}

		return fullContent
	}

	// Optional callback for streaming chunks
	onChunk?: (chunk: string) => void
}
```

## Key Differences from Legacy API

### Removed Features

- ❌ `request_type` field - No longer needed
- ❌ `last_synced_id` - Server handles all state
- ❌ `prompt` field - Use `messages` array
- ❌ `/generate` endpoint - Use `/v1/chat/completions`

### New Features

- ✅ OpenAI-compatible format
- ✅ Standard streaming format
- ✅ Automatic session management
- ✅ Works with OpenAI client libraries

## Using with OpenAI SDK

The endpoint is compatible with the OpenAI SDK:

```typescript
import OpenAI from "openai"

const client = new OpenAI({
	baseURL: "http://localhost:8888/v1",
	apiKey: "not-needed", // API key not required
})

const response = await client.chat.completions.create({
	model: "glm-4.5-air",
	messages: [{ role: "user", content: "Hello!" }],
	stream: true,
})

for await (const chunk of response) {
	process.stdout.write(chunk.choices[0]?.delta?.content || "")
}
```

## Error Handling

```typescript
try {
	const response = await fetch(`${baseUrl}/v1/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(request),
	})

	if (!response.ok) {
		const error = await response.json()
		console.error("API Error:", error)
		throw new Error(error.detail || `HTTP ${response.status}`)
	}

	// Process response...
} catch (error) {
	console.error("Request failed:", error)
}
```

## Testing the New Endpoint

```bash
# Quick test
curl -X POST http://localhost:8888/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "glm-4.5-air",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": true
  }'
```

## Migration Checklist

- [ ] Update endpoint URL to `/v1/chat/completions`
- [ ] Convert requests to OpenAI format
- [ ] Update response parsing for OpenAI format
- [ ] Remove all legacy fields (`request_type`, `last_synced_id`, etc.)
- [ ] Test streaming with new format
- [ ] Handle session_id from response if using sessions
