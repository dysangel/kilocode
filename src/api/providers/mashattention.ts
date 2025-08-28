import { Anthropic } from "@anthropic-ai/sdk"
import { ApiHandler } from "../index"
import { ApiHandlerOptions } from "../../shared/api"
import { ModelInfo } from "@roo-code/types"
import { convertToAnthropicMessages, convertToOpenAiMessages } from "../transform/openai-format"
import { ApiStream } from "../transform/stream"
import axios from "axios"
import { getMashAttentionService } from "../../services/mashattention/MashAttentionService"

export class MashAttentionHandler implements ApiHandler {
	private options: ApiHandlerOptions
	private service = getMashAttentionService()

	constructor(options: ApiHandlerOptions) {
		this.options = options
		console.log("[MashAttention] Handler initialized with options:", {
			endpoint: options.mashAttentionEndpoint,
			enabled: options.mashAttentionEnabled,
			modelId: options.mashAttentionModelId,
		})
	}

	async *createMessage(systemPrompt: string, messages: Anthropic.Messages.MessageParam[]): ApiStream {
		const endpoint = this.options.mashAttentionEndpoint || "http://localhost:8888"
		const enabled = this.options.mashAttentionEnabled ?? true
		const modelId = this.options.mashAttentionModelId || "qwen2.5-coder:7b"

		console.log("[MashAttention] Creating message with:", {
			endpoint,
			enabled,
			modelId,
			messageCount: messages.length,
		})

		if (!enabled) {
			throw new Error("MashAttention is disabled. Enable it in settings.")
		}

		try {
			// Initialize service if not already initialized
			const isAvailable = await this.service.initialize()
			if (!isAvailable) {
				throw new Error("MashAttention service is not available at " + endpoint)
			}

			// Create system shard if we have a system prompt
			if (systemPrompt) {
				console.log("[MashAttention] Creating system shard...")
				await this.service.setSystemPrompt(systemPrompt)
			}

			// Get the current session ID
			const status = await this.service.getSessionStatus()
			if (!status) {
				throw new Error("Could not get MashAttention session status")
			}

			console.log("[MashAttention] Session ready:", {
				sessionId: status.session_id,
				activeShards: status.active_shards.length,
				tokens: status.total_context_tokens,
			})

			// Convert messages to the format expected by the generation endpoint
			// MashAttention uses OpenAI-compatible format for generation
			const openAiMessages = convertToOpenAiMessages(systemPrompt, messages)

			// Build the generation request
			const generateRequest = {
				model: modelId,
				messages: openAiMessages,
				stream: true,
				temperature: this.options.modelTemperature ?? 0.7,
				max_tokens: this.options.modelMaxTokens ?? 4096,
				// Include session ID for MashAttention context
				session_id: status.session_id,
			}

			console.log("[MashAttention] Sending generation request...")

			// Make the streaming request directly to the generation endpoint
			const response = await axios.post(`${endpoint}/v1/chat/completions`, generateRequest, {
				headers: {
					"Content-Type": "application/json",
					...(this.options.mashAttentionApiKey && {
						Authorization: `Bearer ${this.options.mashAttentionApiKey}`,
					}),
				},
				responseType: "stream",
			})

			// Parse SSE stream
			let buffer = ""
			for await (const chunk of response.data) {
				buffer += chunk.toString()
				const lines = buffer.split("\n")
				buffer = lines.pop() || ""

				for (const line of lines) {
					if (line.trim() === "" || line.trim() === "data: [DONE]") continue
					if (!line.startsWith("data: ")) continue

					try {
						const data = JSON.parse(line.slice(6))
						const content = data.choices?.[0]?.delta?.content
						if (content) {
							yield {
								type: "text",
								text: content,
							}
						}
					} catch (e) {
						console.error("[MashAttention] Failed to parse SSE:", e, "Line:", line)
					}
				}
			}

			console.log("[MashAttention] Generation complete")
		} catch (error) {
			console.error("[MashAttention] Error in createMessage:", error)
			if (axios.isAxiosError(error)) {
				console.error("[MashAttention] Response:", error.response?.data)
				console.error("[MashAttention] Status:", error.response?.status)
			}
			throw error
		}
	}

	async createUserReadableRequest(
		userContent: Array<
			| Anthropic.TextBlockParam
			| Anthropic.ImageBlockParam
			| Anthropic.ToolUseBlockParam
			| Anthropic.ToolResultBlockParam
		>,
	): Promise<string> {
		return userContent
			.map((block) => {
				switch (block.type) {
					case "text":
						return block.text
					case "image":
						return "[Image]"
					case "tool_use":
						return `[Tool Use: ${block.name}]`
					case "tool_result":
						return `[Tool Result: ${block.tool_use_id}]`
				}
			})
			.join("\n")
	}

	getModel(): { id: string; info: ModelInfo } {
		const modelId = this.options.mashAttentionModelId || "qwen2.5-coder:7b"
		return {
			id: modelId,
			info: {
				maxTokens: 32768,
				contextWindow: 32768,
				supportsImages: false,
				supportsPromptCache: true, // MashAttention provides caching!
				inputPrice: 0,
				outputPrice: 0,
				description: "MashAttention-accelerated model with KV cache optimization",
			},
		}
	}

	async countTokens(content: Array<Anthropic.Messages.ContentBlockParam>): Promise<number> {
		// For now, use a simple estimation
		// TODO: Implement proper tokenization for the model
		let totalChars = 0
		for (const block of content) {
			if (block.type === "text") {
				totalChars += block.text.length
			}
		}
		// Rough estimation: 4 characters per token
		return Math.ceil(totalChars / 4)
	}
}
