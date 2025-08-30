/**
 * Simplified MashAttention Provider for Claude/Kilo Code
 *
 * This is a dramatically simplified version that:
 * - Always sends full message history (server handles windowing)
 * - Uses chat templates automatically (server handles formatting)
 * - No message tracking or synchronization needed
 */

import { Anthropic } from "@anthropic-ai/sdk"
import axios, { AxiosResponse } from "axios"
import { ApiHandler } from "../index"
import { ApiStream } from "../transform/stream"
import { BaseProvider } from "./base-provider"
import { yieldLogMessage, MashLogLevel } from "./mashattention-utils"
import type { ModelInfo } from "@roo-code/types"

type ApiStreamChunk = any
type ApiHandlerMessageResponse = AsyncGenerator<ApiStreamChunk>
type ApiHandlerOptions = any

// Legacy request format - no longer used
// Keeping only OpenAI-compatible format

interface MashAttentionRequest {
	model?: string
	messages: Array<{
		role: "system" | "user" | "assistant"
		content: string
	}>
	max_tokens?: number
	temperature?: number
	stream?: boolean
	// MashAttention extensions
	session_id?: string
	create_session?: boolean
	system_prompt?: string // For new sessions
}

export interface SimpleMashOptions {
	mashattentionBaseUrl?: string
	mashattentionDebug?: boolean
	apiMaxTokens?: number
	apiTemperature?: number
	apiModelId?: string
	[key: string]: any // Allow any other options
}

export class SimpleMashAttentionHandler extends BaseProvider implements ApiHandler {
	private baseUrl: string
	private sessionId: string | null = null
	private options: SimpleMashOptions
	private modelInfo: ModelInfo

	constructor(options: SimpleMashOptions) {
		super()
		this.options = options
		this.baseUrl = options.mashattentionBaseUrl || "http://localhost:8888"

		// Model info
		this.modelInfo = {
			modelId: options.apiModelId || "mashattention",
			contextWindow: 128000,
			supportsPromptCache: true,
			capabilities: ["vision"],
			family: "custom",
			pricing: {
				promptTokenPricePerMillion: 0,
				completionTokenPricePerMillion: 0,
				cachedPromptTokenPricePerMillion: 0,
			},
		}
	}

	createMessage(systemPrompt: string, messages: Anthropic.Messages.MessageParam[], metadata?: any): ApiStream {
		return this.streamResponse(systemPrompt, messages, metadata)
	}

	private async *streamResponse(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: any,
	): AsyncGenerator<ApiStreamChunk> {
		// Log what we're doing (only if debug enabled)
		if (this.options.mashattentionDebug) {
			yield* yieldLogMessage(MashLogLevel.INFO, "🚀 SimpleMashAttention: Starting request", {
				baseUrl: this.baseUrl,
				hasSession: !!this.sessionId,
				messageCount: messages.length,
			})
		}

		try {
			// Convert messages to simple format
			const simpleMessages = this.convertMessages(messages)

			// Build OpenAI-compatible messages array
			const openAIMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = []

			// Add system prompt as system message if present
			if (systemPrompt) {
				openAIMessages.push({ role: "system", content: systemPrompt })
			}

			// Add conversation messages
			openAIMessages.push(...simpleMessages)

			// Build OpenAI-compatible request
			const request: MashAttentionRequest = {
				model: this.options.apiModelId || "glm-4.5-air",
				messages: openAIMessages,
				max_tokens: this.options.apiMaxTokens || 4096,
				temperature: this.options.apiTemperature || 0.7,
				stream: true,
				// MashAttention extensions
				session_id: this.sessionId || undefined,
				create_session: !this.sessionId,
			}

			// Add system_prompt if creating new session (some models may prefer this over system message)
			if (!this.sessionId && systemPrompt) {
				request.system_prompt = systemPrompt
			}

			// Log the request (only if debug enabled)
			const requestUrl = `${this.baseUrl}/v1/chat/completions`
			if (this.options.mashattentionDebug) {
				yield* yieldLogMessage(MashLogLevel.INFO, "📤 Sending request", {
					url: requestUrl,
					requestType: request.create_session ? "create" : "continue",
					sessionId: request.session_id || "none",
					messageCount: request.messages.length,
					maxTokens: request.max_tokens,
				})
			}

			// Log full request body for debugging (DEBUG level, only if debug enabled)
			if (this.options.mashattentionDebug) {
				yield* yieldLogMessage(MashLogLevel.DEBUG, "📋 Full request body", request)
			}

			// Make the request
			const response = await axios.post(requestUrl, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				timeout: 0, // No timeout for streaming
			})

			// Process the OpenAI-format SSE stream
			yield* this.processOpenAIStream(response)
		} catch (error) {
			yield* this.handleError(error)
		}
	}

	private async *processOpenAIStream(response: AxiosResponse): AsyncGenerator<ApiStreamChunk> {
		let buffer = ""

		for await (const chunk of response.data) {
			buffer += chunk.toString()

			// Process complete lines
			const lines = buffer.split("\n")
			buffer = lines.pop() || "" // Keep incomplete line in buffer

			for (const line of lines) {
				if (!line.trim()) continue

				if (line.startsWith("data: ")) {
					const dataStr = line.slice(6).trim()

					// Check for stream end
					if (dataStr === "[DONE]") {
						if (this.options.mashattentionDebug) {
							yield* yieldLogMessage(MashLogLevel.INFO, "✅ Response complete", {})
						}
						return
					}

					try {
						const data = JSON.parse(dataStr)

						// Extract session ID from extensions if present
						if (data.session_id && !this.sessionId) {
							this.sessionId = data.session_id
							if (this.options.mashattentionDebug) {
								yield* yieldLogMessage(MashLogLevel.INFO, "✅ Session created", {
									sessionId: this.sessionId,
								})
							}
						}

						// Process content chunks
						if (data.choices && data.choices[0]) {
							const choice = data.choices[0]
							if (choice.delta && choice.delta.content) {
								yield {
									type: "text",
									text: choice.delta.content,
								}
							}

							// Check for completion
							if (choice.finish_reason) {
								if (this.options.mashattentionDebug) {
									yield* yieldLogMessage(MashLogLevel.INFO, "✅ Generation finished", {
										reason: choice.finish_reason,
									})
								}
							}
						}

						// Process usage info if present
						if (data.usage) {
							if (this.options.mashattentionDebug) {
								yield* yieldLogMessage(MashLogLevel.INFO, "📊 Token usage", {
									completion: data.usage.completion_tokens,
									total: data.usage.total_tokens,
								})
							}
						}
					} catch (e) {
						// Log parse errors for debugging (only if debug enabled)
						if (this.options.mashattentionDebug) {
							yield* yieldLogMessage(MashLogLevel.DEBUG, "Failed to parse SSE data", {
								data: dataStr,
								error: e,
							})
						}
					}
				}
			}
		}
	}

	// Legacy processStream method removed - only using OpenAI format now

	private convertMessages(
		messages: Anthropic.Messages.MessageParam[],
	): Array<{ role: "user" | "assistant"; content: string }> {
		return messages.map((msg) => {
			let content: string
			if (typeof msg.content === "string") {
				content = msg.content
			} else {
				// Extract text from content blocks
				content = msg.content
					.filter((block) => block.type === "text")
					.map((block) => (block as Anthropic.Messages.TextBlockParam).text)
					.join("\n")
			}

			return {
				role: msg.role as "user" | "assistant",
				content: content,
			}
		})
	}

	private async *handleError(error: any): AsyncGenerator<ApiStreamChunk> {
		let errorMessage = "MashAttention request failed"
		let errorDetails: any = {}

		if (axios.isAxiosError(error)) {
			if (error.code === "ECONNREFUSED") {
				errorMessage = "Cannot connect to MashAttention server at " + this.baseUrl
			} else if (error.response?.status === 404) {
				errorMessage = "MashAttention endpoint not found"
			} else if (error.response?.status === 422) {
				errorMessage = "Invalid request format"
				errorDetails = error.response?.data
			} else if (error.response?.status === 500) {
				errorMessage = "MashAttention server error"
			}

			yield* yieldLogMessage(MashLogLevel.ERROR, "❌ Request failed", {
				code: error.code,
				status: error.response?.status,
				message: error.message,
				responseData: error.response?.data,
			})
		}

		yield {
			type: "error",
			error: "MASHATTENTION_ERROR",
			message: errorMessage + (errorDetails ? ": " + JSON.stringify(errorDetails) : ""),
		}
	}

	async *createMessageStream(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: any,
	): ApiHandlerMessageResponse {
		// Just delegate to createMessage since we always stream
		yield* this.createMessage(systemPrompt, messages, metadata)
	}

	getModel(): { id: string; info: ModelInfo } {
		return {
			id: this.options.apiModelId || "mashattention",
			info: this.modelInfo,
		}
	}

	completePrompt(prompt: string, options?: any): AsyncGenerator<ApiStreamChunk> {
		// Convert to message format
		return this.createMessage("", [{ role: "user", content: prompt }], options)
	}

	override countTokens(content: Array<Anthropic.Messages.ContentBlockParam>): Promise<number> {
		// Rough estimate
		const text = content
			.filter((block) => block.type === "text")
			.map((block) => (block as Anthropic.Messages.TextBlockParam).text)
			.join(" ")
		return Promise.resolve(Math.ceil(text.length / 4))
	}
}
