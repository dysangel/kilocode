/**
 * MashAttention Mode Manager
 * Manages mode-specific KV cache shards for instant context switching
 */

import { MashAttentionClient } from "./MashAttentionClient"
import { ShardCategory, ShardCreateRequest } from "./types"
import { ModeConfig, PromptComponent } from "@roo-code/types"
import { getModeBySlug } from "../../shared/modes"
import * as crypto from "crypto"

export interface ModeShard {
	shardId: string
	category: ShardCategory
	mode: string
	tokenCount: number
	hash: string
}

export interface ModeContext {
	systemShard: ModeShard
	contextShards: ModeShard[]
	windowSize: number
}

export interface MashAttentionConfig {
	baseUrl?: string
	maxWindowTokens?: number
	archiveThreshold?: number
	projectId?: string
}

export class MashAttentionModeManager {
	private currentMode: string = "code"
	private sessionId: string | null = null
	private client: MashAttentionClient
	private modeShards: Map<string, ModeShard> = new Map()
	private contextShards: Map<string, ModeShard> = new Map()
	private config: Required<MashAttentionConfig>
	public chatLogs: Array<{ level: string; message: string; details?: any }> = []

	constructor(config: MashAttentionConfig = {}) {
		this.config = {
			baseUrl: config.baseUrl || "http://localhost:8888",
			maxWindowTokens: config.maxWindowTokens || 8192,
			archiveThreshold: config.archiveThreshold || 1000,
			projectId: config.projectId || "default",
		}

		this.client = new MashAttentionClient({
			baseUrl: this.config.baseUrl, // Fixed: baseURL -> baseUrl
			timeout: 300000, // 5 minutes - enough for large prompts
			debug: true, // Enable debug logging
		})
	}

	/**
	 * Check if the manager is initialized with an active session
	 */
	isInitialized(): boolean {
		return this.sessionId !== null
	}

	/**
	 * Initialize the manager and create a session
	 */
	async initialize(): Promise<boolean> {
		try {
			// Check if server is healthy
			const health = await this.client.checkHealth()
			if (health?.status !== "healthy") {
				this.logToChat("error", "MashAttention server is not healthy", { health })
				return false
			}

			// Server creates sessions automatically via generate endpoint
			// We'll get the session ID from the first request
			this.logToChat("info", "MashAttention ready - session will be created on first request")

			// Mark as initialized even without session ID
			// The session will be created when we send the first generate request
			return true
		} catch (error) {
			this.logToChat("error", "Failed to initialize MashAttentionModeManager", {
				error: error instanceof Error ? error.message : String(error),
			})
			return false
		}
	}

	// Helper to log to chat (will be collected by provider)
	private logToChat(level: string, message: string, details?: any) {
		// Store logs for the provider to yield
		if (!this.chatLogs) {
			this.chatLogs = []
		}
		this.chatLogs.push({ level, message, details })
	}

	/**
	 * Pre-create system shards for all built-in modes
	 */
	private async preCreateModeShards(): Promise<void> {
		const modes = ["architect", "code", "debug", "ask", "orchestrator"]

		for (const modeSlug of modes) {
			try {
				await this.getOrCreateModeShard(modeSlug)
			} catch (error) {
				console.error(`Failed to pre-create shard for mode ${modeSlug}:`, error)
			}
		}
	}

	/**
	 * Switch to a different mode
	 */
	async switchMode(newMode: string): Promise<void> {
		if (this.currentMode === newMode) {
			return // Already in this mode
		}

		// If no session yet, just change the mode (session will be created on first request)
		if (!this.sessionId) {
			this.logToChat("info", `Mode set to ${newMode} (will apply when session is created)`)
			this.currentMode = newMode
			return
		}

		this.logToChat("info", `Switching from ${this.currentMode} to ${newMode} mode`)

		// Remove old mode's system shard
		const oldModeShard = this.modeShards.get(this.currentMode)
		if (oldModeShard) {
			await this.client.unmashShard(this.sessionId, oldModeShard.shardId)
		}

		// Add new mode's system shard
		const newModeShard = await this.getOrCreateModeShard(newMode)
		await this.client.mashShard(this.sessionId, newModeShard)

		// Update context shards based on new mode
		await this.updateContextShards(newMode)

		this.currentMode = newMode
		console.log(`Mode switched to ${newMode}`)
	}

	/**
	 * Get or create a system shard for a specific mode
	 */
	async getOrCreateModeShard(modeSlug: string): Promise<string> {
		// Check if we already have this shard
		const existing = this.modeShards.get(modeSlug)
		if (existing) {
			return existing.shardId
		}

		// Get mode configuration
		const mode = getModeBySlug(modeSlug)
		if (!mode) {
			throw new Error(`Unknown mode: ${modeSlug}`)
		}

		// Build system prompt content
		const content = this.buildModeSystemPrompt(mode)

		// Create content hash for deduplication
		const hash = crypto.createHash("sha256").update(content).digest("hex")

		// Create the shard
		const shardRequest: ShardCreateRequest = {
			name: `${modeSlug}_mode_system`,
			category: "system",
			content: content,
			project_id: this.config.projectId,
			metadata: {
				mode: modeSlug,
				version: "1.0",
				hash: hash,
			},
		}

		const shard = await this.client.createShard(shardRequest)
		if (!shard) {
			throw new Error(`Failed to create shard for mode ${modeSlug}`)
		}

		// Cache the shard info
		const modeShard: ModeShard = {
			shardId: shard.id,
			category: "system",
			mode: modeSlug,
			tokenCount: shard.tokens || 0,
			hash: hash,
		}

		this.modeShards.set(modeSlug, modeShard)
		console.log(`Created system shard for ${modeSlug} mode: ${shard.id} (${shard.tokens} tokens)`)

		return shard.id
	}

	/**
	 * Build the system prompt for a mode
	 */
	private buildModeSystemPrompt(mode: ModeConfig): string {
		const parts: string[] = []

		// Add role definition
		if (mode.roleDefinition) {
			parts.push("## Role\n" + mode.roleDefinition)
		}

		// Add when to use
		if (mode.whenToUse) {
			parts.push("## When to Use\n" + mode.whenToUse)
		}

		// Add custom instructions
		if (mode.customInstructions) {
			parts.push("## Instructions\n" + mode.customInstructions)
		}

		// Add description
		if (mode.description) {
			parts.push("## Description\n" + mode.description)
		}

		return parts.join("\n\n")
	}

	/**
	 * Update context shards based on mode requirements
	 */
	async updateContextShards(mode: string): Promise<void> {
		if (!this.sessionId) {
			return
		}

		// Get required shards for this mode
		const requiredShards = this.getRequiredShardsForMode(mode)

		// Get current active shards
		const status = await this.client.getSessionStatus(this.sessionId!)
		const currentShardIds = status?.active_shards || []

		// Determine shards to add/remove
		const toAdd: string[] = []
		const toRemove: string[] = []

		// Find shards to remove (not required by new mode)
		for (const shardId of currentShardIds) {
			const shard = this.contextShards.get(shardId)
			if (shard && shard.category !== "system" && !requiredShards.includes(shard.shardId)) {
				toRemove.push(shardId)
			}
		}

		// Find shards to add (required but not active)
		for (const requiredId of requiredShards) {
			if (!currentShardIds.includes(requiredId)) {
				toAdd.push(requiredId)
			}
		}

		// Update mash if needed
		if (toAdd.length > 0 || toRemove.length > 0) {
			await this.client.mashShards(this.sessionId, {
				add: toAdd,
				remove: toRemove,
			})

			console.log(`Context updated: +${toAdd.length} -${toRemove.length} shards`)
		}
	}

	/**
	 * Get required context shards for a mode
	 */
	private getRequiredShardsForMode(mode: string): string[] {
		// This will be expanded based on actual mode requirements
		// For now, return empty array (only system shard)
		const shards: string[] = []

		// Mode-specific context logic would go here
		switch (mode) {
			case "architect":
				// Add project structure, todos, etc.
				break
			case "code":
				// Add current file, related files, etc.
				break
			case "debug":
				// Add error context, logs, etc.
				break
			case "ask":
				// Add knowledge base, previous answers, etc.
				break
			case "orchestrator":
				// Add task states, workflow, etc.
				break
		}

		return shards
	}

	/**
	 * Add a context shard
	 */
	async addContextShard(name: string, content: string, category: ShardCategory = "file"): Promise<string> {
		if (!this.sessionId) {
			throw new Error("Session not initialized")
		}

		// Create the shard
		const shard = await this.client.createShard({
			name: name,
			category: category,
			content: content,
			project_id: this.config.projectId,
			metadata: {
				mode: this.currentMode,
				timestamp: new Date().toISOString(),
			},
		})

		if (!shard) {
			throw new Error(`Failed to create context shard: ${name}`)
		}

		// Cache and add to session
		const contextShard: ModeShard = {
			shardId: shard.id,
			category: category,
			mode: this.currentMode,
			tokenCount: shard.tokens || 0,
			hash: shard.content_hash,
		}

		this.contextShards.set(shard.id, contextShard)
		await this.client.mashShard(this.sessionId, shard.id)

		return shard.id
	}

	/**
	 * Get current mode
	 */
	getCurrentMode(): string {
		return this.currentMode
	}

	/**
	 * Get session ID
	 */
	getSessionId(): string | null {
		return this.sessionId
	}

	/**
	 * Set the session ID (used when server creates session on first request)
	 */
	setSessionId(sessionId: string): void {
		this.sessionId = sessionId
		this.logToChat("info", `Session ID set: ${sessionId}`)
	}

	/**
	 * Get mode context information
	 */
	async getModeContext(): Promise<ModeContext | null> {
		if (!this.sessionId) {
			return null
		}

		const systemShard = this.modeShards.get(this.currentMode)
		if (!systemShard) {
			return null
		}

		const status = await this.client.getSessionStatus(this.sessionId)
		const activeShardIds = status?.active_shards || []

		const contextShards: ModeShard[] = []
		for (const shardId of activeShardIds) {
			const shard = this.contextShards.get(shardId)
			if (shard && shard.category !== "system") {
				contextShards.push(shard)
			}
		}

		return {
			systemShard,
			contextShards,
			windowSize: this.config.maxWindowTokens,
		}
	}

	/**
	 * Cleanup and close session
	 */
	async dispose(): Promise<void> {
		if (this.sessionId) {
			try {
				await this.client.deleteSession(this.sessionId)
				console.log(`MashAttention session ${this.sessionId} closed`)
			} catch (error) {
				console.error("Failed to delete session:", error)
			}

			this.sessionId = null
			this.modeShards.clear()
			this.contextShards.clear()
		}
	}
}

// Singleton instance
let modeManager: MashAttentionModeManager | null = null

export function getMashAttentionModeManager(): MashAttentionModeManager {
	if (!modeManager) {
		modeManager = new MashAttentionModeManager()
	}
	return modeManager
}

export function disposeMashAttentionModeManager(): void {
	if (modeManager) {
		modeManager.dispose()
		modeManager = null
	}
}
