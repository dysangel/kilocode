#!/usr/bin/env node

const axios = require("axios")

const BASE_URL = "http://localhost:8888"

async function createSession(windowSize) {
	const response = await axios.post(`${BASE_URL}/session/create`, {
		system_prompt: "You are a helpful assistant for testing edge cases.",
		window_size: windowSize,
	})
	return response.data.session_id
}

async function sendMessage(sessionId, message) {
	try {
		const response = await axios.post(
			`${BASE_URL}/session/${sessionId}/message`,
			{
				content: message,
				stream: false,
			},
			{
				timeout: 30000,
				headers: { "Content-Type": "application/json" },
			},
		)
		return response.data
	} catch (error) {
		return { error: error.message, status: error.response?.status }
	}
}

async function runEdgeCaseTests() {
	const tests = [
		{
			name: "Two 10K token messages with 16K window",
			windowSize: 16384,
			messages: [
				"First large message. " + "x".repeat(10000),
				"Second large message. " + "y".repeat(10000),
				"Can you see the first message?",
			],
		},
		{
			name: "Message exactly window size",
			windowSize: 1000,
			messages: ["x".repeat(1000), "Did that work?"],
		},
		{
			name: "Message larger than window",
			windowSize: 100,
			messages: ["x".repeat(200), "Can you respond?"],
		},
		{
			name: "Rapid small messages filling window",
			windowSize: 100,
			messages: Array(50).fill("Small msg "), // 50 * ~10 chars = 500 chars
		},
		{
			name: "Alternating large and small messages",
			windowSize: 1000,
			messages: [
				"x".repeat(400),
				"small",
				"y".repeat(400),
				"small",
				"z".repeat(400),
				"What letters did you see?",
			],
		},
	]

	for (const test of tests) {
		console.log("\n" + "=".repeat(60))
		console.log(`TEST: ${test.name}`)
		console.log(`Window size: ${test.windowSize}`)
		console.log("=".repeat(60))

		try {
			const sessionId = await createSession(test.windowSize)
			console.log(`Session created: ${sessionId}`)

			for (let i = 0; i < test.messages.length; i++) {
				const msg = test.messages[i]
				console.log(`\nMessage ${i + 1} (${msg.length} chars): ${msg.substring(0, 50)}...`)

				const result = await sendMessage(sessionId, msg)

				if (result.error) {
					console.error(`❌ ERROR: ${result.error} (status: ${result.status})`)
					break
				} else {
					const response = result.response || result.content || JSON.stringify(result)
					console.log(`✅ Response: ${response.substring(0, 100)}...`)
				}

				// Small delay
				await new Promise((resolve) => setTimeout(resolve, 500))
			}
		} catch (error) {
			console.error(`❌ Test failed: ${error.message}`)
		}
	}
}

// Also test what happens when we send 2 back-to-back 10K messages
async function testBackToBackLargeMessages() {
	console.log("\n" + "=".repeat(60))
	console.log("STRESS TEST: Back-to-back 10K messages")
	console.log("=".repeat(60))

	const sessionId = await createSession(16384)

	// Create 10K character messages (approximately 2-3K tokens each)
	const largeText1 =
		`This is the first large message. ${Array(100).fill("The quick brown fox jumps over the lazy dog. ").join("")}`.repeat(
			50,
		)
	const largeText2 =
		`This is the second large message. ${Array(100).fill("Pack my box with five dozen liquor jugs. ").join("")}`.repeat(
			50,
		)

	console.log(`\nSending first 10K message (${largeText1.length} chars)...`)
	const result1 = await sendMessage(sessionId, largeText1)
	console.log("First response:", result1.error ? `ERROR: ${result1.error}` : "SUCCESS")

	console.log(`\nSending second 10K message (${largeText2.length} chars)...`)
	const result2 = await sendMessage(sessionId, largeText2)
	console.log("Second response:", result2.error ? `ERROR: ${result2.error}` : "SUCCESS")

	// Test if context is maintained
	console.log("\nTesting context retention...")
	const result3 = await sendMessage(sessionId, "Can you tell me what the first message was about?")
	console.log("Context test:", result3.error ? `ERROR: ${result3.error}` : result3.response || result3.content)
}

// Run all tests
async function main() {
	try {
		await runEdgeCaseTests()
		await testBackToBackLargeMessages()
		console.log("\n✅ All tests completed!")
	} catch (error) {
		console.error("\n❌ Test suite failed:", error)
		process.exit(1)
	}
}

main()
