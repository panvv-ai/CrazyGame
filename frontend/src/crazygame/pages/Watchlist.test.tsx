import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { aiApi } from '../ai'
import { api } from '../api'
import { ToastProvider } from '../components/feedback'
import i18n from '../i18n'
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
    vi.mocked(api.removeWatchlist).mockResolvedValue({ ok: true } as never)
    vi.mocked(api.reorderWatchlist).mockResolvedValue(watchlist as never)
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

  it('asks before removing a watchlist card', async () => {
    const { container } = renderPage()
    const cards = await screen.findAllByTestId('watch-card')

    fireEvent.click(within(cards[0]).getByText(i18n.t('watchlist.removeShort')))
    fireEvent.click(await screen.findByTestId('confirm-remove'))

    await waitFor(() => {
      expect(api.removeWatchlist).toHaveBeenCalledWith(1)
    })
    await waitFor(() => {
      expect(container.querySelectorAll('[data-testid="watch-card"]')).toHaveLength(2)
    })
  })

  it('groups the cards by market by default', async () => {
    const { container } = renderPage()

    await waitFor(() => {
      expect(container.querySelectorAll('.watch-group')).toHaveLength(3)
    })
    expect(screen.getAllByTestId('watch-card')).toHaveLength(3)
  })

  it('reorders the mixed view across markets', async () => {
    const { container } = renderPage()
    fireEvent.click(await screen.findByTestId('view-mixed'))

    const cards = screen.getAllByTestId('watch-card')
    const header = cards[0].querySelector('.q-top') as Element
    fireEvent.dragStart(header)
    fireEvent.dragOver(cards[2])
    fireEvent.drop(cards[2])

    await waitFor(() => {
      expect(api.reorderWatchlist).toHaveBeenCalledWith('all', [2, 3, 1])
    })
    expect(container.querySelectorAll('.watch-group')).toHaveLength(0)
  })

  function uploadScreenshot(container: HTMLElement) {
    const input = container.querySelector('#watch-image') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'shot.png', { type: 'image/png' })] },
    })
  }

  const recognized = {
    items: [
      {
        code: '600519',
        name: '贵州茅台',
        confidence: 'high',
        instrument: {
          symbol: '600519',
          name: '贵州茅台',
          market: 'CN',
          asset_type: 'stock',
          currency: 'CNY',
          quote_mode: 'realtime',
        },
      },
      {
        code: '999999',
        name: null,
        confidence: 'low',
        instrument: null,
      },
      {
        code: '00700',
        name: 'Tencent',
        confidence: 'high',
        instrument: {
          symbol: '00700',
          name: 'Tencent',
          market: 'HK',
          asset_type: 'stock',
          currency: 'HKD',
          quote_mode: 'realtime',
        },
      },
    ],
  }

  it('lists every recognized instrument with its own add action', async () => {
    vi.mocked(aiApi.recognizeImage).mockResolvedValue(recognized as never)
    const { container } = renderPage()
    uploadScreenshot(container)

    const panel = await screen.findByTestId('recognize-panel')
    expect(screen.getByTestId('recognize-status').textContent).toContain('3')
    const rows = within(panel).getAllByTestId('recognized-row')
    expect(rows).toHaveLength(3)

    const unsupported = within(rows[1]).getByTestId('add-recognized-item')
    expect(unsupported.textContent).toBe(i18n.t('watchlist.recognizedUnmatched'))
    expect(unsupported).toBeDisabled()

    const already = within(rows[2]).getByTestId('add-recognized-item')
    expect(already.textContent).toBe(i18n.t('watchlist.addedShort'))
    expect(already).toBeDisabled()
  })

  it('adds only the recognized instrument that was clicked', async () => {
    vi.mocked(aiApi.recognizeImage).mockResolvedValue(recognized as never)
    const { container } = renderPage()
    uploadScreenshot(container)

    const rows = await screen.findAllByTestId('recognized-row')
    fireEvent.click(within(rows[0]).getByTestId('add-recognized-item'))

    await waitFor(() => {
      expect(api.addWatchlist).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(api.addWatchlist).mock.calls[0][0]).toMatchObject({
      symbol: '600519',
      kind: 'stock',
    })
  })

  it('says so when the screenshot has nothing to add', async () => {
    vi.mocked(aiApi.recognizeImage).mockResolvedValue({ items: [] } as never)
    const { container } = renderPage()
    uploadScreenshot(container)

    const panel = await screen.findByTestId('recognize-panel')
    expect(within(panel).getByTestId('recognize-status').textContent).toBe(
      i18n.t('watchlist.recognizedEmpty')
    )
    expect(within(panel).queryByTestId('recognized-row')).toBeNull()
    expect(panel.textContent).toContain(i18n.t('watchlist.recognizedEmptyHint'))
  })
})
