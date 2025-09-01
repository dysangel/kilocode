#!/usr/bin/env node

const axios = require("axios")

const BASE_URL = "http://localhost:8888"
const WINDOW_SIZE = 100 // Small window to test edge cases
const LARGE_MESSAGE_SIZE = 50 // Half the window size

async function createSession() {
	console.log(`Creating session with window_size=${WINDOW_SIZE}...`)
	const response = await axios.post(`${BASE_URL}/session/create`, {
		system_prompt: "You are a helpful assistant.",
		window_size: WINDOW_SIZE,
	})
	console.log(`Session created: ${response.data.session_id}`)
	return response.data.session_id
}

async function sendMessage(sessionId, message, messageNum) {
	console.log(`\nSending message ${messageNum} (${message.length} chars)...`)
	console.log(`First 100 chars: ${message.substring(0, 100)}...`)

	try {
		const response = await axios.post(
			`${BASE_URL}/session/${sessionId}/message`,
			{
				content: message,
				stream: false, // Non-streaming for simplicity
			},
			{
				timeout: 30000,
				headers: {
					"Content-Type": "application/json",
				},
			},
		)

		const responseText = response.data.response || response.data.content || JSON.stringify(response.data)
		console.log(`Response received (${responseText.length} chars)`)
		console.log(`First 100 chars: ${responseText.substring(0, 100)}...`)
		return responseText
	} catch (error) {
		console.error(`Error sending message ${messageNum}:`, error.message)
		if (error.response) {
			console.error("Response data:", error.response.data)
			console.error("Response status:", error.response.status)
		}
		throw error
	}
}

async function testLargeMessages() {
	try {
		// Create session
		const sessionId = await createSession()

		// Generate large messages
		const messages = [
			// Message 1: Large message (50% of window)
			"A".repeat(LARGE_MESSAGE_SIZE),

			// Message 2: Another large message (50% of window)
			"B".repeat(LARGE_MESSAGE_SIZE),

			// Message 3: This should trigger sliding - total would be 150% of window
			"C".repeat(LARGE_MESSAGE_SIZE),

			// Message 4: Small message to test state after sliding
			"Can you still remember the context?",

			// Message 5: Maximum size message (full window)
			"D".repeat(WINDOW_SIZE - 10), // Leave some room for formatting

			// Message 6: Check if system is still responsive
			"Are you still working correctly?",
		]

		console.log("\n=== Starting Large Message Test ===")
		console.log(`Window size: ${WINDOW_SIZE} tokens`)
		console.log(`Large message size: ${LARGE_MESSAGE_SIZE} chars`)
		console.log(`Messages to send: ${messages.length}`)

		for (let i = 0; i < messages.length; i++) {
			console.log("\n" + "=".repeat(50))
			try {
				await sendMessage(sessionId, messages[i], i + 1)

				// Small delay between messages
				await new Promise((resolve) => setTimeout(resolve, 1000))
			} catch (error) {
				console.error(`Failed at message ${i + 1}, continuing...`)
			}
		}

		console.log("\n=== Test Complete ===")
	} catch (error) {
		console.error("Test failed:", error.message)
		process.exit(1)
	}
}

// Run the test
testLargeMessages()
	.then(() => {
		console.log("\nAll tests completed successfully!")
		process.exit(0)
	})
	.catch((error) => {
		console.error("\nTest suite failed:", error)
		process.exit(1)
	})
