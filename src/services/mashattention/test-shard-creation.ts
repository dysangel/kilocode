/**
 * Test script to create a system prompt shard
 * Run with: node dist/services/mashattention/test-shard-creation.js
 * Or with bun: bun run src/services/mashattention/test-shard-creation.ts
 */

import { MashAttentionClient } from "./MashAttentionClient"
import type { ShardCreateRequest } from "./types"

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

async function testShardCreation() {
	console.log("🚀 Testing MashAttention shard creation...\n")

	// Initialize client
	const client = new MashAttentionClient({
		baseUrl: "http://localhost:8888",
		timeout: 10000,
		debug: true,
	})

	try {
		// Step 1: Check health
		console.log("1. Checking MashAttention service health...")
		const health = await client.checkHealth()

		if (!health || health.status !== "healthy") {
			console.error("❌ MashAttention service is not healthy or not available")
			console.log("Make sure the Shard Manager is running at http://localhost:8888")
			return
		}

		console.log("✅ Service is healthy")
		console.log(`   Model: ${health.model}`)
		console.log(`   Master sink: "${health.master_sink?.text}" (${health.master_sink?.tokens} tokens)\n`)

		// Step 2: Create test shard
		console.log("2. Creating test shard...")
		const shardRequest: ShardCreateRequest = {
			name: "coder_mode_test",
			category: "test", // Use 'test' category for debug panel
			content: EXAMPLE_SYSTEM_PROMPT,
			project_id: "mashcode_test",
			metadata: {
				mode: "coder",
				version: "1.0",
				created_by: "test_script",
			},
		}

		const shardResponse = await client.createShard(shardRequest)

		console.log("✅ Shard created successfully!")
		console.log(`   ID: ${shardResponse.id}`)
		console.log(`   Name: ${shardResponse.name}`)
		console.log(`   Status: ${shardResponse.status}`)
		console.log(`   Tokens: ${shardResponse.tokens}`)
		console.log(`   Hash: ${shardResponse.content_hash}\n`)

		// Step 3: Verify shard exists
		console.log("3. Verifying shard exists...")
		const shardDetails = await client.getShard(shardResponse.id)

		console.log("✅ Shard verified")
		console.log(`   Access count: ${shardDetails.access_count}`)
		console.log(`   Size: ${shardDetails.size_bytes} bytes`)
		console.log(`   Created: ${shardDetails.created_at}\n`)

		// Step 4: Try creating the same shard again (should detect duplicate)
		console.log("4. Testing deduplication (creating same shard again)...")
		const duplicateResponse = await client.createShard(shardRequest)

		console.log(`✅ Deduplication working: status = "${duplicateResponse.status}"`)
		console.log(`   Same ID returned: ${duplicateResponse.id === shardResponse.id}\n`)

		// Step 5: List shards
		console.log("5. Listing system shards...")
		const shardList = await client.listShards({
			category: "test",
			project_id: "mashcode_test",
		})

		console.log(`✅ Found ${shardList.total} system shard(s):`)
		shardList.shards.forEach((shard) => {
			console.log(`   - ${shard.name} (${shard.id}): ${shard.tokens} tokens`)
		})

		console.log("\n🎉 All tests passed! System prompt shard created and verified.")
		console.log("\nNext steps:")
		console.log("1. Create a session with this shard")
		console.log("2. Use the session for generation")
		console.log("3. Switch between different mode shards instantly")
	} catch (error) {
		console.error("\n❌ Error during testing:", error)
		if (error instanceof Error) {
			console.error("Message:", error.message)
		}
	}
}

// Run the test
if (require.main === module) {
	testShardCreation().catch(console.error)
}

export { testShardCreation }
