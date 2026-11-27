import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../api'
import { ToastProvider } from '../components/feedback'
import '../i18n'
import { WatchlistPage } from './Watchlist'

vi.mock('../api', () => ({
  api: {
    search: vi.fn(),
    watchlistQuotes: vi.fn(),
    addWatchlist: vi.fn(),
    removeWatchlist: vi.fn(),
    reorderWatchlist: vi.fn(),
    instrumentSeries: vi.fn(),
  },
}))

vi.mock('../ai', () => ({
  aiApi: { recognizeImage: vi.fn() },
}))

const results = {
  items: [
    {
      symbol: '00700',
      name: 'Tencent Holdings',
      market: 'HK',
      asset_type: 'stock',
      currency: 'HKD',
      quote_mode: 'realtime',
    },
    {
      symbol: 'AAPL',
      name: 'Apple Inc',
      market: 'US',
      asset_type: 'stock',
      currency: 'USD',
      quote_mode: 'realtime',
    },
    {
      symbol: '510300',
      name: 'CSI300 ETF Fund',
      market: 'CN',
      asset_type: 'listed_etf',
      currency: 'CNY',
      quote_mode: 'realtime',
    },
  ],
}

const watchlist = {
  items: [
    {
      id: 1,
      instrument_id: 11,
      kind: 'stock',
      sort_order: 0,
      symbol: '00700',
      name: 'Tencent',
      market: 'HK',
      asset_type: 'stock',
      currency: 'HKD',
      quote_mode: 'realtime',
      quote: null,
    },
    {
      id: 2,
      instrument_id: 12,
      kind: 'stock',
      sort_order: 1,
      symbol: 'AAPL',
      name: 'Apple',
      market: 'US',
      asset_type: 'stock',
      currency: 'USD',
      quote_mode: 'realtime',
      quote: null,
    },
    {
      id: 3,
      instrument_id: 13,
      kind: 'fund',
      sort_order: 2,
      symbol: '510300',
      name: 'CSI300 ETF',
      market: 'CN',
      asset_type: 'listed_etf',
      currency: 'CNY',
      quote_mode: 'realtime',
      quote: null,
    },
  ],
}

function renderPage() {
  return render(
    <ToastProvider>
      <MemoryRouter>
        <WatchlistPage />
      </MemoryRouter>
    </ToastProvider>
  )
}

describe('WatchlistPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.watchlistQuotes).mockResolvedValue(watchlist as never)
    vi.mocked(api.instrumentSeries).mockResolvedValue({ points: [] } as never)
    vi.mocked(api.search).mockResolvedValue(results as never)
    vi.mocked(api.addWatchlist).mockResolvedValue({} as never)
  })

  it('lists mixed markets from a single search', async () => {
    renderPage()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ten' } })

    expect(await screen.findByText('Tencent Holdings')).toBeInTheDocument()
    expect(screen.getByText('Apple Inc')).toBeInTheDocument()
    expect(screen.getByText('CSI300 ETF Fund')).toBeInTheDocument()
    await waitFor(() => expect(api.search).toHaveBeenCalledWith('ten'))
  })

  it('shows every scope without touching the filters', async () => {
    renderPage()

    await waitFor(() => {
      expect(screen.getAllByTestId('watch-card')).toHaveLength(3)
    })
  })

  it('adds an ETF as a fund watchlist item', async () => {
    renderPage()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'csi' } })

    const addButtons = await screen.findAllByTestId('add-result')
    fireEvent.click(addButtons[2])

    await waitFor(() => {
      expect(api.addWatchlist).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: '510300', kind: 'fund' })
      )
    })
  })
})
