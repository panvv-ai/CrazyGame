import { describe, expect, it } from 'vitest'

import {
  CHAT_TOOLS,
  computeTrendSummary,
  runMobileChatAgent,
  trimChatHistory,
} from './mobileAiAgent'
import { NativeAiError, type NativeAiEvent, type NativeAiOptions } from './native'
import type { AISseEvent } from './types'

describe('mobileAiAgent', () => {
  it('trims chat history to the most recent window and skips empty messages', () => {
    const messages = Array.from({ length: 18 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: index === 17 ? '   ' : `msg-${index}`,
    }))
    const trimmed = trimChatHistory(messages, 6)
    expect(trimmed).toHaveLength(6)
    expect(trimmed[0].content).toBe('msg-11')
    expect(trimmed[5].content).toBe('msg-16')
  })

  it('computes deterministic 60-day trend stats from price history', () => {
    const points = Array.from({ length: 30 }, (_, index) => ({
      date: `2026-11-${String(index + 1).padStart(2, '0')}`,
      value: 100 + index * 0.5,
    }))
    const trend = computeTrendSummary(points)
    expect(trend).not.toBeNull()
    expect(trend?.points_count).toBe(30)
    expect(trend?.latest_close).toBeCloseTo(114.5, 2)
    expect(trend?.range_return_pct).toBeGreaterThan(10)
    expect(trend?.ma20).not.toBeNull()
    expect(trend?.vs_ma20_pct).toBeGreaterThan(0)
  })

  it('executes a tool-calling loop and streams the final answer', async () => {
    const events: AISseEvent[] = []
    const toolCallsSeen: Array<{ name: string; args: Record<string, unknown> }> = []
    let round = 0

    const result = await runMobileChatAgent({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: '查一下 515070 最新新闻' },
      ],
      tools: CHAT_TOOLS,
      executeTool: async (name, args) => {
        toolCallsSeen.push({ name, args })
        return { items: [{ title: '人工智能算力招标落地', kind: 'official' }] }
      },
      streamCall: async (msgs, onStreamEvent, options?: NativeAiOptions) => {
        round += 1
        if (round === 1) {
          expect(options?.tools?.length).toBeGreaterThan(0)
          onStreamEvent({ type: 'reasoning', content: '需要先查资讯' })
          onStreamEvent({
            type: 'tool_calls',
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: {
                  name: 'get_holding_intel',
                  arguments: JSON.stringify({ symbol: '515070' }),
                },
              },
            ],
          })
          onStreamEvent({ type: 'done', content: '' })
          return
        }
        const toolMsg = msgs.find((m) => m.role === 'tool')
        expect(toolMsg).toBeDefined()
        expect(String(toolMsg?.content)).toContain('人工智能算力招标落地')
        onStreamEvent({ type: 'delta', content: '根据最新官方资讯，' })
        onStreamEvent({ type: 'delta', content: '算力招标落地对板块构成催化。' })
        onStreamEvent({ type: 'done', content: '' })
      },
      onEvent: (event) => events.push(event),
    })

    expect(toolCallsSeen).toEqual([
      { name: 'get_holding_intel', args: { symbol: '515070' } },
    ])
    expect(result.content).toBe('根据最新官方资讯，算力招标落地对板块构成催化。')
    expect(result.toolsUsed).toEqual([{ name: 'get_holding_intel', ok: true }])
    expect(events.some((e) => e.type === 'stage' && e.stage === 'thinking')).toBe(true)
    expect(events.some((e) => e.type === 'tool' && e.tool === 'get_holding_intel')).toBe(true)
  })

  it('gracefully falls back to non-tool streaming when a provider rejects tools (400)', async () => {
    const callsWithTools: boolean[] = []
    const events: AISseEvent[] = []

    const result = await runMobileChatAgent({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: '聊聊组合' },
      ],
      tools: CHAT_TOOLS,
      executeTool: async () => ({}),
      streamCall: async (_msgs, onStreamEvent, options?: NativeAiOptions) => {
        const hasTools = Boolean(options?.tools?.length)
        callsWithTools.push(hasTools)
        if (hasTools) {
          throw new NativeAiError('ai_bad_request', 'tools not supported by model', 400)
        }
        onStreamEvent({ type: 'delta', content: '回退模式回答成功' })
        onStreamEvent({ type: 'done', content: '' })
      },
      onEvent: (event) => events.push(event),
    })

    expect(callsWithTools).toEqual([true, false])
    expect(result.content).toBe('回退模式回答成功')
    expect(result.toolsUsed).toEqual([])
  })

  it('stops cleanly when aborted via AbortSignal', async () => {
    const controller = new AbortController()
    const result = await runMobileChatAgent({
      messages: [{ role: 'user', content: 'hello' }],
      tools: CHAT_TOOLS,
      executeTool: async () => ({}),
      signal: controller.signal,
      streamCall: async (_msgs, onStreamEvent: (e: NativeAiEvent) => void) => {
        onStreamEvent({ type: 'delta', content: '半截回答' })
        controller.abort()
        const err = new Error('aborted')
        err.name = 'AbortError'
        throw err
      },
      onEvent: () => undefined,
    })

    expect(result.aborted).toBe(true)
    expect(result.content).toBe('半截回答')
  })
})
