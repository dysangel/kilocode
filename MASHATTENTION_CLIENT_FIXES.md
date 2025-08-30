# MashAttention Client Implementation Fixes

## API Field Mismatches

- [ ] **SimpleMashAttentionHandler.ts:116** - Change `response.data.token_count` to `response.data.tokens` (server returns `tokens` not `token_count`)
- [ ] **SimpleMashAttentionHandler.ts:105** - Change `category: "scratchpad"` to `category: "test"` for test shard creation

## Missing Endpoint Implementation

- [ ] **MashAttentionModeManager.ts:240-241** - Re-enable the `/sessions/{id}/status` endpoint call
    - Remove the TODO comment
    - Uncomment the `getSessionStatus` call
    - The endpoint exists on the server at `GET /sessions/{session_id}/status`

## Error Handling Improvements

- [ ] **SimpleMashAttentionHandler.ts** - Use MashAttentionClient instead of direct axios calls
    - This will leverage the improved error handling in MashAttentionClient.ts (especially for 422 validation errors)
    - Replace all `axios.post()` calls with appropriate client methods
- [ ] Parse and display actual error details instead of generic `Failed to create shard: ${error}` messages

## Fix Hardcoded Assumptions

- [ ] **MashAttentionService.ts:243** - Replace hardcoded empty array with actual session status call

    ```typescript
    // Change from:
    const currentShardIds: string[] = [] // For now, assume empty

    // To:
    const status = await this.client.getSessionStatus(this.sessionId)
    const currentShardIds = status?.active_shards || []
    ```

## Code Quality Improvements

- [ ] Add retry logic for transient failures during MashAttention service initialization
- [ ] Consider adding a visual connection status indicator to show when MashAttention is available/unavailable
- [ ] Remove or properly handle the `temporary: true` metadata flag in test shards (server doesn't track this)

## Testing

- [ ] Update test files to use correct field names (`tokens` instead of `token_count`)
- [ ] Verify all test categories use "test" instead of "scratchpad"
- [ ] Add tests for error handling scenarios (422 validation errors, connection failures)

## Notes

- The server now supports all documented shard categories: 'system', 'file', 'goal', 'task', 'scratchpad', 'error', 'document', 'code', 'conversation', 'custom', 'test'
- The session status endpoint is fully implemented at `GET /sessions/{session_id}/status`
- Individual shard details can be retrieved at `GET /shards/{shard_id}`
