import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../../../src/crazygame/api'
import '../../../src/crazygame/i18n'
import type { PortfolioDetail as PortfolioDetailData, PortfolioTrade } from '../../../src/crazygame/types'
import { MobileContext, type MobileContextValue } from '../context'
import { PortfolioDetail } from './PortfolioDetail'

vi.mock('../../../src/crazygame/api', () => ({
  api: {
    portfolio: vi.fn(),
    portfolioSeries: vi.fn(),
    portfolioReportLatest: vi.fn(),
    portfolioReportRun: vi.fn(),
    updatePortfolio: vi.fn(),
    rollbackTrade: vi.fn(),
  },
}))

function makeTrades(count: number): PortfolioTrade[] {
  const trades: PortfolioTrade[] = []
  for (let i = 1; i <= count; i += 1) {
    trades.push({
      id: i,
      instrument_id: 2,
      name: '人工智能ETF华夏',
      symbol: '515070',
      asset_type: 'listed_etf',
      side: i === 1 ? 'buy' : 'sell',
      trade_date: `2026-12-${String(i).padStart(2, '0')}`,
      input_mode: 'shares',
      quantity: i === 1 ? 3000 : 100,
      amount: i === 1 ? 3150 : 88.1,
      price: i === 1 ? 1.05 : 0.881,
      note: '',
      priced_at: `2026-12-${String(i).padStart(2, '0')}`,
    })
  }
  return trades
}

const detailData: PortfolioDetailData = {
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
  positions: [
    {
      instrument_id: 2,
      symbol: '515070',
      name: '人工智能ETF华夏',
      market: 'CN',
      asset_type: 'listed_etf',
      quantity: 199.11,
      average_cost: 1.046,
      current_price: 0.881,
      market_value: 175.42,
      unrealized_pnl: -32.89,
      weight: 1,
      quote: null,
    },
  ],
  trades: makeTrades(10),
}

function renderDetail() {
  const bump = vi.fn()
  const notify = vi.fn()
  const ctx: MobileContextValue = {
    t: ((key: string) => key) as never,
    language: 'zh-CN',
    notify,
    refreshKey: 0,
    bump,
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
      <PortfolioDetail portfolioId={1} onBack={vi.fn()} />
    </MobileContext.Provider>
  )
  return { bump, notify }
}

describe('Mobile PortfolioDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.portfolio).mockResolvedValue(detailData)
    vi.mocked(api.portfolioSeries).mockResolvedValue({ portfolio_id: 1, points: [] })
    vi.mocked(api.portfolioReportLatest).mockResolvedValue(null)
    vi.mocked(api.rollbackTrade).mockResolvedValue({
      ok: true,
      rolled_back_count: 3,
      rolled_back_ids: [8, 9, 10],
    })
  })

  it('collapses trade history to 8 rows by default and expands on click', async () => {
    renderDetail()

    expect(await screen.findByText(/199\.11 × 1\.046 → 0\.881/)).toBeInTheDocument()
    expect(document.querySelectorAll('.trade-row')).toHaveLength(8)

    const expandBtn = screen.getByRole('button', { name: /展开全部（共 10 笔）/ })
    fireEvent.click(expandBtn)
    expect(document.querySelectorAll('.trade-row')).toHaveLength(10)

    const collapseBtn = screen.getByRole('button', { name: /收起，仅看最近 8 笔/ })
    fireEvent.click(collapseBtn)
    expect(document.querySelectorAll('.trade-row')).toHaveLength(8)
  })

  it('cascade-rolls back target trade and subsequent trades after confirmation', async () => {
    const { bump, notify } = renderDetail()
    await screen.findByText(/199\.11 × 1\.046 → 0\.881/)

    // Click rollback on the 3rd newest trade (2026-12-08, id=8)
    const rollbackBtn = screen.getByRole('button', {
      name: '回滚 人工智能ETF华夏 2026-12-08',
    })
    fireEvent.click(rollbackBtn)

    // Confirmation dialog should explain that 3 trades will be rolled back together
    expect(await screen.findByText('回滚至此笔调仓')).toBeInTheDocument()
    expect(screen.getByText(/共 3 笔调仓/)).toBeInTheDocument()
    expect(document.querySelectorAll('.rollback-preview-row')).toHaveLength(3)

    fireEvent.click(screen.getByRole('button', { name: '回滚这 3 笔' }))

    await waitFor(() => {
      expect(api.rollbackTrade).toHaveBeenCalledWith(1, 8)
      expect(bump).toHaveBeenCalled()
      expect(notify).toHaveBeenCalledWith('已回滚 3 笔调仓')
    })
  })

  it('refreshes today report via the refresh button and passes notify: true', async () => {
    vi.mocked(api.portfolioReportRun).mockResolvedValue({
      id: 99,
      portfolio_id: 1,
      trade_date: '2026-12-21',
      status: 'success',
      content_markdown: '## 刷新后的日报',
      model_label: 'CrazyGame',
      error: '',
      generated_at: '2026-12-21T18:35:00Z',
      payload: {
        market_value: 175.42,
        total_value: 19336.02,
        day_pnl: -1.5,
        day_pnl_pct: -0.85,
        total_pnl_pct: -3.3,
        position_ratio: 0.01,
        streak: 0,
        ranking_position: 1,
        ranking_total: 1,
        fund_freshness: 'official_nav',
        members: [],
      },
    })
    const { bump, notify } = renderDetail()
    await screen.findByText(/199\.11 × 1\.046 → 0\.881/)

    const refreshBtn = screen.getByRole('button', { name: '刷新日报' })
    fireEvent.click(refreshBtn)

    await waitFor(() => {
      expect(api.portfolioReportRun).toHaveBeenCalledWith(1, undefined, { notify: true })
      expect(bump).toHaveBeenCalled()
      expect(notify).toHaveBeenCalledWith('日报已刷新')
    })
    expect(await screen.findByText('刷新后的日报')).toBeInTheDocument()
  })

  it('keeps refresh button clickable while generating, rejects duplicate clicks, and notifies user', async () => {
    let finishRun!: (value: unknown) => void
    vi.mocked(api.portfolioReportRun).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRun = resolve
        }) as never
    )
    const { notify } = renderDetail()
    await screen.findByText(/199\.11 × 1\.046 → 0\.881/)

    const refreshBtn = screen.getByRole('button', { name: '刷新日报' })
    fireEvent.click(refreshBtn)
    expect(api.portfolioReportRun).toHaveBeenCalledTimes(1)

    // Button switches to 生成中… and remains clickable; clicking again rejects & shows toast
    const busyBtn = await screen.findByRole('button', { name: '生成中…' })
    expect(busyBtn).not.toBeDisabled()
    fireEvent.click(busyBtn)

    expect(api.portfolioReportRun).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith('该组合日报正在生成中，请等待完成后再刷新')

    finishRun({
      id: 100,
      portfolio_id: 1,
      trade_date: '2026-12-21',
      status: 'success',
      content_markdown: '## 完成后的日报',
      model_label: 'CrazyGame',
      error: '',
      generated_at: '2026-12-21T18:45:00Z',
      payload: {
        market_value: 175.42,
        total_value: 19336.02,
        day_pnl: -1.5,
        day_pnl_pct: -0.85,
        total_pnl_pct: -3.3,
        position_ratio: 0.01,
        streak: 0,
        ranking_position: 1,
        ranking_total: 1,
        fund_freshness: 'official_nav',
        members: [],
      },
    })
    expect(await screen.findByText('完成后的日报')).toBeInTheDocument()
  })
})
