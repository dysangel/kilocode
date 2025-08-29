import { Anthropic } from "@anthropic-ai/sdk"
import { ApiStream, ApiStreamChunk } from "../transform/stream"
import { ApiHandler, ApiHandlerCreateMessageMetadata } from ".."
import { ModelInfo } from "@roo-code/types"
import { MashAttentionClient } from "../../services/mashattention/MashAttentionClient"
import { getMashAttentionModeManager } from "../../services/mashattention/MashAttentionModeManager"
import { GenerateRequest } from "../../services/mashattention/types"
import { BaseProvider } from "./base-provider"
import { ApiHandlerOptions } from "../../shared/api"
import { mashLogger } from "../../services/mashattention/MashAttentionLogger"
import { yieldLogMessage, MashLogLevel, extractAxiosErrorInfo } from "./mashattention-utils"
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
		mashLogger.info(`Initializing MashAttention provider`, { baseUrl: this.baseUrl })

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
			mashLogger.debug(`Checking server health at ${this.baseUrl}/health`)
			const health = await this.client.checkHealth()
			this.serverHealthy = health.status === "healthy"

			if (this.serverHealthy) {
				mashLogger.info(`Server healthy! Model: ${health.model}`)
			} else {
				mashLogger.error(`Server unhealthy`, { status: health.status })
			}
		} catch (error) {
			this.serverHealthy = false
			const errorInfo =
				error instanceof Error
					? {
							message: error.message,
							name: error.name,
							code: (error as any).code,
						}
					: error
			mashLogger.error(`Server not reachable`, errorInfo)
		}
	}

	createMessage(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): ApiStream {
		mashLogger.debug(`Creating message`, {
			systemPromptLength: systemPrompt.length,
			messageCount: messages.length,
			metadata,
		})

		return this.streamResponse(systemPrompt, messages, metadata)
	}

	private async *streamResponse(
		systemPrompt: string,
		messages: Anthropic.Messages.MessageParam[],
		metadata?: ApiHandlerCreateMessageMetadata,
	): AsyncGenerator<ApiStreamChunk> {
		// Show debug info in chat if enabled
		const showDebug = this.options.mashattentionDebug === true

		// FAIL LOUDLY if server is not available
		if (!this.serverHealthy) {
			if (showDebug) {
				yield* yieldLogMessage(MashLogLevel.WARN, "Server not healthy, rechecking...")
			}
			mashLogger.warn(`Server not healthy, rechecking...`)
			// Re-check once in case server just started
			await this.checkServerHealth()
			if (!this.serverHealthy) {
				const errorMessage = `MashAttention server is not running!\n\nPlease start the server:\n1. Navigate to the MashAttention directory\n2. Run: python mashattention/server/shard_manager.py\n3. Wait for "Server ready" message\n4. Try again\n\nServer URL: ${this.baseUrl}`

				mashLogger.error(errorMessage)
				yield {
					type: "error",
					error: "MASHATTENTION_SERVER_UNAVAILABLE",
					message: errorMessage,
				}
				return
			}
		}

		try {
			// Get or initialize the session
			const manager = getMashAttentionModeManager()
			let sessionId = manager.getSessionId()

			if (!sessionId) {
				if (showDebug) {
					yield* yieldLogMessage(MashLogLevel.INFO, "No session found, initializing MashAttention...")
				}
				mashLogger.info(`No session found, initializing...`)
				// Initialize session if not already done
				const initialized = await manager.initialize()
				if (!initialized) {
					const errorMessage = `Failed to initialize MashAttention session!\n\nThe server is running but session creation failed.\nCheck the server logs for errors.`
					mashLogger.error(errorMessage)
					yield {
						type: "error",
						error: "MASHATTENTION_INIT_FAILED",
						message: errorMessage,
					}
					return
				}
				sessionId = manager.getSessionId()
				if (showDebug) {
					yield* yieldLogMessage(MashLogLevel.INFO, `Session initialized: ${sessionId}`)
				}
				mashLogger.info(`Session initialized`, { sessionId })
			} else {
				if (showDebug) {
					yield* yieldLogMessage(MashLogLevel.DEBUG, `Using existing session: ${sessionId}`)
				}
				mashLogger.debug(`Using existing session`, { sessionId })
			}

			// Handle mode switching if metadata includes mode
			if (metadata?.mode && metadata.mode !== manager.getCurrentMode()) {
				mashLogger.info(`Switching mode`, {
					from: manager.getCurrentMode(),
					to: metadata.mode,
				})
				await manager.switchMode(metadata.mode)
			}

			// Build the generate request
			const request = this.buildGenerateRequest(systemPrompt, messages, metadata, sessionId!)

			mashLogger.debug(`Sending generate request`, {
				sessionId: request.session_id,
				promptLength: request.prompt.length,
				maxTokens: request.max_tokens,
				temperature: request.temperature,
			})

			// Make the streaming request
			const url = `${this.baseUrl}/generate`
			const response = await axios.post(url, request, {
				responseType: "stream",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				// Don't timeout on long generations
				timeout: 0,
			})

			mashLogger.debug(`Received response stream`)

			let inputTokens = 0
			let outputTokens = 0
			let buffer = ""
			let totalChunks = 0
			let textChunks = 0
			let firstChunkLogged = false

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

					// Parse SSE format
					if (line.startsWith("data: ")) {
						const dataStr = line.slice(6)

						// Check for [DONE] signal
						if (dataStr === "[DONE]") {
							mashLogger.debug(`Stream complete`, {
								totalChunks,
								textChunks,
								inputTokens,
								outputTokens,
							})
							break
						}

						try {
							const data = JSON.parse(dataStr)

							// Log first chunk structure for debugging
							if (!firstChunkLogged && data.text !== undefined) {
								firstChunkLogged = true
								mashLogger.debug(`First text chunk received`, {
									hasText: !!data.text,
									textLength: data.text?.length,
								})
							}

							// Handle different event types from the server
							if (data.text !== undefined) {
								textChunks++
								yield {
									type: "text",
									text: data.text,
								}
								outputTokens += data.tokens || 0
							}

							if (data.error) {
								mashLogger.error(`Server returned error`, data)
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
							mashLogger.error(`Failed to parse streaming data`, {
								error: e,
								dataPreview: dataStr.substring(0, 200),
							})
						}
					} else if (line.startsWith("event:")) {
						// Log SSE events
						mashLogger.debug(`SSE event received: ${line}`)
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

			// If we got no text chunks at all, that's a problem
			if (textChunks === 0) {
				mashLogger.warn(`No text chunks received from server`)
				yield {
					type: "error",
					error: "NO_RESPONSE",
					message: "The server returned no text response. Check server logs for errors.",
				}
			}
		} catch (error) {
			// Check if this is a connection error
			if (axios.isAxiosError(error)) {
				const errorDetails = {
					code: error.code,
					status: error.response?.status,
					statusText: error.response?.statusText,
					data: error.response?.data,
					url: error.config?.url,
				}

				mashLogger.error(`Request failed`, errorDetails)

				if (error.code === "ECONNREFUSED") {
					yield {
						type: "error",
						error: "MASHATTENTION_CONNECTION_FAILED",
						message: `Cannot connect to MashAttention server!\n\nThe server appears to be down.\nPlease start it with: python mashattention/server/shard_manager.py`,
					}
				} else if (error.response?.status === 404) {
					yield {
						type: "error",
						error: "ENDPOINT_NOT_FOUND",
						message: `Server endpoint not found (404).\n\nThe server may be running an incompatible version.\nEndpoint: ${error.config?.url}`,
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
				mashLogger.error(`Unexpected error`, error)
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
		mashLogger.info(`Including file as shard`, { path })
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

		mashLogger.info(`Created file shard`, { shardId: shard.id, path })

		// Add it to the session
		await this.client.mashShard(sessionId, shard.id)
		mashLogger.debug(`Added file shard to session`)
	}

	/**
	 * Remove a file shard from the current session
	 */
	async excludeFile(path: string): Promise<void> {
		mashLogger.info(`Excluding file from session`, { path })
		const manager = getMashAttentionModeManager()
		const sessionId = manager.getSessionId()

		if (!sessionId) {
			throw new Error("No active MashAttention session")
		}

		// Find the shard for this file
		// This would need to track path -> shardId mapping
		// For now, this is a placeholder
		mashLogger.warn(`File exclusion not yet implemented`, { path })
	}
}
