/**
 * MashAttention Webview Bridge
 * Manages bidirectional communication between the extension and webview
 * Ensures proper initialization and message routing
 */

import * as vscode from "vscode"
import { getMashAttentionService } from "./MashAttentionService"

export interface MashAttentionMessage {
	type: "mashAttentionDebug"
	level?: "info" | "success" | "warning" | "error"
	message?: string
	details?: any
	status?: "checking" | "connected" | "disconnected"
	sessionId?: string | null
	activeShards?: string[]
}

export class MashAttentionWebviewBridge {
	private webview: vscode.Webview | null = null
	private outputChannel: vscode.OutputChannel
	private isInitialized = false
	private pendingMessages: MashAttentionMessage[] = []

	constructor() {
		this.outputChannel = vscode.window.createOutputChannel("MashAttention")
	}

	/**
	 * Initialize the bridge with a webview
	 */
	initialize(webview: vscode.Webview) {
		console.log("[MashAttention Bridge] Initializing with webview")
		this.webview = webview

		// Send any pending messages
		this.flushPendingMessages()

		// Send initial state
		if (!this.isInitialized) {
			this.isInitialized = true
			// Tell the UI we're ready
			this.sendMessage({
				type: "mashAttentionDebug",
				level: "info",
				message: "MashAttention bridge initialized",
			})

			// Automatically check connection status
			this.checkConnection()
		}
	}

	/**
	 * Reset the bridge (e.g., when webview is disposed)
	 */
	reset() {
		console.log("[MashAttention Bridge] Resetting")
		this.webview = null
		this.isInitialized = false
	}

	/**
	 * Send a message to the webview
	 */
	private sendMessage(message: MashAttentionMessage) {
		// Log to output channel
		if (message.message) {
			const level = (message.level || "info").toUpperCase()
			this.outputChannel.appendLine(`[${level}] ${message.message}`)
			if (message.details) {
				this.outputChannel.appendLine(`  Details: ${JSON.stringify(message.details, null, 2)}`)
			}
		}

		// Send to webview if available
		if (this.webview) {
			console.log("[MashAttention Bridge] Sending to webview:", message.message || "state update")
			this.webview.postMessage(message)
		} else {
			console.log("[MashAttention Bridge] Queueing message (no webview yet):", message.message || "state update")
			this.pendingMessages.push(message)
		}
	}

	/**
	 * Flush any pending messages to the webview
	 */
	private flushPendingMessages() {
		if (this.webview && this.pendingMessages.length > 0) {
			console.log(`[MashAttention Bridge] Flushing ${this.pendingMessages.length} pending messages`)
			for (const message of this.pendingMessages) {
				this.webview.postMessage(message)
			}
			this.pendingMessages = []
		}
	}

	/**
	 * Handle actions from the webview
	 */
	async handleAction(action: string) {
		console.log("[MashAttention Bridge] Handling action:", action)

		switch (action) {
			case "testConnection":
			case "checkConnection":
				await this.checkConnection()
				break

			case "createSession":
				await this.createSession()
				break

			case "createTestShard":
				await this.createTestShard()
				break

			case "resetSession":
				await this.resetSession()
				break

			default:
				this.sendMessage({
					type: "mashAttentionDebug",
					level: "warning",
					message: `Unknown action: ${action}`,
				})
		}
	}

	/**
	 * Check MashAttention connection status
	 */
	private async checkConnection() {
		const service = getMashAttentionService()

		try {
			this.sendMessage({
				type: "mashAttentionDebug",
				status: "checking",
				level: "info",
				message: "Checking MashAttention server...",
			})

			const isAvailable = await service.initialize()

			if (isAvailable) {
				this.sendMessage({
					type: "mashAttentionDebug",
					status: "connected",
					level: "success",
					message: "✓ MashAttention server connected!",
				})

				// Get session status
				try {
					const status = await service.getSessionStatus()
					if (status) {
						this.sendMessage({
							type: "mashAttentionDebug",
							sessionId: status.session_id,
							activeShards: status.active_shards.map((s) => s.id),
							level: "info",
							message: `Session active: ${status.session_id.slice(0, 12)}...`,
						})
					}
				} catch (error) {
					// Session might not exist yet, that's ok
					console.log("[MashAttention Bridge] No session yet")
				}
			} else {
				this.sendMessage({
					type: "mashAttentionDebug",
					status: "disconnected",
					level: "error",
					message: "✗ MashAttention server not available",
					details: {
						hint: "Make sure the server is running on http://localhost:8888",
						command: "python -m mashattention.server",
					},
				})
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : String(error)
			this.sendMessage({
				type: "mashAttentionDebug",
				status: "disconnected",
				level: "error",
				message: `Connection failed: ${errorMessage}`,
			})
		}
	}

	/**
	 * Create a new session
	 */
	private async createSession() {
		const service = getMashAttentionService()

		try {
			const success = await service.resetSession()
			if (success) {
				const status = await service.getSessionStatus()
				if (status) {
					this.sendMessage({
						type: "mashAttentionDebug",
						sessionId: status.session_id,
						activeShards: [],
						level: "success",
						message: "New session created",
					})
				}
			} else {
				this.sendMessage({
					type: "mashAttentionDebug",
					level: "error",
					message: "Failed to create session",
				})
			}
		} catch (error) {
			this.sendMessage({
				type: "mashAttentionDebug",
				level: "error",
				message: "Session creation failed",
				details: { error: error instanceof Error ? error.message : error },
			})
		}
	}

	/**
	 * Create a test shard
	 */
	private async createTestShard() {
		const service = getMashAttentionService()

		try {
			const testContent = `Test shard created at ${new Date().toISOString()}
This is a test shard for debugging MashAttention integration.`

			const shardId = await service.createShard(testContent, "scratchpad", "test_shard", {
				created_by: "debug_panel",
			})

			if (shardId) {
				this.sendMessage({
					type: "mashAttentionDebug",
					level: "success",
					message: `Test shard created: ${shardId.slice(0, 12)}...`,
				})

				// Add to session
				const added = await service.addShard(shardId)
				if (added) {
					const status = await service.getSessionStatus()
					if (status) {
						this.sendMessage({
							type: "mashAttentionDebug",
							activeShards: status.active_shards.map((s) => s.id),
							level: "success",
							message: "Shard added to session",
						})
					}
				}
			}
		} catch (error) {
			this.sendMessage({
				type: "mashAttentionDebug",
				level: "error",
				message: "Failed to create test shard",
				details: { error: error instanceof Error ? error.message : error },
			})
		}
	}

	/**
	 * Reset the session
	 */
	private async resetSession() {
		const service = getMashAttentionService()

		try {
			const success = await service.resetSession()
			if (success) {
				this.sendMessage({
					type: "mashAttentionDebug",
					sessionId: null,
					activeShards: [],
					level: "success",
					message: "Session reset successfully",
				})
			} else {
				this.sendMessage({
					type: "mashAttentionDebug",
					level: "error",
					message: "Failed to reset session",
				})
			}
		} catch (error) {
			this.sendMessage({
				type: "mashAttentionDebug",
				level: "error",
				message: "Session reset failed",
				details: { error: error instanceof Error ? error.message : error },
			})
		}
	}

	/**
	 * Dispose resources
	 */
	dispose() {
		this.outputChannel.dispose()
	}
}

// Singleton instance
let bridgeInstance: MashAttentionWebviewBridge | null = null

export function getMashAttentionBridge(): MashAttentionWebviewBridge {
	if (!bridgeInstance) {
		bridgeInstance = new MashAttentionWebviewBridge()
	}
	return bridgeInstance
}

export function disposeMashAttentionBridge() {
	if (bridgeInstance) {
		bridgeInstance.dispose()
		bridgeInstance = null
	}
}
