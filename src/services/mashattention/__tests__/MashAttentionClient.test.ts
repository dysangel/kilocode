/**
 * Tests for MashAttention HTTP Client
 */

import { describe, it, expect, beforeAll } from "vitest"
import { MashAttentionClient } from "../MashAttentionClient"
import { ShardCreateRequest } from "../types"

// Example system prompt from mashcode
const EXAMPLE_SYSTEM_PROMPT = `You are an expert software developer assistant.

Your primary responsibilities:
1. Write clean, efficient, and well-documented code
2. Follow best practices and design patterns
3. Provide clear explanations for your decisions
4. Help debug and fix issues
5. Suggest improvements and optimizations

You should:
- Be concise but thorough
- Focus on practical solutions
- Consider edge cases
- Think about maintainability
- Prioritize security

Current mode: Coder`

describe("MashAttentionClient", () => {
	let client: MashAttentionClient

	beforeAll(() => {
		client = new MashAttentionClient({
			baseUrl: "http://localhost:8888",
			timeout: 10000,
			debug: true,
		})
	})

	describe("Shard Creation", () => {
		it.skip("should check if MashAttention service is available", async () => {
			// Skip this test if MashAttention server is not running
			// Remove .skip when testing with actual server
			const isAvailable = await client.isAvailable()
			expect(typeof isAvailable).toBe("boolean")
		})

		it.skip("should create a system prompt shard", async () => {
			// Skip this test if MashAttention server is not running
			// Remove .skip when testing with actual server

			const shardRequest: ShardCreateRequest = {
				name: "coder_mode_test",
				category: "test",
				content: EXAMPLE_SYSTEM_PROMPT,
				project_id: "mashcode_test",
				metadata: {
					mode: "coder",
					version: "1.0",
					created_by: "test",
				},
			}

			const response = await client.createShard(shardRequest)

			expect(response).toBeDefined()
			expect(response.id).toBeDefined()
			expect(response.name).toBe("coder_mode_test")
			expect(response.category).toBe("test")
			expect(response.status).toMatch(/^(created|exists)$/)
			expect(response.tokens).toBeGreaterThan(0)
		})

		it.skip("should deduplicate identical shards", async () => {
			// Skip this test if MashAttention server is not running

			const shardRequest: ShardCreateRequest = {
				name: "duplicate_test",
				category: "test",
				content: "This is a test shard for deduplication",
				project_id: "mashcode_test",
			}

			// Create first shard
			const first = await client.createShard(shardRequest)
			expect(first.status).toBe("created")

			// Create identical shard
			const second = await client.createShard(shardRequest)
			expect(second.status).toBe("exists")
			expect(second.id).toBe(first.id)
		})
	})
})
