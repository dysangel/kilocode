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
			return {
				success: true,
				sessionId: response.data.session_id,
				message: `Session created: ${response.data.session_id}`,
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
				name: "test_shard",
				category: "scratchpad",
				content: `Test shard created at ${new Date().toISOString()}\nThis is a test from the debug panel.`,
				metadata: { source: "debug_panel" },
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
			// Check if the operation was successful based on response status and data
			const hasActiveShards = response.data.active_shards && response.data.active_shards.length > 0
			const success = response.status === 200 && hasActiveShards

			return {
				success: success,
				message: `Shard added. Active: ${response.data.active_shards?.length || 0}, Tokens: ${response.data.total_tokens || 0}`,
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
}

// Singleton
let handler: SimpleMashAttentionHandler | null = null

export function getSimpleMashAttentionHandler(): SimpleMashAttentionHandler {
	if (!handler) {
		handler = new SimpleMashAttentionHandler()
	}
	return handler
}
