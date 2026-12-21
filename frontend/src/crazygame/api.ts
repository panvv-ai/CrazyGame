import type {
  AlertHit,
  AlertRule,
  AppSettings,
  CreatedAlertRule,
  InboxMessage,
  Instrument,
  MarketPulsePayload,
  NotifyChannel,
  OverviewAggregate,
  OverviewInsight,
  PortfolioDetail,
  PortfolioReport,
  PortfolioSummary,
  PortfolioTrade,
  RankingItem,
  WatchlistItem,
  WatchlistKind,
  WatchlistMover,
} from './types'
import { mobileApiRequest } from './mobileApi'
import { isNativeCrazyGame } from './native'
import type { TransferModule } from './transfer'

async function errorMessage(response: Response) {
  try {
    const payload = await response.json()
    return String(payload.detail ?? `${response.status} ${response.statusText}`)
  } catch {
    return `${response.status} ${response.statusText}`
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (isNativeCrazyGame()) {
    return mobileApiRequest<T>(path, init)
  }
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  const response = await fetch(`/api${path}`, { ...init, headers })
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`
    try {
      const payload = await response.json()
      const payloadDetail = payload.detail
      if (typeof payloadDetail === 'string') {
        detail = payloadDetail
      } else if (
        payloadDetail &&
        typeof payloadDetail === 'object' &&
        typeof payloadDetail.code === 'string'
      ) {
        detail = payloadDetail.code
      }
    } catch {
      // Keep the status text.
    }
    throw new Error(detail)
  }
  if (response.status === 204) {
    return null as T
  }
  return response.json() as Promise<T>
}

export const api = {
  search: (query: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ q: query })
    return request<{ items: Instrument[] }>(`/instruments/search?${params}`, {
      signal,
    })
  },

  watchlist: (kind?: WatchlistKind) =>
    request<{ items: WatchlistItem[] }>(`/watchlist${kind ? `?kind=${kind}` : ''}`),
  addWatchlist: (payload: Instrument & { kind: WatchlistKind }) =>
    request<WatchlistItem>('/watchlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeWatchlist: (id: number) =>
    request<{ ok: boolean }>(`/watchlist/${id}`, { method: 'DELETE' }),
  reorderWatchlist: (kind: WatchlistKind | 'all', itemIds: number[]) =>
    request<{ items: WatchlistItem[] }>('/watchlist/order', {
      method: 'PUT',
      body: JSON.stringify({ kind, item_ids: itemIds }),
    }),
  watchlistQuotes: (kind?: WatchlistKind) =>
    request<{ items: WatchlistItem[] }>(`/quotes${kind ? `?kind=${kind}` : ''}`),
  instrumentSeries: (id: number, days = 365) =>
    request<{ points: Array<{ date: string; value: number }> }>(
      `/instruments/${id}/series?days=${days}`
    ),

  alerts: () => request<{ items: AlertRule[] }>('/alerts'),
  alertHits: () => request<{ items: AlertHit[] }>('/alerts/hits'),
  createAlert: (payload: {
    instrument_id: number
    name: string
    metric: 'price' | 'change_pct'
    direction: 'above' | 'below'
    threshold: number
    channel_ids: number[]
    once?: boolean
    once_per_day: boolean
    market_hours_only: boolean
    cooldown_minutes: number
    run_now?: boolean
  }) => request<CreatedAlertRule>('/alerts', { method: 'POST', body: JSON.stringify(payload) }),
  removeAlert: (id: number) => request<{ ok: boolean }>(`/alerts/${id}`, { method: 'DELETE' }),
  setAlertEnabled: (id: number, enabled: boolean) =>
    request<AlertRule>(`/alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  updateAlert: (
    id: number,
    payload: {
      name?: string
      metric?: 'price' | 'change_pct'
      direction?: 'above' | 'below'
      threshold?: number
      channel_ids?: number[]
      enabled?: boolean
      once?: boolean
      once_per_day?: boolean
      market_hours_only?: boolean
      cooldown_minutes?: number
    }
  ) =>
    request<AlertRule>(`/alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  channels: () => request<{ items: NotifyChannel[] }>('/channels'),
  createChannel: (payload: {
    name: string
    type: 'feishu' | 'aliyun_sms'
    config: Record<string, unknown>
    enabled: boolean
  }) => request<NotifyChannel>('/channels', { method: 'POST', body: JSON.stringify(payload) }),
  updateChannel: (
    id: number,
    payload: {
      name?: string
      config?: Record<string, unknown>
      enabled?: boolean
    }
  ) =>
    request<NotifyChannel>(`/channels/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  removeChannel: (id: number) => request<{ ok: boolean }>(`/channels/${id}`, { method: 'DELETE' }),
  testChannel: (id: number) => request<{ ok: boolean }>(`/channels/${id}/test`, { method: 'POST' }),
  testChannelConfig: (payload: { type: 'feishu' | 'aliyun_sms'; config: Record<string, unknown> }) =>
    request<{ ok: boolean }>('/channels/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  settings: () => request<AppSettings>('/settings'),
  version: () => request<{ version: string; build_date: string }>('/version'),
  updateSettings: (payload: AppSettings) =>
    request<AppSettings>('/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testAICapabilities: (payload: AppSettings['ai']) =>
    request<{
      json: boolean
      tools: boolean
      stream: boolean
      vision: boolean
      ok: boolean
      code: string
      errors: Record<string, string>
    }>(
      '/settings/ai/test',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  testNewsProvider: (payload: AppSettings['news']) =>
    request<{ ok: boolean; count: number; code: string }>('/settings/news/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  portfolios: () => request<{ items: PortfolioSummary[] }>('/portfolios'),
  portfolio: (id: number) => request<PortfolioDetail>(`/portfolios/${id}`),
  portfolioSeries: (id: number, days = 365) =>
    request<{
      portfolio_id: number
      points: Array<{ date: string; value: number; daily_return: number }>
    }>(`/portfolios/${id}/series?days=${days}`),
  createPortfolio: (payload: {
    name: string
    description?: string
    scope?: string
    capital?: number | null
    instrument_ids?: number[]
  }) =>
    request<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePortfolio: (
    id: number,
    payload: {
      name?: string
      description?: string
      capital?: number | null
      report_subscribed?: boolean
    }
  ) =>
    request<PortfolioDetail>(`/portfolios/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updatePortfolioSubscription: (
    id: number,
    payload: {
      push_enabled: boolean
      channel_ids: number[]
      frequency_days: number
    }
  ) =>
    request<PortfolioSummary>(`/portfolios/${id}/subscription`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  removePortfolio: (id: number) =>
    request<{ ok: boolean }>(`/portfolios/${id}`, { method: 'DELETE' }),
  reorderPortfolios: (itemIds: number[]) =>
    request<{ items: PortfolioSummary[] }>('/portfolios/order', {
      method: 'PUT',
      body: JSON.stringify({ item_ids: itemIds }),
    }),
  addTrade: (
    id: number,
    payload: {
      instrument_id?: number
      instrument?: {
        symbol: string
        name: string
        market: string
        asset_type: string
      }
      side: 'buy' | 'sell'
      trade_date: string
      input_mode: 'amount' | 'shares'
      amount?: number | null
      quantity?: number | null
      price?: number | null
      close_position?: boolean
      note?: string
    }
  ) =>
    request<PortfolioTrade>(`/portfolios/${id}/trades`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeTrade: (id: number, tradeId: number) =>
    request<{ ok: boolean }>(`/portfolios/${id}/trades/${tradeId}`, {
      method: 'DELETE',
    }),
  rollbackTrade: (id: number, tradeId: number) =>
    request<{ ok: boolean; rolled_back_count: number; rolled_back_ids: number[] }>(
      `/portfolios/${id}/trades/${tradeId}/rollback`,
      { method: 'POST' }
    ),
  portfolioReportLatest: (id: number) =>
    request<PortfolioReport | null>(`/portfolios/${id}/report/latest`),
  portfolioReportRun: (
    id: number,
    tradeDate?: string,
    options?: { notify?: boolean }
  ) =>
    request<PortfolioReport>(`/portfolios/${id}/report/run`, {
      method: 'POST',
      body: JSON.stringify({
        ...(tradeDate ? { trade_date: tradeDate } : {}),
        ...(options?.notify ? { notify: true } : {}),
      }),
    }),
  portfolioReport: (id: number, tradeDate: string) =>
    request<PortfolioReport>(`/portfolios/${id}/report/${tradeDate}`),

  overviewAggregate: () => request<OverviewAggregate>('/overview/aggregate'),
  overviewRanking: (sort: 'return' | 'day' = 'return') =>
    request<{ items: RankingItem[] }>(`/overview/ranking?sort=${sort}`),
  overviewInsight: () => request<OverviewInsight | null>('/overview/insight'),
  overviewPulse: (limit = 5, refresh = false) =>
    request<MarketPulsePayload>(
      `/overview/pulse?limit=${limit}${refresh ? '&refresh=1' : ''}`
    ),
  watchlistMovers: (limit = 4) =>
    request<{ items: WatchlistMover[] }>(`/watchlist/movers?limit=${limit}`),

  inbox: (unreadOnly = false) =>
    request<{ items: InboxMessage[]; unread_count: number }>(
      `/inbox${unreadOnly ? '?unread=1' : ''}`
    ),
  markRead: (id: number) =>
    request<{ ok: boolean }>(`/inbox/${id}/read`, { method: 'POST' }),
  markAllRead: () =>
    request<{ ok: boolean; updated: number }>('/inbox/read-all', {
      method: 'POST',
    }),
  deleteMessages: (ids: number[]) =>
    request<{ ok: boolean; deleted: number }>('/inbox/delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  exportTransfer: async (payload: {
    modules: TransferModule[]
    include_credentials: boolean
    password: string
  }) => {
    const response = await fetch('/api/transfer/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw new Error(await errorMessage(response))
    return response.blob()
  },

  importTransfer: async (
    file: File,
    password: string,
    modules: TransferModule[]
  ) => {
    const form = new FormData()
    form.append('file', file)
    form.append('password', password)
    form.append('modules', JSON.stringify(modules))
    const response = await fetch('/api/transfer/import', {
      method: 'POST',
      body: form,
    })
    if (!response.ok) throw new Error(await errorMessage(response))
    return response.json() as Promise<{ ok: boolean; modules: string[] }>
  },
}

