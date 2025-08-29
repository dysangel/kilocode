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
 */
export class MashAttentionHandler extends BaseProvider implements ApiHandler {
	private client: MashAttentionClient
	private baseUrl: string
	private modelId: string
	private modelInfo: ModelInfo
	private options: ApiHandlerOptions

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
		try {
			// Get the current session from the mode manager
			const manager = getMashAttentionModeManager()
			const sessionId = manager.getSessionId()

			if (!sessionId) {
				// Initialize session if not already done
				const initialized = await manager.initialize()
				if (!initialized) {
					throw new Error("Failed to initialize MashAttention session")
				}
			}

			// Build the generate request
			const request = this.buildGenerateRequest(systemPrompt, messages, metadata)

			// Make the streaming request
			const response = await axios.post(`${this.baseUrl}/generate`, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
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
			yield {
				type: "error",
				error: error instanceof Error ? error.message : String(error),
				message: "Failed to generate response",
			}
		}
	}

	private buildGenerateRequest(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): GenerateRequest {
		// Get the current session from the mode manager
		const manager = getMashAttentionModeManager()
		const sessionId = manager.getSessionId()

		if (!sessionId) {
			throw new Error("MashAttention session not initialized")
		}

		// Convert messages to a single prompt
		// The server expects a prompt string, not the full message history
		// since it maintains context in the KV cache
		const prompt = this.messagesToPrompt(messages)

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

	private messagesToPrompt(messages: Anthropic.Messages.MessageParam[]): string {
		// Get the last user message as the prompt
		// The conversation history is maintained in the KV cache
		const lastMessage = messages[messages.length - 1]

		if (!lastMessage || lastMessage.role !== "user") {
			throw new Error("Expected last message to be from user")
		}

		// Extract text content from the message
		if (typeof lastMessage.content === "string") {
			return lastMessage.content
		}

		// Handle content blocks
		const textBlocks = lastMessage.content
			.filter((block) => block.type === "text")
			.map((block) => (block as Anthropic.Messages.TextBlockParam).text)

		return textBlocks.join("\n")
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
	 * Check if MashAttention server is available
	 */
	static async isAvailable(baseUrl?: string): Promise<boolean> {
		try {
			const client = new MashAttentionClient({
				baseUrl: baseUrl || "http://localhost:8888",
				timeout: 2000, // Quick timeout for health check
			})

			const health = await client.checkHealth()
			return health.status === "healthy"
		} catch {
			return false
		}
	}
}
