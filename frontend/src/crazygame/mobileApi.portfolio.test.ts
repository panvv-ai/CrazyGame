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
    streamAi: () => undefined,
    notify: () => undefined,
    sendNotification: () => '{"ok":false}',
    requestNotificationPermission: () => undefined,
    scheduleAlerts: () => undefined,
    exportState: () => '',
    importState: () => '',
  }
  window.CrazyGameNative = bridge as unknown as Window['CrazyGameNative']
  const module = await import('./mobileApi')
  mobileApiRequest = module.mobileApiRequest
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

  it('generates a data-only daily report and an inbox message', async () => {
    await request<PortfolioDetail>('/portfolios/1', {
      method: 'PUT',
      body: JSON.stringify({ report_subscribed: true }),
    })
    const report = await request<PortfolioReport>('/portfolios/1/report/run', {
      method: 'POST',
      body: JSON.stringify({ trade_date: '2026-01-04' }),
    })
    expect(report.status).toBe('success')
    expect(report.content_markdown).toContain('今日概览')
    expect(report.payload.streak).toBe(2)

    const latest = await request<PortfolioReport>('/portfolios/1/report/latest')
    expect(latest.id).toBe(report.id)

    const inbox = await request<{
      items: Array<{ kind: string; title: string; read_at: string | null }>
      unread_count: number
    }>('/inbox')
    expect(inbox.unread_count).toBe(1)
    expect(inbox.items[0].kind).toBe('report')
    expect(inbox.items[0].title).toContain('2026-01-04')

    const insight = await request<OverviewInsight>('/overview/insight')
    expect(insight.portfolio_id).toBe(1)
    expect(insight.content_markdown).toContain('今日概览')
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
})
