import React, { useState, useCallback, useEffect, useRef } from "react"
import { Bug, Play, Trash2, RefreshCw, Check, X, Zap } from "lucide-react"
import { Button } from "@src/components/ui"
import { Section } from "./Section"
import { SectionHeader } from "./SectionHeader"
import { vscode } from "@src/utils/vscode"

interface DebugLog {
	timestamp: string
	level: "info" | "success" | "warning" | "error"
	message: string
	details?: any
}

interface MashAttentionDebugProps {
	isAvailable?: boolean
}

export const MashAttentionDebug: React.FC<MashAttentionDebugProps> = ({ isAvailable: _isAvailable = false }) => {
	const [logs, setLogs] = useState<DebugLog[]>([])
	const [serverStatus, setServerStatus] = useState<"checking" | "connected" | "disconnected">("checking")
	const [sessionId, setSessionId] = useState<string | null>(null)
	const [activeShards, setActiveShards] = useState<string[]>([])
	const consoleRef = useRef<HTMLDivElement>(null)
	const hasInitialized = useRef(false)

	// Add a log entry
	const addLog = useCallback((level: DebugLog["level"], message: string, details?: any) => {
		const newLog: DebugLog = {
			timestamp: new Date().toLocaleTimeString(),
			level,
			message,
			details,
		}
		setLogs((prev) => [...prev.slice(-100), newLog]) // Keep last 100 logs
	}, [])

	const testConnection = () => {
		addLog("info", "Testing MashAttention connection...")
		vscode.postMessage({ type: "mashAttention", action: "testConnection" })
	}

	// Auto-scroll to bottom when new logs added
	useEffect(() => {
		if (consoleRef.current) {
			consoleRef.current.scrollTop = consoleRef.current.scrollHeight
		}
	}, [logs])

	// Listen for messages from extension
	useEffect(() => {
		const handleMessage = (event: MessageEvent) => {
			const message = event.data
			if (message.type === "mashAttentionDebug") {
				// Only add log if there's a message
				if (message.message) {
					addLog(message.level || "info", message.message, message.details)
				}

				// Update state based on message
				if (message.status !== undefined) {
					setServerStatus(message.status)
				}
				if (message.sessionId !== undefined) {
					setSessionId(message.sessionId)
				}
				if (message.activeShards !== undefined) {
					setActiveShards(message.activeShards)
				}
			}
		}

		window.addEventListener("message", handleMessage)

		// Request initial status when component mounts
		// The bridge will respond when it's ready
		if (!hasInitialized.current) {
			hasInitialized.current = true
			addLog("info", "Requesting MashAttention status...")
			// Simply request a check - bridge handles timing
			vscode.postMessage({ type: "mashAttention", action: "checkConnection" })
		}

		return () => window.removeEventListener("message", handleMessage)
	}, [addLog])

	const createTestShard = () => {
		addLog("info", "Creating test shard...")
		vscode.postMessage({ type: "mashAttention", action: "createTestShard" })
	}

	const createSession = () => {
		addLog("info", "Creating new session...")
		vscode.postMessage({ type: "mashAttention", action: "createSession" })
	}

	const resetSession = () => {
		addLog("warning", "Resetting session...")
		vscode.postMessage({ type: "mashAttention", action: "resetSession" })
	}

	const clearLogs = () => {
		setLogs([])
		addLog("info", "Console cleared")
	}

	const getLogColor = (level: DebugLog["level"]) => {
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

	return (
		<div>
			<SectionHeader>
				<div className="flex items-center gap-2">
					<Zap className="w-4" />
					<div>MashAttention Debug</div>
				</div>
			</SectionHeader>

			<Section>
				{/* Status Bar */}
				<div className="mb-4 p-3 bg-vscode-editor-background rounded border border-vscode-panel-border">
					<div className="flex items-center justify-between mb-2">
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
							{activeShards.length > 0 && (
								<span className="text-sm opacity-70">
									Active Shards: <strong>{activeShards.length}</strong>
								</span>
							)}
						</div>
					</div>
				</div>

				{/* Action Buttons */}
				<div className="mb-4">
					<div className="flex flex-wrap gap-2">
						<Button
							variant="secondary"
							size="sm"
							onClick={testConnection}
							className="flex items-center gap-1">
							<Bug className="w-3 h-3" />
							Test Connection
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={createSession}
							disabled={serverStatus !== "connected"}
							className="flex items-center gap-1">
							<Play className="w-3 h-3" />
							Create Session
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={createTestShard}
							disabled={!sessionId}
							className="flex items-center gap-1">
							<Zap className="w-3 h-3" />
							Create Test Shard
						</Button>
						<Button
							variant="secondary"
							size="sm"
							onClick={resetSession}
							disabled={!sessionId}
							className="flex items-center gap-1">
							<RefreshCw className="w-3 h-3" />
							Reset Session
						</Button>
					</div>
				</div>

				{/* Console Output */}
				<div className="border border-vscode-panel-border rounded">
					<div className="flex items-center justify-between p-2 bg-vscode-editor-background border-b border-vscode-panel-border">
						<span className="text-xs font-medium opacity-70">Debug Console</span>
						<Button
							variant="ghost"
							size="sm"
							onClick={clearLogs}
							className="h-6 px-2 py-0 text-xs flex items-center gap-1">
							<Trash2 className="w-3 h-3" />
							Clear
						</Button>
					</div>
					<div
						ref={consoleRef}
						className="p-2 h-64 overflow-y-auto font-mono text-xs bg-vscode-terminal-background">
						{logs.length === 0 ? (
							<div className="opacity-50">No logs yet. Try testing the connection!</div>
						) : (
							logs.map((log, i) => (
								<div key={i} className="mb-1">
									<span className="opacity-50">[{log.timestamp}]</span>{" "}
									<span className={getLogColor(log.level)}>{log.message}</span>
									{log.details && (
										<pre className="ml-4 mt-1 text-xs opacity-70">
											{JSON.stringify(log.details, null, 2)}
										</pre>
									)}
								</div>
							))
						)}
					</div>
				</div>

				{/* Info Section */}
				<div className="mt-4 p-3 bg-vscode-editor-background rounded border border-vscode-panel-border">
					<div className="text-sm opacity-80">
						<p className="mb-2">
							<strong>MashAttention</strong> provides KV cache acceleration for instant context switching.
						</p>
						<p className="text-xs opacity-70">
							Server endpoint: <code>http://localhost:8888</code>
						</p>
					</div>
				</div>
			</Section>
		</div>
	)
}
