import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { aiApi } from '../ai'
import { api } from '../api'
import '../i18n'
import { AIPage } from './AI'

vi.mock('../api', () => ({
  api: {
    settings: vi.fn(),
    portfolios: vi.fn(),
    watchlistQuotes: vi.fn(),
  },
}))

vi.mock('../ai', () => ({
  aiApi: {
    chatStream: vi.fn(),
    sessions: vi.fn(),
    session: vi.fn(),
    portfolioReport: vi.fn(),
  },
}))

const portfolio = {
  id: 1,
  name: 'Steady core',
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
  created_at: '2026-03-12T00:00:00',
  market_value: 3020,
  total_value: 20020,
  cash: 17000,
  cash_overdrawn: false,
  position_ratio: 0.15,
  day_change: 20,
  day_change_pct: 0.67,
  total_pnl: 20,
  total_pnl_pct: 15.8,
  realized_pnl: 0,
  invested: 3000,
  streak: 4,
  position_count: 1,
}

const watchlist = {
  items: [
    {
      id: 1,
      instrument_id: 11,
      kind: 'stock',
      sort_order: 0,
      symbol: '600519',
      name: 'Moutai',
      market: 'CN',
      asset_type: 'stock',
      currency: 'CNY',
      quote_mode: 'realtime',
      quote: null,
    },
  ],
}

function mockShell(configured: boolean) {
  vi.mocked(api.settings).mockResolvedValue({
    language: 'zh-CN',
    ai: {
      base_url: 'https://api.example.com/v1',
      api_key: configured ? 'sk-live' : '',
      model: 'gpt-4o-mini',
      vision_model: '',
    },
    news: { enabled: true, provider: 'eastmoney', api_key: '' },
  } as never)
  vi.mocked(api.portfolios).mockResolvedValue({ items: [portfolio] } as never)
  vi.mocked(api.watchlistQuotes).mockResolvedValue(watchlist as never)
  vi.mocked(aiApi.sessions).mockResolvedValue({ items: [] } as never)
  vi.mocked(aiApi.chatStream).mockResolvedValue(undefined as never)
  vi.mocked(aiApi.portfolioReport).mockResolvedValue({} as never)
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AIPage />
    </MemoryRouter>
  )
}

describe('AIPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('guides the user to settings when no LLM is configured', async () => {
    mockShell(false)
    renderPage()

    const panel = await screen.findByTestId('ai-noconfig')
    const link = panel.querySelector('a')
    expect(link?.getAttribute('href')).toBe('/settings')
  })

  it('sends the portfolio context with the message', async () => {
    mockShell(true)
    renderPage()

    const composer = await screen.findByTestId('ai-composer')
    fireEvent.change(composer, { target: { value: 'How risky is this?' } })
    fireEvent.click(screen.getByTestId('ai-send'))

    await waitFor(() => {
      expect(aiApi.chatStream).toHaveBeenCalledWith(
        expect.objectContaining({ portfolio_id: 1 }),
        expect.any(Function),
        expect.anything()
      )
    })
  })

  it('offers the diagnosis report only for a portfolio', async () => {
    mockShell(true)
    renderPage()

    expect(await screen.findByTestId('report-button')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('ctx-instrument'))
    expect(screen.queryByTestId('report-button')).toBeNull()
  })
})
