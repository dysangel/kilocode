/**
 * MashAttention Session Handler - Simple Session API
 *
 * This handler uses the simplified session-based API where:
 * - Sessions are created once with a system prompt
 * - Messages are sent one at a time
 * - Server maintains all conversation history
 * - Streaming happens token-by-token as generated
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

interface SessionCreateRequest {
	system_prompt: string
	window_size?: number
	name?: string
	session_id?: string // For restoring existing session
}

interface SessionCreateResponse {
	session_id: string
	shard_id: string
	shard_reused: boolean
	tokens: number
	created_at: string
}

interface ContextMessage {
	role: string
	content: string
}

interface SendMessageRequest {
	content: string
	max_tokens?: number
	stream?: boolean
}

interface StreamToken {
	token?: string
	done?: boolean
	total_tokens?: number
}

interface GoalRequest {
	goal: string
}

interface GoalResponse {
	session_id: string
	goal_shard_id: string
	goal: string
}

interface TodoItem {
	content: string
	status: "pending" | "in_progress" | "completed"
	activeForm: string
}

interface TodoRequest {
	todos: TodoItem[]
}

interface TodoResponse {
	session_id: string
	todo_shard_id: string
	todo_count: number
}

export interface MashSessionOptions {
	mashAttentionBaseUrl?: string
	mashAttentionDebug?: boolean
	mashAttentionWindowSize?: number
	apiMaxTokens?: number
	apiTemperature?: number
	apiModelId?: string
	[key: string]: any
}

export class MashAttentionSessionHandler extends BaseProvider implements ApiHandler {
	private baseUrl: string
	private sessionId: string | null = null
	private options: MashSessionOptions
	private modelInfo: ModelInfo
	private isFirstMessage: boolean = true
	private goalSet: boolean = false

	constructor(options: MashSessionOptions) {
		super()
		this.options = options
		this.baseUrl = options.mashAttentionBaseUrl || "http://localhost:8888"

		// Log initialization only in debug mode
		if (options.mashAttentionDebug) {
			console.log("🔍 MashAttentionSessionHandler initialized with options:", {
				mashAttentionWindowSize: options.mashAttentionWindowSize,
				baseUrl: this.baseUrl,
			})
		}

		// Model info
		this.modelInfo = {
			contextWindow: 128000,
			supportsPromptCache: true,
			supportsImages: true,
			maxTokens: 8192,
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
		try {
			// Create session on first message (if needed)
			if (!this.sessionId && systemPrompt) {
				if (this.options.mashAttentionDebug) {
					yield* yieldLogMessage(MashLogLevel.INFO, "🔧 Creating MashAttention session", {
						baseUrl: this.baseUrl,
					})
				}

				const sessionResponse = await this.createSession(systemPrompt)
				this.sessionId = sessionResponse.session_id

				if (this.options.mashAttentionDebug) {
					yield* yieldLogMessage(MashLogLevel.INFO, "✅ Session created", {
						sessionId: this.sessionId,
						shardId: sessionResponse.shard_id,
						shardReused: sessionResponse.shard_reused,
						tokens: sessionResponse.tokens,
						windowSize: this.options.mashAttentionWindowSize || "server default",
					})
				}

				// Restore context from previous messages if available
				await this.restoreContext(messages)
			}

			// Validate we have messages
			if (!messages || messages.length === 0) {
				yield {
					type: "error",
					error: "NO_MESSAGE",
					message: "No messages to send",
				}
				return
			}

			const latestMessage = messages[messages.length - 1]

			// Set goal and todos from metadata when creating session
			if (!this.goalSet && this.sessionId) {
				// Use original task from metadata if available, otherwise fall back to latest message
				let goalText = metadata?.originalTask

				if (!goalText && latestMessage.role === "user") {
					goalText =
						typeof latestMessage.content === "string"
							? latestMessage.content
							: latestMessage.content
									.filter((block) => block.type === "text")
									.map((block) => (block as Anthropic.Messages.TextBlockParam).text)
									.join("\n")
				}

				if (goalText) {
					try {
						const goalResponse = await this.setGoal(goalText)
						this.goalSet = true

						if (this.options.mashAttentionDebug && goalResponse) {
							yield* yieldLogMessage(MashLogLevel.INFO, "🎯 Goal set for session", {
								sessionId: this.sessionId,
								goalShardId: goalResponse.goal_shard_id,
								goal: goalText.substring(0, 100) + (goalText.length > 100 ? "..." : ""),
								fromOriginalTask: !!metadata?.originalTask,
							})
						}
					} catch (error) {
						if (this.options.mashAttentionDebug) {
							yield* yieldLogMessage(MashLogLevel.DEBUG, "⚠️ Could not set goal", {
								error: error instanceof Error ? error.message : String(error),
							})
						}
					}
				}

				// Sync todos from metadata if available
				if (metadata?.currentTodos && Array.isArray(metadata.currentTodos)) {
					try {
						const mashTodos = metadata.currentTodos.map((todo: any) => ({
							content: todo.content,
							status: todo.status as "pending" | "in_progress" | "completed",
							activeForm: this.getActiveForm(todo.content, todo.status),
						}))

						const todoResponse = await this.updateTodos(mashTodos)

						if (this.options.mashAttentionDebug && todoResponse) {
							yield* yieldLogMessage(MashLogLevel.INFO, "✅ Todos synced for session", {
								sessionId: this.sessionId,
								todoCount: mashTodos.length,
								todoShardId: todoResponse.todo_shard_id,
							})
						}
					} catch (error) {
						if (this.options.mashAttentionDebug) {
							yield* yieldLogMessage(MashLogLevel.DEBUG, "⚠️ Could not sync todos", {
								error: error instanceof Error ? error.message : String(error),
							})
						}
					}
				}
			}

			// Get the latest user message
			const latestMessage = messages[messages.length - 1]
			let content: string
			if (typeof latestMessage.content === "string") {
				content = latestMessage.content
			} else {
				// Extract text from content blocks
				content = latestMessage.content
					.filter((block) => block.type === "text")
					.map((block) => (block as Anthropic.Messages.TextBlockParam).text)
					.join("\n")
			}

			// Send only the latest message content
			yield* this.sendMessage(content)
		} catch (error) {
			yield* this.handleError(error)
		}
	}

	private async createSession(systemPrompt: string): Promise<SessionCreateResponse> {
		const url = `${this.baseUrl}/session/create`
		const request: SessionCreateRequest = {
			system_prompt: systemPrompt,
		}

		if (this.options.mashAttentionWindowSize) {
			request.window_size = this.options.mashAttentionWindowSize
		}

		if (this.options.mashAttentionDebug) {
			console.log("🔍 MashAttention session create request:", JSON.stringify(request, null, 2))
		}

		const response = await axios.post<SessionCreateResponse>(url, request, {
			headers: {
				"Content-Type": "application/json",
			},
			timeout: 3600000, // 1 hour timeout for local LLM processing
		})

		return response.data
	}

	private async restoreContext(messages: Anthropic.Messages.MessageParam[]): Promise<void> {
		if (!this.sessionId) {
			throw new Error("No session ID available for context restoration")
		}

		// Get the number of messages to inject (default to 5)
		const historySize = this.options.mashAttentionHistorySize || 5

		// Skip if no messages to restore or only the current message
		if (messages.length <= 1) {
			return
		}

		// Get the recent message history (excluding the latest message which will be sent separately)
		const messagesToRestore = messages.slice(-historySize - 1, -1)

		if (messagesToRestore.length === 0) {
			return
		}

		// Convert messages to the format expected by the context endpoint
		const contextMessages = messagesToRestore.map((msg) => {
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
				role: msg.role,
				content: content,
			}
		})

		const url = `${this.baseUrl}/session/${this.sessionId}/context`

		if (this.options.mashAttentionDebug) {
			console.log(`🔄 MashAttention restoring ${contextMessages.length} messages to session ${this.sessionId}`)
		}

		try {
			const response = await axios.post(url, contextMessages, {
				headers: {
					"Content-Type": "application/json",
				},
				timeout: 30000, // 30 second timeout for context restoration
			})

			if (this.options.mashAttentionDebug) {
				console.log("✅ Context restored:", response.data)
			}
		} catch (error) {
			// Log but don't fail if context restoration fails
			if (this.options.mashAttentionDebug) {
				console.error("⚠️ Failed to restore context:", error)
			}
		}
	}

	private async *sendMessage(content: string): AsyncGenerator<ApiStreamChunk> {
		if (!this.sessionId) {
			yield {
				type: "error",
				error: "NO_SESSION",
				message: "No session ID available",
			}
			return
		}

		const url = `${this.baseUrl}/session/${this.sessionId}/message`

		if (this.options.mashAttentionDebug) {
			yield* yieldLogMessage(MashLogLevel.INFO, "📤 Sending message", {
				sessionId: this.sessionId,
				contentLength: content.length,
				maxTokens: this.options.apiMaxTokens || "unlimited",
			})
		}

		// Send in the format the server expects
		const request: SendMessageRequest = {
			content: content,
			stream: true,
		}

		// Only add max_tokens if explicitly configured
		if (this.options.apiMaxTokens) {
			request.max_tokens = this.options.apiMaxTokens
		}

		try {
			const response = await axios.post(url, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				timeout: 0, // No timeout for streaming
			})

			// Process the SSE stream
			yield* this.processStream(response)
		} catch (error) {
			// Handle streaming errors
			if (axios.isAxiosError(error) && error.response?.data) {
				// For streaming responses, we need to read the stream to get the error
				const stream = error.response.data
				if (stream && typeof stream.read === "function") {
					let errorData = ""
					let chunk
					while ((chunk = stream.read()) !== null) {
						errorData += chunk.toString()
					}
					// Replace the stream with the actual error data
					error.response.data = errorData

					// Try to parse as JSON if possible
					try {
						error.response.data = JSON.parse(errorData)
					} catch {
						// Keep as string if not valid JSON
					}
				}
			}
			throw error
		}
	}

	private async *processStream(response: AxiosResponse): AsyncGenerator<ApiStreamChunk> {
		let buffer = ""
		let totalTokens = 0
		let fullResponse = "" // Track the complete response for debugging

		for await (const chunk of response.data) {
			buffer += chunk.toString()

			// Process complete lines
			const lines = buffer.split("\n")
			buffer = lines.pop() || "" // Keep incomplete line in buffer

			for (const line of lines) {
				if (!line.trim()) continue

				if (line.startsWith("data: ")) {
					const dataStr = line.slice(6).trim()

					try {
						const data: StreamToken = JSON.parse(dataStr)

						if (data.token) {
							fullResponse += data.token
							yield {
								type: "text",
								text: data.token,
							}
						}

						if (data.done) {
							totalTokens = data.total_tokens || 0
							if (this.options.mashAttentionDebug) {
								yield* yieldLogMessage(MashLogLevel.INFO, "✅ Response complete", {
									totalTokens: totalTokens,
									fullResponse: fullResponse,
									containsXmlTags: fullResponse.includes("<") && fullResponse.includes(">"),
								})
							}
						}
					} catch (e) {
						// Log parse errors with more detail
						if (this.options.mashAttentionDebug) {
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

	private async *handleError(error: any): AsyncGenerator<ApiStreamChunk> {
		let errorMessage = "MashAttention request failed"
		let errorDetailsStr = ""

		if (axios.isAxiosError(error)) {
			if (error.code === "ECONNREFUSED") {
				errorMessage = "Cannot connect to MashAttention server at " + this.baseUrl
			} else if (error.response?.status === 404) {
				errorMessage = "Session or endpoint not found"
			} else if (error.response?.status === 422) {
				errorMessage = "Invalid request format"
				// Extract error details from response
				try {
					if (error.response?.data) {
						if (typeof error.response.data === "string") {
							errorDetailsStr = error.response.data
						} else if (error.response.data.detail) {
							// FastAPI validation error format
							errorDetailsStr =
								typeof error.response.data.detail === "string"
									? error.response.data.detail
									: JSON.stringify(error.response.data.detail)
						} else if (error.response.data.error) {
							// Generic error format
							errorDetailsStr = error.response.data.error
						} else {
							// Fallback to stringifying the whole data
							errorDetailsStr = JSON.stringify(error.response.data)
						}
					}
				} catch (e) {
					errorDetailsStr = "Error details could not be serialized"
				}
			} else if (error.response?.status === 500) {
				errorMessage = "MashAttention server error"
				// Try to get error message from response
				if (error.response?.data?.error) {
					errorDetailsStr = error.response.data.error
				}
			}

			// Always log errors (not conditional on debug)
			const logData: any = {
				code: error.code,
				status: error.response?.status,
				message: error.message,
			}

			// Add response data if it's safe to log
			if (error.response?.data) {
				if (typeof error.response.data === "string") {
					logData.responseData = error.response.data
				} else if (error.response.data.detail || error.response.data.error) {
					logData.responseData = error.response.data
				} else {
					// Try to safely stringify
					try {
						logData.responseData = JSON.parse(JSON.stringify(error.response.data))
					} catch {
						logData.responseData = "Could not serialize response data"
					}
				}
			}

			yield* yieldLogMessage(MashLogLevel.ERROR, "❌ Request failed", logData)
		} else {
			// Non-axios error
			errorMessage = error.message || "Unknown error"
		}

		yield {
			type: "error",
			error: "MASHATTENTION_ERROR",
			message: errorMessage + (errorDetailsStr ? ": " + errorDetailsStr : ""),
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

	/**
	 * Clear the current session (reset conversation history)
	 */
	async clearSession(): Promise<void> {
		if (!this.sessionId) return

		const url = `${this.baseUrl}/session/${this.sessionId}/clear`
		await axios.post(url)

		// Don't clear sessionId - we can reuse the same session
		this.isFirstMessage = true
	}

	/**
	 * Get the current session ID
	 */
	getSessionId(): string | null {
		return this.sessionId
	}

	/**
	 * Generate active form of a todo item (present continuous tense)
	 */
	private getActiveForm(content: string, status: string): string {
		if (status === "completed") {
			return content
		}

		const transformations: [RegExp, string][] = [
			[/^Add\s+(.+)$/i, "Adding $1"],
			[/^Create\s+(.+)$/i, "Creating $1"],
			[/^Update\s+(.+)$/i, "Updating $1"],
			[/^Fix\s+(.+)$/i, "Fixing $1"],
			[/^Implement\s+(.+)$/i, "Implementing $1"],
			[/^Test\s+(.+)$/i, "Testing $1"],
			[/^Debug\s+(.+)$/i, "Debugging $1"],
			[/^Build\s+(.+)$/i, "Building $1"],
		]

		for (const [pattern, replacement] of transformations) {
			if (pattern.test(content)) {
				return content.replace(pattern, replacement)
			}
		}

		return `Working on: ${content}`
	}

	/**
	 * Set the main goal for the session
	 */
	async setGoal(goal: string): Promise<GoalResponse | undefined> {
		if (!this.sessionId) {
			throw new Error("No session ID available")
		}

		const url = `${this.baseUrl}/session/${this.sessionId}/goal`
		const request: GoalRequest = { goal }

		try {
			const response = await axios.post<GoalResponse>(url, request, {
				headers: {
					"Content-Type": "application/json",
				},
				timeout: 10000, // 10 second timeout for goal setting
			})

			return response.data
		} catch (error) {
			// Don't throw - goal setting is optional enhancement
			if (axios.isAxiosError(error) && error.response?.status === 404) {
				// Server might not have the goal endpoint yet
				return undefined
			}
			throw error
		}
	}

	/**
	 * Update the todo list for the session
	 */
	async updateTodos(todos: TodoItem[]): Promise<TodoResponse | undefined> {
		if (!this.sessionId) {
			// Session not ready yet, silently skip
			return undefined
		}

		const url = `${this.baseUrl}/session/${this.sessionId}/todos`
		const request: TodoRequest = { todos }

		try {
			const response = await axios.post<TodoResponse>(url, request, {
				headers: {
					"Content-Type": "application/json",
				},
				timeout: 10000, // 10 second timeout for todo updates
			})

			return response.data
		} catch (error) {
			// Don't throw - todo updates are optional enhancement
			if (axios.isAxiosError(error) && error.response?.status === 404) {
				// Server might not have the todos endpoint yet
				return undefined
			}
			// Silently ignore other errors for todo updates
			return undefined
		}
	}

	/**
	 * Cancel the current generation for the session
	 */
	async cancelGeneration(): Promise<void> {
		if (!this.sessionId) {
			// No session to cancel
			return
		}

		const url = `${this.baseUrl}/session/${this.sessionId}/cancel`

		try {
			if (this.options.mashAttentionDebug) {
				console.log(`🛑 Cancelling generation for session ${this.sessionId}`)
			}

			await axios.post(
				url,
				{},
				{
					headers: {
						"Content-Type": "application/json",
					},
					timeout: 5000, // 5 second timeout for cancel
				},
			)

			if (this.options.mashAttentionDebug) {
				console.log(`✅ Generation cancelled for session ${this.sessionId}`)
			}
		} catch (error) {
			// Don't throw - cancel is best effort
			if (this.options.mashAttentionDebug) {
				console.error(`⚠️ Failed to cancel generation for session ${this.sessionId}:`, error)
			}
		}
	}
}
