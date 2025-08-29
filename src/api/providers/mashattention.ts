import { Anthropic } from "@anthropic-ai/sdk"
import { ApiStream, ApiStreamChunk } from "../transform/stream"
import { ApiHandler, ApiHandlerCreateMessageMetadata } from ".."
import { ModelInfo } from "@roo-code/types"
import { MashAttentionClient } from "../../services/mashattention/MashAttentionClient"
import { getMashAttentionModeManager } from "../../services/mashattention/MashAttentionModeManager"
import { GenerateRequest } from "../../services/mashattention/types"
import { BaseProvider } from "./base-provider"
import { ApiHandlerOptions } from "../../shared/api"
import axios from "axios"

/**
 * MashAttention Provider
 * Routes requests through the MashAttention server for KV cache optimization
 * Fails loudly if server is not available - no silent fallbacks
 */
export class MashAttentionHandler extends BaseProvider implements ApiHandler {
	private client: MashAttentionClient
	private baseUrl: string
	private modelId: string
	private modelInfo: ModelInfo
	private options: ApiHandlerOptions
	private serverHealthy: boolean = false

	constructor(options: ApiHandlerOptions) {
		super()
		this.options = options

		// Use configured baseUrl or default to localhost
		this.baseUrl = options.mashattentionBaseUrl || "http://localhost:8888"
		console.log(`[MashAttention] Initializing with baseUrl: ${this.baseUrl}`)

		// Initialize client
		this.client = new MashAttentionClient({
			baseUrl: this.baseUrl,
			debug: true,
		})

		// Set model info - we'll get the actual model from the server
		this.modelId = options.apiModelId || "mashattention"
		this.modelInfo = {
			maxTokens: 16384,
			contextWindow: 32768,
			supportsPromptCache: true,
			inputPrice: 0,
			outputPrice: 0,
			description: "MashAttention KV Cache Manager",
		}

		// Check server health immediately
		this.checkServerHealth()
	}

	private async checkServerHealth(): Promise<void> {
		try {
			console.log(`[MashAttention] Checking server health at ${this.baseUrl}/health`)
			const health = await this.client.checkHealth()
			this.serverHealthy = health.status === "healthy"

			if (this.serverHealthy) {
				console.log(`[MashAttention] ✅ Server healthy! Model: ${health.model}`)
			} else {
				console.error(`[MashAttention] ❌ Server unhealthy: ${health.status}`)
			}
		} catch (error) {
			this.serverHealthy = false
			console.error("[MashAttention] ❌ Server not reachable:", error)
		}
	}

	createMessage(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): ApiStream {
		console.log(`[MashAttention] createMessage called with:`)
		console.log(`  - System prompt length: ${systemPrompt.length}`)
		console.log(`  - Messages count: ${messages.length}`)
		console.log(`  - Metadata:`, metadata)

		return this.streamResponse(systemPrompt, messages, metadata)
	}

	private async *streamResponse(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): AsyncGenerator<ApiStreamChunk> {
		console.log(`[MashAttention] Starting stream response...`)

		// FAIL LOUDLY if server is not available
		if (!this.serverHealthy) {
			console.log(`[MashAttention] Server not healthy, rechecking...`)
			// Re-check once in case server just started
			await this.checkServerHealth()
			if (!this.serverHealthy) {
				console.error(`[MashAttention] Server still not healthy, failing loudly`)
				yield {
					type: "error",
					error: "MASHATTENTION_SERVER_UNAVAILABLE",
					message: `❌ MashAttention server is not running!\n\nPlease start the server:\n1. Navigate to the MashAttention directory\n2. Run: python mashattention/server/shard_manager.py\n3. Wait for "Server ready" message\n4. Try again\n\nServer URL: ${this.baseUrl}`,
				}
				return
			}
		}

		try {
			// Get or initialize the session
			const manager = getMashAttentionModeManager()
			let sessionId = manager.getSessionId()
			console.log(`[MashAttention] Current session ID: ${sessionId || "none"}`)

			if (!sessionId) {
				console.log(`[MashAttention] No session, initializing...`)
				// Initialize session if not already done
				const initialized = await manager.initialize()
				if (!initialized) {
					console.error(`[MashAttention] Failed to initialize session`)
					yield {
						type: "error",
						error: "MASHATTENTION_INIT_FAILED",
						message: `❌ Failed to initialize MashAttention session!\n\nThe server is running but session creation failed.\nCheck the server logs for errors.`,
					}
					return
				}
				sessionId = manager.getSessionId()
				console.log(`[MashAttention] Session initialized: ${sessionId}`)
			}

			// Handle mode switching if metadata includes mode
			if (metadata?.mode && metadata.mode !== manager.getCurrentMode()) {
				console.log(`[MashAttention] Switching mode from ${manager.getCurrentMode()} to ${metadata.mode}`)
				await manager.switchMode(metadata.mode)
			}

			// Build the generate request
			const request = this.buildGenerateRequest(systemPrompt, messages, metadata, sessionId!)
			console.log(`[MashAttention] Generate request:`, {
				session_id: request.session_id,
				prompt_length: request.prompt.length,
				max_tokens: request.max_tokens,
				temperature: request.temperature,
				stream: request.stream,
			})

			// Log first 500 chars of prompt for debugging
			console.log(`[MashAttention] Prompt preview: ${request.prompt.substring(0, 500)}...`)

			// Make the streaming request
			const url = `${this.baseUrl}/generate`
			console.log(`[MashAttention] POSTing to ${url}`)

			const response = await axios.post(url, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				// Don't timeout on long generations
				timeout: 0,
			})

			console.log(`[MashAttention] Got response stream, processing...`)

			let inputTokens = 0
			let outputTokens = 0
			let buffer = ""
			let totalChunks = 0
			let textChunks = 0

			// Process the stream
			for await (const chunk of response.data) {
				const chunkStr = chunk.toString()
				buffer += chunkStr
				totalChunks++

				// Process complete lines
				const lines = buffer.split("\n")
				buffer = lines.pop() || "" // Keep incomplete line in buffer

				for (const line of lines) {
					if (!line.trim()) continue

					// Log raw line for debugging
					if (totalChunks <= 5 || line.includes("error")) {
						console.log(`[MashAttention] Raw line: ${line.substring(0, 200)}`)
					}

					// Parse SSE format
					if (line.startsWith("data: ")) {
						const dataStr = line.slice(6)

						// Check for [DONE] signal
						if (dataStr === "[DONE]") {
							console.log(`[MashAttention] Received [DONE] signal`)
							break
						}

						try {
							const data = JSON.parse(dataStr)

							// Log the parsed data structure
							if (textChunks === 0) {
								console.log(`[MashAttention] First parsed data:`, data)
							}

							// Handle different event types from the server
							if (data.text !== undefined) {
								textChunks++
								if (textChunks <= 3) {
									console.log(`[MashAttention] Text chunk ${textChunks}: "${data.text}"`)
								}

								yield {
									type: "text",
									text: data.text,
								}
								outputTokens += data.tokens || 0
							}

							if (data.error) {
								console.error(`[MashAttention] Server error:`, data)
								yield {
									type: "error",
									error: data.error,
									message: data.message || "Generation error",
								}
							}

							if (data.usage) {
								console.log(`[MashAttention] Usage data:`, data.usage)
								inputTokens = data.usage.input_tokens || inputTokens
								outputTokens = data.usage.output_tokens || outputTokens
							}
						} catch (e) {
							console.error(`[MashAttention] Failed to parse JSON: ${e}`)
							console.error(`[MashAttention] Raw data: ${dataStr.substring(0, 500)}`)
						}
					} else if (line.startsWith("event:")) {
						// Log SSE events
						console.log(`[MashAttention] SSE event: ${line}`)
					}
				}
			}

			console.log(`[MashAttention] Stream complete. Total chunks: ${totalChunks}, Text chunks: ${textChunks}`)

			// Send final usage stats
			if (inputTokens > 0 || outputTokens > 0) {
				console.log(`[MashAttention] Sending usage: input=${inputTokens}, output=${outputTokens}`)
				yield {
					type: "usage",
					inputTokens,
					outputTokens,
				}
			} else {
				console.warn(`[MashAttention] No usage data received`)
			}

			// If we got no text chunks at all, that's a problem
			if (textChunks === 0) {
				console.error(`[MashAttention] ⚠️ No text chunks received from server!`)
				yield {
					type: "error",
					error: "NO_RESPONSE",
					message: "The server returned no text response. Check server logs for errors.",
				}
			}
		} catch (error) {
			console.error("[MashAttention] Stream error:", error)

			// Check if this is a connection error
			if (axios.isAxiosError(error)) {
				console.error(`[MashAttention] Axios error details:`, {
					code: error.code,
					message: error.message,
					response: error.response?.data,
					status: error.response?.status,
				})

				if (error.code === "ECONNREFUSED") {
					yield {
						type: "error",
						error: "MASHATTENTION_CONNECTION_FAILED",
						message: `❌ Cannot connect to MashAttention server!\n\nThe server appears to be down.\nPlease start it with: python mashattention/server/shard_manager.py`,
					}
				} else if (error.response) {
					// Server returned an error response
					yield {
						type: "error",
						error: `HTTP_${error.response.status}`,
						message: `Server error: ${error.response.statusText}\n${JSON.stringify(error.response.data)}`,
					}
				} else {
					yield {
						type: "error",
						error: error.code || "UNKNOWN",
						message: error.message,
					}
				}
			} else {
				yield {
					type: "error",
					error: error instanceof Error ? error.message : String(error),
					message: "MashAttention request failed",
				}
			}
		}
	}

	private buildGenerateRequest(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata: ApiHandlerCreateMessageMetadata | undefined,
		sessionId: string,
	): GenerateRequest {
		// Combine system prompt with messages
		const prompt = this.buildFullPrompt(systemPrompt, messages)

		return {
			session_id: sessionId,
			prompt: prompt,
			max_tokens: this.options.apiMaxTokens || 4096,
			temperature: this.options.apiTemperature || 0.7,
			stream: true,
			metadata: {
				task_id: metadata?.taskId,
				mode: metadata?.mode,
			},
		}
	}

	private buildFullPrompt(systemPrompt: string, messages: Anthropic.Messages.MessageParam[]): string {
		// For MashAttention, we need to send the full conversation
		// The server will manage what's in KV cache vs what's new

		const parts: string[] = []

		// Add system prompt if provided
		if (systemPrompt) {
			parts.push(`System: ${systemPrompt}`)
		}

		// Add message history
		for (const message of messages) {
			const role = message.role === "user" ? "Human" : "Assistant"

			if (typeof message.content === "string") {
				parts.push(`${role}: ${message.content}`)
			} else {
				// Handle content blocks
				const textContent = message.content
					.filter((block) => block.type === "text")
					.map((block) => (block as Anthropic.Messages.TextBlockParam).text)
					.join("\n")

				if (textContent) {
					parts.push(`${role}: ${textContent}`)
				}
			}
		}

		return parts.join("\n\n")
	}

	getModel(): { id: string; info: ModelInfo } {
		return {
			id: this.modelId,
			info: this.modelInfo,
		}
	}

	async countTokens(content: Array<Anthropic.Messages.ContentBlockParam>): Promise<number> {
		// Use base class tiktoken implementation for now
		// Could potentially ask the server for accurate token count
		return super.countTokens(content)
	}

	/**
	 * Include a file as a shard in the current session
	 * This is a MashAttention-specific feature for managing context
	 */
	async includeFile(path: string, content: string): Promise<void> {
		console.log(`[MashAttention] Including file: ${path}`)
		const manager = getMashAttentionModeManager()
		const sessionId = manager.getSessionId()

		if (!sessionId) {
			throw new Error("No active MashAttention session")
		}

		// Create a file shard
		const shard = await this.client.createShard({
			name: path.split("/").pop() || "file",
			category: "file",
			content: content,
			project_id: this.options.projectId || "default",
			metadata: {
				path: path,
				language: path.split(".").pop(),
			},
		})

		console.log(`[MashAttention] Created file shard: ${shard.id}`)

		// Add it to the session
		await this.client.mashShard(sessionId, shard.id)
		console.log(`[MashAttention] Added file shard to session`)
	}

	/**
	 * Remove a file shard from the current session
	 */
	async excludeFile(path: string): Promise<void> {
		console.log(`[MashAttention] Excluding file: ${path}`)
		const manager = getMashAttentionModeManager()
		const sessionId = manager.getSessionId()

		if (!sessionId) {
			throw new Error("No active MashAttention session")
		}

		// Find the shard for this file
		// This would need to track path -> shardId mapping
		// For now, this is a placeholder
		console.log(`[MashAttention] Would remove file shard for: ${path}`)
	}
}
