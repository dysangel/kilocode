# Shard Category Strategy for MashCode Integration

## Shard Categories and Their Uses

### 1. `system` - System Prompts & Modes

**What to cache:**

- Mode prompts (Architect, Coder, Reviewer, etc.)
- Custom user-defined modes
- Base system instructions
- Model-specific prompts

**Strategy:**

```typescript
// Pre-cache ALL modes on startup
async function initializeSystemShards() {
	const modes = ["architect", "coder", "reviewer", ...customModes]
	for (const mode of modes) {
		const prompt = getSystemPromptForMode(mode)
		await createShard({
			name: `mode_${mode}`,
			category: "system",
			content: prompt,
			project_id: "global", // Shared across projects
		})
	}
}

// Instant mode switching
async function switchMode(newMode: string) {
	// Remove old mode shard, add new one
	await mashShards(sessionId, {
		remove: [currentModeShardId],
		add: [modeShards.get(newMode)],
	})
}
```

### 2. `file` - Source Code & Documents

**What to cache:**

- Currently open files
- Recently accessed files
- Project context files (.env, config, README)
- Dependencies and imports

**Strategy:**

```typescript
// Cache files as they're accessed
async function includeFile(path: string, content: string) {
	const shardId = await createShard({
		name: path,
		category: "file",
		content: `File: ${path}\n\`\`\`\n${content}\n\`\`\``,
		project_id: currentProject,
		metadata: {
			path,
			language: detectLanguage(path),
			lastModified: Date.now(),
		},
	})

	// Add to current session
	await mashShards(sessionId, { add: [shardId] })

	// Track for quick switching
	fileShards.set(path, shardId)
}
```

### 3. `goal` - High-Level Objectives

**What to cache:**

- Project goals
- Current feature being implemented
- User's stated objectives
- Architecture decisions

**Strategy:**

```typescript
// Extract and cache goals from conversation
async function setProjectGoal(goal: string) {
	const shardId = await createShard({
		name: "project_goal",
		category: "goal",
		content: `Project Goal: ${goal}`,
		project_id: currentProject,
	})

	// Goals persist across mode switches
	baseShards.push(shardId)
}

// Could parse from README or user statements
async function extractGoals(conversation: Message[]) {
	const goals = parseGoalsFromMessages(conversation)
	for (const goal of goals) {
		await createGoalShard(goal)
	}
}
```

### 4. `task` - Specific Tasks

**What to cache:**

- Current task description
- Acceptance criteria
- Task context
- Related issue/PR description

**Strategy:**

```typescript
// Cache current task context
async function setCurrentTask(task: string, context?: string) {
	// Remove previous task shard if exists
	if (currentTaskShardId) {
		await mashShards(sessionId, { remove: [currentTaskShardId] })
	}

	const shardId = await createShard({
		name: "current_task",
		category: "task",
		content: `Current Task: ${task}\n${context || ""}`,
		project_id: currentProject,
	})

	await mashShards(sessionId, { add: [shardId] })
	currentTaskShardId = shardId
}

// Could integrate with GitHub issues
async function loadGitHubIssue(issueNumber: number) {
	const issue = await fetchIssue(issueNumber)
	return createShard({
		name: `issue_${issueNumber}`,
		category: "task",
		content: formatIssueAsContext(issue),
	})
}
```

### 5. `scratchpad` - Working Memory

**What to cache:**

- Temporary notes
- Intermediate results
- Planning documents
- Debug information
- Shell command outputs

**Strategy:**

```typescript
// Dynamic working memory
class ScratchpadManager {
	private scratchShards: Map<string, string> = new Map()

	async addNote(key: string, content: string) {
		const shardId = await createShard({
			name: `scratch_${key}`,
			category: "scratchpad",
			content: content,
			project_id: currentProject,
		})

		this.scratchShards.set(key, shardId)
		await mashShards(sessionId, { add: [shardId] })
	}

	async clearScratchpad() {
		const shardIds = Array.from(this.scratchShards.values())
		await mashShards(sessionId, { remove: shardIds })
		this.scratchShards.clear()
	}

	async updateNote(key: string, content: string) {
		// Remove old, add new
		const oldShard = this.scratchShards.get(key)
		const newShard = await createShard({
			name: `scratch_${key}`,
			category: "scratchpad",
			content: content,
		})

		await mashShards(sessionId, {
			remove: oldShard ? [oldShard] : [],
			add: [newShard],
		})
	}
}

// Example: Cache terminal output
async function cacheTerminalOutput(command: string, output: string) {
	await scratchpad.addNote(
		"last_command",
		`
Last Command Output:
$ ${command}
${output}
    `,
	)
}
```

### 6. `error` - Error Context

**What to cache:**

- Error messages
- Stack traces
- Failed test output
- Linting errors
- Build failures

**Strategy:**

```typescript
// Intelligent error context management
class ErrorContextManager {
	private errorShards: string[] = []

	async addError(error: Error | string, context?: any) {
		const shardId = await createShard({
			name: "error_context",
			category: "error",
			content: formatErrorContext(error, context),
			project_id: currentProject,
			metadata: {
				timestamp: Date.now(),
				type: error instanceof Error ? error.name : "generic",
			},
		})

		this.errorShards.push(shardId)
		await mashShards(sessionId, { add: [shardId] })

		// Auto-remove old errors (keep last 3)
		if (this.errorShards.length > 3) {
			const toRemove = this.errorShards.shift()!
			await mashShards(sessionId, { remove: [toRemove] })
		}
	}

	async clearErrors() {
		await mashShards(sessionId, { remove: this.errorShards })
		this.errorShards = []
	}
}

// Example: Catch and cache build errors
async function handleBuildError(error: string) {
	await errorContext.addError(error, {
		command: "npm run build",
		cwd: process.cwd(),
	})

	// Error context helps AI understand and fix issues
}
```

## Composition Strategies

### Base Session Composition

```typescript
interface SessionComposition {
	// Always present
	system: string[] // Current mode

	// Project context
	goal?: string[] // Project goals
	file: string[] // Active files

	// Dynamic context
	task?: string // Current task
	scratchpad: string[] // Working memory
	error: string[] // Recent errors
}

// Example: Full context for debugging session
const debugSession: SessionComposition = {
	system: ["mode_debugger"],
	goal: ["project_goal_shard"],
	file: ["main.py", "test_main.py"],
	task: "fix_test_failures",
	scratchpad: ["test_output"],
	error: ["pytest_failure", "type_error"],
}
```

### Smart Shard Management

```typescript
class ShardOrchestrator {
	private composition: SessionComposition

	async optimizeComposition() {
		// Remove redundant shards
		await this.deduplicateShards()

		// Prioritize by relevance
		await this.prioritizeShards()

		// Manage token budget
		await this.enforceTokenLimit()
	}

	async switchContext(from: "coding" | "debugging" | "reviewing", to: typeof from) {
		const transitions = {
			"coding->debugging": async () => {
				// Add error context, test files
				await this.addErrorContext()
				await this.includeTestFiles()
			},
			"debugging->reviewing": async () => {
				// Clear errors, add documentation
				await this.clearErrorContext()
				await this.includeDocumentation()
			},
			"reviewing->coding": async () => {
				// Clear review context, restore working files
				await this.clearReviewContext()
				await this.restoreWorkingFiles()
			},
		}

		const key = `${from}->${to}`
		await transitions[key]?.()
	}
}
```

## Implementation Priority

1. **System (Modes)** - Biggest performance win
2. **File** - Most frequently switched context
3. **Error** - Critical for debugging workflows
4. **Task** - Helps maintain focus
5. **Scratchpad** - Useful for complex tasks
6. **Goal** - Nice to have for long sessions

## Token Budget Management

```typescript
const TOKEN_BUDGETS = {
	system: 2000, // Modes can be large
	file: 8000, // Multiple files
	goal: 500, // Brief objectives
	task: 1000, // Current task context
	scratchpad: 2000, // Working memory
	error: 1500, // Error details
	conversation: 4000, // Remaining for chat
}

async function enforceTokenBudget(composition: SessionComposition) {
	let totalTokens = 0

	for (const [category, shardIds] of Object.entries(composition)) {
		const categoryTokens = await countTokensForShards(shardIds)

		if (categoryTokens > TOKEN_BUDGETS[category]) {
			// Trim or rotate shards
			await trimCategory(category, shardIds, TOKEN_BUDGETS[category])
		}

		totalTokens += categoryTokens
	}

	return totalTokens
}
```

## Benefits

1. **Semantic Organization**: Each category has clear purpose
2. **Smart Composition**: Can optimize context based on activity
3. **Token Efficiency**: Manage budget per category
4. **Debugging Support**: Error context improves fix suggestions
5. **Task Focus**: Maintains relevant context
6. **Working Memory**: Preserves intermediate state

This strategy leverages all shard categories to create an intelligent context management system that adapts to the user's current activity.
