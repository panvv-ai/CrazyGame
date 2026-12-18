import {
  NativeAiError,
  type NativeAiEvent,
  type NativeAiOptions,
  type NativeToolCall,
} from './native'
import type { AISseEvent } from './types'

export const MAX_CHAT_HISTORY_MESSAGES = 12

export const CHAT_TOOLS: Array<Record<string, unknown>> = [
  {
    type: 'function',
    function: {
      name: 'get_quote_and_trend',
      description:
        'Fetch latest live quote and 60-day trend statistics (range return, MA20 distance, high/low, volatility) for a stock, ETF, or open-end fund.',
      parameters: {
        type: 'object',
        properties: {
          symbol: {
            type: 'string',
            description: 'Ticker symbol, e.g. 515070, 600519, 00700, NVDA',
          },
          market: {
            type: 'string',
            enum: ['CN', 'HK', 'US', 'FUND'],
            description: 'Optional market code if known',
          },
        },
        required: ['symbol'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_holding_intel',
      description:
        'Fetch recent 48h public news, company announcements, 7x24 flash items, and market chatter/rumors for an instrument or ETF theme.',
      parameters: {
        type: 'object',
        properties: {
          symbol: { type: 'string', description: 'Ticker symbol' },
          name: {
            type: 'string',
            description: 'Optional instrument name for ETF theme keyword extraction',
          },
          asset_type: {
            type: 'string',
            enum: ['stock', 'listed_etf', 'open_end_fund'],
          },
        },
        required: ['symbol'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_portfolio_diagnosis',
      description:
        'Fetch deterministic portfolio health score, deduction factors, correlations, volatility, positions, and latest daily report summary.',
      parameters: {
        type: 'object',
        properties: {
          portfolio_id: {
            type: 'number',
            description: 'Optional portfolio ID; defaults to the active portfolio if omitted',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_instrument',
      description:
        'Search stocks, CN-listed ETFs, or open-end funds by keyword or ticker code and return top matches with live quotes.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Name or ticker keyword to search' },
        },
        required: ['query'],
      },
    },
  },
]

export interface TrendSummary {
  points_count: number
  start_date: string
  end_date: string
  latest_close: number
  range_return_pct: number | null
  return_20d_pct: number | null
  high_60d: number
  low_60d: number
  ma20: number | null
  vs_ma20_pct: number | null
  annualized_volatility_pct: number | null
}

export function computeTrendSummary(
  points: Array<{ date: string; value: number }>
): TrendSummary | null {
  const ordered = [...points]
    .filter((item) => item.date && Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-60)
  if (ordered.length < 2) return null

  const first = ordered[0]
  const last = ordered[ordered.length - 1]
  const values = ordered.map((item) => item.value)
  const high = Math.max(...values)
  const low = Math.min(...values)
  const rangeReturnPct =
    first.value > 0 ? Number((((last.value / first.value) - 1) * 100).toFixed(2)) : null

  const base20 = ordered.length >= 21 ? ordered[ordered.length - 21] : null
  const return20dPct =
    base20 && base20.value > 0
      ? Number((((last.value / base20.value) - 1) * 100).toFixed(2))
      : null

  const maWindow = values.slice(-20)
  const ma20 =
    maWindow.length >= 10
      ? Number((maWindow.reduce((sum, v) => sum + v, 0) / maWindow.length).toFixed(4))
      : null
  const vsMa20Pct =
    ma20 && ma20 > 0 ? Number((((last.value / ma20) - 1) * 100).toFixed(2)) : null

  let volatilityPct: number | null = null
  if (values.length >= 20) {
    const returns: number[] = []
    for (let i = 1; i < values.length; i += 1) {
      returns.push(values[i] / values[i - 1] - 1)
    }
    const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length
    const variance =
      returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) /
      Math.max(1, returns.length - 1)
    volatilityPct = Number((Math.sqrt(variance * 252) * 100).toFixed(1))
  }

  return {
    points_count: ordered.length,
    start_date: first.date,
    end_date: last.date,
    latest_close: Number(last.value.toFixed(4)),
    range_return_pct: rangeReturnPct,
    return_20d_pct: return20dPct,
    high_60d: Number(high.toFixed(4)),
    low_60d: Number(low.toFixed(4)),
    ma20,
    vs_ma20_pct: vsMa20Pct,
    annualized_volatility_pct: volatilityPct,
  }
}

export function trimChatHistory<T extends { role: string; content: string }>(
  messages: T[],
  maxMessages = MAX_CHAT_HISTORY_MESSAGES
): Array<{ role: string; content: string }> {
  return messages
    .filter((message) => typeof message.content === 'string' && message.content.trim().length > 0)
    .slice(-Math.max(1, maxMessages))
    .map((message) => ({
      role: message.role,
      content: message.content,
    }))
}

export type ChatToolExecutor = (
  name: string,
  args: Record<string, unknown>
) => Promise<unknown>

export type ChatStreamInvoker = (
  messages: Array<Record<string, unknown>>,
  onStreamEvent: (event: NativeAiEvent) => void,
  options?: NativeAiOptions
) => Promise<void>

export interface MobileChatAgentResult {
  content: string
  toolsUsed: Array<{ name: string; ok: boolean }>
  aborted: boolean
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function isUnsupportedToolsError(error: unknown): boolean {
  if (!(error instanceof NativeAiError)) return false
  if (error.status === 400 || error.status === 422 || error.code === 'ai_bad_request') {
    return true
  }
  const msg = (error.detail || error.message || '').toLowerCase()
  return msg.includes('tool') || msg.includes('function')
}

function safeParseArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export async function runMobileChatAgent(options: {
  messages: Array<Record<string, unknown>>
  tools?: Array<Record<string, unknown>>
  executeTool: ChatToolExecutor
  streamCall: ChatStreamInvoker
  onEvent: (event: AISseEvent) => void
  signal?: AbortSignal
  maxRounds?: number
}): Promise<MobileChatAgentResult> {
  const { executeTool, streamCall, onEvent, signal } = options
  const maxRounds = options.maxRounds ?? 3
  const conversation: Array<Record<string, unknown>> = [...options.messages]
  const toolsUsed: Array<{ name: string; ok: boolean }> = []
  let activeTools = options.tools && options.tools.length ? options.tools : undefined
  let finalContent = ''
  let fallbackAttempted = false

  for (let round = 0; round <= maxRounds; round += 1) {
    if (signal?.aborted) {
      return { content: finalContent, toolsUsed, aborted: true }
    }
    const allowToolsThisRound = Boolean(activeTools && round < maxRounds)
    let roundContent = ''
    let roundToolCalls: NativeToolCall[] = []
    let thinkingEmitted = false

    try {
      await streamCall(
        conversation,
        (event) => {
          if (event.type === 'reasoning' && !thinkingEmitted) {
            thinkingEmitted = true
            onEvent({ type: 'stage', stage: 'thinking' })
          }
          if (event.type === 'delta' && event.content) {
            roundContent += event.content
            finalContent += event.content
            onEvent({ type: 'delta', content: event.content })
          }
          if (event.type === 'tool_calls' && event.tool_calls?.length) {
            roundToolCalls = event.tool_calls
          }
        },
        allowToolsThisRound ? { tools: activeTools } : undefined
      )
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        return { content: finalContent, toolsUsed, aborted: true }
      }
      if (
        allowToolsThisRound &&
        !fallbackAttempted &&
        !roundContent &&
        isUnsupportedToolsError(error)
      ) {
        fallbackAttempted = true
        activeTools = undefined
        round -= 1
        continue
      }
      throw error
    }

    if (!roundToolCalls.length || !allowToolsThisRound) {
      return { content: finalContent, toolsUsed, aborted: false }
    }

    conversation.push({
      role: 'assistant',
      content: roundContent || null,
      tool_calls: roundToolCalls,
    })

    for (const toolCall of roundToolCalls) {
      if (signal?.aborted) {
        return { content: finalContent, toolsUsed, aborted: true }
      }
      const toolName = toolCall.function.name
      const args = safeParseArgs(toolCall.function.arguments)
      onEvent({ type: 'stage', stage: 'tool', tool: toolName })
      let toolPayload: unknown
      let ok = true
      try {
        toolPayload = await executeTool(toolName, args)
      } catch (error) {
        ok = false
        toolPayload = {
          error: error instanceof Error ? error.message : 'tool_execution_failed',
        }
      }
      toolsUsed.push({ name: toolName, ok })
      onEvent({ type: 'tool', tool: toolName, success: ok })
      conversation.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        name: toolName,
        content: JSON.stringify(toolPayload).slice(0, 6000),
      })
    }
  }

  return { content: finalContent, toolsUsed, aborted: false }
}
