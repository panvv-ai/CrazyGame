import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../api'
import i18n from '../i18n'
import { PortfoliosPage } from './Portfolios'

vi.mock('../api', () => ({
  api: {
    portfolios: vi.fn(),
    portfolio: vi.fn(),
    portfolioSeries: vi.fn(),
    portfolioReportLatest: vi.fn(),
    updatePortfolio: vi.fn(),
    removePortfolio: vi.fn(),
    reorderPortfolios: vi.fn(),
    createPortfolio: vi.fn(),
    addTrade: vi.fn(),
    search: vi.fn(),
    watchlistQuotes: vi.fn(),
    instrumentSeries: vi.fn(),
    channels: vi.fn(),
    updatePortfolioSubscription: vi.fn(),
  },
}))

const summary = {
  id: 1,
  name: 'Steady core',
  description: '',
  scope: 'cn' as const,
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
  position_ratio: 0.1509,
  day_change: 20,
  day_change_pct: 0.67,
  total_pnl: 20,
  total_pnl_pct: 15.8,
  realized_pnl: 0,
  invested: 3000,
  streak: 4,
  position_count: 1,
}

const detail = {
  ...summary,
  positions: [
    {
      instrument_id: 11,
      symbol: '600519',
      name: 'Moutai',
      market: 'CN',
      asset_type: 'stock',
      quantity: 2,
      average_cost: 1500,
      current_price: 1510,
      market_value: 3020,
      unrealized_pnl: 20,
      weight: 1,
      quote: null,
    },
  ],
  trades: [
    {
      id: 9,
      instrument_id: 11,
      name: 'Moutai',
      symbol: '600519',
      side: 'buy',
      trade_date: '2026-11-24',
      input_mode: 'amount',
      quantity: 2,
      amount: 3000,
      price: 1500,
      note: '',
      priced_at: '2026-11-24',
    },
  ],
}

const subscribedSummary = { ...summary, report_subscribed: true }
const subscribedDetail = { ...detail, report_subscribed: true }

function mockAll(overrides: { detail?: unknown; summary?: unknown } = {}) {
  vi.mocked(api.portfolios).mockResolvedValue({
    items: [overrides.summary ?? summary],
  } as never)
  vi.mocked(api.portfolio).mockResolvedValue((overrides.detail ?? detail) as never)
  vi.mocked(api.portfolioSeries).mockResolvedValue({
    portfolio_id: 1,
    points: [
      { date: '2026-11-24', value: 100, daily_return: 0 },
      { date: '2026-11-27', value: 101.2, daily_return: 0.012 },
    ],
  } as never)
  vi.mocked(api.portfolioReportLatest).mockResolvedValue(null as never)
  vi.mocked(api.updatePortfolio).mockResolvedValue(detail as never)
  vi.mocked(api.removePortfolio).mockResolvedValue({ ok: true } as never)
  vi.mocked(api.reorderPortfolios).mockResolvedValue({
    items: [summary],
  } as never)
  vi.mocked(api.instrumentSeries).mockResolvedValue({
    points: [
      { date: '2026-11-24', value: 1500 },
      { date: '2026-11-27', value: 1510 },
    ],
  } as never)
  vi.mocked(api.watchlistQuotes).mockResolvedValue({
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
      {
        id: 2,
        instrument_id: 22,
        kind: 'stock',
        sort_order: 1,
        symbol: '300750',
        name: 'CATL',
        market: 'CN',
        asset_type: 'stock',
        currency: 'CNY',
        quote_mode: 'realtime',
        quote: null,
      },
    ],
  } as never)
  vi.mocked(api.createPortfolio).mockResolvedValue(detail as never)
  vi.mocked(api.addTrade).mockResolvedValue(detail.trades[0] as never)
  vi.mocked(api.channels).mockResolvedValue({
    items: [
      { id: 7, name: '飞书', type: 'feishu', config: {}, enabled: true },
    ],
  } as never)
  vi.mocked(api.updatePortfolioSubscription).mockResolvedValue({
    ...summary,
    report_subscribed: true,
    subscription: {
      ...summary.subscription,
      push_enabled: true,
      channel_ids: [7],
      frequency_days: 2,
    },
  } as never)
}

function renderPage() {
  return render(
    <MemoryRouter>
      <PortfoliosPage />
    </MemoryRouter>
  )
}

describe('PortfoliosPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows return and streak in the portfolio rail', async () => {
    mockAll()
    renderPage()
    const rail = await screen.findByTestId('portfolio-rail-item')
    expect(rail.textContent).toContain('15.80')
    expect(rail.textContent).toContain('4')
  })

  it('renders the position table with quantity and pnl', async () => {
    mockAll()
    renderPage()
    const row = await screen.findByTestId('position-row')
    expect(row.textContent).toContain('Moutai')
    expect(row.textContent).toContain('3,020')
  })

  it('previews converted quantity in amount mode', async () => {
    mockAll()
    renderPage()
    fireEvent.click(await screen.findByTestId('open-trade'))

    const amountInput = await screen.findByTestId('trade-amount')
    fireEvent.change(amountInput, { target: { value: '3020' } })

    await waitFor(() => {
      expect(screen.getByTestId('trade-quantity-preview').textContent).toContain('2.00')
    })
  })

  it('warns when the portfolio is over-invested', async () => {
    mockAll({ detail: { ...detail, cash: -500, cash_overdrawn: true } })
    renderPage()
    expect(await screen.findByTestId('cash-warning')).toBeInTheDocument()
  })

  it('subscribes to the daily report', async () => {
    mockAll()
    renderPage()
    const toggle = await screen.findByTestId('subscribe-toggle')
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(api.updatePortfolio).toHaveBeenCalledWith(1, { report_subscribed: true })
    })
  })

  it('creates a portfolio from the dialog', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('new-portfolio'))
    fireEvent.change(screen.getByTestId('portfolio-name'), {
      target: { value: 'New book' },
    })
    fireEvent.change(screen.getByTestId('portfolio-capital'), {
      target: { value: '50000' },
    })
    fireEvent.click(screen.getByTestId('portfolio-save'))

    await waitFor(() => {
      expect(api.createPortfolio).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'New book', capital: 50000 })
      )
    })
  })

  it('offers watchlist instruments when trading into the portfolio', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.click(screen.getByTestId('trade-instrument'))

    const options = screen
      .getAllByTestId('trade-instrument-option')
      .map((option) => option.textContent ?? '')
      .join(' | ')

    expect(options).toContain('Moutai')
    expect(options).toContain('CATL')
  })

  it('switches the instrument from the dropdown', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.click(screen.getByTestId('trade-instrument'))
    fireEvent.click(
      screen
        .getAllByTestId('trade-instrument-option')
        .find((option) => option.textContent?.includes('CATL')) as Element
    )

    await waitFor(() => {
      expect(screen.getByTestId('trade-instrument').textContent).toContain('CATL')
    })
  })

  it('picks a trade date from the calendar', async () => {
    mockAll()
    renderPage()

    const now = new Date()
    const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-01`

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.click(screen.getByTestId('trade-date'))
    fireEvent.click(document.querySelector(`[data-iso="${iso}"]`) as Element)

    await waitFor(() => {
      expect(screen.getByTestId('trade-date').textContent).toContain(iso)
    })
  })

  it('edits the portfolio name and description', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('edit-portfolio'))
    fireEvent.change(screen.getByTestId('edit-name'), {
      target: { value: 'Core book' },
    })
    fireEvent.change(screen.getByTestId('edit-description'), {
      target: { value: 'Long-term bond sleeve' },
    })
    fireEvent.click(screen.getByTestId('edit-save'))

    await waitFor(() => {
      expect(api.updatePortfolio).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          name: 'Core book',
          description: 'Long-term bond sleeve',
        })
      )
    })
  })

  it('closes the trade dialog when the backdrop is clicked', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    const dialog = await screen.findByTestId('trade-dialog')
    fireEvent.click(dialog.parentElement as Element)

    await waitFor(() => {
      expect(screen.queryByTestId('trade-dialog')).toBeNull()
    })
  })

  it('closes the trade dialog on Escape', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    await screen.findByTestId('trade-dialog')
    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByTestId('trade-dialog')).toBeNull()
    })
  })

  it('stages a trade without closing the dialog', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))

    const staged = await screen.findByTestId('staged-trades')
    expect(staged.textContent).toContain('Moutai')
    expect(screen.getByTestId('trade-dialog')).toBeTruthy()
  })

  it('warns before closing with staged trades', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))
    fireEvent.click(screen.getByLabelText(i18n.t('common.close')))

    await waitFor(() => {
      expect(screen.getByText(i18n.t('portfolios.pendingCloseTitle'))).toBeTruthy()
    })
    expect(screen.getByTestId('trade-dialog')).toBeTruthy()
  })

  it('warns when cancelled with staged trades', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))
    fireEvent.click(screen.getByTestId('trade-cancel'))

    await waitFor(() => {
      expect(screen.getByText(i18n.t('portfolios.pendingCloseTitle'))).toBeTruthy()
    })
    expect(screen.getByTestId('trade-dialog')).toBeTruthy()
    expect(api.addTrade).not.toHaveBeenCalled()
  })

  it('closes straight away when cancelled with nothing staged', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.click(await screen.findByTestId('trade-cancel'))

    await waitFor(() => {
      expect(screen.queryByTestId('trade-dialog')).toBeNull()
    })
    expect(screen.queryByText(i18n.t('portfolios.pendingCloseTitle'))).toBeNull()
    expect(api.addTrade).not.toHaveBeenCalled()
  })

  it('discards staged trades once the close warning is confirmed', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))
    fireEvent.click(screen.getByTestId('trade-cancel'))
    fireEvent.click(screen.getByTestId('close-anyway'))

    await waitFor(() => {
      expect(screen.queryByTestId('trade-dialog')).toBeNull()
    })
    expect(api.addTrade).not.toHaveBeenCalled()
  })

  it('resets the form instead of erroring when staging an untouched row', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.click(await screen.findByTestId('stage-next'))

    expect(screen.queryByTestId('staged-trades')).toBeNull()
    expect(screen.getByTestId('trade-dialog')).toBeTruthy()
    expect(screen.getByTestId('trade-instrument-search')).toBeTruthy()
    expect((screen.getByTestId('trade-amount') as HTMLInputElement).value).toBe('')
    expect(screen.getByTestId('trade-instrument').textContent).toContain('--')
  })

  it('clears the instrument after staging so the next one can be picked', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))
    fireEvent.click(
      screen
        .getAllByTestId('trade-instrument-option')
        .find((option) => option.textContent?.includes('CATL')) as Element
    )

    await waitFor(() => {
      expect(screen.getByTestId('trade-instrument').textContent).toContain('CATL')
    })
    expect(screen.getByTestId('staged-trades').textContent).toContain('Moutai')
  })

  it('submits staged and current entries on confirm', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('open-trade'))
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '1000' },
    })
    fireEvent.click(screen.getByTestId('stage-next'))
    fireEvent.click(
      screen
        .getAllByTestId('trade-instrument-option')
        .find((option) => option.textContent?.includes('CATL')) as Element
    )
    fireEvent.change(await screen.findByTestId('trade-amount'), {
      target: { value: '500' },
    })
    fireEvent.click(screen.getByTestId('trade-submit'))

    await waitFor(() => {
      expect(api.addTrade).toHaveBeenCalledTimes(2)
    })
  })

  it('deletes the portfolio after confirmation', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('edit-portfolio'))
    fireEvent.click(screen.getByTestId('delete-portfolio'))
    fireEvent.click(screen.getByTestId('confirm-delete-portfolio'))

    await waitFor(() => {
      expect(api.removePortfolio).toHaveBeenCalledWith(1)
    })
  })

  it('hides the subscription config entry when the portfolio is not subscribed', async () => {
    mockAll()
    renderPage()

    await screen.findByTestId('subscribe-toggle')
    expect(screen.queryByTestId('subscription-config')).toBeNull()
  })

  it('opens the subscription dialog for a subscribed portfolio', async () => {
    mockAll({ summary: subscribedSummary, detail: subscribedDetail })
    renderPage()

    const configButton = await screen.findByTestId('subscription-config')
    expect(configButton.textContent).toContain(i18n.t('subscription.configure'))
    fireEvent.click(configButton)

    expect(await screen.findByTestId('subscription-dialog')).toBeInTheDocument()
    expect(screen.getByTestId('subscription-in-app').textContent).toContain(
      i18n.t('common.inAppOnly')
    )
  })

  it('disables external channels until push is enabled', async () => {
    mockAll({ summary: subscribedSummary, detail: subscribedDetail })
    renderPage()

    fireEvent.click(await screen.findByTestId('subscription-config'))
    const chip = await screen.findByTestId('channel-chip')
    expect(chip.getAttribute('aria-disabled')).toBe('true')
    expect(chip.parentElement?.getAttribute('data-tip')).toBe(
      i18n.t('subscription.enablePushFirst')
    )
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByTestId('subscription-push-toggle'))
    expect(screen.getByTestId('channel-chip').getAttribute('aria-disabled')).toBeNull()
  })

  it('saves push channels and frequency from the subscription dialog', async () => {
    mockAll({ summary: subscribedSummary, detail: subscribedDetail })
    renderPage()

    fireEvent.click(await screen.findByTestId('subscription-config'))
    fireEvent.click(await screen.findByTestId('subscription-push-toggle'))
    fireEvent.click(await screen.findByTestId('channel-chip'))
    fireEvent.click(screen.getByTestId('subscription-frequency'))
    fireEvent.click(
      await screen.findByRole('option', {
        name: i18n.t('subscription.frequency2'),
      })
    )
    fireEvent.click(screen.getByTestId('subscription-save'))

    await waitFor(() => {
      expect(api.updatePortfolioSubscription).toHaveBeenCalledWith(1, {
        push_enabled: true,
        channel_ids: [7],
        frequency_days: 2,
      })
    })
  })

  it('requires a channel before enabling external push', async () => {
    mockAll({ summary: subscribedSummary, detail: subscribedDetail })
    renderPage()

    fireEvent.click(await screen.findByTestId('subscription-config'))
    fireEvent.click(await screen.findByTestId('subscription-push-toggle'))
    fireEvent.click(screen.getByTestId('subscription-save'))

    expect(
      await screen.findByText(i18n.t('subscription.pushRequired'))
    ).toBeInTheDocument()
    expect(api.updatePortfolioSubscription).not.toHaveBeenCalled()
  })
})
