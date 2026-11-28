import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../api'
import '../i18n'
import { OverviewPage } from './Overview'

vi.mock('../api', () => ({
  api: {
    overviewAggregate: vi.fn(),
    overviewRanking: vi.fn(),
    overviewInsight: vi.fn(),
    inbox: vi.fn(),
    watchlistMovers: vi.fn(),
  },
}))

const aggregate = {
  total_value: 1138069,
  market_value: 1078069,
  day_pnl: 5626,
  day_pnl_pct: 0.52,
  total_pnl: 128069,
  total_pnl_pct: 13.5,
  invested: 950000,
  cash: 60000,
  position_ratio: 0.947,
  currency: 'CNY',
}

const ranking = {
  items: [
    {
      id: 1,
      name: 'US Tech',
      scope: 'us' as const,
      total_pnl_pct: 25.1,
      day_change_pct: 1.24,
      streak: 6,
      created_at: new Date().toISOString(),
    },
  ],
}

const inbox = {
  items: [
    {
      id: 1,
      kind: 'report' as const,
      title: 'Steady core · report',
      summary: '+0.42%',
      body: '',
      ref_kind: 'portfolio',
      ref_id: 1,
      read_at: null,
      created_at: '2026-11-27T16:30:00',
    },
  ],
  unread_count: 1,
}

const movers = {
  items: [
    {
      instrument_id: 1,
      symbol: '00700',
      name: 'Tencent',
      market: 'HK' as const,
      asset_type: 'stock' as const,
      current_price: 402.6,
      change_pct: 2.1,
      quote: {},
    },
  ],
}

function mockAll(overrides: Partial<Record<string, unknown>> = {}) {
  vi.mocked(api.overviewAggregate).mockResolvedValue(
    (overrides.aggregate ?? aggregate) as never
  )
  vi.mocked(api.overviewRanking).mockResolvedValue(
    (overrides.ranking ?? ranking) as never
  )
  vi.mocked(api.overviewInsight).mockResolvedValue(
    (overrides.insight ?? null) as never
  )
  vi.mocked(api.inbox).mockResolvedValue((overrides.inbox ?? inbox) as never)
  vi.mocked(api.watchlistMovers).mockResolvedValue(
    (overrides.movers ?? movers) as never
  )
}

function renderPage() {
  return render(
    <MemoryRouter>
      <OverviewPage />
    </MemoryRouter>
  )
}

describe('OverviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders portfolio totals', async () => {
    mockAll()
    renderPage()
    const total = await screen.findByTestId('aggregate-total')
    expect(total.textContent).toContain('1,138,069')
  })

  it('keeps other cards alive when the ranking fails', async () => {
    mockAll()
    vi.mocked(api.overviewRanking).mockRejectedValue(new Error('503'))
    renderPage()

    expect(await screen.findByTestId('ranking-error')).toBeInTheDocument()
    expect(screen.getByTestId('aggregate-total').textContent).toContain('1,138,069')
  })

  it('shows an empty insight state when no report exists', async () => {
    mockAll({ insight: null })
    renderPage()
    expect(await screen.findByTestId('insight-empty')).toBeInTheDocument()
  })

  it('renders the insight as markdown instead of its source', async () => {
    mockAll({
      insight: {
        portfolio_id: 1,
        portfolio_name: 'Steady core',
        trade_date: '2026-11-28',
        generated_at: '2026-11-28T17:00:00',
        model_label: 'deepseek-flash',
        content_markdown:
          '## 持仓复盘\n\n| 指标 | 数值 |\n|---|---:|\n| 市值 | 12,183 |\n\n- **集中度很高**\n',
      },
    })
    renderPage()

    const card = await screen.findByTestId('insight-markdown')
    expect(card.querySelector('h2')?.textContent).toBe('持仓复盘')
    expect(card.querySelector('strong')?.textContent).toBe('集中度很高')
    expect(card.textContent).not.toContain('|---|---:|')
  })

  it('lists unread messages', async () => {
    mockAll()
    renderPage()
    expect(await screen.findByText('Steady core · report')).toBeInTheDocument()
  })

  it('marks recent portfolios as new', async () => {
    mockAll()
    renderPage()
    const badges = await screen.findAllByText('new')
    expect(badges.length).toBeGreaterThan(0)
  })
})
