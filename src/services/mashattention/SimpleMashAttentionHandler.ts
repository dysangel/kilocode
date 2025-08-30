/**
 * Simple MashAttention Handler
 * Handles API requests from the webview since webviews can't directly access localhost
 */

import * as vscode from "vscode"
import { MashAttentionClient } from "./MashAttentionClient"
import { mashLogger } from "./MashAttentionLogger"

class SimpleMashAttentionHandler {
	private baseUrl = "http://localhost:8888"
	private client: MashAttentionClient

	constructor() {
		this.client = new MashAttentionClient({
			baseUrl: this.baseUrl,
			timeout: 300000, // 5 minutes for LLM processing
			debug: true,
		})
	}

	async handleMessage(action: string, data?: any): Promise<any> {
		try {
			switch (action) {
				case "testConnection":
					return await this.testConnection()

				case "createSession":
					return await this.createSession()

				case "getSessionStatus":
					return await this.getSessionStatus(data.sessionId)

				case "createTestShard":
					return await this.createTestShard()

				case "addShardToSession":
					return await this.addShardToSession(data.sessionId, data.shardId)

				case "deleteSession":
					return await this.deleteSession(data.sessionId)

				case "deleteShard":
					return await this.deleteShard(data.shardId)

				case "getModeInfo":
					return await this.getModeInfo()

				case "getSessionInfo":
					return await this.getSessionInfo()

				case "listShards":
					return await this.listShards(data)

				case "getShardDetails":
					return await this.getShardDetails(data.shardId)

				default:
					return { success: false, message: `Unknown action: ${action}` }
			}
		} catch (error) {
			return {
				success: false,
				message: error instanceof Error ? error.message : String(error),
			}
		}
	}

	private async testConnection() {
		try {
			const health = await this.client.checkHealth()
			return {
				success: health?.status === "healthy",
				message: health?.status === "healthy" ? "Server is healthy" : "Server is not healthy",
				details: health,
			}
		} catch (error) {
			mashLogger.error("Connection test failed", error)
			return {
				success: false,
				message: "Connection failed",
				details: error instanceof Error ? error.message : error,
			}
		}
	}

	private async createSession() {
		try {
			const response = await this.client.createSession({
				name: "debug_session",
				project_id: "mashcode_debug",
				window_size: 16384,
			})
			return {
				success: true,
				sessionId: response.session_id,
				windowSize: response.window_size,
				message: `Session created: ${response.session_id} (window: ${response.window_size} tokens)`,
			}
		} catch (error) {
			mashLogger.error("Failed to create session", error)
			return {
				success: false,
				message: `Failed to create session: ${error}`,
			}
		}
	}

	private async getSessionStatus(sessionId: string) {
		try {
			return await this.client.getSessionStatus(sessionId)
		} catch (error) {
			mashLogger.error("Failed to get session status", error)
			throw error
		}
	}

	private async createTestShard() {
		try {
			const response = await this.client.createShard({
				name: "temp_debug_test",
				category: "test", // Using test category for debug panel
				content: `[TEMPORARY TEST SHARD]\nCreated at ${new Date().toISOString()}\nThis is a temporary test shard from the debug panel.\nIt should be deleted after testing.`,
				project_id: "mashcode_debug",
				metadata: {
					source: "debug_panel",
					temporary: true,
					purpose: "testing",
				},
			})
			return {
				success: true,
				shardId: response.id,
				message: `Shard created: ${response.id} (${response.tokens || "?"} tokens)`,
			}
		} catch (error) {
			mashLogger.error("Failed to create test shard", error)
			return {
				success: false,
				message: `Failed to create shard: ${error}`,
			}
		}
	}

	private async addShardToSession(sessionId: string, shardId: string) {
		try {
			const response = await this.client.mashShard(sessionId, shardId)

			return {
				success: true,
				message: `Shard added. Active: ${response.active_shards.length}, Tokens: ${response.total_context_tokens}`,
				activeShards: response.active_shards,
				totalTokens: response.total_context_tokens,
				shardsAdded: response.shards_added,
				shardsAddedCount: response.shards_added_count,
			}
		} catch (error) {
			mashLogger.error("Failed to add shard to session", error)
			return {
				success: false,
				message: `Failed to add shard: ${error}`,
			}
		}
	}

	private async deleteSession(sessionId: string) {
		try {
			await this.client.deleteSession(sessionId)
			return { success: true }
		} catch (error) {
			mashLogger.error("Failed to delete session", error)
			throw error
		}
	}

	private async deleteShard(shardId: string) {
		try {
			await this.client.deleteShard(shardId)
			return { success: true }
		} catch (error) {
			mashLogger.error("Failed to delete shard", error)
			throw error
		}
	}

	private async getModeInfo() {
		try {
			const { getMashAttentionModeManager } = await import("./MashAttentionModeManager")
			const manager = getMashAttentionModeManager()
			const sessionId = manager.getSessionId()

			if (!sessionId) {
				return {
					success: false,
					message: "No active session",
				}
			}

			const currentMode = manager.getCurrentMode()
			const context = await manager.getModeContext()

			return {
				success: true,
				mode: currentMode,
				sessionId: sessionId,
				systemShard: context?.systemShard,
				contextShards: context?.contextShards || [],
				windowSize: context?.windowSize || 0,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to get mode info: ${error}`,
			}
		}
	}

	private async getSessionInfo() {
		try {
			const { getMashAttentionModeManager } = await import("./MashAttentionModeManager")
			const manager = getMashAttentionModeManager()
			const sessionId = manager.getSessionId()

			if (!sessionId) {
				return {
					success: false,
					message: "No active session",
				}
			}

			const response = await this.client.getSessionStatus(sessionId)
			return {
				success: true,
				...response,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to get session info: ${error}`,
			}
		}
	}

	private async listShards(params?: any) {
		try {
			const response = await this.client.listShards(params)
			return {
				success: true,
				shards: response.shards || [],
				total: response.total || 0,
			}
		} catch (error) {
			mashLogger.error("Failed to list shards", error)
			return {
				success: false,
				message: `Failed to list shards: ${error}`,
			}
		}
	}

	private async getShardDetails(shardId: string) {
		try {
			const response = await this.client.getShard(shardId)
			return {
				success: true,
				...response,
			}
		} catch (error) {
			mashLogger.error("Failed to get shard details", error)
			return {
				success: false,
				message: `Failed to get shard details: ${error}`,
			}
		}
	}
}

// Singleton
let handler: SimpleMashAttentionHandler | null = null

export function getSimpleMashAttentionHandler(): SimpleMashAttentionHandler {
	if (!handler) {
		handler = new SimpleMashAttentionHandler()
	}
	return handler
}
