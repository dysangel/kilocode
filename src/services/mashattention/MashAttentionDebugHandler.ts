/**
 * MashAttention Debug Handler
 * Handles debug messages between the webview and MashAttention service
 */

import * as vscode from "vscode"
import { getMashAttentionService } from "./MashAttentionService"

export class MashAttentionDebugHandler {
	private webview: vscode.Webview | null = null
	private outputChannel: vscode.OutputChannel

	constructor() {
		this.outputChannel = vscode.window.createOutputChannel("MashAttention Debug")
	}

	/**
	 * Set the webview for sending debug messages
	 */
	setWebview(webview: vscode.Webview) {
		console.log("[MashAttention Debug] Setting webview")
		this.webview = webview
	}

	/**
	 * Send a debug log to the webview
	 */
	private sendLog(level: "info" | "success" | "warning" | "error", message: string, details?: any) {
		// Log to VS Code output channel
		const timestamp = new Date().toISOString()
		this.outputChannel.appendLine(`[${timestamp}] [${level.toUpperCase()}] ${message}`)
		if (details) {
			this.outputChannel.appendLine(`  Details: ${JSON.stringify(details, null, 2)}`)
		}

		// Send to webview if available
		if (this.webview) {
			console.log("[MashAttention Debug] Sending to webview:", { level, message })
			this.webview.postMessage({
				type: "mashAttentionDebug",
				level,
				message,
				details,
			})
		} else {
			console.log("[MashAttention Debug] No webview available to send:", { level, message })
		}
	}

	/**
	 * Handle actions from the webview
	 */
	async handleAction(action: string) {
		console.log("[MashAttention DebugHandler] handleAction called with:", action)
		const service = getMashAttentionService()

		switch (action) {
			case "testConnection":
				console.log("[MashAttention DebugHandler] Testing connection...")
				await this.testConnection()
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
				this.sendLog("warning", `Unknown action: ${action}`)
		}
	}

	/**
	 * Test MashAttention connection
	 */
	private async testConnection() {
		console.log("[MashAttention DebugHandler] testConnection started")
		const service = getMashAttentionService()
		console.log("[MashAttention DebugHandler] Got service:", service ? "yes" : "no")

		try {
			this.sendLog("info", "Testing MashAttention connection to http://localhost:8888...")
			console.log("[MashAttention DebugHandler] Sent initial log")

			// Update status to checking
			if (this.webview) {
				this.webview.postMessage({
					type: "mashAttentionDebug",
					status: "checking",
					level: "info",
					message: "Checking server connection...",
				})
			}

			const isAvailable = await service.initialize()

			if (isAvailable) {
				this.sendLog("success", "✓ MashAttention server connected!", {
					endpoint: "http://localhost:8888",
				})

				// Send connection status
				if (this.webview) {
					this.webview.postMessage({
						type: "mashAttentionDebug",
						status: "connected",
						level: "success",
						message: "Server connection established",
					})
				}

				// Get session status if available
				try {
					const status = await service.getSessionStatus()
					if (status) {
						this.sendLog("info", `Session active: ${status.session_id}`, {
							shards: status.active_shards.length,
							tokens: status.total_context_tokens,
							window: `${status.window_usage}/${status.window_size}`,
						})

						if (this.webview) {
							this.webview.postMessage({
								type: "mashAttentionDebug",
								sessionId: status.session_id,
								activeShards: status.active_shards.map((s) => s.id),
								level: "info",
								message: "Session status retrieved",
							})
						}
					}
				} catch (sessionError) {
					this.sendLog("warning", "Could not get session status", {
						error: sessionError instanceof Error ? sessionError.message : sessionError,
					})
				}
			} else {
				this.sendLog("error", "✗ MashAttention server not available", {
					hint: "Make sure the server is running on http://localhost:8888",
					command: "Run: python -m mashattention.server",
				})

				if (this.webview) {
					this.webview.postMessage({
						type: "mashAttentionDebug",
						status: "disconnected",
						level: "error",
						message: "Server not available at http://localhost:8888",
					})
				}
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : String(error)
			const errorDetails: any = {
				message: errorMessage,
				hint: "Check if the MashAttention server is running",
			}

			// Check for common connection errors
			if (errorMessage.includes("ECONNREFUSED")) {
				errorDetails.hint = "Server is not running. Start it with: python -m mashattention.server"
				errorDetails.port = 8888
			} else if (errorMessage.includes("ETIMEDOUT")) {
				errorDetails.hint = "Connection timed out. Server may be slow or unresponsive"
			}

			this.sendLog("error", `✗ Connection failed: ${errorMessage}`, errorDetails)

			if (this.webview) {
				this.webview.postMessage({
					type: "mashAttentionDebug",
					status: "disconnected",
					level: "error",
					message: `Connection failed: ${errorMessage}`,
					details: errorDetails,
				})
			}
		}
	}

	/**
	 * Create a new session
	 */
	private async createSession() {
		const service = getMashAttentionService()

		try {
			if (!service.getAvailability()) {
				await service.initialize()
			}

			const success = await service.resetSession()
			if (success) {
				this.sendLog("success", "New session created")

				const status = await service.getSessionStatus()
				if (status && this.webview) {
					this.webview.postMessage({
						type: "mashAttentionDebug",
						sessionId: status.session_id,
						activeShards: [],
						level: "success",
						message: "Session created successfully",
					})
				}
			} else {
				this.sendLog("error", "Failed to create session")
			}
		} catch (error) {
			this.sendLog("error", "Session creation failed", {
				error: error instanceof Error ? error.message : error,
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
This is a test shard for debugging MashAttention integration.
It contains some sample content to verify shard creation and caching.`

			const shardId = await service.createShard(testContent, "scratchpad", "test_shard", {
				created_by: "debug_panel",
				timestamp: new Date().toISOString(),
			})

			if (shardId) {
				this.sendLog("success", `Test shard created: ${shardId}`, {
					category: "scratchpad",
					name: "test_shard",
				})

				// Try to add it to the session
				const added = await service.addShard(shardId)
				if (added) {
					this.sendLog("success", "Shard added to session")

					const status = await service.getSessionStatus()
					if (status && this.webview) {
						this.webview.postMessage({
							type: "mashAttentionDebug",
							activeShards: status.active_shards.map((s) => s.id),
							level: "info",
							message: "Shard added to active session",
						})
					}
				}
			} else {
				this.sendLog("error", "Failed to create test shard")
			}
		} catch (error) {
			this.sendLog("error", "Shard creation failed", {
				error: error instanceof Error ? error.message : error,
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
				this.sendLog("success", "Session reset successfully")

				if (this.webview) {
					this.webview.postMessage({
						type: "mashAttentionDebug",
						sessionId: null,
						activeShards: [],
						level: "success",
						message: "Session has been reset",
					})
				}
			} else {
				this.sendLog("error", "Failed to reset session")
			}
		} catch (error) {
			this.sendLog("error", "Session reset failed", {
				error: error instanceof Error ? error.message : error,
			})
		}
	}

	/**
	 * Dispose of resources
	 */
	dispose() {
		this.outputChannel.dispose()
	}
}

// Singleton instance
let debugHandler: MashAttentionDebugHandler | null = null

export function getMashAttentionDebugHandler(): MashAttentionDebugHandler {
	if (!debugHandler) {
		debugHandler = new MashAttentionDebugHandler()
	}
	return debugHandler
}

export function disposeMashAttentionDebugHandler() {
	if (debugHandler) {
		debugHandler.dispose()
		debugHandler = null
	}
}
