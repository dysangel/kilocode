/**
 * Sliding Window Manager for MashAttention
 * Manages conversation history with automatic archival
 */

import { MashAttentionClient } from "./MashAttentionClient"
import { ShardCreateRequest } from "./types"
import * as crypto from "crypto"

export interface Message {
	role: "user" | "assistant" | "system"
	content: string
	timestamp: number
	tokens?: number
}

export interface WindowConfig {
	maxTokens: number
	archiveThreshold: number
	archiveEnabled: boolean
	projectId?: string
}

export class SlidingWindowManager {
	private buffer: Message[] = []
	private totalTokens: number = 0
	private client: MashAttentionClient
	private config: WindowConfig
	private archivedShards: string[] = []

	constructor(client: MashAttentionClient, config: Partial<WindowConfig> = {}) {
		this.client = client
		this.config = {
			maxTokens: config.maxTokens || 8192,
			archiveThreshold: config.archiveThreshold || 1000,
			archiveEnabled: config.archiveEnabled !== false,
			projectId: config.projectId || "default",
		}
	}

	/**
	 * Add a message to the sliding window
	 */
	async addMessage(message: Message): Promise<void> {
		// Estimate tokens if not provided (rough estimate: 1 token per 4 chars)
		if (!message.tokens) {
			message.tokens = Math.ceil(message.content.length / 4)
		}

		this.buffer.push(message)
		this.totalTokens += message.tokens

		// Trim window if over token limit
		await this.trimWindow()
	}

	/**
	 * Trim the window to stay within token limits
	 */
	private async trimWindow(): Promise<void> {
		while (this.totalTokens > this.config.maxTokens && this.buffer.length > 1) {
			const removed = this.buffer.shift()
			if (!removed) break

			this.totalTokens -= removed.tokens || 0

			// Archive important messages
			if (this.config.archiveEnabled && this.shouldArchive(removed)) {
				await this.createArchiveShard(removed)
			}
		}
	}

	/**
	 * Determine if a message should be archived
	 */
	private shouldArchive(message: Message): boolean {
		// Archive messages that are:
		// 1. Long enough to be worth preserving
		// 2. From the user (questions/requests)
		// 3. Assistant responses with significant content

		if (!message.tokens || message.tokens < 50) {
			return false // Too short
		}

		if (message.role === "user") {
			return true // Always archive user messages
		}

		if (message.role === "assistant" && message.tokens > this.config.archiveThreshold) {
			return true // Archive substantial assistant responses
		}

		return false
	}

	/**
	 * Create an archive shard for a message
	 */
	private async createArchiveShard(message: Message): Promise<void> {
		try {
			// Create a unique name for the archive
			const timestamp = new Date(message.timestamp).toISOString()
			const contentHash = crypto.createHash("sha256").update(message.content).digest("hex").substring(0, 8)

			const shardRequest: ShardCreateRequest = {
				name: `archive_${message.role}_${contentHash}`,
				category: "scratchpad",
				content: message.content,
				project_id: this.config.projectId,
				metadata: {
					role: message.role,
					timestamp: timestamp,
					tokens: message.tokens,
					archived_from: "sliding_window",
				},
			}

			const shard = await this.client.createShard(shardRequest)
			if (shard) {
				this.archivedShards.push(shard.id)
				console.log(`Archived message to shard: ${shard.id}`)
			}
		} catch (error) {
			console.error("Failed to archive message:", error)
		}
	}

	/**
	 * Get the current window content
	 */
	getWindow(): Message[] {
		return [...this.buffer]
	}

	/**
	 * Get the current window as formatted text
	 */
	getWindowText(): string {
		return this.buffer.map((msg) => `${msg.role.toUpperCase()}:\n${msg.content}`).join("\n\n")
	}

	/**
	 * Get current token count
	 */
	getTokenCount(): number {
		return this.totalTokens
	}

	/**
	 * Get archived shard IDs
	 */
	getArchivedShards(): string[] {
		return [...this.archivedShards]
	}

	/**
	 * Clear the window
	 */
	clear(): void {
		this.buffer = []
		this.totalTokens = 0
	}

	/**
	 * Create a context shard from current window
	 */
	async createContextShard(name: string): Promise<string | null> {
		if (this.buffer.length === 0) {
			return null
		}

		const content = this.getWindowText()

		const shardRequest: ShardCreateRequest = {
			name: name,
			category: "scratchpad",
			content: content,
			project_id: this.config.projectId,
			metadata: {
				message_count: this.buffer.length,
				token_count: this.totalTokens,
				created_from: "sliding_window",
			},
		}

		const shard = await this.client.createShard(shardRequest)
		return shard ? shard.id : null
	}

	/**
	 * Restore window from a context shard
	 */
	async restoreFromShard(shardId: string): Promise<boolean> {
		try {
			// This would need an API endpoint to get shard content
			// For now, return false as not implemented
			console.warn("Restore from shard not yet implemented")
			return false
		} catch (error) {
			console.error("Failed to restore from shard:", error)
			return false
		}
	}
}
