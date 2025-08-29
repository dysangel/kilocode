import React, { useState, useRef, useEffect } from "react"
import { Zap, Play, Trash2, RefreshCw, Check, X } from "lucide-react"
import { Button } from "@src/components/ui"
import { Section } from "./Section"
import { SectionHeader } from "./SectionHeader"
import { vscode } from "../../utils/vscode"

// Simple API client that uses VSCode message passing
class SimpleAPIClient {
	private requestId = 0
	private pendingRequests = new Map<number, { resolve: (value: any) => void; reject: (reason?: any) => void }>()

	constructor() {
		// Listen for responses from the extension
		window.addEventListener("message", (event) => {
			const message = event.data
			if (message.type === "mashattentionResponse" && message.requestId) {
				const requestId = parseInt(message.requestId, 10)
				const pending = this.pendingRequests.get(requestId)
				if (pending) {
					pending.resolve(message.result)
					this.pendingRequests.delete(requestId)
				}
			}
		})
	}

	private async sendMessage(action: string, data?: any): Promise<any> {
		const requestId = ++this.requestId

		return new Promise((resolve, reject) => {
			this.pendingRequests.set(requestId, { resolve, reject })

			// Send message to extension
			vscode.postMessage({
				type: "mashAttention",
				action,
				data,
				requestId: String(requestId),
			})

			// Timeout after 10 seconds
			setTimeout(() => {
				if (this.pendingRequests.has(requestId)) {
					this.pendingRequests.delete(requestId)
					reject(new Error("Request timeout"))
				}
			}, 10000)
		})
	}

	async testConnection(): Promise<{ success: boolean; message: string; details?: any }> {
		return this.sendMessage("testConnection")
	}

	async createSession(): Promise<{ success: boolean; sessionId?: string; message: string }> {
		return this.sendMessage("createSession")
	}

	async getSessionStatus(sessionId: string): Promise<any> {
		return this.sendMessage("getSessionStatus", { sessionId })
	}

	async createTestShard(): Promise<{ success: boolean; shardId?: string; message: string }> {
		return this.sendMessage("createTestShard")
	}

	async addShardToSession(sessionId: string, shardId: string): Promise<{ success: boolean; message: string }> {
		return this.sendMessage("addShardToSession", { sessionId, shardId })
	}

	async deleteSession(sessionId: string): Promise<void> {
		await this.sendMessage("deleteSession", { sessionId })
	}

	async deleteShard(shardId: string): Promise<any> {
		return this.sendMessage("deleteShard", { shardId })
	}

	async getModeInfo(): Promise<any> {
		return this.sendMessage("getModeInfo")
	}

	async getSessionInfo(): Promise<any> {
		return this.sendMessage("getSessionInfo")
	}

	async listShards(params?: any): Promise<any> {
		return this.sendMessage("listShards", params)
	}

	async getShardDetails(shardId: string): Promise<any> {
		return this.sendMessage("getShardDetails", { shardId })
	}
}

interface LogEntry {
	timestamp: string
	level: "info" | "success" | "warning" | "error"
	message: string
	details?: any
}

export const SimpleMashAttentionDebug: React.FC = () => {
	const [logs, setLogs] = useState<LogEntry[]>([])
	const [serverStatus, setServerStatus] = useState<"checking" | "connected" | "disconnected">("checking")
	const [sessionId, setSessionId] = useState<string | null>(null)
	const [shardIds, setShardIds] = useState<string[]>([])
	const [isWorking, setIsWorking] = useState(false)
	const [modeInfo, setModeInfo] = useState<any>(null)
	const [sessionInfo, setSessionInfo] = useState<any>(null)
	const [_shardList, setShardList] = useState<any[]>([])
	const [_selectedShard, setSelectedShard] = useState<any>(null)
	const consoleRef = useRef<HTMLDivElement>(null)
	const client = useRef(new SimpleAPIClient())

	// Auto-scroll console
	useEffect(() => {
		if (consoleRef.current) {
			consoleRef.current.scrollTop = consoleRef.current.scrollHeight
		}
	}, [logs])

	// Test connection on mount
	useEffect(() => {
		testConnection()
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	// Refresh mode info periodically
	useEffect(() => {
		if (serverStatus === "connected") {
			refreshModeInfo()
			const interval = setInterval(refreshModeInfo, 5000) // Every 5 seconds
			return () => clearInterval(interval)
		}
	}, [serverStatus])

	const addLog = (level: LogEntry["level"], message: string, details?: any) => {
		setLogs((prev) => [
			...prev.slice(-100),
			{
				timestamp: new Date().toLocaleTimeString(),
				level,
				message,
				details,
			},
		])
	}

	const testConnection = async () => {
		setIsWorking(true)
		addLog("info", "Testing connection to MashAttention server...")

		const result = await client.current.testConnection()

		if (result.success) {
			setServerStatus("connected")
			addLog("success", "✅ " + result.message, result.details)
		} else {
			setServerStatus("disconnected")
			addLog("error", "❌ " + result.message, result.details)
		}

		setIsWorking(false)
	}

	const createSession = async () => {
		setIsWorking(true)
		addLog("info", "Creating new session...")

		const result = await client.current.createSession()

		if (result.success && result.sessionId) {
			setSessionId(result.sessionId)
			addLog("success", "✅ " + result.message)
		} else {
			addLog("error", "❌ " + result.message)
		}

		setIsWorking(false)
	}

	const createTestShard = async () => {
		if (!sessionId) {
			addLog("warning", "Create a session first!")
			return
		}

		setIsWorking(true)
		addLog("info", "Creating test shard...")

		const shardResult = await client.current.createTestShard()

		if (shardResult.success && shardResult.shardId) {
			addLog("success", "✅ " + shardResult.message)

			// Add to session
			addLog("info", "Adding shard to session...")
			const addResult = await client.current.addShardToSession(sessionId, shardResult.shardId)

			if (addResult.success) {
				setShardIds((prev) => [...prev, shardResult.shardId!])
				addLog("success", "✅ " + addResult.message)
			} else {
				addLog("error", "❌ " + addResult.message)
			}
		} else {
			addLog("error", "❌ " + shardResult.message)
		}

		setIsWorking(false)
	}

	const resetAll = async () => {
		setIsWorking(true)
		addLog("info", "Cleaning up...")

		try {
			// Delete shards
			for (const shardId of shardIds) {
				await client.current.deleteShard(shardId)
				addLog("info", `Deleted shard ${shardId}`)
			}

			// Delete session
			if (sessionId) {
				await client.current.deleteSession(sessionId)
				addLog("info", `Deleted session ${sessionId}`)
			}

			setSessionId(null)
			setShardIds([])
			addLog("success", "✅ Cleanup complete")
		} catch (error) {
			addLog("error", `Cleanup failed: ${error}`)
		}

		setIsWorking(false)
	}

	const clearLogs = () => {
		setLogs([])
		addLog("info", "Console cleared")
	}

	const refreshModeInfo = async () => {
		try {
			const info = await client.current.getModeInfo()
			if (info.success) {
				setModeInfo(info)
			}

			const sessionData = await client.current.getSessionInfo()
			if (sessionData.success) {
				setSessionInfo(sessionData)
			}
		} catch (error) {
			console.error("Failed to refresh mode info:", error)
		}
	}

	const listShards = async () => {
		setIsWorking(true)
		addLog("info", "Fetching shard list...")

		const result = await client.current.listShards({ category: "scratchpad", limit: 100 }) // List scratchpad (temp) shards

		if (result.success) {
			setShardList(result.shards)
			addLog("success", `✅ Found ${result.shards.length} shards (${result.total} total)`)

			// Log shard summary
			const categories = result.shards.reduce((acc: any, shard: any) => {
				acc[shard.category] = (acc[shard.category] || 0) + 1
				return acc
			}, {})

			addLog("info", `Categories: ${JSON.stringify(categories)}`)
		} else {
			addLog("error", `❌ ${result.message}`)
		}

		setIsWorking(false)
	}

	const _inspectShard = async (shardId: string) => {
		setIsWorking(true)
		addLog("info", `Inspecting shard ${shardId}...`)

		const result = await client.current.getShardDetails(shardId)

		if (result.success) {
			setSelectedShard(result)
			addLog("success", `✅ Shard details retrieved`)
			addLog("info", `Name: ${result.name}`, {
				category: result.category,
				tokens: result.token_count,
				created: result.created_at,
				content_preview: result.content?.substring(0, 200) + "...",
			})
		} else {
			addLog("error", `❌ ${result.message}`)
		}

		setIsWorking(false)
	}

	const clearAllShards = async () => {
		if (!confirm("Are you sure you want to delete ALL shards? This cannot be undone!")) {
			return
		}

		setIsWorking(true)
		addLog("warning", "⚠️ Clearing all shards...")

		// First, list all shards
		const listResult = await client.current.listShards({ limit: 1000 })

		if (!listResult.success) {
			addLog("error", `❌ Failed to list shards: ${listResult.message}`)
			setIsWorking(false)
			return
		}

		addLog("info", `Found ${listResult.shards.length} shards to delete`)

		// Delete each shard
		let deleted = 0
		let failed = 0

		for (const shard of listResult.shards) {
			try {
				await client.current.deleteShard(shard.id)
				deleted++
				if (deleted % 10 === 0) {
					addLog("info", `Deleted ${deleted}/${listResult.shards.length} shards...`)
				}
			} catch (error) {
				failed++
				addLog("warning", `Failed to delete shard ${shard.id}: ${error}`)
			}
		}

		addLog("success", `✅ Deleted ${deleted} shards, ${failed} failed`)
		setShardList([])
		setShardIds([])
		setIsWorking(false)
	}

	const getStatusIcon = () => {
		switch (serverStatus) {
			case "connected":
				return <Check className="w-4 h-4 text-green-500" />
			case "disconnected":
				return <X className="w-4 h-4 text-red-500" />
			default:
				return <RefreshCw className="w-4 h-4 animate-spin opacity-50" />
		}
	}

	const getLogColor = (level: LogEntry["level"]) => {
		switch (level) {
			case "success":
				return "text-green-500"
			case "warning":
				return "text-yellow-500"
			case "error":
				return "text-red-500"
			default:
				return "text-vscode-foreground opacity-80"
		}
	}

	return (
		<div>
			<SectionHeader>
				<div className="flex items-center gap-2">
					<Zap className="w-4" />
					<div>MashAttention Debug (Simple)</div>
				</div>
			</SectionHeader>

			<Section>
				{/* Status Bar */}
				<div className="mb-4 p-3 bg-vscode-editor-background rounded border border-vscode-panel-border">
					<div className="flex flex-col gap-2">
						<div className="flex items-center justify-between">
							<div className="flex items-center gap-4">
								<div className="flex items-center gap-2">
									{getStatusIcon()}
									<span className="text-sm">
										Server: <strong>{serverStatus}</strong>
									</span>
								</div>
								{sessionId && (
									<span className="text-sm opacity-70">
										Session: <code className="text-xs">{sessionId.slice(0, 12)}...</code>
									</span>
								)}
								{shardIds.length > 0 && (
									<span className="text-sm opacity-70">
										Shards: <strong>{shardIds.length}</strong>
									</span>
								)}
							</div>
						</div>

						{/* Mode Info */}
						{modeInfo && modeInfo.success && (
							<div className="flex items-center gap-4 text-sm opacity-80">
								<span>
									Mode: <strong className="text-blue-400">{modeInfo.mode}</strong>
								</span>
								{modeInfo.systemShard && (
									<span>
										System:{" "}
										<code className="text-xs">{modeInfo.systemShard.tokenCount} tokens</code>
									</span>
								)}
								<span>
									Context: <strong>{modeInfo.contextShards.length}</strong> shards
								</span>
								{sessionInfo && (
									<span>
										Total: <strong>{sessionInfo.total_tokens || 0}</strong> tokens
									</span>
								)}
							</div>
						)}
					</div>
				</div>

				{/* Action Buttons */}
				<div className="mb-4">
					<div className="flex flex-wrap gap-2">
						<Button
							variant="secondary"
							size="sm"
							onClick={testConnection}
							disabled={isWorking}
							className="flex items-center gap-1">
							<RefreshCw className={`w-3 h-3 ${isWorking ? "animate-spin" : ""}`} />
							Test Connection
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={createSession}
							disabled={isWorking || serverStatus !== "connected"}
							className="flex items-center gap-1">
							<Play className="w-3 h-3" />
							Create Session
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={createTestShard}
							disabled={isWorking || !sessionId}
							className="flex items-center gap-1">
							<Zap className="w-3 h-3" />
							Create Temp Shard
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={resetAll}
							disabled={isWorking || (!sessionId && shardIds.length === 0)}
							className="flex items-center gap-1">
							<Trash2 className="w-3 h-3" />
							Reset All
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={listShards}
							disabled={isWorking || serverStatus !== "connected"}
							className="flex items-center gap-1">
							<RefreshCw className="w-3 h-3" />
							List Temp Shards
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={clearAllShards}
							disabled={isWorking || serverStatus !== "connected"}
							className="flex items-center gap-1 text-red-500 hover:text-red-600">
							<Trash2 className="w-3 h-3" />
							Clear ALL Shards
						</Button>
					</div>
				</div>

				{/* Console */}
				<div className="border border-vscode-panel-border rounded">
					<div className="flex items-center justify-between p-2 bg-vscode-editor-background border-b border-vscode-panel-border">
						<span className="text-xs font-medium opacity-70">Debug Console</span>
						<Button variant="ghost" size="sm" onClick={clearLogs} className="h-6 px-2 py-0 text-xs">
							Clear
						</Button>
					</div>
					<div
						ref={consoleRef}
						className="p-2 h-64 overflow-y-auto font-mono text-xs bg-vscode-terminal-background">
						{logs.length === 0 ? (
							<div className="opacity-50">Waiting for server connection...</div>
						) : (
							logs.map((log, i) => (
								<div key={i} className="mb-1">
									<span className="opacity-50">[{log.timestamp}]</span>{" "}
									<span className={getLogColor(log.level)}>{log.message}</span>
									{log.details && (
										<pre className="ml-4 mt-1 text-xs opacity-70">
											{typeof log.details === "object"
												? JSON.stringify(log.details, null, 2)
												: log.details}
										</pre>
									)}
								</div>
							))
						)}
					</div>
				</div>

				{/* Info */}
				<div className="mt-4 p-3 bg-vscode-editor-background rounded border border-vscode-panel-border">
					<div className="text-sm opacity-80">
						<p className="mb-2">
							<strong>Simple Direct Test</strong> - No complex infrastructure, just direct API calls.
						</p>
						<p className="text-xs opacity-70">
							Server: <code>http://localhost:8888</code> | Start with:{" "}
							<code>python -m mashattention.server</code>
						</p>
					</div>
				</div>
			</Section>
		</div>
	)
}
