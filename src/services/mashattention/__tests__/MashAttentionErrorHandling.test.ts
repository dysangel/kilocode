/**
 * Error Handling Tests for MashAttention Client
 * Tests various error scenarios including validation errors and connection failures
 */

import { MashAttentionClient } from "../MashAttentionClient"
import { ShardCreateRequest } from "../types"

describe("MashAttention Error Handling", () => {
	let client: MashAttentionClient

	beforeEach(() => {
		client = new MashAttentionClient({
			baseUrl: "http://localhost:8888",
			timeout: 1000,
			debug: false,
		})
	})

	describe("422 Validation Errors", () => {
		it("should handle invalid category validation error", async () => {
			const invalidRequest: ShardCreateRequest = {
				name: "test_shard",
				category: "invalid_category" as any, // Invalid category
				content: "Test content",
				project_id: "test_project",
			}

			try {
				await client.createShard(invalidRequest)
				throw new Error("Should have thrown validation error")
			} catch (error: any) {
				// Check that it's a 422 error
				if (error.message === "Should have thrown validation error") throw error
				expect(error.response?.status).toBe(422)

				// The error handler should have logged details
				// In a real test, we'd mock console.error to verify
			}
		})

		it("should handle empty content validation error", async () => {
			const invalidRequest: ShardCreateRequest = {
				name: "test_shard",
				category: "test",
				content: "", // Empty content should fail validation
				project_id: "test_project",
			}

			try {
				await client.createShard(invalidRequest)
				throw new Error("Should have thrown validation error")
			} catch (error: any) {
				if (error.message === "Should have thrown validation error") throw error
				expect(error.response?.status).toBe(422)
			}
		})

		it("should handle missing required fields", async () => {
			const invalidRequest = {
				// Missing required 'name' field
				category: "test",
				content: "Test content",
			} as ShardCreateRequest

			try {
				await client.createShard(invalidRequest)
				throw new Error("Should have thrown validation error")
			} catch (error: any) {
				if (error.message === "Should have thrown validation error") throw error
				expect(error.response?.status).toBe(422)
			}
		})
	})

	describe("Connection Failures", () => {
		it("should handle connection refused error", async () => {
			// Use a port that's definitely not running anything
			const offlineClient = new MashAttentionClient({
				baseUrl: "http://localhost:9999",
				timeout: 100,
				debug: false,
			})

			try {
				await offlineClient.checkHealth()
				throw new Error("Should have thrown connection error")
			} catch (error: any) {
				if (error.message === "Should have thrown connection error") throw error
				expect(error.code).toBe("ECONNREFUSED")
			}
		})

		it("should handle timeout errors", async () => {
			// Create client with very short timeout
			const timeoutClient = new MashAttentionClient({
				baseUrl: "http://localhost:8888",
				timeout: 1, // 1ms timeout - will definitely timeout
				debug: false,
			})

			try {
				await timeoutClient.createShard({
					name: "test",
					category: "test",
					content: "Large content that takes time to process...",
					project_id: "test",
				})
				throw new Error("Should have thrown timeout error")
			} catch (error: any) {
				if (error.message === "Should have thrown timeout error") throw error
				// Axios timeout errors have code ECONNABORTED
				expect(["ECONNABORTED", "ETIMEDOUT"]).toContain(error.code)
			}
		})
	})

	describe("Server Errors", () => {
		it.skip("should handle 404 not found errors", async () => {
			// This would need a mock server or actual invalid endpoint
			try {
				await client.getShard("non_existent_shard_id")
				throw new Error("Should have thrown 404 error")
			} catch (error: any) {
				if (error.message === "Should have thrown 404 error") throw error
				expect(error.response?.status).toBe(404)
			}
		})

		it.skip("should handle 500 internal server errors", async () => {
			// This would need to trigger a server error somehow
			// In practice, this might happen with malformed data
			// that passes client validation but breaks server
		})
	})

	describe("Retry Logic", () => {
		it("should retry initialization on transient failures", async () => {
			const { MashAttentionService } = await import("../MashAttentionService")
			const service = new MashAttentionService("http://localhost:9999")

			let initSuccess = false
			try {
				// Try to initialize with non-existent server
				// Should retry 3 times by default
				initSuccess = await service.initialize(3, 100) // 3 retries, 100ms delay
			} catch (error) {
				// Expected to fail after retries
			}

			expect(initSuccess).toBe(false)
			// In a real test, we'd mock detectMashAttention to verify it was called 3 times
		})
	})
})
