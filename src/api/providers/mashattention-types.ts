/**
 * MashAttention Provider Type Definitions
 * Extends base ApiHandlerOptions with MashAttention-specific configuration
 */

import { ApiHandlerOptions } from "../../shared/api"
import { ApiHandlerCreateMessageMetadata } from ".."

/**
 * MashAttention-specific options that extend the base API handler options
 */
export interface MashAttentionOptions extends ApiHandlerOptions {
	/**
	 * Base URL for the MashAttention server
	 * @default "http://localhost:8888"
	 */
	mashattentionBaseUrl?: string

	/**
	 * Enable debug logging in the chat window
	 * @default false
	 */
	mashattentionDebug?: boolean

	/**
	 * Maximum tokens to generate
	 * Falls back to modelMaxTokens if not specified
	 * @default 4096
	 */
	apiMaxTokens?: number

	/**
	 * Temperature for generation
	 * Falls back to modelTemperature if not specified
	 * @default 0.7
	 */
	apiTemperature?: number

	/**
	 * Project ID for organizing shards
	 * @default "default"
	 */
	projectId?: string
}

/**
 * Session status response from the server
 */
export interface MashAttentionSessionStatus {
	last_synced_message_id: number
	message_count: number
	cache_generation: number
	window_tokens: number
	has_cache: boolean
	session_id?: string
	status?: string
}

/**
 * Extended metadata for MashAttention message creation
 * Note: taskId is already required in ApiHandlerCreateMessageMetadata
 * and mode is already optional in ApiHandlerCreateMessageMetadata
 */
export type MashAttentionMessageMetadata = ApiHandlerCreateMessageMetadata

/**
 * Message format for the protocol
 */
export interface MashAttentionMessage {
	id: number
	role: "user" | "assistant"
	content: string
}

/**
 * Generate request matching the stateful protocol
 */
export interface MashAttentionGenerateRequest {
	session_id: string | null
	request_type: "initial" | "incremental" | "update" | "continue" | "check"
	max_tokens?: number // Optional for check requests
	temperature?: number // Optional for check requests
	stream?: boolean // Optional for check requests

	// For initial requests
	system_prompt?: string
	task_context?: {
		current_goal?: string
		subtask?: string
		relevant_context?: string
	}

	// For incremental and initial requests
	messages?: MashAttentionMessage[]
	last_synced_id?: number

	// For update requests
	updates?: {
		system_prompt?: string
		add_files?: Array<{ path: string; content: string }>
		remove_files?: string[]
		mode?: string
	}

	// Message range info
	message_range?: {
		first_id: number
		last_id: number
		total_count: number
		window_size: number
	}

	// Additional metadata
	metadata?: {
		task_id?: string
		mode?: string
	}
}
