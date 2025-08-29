/**
 * Simple MashAttention Handler
 * Handles API requests from the webview since webviews can't directly access localhost
 */

import * as vscode from "vscode"
import axios from "axios"

class SimpleMashAttentionHandler {
	private baseUrl = "http://localhost:8888"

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
			const response = await axios.get(`${this.baseUrl}/health`)
			return {
				success: response.data.status === "healthy",
				message: "Server is healthy",
				details: response.data,
			}
		} catch (error) {
			return {
				success: false,
				message: "Connection failed",
				details: error instanceof Error ? error.message : error,
			}
		}
	}

	private async createSession() {
		try {
			const response = await axios.post(`${this.baseUrl}/sessions/create`, {
				model: "qwen2.5-coder:7b",
			})
			const data = response.data
			return {
				success: true,
				sessionId: data.session_id,
				windowSize: data.window_size,
				message: `Session created: ${data.session_id} (window: ${data.window_size} tokens)`,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to create session: ${error}`,
			}
		}
	}

	private async getSessionStatus(sessionId: string) {
		const response = await axios.get(`${this.baseUrl}/sessions/${sessionId}/status`)
		return response.data
	}

	private async createTestShard() {
		try {
			const response = await axios.post(`${this.baseUrl}/shards/create`, {
				name: "temp_debug_test",
				category: "scratchpad", // Using scratchpad as temporary category
				content: `[TEMPORARY TEST SHARD]\nCreated at ${new Date().toISOString()}\nThis is a temporary test shard from the debug panel.\nIt should be deleted after testing.`,
				metadata: {
					source: "debug_panel",
					temporary: true,
					purpose: "testing",
				},
			})
			return {
				success: true,
				shardId: response.data.id,
				message: `Shard created: ${response.data.id} (${response.data.token_count || "?"} tokens)`,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to create shard: ${error}`,
			}
		}
	}

	private async addShardToSession(sessionId: string, shardId: string) {
		try {
			const response = await axios.post(`${this.baseUrl}/sessions/${sessionId}/mash`, {
				add: [shardId],
			})

			const data = response.data

			return {
				success: true,
				message: `Shard added. Active: ${data.active_shards.length}, Tokens: ${data.total_context_tokens}`,
				activeShards: data.active_shards,
				totalTokens: data.total_context_tokens,
				shardsAdded: data.shards_added,
				shardsAddedCount: data.shards_added_count,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to add shard: ${error}`,
			}
		}
	}

	private async deleteSession(sessionId: string) {
		await axios.delete(`${this.baseUrl}/sessions/${sessionId}`)
		return { success: true }
	}

	private async deleteShard(shardId: string) {
		await axios.delete(`${this.baseUrl}/shards/${shardId}`)
		return { success: true }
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

			const response = await axios.get(`${this.baseUrl}/sessions/${sessionId}/status`)
			return {
				success: true,
				...response.data,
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
			const response = await axios.get(`${this.baseUrl}/shards/list`, { params })
			return {
				success: true,
				shards: response.data.shards || [],
				total: response.data.total || 0,
			}
		} catch (error) {
			return {
				success: false,
				message: `Failed to list shards: ${error}`,
			}
		}
	}

	private async getShardDetails(shardId: string) {
		try {
			const response = await axios.get(`${this.baseUrl}/shards/${shardId}`)
			return {
				success: true,
				...response.data,
			}
		} catch (error) {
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
