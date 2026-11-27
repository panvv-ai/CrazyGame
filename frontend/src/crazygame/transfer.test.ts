import { describe, expect, it } from 'vitest'

import { createTransferBundle, mergeTransferBundle, transferModules } from './transfer'

const state = {
  version: 1,
  instruments: [
    { id: 1, symbol: '600000', name: 'A', market: 'CN', asset_type: 'stock' },
    { id: 2, symbol: '000001', name: 'B', market: 'CN', asset_type: 'stock' },
  ],
  watchlist: [{ id: 1, instrument_id: 1, kind: 'stock', sort_order: 0 }],
  portfolios: [
    {
      id: 1,
      name: 'Core',
      description: '',
      scope: 'cn',
      currency: 'CNY',
      capital: 20000,
      report_subscribed: true,
      sort_order: 0,
      trades: [
        {
          instrument_id: 1,
          side: 'buy',
          trade_date: '2026-11-24',
          input_mode: 'shares',
          amount: 2,
          quantity: 2,
          price: 1,
          note: '',
        },
      ],
    },
  ],
  alerts: [{ id: 1, instrument_id: 1, channel_ids: [1], name: 'Price' }],
  alert_hits: [],
  channels: [{ id: 1, name: 'Local', type: 'local', config: {}, enabled: true }],
  settings: {
    language: 'zh-CN',
    ai: { base_url: 'https://api.example.com', api_key: 'secret', model: 'm', vision_model: '' },
    news: { enabled: true, provider: 'eastmoney', api_key: 'news-secret' },
    daily_review_enabled: true,
    daily_review_channel_ids: [1],
  },
  quotes: {},
  series: {},
  reports: [],
  sessions: [],
  reviews: [],
  next_ids: {},
}

describe('transfer bundles', () => {
  it('exposes the portfolio transfer modules', () => {
    expect(transferModules).toEqual(['watchlist', 'portfolios', 'alerts', 'llm'])
  })

  it('exports only selected modules and strips credentials when disabled', () => {
    const bundle = JSON.parse(
      createTransferBundle(JSON.stringify(state), ['watchlist', 'llm'], false)
    )

    expect(bundle.modules).toEqual(['watchlist', 'llm'])
    expect(bundle.data.watchlist).toHaveLength(1)
    expect(bundle.data.portfolios).toEqual([])
    expect(bundle.data.settings.ai.api_key).toBe('')
    expect(bundle.data.settings.news.api_key).toBe('')
  })

  it('merges imported portfolios without duplicating an existing instrument', () => {
    const imported = JSON.parse(
      createTransferBundle(JSON.stringify(state), ['portfolios'], false)
    )
    const current = {
      ...state,
      portfolios: [],
      instruments: [state.instruments[1]],
    }

    const merged = JSON.parse(
      mergeTransferBundle(JSON.stringify(current), imported, ['portfolios'])
    )
    expect(merged.portfolios).toHaveLength(1)
    const tradeInstrumentId = merged.portfolios[0].trades[0].instrument_id
    const linked = merged.instruments.find(
      (item: { id: number }) => item.id === tradeInstrumentId
    )
    expect(linked?.symbol).toBe('600000')
    expect(merged.instruments).toHaveLength(2)
  })

  it('keeps the Android local notification channel when importing alerts', () => {
    const imported = {
      ...JSON.parse(createTransferBundle(JSON.stringify(state), ['alerts'], false)),
    }
    imported.data.channels = [
      { id: 7, name: 'Feishu', type: 'feishu', config: {}, enabled: true },
    ]
    imported.data.alerts = [
      {
        id: 9,
        instrument_id: 1,
        name: 'Price',
        metric: 'price',
        direction: 'above',
        threshold: 10,
        channel_ids: [7],
        enabled: true,
      },
    ]

    const merged = JSON.parse(
      mergeTransferBundle(JSON.stringify(state), imported, ['alerts'])
    )
    expect(merged.channels.some((channel: { type: string }) => channel.type === 'local')).toBe(true)
    const importedRule = merged.alerts.find((rule: { name: string }) => rule.name === 'Price')
    expect(importedRule.channel_ids).toHaveLength(1)
  })
})
