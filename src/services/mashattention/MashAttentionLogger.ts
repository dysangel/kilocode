/**
 * MashAttention Debug Logger
 * Sends debug messages directly to the chat window for visibility
 */

import { ClineProvider } from "../../core/webview/ClineProvider"

export enum LogLevel {
	DEBUG = "debug",
	INFO = "info",
	WARN = "warn",
	ERROR = "error",
}

export interface MashAttentionLogEntry {
	timestamp: string
	level: LogLevel
	message: string
	details?: any
}

export class MashAttentionLogger {
	private static instance: MashAttentionLogger
	private provider: ClineProvider | null = null
	private logs: MashAttentionLogEntry[] = []
	private maxLogs = 100

	private constructor() {}

	static getInstance(): MashAttentionLogger {
		if (!MashAttentionLogger.instance) {
			MashAttentionLogger.instance = new MashAttentionLogger()
		}
		return MashAttentionLogger.instance
	}

	setProvider(provider: ClineProvider) {
		this.provider = provider
	}

	private formatMessage(level: LogLevel, message: string, details?: any): string {
		const emoji = {
			[LogLevel.DEBUG]: "🔍",
			[LogLevel.INFO]: "ℹ️",
			[LogLevel.WARN]: "⚠️",
			[LogLevel.ERROR]: "❌",
		}[level]

		let formatted = `${emoji} **[MashAttention ${level.toUpperCase()}]** ${message}`

		if (details) {
			if (typeof details === "object") {
				try {
					// Try to stringify with a replacer that handles circular references
					const seen = new WeakSet()
					const safeDetails = JSON.stringify(
						details,
						(key, value) => {
							// Handle circular references
							if (typeof value === "object" && value !== null) {
								if (seen.has(value)) {
									return "[Circular]"
								}
								seen.add(value)
							}

							// Handle error objects specially
							if (value instanceof Error) {
								return {
									name: value.name,
									message: value.message,
									stack: value.stack,
									code: (value as any).code,
									status: (value as any).status,
								}
							}

							// Skip certain large/unneeded properties
							if (key === "socket" || key === "_httpMessage" || key === "res" || key === "req") {
								return "[Omitted]"
							}

							return value
						},
						2,
					)
					formatted += "\n```json\n" + safeDetails + "\n```"
				} catch (e) {
					// If all else fails, just show what we can
					formatted += "\n```\n" + String(details) + "\n```"
				}
			} else {
				formatted += `: ${details}`
			}
		}

		return formatted
	}

	private async sendToChat(level: LogLevel, message: string, details?: any) {
		// Store in memory
		const entry: MashAttentionLogEntry = {
			timestamp: new Date().toISOString(),
			level,
			message,
			details,
		}

		this.logs.push(entry)
		if (this.logs.length > this.maxLogs) {
			this.logs.shift()
		}

		// Also log to console for developer tools
		const consoleMessage = `[MashAttention] ${message}`
		switch (level) {
			case LogLevel.ERROR:
				console.error(consoleMessage, details)
				break
			case LogLevel.WARN:
				console.warn(consoleMessage, details)
				break
			case LogLevel.INFO:
				console.info(consoleMessage, details)
				break
			default:
				console.log(consoleMessage, details)
		}

		// Send to chat window if provider is available
		if (this.provider) {
			try {
				const formattedMessage = this.formatMessage(level, message, details)
				// We'll need to emit this as a system message
				// For now, we'll use console until we wire up the provider
				// this.provider.postSystemMessage(formattedMessage)
			} catch (error) {
				console.error("Failed to send log to chat:", error)
			}
		}
	}

	debug(message: string, details?: any) {
		this.sendToChat(LogLevel.DEBUG, message, details)
	}

	info(message: string, details?: any) {
		this.sendToChat(LogLevel.INFO, message, details)
	}

	warn(message: string, details?: any) {
		this.sendToChat(LogLevel.WARN, message, details)
	}

	error(message: string, details?: any) {
		this.sendToChat(LogLevel.ERROR, message, details)
	}

	getLogs(): MashAttentionLogEntry[] {
		return [...this.logs]
	}

	clearLogs() {
		this.logs = []
	}
}

// Export singleton instance
export const mashLogger = MashAttentionLogger.getInstance()
