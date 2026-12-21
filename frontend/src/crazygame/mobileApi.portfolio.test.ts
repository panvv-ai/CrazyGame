import { beforeAll, describe, expect, it } from 'vitest'

import type {
  OverviewAggregate,
  OverviewInsight,
  PortfolioDetail,
  PortfolioReport,
  PortfolioSummary,
  PortfolioTrade,
} from './types'

function stateFixture() {
  return {
    version: 1,
    instruments: [
      {
        id: 1,
        symbol: '600519',
        name: '贵州茅台',
        market: 'CN',
        asset_type: 'stock',
        currency: 'CNY',
        quote_mode: 'realtime',
        created_at: '2026-01-01T00:00:00Z',
      },
    ],
    watchlist: [],
    groups: [],
    holdings: [],
    alerts: [],
    alert_hits: [],
    channels: [],
    portfolios: [],
    portfolio_trades: [],
    portfolio_reports: [],
    inbox: [],
    settings: {
      language: 'zh-CN',
      ai: { base_url: '', api_key: '', model: '', vision_model: '' },
      news: { enabled: false, provider: 'eastmoney', api_key: '' },
    },
    quotes: {
      'CN:600519:stock': {
        symbol: '600519',
        name: '贵州茅台',
        market: 'CN',
        current_price: 110,
        previous_close: 100,
        change_pct: 10,
        as_of: '2026-01-04T07:00:00Z',
        source: 'test',
        freshness: 'live',
      },
    },
    series: {
      'CN:600519:stock:3650': [
        { date: '2026-01-02', value: 100 },
        { date: '2026-01-03', value: 102 },
        { date: '2026-01-04', value: 104 },
      ],
      'CN:600519:stock:365': [
        { date: '2026-01-02', value: 100 },
        { date: '2026-01-03', value: 102 },
        { date: '2026-01-04', value: 104 },
      ],
      'CN:600519:stock:60': [
        { date: '2026-01-02', value: 100 },
        { date: '2026-01-03', value: 102 },
        { date: '2026-01-04', value: 104 },
      ],
    },
    reviews: [],
    reports: [],
    sessions: [],
    next_ids: {},
  }
}

let mobileApiRequest: typeof import('./mobileApi').mobileApiRequest
let mobileChatStream: typeof import('./mobileApi').mobileChatStream
let mobileSession: typeof import('./mobileApi').mobileSession
const sentFeishuCards: Array<{ channel: string; card: string }> = []
let aiStreamHandler:
  | ((
      id: string,
      messagesJson: string,
      optionsJson: string
    ) => void)
  | null = null

beforeAll(async () => {
  let raw = JSON.stringify(stateFixture())
  const bridge = {
    readState: () => raw,
    writeState: (value: string) => {
      raw = value
      return true
    },
    getVersion: () => '1.0.0-test',
    request: (id: string) => {
      window.setTimeout(() => {
        window.__crazygameNativeResolve?.(
          id,
          JSON.stringify({ status: 500, body: '' })
        )
      }, 0)
    },
    cancelRequest: () => undefined,
    streamAi: (id: string, messagesJson: string) => {
      aiStreamHandler?.(id, messagesJson, '{}')
    },
    streamAiWithOptions: (
      id: string,
      messagesJson: string,
      _vision: boolean,
      _configJson: string,
      optionsJson: string
    ) => {
      aiStreamHandler?.(id, messagesJson, optionsJson)
    },
    notify: () => undefined,
    sendNotification: () => '{"ok":false}',
    sendFeishuCard: (channelJson: string, cardJson: string) => {
      sentFeishuCards.push({ channel: channelJson, card: cardJson })
      return '{"ok":true}'
    },
    requestNotificationPermission: () => undefined,
    scheduleAlerts: () => undefined,
    exportState: () => '',
    importState: () => '',
  }
  window.CrazyGameNative = bridge as unknown as Window['CrazyGameNative']
  const module = await import('./mobileApi')
  mobileApiRequest = module.mobileApiRequest
  mobileChatStream = module.mobileChatStream
  mobileSession = module.mobileSession
})

async function request<T>(path: string, init: RequestInit = {}) {
  return mobileApiRequest<T>(path, init)
}

describe('mobile local portfolio API', () => {
  it('creates a portfolio and appends a trade at the close price', async () => {
    const created = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '测试组合',
        description: '离线组合',
        capital: 100000,
        instrument_ids: [],
      }),
    })
    expect(created.id).toBe(1)
    expect(created.capital).toBe(100000)
    expect(created.cash).toBe(100000)

    const trade = await request<PortfolioTrade>('/portfolios/1/trades', {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'buy',
        trade_date: '2026-01-02',
        input_mode: 'amount',
        amount: 10000,
      }),
    })
    expect(trade.quantity).toBe(100)
    expect(trade.price).toBe(100)
    expect(trade.amount).toBe(10000)
  })

  it('derives metrics, positions and the portfolio series', async () => {
    const detail = await request<PortfolioDetail>('/portfolios/1')
    expect(detail.scope).toBe('cn')
    expect(detail.market_value).toBe(11000)
    expect(detail.cash).toBe(90000)
    expect(detail.total_value).toBe(101000)
    expect(detail.total_pnl).toBe(1000)
    expect(detail.total_pnl_pct).toBe(10)
    expect(detail.position_ratio).toBeCloseTo(0.1089, 4)
    expect(detail.positions).toHaveLength(1)
    expect(detail.positions[0].weight).toBe(1)
    expect(detail.trades).toHaveLength(1)

    const series = await request<{ points: Array<{ date: string; value: number }> }>(
      '/portfolios/1/series?days=365'
    )
    expect(series.points).toHaveLength(3)
    expect(series.points[0].value).toBeCloseTo(100, 4)
    expect(series.points[2].value).toBeGreaterThan(100)
  })

  it('aggregates overview totals and ranking', async () => {
    const aggregate = await request<OverviewAggregate>('/overview/aggregate')
    expect(aggregate.total_value).toBe(101000)
    expect(aggregate.market_value).toBe(11000)
    expect(aggregate.cash).toBe(90000)
    expect(aggregate.total_pnl).toBe(1000)
    expect(aggregate.day_pnl).toBe(1000)

    const ranking = await request<{ items: Array<{ id: number; total_pnl_pct: number }> }>(
      '/overview/ranking?sort=return'
    )
    expect(ranking.items[0].id).toBe(1)
    expect(ranking.items[0].total_pnl_pct).toBe(10)
  })

  it('generates a v2 structured daily report, inbox message, and Feishu interactive card', async () => {
    const feishu = await request<{ id: number }>('/channels', {
      method: 'POST',
      body: JSON.stringify({
        name: '飞书投研群',
        type: 'feishu',
        config: { webhook_url: 'https://open.feishu.cn/open-apis/bot/v2/hook/test' },
        enabled: true,
      }),
    })
    await request<PortfolioDetail>('/portfolios/1', {
      method: 'PUT',
      body: JSON.stringify({ report_subscribed: true }),
    })
    await request<PortfolioSummary>('/portfolios/1/subscription', {
      method: 'PUT',
      body: JSON.stringify({
        push_enabled: true,
        channel_ids: [feishu.id],
        frequency_days: 1,
      }),
    })
    const report = await request<PortfolioReport>('/portfolios/1/report/run', {
      method: 'POST',
      body: JSON.stringify({ trade_date: '2026-01-04' }),
    })
    expect(report.status).toBe('success')
    expect(report.content_markdown).toContain('核心调仓建议')
    expect(report.content_markdown).not.toContain('目标路径')
    expect(report.content_markdown).not.toContain('今日无调仓')
    expect(report.payload.structured?.version).toBe(2)
    expect(report.payload.structured?.action_items.length).toBeGreaterThan(0)
    expect(report.payload.streak).toBe(2)

    expect(sentFeishuCards).toHaveLength(1)
    const parsedCard = JSON.parse(sentFeishuCards[0].card) as { schema: string }
    expect(parsedCard.schema).toBe('2.0')

    const latest = await request<PortfolioReport>('/portfolios/1/report/latest')
    expect(latest.id).toBe(report.id)

    const inbox = await request<{
      items: Array<{
        kind: string
        title: string
        read_at: string | null
        report_payload?: PortfolioReport['payload']
      }>
      unread_count: number
    }>('/inbox')
    expect(inbox.unread_count).toBe(1)
    expect(inbox.items[0].kind).toBe('report')
    expect(inbox.items[0].title).toContain('2026-01-04')
    expect(inbox.items[0].report_payload?.structured?.version).toBe(2)

    const insight = await request<OverviewInsight>('/overview/insight')
    expect(insight.portfolio_id).toBe(1)
    expect(insight.content_markdown).toContain('核心调仓建议')
    expect(insight.payload?.structured?.version).toBe(2)
  })

  it('persists subscription settings and marks messages read', async () => {
    const summary = await request<PortfolioSummary>('/portfolios/1/subscription', {
      method: 'PUT',
      body: JSON.stringify({
        push_enabled: false,
        channel_ids: [],
        frequency_days: 7,
      }),
    })
    expect(summary.subscription.frequency_days).toBe(7)

    await request('/inbox/read-all', { method: 'POST' })
    const inbox = await request<{ unread_count: number }>('/inbox')
    expect(inbox.unread_count).toBe(0)
  })

  it('deletes a portfolio and its trades', async () => {
    await request('/portfolios/1', { method: 'DELETE' })
    const portfolios = await request<{ items: PortfolioSummary[] }>('/portfolios')
    expect(portfolios.items).toHaveLength(0)
  })

  it('reorders the full watchlist in mixed mode', async () => {
    const first = await request<{ id: number }>('/watchlist', {
      method: 'POST',
      body: JSON.stringify({
        symbol: '600519',
        name: '贵州茅台',
        market: 'CN',
        asset_type: 'stock',
        currency: 'CNY',
        quote_mode: 'realtime',
        kind: 'stock',
      }),
    })
    const second = await request<{ id: number }>('/watchlist', {
      method: 'POST',
      body: JSON.stringify({
        symbol: 'AAPL',
        name: '苹果',
        market: 'US',
        asset_type: 'stock',
        currency: 'USD',
        quote_mode: 'realtime',
        kind: 'stock',
      }),
    })
    const reordered = await request<{ items: Array<{ id: number }> }>(
      '/watchlist/order',
      {
        method: 'PUT',
        body: JSON.stringify({
          kind: 'all',
          item_ids: [second.id, first.id],
        }),
      }
    )
    expect(reordered.items.map((item) => item.id)).toEqual([second.id, first.id])
  })

  it('uses an optional fill price and restricts the trade date', async () => {
    const created = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '价格测试',
        description: '',
        capital: 50000,
        instrument_ids: [],
      }),
    })
    const trade = await request<PortfolioTrade>(
      `/portfolios/${created.id}/trades`,
      {
        method: 'POST',
        body: JSON.stringify({
          instrument_id: 1,
          side: 'buy',
          trade_date: '2026-01-03',
          input_mode: 'amount',
          amount: 2000,
          price: 80,
        }),
      }
    )
    expect(trade.price).toBe(80)
    expect(trade.quantity).toBeCloseTo(25)

    await expect(
      request(`/portfolios/${created.id}/trades`, {
        method: 'POST',
        body: JSON.stringify({
          instrument_id: 1,
          side: 'buy',
          trade_date: '2999-01-01',
          input_mode: 'amount',
          amount: 1000,
        }),
      })
    ).rejects.toThrow('future_trade_date')

    await expect(
      request(`/portfolios/${created.id}/trades`, {
        method: 'POST',
        body: JSON.stringify({
          instrument_id: 1,
          side: 'buy',
          trade_date: '2000-01-01',
          input_mode: 'amount',
          amount: 1000,
        }),
      })
    ).rejects.toThrow('trade_date_too_old')
  })

  it('injects live quote/trend context in chat, persists active_portfolio, and self-heals malformed report JSON', async () => {
    const portfolios = await request<{ items: PortfolioSummary[] }>('/portfolios')
    const activePortfolio = portfolios.items[0]
    let capturedPrompt = ''
    aiStreamHandler = (id, messagesJson) => {
      capturedPrompt = messagesJson
      window.setTimeout(() => {
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'delta', content: '已结合实时持仓与健康度完成诊断。' })
        )
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'done', content: '' })
        )
      }, 0)
    }

    let createdSessionId = ''
    await mobileChatStream(
      {
        message: '帮我看看当前组合风险',
        portfolio_id: activePortfolio.id,
      },
      (event) => {
        if (event.session_id) createdSessionId = event.session_id
      }
    )

    const portfolioCtxMsg = (
      JSON.parse(capturedPrompt) as Array<{ role: string; content: string }>
    )[1]?.content
    expect(portfolioCtxMsg).toContain('"health"')
    expect(portfolioCtxMsg).toContain('600519')
    const session = mobileSession(createdSessionId)
    expect(session.active_portfolio?.id).toBe(activePortfolio.id)
    expect(session.messages).toHaveLength(2)

    // Single-instrument chat injects live quote, 60d trend, and user's portfolio holding
    capturedPrompt = ''
    await mobileChatStream(
      {
        message: '茅台现在位置高吗？',
        instrument_id: 1,
      },
      () => undefined
    )
    const instrumentCtxMsg = (
      JSON.parse(capturedPrompt) as Array<{ role: string; content: string }>
    )[1]?.content
    expect(instrumentCtxMsg).toContain('"current_price":110')
    expect(instrumentCtxMsg).toContain('"trend_60d"')
    expect(instrumentCtxMsg).toContain('"user_positions_across_portfolios"')

    // P1: self-healing JSON repair when first LLM call returns malformed JSON
    await request('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        language: 'zh-CN',
        ai: {
          base_url: 'https://api.example.com/v1',
          api_key: 'sk-test-key',
          model: 'test-model',
          vision_model: '',
        },
        news: { enabled: false, provider: 'eastmoney', api_key: '' },
      }),
    })
    let reportAiCalls = 0
    aiStreamHandler = (id) => {
      reportAiCalls += 1
      const reply =
        reportAiCalls === 1
          ? '{"headline": "truncated broken json'
          : JSON.stringify({
              action_level: 'watch',
              headline: '自愈修复后的晚报结论',
              action_items: [
                {
                  action: 'watch',
                  priority: 'medium',
                  target: '贵州茅台',
                  symbol: '600519',
                  summary: '观察量能变化',
                  detail: '短线涨幅较大，注意回踩支撑。',
                },
              ],
              today_trades_review: '',
              intel_highlights: [],
              structure_summary: '单只标的偏集中。',
              new_positions: [],
            })
      window.setTimeout(() => {
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'delta', content: reply })
        )
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'done', content: '' })
        )
      }, 0)
    }

    const healed = await request<PortfolioReport>(
      `/portfolios/${activePortfolio.id}/report/run`,
      {
        method: 'POST',
        body: JSON.stringify({ trade_date: '2026-01-05' }),
      }
    )
    expect(reportAiCalls).toBe(2)
    expect(healed.error).toBe('')
    expect(healed.payload.structured?.headline).toBe('自愈修复后的晚报结论')
    aiStreamHandler = null
  })

  it('uses a concise market-pulse prompt without portfolio/account snapshot when mode is pulse', async () => {
    const portfolios = await request<{ items: PortfolioSummary[] }>('/portfolios')
    const activePortfolio = portfolios.items[0]
    let capturedMessages: Array<{ role: string; content: string }> = []
    aiStreamHandler = (id, messagesJson) => {
      capturedMessages = JSON.parse(messagesJson) as Array<{
        role: string
        content: string
      }>
      window.setTimeout(() => {
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({
            type: 'delta',
            content: '1. 市场解读：...\n2. 情绪与影响：...\n3. 波及板块：...\n4. 操作建议：...',
          })
        )
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'done', content: '' })
        )
      }, 0)
    }

    await mobileChatStream(
      {
        message: '解读热点：「央行宣布降准0.25个百分点」',
        portfolio_id: activePortfolio.id,
        mode: 'pulse',
        pulse_context: {
          title: '央行宣布降准0.25个百分点',
          summary: '释放长期流动性约万亿元，提振市场风险偏好。',
          source: '财联社',
          kind: 'official',
          sentiment: 'bullish',
          category: 'policy',
        },
      },
      () => undefined
    )

    const systemText = capturedMessages
      .filter((msg) => msg.role === 'system')
      .map((msg) => msg.content)
      .join('\n')
    expect(systemText).toContain('央行宣布降准0.25个百分点')
    expect(systemText).toContain('释放长期流动性约万亿元')
    expect(systemText).not.toContain('"health"')
    expect(systemText).not.toContain('Live portfolio context')
    aiStreamHandler = null
  })

  it('handles same-day buy/sell, exact close_position, amount-mode full close, and cascade rollback', async () => {
    const etfPortfolio = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '场内ETF',
        description: '',
        capital: 20000,
        instrument_ids: [],
      }),
    })

    // 1. Same-day buy then sell must not fail due to candidate id ordering
    const t1 = await request<PortfolioTrade>(`/portfolios/${etfPortfolio.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'buy',
        trade_date: '2026-01-04',
        input_mode: 'amount',
        amount: 3500,
        price: 1.094,
      }),
    })
    const t2 = await request<PortfolioTrade>(`/portfolios/${etfPortfolio.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'sell',
        trade_date: '2026-01-04',
        input_mode: 'shares',
        quantity: 3000,
        price: 0.885,
      }),
    })
    expect(t2.quantity).toBe(3000)
    expect(t2.amount).toBe(2655)

    // Remaining shares = round(3500 / 1.094, 6) - 3000 = 199.268739
    const midDetail = await request<PortfolioDetail>(`/portfolios/${etfPortfolio.id}`)
    expect(midDetail.positions).toHaveLength(1)
    expect(midDetail.positions[0].quantity).toBeCloseTo(199.268739, 5)

    // 2. Amount-mode full close: entering the cent-rounded full value (199.268739 * 0.881 = 175.5557 -> 175.56)
    // must 100% clear to zero instead of throwing insufficient_position or leaving dust!
    const t3 = await request<PortfolioTrade>(`/portfolios/${etfPortfolio.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'sell',
        trade_date: '2026-01-04',
        input_mode: 'amount',
        amount: 175.56,
        price: 0.881,
      }),
    })
    expect(t3.amount).toBe(175.56)

    const afterAmountClose = await request<PortfolioDetail>(`/portfolios/${etfPortfolio.id}`)
    expect(afterAmountClose.positions).toHaveLength(0)
    expect(afterAmountClose.position_count).toBe(0)
    // Cash = 20000 - 3500 + 2655 + 175.56 = 19330.56
    expect(afterAmountClose.cash).toBe(19330.56)
    expect(afterAmountClose.realized_pnl).toBe(-669.44)
    expect(afterAmountClose.total_pnl).toBe(-669.44)

    // 3. Roll back t2 (which must cascade-rollback both t2 and t3!)
    const rb = await request<{
      ok: boolean
      rolled_back_count: number
      rolled_back_ids: number[]
    }>(`/portfolios/${etfPortfolio.id}/trades/${t2.id}/rollback`, {
      method: 'POST',
    })
    expect(rb.ok).toBe(true)
    expect(rb.rolled_back_count).toBe(2)
    expect(rb.rolled_back_ids).toEqual([t2.id, t3.id])

    const afterRollback = await request<PortfolioDetail>(`/portfolios/${etfPortfolio.id}`)
    expect(afterRollback.trades.map((tr) => tr.id)).toEqual([t1.id])
    expect(afterRollback.cash).toBe(16500)
    expect(afterRollback.positions).toHaveLength(1)

    // 4. Explicit close_position: true clears the entire fractional position cleanly
    const t4 = await request<PortfolioTrade>(`/portfolios/${etfPortfolio.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'sell',
        trade_date: '2026-01-04',
        input_mode: 'shares',
        close_position: true,
        price: 0.881,
      }),
    })
    expect(t4.quantity).toBeCloseTo(3199.268739, 5)
    const afterExplicitClose = await request<PortfolioDetail>(`/portfolios/${etfPortfolio.id}`)
    expect(afterExplicitClose.positions).toHaveLength(0)
    expect(afterExplicitClose.position_count).toBe(0)
    expect(afterExplicitClose.total_value - 20000).toBeCloseTo(afterExplicitClose.total_pnl, 2)
  })

  it('clears only the selected instrument and leaves other holdings untouched', async () => {
    const dual = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '双标的ETF',
        description: '',
        capital: 20000,
        instrument_ids: [],
      }),
    })

    // Buy 588200 (2800 shares @ 1.071) and 515070 (3199.268739 shares @ 1.094)
    await request<PortfolioTrade>(`/portfolios/${dual.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument: {
          symbol: '588200',
          name: '科创芯片ETF嘉实',
          market: 'CN',
          asset_type: 'listed_etf',
        },
        side: 'buy',
        trade_date: '2026-01-04',
        input_mode: 'shares',
        quantity: 2800,
        price: 1.071,
      }),
    })
    const buy515070 = await request<PortfolioTrade>(`/portfolios/${dual.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument: {
          symbol: '515070',
          name: '人工智能ETF华夏',
          market: 'CN',
          asset_type: 'listed_etf',
        },
        side: 'buy',
        trade_date: '2026-01-04',
        input_mode: 'amount',
        amount: 3500,
        price: 1.094,
      }),
    })

    // Clear ONLY 515070
    await request<PortfolioTrade>(`/portfolios/${dual.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: buy515070.instrument_id,
        side: 'sell',
        trade_date: '2026-01-04',
        input_mode: 'shares',
        close_position: true,
        price: 0.881,
      }),
    })

    const detail = await request<PortfolioDetail>(`/portfolios/${dual.id}`)
    expect(detail.position_count).toBe(1)
    expect(detail.positions).toHaveLength(1)
    expect(detail.positions[0].symbol).toBe('588200')
    expect(detail.positions[0].quantity).toBe(2800)
  })

  it('refreshes today report in place, updates inbox without duplicates, and respects subscription push config', async () => {
    await request('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        language: 'zh-CN',
        ai: { base_url: '', api_key: '', model: '', vision_model: '' },
        news: { enabled: false, provider: 'eastmoney', api_key: '' },
      }),
    })
    const channel = await request<{ id: number }>('/channels', {
      method: 'POST',
      body: JSON.stringify({
        name: '飞书日报群',
        type: 'feishu',
        config: { webhook_url: 'https://open.feishu.cn/open-apis/bot/v2/hook/refresh' },
        enabled: true,
      }),
    })
    const pf = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '日报刷新组合',
        description: '',
        capital: 50000,
        instrument_ids: [],
      }),
    })
    await request(`/portfolios/${pf.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'buy',
        trade_date: '2026-01-03',
        input_mode: 'amount',
        amount: 10000,
        price: 100,
      }),
    })
    await request(`/portfolios/${pf.id}`, {
      method: 'PUT',
      body: JSON.stringify({ report_subscribed: true }),
    })
    await request(`/portfolios/${pf.id}/subscription`, {
      method: 'PUT',
      body: JSON.stringify({
        push_enabled: true,
        channel_ids: [channel.id],
        frequency_days: 1,
      }),
    })

    const cardsBefore = sentFeishuCards.length
    const first = await request<PortfolioReport>(`/portfolios/${pf.id}/report/run`, {
      method: 'POST',
      body: JSON.stringify({ trade_date: '2026-01-04', notify: true }),
    })
    expect(sentFeishuCards.length).toBe(cardsBefore + 1)

    // User adds a new trade on the same day AFTER the initial 16:30 report
    await request(`/portfolios/${pf.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'buy',
        trade_date: '2026-01-04',
        input_mode: 'amount',
        amount: 5000,
        price: 104,
      }),
    })

    // Refresh today's report with notify: true -> overwrites report, updates inbox in place, re-pushes channel
    const refreshed = await request<PortfolioReport>(`/portfolios/${pf.id}/report/run`, {
      method: 'POST',
      body: JSON.stringify({ trade_date: '2026-01-04', notify: true }),
    })
    expect(refreshed.id).toBe(first.id)
    expect(refreshed.payload.market_value).toBeGreaterThan(first.payload.market_value)
    expect(sentFeishuCards.length).toBe(cardsBefore + 2)

    const inbox = await request<{
      items: Array<{ ref_id: number | null; title: string; body: string }>
    }>('/inbox')
    const matching = inbox.items.filter(
      (item) => item.ref_id === pf.id && item.title.includes('2026-01-04')
    )
    expect(matching).toHaveLength(1)
    expect(matching[0].body).toBe(refreshed.content_markdown)

    // Unsubscribed portfolio: refresh still overwrites report, but must NOT push external channel
    await request(`/portfolios/${pf.id}`, {
      method: 'PUT',
      body: JSON.stringify({ report_subscribed: false }),
    })
    const cardsBeforeUnsub = sentFeishuCards.length
    const refreshedUnsub = await request<PortfolioReport>(
      `/portfolios/${pf.id}/report/run`,
      {
        method: 'POST',
        body: JSON.stringify({ trade_date: '2026-01-04', notify: true }),
      }
    )
    expect(refreshedUnsub.id).toBe(first.id)
    expect(sentFeishuCards.length).toBe(cardsBeforeUnsub)
  })

  it('rejects concurrent report refresh for the same portfolio with report_in_progress and releases after completion', async () => {
    const pf = await request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '防并发日报组合',
        description: '',
        capital: 50000,
        instrument_ids: [],
      }),
    })
    await request(`/portfolios/${pf.id}/trades`, {
      method: 'POST',
      body: JSON.stringify({
        instrument_id: 1,
        side: 'buy',
        trade_date: '2026-01-03',
        input_mode: 'amount',
        amount: 10000,
        price: 100,
      }),
    })
    await request('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        language: 'zh-CN',
        ai: {
          base_url: 'https://api.example.com/v1',
          api_key: 'sk-lock-test',
          model: 'test-model',
          vision_model: '',
        },
        news: { enabled: false, provider: 'eastmoney', api_key: '' },
      }),
    })

    const aiControl: { resolve?: () => void } = {}
    let aiStarted!: () => void
    const aiStartedPromise = new Promise<void>((resolve) => {
      aiStarted = resolve
    })
    aiStreamHandler = (id) => {
      aiStarted()
      aiControl.resolve = () => {
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({
            type: 'delta',
            content: JSON.stringify({
              action_level: 'steady',
              headline: '并发测试完成',
              action_items: [
                {
                  action: 'hold',
                  priority: 'low',
                  target: '贵州茅台',
                  symbol: '600519',
                  summary: '持仓平稳',
                  detail: '继续持有观察。',
                },
              ],
              today_trades_review: '',
              intel_highlights: [],
              structure_summary: '结构稳定。',
              new_positions: [],
            }),
          })
        )
        window.__crazygameNativeAiEvent?.(
          id,
          JSON.stringify({ type: 'done', content: '' })
        )
      }
    }

    const { isPortfolioReportRunning } = await import('./mobileApi')
    const firstRun = request<PortfolioReport>(`/portfolios/${pf.id}/report/run`, {
      method: 'POST',
      body: JSON.stringify({ trade_date: '2026-01-04', notify: true }),
    })

    await aiStartedPromise
    expect(isPortfolioReportRunning(pf.id)).toBe(true)

    // Second concurrent refresh must be rejected immediately with report_in_progress
    await expect(
      request(`/portfolios/${pf.id}/report/run`, {
        method: 'POST',
        body: JSON.stringify({ trade_date: '2026-01-04', notify: true }),
      })
    ).rejects.toThrow('report_in_progress')

    // Finish first run -> lock must be released
    aiControl.resolve?.()
    const completed = await firstRun
    expect(completed.status).toBe('success')
    expect(isPortfolioReportRunning(pf.id)).toBe(false)

    // Reset AI settings for any subsequent tests
    aiStreamHandler = null
    await request('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        language: 'zh-CN',
        ai: { base_url: '', api_key: '', model: '', vision_model: '' },
        news: { enabled: false, provider: 'eastmoney', api_key: '' },
      }),
    })
  })
})
