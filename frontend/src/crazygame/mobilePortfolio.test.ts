import { describe, expect, it } from 'vitest'

import {
  buildReportPayload,
  cashBalance,
  computeMetrics,
  portfolioScopeOf,
  positiveStreak,
  positionsFromTrades,
  seriesFromPrices,
  type TradeLike,
} from './mobilePortfolio'
import type { Quote } from './types'

function trade(overrides: Partial<TradeLike> = {}): TradeLike {
  return {
    id: 1,
    instrument_id: 1,
    side: 'buy',
    trade_date: '2026-01-02',
    quantity: 100,
    amount: 1000,
    price: 10,
    ...overrides,
  }
}

function quote(overrides: Partial<Quote> = {}): Quote {
  return {
    symbol: '600519',
    name: '贵州茅台',
    market: 'CN',
    current_price: 12,
    previous_close: 11,
    change_pct: 9.09,
    as_of: '2026-01-05T07:00:00Z',
    source: 'test',
    freshness: 'live',
    ...overrides,
  }
}

describe('mobile portfolio domain', () => {
  it('replays trades with moving average cost', () => {
    const positions = positionsFromTrades([
      trade(),
      trade({ id: 2, side: 'sell', trade_date: '2026-01-03', quantity: 40, amount: 480, price: 12 }),
    ])
    const position = positions.get(1)
    expect(position?.quantity).toBe(60)
    expect(position?.cost_basis).toBe(600)
    expect(position?.realized).toBe(80)
  })

  it('rejects a sell larger than the current position', () => {
    expect(() =>
      positionsFromTrades([
        trade(),
        trade({ id: 2, side: 'sell', quantity: 101, amount: 1212, price: 12 }),
      ])
    ).toThrow('insufficient_position')
  })

  it('tracks cash only when capital is configured', () => {
    const trades = [
      trade(),
      trade({ id: 2, side: 'sell', trade_date: '2026-01-03', quantity: 40, amount: 480, price: 12 }),
    ]
    expect(cashBalance(trades, 1000)).toBe(480)
    expect(cashBalance(trades, null)).toBe(0)
  })

  it('computes market value, day change and total pnl', () => {
    const metrics = computeMetrics([trade()], new Map([[1, quote()]]), 1000)
    expect(metrics.market_value).toBe(1200)
    expect(metrics.day_change).toBe(100)
    expect(metrics.total_value).toBe(1200)
    expect(metrics.total_pnl).toBe(200)
    expect(metrics.total_pnl_pct).toBe(20)
    expect(metrics.position_ratio).toBe(1)
    expect(metrics.position_count).toBe(1)
  })

  it('builds a time weighted series from daily prices', () => {
    const points = seriesFromPrices(
      [trade()],
      new Map([
        [
          1,
          new Map([
            ['2026-01-02', 10],
            ['2026-01-03', 11],
            ['2026-01-04', 12],
          ]),
        ],
      ]),
      null
    )
    expect(points.map((point) => point.value)).toHaveLength(3)
    expect(points[0].value).toBeCloseTo(100, 6)
    expect(points[1].value).toBeCloseTo(110, 6)
    expect(points[2].value).toBeCloseTo(120, 6)
    expect(points[2].daily_return).toBeCloseTo(0.090909, 5)
  })

  it('counts a positive streak from the end', () => {
    expect(
      positiveStreak([
        { date: '2026-01-02', value: 100, daily_return: 0 },
        { date: '2026-01-03', value: 101, daily_return: 0.01 },
        { date: '2026-01-04', value: 102, daily_return: 0.01 },
      ])
    ).toBe(2)
  })

  it('maps instruments to portfolio scopes', () => {
    expect(portfolioScopeOf({ market: 'CN', asset_type: 'stock' })).toBe('cn')
    expect(portfolioScopeOf({ market: 'HK', asset_type: 'stock' })).toBe('hk')
    expect(portfolioScopeOf({ market: 'US', asset_type: 'stock' })).toBe('us')
    expect(portfolioScopeOf({ market: 'CN', asset_type: 'listed_etf' })).toBe('cn')
    expect(portfolioScopeOf({ market: 'GOLD', asset_type: 'gold' })).toBe('cn')
    expect(portfolioScopeOf({ market: 'FUND', asset_type: 'open_end_fund' })).toBe(
      'fund_open_end'
    )
  })

  it('builds the report payload from detail data', () => {
    const payload = buildReportPayload(
      {
        id: 1,
        market_value: 1200,
        total_value: 1200,
        day_change: 100,
        day_change_pct: 9.09,
        total_pnl_pct: 20,
        position_ratio: 1,
        positions: [
          {
            instrument_id: 1,
            name: '贵州茅台',
            symbol: '600519',
            weight: 1,
            quote: quote(),
          },
        ],
      },
      2,
      1,
      1
    )
    expect(payload.streak).toBe(2)
    expect(payload.members[0].change_pct).toBe(9.09)
    expect(payload.fund_freshness).toBe('official_nav')
  })

  it('reconciles cash and realized pnl to the cent on fractional ETF full liquidation', () => {
    // 20000 capital, buy 3500 @ 1.094 -> 3199.268739 shares, multiple sells then full close @ 0.881
    const qtyBuy = 3199.268739
    const remQty = 199.268739
    const closeAmt = Math.round(remQty * 0.881 * 100) / 100 // 175.56
    const trades: TradeLike[] = [
      trade({ id: 1, side: 'buy', trade_date: '2026-12-01', quantity: qtyBuy, amount: 3500, price: 1.094 }),
      trade({ id: 2, side: 'sell', trade_date: '2026-12-16', quantity: 1000, amount: 885, price: 0.885 }),
      trade({ id: 3, side: 'sell', trade_date: '2026-12-21', quantity: 800, amount: 708.8, price: 0.886 }),
      trade({ id: 4, side: 'sell', trade_date: '2026-12-21', quantity: 1200, amount: 1066.8, price: 0.889 }),
      trade({ id: 5, side: 'sell', trade_date: '2026-12-21', quantity: remQty, amount: closeAmt, price: 0.881 }),
    ]
    const positions = positionsFromTrades(trades)
    const pos = positions.get(1)
    expect(pos?.quantity).toBe(0)
    expect(pos?.cost_basis).toBe(0)

    const metrics = computeMetrics(trades, new Map([[1, quote({ current_price: 0.881, previous_close: 0.885 })]]), 20000)
    expect(metrics.position_count).toBe(0)
    expect(metrics.market_value).toBe(0)
    // Cash = 20000 - 3500 + 885 + 708.8 + 1066.8 + 175.56 = 19336.16
    expect(metrics.cash).toBe(19336.16)
    expect(metrics.total_value).toBe(19336.16)
    // Fundamental accounting identity: total_value - capital === total_pnl === realized_pnl
    expect(metrics.realized_pnl).toBe(-663.84)
    expect(metrics.total_pnl).toBe(-663.84)
  })

  it('clears dust within 1e-6 quantity tolerance without leaving ghost holdings', () => {
    const trades: TradeLike[] = [
      trade({ id: 1, side: 'buy', trade_date: '2026-12-01', quantity: 199.1100004, amount: 209.07, price: 1.05 }),
      trade({ id: 2, side: 'sell', trade_date: '2026-12-21', quantity: 199.11, amount: 175.42, price: 0.881 }),
    ]
    const positions = positionsFromTrades(trades)
    expect(positions.get(1)?.quantity).toBe(0)
    expect(positions.get(1)?.cost_basis).toBe(0)
    expect(positions.get(1)?.realized).toBeCloseTo(175.42 - 209.07, 6)
  })
})
