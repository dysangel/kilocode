/**
 * MashAttention HTTP Client
 * Provides low-level API access to the Shard Manager service
 */

import axios, { AxiosInstance, AxiosError } from "axios"
import { mashLogger } from "./MashAttentionLogger"
import {
	MashAttentionConfig,
	ShardCreateRequest,
	ShardResponse,
	SessionCreateRequest,
	SessionResponse,
	SessionStatus,
	MashOperation,
	MashResponse,
	GenerateRequest,
	GenerateResponse,
	HealthResponse,
	ShardListResponse,
	ShardDetails,
	ShardCategory,
} from "./types"

export class MashAttentionClient {
	private client: AxiosInstance
	private config: MashAttentionConfig
	private isHealthy: boolean = false
	private lastHealthCheck: number = 0
	private readonly HEALTH_CHECK_INTERVAL = 30000 // 30 seconds

	constructor(config: MashAttentionConfig) {
		this.config = config
		this.client = axios.create({
			baseURL: config.baseUrl,
			timeout: config.timeout || 300000, // Default 5 minutes for LLM processing
			headers: {
				"Content-Type": "application/json",
			},
		})

		// Add debug logging if enabled
		if (config.debug) {
			this.client.interceptors.request.use((request) => {
				console.debug("[MashAttention] Request:", request.method?.toUpperCase(), request.url, request.data)
				return request
			})

			this.client.interceptors.response.use(
				(response) => {
					console.debug("[MashAttention] Response:", response.status, response.data)
					return response
				},
				(error) => {
					console.error("[MashAttention] Error:", error.response?.status, error.response?.data)
					return Promise.reject(error)
				},
			)
		}
	}

	/**
	 * Check if the MashAttention service is healthy
	 */
	async checkHealth(): Promise<HealthResponse | null> {
		try {
			const response = await this.client.get<HealthResponse>("/health")
			this.isHealthy = response.data.status === "healthy"
			this.lastHealthCheck = Date.now()
			return response.data
		} catch (error) {
			this.isHealthy = false
			// Always log for debugging during development
			if (this.config.debug !== false) {
				console.error("[MashAttention] Health check failed:", error)
				if (axios.isAxiosError(error)) {
					console.error("[MashAttention] URL:", this.config.baseUrl + "/health")
					console.error("[MashAttention] Error code:", error.code)
					console.error("[MashAttention] Error message:", error.message)
				}
			}
			throw error // Re-throw to be caught by handler
		}
	}

	/**
	 * Check if service is available (with caching)
	 */
	async isAvailable(): Promise<boolean> {
		// Use cached health status if recent
		if (Date.now() - this.lastHealthCheck < this.HEALTH_CHECK_INTERVAL) {
			return this.isHealthy
		}

		try {
			const health = await this.checkHealth()
			return health?.status === "healthy"
		} catch (error) {
			console.error("[MashAttention] isAvailable check failed")
			return false
		}
	}

	/**
	 * Create or retrieve a shard
	 */
	async createShard(request: ShardCreateRequest): Promise<ShardResponse> {
		try {
			const response = await this.client.post<ShardResponse>("/shards/create", request)
			return response.data
		} catch (error) {
			this.handleError("createShard", error)
			throw error
		}
	}

	/**
	 * List available shards
	 */
	async listShards(params?: {
		category?: ShardCategory
		project_id?: string
		tags?: string
		limit?: number
		offset?: number
	}): Promise<ShardListResponse> {
		try {
			const response = await this.client.get<ShardListResponse>("/shards/list", { params })
			return response.data
		} catch (error) {
			this.handleError("listShards", error)
			throw error
		}
	}

	/**
	 * Get detailed information about a shard
	 */
	async getShard(shardId: string): Promise<ShardDetails> {
		try {
			const response = await this.client.get<ShardDetails>(`/shards/${shardId}`)
			return response.data
		} catch (error) {
			this.handleError("getShard", error)
			throw error
		}
	}

	/**
	 * Delete a shard
	 */
	async deleteShard(shardId: string): Promise<void> {
		try {
			await this.client.delete(`/shards/${shardId}`)
		} catch (error) {
			this.handleError("deleteShard", error)
			throw error
		}
	}

	/**
	 * Create a new session
	 */
	async createSession(request: SessionCreateRequest): Promise<SessionResponse> {
		try {
			const response = await this.client.post<SessionResponse>("/sessions/create", request)
			return response.data
		} catch (error) {
			this.handleError("createSession", error)
			throw error
		}
	}

	/**
	 * Get session status
	 */
	async getSessionStatus(sessionId: string): Promise<SessionStatus> {
		try {
			const response = await this.client.get<SessionStatus>(`/sessions/${sessionId}/status`)
			return response.data
		} catch (error) {
			this.handleError("getSessionStatus", error)
			throw error
		}
	}

	/**
	 * Mash shards into session (add/remove shards)
	 */
	async mashShards(sessionId: string, operation: MashOperation): Promise<MashResponse> {
		try {
			const response = await this.client.post<MashResponse>(`/sessions/${sessionId}/mash`, operation)
			return response.data
		} catch (error) {
			this.handleError("mashShards", error)
			throw error
		}
	}

	/**
	 * Add a single shard to session (helper method)
	 */
	async mashShard(sessionId: string, shardId: string): Promise<MashResponse> {
		return this.mashShards(sessionId, { add: [shardId] })
	}

	/**
	 * Remove a single shard from session (helper method)
	 */
	async unmashShard(sessionId: string, shardId: string): Promise<MashResponse> {
		return this.mashShards(sessionId, { remove: [shardId] })
	}

	/**
	 * Delete a session
	 */
	async deleteSession(sessionId: string): Promise<void> {
		try {
			await this.client.delete(`/sessions/${sessionId}`)
		} catch (error) {
			this.handleError("deleteSession", error)
			throw error
		}
	}

	/**
	 * Generate text using session context
	 */
	async generate(request: GenerateRequest): Promise<GenerateResponse | ReadableStream> {
		try {
			if (request.stream) {
				// For streaming, we'll need to handle server-sent events
				// This is a simplified version - you might want to use a proper SSE library
				const response = await this.client.post("/generate", request, {
					responseType: "stream",
				})
				return response.data as ReadableStream
			} else {
				const response = await this.client.post<GenerateResponse>("/generate", request)
				return response.data
			}
		} catch (error) {
			this.handleError("generate", error)
			throw error
		}
	}

	/**
	 * Handle and log errors consistently
	 */
	private handleError(operation: string, error: any): void {
		if (axios.isAxiosError(error)) {
			const axiosError = error as AxiosError
			const responseData = axiosError.response?.data as any

			// Special handling for 422 validation errors
			if (axiosError.response?.status === 422) {
				console.error(`[MashAttention] ${operation} validation error (422):`)
				if (responseData?.detail) {
					// FastAPI validation errors come as detail array
					if (Array.isArray(responseData.detail)) {
						console.error("  Validation errors:")
						responseData.detail.forEach((err: any) => {
							const field = err.loc ? err.loc.join(".") : "unknown"
							console.error(`    - Field '${field}': ${err.msg} (type: ${err.type})`)
							if (err.ctx) {
								console.error(`      Context:`, err.ctx)
							}
						})
					} else {
						console.error(`  Detail: ${responseData.detail}`)
					}
				} else {
					console.error(`  Full response:`, JSON.stringify(responseData, null, 2))
				}
			} else {
				console.error(`[MashAttention] ${operation} failed:`, {
					status: axiosError.response?.status,
					statusText: axiosError.response?.statusText,
					data: responseData || axiosError.message,
					url: axiosError.config?.url,
				})
			}
		} else {
			console.error(`[MashAttention] ${operation} failed:`, error)
		}
	}
}

/**
 * Create a singleton instance for easy access
 */
let clientInstance: MashAttentionClient | null = null

export function getMashAttentionClient(config?: MashAttentionConfig): MashAttentionClient | null {
	if (!config && !clientInstance) {
		return null
	}

	if (config && (!clientInstance || config.baseUrl !== clientInstance["config"].baseUrl)) {
		clientInstance = new MashAttentionClient(config)
	}

	return clientInstance
}

/**
 * Quick detection function to check if MashAttention is available at a URL
 */
export async function detectMashAttention(baseUrl: string, timeout: number = 1000): Promise<boolean> {
	try {
		const client = new MashAttentionClient({ baseUrl, timeout })
		return await client.isAvailable()
	} catch {
		return false
	}
}
