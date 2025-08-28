/**
 * Simple direct test of MashAttention server
 * Run with: npx tsx src/services/mashattention/simple-test.ts
 */

import axios from "axios"

const SERVER_URL = "http://localhost:8888"

async function testMashAttention() {
	console.log("\n🧪 Testing MashAttention Server at", SERVER_URL)
	console.log("=".repeat(50))

	try {
		// 1. Health Check
		console.log("\n1. Health Check...")
		const healthResponse = await axios.get(`${SERVER_URL}/health`)
		console.log("   ✅ Server is", healthResponse.data.status)
		console.log("   Version:", healthResponse.data.version)
		console.log("   Service:", healthResponse.data.service)

		// 2. Create Session
		console.log("\n2. Creating Session...")
		const sessionResponse = await axios.post(`${SERVER_URL}/sessions/create`, {
			model: "qwen2.5-coder:7b",
		})
		const sessionId = sessionResponse.data.session_id
		console.log("   ✅ Session created:", sessionId)
		console.log("   Model:", sessionResponse.data.model)
		console.log("   Window:", sessionResponse.data.window_size)

		// 3. Create a test shard
		console.log("\n3. Creating Test Shard...")
		const shardResponse = await axios.post(`${SERVER_URL}/shards/create`, {
			name: "test_shard",
			category: "scratchpad",
			content:
				"This is a test shard created by the simple test script.\nIt contains some sample text to verify the API is working.",
			metadata: {
				created_by: "simple-test",
				timestamp: new Date().toISOString(),
			},
		})
		const shardId = shardResponse.data.id
		console.log("   ✅ Shard created:", shardId)
		console.log("   Tokens:", shardResponse.data.token_count)
		console.log("   Hash:", shardResponse.data.content_hash?.slice(0, 16) + "...")

		// 4. Add shard to session
		console.log("\n4. Adding Shard to Session...")
		const mashResponse = await axios.post(`${SERVER_URL}/sessions/${sessionId}/mash`, {
			add: [shardId],
		})
		console.log("   ✅ Shard added to session")
		console.log("   Active shards:", mashResponse.data.active_shards.length)
		console.log("   Total tokens:", mashResponse.data.total_tokens)

		// 5. Get session status
		console.log("\n5. Getting Session Status...")
		const statusResponse = await axios.get(`${SERVER_URL}/sessions/${sessionId}/status`)
		console.log("   Session ID:", statusResponse.data.session_id)
		console.log("   Active Shards:", statusResponse.data.active_shards.length)
		console.log("   Context Tokens:", statusResponse.data.total_context_tokens)
		console.log("   Window Usage:", `${statusResponse.data.window_usage}/${statusResponse.data.window_size}`)

		// 6. List shards
		console.log("\n6. Listing Shards...")
		const listResponse = await axios.get(`${SERVER_URL}/shards/list`, {
			params: { limit: 5 },
		})
		console.log("   Total shards:", listResponse.data.total)
		console.log("   Retrieved:", listResponse.data.shards.length)
		listResponse.data.shards.forEach((shard: any) => {
			console.log(`   - ${shard.name} (${shard.category}): ${shard.token_count} tokens`)
		})

		// 7. Cleanup
		console.log("\n7. Cleanup...")
		await axios.delete(`${SERVER_URL}/shards/${shardId}`)
		console.log("   ✅ Shard deleted")
		await axios.delete(`${SERVER_URL}/sessions/${sessionId}`)
		console.log("   ✅ Session deleted")

		console.log("\n✨ All tests passed successfully!\n")
		return true
	} catch (error: any) {
		console.error("\n❌ Test failed!")

		if (error.code === "ECONNREFUSED") {
			console.error("\n   MashAttention server is not running!")
			console.error("   Start it with: python -m mashattention.server")
		} else if (error.response) {
			console.error("\n   HTTP Error:", error.response.status)
			console.error("   Message:", error.response.data)
		} else {
			console.error("\n   Error:", error.message)
		}

		console.error("\nDebug info:")
		console.error("  - URL:", SERVER_URL)
		console.error("  - Error code:", error.code)
		console.error("  - Full error:", error)

		return false
	}
}

// Run the test
testMashAttention().then((success) => {
	process.exit(success ? 0 : 1)
})
