/**
 * MashAttention TypeScript type definitions
 * Based on Shard Manager API v1.0
 */

// Shard categories as defined in the API
export type ShardCategory = "system" | "file" | "goal" | "task" | "scratchpad" | "error"

// API Request types
export interface ShardCreateRequest {
	name: string
	category: ShardCategory
	content: string
	project_id?: string
	metadata?: Record<string, any>
}

export interface SessionCreateRequest {
	name?: string
	project_id?: string
	context_id?: string
	base_shards?: string[]
	window_size?: number
	auto_reset?: boolean
	metadata?: Record<string, any>
}

export interface MashOperation {
	add?: string[]
	remove?: string[]
}

export interface GenerateRequest {
	session_id: string
	prompt: string
	max_tokens?: number
	temperature?: number
	stream?: boolean
}

// API Response types
export interface ShardResponse {
	id: string
	name: string
	category: ShardCategory
	content_hash: string
	tokens: number
	status: "created" | "exists"
	created_at: string
	updated_at: string
	accessed_at: string
}

export interface SessionResponse {
	session_id: string
	name?: string
	project_id?: string
	context_id?: string
	active_shards: Array<{
		id: string
		name: string
		tokens?: number
	}>
	total_context_tokens: number
	window_size: number
	created_at: string
}

export interface SessionStatus {
	session_id: string
	name?: string
	active_shards: Array<{
		id: string
		name: string
		tokens: number
	}>
	total_context_tokens: number
	window_usage: number
	window_size: number
	message_count: number
	created_at: string
	last_accessed: string
}

export interface MashResponse {
	session_id: string
	shards_added: number
	shards_removed: number
	active_shards: Array<{
		id: string
		name: string
	}>
	total_context_tokens: number
}

export interface GenerateResponse {
	text: string
}

export interface HealthResponse {
	status: "healthy" | "degraded" | "error"
	model: string
	master_sink?: {
		text: string
		tokens: number
		hash: string
	}
}

export interface ShardListResponse {
	shards: Array<{
		id: string
		name: string
		category: ShardCategory
		tokens: number
		project_id?: string
		accessed_at: string
		access_count: number
	}>
	total: number
}

export interface ShardDetails {
	id: string
	name: string
	category: ShardCategory
	content_hash: string
	tokens: number
	size_bytes: number
	project_id?: string
	created_at: string
	updated_at: string
	accessed_at: string
	access_count: number
	metadata?: Record<string, any>
}

// Client configuration
export interface MashAttentionConfig {
	baseUrl: string
	timeout?: number
	debug?: boolean
}
