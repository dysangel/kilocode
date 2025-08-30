/**
 * MashAttention Provider Utilities
 * Helper functions for logging and debugging MashAttention operations
 */

import { ApiStreamChunk } from "../transform/stream"

export enum MashLogLevel {
	DEBUG = "debug",
	INFO = "info",
	WARN = "warn",
	ERROR = "error",
}

/**
 * Create a stream chunk that displays a log message in the chat
 * These appear as informational text, not errors
 */
export function* yieldLogMessage(level: MashLogLevel, message: string, details?: any): Generator<ApiStreamChunk> {
	const emoji = {
		[MashLogLevel.DEBUG]: "🔍",
		[MashLogLevel.INFO]: "ℹ️",
		[MashLogLevel.WARN]: "⚠️",
		[MashLogLevel.ERROR]: "❌",
	}[level]

	let formatted = `\n${emoji} **[MashAttention ${level.toUpperCase()}]** ${message}`

	if (details) {
		if (typeof details === "object") {
			// Format as code block
			const detailStr = formatObjectSafely(details)
			if (detailStr) {
				formatted += "\n```json\n" + detailStr + "\n```"
			}
		} else {
			formatted += `: ${details}`
		}
	}

	formatted += "\n"

	// Yield as regular text, not an error
	yield {
		type: "text",
		text: formatted,
	}
}

/**
 * Safely format an object for display, handling circular references
 */
export function formatObjectSafely(obj: any): string {
	try {
		const seen = new WeakSet()
		return JSON.stringify(
			obj,
			(key, value) => {
				// Handle circular references
				if (typeof value === "object" && value !== null) {
					if (seen.has(value)) {
						return "[Circular]"
					}
					seen.add(value)
				}

				// Handle error objects
				if (value instanceof Error) {
					return {
						name: value.name,
						message: value.message,
						code: (value as any).code,
					}
				}

				// Skip large/unneeded properties
				if (key === "socket" || key === "_httpMessage" || key === "res" || key === "req" || key === "client") {
					return "[Omitted]"
				}

				return value
			},
			2,
		)
	} catch (e) {
		return String(obj)
	}
}

/**
 * Extract useful information from axios errors
 */
export function extractAxiosErrorInfo(error: any): any {
	if (!error.isAxiosError) {
		return error instanceof Error
			? {
					message: error.message,
					name: error.name,
				}
			: error
	}

	// Safely extract response data
	let responseData: any = undefined
	if (error.response?.data) {
		try {
			if (typeof error.response.data === "string") {
				responseData = error.response.data
			} else if (Buffer.isBuffer(error.response.data)) {
				// If it's a buffer, convert to string (truncate if too long)
				const str = error.response.data.toString("utf-8")
				responseData = str.length > 500 ? str.substring(0, 500) + "..." : str
			} else if (typeof error.response.data === "object") {
				// Try to extract safe properties, avoiding streams and circular refs
				const { socket, _httpMessage, res, req, client, ...safeData } = error.response.data
				// Only include if it's actually data, not a stream object
				if (Object.keys(safeData).length > 0) {
					responseData = safeData
				}
			}
		} catch (e) {
			responseData = "[Unable to parse response data]"
		}
	}

	return {
		message: error.message,
		code: error.code,
		status: error.response?.status,
		statusText: error.response?.statusText,
		url: error.config?.url,
		method: error.config?.method,
		data: responseData,
	}
}
