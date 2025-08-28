/**
 * Test script to create a session and test generation
 * Run with: bun run src/services/mashattention/test-session-generation.ts
 */

import { MashAttentionClient } from "./MashAttentionClient"
import type { SessionCreateRequest, GenerateRequest } from "./types"

async function testSessionWithGeneration() {
	console.log("🚀 Testing MashAttention session and generation...\n")

	const client = new MashAttentionClient({
		baseUrl: "http://localhost:8888",
		timeout: 30000, // Longer timeout for generation
		debug: true,
	})

	try {
		// Step 1: Use the existing system shard we created
		const systemShardId = "shard_e0b2673e3526" // From our previous test

		// Step 2: Create a session with the system shard
		console.log("1. Creating session with system shard...")
		const sessionRequest: SessionCreateRequest = {
			name: "test_session",
			project_id: "mashcode_test",
			context_id: "vscode_user",
			base_shards: [systemShardId],
			window_size: 16384,
			auto_reset: false,
		}

		const session = await client.createSession(sessionRequest)
		console.log("✅ Session created!")
		console.log(`   Session ID: ${session.session_id}`)
		console.log(`   Active shards: ${session.active_shards.length}`)
		console.log(`   Total tokens: ${session.total_context_tokens}`)
		console.log(`   Window size: ${session.window_size}\n`)

		// Step 3: Test generation with the session
		console.log("2. Testing text generation...")
		const generateRequest: GenerateRequest = {
			session_id: session.session_id,
			prompt: "Write a simple Python function that calculates the factorial of a number.",
			max_tokens: 200,
			temperature: 0.7,
			stream: false,
		}

		const response = await client.generate(generateRequest)

		if ("text" in response) {
			console.log("✅ Generation successful!")
			console.log("\nGenerated response:")
			console.log("─".repeat(50))
			console.log(response.text)
			console.log("─".repeat(50))
			console.log()
		}

		// Step 4: Get session status to see token usage
		console.log("3. Checking session status after generation...")
		const status = await client.getSessionStatus(session.session_id)
		console.log(`   Message count: ${status.message_count}`)
		console.log(`   Window usage: ${status.window_usage} / ${status.window_size} tokens`)
		console.log(`   Active shards: ${status.active_shards.map((s) => s.name).join(", ")}\n`)

		// Step 5: Clean up - delete the session
		console.log("4. Cleaning up session...")
		await client.deleteSession(session.session_id)
		console.log("✅ Session deleted\n")

		console.log("🎉 All tests passed! MashAttention session and generation working perfectly.")
		console.log("\nNext steps:")
		console.log("1. Integrate with VSCode provider system")
		console.log("2. Auto-detect MashAttention when using LM Studio")
		console.log("3. Transparently accelerate all requests")
	} catch (error) {
		console.error("\n❌ Error during testing:", error)
		if (error instanceof Error) {
			console.error("Message:", error.message)
		}
	}
}

// Run the test
if (require.main === module) {
	testSessionWithGeneration().catch(console.error)
}

export { testSessionWithGeneration }
