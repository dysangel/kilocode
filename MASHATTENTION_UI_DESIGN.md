# MashAttention UI Design & Integration

## Overview

This document outlines the UI elements needed for MashAttention integration in MashCode, focusing on minimal, informative indicators that enhance the user experience without cluttering the interface.

## Design Principles

1. **Invisible by Default**: MashAttention should work seamlessly without requiring user attention
2. **Progressive Disclosure**: Basic status visible, detailed info on demand
3. **Performance Focus**: Emphasize speed improvements when relevant
4. **Existing Patterns**: Reuse current UI components and patterns

## UI Components

### 1. MashAttention Status Badge (Primary Indicator)

**Location:** Chat input area, next to existing IndexingStatusBadge
**Component:** `/webview-ui/src/components/mashattention/MashStatusBadge.tsx`

**Visual Design:**

```
[⚡ 3 shards | <50ms]
```

- Lightning bolt icon (⚡) for speed emphasis
- Shard count badge
- Response time indicator (when impressive)
- Color coding:
    - Green: Active and fast (<100ms switches)
    - Yellow: Processing/building cache
    - Gray: Disabled or fallback mode
    - Red: Error state

**Hover Tooltip:**

```
MashAttention Active
━━━━━━━━━━━━━━━━━
Mode: architect (cached)
Files: 2 of 3 cached
Last switch: 47ms
Cache efficiency: 92%
```

**Click Action:** Opens detailed shard management popover

### 2. Enhanced Context Window Progress

**Location:** Task header area (KiloTaskHeader)
**Component:** Extend existing `ContextWindowProgress.tsx`

**Visual Enhancement:**

```
[■■■■■□□□□□□□□□□□] 4.2k/16k tokens
 ↑   ↑     ↑
 |   |     └── Available space
 |   └── Active conversation (MashCache)
 └── Memory shards (color-coded by type)
```

**Color Coding:**

- Dark blue: System/mode shards
- Green: File shards
- Purple: Memory/context shards
- Light blue: Conversation cache
- Gray: Available space

**Hover Details:**

```
Context Composition:
• System mode: 512 tokens (cached)
• main.py: 1024 tokens (cached)
• utils.py: 856 tokens (cached)
• Conversation: 1808 tokens
• Available: 11,800 tokens
```

### 3. Performance Metrics Enhancement

**Location:** Task header metrics area
**Component:** Extend existing metrics display

**Current Display:**

```
Tokens: 1.5k in / 2.3k out | Cache: 24 reads / 1 write | Cost: $0.0234
```

**Enhanced Display:**

```
Tokens: 1.5k in / 2.3k out | Cache: 24 reads / 1 write | Shards: 3 active / 12 cached | Cost: $0.0234
```

**Additional Metrics (on hover):**

- Mode switches today: 15 (saved ~45s)
- File switches today: 32 (saved ~64s)
- Cache hit rate: 89%
- Memory saved: 67%

### 4. Shard Management Popover

**Location:** Triggered from MashStatusBadge click
**Component:** `/webview-ui/src/components/mashattention/ShardManagementPopover.tsx`

**Layout:**

```
┌─────────────────────────────────┐
│ MashAttention Manager           │
├─────────────────────────────────┤
│ Active Shards (3)                │
│ ┌───────────────────────────┐   │
│ │ ⚙️ architect_mode         │   │
│ │    512 tokens | <1ms      │   │
│ └───────────────────────────┘   │
│ ┌───────────────────────────┐   │
│ │ 📄 src/main.py           │   │
│ │    1024 tokens | cached   │   │
│ └───────────────────────────┘   │
│ ┌───────────────────────────┐   │
│ │ 📄 src/utils.py          │   │
│ │    856 tokens | cached    │   │
│ └───────────────────────────┘   │
├─────────────────────────────────┤
│ Cached Shards (9)               │
│ [Show All ▼]                    │
├─────────────────────────────────┤
│ Performance                      │
│ • Avg switch time: 47ms         │
│ • Cache efficiency: 92%         │
│ • Memory usage: 245MB/500MB     │
└─────────────────────────────────┘
```

### 5. Mode Switching Integration

**Location:** Existing mode selector
**Enhancement:** Visual indicator for cached modes

**Display:**

```
Select Mode ▼
├─ ⚡ Architect (cached)
├─ ⚡ Coder (cached)
├─ ⚡ Reviewer (cached)
└─ Custom Mode (not cached)
```

Lightning bolt (⚡) indicates instant switching available.

### 6. Settings Integration

**Location:** Settings view
**New Section:** MashAttention configuration

```
MashAttention Settings
━━━━━━━━━━━━━━━━━━━━━
☑ Enable MashAttention acceleration
Server URL: [http://localhost:8888]
☑ Show performance metrics
☑ Auto-cache frequently used files
Cache Strategy: [Balanced ▼]
Maximum memory: [500MB]
[Clear Cache] [View Statistics]
```

## State Management Integration

### Extension State Additions

```typescript
interface MashAttentionState {
	enabled: boolean
	connected: boolean
	currentSession?: string
	activeShards: Array<{
		id: string
		name: string
		category: string
		tokens: number
		cached: boolean
	}>
	cachedShards: number
	performance: {
		lastSwitchTime: number
		avgSwitchTime: number
		cacheHitRate: number
		memorySaved: number
	}
	health: {
		serverStatus: "healthy" | "degraded" | "offline"
		memoryUsage: number
		maxMemory: number
	}
}
```

## Implementation Phases

### Phase 1: Minimal Indicators (Week 1)

1. **MashStatusBadge** - Simple status indicator
2. **Enhanced metrics** - Add shard count to existing metrics
3. **State integration** - Add MashAttention to extension state

### Phase 2: Visual Enhancement (Week 2)

1. **Context progress bar** - Color-coded shard visualization
2. **Mode selector enhancement** - Cache indicators
3. **Performance tooltips** - Detailed metrics on hover

### Phase 3: Management UI (Week 3)

1. **Shard management popover** - Detailed shard view
2. **Settings section** - Configuration options
3. **Statistics view** - Performance dashboard

## User Flows

### Flow 1: Automatic Operation (Default)

1. User works normally
2. MashAttention operates invisibly
3. Status badge shows green with shard count
4. User notices faster mode/file switching

### Flow 2: Performance Curiosity

1. User hovers over status badge
2. Sees impressive performance metrics
3. Clicks for detailed view
4. Discovers cache efficiency and time saved

### Flow 3: Manual Optimization

1. User opens shard manager
2. Views cached vs uncached files
3. Pre-caches frequently used files
4. Monitors performance improvements

## Visual Mockups

### Status Badge States

**Active & Fast:**

```
[⚡ 3 shards | 47ms] (green)
```

**Building Cache:**

```
[⚡ Building... | 2/3] (yellow pulse)
```

**Fallback Mode:**

```
[⚡ Fallback mode] (gray)
```

**Error State:**

```
[⚡ Connection lost] (red)
```

## Accessibility Considerations

1. **Screen Readers:** All indicators have descriptive ARIA labels
2. **Keyboard Navigation:** Popover accessible via keyboard
3. **Color Blind:** Icons supplement color coding
4. **Reduced Motion:** Respect user preferences for animations

## Testing Requirements

### Visual Testing

- Badge renders correctly in all states
- Progress bar shows accurate shard distribution
- Popover displays shard details correctly
- Performance metrics update in real-time

### Interaction Testing

- Badge click opens popover
- Hover tooltips appear with correct timing
- Settings changes reflect immediately
- Mode switching shows cache status

### Performance Testing

- UI updates don't block main thread
- Metrics collection has minimal overhead
- State updates are debounced appropriately

## Success Metrics

1. **Discoverability:** >80% of users notice performance improvements
2. **Understanding:** >60% understand what shards represent
3. **Engagement:** >30% explore detailed metrics
4. **Satisfaction:** Positive feedback on speed improvements

## Future Enhancements

1. **Shard Suggestions:** AI-powered cache recommendations
2. **Team Sharing:** Share cached shards across team
3. **Analytics Dashboard:** Detailed usage analytics
4. **Predictive Caching:** Pre-cache based on patterns
