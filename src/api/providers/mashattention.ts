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
			const health = await this.client.checkHealth()
			this.serverHealthy = health.status === "healthy"
			if (!this.serverHealthy) {
				console.error(`MashAttention server unhealthy: ${health.status}`)
			}
		} catch (error) {
			this.serverHealthy = false
			console.error("MashAttention server not reachable:", error)
		}
	}

	createMessage(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): ApiStream {
		return this.streamResponse(systemPrompt, messages, metadata)
	}

	private async *streamResponse(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): AsyncGenerator<ApiStreamChunk> {
		// FAIL LOUDLY if server is not available
		if (!this.serverHealthy) {
			// Re-check once in case server just started
			await this.checkServerHealth()
			if (!this.serverHealthy) {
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

			if (!sessionId) {
				// Initialize session if not already done
				const initialized = await manager.initialize()
				if (!initialized) {
					yield {
						type: "error",
						error: "MASHATTENTION_INIT_FAILED",
						message: `❌ Failed to initialize MashAttention session!\n\nThe server is running but session creation failed.\nCheck the server logs for errors.`,
					}
					return
				}
				sessionId = manager.getSessionId()
			}

			// Handle mode switching if metadata includes mode
			if (metadata?.mode && metadata.mode !== manager.getCurrentMode()) {
				await manager.switchMode(metadata.mode)
			}

			// Build the generate request
			const request = this.buildGenerateRequest(systemPrompt, messages, metadata, sessionId!)

			// Make the streaming request
			const response = await axios.post(`${this.baseUrl}/generate`, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				// Don't timeout on long generations
				timeout: 0,
			})

			let inputTokens = 0
			let outputTokens = 0
			let buffer = ""

			// Process the stream
			for await (const chunk of response.data) {
				const chunkStr = chunk.toString()
				buffer += chunkStr

				// Process complete lines
				const lines = buffer.split("\n")
				buffer = lines.pop() || "" // Keep incomplete line in buffer

				for (const line of lines) {
					if (!line.trim()) continue

					// Parse SSE format
					if (line.startsWith("data: ")) {
						const dataStr = line.slice(6)

						// Check for [DONE] signal
						if (dataStr === "[DONE]") {
							break
						}

						try {
							const data = JSON.parse(dataStr)

							// Handle different event types from the server
							if (data.text) {
								yield {
									type: "text",
									text: data.text,
								}
								outputTokens += data.tokens || 0
							}

							if (data.error) {
								yield {
									type: "error",
									error: data.error,
									message: data.message || "Generation error",
								}
							}

							if (data.usage) {
								inputTokens = data.usage.input_tokens || inputTokens
								outputTokens = data.usage.output_tokens || outputTokens
							}
						} catch (e) {
							console.error("Failed to parse streaming data:", e, dataStr)
						}
					}
				}
			}

			// Send final usage stats
			if (inputTokens > 0 || outputTokens > 0) {
				yield {
					type: "usage",
					inputTokens,
					outputTokens,
				}
			}
		} catch (error) {
			console.error("MashAttention stream error:", error)

			// Check if this is a connection error
			if (axios.isAxiosError(error) && error.code === "ECONNREFUSED") {
				yield {
					type: "error",
					error: "MASHATTENTION_CONNECTION_FAILED",
					message: `❌ Cannot connect to MashAttention server!\n\nThe server appears to be down.\nPlease start it with: python mashattention/server/shard_manager.py`,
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

		// Add it to the session
		await this.client.mashShard(sessionId, shard.id)
	}

	/**
	 * Remove a file shard from the current session
	 */
	async excludeFile(path: string): Promise<void> {
		const manager = getMashAttentionModeManager()
		const sessionId = manager.getSessionId()

		if (!sessionId) {
			throw new Error("No active MashAttention session")
		}

		// Find the shard for this file
		// This would need to track path -> shardId mapping
		// For now, this is a placeholder
		console.log(`Would remove file shard for: ${path}`)
	}
}
