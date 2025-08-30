/**
 * MashAttention Service Layer
 * High-level service for managing shards and sessions within VSCode
 */

import { MashAttentionClient, detectMashAttention } from "./MashAttentionClient"
import type { ShardCategory, ShardCreateRequest, SessionCreateRequest, MashOperation } from "./types"
import * as crypto from "crypto"

export class MashAttentionService {
	private client: MashAttentionClient | null = null
	private currentSessionId: string | null = null
	private shardCache: Map<string, string> = new Map() // contentHash -> shardId
	private activeShards: Set<string> = new Set() // Currently active shard IDs
	private isAvailable: boolean = false
	private projectId: string = "mashcode"

	constructor(private baseUrl: string = "http://localhost:8888") {}

	/**
	 * Initialize the service and check availability with retry logic
	 */
	async initialize(maxRetries: number = 3, retryDelay: number = 1000): Promise<boolean> {
		let lastError: any = null

		for (let attempt = 1; attempt <= maxRetries; attempt++) {
			try {
				console.log(
					`[MashAttention] Initialization attempt ${attempt}/${maxRetries} - Checking server at ${this.baseUrl}`,
				)
				this.isAvailable = await detectMashAttention(this.baseUrl, 1000)

				if (this.isAvailable) {
					this.client = new MashAttentionClient({
						baseUrl: this.baseUrl,
						timeout: 60000, // 60s for generation
						debug: false, // Set to true for debugging
					})
					console.log("[MashAttention] Service initialized and available")
					await this.createSession()
					return true
				} else {
					console.log(
						`[MashAttention] Service not available at ${this.baseUrl} (attempt ${attempt}/${maxRetries})`,
					)
					lastError = new Error("Service not available")
				}
			} catch (error) {
				console.error(`[MashAttention] Initialization attempt ${attempt} failed:`, error)
				lastError = error
				this.isAvailable = false
			}

			// Wait before retrying (except on last attempt)
			if (attempt < maxRetries) {
				console.log(`[MashAttention] Waiting ${retryDelay}ms before retry...`)
				await new Promise((resolve) => setTimeout(resolve, retryDelay))
			}
		}

		// All retries failed
		console.error(`[MashAttention] All ${maxRetries} initialization attempts failed`)
		this.isAvailable = false

		// Re-throw the last error so the debug handler can catch and display it
		if (lastError) {
			throw lastError
		}
		return false
	}

	/**
	 * Check if MashAttention is available
	 */
	getAvailability(): boolean {
		return this.isAvailable
	}

	/**
	 * Create a new session
	 */
	private async createSession(): Promise<void> {
		if (!this.client) return

		try {
			const request: SessionCreateRequest = {
				name: "vscode_session",
				project_id: this.projectId,
				context_id: "vscode",
				window_size: 16384,
				auto_reset: true,
			}

			const response = await this.client.createSession(request)
			this.currentSessionId = response.session_id
			console.log("[MashAttention] Session created:", this.currentSessionId)
		} catch (error) {
			console.error("[MashAttention] Failed to create session:", error)
			this.isAvailable = false
		}
	}

	/**
	 * Ensure a session exists
	 */
	private async ensureSession(): Promise<string | null> {
		if (!this.client || !this.isAvailable) return null

		if (!this.currentSessionId) {
			await this.createSession()
		}

		return this.currentSessionId
	}

	/**
	 * Create or retrieve a shard for content
	 */
	async createShard(
		content: string,
		category: ShardCategory,
		name: string,
		metadata?: Record<string, any>,
	): Promise<string | null> {
		if (!this.client || !this.isAvailable) return null

		const contentHash = this.hashContent(content)

		// Check if we already have this shard
		if (this.shardCache.has(contentHash)) {
			const shardId = this.shardCache.get(contentHash)!
			console.log(`[MashAttention] Using cached shard: ${shardId}`)
			return shardId
		}

		try {
			const request: ShardCreateRequest = {
				name,
				category,
				content,
				project_id: this.projectId,
				metadata,
			}

			const response = await this.client.createShard(request)
			this.shardCache.set(contentHash, response.id)

			console.log(`[MashAttention] Shard ${response.status}: ${response.id} (${response.tokens} tokens)`)

			return response.id
		} catch (error) {
			console.error("[MashAttention] Failed to create shard:", error)
			return null
		}
	}

	/**
	 * Add a shard to the current session
	 */
	async addShard(shardId: string): Promise<boolean> {
		const sessionId = await this.ensureSession()
		if (!this.client || !sessionId) return false

		if (this.activeShards.has(shardId)) {
			console.log(`[MashAttention] Shard already active: ${shardId}`)
			return true
		}

		try {
			const operation: MashOperation = {
				add: [shardId],
			}

			await this.client.mashShards(sessionId, operation)
			this.activeShards.add(shardId)
			console.log(`[MashAttention] Added shard to session: ${shardId}`)
			return true
		} catch (error) {
			console.error("[MashAttention] Failed to add shard:", error)
			return false
		}
	}

	/**
	 * Remove a shard from the current session
	 */
	async removeShard(shardId: string): Promise<boolean> {
		const sessionId = await this.ensureSession()
		if (!this.client || !sessionId) return false

		if (!this.activeShards.has(shardId)) {
			console.log(`[MashAttention] Shard not active: ${shardId}`)
			return true
		}

		try {
			const operation: MashOperation = {
				remove: [shardId],
			}

			await this.client.mashShards(sessionId, operation)
			this.activeShards.delete(shardId)
			console.log(`[MashAttention] Removed shard from session: ${shardId}`)
			return true
		} catch (error) {
			console.error("[MashAttention] Failed to remove shard:", error)
			return false
		}
	}

	/**
	 * Switch shards atomically (remove old, add new)
	 */
	async switchShards(removeIds: string[], addIds: string[]): Promise<boolean> {
		const sessionId = await this.ensureSession()
		if (!this.client || !sessionId) return false

		try {
			const operation: MashOperation = {
				remove: removeIds,
				add: addIds,
			}

			await this.client.mashShards(sessionId, operation)

			// Update active shards tracking
			removeIds.forEach((id) => this.activeShards.delete(id))
			addIds.forEach((id) => this.activeShards.add(id))

			console.log(`[MashAttention] Switched shards: removed ${removeIds.length}, added ${addIds.length}`)
			return true
		} catch (error) {
			console.error("[MashAttention] Failed to switch shards:", error)
			return false
		}
	}

	/**
	 * Create and activate a system prompt shard
	 */
	async setSystemPrompt(prompt: string): Promise<boolean> {
		const shardId = await this.createShard(prompt, "system", "system_prompt", {
			type: "main_system_prompt",
		})

		if (shardId) {
			return await this.addShard(shardId)
		}

		return false
	}

	/**
	 * Create and activate a file shard
	 */
	async includeFile(path: string, content: string): Promise<boolean> {
		const shardId = await this.createShard(`File: ${path}\n\`\`\`\n${content}\n\`\`\``, "file", path, {
			path,
			language: this.detectLanguage(path),
		})

		if (shardId) {
			return await this.addShard(shardId)
		}

		return false
	}

	/**
	 * Generate text using the current session context
	 */
	async generate(prompt: string, maxTokens: number = 500): Promise<string | null> {
		const sessionId = await this.ensureSession()
		if (!this.client || !sessionId) return null

		try {
			const response = await this.client.generate({
				session_id: sessionId,
				prompt,
				max_tokens: maxTokens,
				temperature: 0.7,
				stream: false,
			})

			if ("text" in response) {
				return response.text
			}

			return null
		} catch (error) {
			console.error("[MashAttention] Generation failed:", error)
			return null
		}
	}

	/**
	 * Get current session status
	 */
	async getSessionStatus() {
		if (!this.client || !this.currentSessionId) return null

		try {
			return await this.client.getSessionStatus(this.currentSessionId)
		} catch (error) {
			console.error("[MashAttention] Failed to get session status:", error)
			return null
		}
	}

	/**
	 * Reset the session (clear all shards)
	 */
	async resetSession(): Promise<boolean> {
		if (!this.client || !this.currentSessionId) return false

		try {
			await this.client.deleteSession(this.currentSessionId)
			this.currentSessionId = null
			this.activeShards.clear()
			await this.createSession()
			return true
		} catch (error) {
			console.error("[MashAttention] Failed to reset session:", error)
			return false
		}
	}

	/**
	 * Hash content for deduplication
	 */
	private hashContent(content: string): string {
		return crypto.createHash("sha256").update(content).digest("hex")
	}

	/**
	 * Detect language from file extension
	 */
	private detectLanguage(path: string): string {
		const ext = path.split(".").pop()?.toLowerCase()
		const languageMap: Record<string, string> = {
			ts: "typescript",
			js: "javascript",
			py: "python",
			java: "java",
			cpp: "cpp",
			c: "c",
			cs: "csharp",
			go: "go",
			rs: "rust",
			rb: "ruby",
			php: "php",
			swift: "swift",
			kt: "kotlin",
			scala: "scala",
			r: "r",
			m: "objc",
			lua: "lua",
			dart: "dart",
			jsx: "javascriptreact",
			tsx: "typescriptreact",
			vue: "vue",
			html: "html",
			css: "css",
			scss: "scss",
			json: "json",
			xml: "xml",
			yaml: "yaml",
			yml: "yaml",
			md: "markdown",
			sh: "shellscript",
			bash: "shellscript",
			zsh: "shellscript",
			ps1: "powershell",
			sql: "sql",
		}
		return languageMap[ext || ""] || "plaintext"
	}

	/**
	 * Cleanup resources
	 */
	async dispose(): Promise<void> {
		if (this.client && this.currentSessionId) {
			try {
				await this.client.deleteSession(this.currentSessionId)
			} catch (error) {
				// Ignore errors during cleanup
			}
		}
		this.client = null
		this.currentSessionId = null
		this.shardCache.clear()
		this.activeShards.clear()
	}
}

// Singleton instance for the extension
let serviceInstance: MashAttentionService | null = null

/**
 * Get or create the MashAttention service instance
 */
export function getMashAttentionService(): MashAttentionService {
	if (!serviceInstance) {
		serviceInstance = new MashAttentionService()
	}
	return serviceInstance
}

/**
 * Dispose of the service instance
 */
export async function disposeMashAttentionService(): Promise<void> {
	if (serviceInstance) {
		await serviceInstance.dispose()
		serviceInstance = null
	}
}
