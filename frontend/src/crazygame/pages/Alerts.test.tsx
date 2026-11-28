import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../api'
import { ToastProvider } from '../components/feedback'
import i18n from '../i18n'
import '../i18n'
import { AlertsPage } from './Alerts'

vi.mock('../api', () => ({
  api: {
    alerts: vi.fn(),
    alertHits: vi.fn(),
    portfolios: vi.fn(),
    updatePortfolio: vi.fn(),
    inbox: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    watchlistQuotes: vi.fn(),
    channels: vi.fn(),
    createAlert: vi.fn(),
    updateAlert: vi.fn(),
    setAlertEnabled: vi.fn(),
    removeAlert: vi.fn(),
  },
}))

const rules = {
  items: [
    {
      id: 1,
      instrument_id: 11,
      instrument_name: 'Moutai',
      symbol: '600519',
      name: 'Price alert',
      metric: 'price',
      direction: 'above',
      threshold: 1500,
      channel_ids: [],
      enabled: true,
      once_per_day: true,
      market_hours_only: true,
      cooldown_minutes: 1440,
    },
  ],
}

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

const inbox = {
  items: [
    {
      id: 1,
      kind: 'report',
      title: 'Steady core · report',
      summary: '+0.42%',
      body: '',
      ref_kind: 'portfolio',
      ref_id: 1,
      read_at: null,
      created_at: '2026-11-27T16:30:00',
    },
    {
      id: 2,
      kind: 'alert',
      title: 'Moutai alert',
      summary: 'crossed 1500',
      body: '**规则**：价格提醒\n\n- 现价：1510.00\n- 涨跌幅：+0.67%',
      ref_kind: 'alert',
      ref_id: 2,
      read_at: '2026-11-26T16:30:00',
      created_at: '2026-11-26T16:30:00',
    },
  ],
  unread_count: 1,
}

function mockAll(overrides: { inbox?: unknown; portfolio?: unknown } = {}) {
  vi.mocked(api.alerts).mockResolvedValue(rules as never)
  vi.mocked(api.alertHits).mockResolvedValue({ items: [] } as never)
  vi.mocked(api.portfolios).mockResolvedValue({
    items: [overrides.portfolio ?? portfolio],
  } as never)
  vi.mocked(api.updatePortfolio).mockResolvedValue({} as never)
  vi.mocked(api.inbox).mockResolvedValue((overrides.inbox ?? inbox) as never)
  vi.mocked(api.markRead).mockResolvedValue({ ok: true } as never)
  vi.mocked(api.markAllRead).mockResolvedValue({ ok: true, updated: 1 } as never)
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
    ],
  } as never)
  vi.mocked(api.createAlert).mockResolvedValue({
    ...rules.items[0],
    id: 2,
    threshold: 1600,
  } as never)
  vi.mocked(api.updateAlert).mockResolvedValue({
    ...rules.items[0],
    threshold: 1600,
    channel_ids: [7],
  } as never)
  vi.mocked(api.channels).mockResolvedValue({
    items: [
      { id: 7, name: '飞书', type: 'feishu', config: {}, enabled: true },
    ],
  } as never)
  vi.mocked(api.setAlertEnabled).mockResolvedValue({} as never)
  vi.mocked(api.removeAlert).mockResolvedValue({ ok: true } as never)
}

function renderPage() {
  return render(
    <ToastProvider>
      <MemoryRouter>
        <AlertsPage />
      </MemoryRouter>
    </ToastProvider>
  )
}

describe('AlertsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders price rules', async () => {
    mockAll()
    renderPage()
    const rule = await screen.findByTestId('alert-rule')
    expect(rule.textContent).toContain('Moutai')
    expect(rule.textContent).toContain('1500')
    expect(rule.textContent).toContain(i18n.t('alerts.frequencyDaily'))
  })

  it('subscribes a portfolio to the daily report', async () => {
    mockAll()
    renderPage()
    const toggle = await screen.findByTestId('report-toggle')
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(api.updatePortfolio).toHaveBeenCalledWith(1, { report_subscribed: true })
    })
  })

  it('marks unread messages', async () => {
    mockAll()
    renderPage()
    const rows = await screen.findAllByTestId('inbox-row')
    const unread = rows.filter((row) => row.dataset.unread === 'true')
    expect(unread).toHaveLength(1)
  })

  it('opens a report message as rendered markdown', async () => {
    mockAll({
      inbox: {
        items: [
          {
            id: 9,
            kind: 'report',
            title: 'Steady core · 2026-11-28 日报',
            summary: '今日 +1.00',
            body: '## 持仓复盘\n\n- **集中度很高**\n\n| 指标 | 数值 |\n|---|---:|\n| 市值 | 100 |\n',
            ref_kind: 'portfolio',
            ref_id: 1,
            read_at: null,
            created_at: '2026-11-28T16:30:00',
          },
        ],
        unread_count: 1,
      },
    })
    renderPage()

    fireEvent.click(await screen.findByTestId('inbox-row'))

    const body = await screen.findByTestId('report-body')
    expect(body.querySelector('h2')?.textContent).toBe('持仓复盘')
    expect(body.querySelector('strong')?.textContent).toBe('集中度很高')
    expect(body.textContent).not.toContain('|---|')
  })

  it('clears the unread counter when everything is read', async () => {
    mockAll()
    renderPage()
    expect(await screen.findByTestId('inbox-unread-count')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('mark-all-read'))

    await waitFor(() => {
      expect(api.markAllRead).toHaveBeenCalled()
      expect(screen.queryByTestId('inbox-unread-count')).toBeNull()
    })
  })

  it('creates a price alert from the form', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('new-alert'))
    fireEvent.click(screen.getByTestId('alert-instrument'))
    fireEvent.click(await screen.findByRole('option', { name: /Moutai/ }))
    fireEvent.change(screen.getByTestId('alert-threshold'), {
      target: { value: '1600' },
    })
    fireEvent.click(screen.getByTestId('alert-save'))

    await waitFor(() => {
      expect(api.createAlert).toHaveBeenCalledWith(
        expect.objectContaining({ instrument_id: 11, threshold: 1600 })
      )
    })
  })

  it('edits an alert without allowing the instrument to change', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('rule-edit'))
    expect(screen.getByTestId('alert-instrument-readonly')).toBeInTheDocument()
    expect(screen.queryByTestId('alert-instrument')).toBeNull()

    fireEvent.change(screen.getByTestId('alert-threshold'), {
      target: { value: '1600' },
    })
    fireEvent.click(screen.getByTestId('channel-chip'))
    fireEvent.click(screen.getByTestId('alert-update'))

    await waitFor(() => {
      expect(api.updateAlert).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ threshold: 1600, channel_ids: [7] })
      )
    })
    expect(vi.mocked(api.updateAlert).mock.calls[0][1]).not.toHaveProperty(
      'instrument_id'
    )
  })

  it('opens the subscription editor from the subscriptions card', async () => {
    mockAll({
      portfolio: {
        ...portfolio,
        report_subscribed: true,
        subscription: {
          ...portfolio.subscription,
          push_enabled: true,
          channel_ids: [7],
          frequency_days: 2,
        },
      },
    })
    renderPage()

    fireEvent.click(await screen.findByTestId('subscription-edit'))

    const dialog = await screen.findByTestId('subscription-dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog.textContent).toContain(
      i18n.t('subscription.reportTimeValue', { time: '16:30' })
    )
  })

  it('opens any inbox message as rendered markdown', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByText('Moutai alert'))

    const body = await screen.findByTestId('report-body')
    expect(body.textContent).toContain('现价：1510.00')
  })
})
