import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../../../src/crazygame/api'
import '../../../src/crazygame/i18n'
import type { PortfolioDetail, PortfolioSummary } from '../../../src/crazygame/types'
import { MobileContext, type MobileContextValue } from '../context'
import { TradeSheet } from './TradeSheet'

vi.mock('../../../src/crazygame/api', () => ({
  api: {
    portfolio: vi.fn(),
    watchlistQuotes: vi.fn(),
    instrumentSeries: vi.fn(),
    search: vi.fn(),
    addTrade: vi.fn(),
  },
}))

const summary: PortfolioSummary = {
  id: 1,
  name: '场内ETF',
  description: '',
  scope: 'cn',
  currency: 'CNY',
  capital: 20000,
  report_subscribed: false,
  subscription: {
    in_app: true,
    push_enabled: false,
    channel_ids: [],
    frequency_days: 1,
    last_pushed_on: null,
    report_time: '16:30',
  },
  created_at: '2026-12-01T00:00:00Z',
  market_value: 175.42,
  total_value: 19336.02,
  cash: 19160.6,
  cash_overdrawn: false,
  position_ratio: 0.0091,
  day_change: -1.5,
  day_change_pct: -0.85,
  total_pnl: -663.98,
  total_pnl_pct: -317.59,
  realized_pnl: -631.09,
  invested: 209.07,
  streak: 0,
  position_count: 1,
}

const detail: PortfolioDetail = {
  ...summary,
  positions: [
    {
      instrument_id: 2,
      symbol: '515070',
      name: '人工智能ETF华夏',
      market: 'CN',
      asset_type: 'listed_etf',
      quantity: 199.11,
      average_cost: 1.0499,
      current_price: 0.881,
      market_value: 175.42,
      unrealized_pnl: -33.65,
      weight: 1,
      quote: null,
    },
  ],
  trades: [
    {
      id: 10,
      instrument_id: 2,
      name: '人工智能ETF华夏',
      symbol: '515070',
      asset_type: 'listed_etf',
      side: 'buy',
      trade_date: '2026-12-01',
      input_mode: 'amount',
      quantity: 199.11,
      amount: 209.07,
      price: 1.05,
      note: '',
      priced_at: '2026-12-01',
    },
  ],
}

function renderSheet() {
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const ctx: MobileContextValue = {
    t: ((key: string) => key) as never,
    language: 'zh-CN',
    notify: vi.fn(),
    refreshKey: 0,
    bump: vi.fn(),
    openModal: vi.fn(),
    closeModal: vi.fn(),
    settings: null,
    setSettings: vi.fn(),
    unread: 0,
    refreshUnread: vi.fn(),
    showDisclaimer: false,
    dismissDisclaimer: vi.fn(),
    scrollRef: { current: null },
  }
  render(
    <MobileContext.Provider value={ctx}>
      <TradeSheet
        portfolio={summary}
        onClose={onClose}
        onSaved={onSaved}
        registerBack={vi.fn()}
      />
    </MobileContext.Provider>
  )
  return { onClose, onSaved }
}

describe('Mobile TradeSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.portfolio).mockResolvedValue(detail)
    vi.mocked(api.watchlistQuotes).mockResolvedValue({ items: [] })
    vi.mocked(api.instrumentSeries).mockResolvedValue({
      points: [
        { date: '2026-12-16', value: 0.885 },
        { date: '2026-12-21', value: 0.881 },
      ],
    })
    vi.mocked(api.addTrade).mockResolvedValue(detail.trades[0])
  })

  it('displays exact ETF decimals and supports one-tap clear position in sell mode', async () => {
    const { onSaved } = renderSheet()

    expect(await screen.findByText(/持仓 199\.11 股/)).toBeInTheDocument()
    expect(screen.getByText('0.881')).toBeInTheDocument()

    // Clear button should not appear in buy mode
    expect(screen.queryByRole('button', { name: '清仓' })).not.toBeInTheDocument()

    // Switch to sell mode -> clear button appears
    fireEvent.click(screen.getByRole('button', { name: /卖出/ }))
    const clearBtn = await screen.findByRole('button', { name: '清仓' })
    expect(clearBtn).toBeInTheDocument()

    // Clicking 清仓 switches to 按份额, fills 199.11, and submits with close_position: true
    fireEvent.click(clearBtn)
    const input = document.querySelector('.amount-input') as HTMLInputElement
    expect(input.value).toBe('199.11')

    fireEvent.click(screen.getByRole('button', { name: '确认调仓' }))

    await waitFor(() => {
      expect(api.addTrade).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          instrument_id: 2,
          side: 'sell',
          input_mode: 'shares',
          quantity: 199.11,
          close_position: true,
        })
      )
      expect(onSaved).toHaveBeenCalled()
    })
  })

  it('accepts cent-rounded full liquidation amount and blocks oversell', async () => {
    renderSheet()
    await screen.findByText(/持仓 199\.11 股/)

    fireEvent.click(screen.getByRole('button', { name: /卖出/ }))
    const input = document.querySelector('.amount-input') as HTMLInputElement

    // 199.11 * 0.881 = 175.41591 -> 175.42 should be recognized as full exit, not oversell
    fireEvent.change(input, { target: { value: '175.42' } })
    expect(screen.getByText(/预计全额清仓（199\.11 股）/)).toBeInTheDocument()
    const submitBtn = screen.getByRole('button', { name: '确认调仓' })
    expect(submitBtn).not.toBeDisabled()

    // 175.43 (1 cent above full value) must disable submission and warn
    fireEvent.change(input, { target: { value: '175.43' } })
    expect(screen.getByText(/超过当前持仓 199\.11 股/)).toBeInTheDocument()
    expect(submitBtn).toBeDisabled()
  })

  it('displays exact 6-decimal quantity consistently so manual full-share entry never triggers false oversell', async () => {
    vi.mocked(api.portfolio).mockResolvedValue({
      ...detail,
      positions: [
        {
          ...detail.positions[0],
          quantity: 33.959086,
          average_cost: 1472.36,
          current_price: 1472.36,
        },
      ],
    })
    renderSheet()
    expect(await screen.findByText(/持仓 33\.959086 股/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /卖出/ }))
    fireEvent.click(screen.getByRole('button', { name: '按份额' }))
    const input = document.querySelector('.amount-input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '33.959086' } })

    expect(screen.getByText(/当前可卖 33\.959086 股/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确认调仓' })).not.toBeDisabled()
  })

  it('displays gram unit for gold accumulation instruments', async () => {
    vi.mocked(api.portfolio).mockResolvedValue({
      ...detail,
      positions: [
        {
          instrument_id: 9,
          symbol: 'CMB_GOLD',
          name: '招商银行积存金',
          market: 'GOLD',
          asset_type: 'gold',
          quantity: 12.5,
          average_cost: 760,
          current_price: 778.89,
          market_value: 9736.13,
          unrealized_pnl: 236.13,
          weight: 1,
          quote: null,
        },
      ],
    })
    renderSheet()
    expect(await screen.findByText(/持仓 12\.5 克/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '按克数' })).toBeInTheDocument()
  })
})
