import type {
  AIChatMessage,
  AIChatSession,
  AIChatSessionDetail,
  AIDecisionReport,
  AIReportRecord,
  AISseEvent,
  AlertRule,
  AppSettings,
  AssetGroup,
  GroupMember,
  GroupPoint,
  Holding,
  InboxMessage,
  Instrument,
  NotifyChannel,
  OverviewAggregate,
  OverviewInsight,
  PortfolioDetail,
  PortfolioPosition,
  PortfolioReport,
  PortfolioScope,
  PortfolioSummary,
  PortfolioTrade,
  Quote,
  RankingItem,
  RecognizedInstrument,
  WatchlistItem,
  WatchlistKind,
  WatchlistMover,
} from './types'
import {
  SGE_AU9999_SECID,
  SGE_AU9999_SYMBOL,
  isGoldInstrument,
  searchGoldCatalog,
} from './mobileGold'
import { formatDateTime, freshnessLabelKey, instrumentScope } from './lib'
import {
  AMOUNT_CENT_TOLERANCE,
  PORTFOLIO_CURRENCY,
  QTY_EPSILON,
  buildReportPayload,
  computeMetrics,
  portfolioScopeOf,
  positiveStreak,
  positionsFromTrades,
  round,
  seriesFromPrices,
  singlePortfolioScope,
  type TradeLike,
} from './mobilePortfolio'
import i18n from './i18n'
import {
  analyzePortfolioReport,
  buildFeishuReportCard,
  buildStructuredReport,
  clampNewPositionWeights,
  parseReportNarrative,
  renderPortfolioReport,
  reportNarrativeMessages,
  reportNarrativeRepairMessages,
  type FeishuInteractiveCard,
  type NewPositionSuggestion,
  type PreviousReportSnapshot,
  type ReportAnalysis,
  type ReportNarrative,
} from './portfolioReport'
import {
  fetchMarketPulse,
  fetchPortfolioIntel,
  testMobileNewsProvider,
  type PortfolioIntelBundle,
  type PulseTarget,
} from './mobileIntel'
import {
  CHAT_TOOLS,
  computeTrendSummary,
  runMobileChatAgent,
  trimChatHistory,
} from './mobileAiAgent'
import {
  NativeAiError,
  cancelNativeRequest,
  nativeAiStream,
  nativeBridge,
  nativeHttpRequest,
  type NativeAiOptions,
} from './native'

const LOCAL_NOTIFICATION_CHANNEL_ID = 1
const CJK_FUND = '\u57fa\u91d1'
const CJK_SHANGHAI = '\u6caa'
const CJK_SHENZHEN = '\u6df1'
const CJK_BEIJING = '\u5317'
const CJK_HONG_KONG = '\u6e2f'
const CJK_UNITED_STATES = '\u7f8e'
let cachedState: MobileState | null = null
let cachedPulse: {
  key: string
  fetchedAt: number
  payload: import('./types').MarketPulsePayload
} | null = null
const PULSE_CACHE_TTL_MS = 5 * 60 * 1000

interface StoredInstrument extends Instrument {
  id: number
  created_at: string
}

interface StoredWatchlist {
  id: number
  instrument_id: number
  kind: WatchlistKind
  sort_order: number
}

interface StoredGroup {
  id: number
  name: string
  description: string
  sort_order: number
  member_ids: Array<{ instrument_id: number; weight: number }>
  updated_at: string
}

interface StoredHolding {
  id: number
  instrument_id: number
  quantity: number
  average_cost: number
  note: string
  updated_at: string
}

interface StoredAlert {
  id: number
  instrument_id: number
  name: string
  metric: 'price' | 'change_pct'
  direction: 'above' | 'below'
  threshold: number
  channel_ids: number[]
  enabled: boolean
  once: boolean
  once_per_day: boolean
  market_hours_only: boolean
  cooldown_minutes: number
  last_triggered_at: string | null
  created_at: string
  updated_at: string
}

interface StoredHit {
  id: number
  rule_id: number
  instrument_id: number
  triggered_at: string
  observed_value: number
  snapshot: Quote | null
}

interface StoredSession {
  id: string
  title: string
  active_instrument_id: number | null
  active_portfolio_id?: number | null
  created_at: string
  updated_at: string
  messages: AIChatMessage[]
}

interface StoredPortfolio {
  id: number
  name: string
  description: string
  scope: PortfolioScope
  currency: string
  capital: number | null
  report_subscribed: boolean
  report_push_enabled: boolean
  report_push_channel_ids: number[]
  report_push_frequency_days: number
  report_last_pushed_on: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

interface StoredPortfolioTrade {
  id: number
  portfolio_id: number
  instrument_id: number
  side: 'buy' | 'sell'
  trade_date: string
  input_mode: 'amount' | 'shares'
  quantity: number
  amount: number
  price: number
  note: string
  priced_at: string
  created_at: string
}

interface StoredPortfolioReport {
  id: number
  portfolio_id: number
  trade_date: string
  status: 'success' | 'failed'
  content_markdown: string
  model_label: string
  error: string
  payload: PortfolioReport['payload']
  generated_at: string
  notified_at: string | null
}

interface StoredInboxMessage {
  id: number
  kind: 'report' | 'diagnosis' | 'alert' | 'system'
  title: string
  summary: string
  body: string
  ref_kind: string
  ref_id: number | null
  read_at: string | null
  created_at: string
  report_payload?: PortfolioReport['payload']
}

interface MobileState {
  version: 1
  instruments: StoredInstrument[]
  watchlist: StoredWatchlist[]
  groups: StoredGroup[]
  holdings: StoredHolding[]
  alerts: StoredAlert[]
  alert_hits: StoredHit[]
  channels: NotifyChannel[]
  portfolios: StoredPortfolio[]
  portfolio_trades: StoredPortfolioTrade[]
  portfolio_reports: StoredPortfolioReport[]
  inbox: StoredInboxMessage[]
  settings: AppSettings
  quotes: Record<string, Quote>
  series: Record<string, Array<{ date: string; value: number }>>
  reviews: unknown[]
  reports: AIReportRecord[]
  sessions: StoredSession[]
  next_ids: Record<string, number>
}

const defaultSettings: AppSettings = {
  language: 'zh-CN',
  ai: { base_url: 'https://api.openai.com/v1', api_key: '', model: '', vision_model: '' },
  news: { enabled: true, provider: 'eastmoney', api_key: '' },
}

function emptyState(): MobileState {
  return {
    version: 1,
    instruments: [],
    watchlist: [],
    groups: [],
    holdings: [],
    alerts: [],
    alert_hits: [],
    channels: [
      {
        id: LOCAL_NOTIFICATION_CHANNEL_ID,
        name: 'Device notifications',
        type: 'local',
        config: {},
        enabled: true,
      },
    ],
    portfolios: [],
    portfolio_trades: [],
    portfolio_reports: [],
    inbox: [],
    settings: defaultSettings,
    quotes: {},
    series: {},
    reviews: [],
    reports: [],
    sessions: [],
    next_ids: {},
  }
}

function readState(): MobileState {
  const bridge = nativeBridge()
  if (!bridge) throw new Error('native_bridge_unavailable')
  if (cachedState) return cachedState
  const raw = bridge.readState()
  if (!raw) {
    cachedState = emptyState()
    return cachedState
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MobileState>
    const fallback = emptyState()
    const channels = parsed.channels?.length ? parsed.channels : fallback.channels
    if (!channels.some((channel) => channel.type === 'local')) {
      channels.push({ ...fallback.channels[0] })
    }
    const alerts = (parsed.alerts ?? []).map((rule) => ({
      ...rule,
      once: rule.once ?? false,
    }))
    cachedState = {
      ...fallback,
      ...parsed,
      alerts,
      settings: {
        ...fallback.settings,
        ...(parsed.settings ?? {}),
        ai: { ...fallback.settings.ai, ...(parsed.settings?.ai ?? {}) },
        news: { ...fallback.settings.news, ...(parsed.settings?.news ?? {}) },
      },
      channels,
      quotes: parsed.quotes ?? {},
      series: parsed.series ?? {},
      next_ids: parsed.next_ids ?? {},
    }
  } catch {
    cachedState = emptyState()
  }
  return cachedState
}

function saveState(state: MobileState) {
  const bridge = nativeBridge()
  if (!bridge) throw new Error('native_bridge_unavailable')
  cachedState = state
  bridge.writeState(JSON.stringify(state))
}

export function initializeMobileRuntime() {
  const state = readState()
  const bridge = nativeBridge()
  bridge?.scheduleAlerts(
    state.alerts.some((rule) => rule.enabled),
    15
  )
  const wantsLocal =
    state.alerts.some(
      (rule) =>
        rule.enabled && rule.channel_ids.includes(LOCAL_NOTIFICATION_CHANNEL_ID)
    ) ||
    state.portfolios.some(
      (portfolio) =>
        portfolio.report_subscribed &&
        portfolio.report_push_enabled &&
        portfolio.report_push_channel_ids.includes(LOCAL_NOTIFICATION_CHANNEL_ID)
    )
  if (wantsLocal) bridge?.requestNotificationPermission()
}

export function reloadMobileState() {
  cachedState = null
}

function nextId(state: MobileState, table: string) {
  const rows = (state as unknown as Record<string, unknown>)[table]
  const ids = Array.isArray(rows)
    ? (rows as Array<{ id?: number | string }>).map((item) =>
        typeof item.id === 'number' ? item.id : 0
      )
    : []
  const current = Math.max(state.next_ids[table] ?? 0, ...ids, 0)
  const next = current + 1
  state.next_ids[table] = next
  return next
}

function instrumentKey(instrument: Pick<Instrument, 'symbol' | 'market' | 'asset_type'>) {
  return `${instrument.market}:${instrument.symbol}:${instrument.asset_type}`
}

function findInstrument(state: MobileState, id: number) {
  return state.instruments.find((item) => item.id === id)
}

function normalizeInstrument(state: MobileState, input: Instrument): StoredInstrument {
  const key = instrumentKey(input)
  const existing = state.instruments.find((item) => instrumentKey(item) === key)
  if (existing) {
    existing.name = input.name || existing.name
    existing.quote_id = input.quote_id || existing.quote_id
    return existing
  }
  const stored: StoredInstrument = {
    ...input,
    id: nextId(state, 'instruments'),
    created_at: new Date().toISOString(),
  }
  state.instruments.push(stored)
  return stored
}

function instrumentPublic(item: StoredInstrument): Instrument {
  return {
    id: item.id,
    instrument_id: item.id,
    symbol: item.symbol,
    name: item.name,
    market: item.market,
    asset_type: item.asset_type,
    currency: item.currency,
    quote_mode: item.quote_mode,
    quote_id: item.quote_id,
  }
}

async function httpJson<T>(
  url: string,
  headers: Record<string, string> = {}
): Promise<T> {
  const response = await nativeHttpRequest('GET', url, {
    'User-Agent': 'Mozilla/5.0 CrazyGame Android',
    ...headers,
  })
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`market_http_${response.status}`)
  }
  return JSON.parse(response.body) as T
}

function normalizeSearchSymbol(raw: string, market: string) {
  let code = raw.trim().toUpperCase()
  for (const prefix of ['SH', 'SZ', 'BJ', 'US', 'HK']) {
    if (code.startsWith(prefix)) {
      code = code.slice(prefix.length)
      break
    }
  }
  if (code.includes('.')) code = code.split('.', 1)[0]
  if (market === 'HK') code = code.padStart(5, '0')
  if (market === 'FUND') code = code.padStart(6, '0')
  return code
}

function classifySearchItem(row: Record<string, unknown>): Instrument | null {
  const classify = String(row.Classify ?? '').trim()
  const securityType = String(row.SecurityTypeName ?? '').trim()
  const marketType = String(row.MarketType ?? '').trim()
  const quoteId = String(row.QuoteID ?? '').trim()
  const rawCode = String(row.Code ?? '').trim()
  if (!rawCode) return null
  const listedFund =
    /^\d{6}$/.test(rawCode) &&
    ['5', '15', '16', '18'].some((prefix) => rawCode.startsWith(prefix))
  if (
    classify === 'Fund' ||
    classify === 'ETF' ||
    classify === 'OTCFUND' ||
    securityType.includes(CJK_FUND)
  ) {
    if (classify === 'ETF' || securityType.toUpperCase().includes('ETF') || listedFund) {
      return {
        symbol: normalizeSearchSymbol(rawCode, 'CN'),
        name: String(row.Name ?? rawCode),
        market: 'CN',
        asset_type: 'listed_etf',
        currency: 'CNY',
        quote_mode: 'realtime',
        quote_id: quoteId || undefined,
      }
    }
    return {
      symbol: normalizeSearchSymbol(rawCode, 'FUND'),
      name: String(row.Name ?? rawCode),
      market: 'FUND',
      asset_type: 'open_end_fund',
      currency: 'CNY',
      quote_mode: 'estimated',
      quote_id: quoteId || undefined,
    }
  }
  if (
    classify === 'AStock' ||
    classify === 'BJStock' ||
    [CJK_SHANGHAI, CJK_SHENZHEN, CJK_BEIJING].some((marker) =>
      securityType.includes(marker)
    )
  ) {
    return {
      symbol: normalizeSearchSymbol(rawCode, 'CN'),
      name: String(row.Name ?? rawCode),
      market: 'CN',
      asset_type: 'stock',
      currency: 'CNY',
      quote_mode: 'realtime',
      quote_id: quoteId || undefined,
    }
  }
  if (classify === 'HKStock' || securityType.includes(CJK_HONG_KONG)) {
    return {
      symbol: normalizeSearchSymbol(rawCode, 'HK'),
      name: String(row.Name ?? rawCode),
      market: 'HK',
      asset_type: 'stock',
      currency: 'HKD',
      quote_mode: 'realtime',
      quote_id: quoteId || undefined,
    }
  }
  if (classify === 'UsStock' || securityType.includes(CJK_UNITED_STATES)) {
    return {
      symbol: normalizeSearchSymbol(rawCode, 'US'),
      name: String(row.Name ?? rawCode),
      market: 'US',
      asset_type: 'stock',
      currency: 'USD',
      quote_mode: 'realtime',
      quote_id: quoteId || undefined,
    }
  }
  if (marketType === '1' || marketType === '2') {
    return null
  }
  return null
}

async function searchInstruments(query: string, market = '', assetType = '') {
  const seen = new Set<string>()
  const output: Instrument[] = []
  const goldMatches = searchGoldCatalog(query, market, assetType)
  for (const item of goldMatches) {
    const key = instrumentKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    output.push(item)
  }
  if (market === 'GOLD' || assetType === 'gold') {
    return output.slice(0, 20)
  }
  const params = new URLSearchParams({
    input: query,
    type: '14',
    count: '80',
  })
  let rows: Array<Record<string, unknown>> = []
  try {
    const payload = await httpJson<{
      QuotationCodeTable?: { Data?: Array<Record<string, unknown>> }
    }>(`https://searchapi.eastmoney.com/api/suggest/get?${params}`)
    rows = payload.QuotationCodeTable?.Data ?? []
  } catch (error) {
    if (output.length) return output.slice(0, 20)
    throw error
  }
  for (const row of rows) {
    const item = classifySearchItem(row)
    if (!item) continue
    if (market && item.market !== market) continue
    if (assetType && item.asset_type !== assetType) continue
    const key = instrumentKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    output.push(item)
    if (output.length >= 20) break
  }
  return output
}

function tencentSymbol(item: StoredInstrument) {
  if (item.market === 'HK') return `hk${item.symbol}`
  if (item.market === 'US') return `us${item.symbol}`
  if (item.market === 'CN') {
    if (/^[5689]/.test(item.symbol)) return `sh${item.symbol}`
    if (/^[48]/.test(item.symbol)) return `bj${item.symbol}`
    return `sz${item.symbol}`
  }
  return ''
}

async function fetchListedQuotes(items: StoredInstrument[]): Promise<Record<string, Quote>> {
  const listed = items.filter((item) => item.market !== 'FUND' && !isGoldInstrument(item))
  const symbols = [...new Set(listed.map(tencentSymbol).filter(Boolean))]
  if (!symbols.length) return {}
  const response = await nativeHttpRequest(
    'GET',
    `https://qt.gtimg.cn/q=${symbols.join(',')}`,
    { Referer: 'https://gu.qq.com/' }
  )
  if (response.status < 200 || response.status >= 300) return {}
  const output: Record<string, Quote> = {}
  for (const line of response.body.split(';')) {
    if (!line.includes('="')) continue
    const value = line.split('="', 2)[1]?.replace(/";?\s*$/, '')
    const parts = value?.split('~') ?? []
    if (parts.length < 35) continue
    const symbol = String(parts[2] ?? '').split('.')[0]
    const item = listed.find((candidate) => candidate.symbol === symbol)
    if (!item) continue
    output[instrumentKey(item)] = {
      symbol: item.symbol,
      name: parts[1] || item.name,
      market: item.market,
      current_price: numberOrNull(parts[3]),
      change_pct: numberOrNull(parts[32]),
      previous_close: numberOrNull(parts[4]),
      as_of: new Date().toISOString(),
      source: 'tencent',
      freshness: 'live',
    }
  }
  return output
}

async function fetchEastmoneyQuote(item: StoredInstrument): Promise<Quote | null> {
  const secid = item.quote_id || deriveEastmoneySecid(item)
  if (!secid) return null
  const fields =
    'f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f116,f117,f168,f169,f170'
  const payload = await httpJson<{
    data?: Record<string, number | string | null>
  }>(
    `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(secid)}&fields=${fields}`,
    { Referer: 'https://quote.eastmoney.com/' }
  )
  const data = payload.data
  if (!data || data.f43 == null) return null
  const decimals = numberOrNull(data.f59) ?? 2
  return {
    symbol: String(data.f57 ?? item.symbol),
    name: String(data.f58 ?? item.name),
    market: item.market,
    current_price: scaled(data.f43, decimals),
    previous_close: scaled(data.f60, decimals),
    change_pct: percent(data.f170),
    as_of: new Date().toISOString(),
    source: 'eastmoney',
    freshness: 'live',
  }
}

async function fetchFundQuote(item: StoredInstrument): Promise<Quote | null> {
  const response = await nativeHttpRequest(
    'GET',
    `https://fundgz.1234567.com.cn/js/${item.symbol}.js`,
    { Referer: 'https://fund.eastmoney.com/' }
  )
  const match = response.body.match(/jsonpgz\((.*)\)\s*;?/)
  if (!match) return null
  const data = JSON.parse(match[1]) as Record<string, string>
  const current = numberOrNull(data.gsz)
  const previous = numberOrNull(data.dwjz)
  return {
    symbol: item.symbol,
    name: data.name || item.name,
    market: 'FUND',
    current_price: current ?? previous,
    previous_close: previous,
    change_pct: numberOrNull(data.gszzl),
    as_of: data.gztime || data.jzrq || new Date().toISOString(),
    source: 'eastmoney_fund',
    freshness: current != null ? 'estimated' : 'official_nav',
  }
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || value === '-') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function scaled(value: unknown, decimals: number) {
  const parsed = numberOrNull(value)
  return parsed === null ? null : parsed / 10 ** decimals
}

function percent(value: unknown) {
  const parsed = numberOrNull(value)
  return parsed === null ? null : parsed / 100
}

async function fetchGoldBenchmarkQuote(): Promise<{
  current_price: number | null
  previous_close: number | null
  change_pct: number | null
  as_of: string
} | null> {
  const fields = 'f43,f44,f45,f46,f57,f58,f59,f60,f169,f170'
  const payload = await httpJson<{
    data?: Record<string, number | string | null>
  }>(
    `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(SGE_AU9999_SECID)}&fields=${fields}`,
    { Referer: 'https://quote.eastmoney.com/' }
  )
  const data = payload.data
  if (!data || data.f43 == null) return null
  const decimals = numberOrNull(data.f59) ?? 2
  const currentPrice = scaled(data.f43, decimals)
  if (currentPrice === null) return null
  return {
    current_price: currentPrice,
    previous_close: scaled(data.f60, decimals),
    change_pct: percent(data.f170),
    as_of: new Date().toISOString(),
  }
}

function deriveEastmoneySecid(item: StoredInstrument) {
  if (isGoldInstrument(item)) return item.quote_id || SGE_AU9999_SECID
  if (item.quote_id) return item.quote_id
  if (item.market === 'HK') return `116.${item.symbol}`
  if (item.market === 'US') return `105.${item.symbol}`
  if (item.market === 'CN') {
    return `${/^[5689]/.test(item.symbol) ? '1' : '0'}.${item.symbol}`
  }
  return ''
}

async function quotesFor(state: MobileState, items: StoredInstrument[]) {
  const wanted = new Map(items.map((item) => [instrumentKey(item), item]))
  let fetched: Record<string, Quote> = {}
  try {
    fetched = await fetchListedQuotes(items)
  } catch {
    fetched = {}
  }
  const goldItems = items.filter((item) => isGoldInstrument(item))
  if (goldItems.length) {
    try {
      const benchmark = await fetchGoldBenchmarkQuote()
      if (benchmark) {
        for (const item of goldItems) {
          fetched[instrumentKey(item)] = {
            symbol: item.symbol,
            name: item.name,
            market: 'GOLD',
            current_price: benchmark.current_price,
            previous_close: benchmark.previous_close,
            change_pct: benchmark.change_pct,
            as_of: benchmark.as_of,
            source: 'sge_au9999',
            freshness: item.symbol === SGE_AU9999_SYMBOL ? 'live' : 'reference',
          }
        }
      }
    } catch {
      // Fall back to the last cached value below.
    }
  }
  for (const item of items) {
    const key = instrumentKey(item)
    if (fetched[key] || isGoldInstrument(item)) continue
    try {
      const quote =
        item.market === 'FUND'
          ? await fetchFundQuote(item)
          : await fetchEastmoneyQuote(item)
      if (quote) fetched[key] = quote
    } catch {
      // Fall back to the last cached value below.
    }
  }
  const output: Record<string, Quote> = {}
  for (const key of wanted.keys()) {
    const quote = fetched[key] ?? state.quotes[key]
    if (!quote) continue
    const next = fetched[key]
      ? quote
      : { ...quote, freshness: 'stale' as const }
    output[key] = next
    state.quotes[key] = next
  }
  return output
}

async function seriesFor(
  state: MobileState,
  item: StoredInstrument,
  days: number
): Promise<Array<{ date: string; value: number }>> {
  const isGold = isGoldInstrument(item)
  const cacheKey = `${instrumentKey(item)}:${days}`
  const goldSharedKey = `GOLD:${SGE_AU9999_SYMBOL}:gold:${days}`
  if (state.series[cacheKey]?.length) return state.series[cacheKey]
  if (isGold && state.series[goldSharedKey]?.length) {
    state.series[cacheKey] = state.series[goldSharedKey]
    return state.series[cacheKey]
  }
  try {
    let points: Array<{ date: string; value: number }> = []
    if (item.market === 'FUND') {
      const payload = await httpJson<{
        Data?: {
          LSJZList?: Array<{ FSRQ?: string; DWJZ?: string }>
        }
      }>(
        `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${item.symbol}&pageIndex=1&pageSize=${days}`,
        { Referer: `https://fundf10.eastmoney.com/jjjz_${item.symbol}.html` }
      )
      points = (payload.Data?.LSJZList ?? [])
        .map((row) => ({
          date: String(row.FSRQ ?? ''),
          value: Number(row.DWJZ),
        }))
        .filter((point) => point.date && Number.isFinite(point.value))
        .reverse()
    } else {
      const secid = deriveEastmoneySecid(item)
      const payload = await httpJson<{
        data?: { klines?: string[] }
      }>(
        `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&klt=101&fqt=1&lmt=${days}&end=20500101&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f53`,
        { Referer: 'https://quote.eastmoney.com/' }
      )
      points = (payload.data?.klines ?? [])
        .map((row) => row.split(','))
        .map(([date, close]) => ({ date, value: Number(close) }))
        .filter((point) => point.date && Number.isFinite(point.value))
    }
    if (points.length) {
      state.series[cacheKey] = points
      if (isGold) state.series[goldSharedKey] = points
    }
    return points
  } catch {
    return state.series[cacheKey] ?? (isGold ? state.series[goldSharedKey] ?? [] : [])
  }
}

interface MarketCache {
  quotes: Map<string, Quote>
  histories: Map<string, Array<{ date: string; value: number }>>
}

function newMarketCache(): MarketCache {
  return { quotes: new Map(), histories: new Map() }
}

async function cacheQuotes(
  state: MobileState,
  instruments: StoredInstrument[],
  cache: MarketCache
): Promise<Map<number, Quote>> {
  const missing = instruments.filter((item) => !cache.quotes.has(instrumentKey(item)))
  if (missing.length) {
    const fetched = await quotesFor(state, missing)
    for (const [key, quote] of Object.entries(fetched)) cache.quotes.set(key, quote)
  }
  const byId = new Map<number, Quote>()
  for (const instrument of instruments) {
    const quote = cache.quotes.get(instrumentKey(instrument))
    if (quote) byId.set(instrument.id, quote)
  }
  return byId
}

async function cacheHistory(
  state: MobileState,
  instrument: StoredInstrument,
  days: number,
  cache: MarketCache
): Promise<Array<{ date: string; value: number }>> {
  const key = `${instrumentKey(instrument)}:${days}`
  const cached = cache.histories.get(key)
  if (cached) return cached
  const points = await seriesFor(state, instrument, days)
  cache.histories.set(key, points)
  return points
}

function portfolioRows(state: MobileState, portfolioId: number): StoredPortfolioTrade[] {
  return state.portfolio_trades
    .filter((row) => row.portfolio_id === portfolioId)
    .sort((a, b) => {
      const byDate = a.trade_date.localeCompare(b.trade_date)
      return byDate !== 0 ? byDate : a.id - b.id
    })
}

function tradeLike(row: StoredPortfolioTrade): TradeLike {
  return {
    id: row.id,
    instrument_id: row.instrument_id,
    side: row.side,
    trade_date: row.trade_date,
    quantity: row.quantity,
    amount: row.amount,
    price: row.price,
  }
}

function portfolioInstruments(
  state: MobileState,
  rows: StoredPortfolioTrade[]
): StoredInstrument[] {
  const seen = new Set<number>()
  const items: StoredInstrument[] = []
  for (const row of rows) {
    if (seen.has(row.instrument_id)) continue
    seen.add(row.instrument_id)
    const instrument = findInstrument(state, row.instrument_id)
    if (instrument) items.push(instrument)
  }
  return items
}

async function portfolioPrices(
  state: MobileState,
  instruments: StoredInstrument[],
  days: number,
  cache: MarketCache
): Promise<Map<number, Map<string, number>>> {
  const entries = await Promise.all(
    instruments.map(async (instrument) => {
      const points = await cacheHistory(state, instrument, days, cache)
      return [
        instrument.id,
        new Map(
          points
            .filter((point) => Number.isFinite(point.value) && point.value > 0)
            .map((point) => [point.date, point.value])
        ),
      ] as const
    })
  )
  return new Map(entries)
}

async function portfolioSeriesPoints(
  state: MobileState,
  portfolio: StoredPortfolio,
  days: number,
  cache: MarketCache
) {
  const rows = portfolioRows(state, portfolio.id)
  const trades = rows.map(tradeLike)
  if (!trades.length) return []
  const prices = await portfolioPrices(
    state,
    portfolioInstruments(state, rows),
    days,
    cache
  )
  return seriesFromPrices(trades, prices, portfolio.capital)
}

function subscriptionView(portfolio: StoredPortfolio) {
  return {
    in_app: true,
    push_enabled: portfolio.report_push_enabled,
    channel_ids: portfolio.report_push_channel_ids,
    frequency_days: portfolio.report_push_frequency_days,
    last_pushed_on: portfolio.report_last_pushed_on,
    report_time: '16:30',
  }
}

async function portfolioSummary(
  state: MobileState,
  portfolio: StoredPortfolio,
  cache: MarketCache,
  includeStreak = true
): Promise<PortfolioSummary> {
  const rows = portfolioRows(state, portfolio.id)
  const trades = rows.map(tradeLike)
  const instruments = portfolioInstruments(state, rows)
  const quotes = await cacheQuotes(state, instruments, cache)
  const metrics = computeMetrics(trades, quotes, portfolio.capital)
  const streak = includeStreak
    ? positiveStreak(await portfolioSeriesPoints(state, portfolio, 60, cache))
    : 0
  return {
    id: portfolio.id,
    name: portfolio.name,
    description: portfolio.description,
    scope: portfolio.scope,
    currency: portfolio.currency,
    capital: portfolio.capital,
    report_subscribed: portfolio.report_subscribed,
    subscription: subscriptionView(portfolio),
    created_at: portfolio.created_at,
    ...metrics,
    streak,
  }
}

async function portfolioDetailData(
  state: MobileState,
  portfolio: StoredPortfolio,
  cache: MarketCache
): Promise<PortfolioDetail> {
  const summary = await portfolioSummary(state, portfolio, cache)
  const rows = portfolioRows(state, portfolio.id)
  const trades = rows.map(tradeLike)
  const positions = positionsFromTrades(trades)
  const instruments = portfolioInstruments(state, rows)
  const instrumentById = new Map(instruments.map((item) => [item.id, item]))
  const quotes = await cacheQuotes(state, instruments, cache)
  const totalValue = summary.market_value || 0
  const items: PortfolioPosition[] = []
  for (const position of positions.values()) {
    if (position.quantity <= 0) continue
    const instrument = instrumentById.get(position.instrument_id)
    if (!instrument) continue
    const quote = quotes.get(instrument.id) ?? null
    const currentPrice = quote?.current_price ?? null
    const value = currentPrice === null ? null : position.quantity * currentPrice
    items.push({
      instrument_id: instrument.id,
      symbol: instrument.symbol,
      name: instrument.name,
      market: instrument.market,
      asset_type: instrument.asset_type,
      quantity: round(position.quantity, 6),
      average_cost: round(
        position.quantity > 0 ? position.cost_basis / position.quantity : 0,
        6
      ),
      current_price: currentPrice,
      market_value: value === null ? null : round(value, 2),
      unrealized_pnl:
        value === null ? null : round(value - position.cost_basis, 2),
      weight: value !== null && totalValue > 0 ? round(value / totalValue, 4) : null,
      quote,
    })
  }
  items.sort((a, b) => (b.market_value ?? 0) - (a.market_value ?? 0))
  const tradesView: PortfolioTrade[] = [...rows]
    .sort((a, b) => {
      const byDate = b.trade_date.localeCompare(a.trade_date)
      return byDate !== 0 ? byDate : b.id - a.id
    })
    .map((row) => {
      const instrument = findInstrument(state, row.instrument_id)
      return {
        id: row.id,
        instrument_id: row.instrument_id,
        name: instrument?.name ?? '',
        symbol: instrument?.symbol ?? '',
        asset_type: instrument?.asset_type,
        side: row.side,
        trade_date: row.trade_date,
        input_mode: row.input_mode,
        quantity: round(row.quantity, 6),
        amount: round(row.amount, 2),
        price: row.price,
        note: row.note,
        priced_at: row.priced_at,
      }
    })
  return { ...summary, positions: items, trades: tradesView }
}

function portfolioReportView(row: StoredPortfolioReport): PortfolioReport {
  return {
    id: row.id,
    portfolio_id: row.portfolio_id,
    trade_date: row.trade_date,
    status: row.status,
    content_markdown: row.content_markdown,
    model_label: row.model_label,
    error: row.error,
    generated_at: row.generated_at,
    payload: row.payload,
  }
}

function reportInboxTitle(portfolio: StoredPortfolio, tradeDate: string) {
  return i18n.t('mobile.report.inboxTitle', {
    name: portfolio.name,
    date: tradeDate,
  })
}

function reportInboxSummary(
  payload: PortfolioReport['payload'],
  analysis: ReportAnalysis
) {
  return i18n.t('mobile.report.inboxSummary', {
    pnl: signed(payload.day_pnl),
    pct: signed(payload.day_pnl_pct),
    streak: payload.streak,
    score: analysis.health_score,
  })
}

function signed(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`
}

async function validateReportPositions(
  suggestions: NewPositionSuggestion[],
  scope: PortfolioScope
): Promise<NewPositionSuggestion[]> {
  const market = scope === 'fund_open_end' ? 'FUND' : scope.toUpperCase()
  const assetType = scope === 'fund_open_end' ? 'open_end_fund' : ''
  const normalized = (value: string) => value.replace(/\s+/g, '').toLowerCase()
  const cache = new Map<string, Instrument | null>()
  const lookup = async (symbol: string, name: string) => {
    const code = symbol.replace(/^[A-Z]+:/i, '').trim()
    const key = `${code}|${name}`
    if (cache.has(key)) return cache.get(key) ?? null
    let match: Instrument | null = null
    try {
      const byCode = code ? await searchInstruments(code, market, assetType) : []
      match =
        byCode.find(
          (item) => item.symbol.toUpperCase() === code.toUpperCase()
        ) ?? null
      if (!match && name) {
        const byName = await searchInstruments(name, market, assetType)
        match =
          byName.find(
            (item) =>
              normalized(item.name) === normalized(name) ||
              normalized(item.name).includes(normalized(name)) ||
              normalized(name).includes(normalized(item.name))
          ) ?? null
      }
    } catch {
      match = null
    }
    cache.set(key, match)
    return match
  }
  const output: NewPositionSuggestion[] = []
  for (const suggestion of suggestions.slice(0, 3)) {
    const instruments: Array<{ name: string; symbol: string }> = []
    for (const item of suggestion.instruments.slice(0, 2)) {
      const match = await lookup(item.symbol, item.name)
      if (match) instruments.push({ name: match.name, symbol: match.symbol })
    }
    output.push({ ...suggestion, instruments })
  }
  return output
}

async function streamStructuredJson(
  messages: Array<Record<string, unknown>>,
  aiSettings: AppSettings['ai']
): Promise<string> {
  const invoke = async (options?: NativeAiOptions) => {
    let streamed = ''
    await nativeAiStream(
      messages,
      (event) => {
        if (event.type === 'delta' && event.content) streamed += event.content
      },
      undefined,
      aiSettings,
      false,
      options
    )
    return streamed
  }
  try {
    return await invoke({
      response_format: { type: 'json_object' },
      temperature: 0.4,
    })
  } catch (error) {
    if (
      error instanceof NativeAiError &&
      (error.status === 400 || error.status === 422 || error.code === 'ai_bad_request')
    ) {
      return invoke({ temperature: 0.4 })
    }
    throw error
  }
}

async function reportNarrative(
  portfolio: StoredPortfolio,
  payload: PortfolioReport['payload'],
  analysis: ReportAnalysis,
  language: string,
  intel?: PortfolioIntelBundle
): Promise<ReportNarrative> {
  const state = readState()
  const languageInstruction =
    language === 'en-US'
      ? 'Write every user-facing string in crisp institutional evening-memo English.'
      : i18n.t('mobile.report.languageInstruction')
  const streamed = await streamStructuredJson(
    reportNarrativeMessages(
      portfolio.name,
      payload,
      languageInstruction,
      analysis,
      intel
    ),
    state.settings.ai
  )
  let parsed = parseReportNarrative(streamed)
  if (!parsed && streamed.trim()) {
    try {
      const repaired = await streamStructuredJson(
        reportNarrativeRepairMessages(streamed, languageInstruction),
        state.settings.ai
      )
      parsed = parseReportNarrative(repaired)
    } catch {
      parsed = null
    }
  }
  if (!parsed) throw new Error('report_narrative_invalid')
  const validated = await validateReportPositions(
    parsed.new_positions,
    portfolio.scope
  )
  const positions = clampNewPositionWeights(
    validated,
    analysis.deployable_pct,
    analysis.new_position_cap_pct
  ).filter((item) => item.weight_pct > 0)
  return {
    ...parsed,
    new_positions: positions,
  }
}

function addInboxMessage(
  state: MobileState,
  message: Omit<StoredInboxMessage, 'id' | 'read_at' | 'created_at'>
): StoredInboxMessage {
  const row: StoredInboxMessage = {
    ...message,
    id: nextId(state, 'inbox'),
    read_at: null,
    created_at: new Date().toISOString(),
  }
  state.inbox.unshift(row)
  return row
}

function findReportMessage(
  state: MobileState,
  portfolioId: number,
  tradeDate: string
): StoredInboxMessage | undefined {
  return state.inbox.find(
    (item) =>
      item.kind === 'report' &&
      item.ref_kind === 'portfolio' &&
      item.ref_id === portfolioId &&
      item.title.includes(tradeDate)
  )
}

async function pushPortfolioReport(
  state: MobileState,
  portfolio: StoredPortfolio,
  tradeDate: string,
  title: string,
  summary: string,
  content: string,
  messageId: number,
  feishuCard?: FeishuInteractiveCard,
  options: { forcePush?: boolean } = {}
) {
  if (!portfolio.report_push_enabled) return
  if (!portfolio.report_push_channel_ids.length) return
  const frequency = portfolio.report_push_frequency_days
  if (!options.forcePush && frequency > 0 && portfolio.report_last_pushed_on) {
    const elapsed =
      (Date.parse(`${tradeDate}T00:00:00Z`) -
        Date.parse(`${portfolio.report_last_pushed_on}T00:00:00Z`)) /
      86_400_000
    if (elapsed < frequency) return
  }
  const bridge = nativeBridge()
  if (!bridge) return
  let delivered = false
  for (const channel of state.channels) {
    if (!portfolio.report_push_channel_ids.includes(channel.id)) continue
    if (!channel.enabled) continue
    if (channel.type === 'local') {
      bridge.notify(title, summary, String(messageId))
      delivered = true
      continue
    }
    try {
      const raw =
        channel.type === 'feishu' && feishuCard && bridge.sendFeishuCard
          ? bridge.sendFeishuCard(JSON.stringify(channel), JSON.stringify(feishuCard))
          : bridge.sendNotification(JSON.stringify(channel), title, content)
      const result = JSON.parse(raw) as { ok?: boolean }
      if (result.ok) delivered = true
    } catch {
      // A single channel failure does not block the others.
    }
  }
  if (delivered) portfolio.report_last_pushed_on = tradeDate
}

function portfolioTradeView(
  state: MobileState,
  row: StoredPortfolioTrade
): PortfolioTrade {
  const instrument = findInstrument(state, row.instrument_id)
  return {
    id: row.id,
    instrument_id: row.instrument_id,
    name: instrument?.name ?? '',
    symbol: instrument?.symbol ?? '',
    asset_type: instrument?.asset_type,
    side: row.side,
    trade_date: row.trade_date,
    input_mode: row.input_mode,
    quantity: round(row.quantity, 6),
    amount: round(row.amount, 2),
    price: row.price,
    note: row.note,
    priced_at: row.priced_at,
  }
}

async function priceForTradeDate(
  state: MobileState,
  instrument: StoredInstrument,
  tradeDate: string,
  cache: MarketCache
) {
  const points = await cacheHistory(state, instrument, 3650, cache)
  const usable = points.filter((point) => Number.isFinite(point.value) && point.value > 0)
  if (!usable.length) throw new Error('price_unavailable')
  const exact = usable.find((point) => point.date === tradeDate)
  if (exact) return { price: exact.value, pricedAt: exact.date }
  const earlier = usable.filter((point) => point.date <= tradeDate)
  if (earlier.length) {
    const point = earlier[earlier.length - 1]
    return { price: point.value, pricedAt: point.date }
  }
  const earliest = usable[0]
  return { price: earliest.value, pricedAt: earliest.date }
}

function tradeInstrumentPayload(body: Record<string, unknown>) {
  const raw = body.instrument as
    | { symbol?: unknown; name?: unknown; market?: unknown; asset_type?: unknown }
    | undefined
  if (!raw || typeof raw.symbol !== 'string' || typeof raw.market !== 'string') {
    return null
  }
  const market = raw.market as Instrument['market']
  const assetType = (raw.asset_type as Instrument['asset_type']) ?? 'stock'
  const currency =
    market === 'HK' ? 'HKD' : market === 'US' ? 'USD' : 'CNY'
  return {
    symbol: raw.symbol,
    name: typeof raw.name === 'string' && raw.name ? raw.name : raw.symbol,
    market,
    asset_type: assetType,
    currency,
    quote_mode:
      assetType === 'open_end_fund'
        ? ('nav' as const)
        : market === 'FUND'
          ? ('estimated' as const)
          : ('realtime' as const),
    quote_id:
      assetType === 'gold' || market === 'GOLD' ? SGE_AU9999_SECID : undefined,
  } satisfies Instrument
}

async function addPortfolioTrade(
  state: MobileState,
  portfolio: StoredPortfolio,
  body: Record<string, unknown>
) {
  let instrument: StoredInstrument | undefined
  if (body.instrument_id != null) {
    instrument = findInstrument(state, Number(body.instrument_id))
  } else {
    const payload = tradeInstrumentPayload(body)
    if (payload) instrument = normalizeInstrument(state, payload)
  }
  if (!instrument) throw new Error('instrument_required')

  const scope = portfolioScopeOf(instrument)
  const existing = portfolioRows(state, portfolio.id)
  if (!existing.length) {
    portfolio.scope = scope
    portfolio.currency = PORTFOLIO_CURRENCY[scope] ?? 'CNY'
  } else if (portfolio.scope !== scope) {
    throw new Error('scope_mismatch')
  }

  const tradeDate = String(body.trade_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate) || Number.isNaN(Date.parse(`${tradeDate}T00:00:00Z`))) {
    throw new Error('invalid_trade_date')
  }
  const today = new Date()
  const earliest = new Date(today)
  earliest.setFullYear(earliest.getFullYear() - 1)
  const localDate = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`
  if (tradeDate > localDate(today)) throw new Error('future_trade_date')
  if (tradeDate < localDate(earliest)) throw new Error('trade_date_too_old')
  const overridePrice =
    body.price == null || body.price === '' ? null : Number(body.price)
  if (
    overridePrice != null &&
    (!Number.isFinite(overridePrice) || overridePrice <= 0)
  ) {
    throw new Error('invalid_trade_price')
  }
  let tradePrice: number
  let pricedAt: string
  if (overridePrice != null) {
    tradePrice = overridePrice
    pricedAt = tradeDate
  } else {
    const cache = newMarketCache()
    const priced = await priceForTradeDate(state, instrument, tradeDate, cache)
    tradePrice = priced.price
    pricedAt = priced.pricedAt
  }

  const side = body.side === 'sell' ? 'sell' : 'buy'
  const inputMode = body.input_mode === 'shares' ? 'shares' : 'amount'
  const closePosition = Boolean(body.close_position) && side === 'sell'
  const amount = body.amount == null ? null : Number(body.amount)
  const quantity = body.quantity == null ? null : Number(body.quantity)

  const existingTrades = existing.map(tradeLike)
  let availableQty = 0
  if (side === 'sell') {
    const priorTrades = existingTrades.filter((item) => item.trade_date <= tradeDate)
    const priorPositions = positionsFromTrades(priorTrades)
    availableQty = priorPositions.get(instrument.id)?.quantity ?? 0
  }

  let resolvedQuantity = 0
  let resolvedAmount = 0
  if (closePosition) {
    if (availableQty <= QTY_EPSILON) throw new Error('insufficient_position')
    resolvedQuantity = availableQty
    resolvedAmount = round(resolvedQuantity * tradePrice, 2)
  } else if (inputMode === 'amount') {
    if (!amount || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('amount_required')
    }
    resolvedAmount = round(amount, 2)
    if (side === 'sell' && availableQty > QTY_EPSILON) {
      const fullValueCents = round(availableQty * tradePrice, 2)
      if (Math.abs(resolvedAmount - fullValueCents) <= AMOUNT_CENT_TOLERANCE) {
        resolvedQuantity = availableQty
        resolvedAmount = fullValueCents
      } else {
        resolvedQuantity = round(resolvedAmount / tradePrice, 6)
      }
    } else {
      resolvedQuantity = round(resolvedAmount / tradePrice, 6)
    }
  } else {
    if (!quantity || !Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('quantity_required')
    }
    if (
      side === 'sell' &&
      availableQty > QTY_EPSILON &&
      Math.abs(quantity - availableQty) <= QTY_EPSILON
    ) {
      resolvedQuantity = availableQty
    } else {
      resolvedQuantity = round(quantity, 6)
    }
    resolvedAmount = round(resolvedQuantity * tradePrice, 2)
  }

  const candidateId =
    existing.reduce((maxId, item) => Math.max(maxId, item.id), 0) + 1
  const candidate: TradeLike = {
    id: candidateId,
    instrument_id: instrument.id,
    side,
    trade_date: tradeDate,
    quantity: resolvedQuantity,
    amount: resolvedAmount,
    price: tradePrice,
  }
  try {
    positionsFromTrades([...existingTrades, candidate])
  } catch {
    throw new Error('insufficient_position')
  }

  const row: StoredPortfolioTrade = {
    id: nextId(state, 'portfolio_trades'),
    portfolio_id: portfolio.id,
    instrument_id: instrument.id,
    side,
    trade_date: tradeDate,
    input_mode: inputMode,
    quantity: resolvedQuantity,
    amount: resolvedAmount,
    price: tradePrice,
    note: String(body.note ?? ''),
    priced_at: pricedAt,
    created_at: new Date().toISOString(),
  }
  state.portfolio_trades.push(row)
  portfolio.updated_at = new Date().toISOString()
  saveState(state)
  return portfolioTradeView(state, row)
}

const REPORT_IN_FLIGHT_TTL_MS = 20 * 60 * 1000

interface InFlightReportTask {
  portfolioId: number
  tradeDate: string
  source: 'auto' | 'manual'
  startedAt: number
}

const inFlightReports = new Map<number, InFlightReportTask>()

function emitReportStatusChanged(portfolioId: number, running: boolean) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('crazygame:report-status-changed', {
        detail: { portfolioId, running },
      })
    )
  }
}

export function isPortfolioReportRunning(portfolioId: number): boolean {
  const task = inFlightReports.get(portfolioId)
  if (!task) return false
  if (Date.now() - task.startedAt > REPORT_IN_FLIGHT_TTL_MS) {
    inFlightReports.delete(portfolioId)
    emitReportStatusChanged(portfolioId, false)
    return false
  }
  return true
}

async function generatePortfolioReportInternal(
  state: MobileState,
  portfolio: StoredPortfolio,
  tradeDate: string,
  language: string,
  options: {
    force?: boolean
    persist?: boolean
    forceNotify?: boolean
    source?: 'auto' | 'manual'
  } = {}
): Promise<PortfolioReport> {
  const {
    force = false,
    persist = true,
    forceNotify = false,
    source = 'manual',
  } = options
  if (persist && !force) {
    const existing = state.portfolio_reports.find(
      (row) =>
        row.portfolio_id === portfolio.id &&
        row.trade_date === tradeDate &&
        row.status === 'success'
    )
    if (existing) return portfolioReportView(existing)
  }
  if (persist) {
    if (isPortfolioReportRunning(portfolio.id)) {
      throw new Error('report_in_progress')
    }
    inFlightReports.set(portfolio.id, {
      portfolioId: portfolio.id,
      tradeDate,
      source,
      startedAt: Date.now(),
    })
    emitReportStatusChanged(portfolio.id, true)
  }
  try {
    return await runPortfolioReportBody(
      state,
      portfolio,
      tradeDate,
      language,
      { persist, forceNotify }
    )
  } finally {
    if (persist) {
      inFlightReports.delete(portfolio.id)
      emitReportStatusChanged(portfolio.id, false)
    }
  }
}

async function runPortfolioReportBody(
  state: MobileState,
  portfolio: StoredPortfolio,
  tradeDate: string,
  language: string,
  options: { persist: boolean; forceNotify: boolean }
): Promise<PortfolioReport> {
  const { persist, forceNotify } = options
  const cache = newMarketCache()
  const detail = await portfolioDetailData(state, portfolio, cache)
  const summaries = await Promise.all(
    state.portfolios.map((item) => portfolioSummary(state, item, cache, true))
  )
  const ranked = summaries
    .filter((item) => item.total_pnl_pct !== null)
    .sort((a, b) => (b.total_pnl_pct ?? 0) - (a.total_pnl_pct ?? 0))
  const rankingPosition =
    ranked.findIndex((item) => item.id === portfolio.id) >= 0
      ? ranked.findIndex((item) => item.id === portfolio.id) + 1
      : null
  const rows = portfolioRows(state, portfolio.id)
  const histories = await portfolioPrices(
    state,
    portfolioInstruments(state, rows),
    60,
    cache
  )
  const previousRow = [...state.portfolio_reports]
    .filter(
      (row) =>
        row.portfolio_id === portfolio.id &&
        row.status === 'success' &&
        row.trade_date < tradeDate
    )
    .sort((a, b) => b.trade_date.localeCompare(a.trade_date) || b.id - a.id)[0]
  const previousReport: PreviousReportSnapshot | null = previousRow?.payload?.analysis
    ? {
        trade_date: previousRow.trade_date,
        health_score: previousRow.payload.analysis.health_score,
        position_pct: previousRow.payload.analysis.position_pct,
        holding_symbols: previousRow.payload.analysis.holdings.map((item) => item.symbol),
        prev_headline: previousRow.payload.structured?.headline,
        prev_new_industries: previousRow.payload.structured?.new_positions
          ?.map((item) => item.industry)
          .filter(Boolean),
      }
    : null

  const analysis = analyzePortfolioReport({
    currency: portfolio.currency,
    scope: portfolio.scope,
    trade_date: tradeDate,
    market_value: detail.market_value,
    total_value: detail.total_value,
    cash: detail.cash,
    day_pnl: detail.day_change,
    day_pnl_pct: detail.day_change_pct,
    total_pnl_pct: detail.total_pnl_pct,
    holdings: detail.positions.map((item) => ({
      instrument_id: item.instrument_id,
      name: item.name,
      symbol: item.symbol,
      market: item.market,
      asset_type: item.asset_type,
      quantity: item.quantity,
      average_cost: item.average_cost,
      current_price: item.current_price,
      market_value: item.market_value,
      weight: item.weight,
      change_pct: item.quote?.change_pct ?? null,
      history: [...(histories.get(item.instrument_id)?.entries() ?? [])].map(
        ([date, value]) => ({ date, value })
      ),
    })),
    trades: detail.trades.filter((trade) => trade.trade_date === tradeDate),
    previous_report: previousReport,
  })
  const payload = buildReportPayload(
    detail,
    detail.streak,
    rankingPosition,
    ranked.length,
    analysis
  )
  const translate = (key: string, params?: Record<string, string | number>) =>
    String(i18n.t(key, { ...params, lng: language }))

  let intel: PortfolioIntelBundle | undefined
  if (state.settings.news.enabled && analysis.holdings.length > 0) {
    try {
      intel = await fetchPortfolioIntel({
        holdings: analysis.holdings.map((item) => ({
          instrument_id: item.instrument_id,
          symbol: item.symbol,
          name: item.name,
          market: item.market,
          asset_type: item.asset_type,
          total_weight_pct: item.total_weight_pct,
        })),
        newsSettings: state.settings.news,
      })
    } catch {
      intel = undefined
    }
  }

  let narrative: ReportNarrative | null = null
  let modelLabel = ''
  let errorText = ''
  if (state.settings.ai.api_key.trim()) {
    try {
      narrative = await reportNarrative(
        portfolio,
        payload,
        analysis,
        language,
        intel
      )
      modelLabel = state.settings.ai.model
    } catch (error) {
      errorText = error instanceof Error ? error.message : 'ai_report_failed'
    }
  }

  const structured = buildStructuredReport({
    name: portfolio.name,
    currency: portfolio.currency,
    payload,
    analysis,
    t: translate,
    narrative,
    intel,
  })
  payload.structured = structured

  const content = renderPortfolioReport({
    name: portfolio.name,
    currency: portfolio.currency,
    payload,
    analysis,
    structured,
    t: translate,
  })
  const feishuCard = buildFeishuReportCard({
    name: portfolio.name,
    tradeDate,
    currency: portfolio.currency,
    payload,
    analysis,
    structured,
    t: translate,
  })

  if (!persist) {
    return {
      id: -1,
      portfolio_id: portfolio.id,
      trade_date: tradeDate,
      status: 'success',
      content_markdown: content,
      model_label: modelLabel,
      error: errorText,
      generated_at: new Date().toISOString(),
      payload,
    }
  }

  let row = state.portfolio_reports.find(
    (item) => item.portfolio_id === portfolio.id && item.trade_date === tradeDate
  )
  if (!row) {
    row = {
      id: nextId(state, 'portfolio_reports'),
      portfolio_id: portfolio.id,
      trade_date: tradeDate,
      status: 'success',
      content_markdown: content,
      model_label: modelLabel,
      error: errorText,
      payload,
      generated_at: new Date().toISOString(),
      notified_at: null,
    }
    state.portfolio_reports.unshift(row)
  } else {
    row.status = 'success'
    row.content_markdown = content
    row.model_label = modelLabel
    row.error = errorText
    row.payload = payload
    row.generated_at = new Date().toISOString()
  }

  const existingMessage = findReportMessage(state, portfolio.id, tradeDate)
  const title = reportInboxTitle(portfolio, tradeDate)
  const summary = reportInboxSummary(payload, analysis)
  if (forceNotify) {
    if (portfolio.report_subscribed) {
      let message: StoredInboxMessage
      if (existingMessage) {
        existingMessage.title = title
        existingMessage.summary = summary
        existingMessage.body = content
        existingMessage.report_payload = payload
        existingMessage.read_at = null
        existingMessage.created_at = new Date().toISOString()
        const idx = state.inbox.indexOf(existingMessage)
        if (idx > 0) {
          state.inbox.splice(idx, 1)
          state.inbox.unshift(existingMessage)
        }
        message = existingMessage
      } else {
        message = addInboxMessage(state, {
          kind: 'report',
          title,
          summary,
          body: content,
          ref_kind: 'portfolio',
          ref_id: portfolio.id,
          report_payload: payload,
        })
      }
      row.notified_at = new Date().toISOString()
      await pushPortfolioReport(
        state,
        portfolio,
        tradeDate,
        title,
        summary,
        content,
        message.id,
        feishuCard,
        { forcePush: true }
      )
    } else if (existingMessage) {
      existingMessage.title = title
      existingMessage.summary = summary
      existingMessage.body = content
      existingMessage.report_payload = payload
    }
  } else if (!existingMessage) {
    const message = addInboxMessage(state, {
      kind: 'report',
      title,
      summary,
      body: content,
      ref_kind: 'portfolio',
      ref_id: portfolio.id,
      report_payload: payload,
    })
    row.notified_at = new Date().toISOString()
    await pushPortfolioReport(
      state,
      portfolio,
      tradeDate,
      title,
      summary,
      content,
      message.id,
      feishuCard
    )
    if (portfolio.report_push_frequency_days === 0) {
      portfolio.report_subscribed = false
    }
  }
  saveState(state)
  return portfolioReportView(row)
}

export async function mobileCatchUpPortfolioReports() {
  const bridge = nativeBridge()
  if (!bridge) return
  const state = readState()
  const now = new Date()
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
  }).format(now)
  if (weekday === 'Sat' || weekday === 'Sun') return
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now)
  if (time < '16:30') return
  const tradeDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
  }).format(now)
  for (const portfolio of state.portfolios) {
    if (!portfolio.report_subscribed) continue
    const exists = state.portfolio_reports.some(
      (row) =>
        row.portfolio_id === portfolio.id &&
        row.trade_date === tradeDate &&
        row.status === 'success'
    )
    if (exists) continue
    if (isPortfolioReportRunning(portfolio.id)) continue
    try {
      await generatePortfolioReportInternal(
        state,
        portfolio,
        tradeDate,
        state.settings.language,
        { persist: true, source: 'auto' }
      )
    } catch {
      // Catch-up must not block the rest of the portfolios.
    }
  }
  saveState(state)
}

export async function mobilePortfolioReport(
  portfolioId: number,
  tradeDate?: string,
  sessionId?: string
): Promise<PortfolioReport & { session_id?: string }> {
  const state = readState()
  const portfolio = state.portfolios.find((item) => item.id === portfolioId)
  if (!portfolio) throw new Error('portfolio_not_found')
  const date =
    tradeDate ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(
      new Date()
    )
  const report = await generatePortfolioReportInternal(
    state,
    portfolio,
    date,
    state.settings.language,
    {
      force: true,
      persist: false,
    }
  )
  const diagnosisTitle = i18n.t('mobile.diagnosis.inboxTitle', {
    name: portfolio.name,
    date,
  })
  addInboxMessage(state, {
    kind: 'diagnosis',
    title: diagnosisTitle,
    summary: i18n.t('mobile.diagnosis.inboxSummary', {
      model: report.model_label || 'CrazyGame',
    }),
    body: report.content_markdown,
    ref_kind: 'portfolio',
    ref_id: portfolioId,
    report_payload: report.payload,
  })

  const now = new Date().toISOString()
  let session = sessionId
    ? state.sessions.find((item) => item.id === sessionId)
    : undefined
  if (!session) {
    session = {
      id: crypto.randomUUID(),
      title: diagnosisTitle.slice(0, 48),
      active_instrument_id: null,
      active_portfolio_id: portfolio.id,
      created_at: now,
      updated_at: now,
      messages: [],
    }
    state.sessions.unshift(session)
  } else {
    session.active_portfolio_id = portfolio.id
    session.active_instrument_id = null
  }
  session.messages.push({
    id: `local-${Date.now()}-diagnosis`,
    role: 'assistant',
    content: report.content_markdown,
    report_payload: report.payload,
    created_at: now,
  })
  session.updated_at = now
  saveState(state)
  return { ...report, session_id: session.id }
}


function normalizedMembers(state: MobileState, group: StoredGroup) {
  const members = group.member_ids
    .map((member) => ({
      member,
      instrument: findInstrument(state, member.instrument_id),
    }))
    .filter(
      (entry): entry is { member: { instrument_id: number; weight: number }; instrument: StoredInstrument } =>
        Boolean(entry.instrument)
    )
  const total = members.reduce((sum, entry) => sum + Math.max(0, entry.member.weight), 0)
  return members.map((entry) => ({
    ...entry,
    normalized: total > 0 ? Math.max(0, entry.member.weight) / total : 0,
  }))
}

function groupScope(state: MobileState, group: StoredGroup) {
  const scopes = new Set(
    normalizedMembers(state, group).map((entry) => instrumentScope(entry.instrument))
  )
  return scopes.size === 1 ? [...scopes][0] : 'mixed'
}

async function groupDict(state: MobileState, group: StoredGroup): Promise<AssetGroup> {
  const entries = normalizedMembers(state, group)
  const quotes = await quotesFor(state, entries.map((entry) => entry.instrument))
  let availableWeight = 0
  let weightedChange = 0
  const members: GroupMember[] = entries.map((entry) => {
    const quote = quotes[instrumentKey(entry.instrument)]
    if (quote?.change_pct != null) {
      availableWeight += entry.normalized
      weightedChange += entry.normalized * quote.change_pct
    }
    return {
      ...instrumentPublic(entry.instrument),
      instrument_id: entry.instrument.id,
      weight: entry.member.weight,
      normalized_weight: entry.normalized,
    }
  })
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    scope: groupScope(state, group) as AssetGroup['scope'],
    members,
    day_change_pct: availableWeight > 0 ? weightedChange / availableWeight : null,
    coverage: availableWeight,
  }
}

function requestBody(init: RequestInit): Record<string, unknown> {
  if (!init.body) return {}
  if (typeof init.body !== 'string') throw new Error('unsupported_native_body')
  return JSON.parse(init.body) as Record<string, unknown>
}

function watchlistItem(
  item: StoredWatchlist,
  instrument: StoredInstrument,
  quote?: Quote
): WatchlistItem {
  return {
    ...instrumentPublic(instrument),
    id: item.id,
    instrument_id: instrument.id,
    kind: item.kind,
    sort_order: item.sort_order,
    quote: quote ?? null,
  }
}

function holdingItem(
  item: StoredHolding,
  instrument: StoredInstrument,
  quote?: Quote
): Holding {
  const currentPrice = quote?.current_price ?? null
  const marketValue = currentPrice === null ? null : currentPrice * item.quantity
  return {
    ...instrumentPublic(instrument),
    id: item.id,
    instrument_id: instrument.id,
    quantity: item.quantity,
    average_cost: item.average_cost,
    note: item.note,
    current_price: currentPrice,
    market_value: marketValue,
    unrealized_pnl:
      marketValue === null ? null : marketValue - item.average_cost * item.quantity,
    quote: quote ?? null,
  }
}

function alertItem(
  item: StoredAlert,
  instrument: StoredInstrument,
  quote?: Quote
): AlertRule {
  return {
    ...instrumentPublic(instrument),
    id: item.id,
    instrument_id: instrument.id,
    instrument_name: instrument.name,
    name: item.name,
    metric: item.metric,
    direction: item.direction,
    threshold: item.threshold,
    channel_ids: item.channel_ids,
    enabled: item.enabled,
    once: item.once ?? false,
    once_per_day: item.once_per_day,
    market_hours_only: item.market_hours_only,
    cooldown_minutes: item.cooldown_minutes,
    last_triggered_at: item.last_triggered_at,
    quote: quote ?? null,
  }
}

function maskedSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    ai: {
      ...settings.ai,
      api_key: settings.ai.api_key ? '••••••••' : '',
    },
    news: {
      ...settings.news,
      api_key: settings.news.api_key ? '••••••••' : '',
    },
  }
}

function sessionView(state: MobileState, session: StoredSession): AIChatSession {
  const instrument = session.active_instrument_id
    ? findInstrument(state, session.active_instrument_id)
    : null
  const portfolio = session.active_portfolio_id
    ? state.portfolios.find((item) => item.id === session.active_portfolio_id) ?? null
    : null
  return {
    id: session.id,
    title: session.title,
    message_count: session.messages.length,
    updated_at: session.updated_at,
    active_instrument: instrument
      ? { ...instrumentPublic(instrument), id: instrument.id }
      : null,
    active_portfolio: portfolio
      ? { id: portfolio.id, name: portfolio.name, scope: portfolio.scope }
      : null,
  }
}

function sessionDetail(state: MobileState, session: StoredSession): AIChatSessionDetail {
  const view = sessionView(state, session)
  return {
    id: session.id,
    title: session.title,
    active_instrument: view.active_instrument,
    active_portfolio: view.active_portfolio ?? null,
    messages: session.messages,
  }
}

async function scanRule(
  state: MobileState,
  rule: StoredAlert,
  now = new Date()
): Promise<'triggered' | 'condition_not_met' | 'quote_unavailable' | 'cooldown'> {
  const instrument = findInstrument(state, rule.instrument_id)
  if (!instrument) return 'quote_unavailable'
  const quote = (await quotesFor(state, [instrument]))[instrumentKey(instrument)]
  if (!quote) return 'quote_unavailable'
  const observed = rule.metric === 'price' ? quote.current_price : quote.change_pct
  if (observed == null) return 'quote_unavailable'
  if (rule.once && rule.last_triggered_at) {
    return 'cooldown'
  }
  if (rule.once_per_day && rule.last_triggered_at) {
    if (rule.last_triggered_at.slice(0, 10) === now.toISOString().slice(0, 10)) {
      return 'cooldown'
    }
  }
  if (!rule.once_per_day && rule.last_triggered_at) {
    const elapsed = now.getTime() - Date.parse(rule.last_triggered_at)
    if (elapsed < rule.cooldown_minutes * 60_000) return 'cooldown'
  }
  const matches =
    rule.direction === 'above' ? observed > rule.threshold : observed < rule.threshold
  if (!matches) return 'condition_not_met'
  rule.last_triggered_at = now.toISOString()
  if (rule.once) rule.enabled = false
  const hitId = nextId(state, 'alert_hits')
  state.alert_hits.unshift({
    id: hitId,
    rule_id: rule.id,
    instrument_id: instrument.id,
    triggered_at: now.toISOString(),
    observed_value: observed,
    snapshot: quote,
  })
  const language = state.settings.language
  const priceText =
    quote.current_price === null ? '--' : quote.current_price.toFixed(2)
  const changeNumber = quote.change_pct
  const changeText =
    changeNumber === null
      ? '--'
      : `${changeNumber > 0 ? '+' : ''}${changeNumber.toFixed(2)}%`
  const thresholdText = rule.threshold.toFixed(2)
  const relation =
    rule.direction === 'above'
      ? i18n.t('alerts.above', { lng: language })
      : i18n.t('alerts.below', { lng: language })
  const title = i18n.t('mobile.alert.title', {
    name: instrument.name,
    lng: language,
  })
  const summary =
    rule.metric === 'change_pct'
      ? i18n.t(
          changeNumber !== null && changeNumber < 0
            ? 'mobile.alert.changeDown'
            : 'mobile.alert.changeUp',
          {
            value: changeNumber === null ? '--' : changeNumber.toFixed(2),
            lng: language,
          }
        )
      : i18n.t(
          rule.direction === 'above'
            ? 'mobile.alert.priceAbove'
            : 'mobile.alert.priceBelow',
          { price: priceText, threshold: thresholdText, lng: language }
        )
  const condition =
    rule.metric === 'change_pct'
      ? `${relation} ${thresholdText}%`
      : `${relation} ${thresholdText}`
  const bodyLines = []
  if (rule.name) {
    bodyLines.push(
      i18n.t('mobile.alert.ruleLine', { rule: rule.name, lng: language })
    )
  }
  bodyLines.push(
    i18n.t('mobile.alert.priceLine', { price: priceText, lng: language }),
    i18n.t('mobile.alert.changeLine', { change: changeText, lng: language }),
    i18n.t('mobile.alert.conditionLine', { condition, lng: language }),
    i18n.t('mobile.alert.dataLine', {
      freshness: i18n.t(freshnessLabelKey(quote.freshness), { lng: language }),
      time: formatDateTime(quote.as_of, language),
      lng: language,
    })
  )
  const message = addInboxMessage(state, {
    kind: 'alert',
    title,
    summary,
    body: bodyLines.join('\n'),
    ref_kind: 'alert',
    ref_id: hitId,
  })
  const bridge = nativeBridge()
  if (bridge) {
    if (rule.channel_ids.includes(LOCAL_NOTIFICATION_CHANNEL_ID)) {
      bridge.notify(title, summary, String(message.id))
    }
    for (const channel of state.channels) {
      if (channel.type === 'local' || !channel.enabled) continue
      if (!rule.channel_ids.includes(channel.id)) continue
      try {
        bridge.sendNotification(JSON.stringify(channel), title, summary)
      } catch {
        // One channel failure should not block the others.
      }
    }
  }
  return 'triggered'
}

export async function mobileApiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const state = readState()
  const url = new URL(path, 'https://crazygame.local')
  const method = (init.method ?? 'GET').toUpperCase()
  const body = requestBody(init)
  const segments = url.pathname.split('/').filter(Boolean)

  if (url.pathname === '/instruments/search') {
    return {
      items: await searchInstruments(
        url.searchParams.get('q') ?? '',
        url.searchParams.get('market') ?? '',
        url.searchParams.get('asset_type') ?? ''
      ),
    } as T
  }

  if (url.pathname === '/watchlist' && method === 'GET') {
    const kind = url.searchParams.get('kind')
    const items = state.watchlist
      .filter((item) => !kind || item.kind === kind)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((item) => {
        const instrument = findInstrument(state, item.instrument_id)
        return instrument ? watchlistItem(item, instrument) : null
      })
      .filter(Boolean)
    return { items } as T
  }

  if (url.pathname === '/watchlist' && method === 'POST') {
    const instrument = normalizeInstrument(state, body as unknown as Instrument)
    const kind = body.kind as WatchlistKind
    const existing = state.watchlist.find(
      (item) => item.instrument_id === instrument.id && item.kind === kind
    )
    if (existing) return watchlistItem(existing, instrument) as T
    const item = {
      id: nextId(state, 'watchlist'),
      instrument_id: instrument.id,
      kind,
      sort_order: state.watchlist.filter((row) => row.kind === kind).length,
    }
    state.watchlist.push(item)
    saveState(state)
    return watchlistItem(item, instrument) as T
  }

  if (url.pathname === '/watchlist/order' && method === 'PUT') {
    const kind = body.kind as WatchlistKind | 'all'
    const ids = (body.item_ids as number[]) ?? []
    const matches = (row: StoredWatchlist) => kind === 'all' || row.kind === kind
    ids.forEach((id, index) => {
      const item = state.watchlist.find((row) => row.id === id && matches(row))
      if (item) item.sort_order = index
    })
    saveState(state)
    return {
      items: state.watchlist
        .filter(matches)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((row) => {
          const instrument = findInstrument(state, row.instrument_id)
          return instrument ? watchlistItem(row, instrument) : null
        })
        .filter(Boolean),
    } as T
  }

  if (segments[0] === 'watchlist' && segments[1] && method === 'DELETE') {
    state.watchlist = state.watchlist.filter((item) => item.id !== Number(segments[1]))
    saveState(state)
    return { ok: true } as T
  }

  if (url.pathname === '/quotes') {
    const kind = url.searchParams.get('kind')
    const rows = state.watchlist.filter((item) => !kind || item.kind === kind)
    const instruments = rows
      .map((item) => findInstrument(state, item.instrument_id))
      .filter((item): item is StoredInstrument => Boolean(item))
    const quotes = await quotesFor(state, instruments)
    saveState(state)
    return {
      items: rows
        .map((row) => {
          const instrument = findInstrument(state, row.instrument_id)
          return instrument
            ? watchlistItem(row, instrument, quotes[instrumentKey(instrument)])
            : null
        })
        .filter(Boolean),
    } as T
  }

  if (segments[0] === 'instruments' && segments[2] === 'series') {
    const instrument = findInstrument(state, Number(segments[1]))
    if (!instrument) throw new Error('instrument_not_found')
    const days = Number(url.searchParams.get('days') || 365)
    const points = await seriesFor(state, instrument, days)
    saveState(state)
    return { points } as T
  }

  if (url.pathname === '/portfolios' && method === 'GET') {
    const cache = newMarketCache()
    const rows = [...state.portfolios].sort(
      (a, b) => b.sort_order - a.sort_order || b.id - a.id
    )
    return {
      items: await Promise.all(
        rows.map((portfolio) => portfolioSummary(state, portfolio, cache, true))
      ),
    } as T
  }

  if (url.pathname === '/portfolios' && method === 'POST') {
    const name = String(body.name ?? '').trim()
    if (!name) throw new Error('name_required')
    const instrumentIds = Array.isArray(body.instrument_ids)
      ? body.instrument_ids.map((item) => Number(item))
      : []
    let scope = String(body.scope ?? '') as PortfolioScope
    if (instrumentIds.length) {
      const instruments = instrumentIds
        .map((id) => findInstrument(state, id))
        .filter((item): item is StoredInstrument => Boolean(item))
      if (instruments.length !== new Set(instrumentIds).size) {
        throw new Error('instrument_not_found')
      }
      scope = singlePortfolioScope(instruments)
    }
    if (scope && !PORTFOLIO_CURRENCY[scope]) throw new Error('unsupported_scope')
    const now = new Date().toISOString()
    const sortOrder =
      state.portfolios.reduce((max, item) => Math.max(max, item.sort_order), -1) + 1
    const portfolio: StoredPortfolio = {
      id: nextId(state, 'portfolios'),
      name: name.slice(0, 120),
      description: String(body.description ?? '').slice(0, 50),
      scope,
      currency: PORTFOLIO_CURRENCY[scope] ?? 'CNY',
      capital:
        body.capital === null || body.capital === undefined
          ? null
          : Number(body.capital),
      report_subscribed: false,
      report_push_enabled: false,
      report_push_channel_ids: [],
      report_push_frequency_days: 1,
      report_last_pushed_on: null,
      sort_order: sortOrder,
      created_at: now,
      updated_at: now,
    }
    state.portfolios.push(portfolio)
    saveState(state)
    return (await portfolioDetailData(state, portfolio, newMarketCache())) as T
  }

  if (url.pathname === '/portfolios/order' && method === 'PUT') {
    const ids = Array.isArray(body.item_ids)
      ? body.item_ids.map((item) => Number(item))
      : []
    const byId = new Map(state.portfolios.map((item) => [item.id, item]))
    if (new Set(ids).size !== ids.length) throw new Error('duplicate_portfolio')
    if (ids.some((id) => !byId.has(id))) throw new Error('portfolio_not_found')
    const ordered = [
      ...ids.map((id) => byId.get(id) as StoredPortfolio),
      ...state.portfolios.filter((item) => !ids.includes(item.id)),
    ]
    const total = ordered.length
    ordered.forEach((item, index) => {
      item.sort_order = total - index
    })
    saveState(state)
    const cache = newMarketCache()
    return {
      items: await Promise.all(
        ordered.map((item) => portfolioSummary(state, item, cache, true))
      ),
    } as T
  }

  if (url.pathname === '/overview/aggregate') {
    const cache = newMarketCache()
    const items = await Promise.all(
      state.portfolios.map((item) => portfolioSummary(state, item, cache, false))
    )
    const marketValue = items.reduce((sum, item) => sum + item.market_value, 0)
    const dayChange = items.reduce((sum, item) => sum + item.day_change, 0)
    const totalPnl = items.reduce((sum, item) => sum + item.total_pnl, 0)
    const invested = items.reduce((sum, item) => sum + item.invested, 0)
    const cash = items.reduce((sum, item) => sum + item.cash, 0)
    const totalValue = marketValue + cash
    const base = marketValue - dayChange
    return {
      total_value: round(totalValue, 2),
      market_value: round(marketValue, 2),
      day_pnl: round(dayChange, 2),
      day_pnl_pct: base > 0 ? round((dayChange / base) * 100, 4) : null,
      total_pnl: round(totalPnl, 2),
      total_pnl_pct:
        invested > 0 ? round((totalPnl / invested) * 100, 4) : null,
      invested: round(invested, 2),
      cash: round(cash, 2),
      position_ratio: totalValue > 0 ? round(marketValue / totalValue, 4) : null,
      currency: 'CNY',
    } satisfies OverviewAggregate as T
  }

  if (url.pathname === '/overview/ranking') {
    const sort = url.searchParams.get('sort') === 'day' ? 'day' : 'return'
    const cache = newMarketCache()
    const items = (
      await Promise.all(
        state.portfolios.map((item) => portfolioSummary(state, item, cache, true))
      )
    ).filter((item) => item.position_count > 0)
    const key = sort === 'day' ? 'day_change_pct' : 'total_pnl_pct'
    items.sort((a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity))
    const ranked: RankingItem[] = items.map((item) => ({
      id: item.id,
      name: item.name,
      scope: item.scope,
      total_pnl_pct: item.total_pnl_pct,
      day_change_pct: item.day_change_pct,
      streak: item.streak,
      created_at: item.created_at,
    }))
    return { items: ranked } as T
  }

  if (url.pathname === '/overview/insight') {
    const candidates = state.portfolio_reports
      .filter(
        (row) =>
          row.status === 'success' &&
          state.portfolios.some(
            (portfolio) =>
              portfolio.id === row.portfolio_id && portfolio.report_subscribed
          )
      )
      .sort((a, b) => {
        const byDate = b.trade_date.localeCompare(a.trade_date)
        return byDate !== 0 ? byDate : b.id - a.id
      })
    const row = candidates[0]
    if (!row) return null as T
    const portfolio = state.portfolios.find((item) => item.id === row.portfolio_id)
    return {
      portfolio_id: row.portfolio_id,
      portfolio_name: portfolio?.name ?? '',
      trade_date: row.trade_date,
      generated_at: row.generated_at,
      content_markdown: row.content_markdown,
      model_label: row.model_label,
      payload: row.payload,
    } satisfies OverviewInsight as T
  }

  if (url.pathname === '/overview/pulse') {
    const limit = Math.min(
      10,
      Math.max(1, Number(url.searchParams.get('limit') || 5))
    )
    const refresh = url.searchParams.get('refresh') === '1'
    const targets: PulseTarget[] = []
    const seen = new Set<number>()

    // Prefer active portfolio positions first, then watchlist items
    const netQty = new Map<number, number>()
    for (const trade of state.portfolio_trades) {
      const delta = trade.side === 'buy' ? trade.quantity : -trade.quantity
      netQty.set(trade.instrument_id, (netQty.get(trade.instrument_id) ?? 0) + delta)
    }
    for (const [instrumentId, qty] of netQty.entries()) {
      if (qty <= 1e-6 || seen.has(instrumentId)) continue
      const inst = findInstrument(state, instrumentId)
      if (!inst) continue
      seen.add(instrumentId)
      targets.push({
        instrument_id: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        market: inst.market,
        asset_type: inst.asset_type,
      })
    }
    for (const item of [...state.watchlist].sort(
      (a, b) => a.sort_order - b.sort_order || a.id - b.id
    )) {
      if (seen.has(item.instrument_id)) continue
      const inst = findInstrument(state, item.instrument_id)
      if (!inst) continue
      seen.add(item.instrument_id)
      targets.push({
        instrument_id: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        market: inst.market,
        asset_type: inst.asset_type,
      })
    }

    const newsSettings = state.settings.news
    const cacheKey = `${limit}:${newsSettings.enabled ? '1' : '0'}:${newsSettings.provider}:${newsSettings.api_key ? 'k' : 'n'}:${targets.map((item) => item.instrument_id).join(',')}`
    const now = Date.now()
    if (
      !refresh &&
      cachedPulse &&
      cachedPulse.key === cacheKey &&
      now - cachedPulse.fetchedAt < PULSE_CACHE_TTL_MS
    ) {
      return cachedPulse.payload as T
    }

    const payload = await fetchMarketPulse({
      targets,
      newsSettings,
      limit,
      nowMs: now,
    })
    if (payload.disabled) {
      cachedPulse = null
      return payload as T
    }
    if (payload.items.length > 0) {
      cachedPulse = { key: cacheKey, fetchedAt: now, payload }
      return payload as T
    }
    if (cachedPulse && cachedPulse.key === cacheKey && cachedPulse.payload.items.length > 0) {
      return {
        ...cachedPulse.payload,
        freshness: 'stale',
      } as T
    }
    return payload as T
  }

  if (url.pathname === '/watchlist/movers') {
    const limit = Math.min(
      20,
      Math.max(1, Number(url.searchParams.get('limit') || 4))
    )
    const seen = new Set<number>()
    const instruments: StoredInstrument[] = []
    for (const item of [...state.watchlist].sort(
      (a, b) => a.sort_order - b.sort_order || a.id - b.id
    )) {
      if (seen.has(item.instrument_id)) continue
      seen.add(item.instrument_id)
      const instrument = findInstrument(state, item.instrument_id)
      if (instrument) instruments.push(instrument)
    }
    const quotes = await quotesFor(state, instruments)
    const rows: WatchlistMover[] = []
    for (const instrument of instruments) {
      const quote = quotes[instrumentKey(instrument)]
      if (!quote || quote.change_pct === null) continue
      rows.push({
        instrument_id: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        market: instrument.market,
        asset_type: instrument.asset_type,
        current_price: quote.current_price,
        change_pct: quote.change_pct,
        quote,
      })
    }
    rows.sort(
      (a, b) => Math.abs(b.change_pct ?? 0) - Math.abs(a.change_pct ?? 0)
    )
    saveState(state)
    return { items: rows.slice(0, limit) } as T
  }

  if (url.pathname === '/inbox' && method === 'GET') {
    const unreadOnly = url.searchParams.get('unread') === '1'
    const limit = Math.min(
      200,
      Math.max(1, Number(url.searchParams.get('limit') || 50))
    )
    const rows = [...state.inbox]
      .filter((item) => !unreadOnly || !item.read_at)
      .sort((a, b) => {
        const byTime = b.created_at.localeCompare(a.created_at)
        return byTime !== 0 ? byTime : b.id - a.id
      })
      .slice(0, limit)
    return {
      items: rows as InboxMessage[],
      unread_count: state.inbox.filter((item) => !item.read_at).length,
    } as T
  }

  if (url.pathname === '/inbox/read-all' && method === 'POST') {
    const moment = new Date().toISOString()
    let updated = 0
    for (const item of state.inbox) {
      if (item.read_at) continue
      item.read_at = moment
      updated += 1
    }
    saveState(state)
    return { ok: true, updated } as T
  }

  if (url.pathname === '/inbox/delete' && method === 'POST') {
    const ids = new Set(
      Array.isArray(body.ids) ? body.ids.map((item) => Number(item)) : []
    )
    const before = state.inbox.length
    state.inbox = state.inbox.filter((item) => !ids.has(item.id))
    saveState(state)
    return { ok: true, deleted: before - state.inbox.length } as T
  }

  if (segments[0] === 'inbox' && segments[1] && segments[2] === 'read' && method === 'POST') {
    const row = state.inbox.find((item) => item.id === Number(segments[1]))
    if (!row) throw new Error('message_not_found')
    if (!row.read_at) {
      row.read_at = new Date().toISOString()
      saveState(state)
    }
    return { ok: true } as T
  }

  if (segments[0] === 'portfolios' && segments[1]) {
    const portfolioId = Number(segments[1])
    const portfolio = state.portfolios.find((item) => item.id === portfolioId)
    if (!portfolio) throw new Error('portfolio_not_found')

    if (segments[2] === 'subscription' && method === 'PUT') {
      if (!portfolio.report_subscribed) throw new Error('not_subscribed')
      const frequency = Number(body.frequency_days ?? 1)
      if (![0, 1, 2, 7, 30].includes(frequency)) {
        throw new Error('unsupported_frequency')
      }
      const ids = Array.isArray(body.channel_ids)
        ? [...new Set(body.channel_ids.map((item) => Number(item)))]
        : []
      if (ids.length) {
        const channels = state.channels.filter((item) => ids.includes(item.id))
        if (channels.length !== ids.length) throw new Error('channel_unavailable')
        if (body.push_enabled && channels.some((item) => !item.enabled)) {
          throw new Error('channel_unavailable')
        }
      }
      if (body.push_enabled && !ids.length) throw new Error('push_channel_required')
      portfolio.report_push_enabled = Boolean(body.push_enabled)
      portfolio.report_push_channel_ids = ids
      portfolio.report_push_frequency_days = frequency
      portfolio.updated_at = new Date().toISOString()
      saveState(state)
      return (await portfolioSummary(state, portfolio, newMarketCache())) as T
    }

    if (segments[2] === 'series' && method === 'GET') {
      const days = Math.min(
        3650,
        Math.max(7, Number(url.searchParams.get('days') || 365))
      )
      const points = await portfolioSeriesPoints(
        state,
        portfolio,
        days,
        newMarketCache()
      )
      saveState(state)
      return {
        portfolio_id: portfolio.id,
        points: points.map((point) => ({
          date: point.date,
          value: round(point.value, 4),
          daily_return: round(point.daily_return, 6),
        })),
      } as T
    }

    if (segments[2] === 'report' && segments[3] === 'latest' && method === 'GET') {
      const rows = state.portfolio_reports
        .filter((row) => row.portfolio_id === portfolio.id && row.status === 'success')
        .sort((a, b) => {
          const byDate = b.trade_date.localeCompare(a.trade_date)
          return byDate !== 0 ? byDate : b.id - a.id
        })
      return (rows[0] ? portfolioReportView(rows[0]) : null) as T
    }

    if (segments[2] === 'report' && segments[3] === 'run' && method === 'POST') {
      const tradeDate =
        body.trade_date != null
          ? String(body.trade_date)
          : new Intl.DateTimeFormat('en-CA', {
              timeZone: 'Asia/Shanghai',
            }).format(new Date())
      return (await generatePortfolioReportInternal(
        state,
        portfolio,
        tradeDate,
        state.settings.language,
        { force: true, persist: true, forceNotify: Boolean(body.notify), source: 'manual' }
      )) as T
    }

    if (segments[2] === 'report' && segments[3] && method === 'GET') {
      const row = state.portfolio_reports.find(
        (item) =>
          item.portfolio_id === portfolio.id &&
          item.trade_date === segments[3] &&
          item.status === 'success'
      )
      if (!row) throw new Error('report_not_found')
      return portfolioReportView(row) as T
    }

    if (segments[2] === 'trades' && method === 'GET') {
      const items = [...portfolioRows(state, portfolio.id)]
        .sort((a, b) => {
          const byDate = b.trade_date.localeCompare(a.trade_date)
          return byDate !== 0 ? byDate : b.id - a.id
        })
        .map((row) => portfolioTradeView(state, row))
      return { items } as T
    }

    if (segments[2] === 'trades' && !segments[3] && method === 'POST') {
      return (await addPortfolioTrade(state, portfolio, body)) as T
    }

    if (
      segments[2] === 'trades' &&
      segments[3] &&
      segments[4] === 'rollback' &&
      method === 'POST'
    ) {
      const targetId = Number(segments[3])
      const ordered = portfolioRows(state, portfolio.id)
      const targetIndex = ordered.findIndex((row) => row.id === targetId)
      if (targetIndex < 0) throw new Error('trade_not_found')
      const toRemove = ordered.slice(targetIndex)
      const removeIds = new Set(toRemove.map((row) => row.id))
      const remaining = ordered.slice(0, targetIndex)
      try {
        positionsFromTrades(remaining.map(tradeLike))
      } catch {
        throw new Error('invalid_ledger')
      }
      state.portfolio_trades = state.portfolio_trades.filter(
        (row) => !(row.portfolio_id === portfolio.id && removeIds.has(row.id))
      )
      portfolio.updated_at = new Date().toISOString()
      saveState(state)
      return {
        ok: true,
        rolled_back_count: toRemove.length,
        rolled_back_ids: toRemove.map((row) => row.id),
      } as T
    }

    if (segments[2] === 'trades' && segments[3] && method === 'DELETE') {
      const index = state.portfolio_trades.findIndex(
        (row) =>
          row.portfolio_id === portfolio.id && row.id === Number(segments[3])
      )
      if (index < 0) throw new Error('trade_not_found')
      const [removed] = state.portfolio_trades.splice(index, 1)
      try {
        positionsFromTrades(
          portfolioRows(state, portfolio.id).map(tradeLike)
        )
      } catch {
        state.portfolio_trades.splice(index, 0, removed)
        throw new Error('invalid_ledger')
      }
      saveState(state)
      return { ok: true } as T
    }

    if (!segments[2] && method === 'GET') {
      return (await portfolioDetailData(state, portfolio, newMarketCache())) as T
    }

    if (!segments[2] && method === 'PUT') {
      if (body.name !== undefined) portfolio.name = String(body.name).slice(0, 120)
      if (body.description !== undefined) {
        portfolio.description = String(body.description).slice(0, 50)
      }
      if (Object.prototype.hasOwnProperty.call(body, 'capital')) {
        portfolio.capital =
          body.capital === null ? null : Number(body.capital)
      }
      if (typeof body.report_subscribed === 'boolean') {
        portfolio.report_subscribed = body.report_subscribed
      }
      portfolio.updated_at = new Date().toISOString()
      saveState(state)
      return (await portfolioDetailData(state, portfolio, newMarketCache())) as T
    }

    if (!segments[2] && method === 'DELETE') {
      state.portfolios = state.portfolios.filter((item) => item.id !== portfolio.id)
      state.portfolio_trades = state.portfolio_trades.filter(
        (row) => row.portfolio_id !== portfolio.id
      )
      state.portfolio_reports = state.portfolio_reports.filter(
        (row) => row.portfolio_id !== portfolio.id
      )
      state.inbox = state.inbox.filter(
        (item) => !(item.ref_kind === 'portfolio' && item.ref_id === portfolio.id)
      )
      saveState(state)
      return { ok: true } as T
    }
  }

  if (url.pathname === '/version') {
    return { version: '1.0.0', build_date: '' } as T
  }

  if (url.pathname === '/groups' && method === 'GET') {
    return { items: await Promise.all(state.groups.map((group) => groupDict(state, group))) } as T
  }

  if (url.pathname === '/groups' && method === 'POST') {
    const instrumentIds = (body.members as Array<{ instrument_id: number; weight: number }>).map(
      (member) => member.instrument_id
    )
    const scopes = new Set(
      instrumentIds
        .map((id) => findInstrument(state, id))
        .filter((item): item is StoredInstrument => Boolean(item))
        .map((item) => instrumentScope(item))
    )
    if (scopes.size !== 1) throw new Error('group_scope_mismatch')
    const group: StoredGroup = {
      id: nextId(state, 'groups'),
      name: String(body.name ?? ''),
      description: String(body.description ?? ''),
      sort_order: state.groups.length,
      member_ids: body.members as Array<{ instrument_id: number; weight: number }>,
      updated_at: new Date().toISOString(),
    }
    state.groups.push(group)
    saveState(state)
    return groupDict(state, group) as T
  }

  if (segments[0] === 'groups' && segments[1]) {
    const group = state.groups.find((item) => item.id === Number(segments[1]))
    if (!group) throw new Error('group_not_found')
    if (segments[2] === 'summary') return groupDict(state, group) as T
    if (segments[2] === 'series') {
      const days = Number(url.searchParams.get('days') || 365)
      const entries = normalizedMembers(state, group)
      const histories = await Promise.all(
        entries.map(async (entry) => ({
          entry,
          points: await seriesFor(state, entry.instrument, days),
        }))
      )
      const dates = [...new Set(histories.flatMap((item) => item.points.map((point) => point.date)))]
        .sort()
      const starts = new Map<number, number>()
      const last = new Map<number, number>()
      const points: GroupPoint[] = []
      for (const date of dates) {
        let available = 0
        let value = 0
        for (const { entry, points: history } of histories) {
          const point = history.find((candidate) => candidate.date === date)
          if (point) last.set(entry.instrument.id, point.value)
          const current = last.get(entry.instrument.id)
          if (current == null) continue
          const start = starts.get(entry.instrument.id) ?? current
          starts.set(entry.instrument.id, start)
          if (start <= 0) continue
          available += entry.normalized
          value += entry.normalized * (current / start)
        }
        if (available > 0) {
          points.push({
            date,
            value: (value / available) * 100,
            coverage: available,
          })
        }
      }
      return {
        points,
        members: histories.map(({ entry, points: memberPoints }) => ({
          instrument_id: entry.instrument.id,
          name: entry.instrument.name,
          symbol: entry.instrument.symbol,
          points: memberPoints,
        })),
      } as T
    }
    if (method === 'PUT') {
      group.name = String(body.name ?? group.name)
      group.description = String(body.description ?? group.description)
      group.member_ids = body.members as Array<{ instrument_id: number; weight: number }>
      group.updated_at = new Date().toISOString()
      saveState(state)
      return groupDict(state, group) as T
    }
    if (method === 'DELETE') {
      state.groups = state.groups.filter((item) => item.id !== group.id)
      saveState(state)
      return { ok: true } as T
    }
  }

  if (url.pathname === '/holdings' && method === 'GET') {
    const instruments = state.holdings
      .map((item) => findInstrument(state, item.instrument_id))
      .filter((item): item is StoredInstrument => Boolean(item))
    const quotes = await quotesFor(state, instruments)
    saveState(state)
    return {
      items: state.holdings
        .map((item) => {
          const instrument = findInstrument(state, item.instrument_id)
          return instrument
            ? holdingItem(item, instrument, quotes[instrumentKey(instrument)])
            : null
        })
        .filter(Boolean),
    } as T
  }

  if (url.pathname === '/holdings' && method === 'PUT') {
    const instrument = findInstrument(state, Number(body.instrument_id))
    if (!instrument) throw new Error('instrument_not_found')
    let holding = state.holdings.find((item) => item.instrument_id === instrument.id)
    if (!holding) {
      holding = {
        id: nextId(state, 'holdings'),
        instrument_id: instrument.id,
        quantity: 0,
        average_cost: 0,
        note: '',
        updated_at: new Date().toISOString(),
      }
      state.holdings.push(holding)
    }
    holding.quantity = Number(body.quantity ?? 0)
    holding.average_cost = Number(body.average_cost ?? 0)
    holding.note = String(body.note ?? '')
    holding.updated_at = new Date().toISOString()
    saveState(state)
    return { ok: true, id: holding.id } as T
  }

  if (segments[0] === 'holdings' && segments[1] && method === 'DELETE') {
    state.holdings = state.holdings.filter((item) => item.id !== Number(segments[1]))
    saveState(state)
    return { ok: true } as T
  }

  if (url.pathname === '/holdings/series') {
    const days = Number(url.searchParams.get('days') || 365)
    const grouped = new Map<string, StoredHolding[]>()
    for (const holding of state.holdings) {
      const instrument = findInstrument(state, holding.instrument_id)
      if (!instrument) continue
      const rows = grouped.get(instrument.currency) ?? []
      rows.push(holding)
      grouped.set(instrument.currency, rows)
    }
    const series = await Promise.all(
      [...grouped.entries()].map(async ([currency, rows]) => {
        const synthetic: StoredGroup = {
          id: 0,
          name: currency,
          description: '',
          sort_order: 0,
          member_ids: rows.map((holding) => ({
            instrument_id: holding.instrument_id,
            weight: Math.max(1, holding.quantity * holding.average_cost),
          })),
          updated_at: new Date().toISOString(),
        }
        const entries = normalizedMembers(state, synthetic)
        const histories = await Promise.all(
          entries.map(async (entry) => ({
            entry,
            points: await seriesFor(state, entry.instrument, days),
          }))
        )
        const dates = [...new Set(histories.flatMap((item) => item.points.map((point) => point.date)))]
          .sort()
        const starts = new Map<number, number>()
        const last = new Map<number, number>()
        const points: GroupPoint[] = []
        for (const date of dates) {
          let available = 0
          let value = 0
          for (const entry of histories) {
            const point = entry.points.find((candidate) => candidate.date === date)
            if (point) last.set(entry.entry.instrument.id, point.value)
            const current = last.get(entry.entry.instrument.id)
            if (current == null) continue
            const start = starts.get(entry.entry.instrument.id) ?? current
            starts.set(entry.entry.instrument.id, start)
            if (start <= 0) continue
            available += entry.entry.normalized
            value += entry.entry.normalized * (current / start)
          }
          if (available > 0) points.push({ date, value: (value / available) * 100, coverage: available })
        }
        return { currency, points }
      })
    )
    saveState(state)
    return { series } as T
  }

  if (url.pathname === '/alerts' && method === 'GET') {
    const instruments = state.alerts
      .map((item) => findInstrument(state, item.instrument_id))
      .filter((item): item is StoredInstrument => Boolean(item))
    const quotes = await quotesFor(state, instruments)
    return {
      items: state.alerts.map((item) => {
        const instrument = findInstrument(state, item.instrument_id)!
        return alertItem(item, instrument, quotes[instrumentKey(instrument)])
      }),
    } as T
  }

  if (url.pathname === '/alerts/hits') {
    return {
      items: state.alert_hits.map((hit) => {
        const rule = state.alerts.find((item) => item.id === hit.rule_id)
        const instrument = findInstrument(state, hit.instrument_id)
        return {
          id: hit.id,
          rule_id: hit.rule_id,
          rule_name: rule?.name ?? '',
          symbol: instrument?.symbol ?? '',
          instrument_name: instrument?.name ?? '',
          market: instrument?.market ?? 'CN',
          triggered_at: hit.triggered_at,
          observed_value: hit.observed_value,
          snapshot: hit.snapshot ?? {},
          deliveries: [],
        }
      }),
    } as T
  }

  if (url.pathname === '/alerts' && method === 'POST') {
    const rule: StoredAlert = {
      id: nextId(state, 'alerts'),
      instrument_id: Number(body.instrument_id),
      name: String(body.name ?? ''),
      metric: body.metric as 'price' | 'change_pct',
      direction: body.direction as 'above' | 'below',
      threshold: Number(body.threshold),
      channel_ids: (body.channel_ids as number[]) ?? [LOCAL_NOTIFICATION_CHANNEL_ID],
      enabled: true,
      once: Boolean(body.once),
      once_per_day: Boolean(body.once_per_day),
      market_hours_only: Boolean(body.market_hours_only),
      cooldown_minutes: Number(body.cooldown_minutes ?? 30),
      last_triggered_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    state.alerts.push(rule)
    let runResult = { scan: { triggered: 0, skipped: 1, reason: 'not_requested' }, delivery: { processed: 0 } }
    if (body.run_now) {
      const result = await scanRule(state, rule)
      runResult = {
        scan: {
          triggered: result === 'triggered' ? 1 : 0,
          skipped: result === 'triggered' ? 0 : 1,
          reason: result,
        },
        delivery: { processed: 0 },
      }
    }
    saveState(state)
    initializeMobileRuntime()
    const instrument = findInstrument(state, rule.instrument_id)!
    return { ...alertItem(rule, instrument), run_result: runResult } as T
  }

  if (segments[0] === 'alerts' && segments[1] && method === 'PATCH') {
    const rule = state.alerts.find((item) => item.id === Number(segments[1]))
    if (!rule) throw new Error('alert_not_found')
    Object.assign(rule, body, { updated_at: new Date().toISOString() })
    if (body.once === true || (body.enabled === true && rule.once)) {
      rule.last_triggered_at = null
    }
    saveState(state)
    initializeMobileRuntime()
    const instrument = findInstrument(state, rule.instrument_id)!
    return alertItem(rule, instrument) as T
  }

  if (segments[0] === 'alerts' && segments[1] && method === 'DELETE') {
    state.alerts = state.alerts.filter((item) => item.id !== Number(segments[1]))
    state.alert_hits = state.alert_hits.filter((hit) => hit.rule_id !== Number(segments[1]))
    saveState(state)
    initializeMobileRuntime()
    return { ok: true } as T
  }

  if (url.pathname === '/channels' && method === 'GET') {
    return { items: state.channels } as T
  }

  if (url.pathname === '/channels' && method === 'POST') {
    const channel: NotifyChannel = {
      id: nextId(state, 'channels'),
      name: String(body.name ?? ''),
      type: body.type as NotifyChannel['type'],
      config: (body.config as Record<string, unknown>) ?? {},
      enabled: Boolean(body.enabled ?? true),
    }
    state.channels.push(channel)
    saveState(state)
    return channel as T
  }

  if (url.pathname === '/channels/test' && method === 'POST') {
    const bridge = nativeBridge()
    if (!bridge) throw new Error('native_bridge_unavailable')
    const type = String(body.type ?? '')
    if (type === 'local') bridge.notify('CrazyGame', 'Test notification', '0')
    else {
      const result = JSON.parse(
        bridge.sendNotification(
          JSON.stringify({ type, config: body.config ?? {} }),
          'CrazyGame',
          'Test notification'
        )
      ) as { ok?: boolean; error?: string }
      if (!result.ok) throw new Error(result.error || 'channel_test_failed')
    }
    return { ok: true } as T
  }

  if (segments[0] === 'channels' && segments[1]) {
    const channel = state.channels.find((item) => item.id === Number(segments[1]))
    if (!channel) throw new Error('channel_not_found')
    if (segments[2] === 'test') {
      const bridge = nativeBridge()
      if (!bridge) throw new Error('native_bridge_unavailable')
      if (channel.type === 'local') bridge.notify(channel.name, 'Test notification', '0')
      else {
        const result = JSON.parse(
          bridge.sendNotification(
            JSON.stringify(channel),
            channel.name,
            'Test notification'
          )
        ) as { ok?: boolean; error?: string }
        if (!result.ok) throw new Error(result.error || 'channel_test_failed')
      }
      return { ok: true } as T
    }
    if (method === 'DELETE') {
      state.channels = state.channels.filter((item) => item.id !== channel.id)
      saveState(state)
      return { ok: true } as T
    }
  }

  if (url.pathname === '/settings' && method === 'GET') {
    return maskedSettings(state.settings) as T
  }

  if (url.pathname === '/settings' && method === 'PUT') {
    const incoming = body as unknown as AppSettings
    if (incoming.ai.api_key === '••••••••') incoming.ai.api_key = state.settings.ai.api_key
    if (incoming.news.api_key === '••••••••') incoming.news.api_key = state.settings.news.api_key
    state.settings = incoming
    cachedPulse = null
    saveState(state)
    initializeMobileRuntime()
    return maskedSettings(state.settings) as T
  }

  if (url.pathname === '/settings/news/test' && method === 'POST') {
    const incoming = body as unknown as AppSettings['news']
    const apiKey =
      incoming.api_key === '••••••••'
        ? state.settings.news.api_key
        : String(incoming.api_key ?? '')
    return (await testMobileNewsProvider({
      enabled: incoming.enabled ?? true,
      provider: incoming.provider || 'eastmoney',
      api_key: apiKey,
    })) as T
  }

  if (url.pathname === '/settings/ai/test') {
    const config = { ...(body as Record<string, unknown>) }
    if (config.api_key === '••••••••') config.api_key = state.settings.ai.api_key
    let content = ''
    let failure = ''
    let timer = 0
    try {
      await Promise.race([
        nativeAiStream(
          [{ role: 'user', content: 'Reply with exactly: ok' }],
          (event) => {
            if (event.type === 'delta') content += event.content ?? ''
            if (event.type === 'error') failure = event.code || 'ai_config_failed'
          },
          undefined,
          config
        ),
        new Promise<never>((_resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error('ai_timeout')), 25_000)
        }),
      ])
    } catch {
      failure = failure || 'ai_config_failed'
    } finally {
      window.clearTimeout(timer)
    }
    const ok = Boolean(content) && !failure
    return {
      json: false,
      tools: false,
      stream: ok,
      vision: false,
      ok,
      code: ok ? '' : failure || 'ai_empty',
      errors: {},
    } as T
  }

  if (url.pathname === '/reviews/daily') {
    return { items: state.reviews } as T
  }

  if (url.pathname === '/reviews/daily/run') {
    if (!state.holdings.length) {
      return { status: 'skipped', reason: 'no_holdings' } as T
    }
    const tradeDate = new Date().toISOString().slice(0, 10)
    const existing = (state.reviews as Array<Record<string, unknown>>).find(
      (review) =>
        review.trade_date === tradeDate && review.status === 'success'
    )
    if (existing) {
      return { status: 'success', id: existing.id, cached: true } as T
    }
    const instruments = state.holdings
      .map((holding) => findInstrument(state, holding.instrument_id))
      .filter((item): item is StoredInstrument => Boolean(item))
    const quotes = await quotesFor(state, instruments)
    let content = ''
    await nativeAiStream(
      [
        {
          role: 'system',
          content:
            'Create a concise portfolio health review in Markdown. Discuss health, concentration, trend, hold/watch/reduce/add observations, and include a disclaimer. Do not predict prices.',
        },
        {
          role: 'user',
          content: JSON.stringify(
            state.holdings.map((holding) => {
              const instrument = findInstrument(state, holding.instrument_id)
              return {
                ...holding,
                instrument,
                quote: instrument ? quotes[instrumentKey(instrument)] : null,
              }
            })
          ),
        },
      ],
      (event) => {
        if (event.type === 'delta') content += event.content ?? ''
        if (event.type === 'error') throw new Error(event.code || 'ai_report_failed')
      },
      undefined,
      state.settings.ai
    )
    const review = {
      id: Date.now(),
      trade_date: tradeDate,
      language: state.settings.language,
      status: 'success',
      title:
        state.settings.language === 'zh-CN'
          ? '\u6bcf\u65e5\u6301\u4ed3\u5065\u5eb7\u7b80\u62a5'
          : 'Daily portfolio health',
      content,
      snapshot_json: '{}',
      model_label: state.settings.ai.model,
      notified_at: new Date().toISOString(),
      error: '',
      created_at: new Date().toISOString(),
    }
    state.reviews.unshift(review)
    saveState(state)
    nativeBridge()?.notify(review.title, content.slice(0, 180), '0')
    return { status: 'success', id: review.id } as T
  }

  saveState(state)
  throw new Error(`native_endpoint_not_supported:${method}:${url.pathname}`)
}

async function buildInstrumentChatContext(
  state: MobileState,
  instrument: StoredInstrument
) {
  const cache = newMarketCache()
  const [quoteMap, historyPoints, intelBundle] = await Promise.all([
    cacheQuotes(state, [instrument], cache).catch(() => new Map<number, Quote>()),
    cacheHistory(state, instrument, 60, cache).catch(() => []),
    state.settings.news.enabled
      ? fetchPortfolioIntel({
          holdings: [
            {
              instrument_id: instrument.id,
              symbol: instrument.symbol,
              name: instrument.name,
              market: instrument.market,
              asset_type: instrument.asset_type,
              total_weight_pct: 100,
            },
          ],
          newsSettings: state.settings.news,
        }).catch(() => null)
      : Promise.resolve(null),
  ])
  const quote = quoteMap.get(instrument.id) ?? null
  const trend = computeTrendSummary(historyPoints)
  const portfolioHoldings: Array<{
    portfolio_id: number
    portfolio_name: string
    quantity: number
    average_cost: number
    market_value: number | null
    unrealized_pnl: number | null
  }> = []
  for (const portfolio of state.portfolios) {
    const trades = portfolioRows(state, portfolio.id).map(tradeLike)
    if (!trades.length) continue
    try {
      const pos = positionsFromTrades(trades).get(instrument.id)
      if (!pos || pos.quantity <= 0) continue
      const avgCost = pos.cost_basis / pos.quantity
      const mv =
        quote?.current_price != null ? round(pos.quantity * quote.current_price, 2) : null
      portfolioHoldings.push({
        portfolio_id: portfolio.id,
        portfolio_name: portfolio.name,
        quantity: round(pos.quantity, 4),
        average_cost: round(avgCost, 4),
        market_value: mv,
        unrealized_pnl: mv != null ? round(mv - pos.cost_basis, 2) : null,
      })
    } catch {
      // Ignore invalid ledgers.
    }
  }
  return {
    instrument: {
      id: instrument.id,
      symbol: instrument.symbol,
      name: instrument.name,
      market: instrument.market,
      asset_type: instrument.asset_type,
      currency: instrument.currency,
    },
    quote: quote
      ? {
          current_price: quote.current_price,
          change_pct: quote.change_pct,
          previous_close: quote.previous_close,
          as_of: quote.as_of,
          source: quote.source,
          freshness: quote.freshness,
        }
      : null,
    trend_60d: trend,
    user_positions_across_portfolios: portfolioHoldings,
    recent_intel: (intelBundle?.items ?? []).slice(0, 4).map((item) => ({
      title: item.title,
      summary: item.summary,
      source: item.source,
      kind: item.kind,
      published_at: item.published_at,
    })),
  }
}

async function buildPortfolioChatContext(
  state: MobileState,
  portfolio: StoredPortfolio
) {
  const cache = newMarketCache()
  const detail = await portfolioDetailData(state, portfolio, cache)
  const rows = portfolioRows(state, portfolio.id)
  const histories = await portfolioPrices(
    state,
    portfolioInstruments(state, rows),
    60,
    cache
  ).catch(() => new Map<number, Map<string, number>>())
  const todayDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
  }).format(new Date())
  const analysis = analyzePortfolioReport({
    currency: portfolio.currency,
    scope: portfolio.scope,
    trade_date: todayDate,
    market_value: detail.market_value,
    total_value: detail.total_value,
    cash: detail.cash,
    day_pnl: detail.day_change,
    day_pnl_pct: detail.day_change_pct,
    total_pnl_pct: detail.total_pnl_pct,
    holdings: detail.positions.map((item) => ({
      instrument_id: item.instrument_id,
      name: item.name,
      symbol: item.symbol,
      market: item.market,
      asset_type: item.asset_type,
      quantity: item.quantity,
      average_cost: item.average_cost,
      current_price: item.current_price,
      market_value: item.market_value,
      weight: item.weight,
      change_pct: item.quote?.change_pct ?? null,
      history: [...(histories.get(item.instrument_id)?.entries() ?? [])].map(
        ([date, value]) => ({ date, value })
      ),
    })),
    trades: detail.trades.filter((trade) => trade.trade_date === todayDate),
  })
  const latestReport = [...state.portfolio_reports]
    .filter((row) => row.portfolio_id === portfolio.id && row.status === 'success')
    .sort((a, b) => b.trade_date.localeCompare(a.trade_date) || b.id - a.id)[0]
  const intelBundle =
    state.settings.news.enabled && analysis.holdings.length > 0
      ? await fetchPortfolioIntel({
          holdings: analysis.holdings.map((item) => ({
            instrument_id: item.instrument_id,
            symbol: item.symbol,
            name: item.name,
            market: item.market,
            asset_type: item.asset_type,
            total_weight_pct: item.total_weight_pct,
          })),
          newsSettings: state.settings.news,
        }).catch(() => null)
      : null

  return {
    portfolio: {
      id: detail.id,
      name: detail.name,
      scope: detail.scope,
      currency: detail.currency,
      market_value: detail.market_value,
      total_value: detail.total_value,
      cash: detail.cash,
      position_pct: Number(analysis.position_pct.toFixed(1)),
      day_change: detail.day_change,
      day_change_pct: detail.day_change_pct,
      total_pnl: detail.total_pnl,
      total_pnl_pct: detail.total_pnl_pct,
    },
    health: {
      score: analysis.health_score,
      grade: analysis.health_grade,
      factors: analysis.factors,
      correlations: analysis.correlations.slice(0, 3),
      portfolio_volatility_pct: analysis.portfolio_volatility_pct,
    },
    positions: detail.positions.map((pos) => ({
      symbol: pos.symbol,
      name: pos.name,
      quantity: pos.quantity,
      average_cost: pos.average_cost,
      current_price: pos.current_price,
      market_value: pos.market_value,
      unrealized_pnl: pos.unrealized_pnl,
      weight_pct: pos.weight != null ? Number((pos.weight * 100).toFixed(1)) : null,
      day_change_pct: pos.quote?.change_pct ?? null,
    })),
    trades_recent: detail.trades.slice(0, 8),
    latest_report: latestReport
      ? {
          trade_date: latestReport.trade_date,
          headline: latestReport.payload?.structured?.headline ?? '',
          action_level: latestReport.payload?.structured?.action_level ?? '',
          action_items: latestReport.payload?.structured?.action_items ?? [],
        }
      : null,
    recent_intel: (intelBundle?.items ?? []).slice(0, 5).map((item) => ({
      holding: item.holding_name || item.holding_symbol || '',
      title: item.title,
      summary: item.summary,
      source: item.source,
      kind: item.kind,
      published_at: item.published_at,
    })),
  }
}

async function resolveInstrumentBySymbol(
  state: MobileState,
  symbolRaw: string,
  marketHint?: string
): Promise<StoredInstrument | null> {
  const code = symbolRaw.trim().toUpperCase()
  if (!code) return null
  const existing = state.instruments.find(
    (item) =>
      item.symbol.toUpperCase() === code &&
      (!marketHint || item.market === marketHint)
  )
  if (existing) return existing
  try {
    const matches = await searchInstruments(code, marketHint ?? '')
    const match =
      matches.find((item) => item.symbol.toUpperCase() === code) ?? matches[0]
    if (!match) return null
    return normalizeInstrument(state, match)
  } catch {
    return null
  }
}

async function executeMobileChatTool(
  state: MobileState,
  activePortfolioId: number | null,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  if (name === 'get_quote_and_trend') {
    const symbol = String(args.symbol ?? '').trim()
    const market = typeof args.market === 'string' ? args.market : undefined
    const instrument = await resolveInstrumentBySymbol(state, symbol, market)
    if (!instrument) return { error: 'instrument_not_found', symbol }
    const cache = newMarketCache()
    const [quoteMap, history] = await Promise.all([
      cacheQuotes(state, [instrument], cache).catch(() => new Map<number, Quote>()),
      cacheHistory(state, instrument, 60, cache).catch(() => []),
    ])
    const quote = quoteMap.get(instrument.id) ?? null
    return {
      instrument: instrumentPublic(instrument),
      quote,
      trend_60d: computeTrendSummary(history),
    }
  }

  if (name === 'get_holding_intel') {
    const symbol = String(args.symbol ?? '').trim()
    const existing = await resolveInstrumentBySymbol(state, symbol)
    const targetName =
      typeof args.name === 'string' && args.name.trim()
        ? args.name.trim()
        : existing?.name || symbol
    const assetType =
      typeof args.asset_type === 'string'
        ? args.asset_type
        : existing?.asset_type || 'stock'
    const intel = await fetchPortfolioIntel({
      holdings: [
        {
          instrument_id: existing?.id ?? 0,
          symbol: existing?.symbol || symbol,
          name: targetName,
          market: existing?.market || 'CN',
          asset_type: assetType,
          total_weight_pct: 100,
        },
      ],
      newsSettings: {
        ...state.settings.news,
        enabled: true,
      },
    })
    return {
      provider: intel.provider,
      items: intel.items.slice(0, 5),
      limitations: intel.limitations,
    }
  }

  if (name === 'get_portfolio_diagnosis') {
    const targetId =
      args.portfolio_id != null ? Number(args.portfolio_id) : activePortfolioId
    const portfolio = targetId
      ? state.portfolios.find((item) => item.id === targetId)
      : state.portfolios[0]
    if (!portfolio) return { error: 'portfolio_not_found' }
    return buildPortfolioChatContext(state, portfolio)
  }

  if (name === 'search_instrument') {
    const query = String(args.query ?? '').trim()
    if (!query) return { items: [] }
    const found = await searchInstruments(query)
    const top = found.slice(0, 5).map((item) => normalizeInstrument(state, item))
    const quotes = await quotesFor(state, top).catch(() => ({} as Record<string, Quote>))
    return {
      items: top.map((item) => ({
        ...instrumentPublic(item),
        quote: quotes[instrumentKey(item)] ?? null,
      })),
    }
  }

  return { error: `unknown_tool:${name}` }
}

export async function mobileChatStream(
  body: {
    message: string
    session_id?: string
    instrument_id?: number
    portfolio_id?: number
    mode?: 'default' | 'pulse'
    pulse_context?: {
      title: string
      summary: string
      source: string
      kind?: string
      sentiment?: string
      category?: string
    }
  },
  onEvent: (event: AISseEvent) => void,
  signal?: AbortSignal
) {
  const state = readState()
  const now = new Date().toISOString()
  let session = body.session_id
    ? state.sessions.find((item) => item.id === body.session_id)
    : undefined
  if (!session) {
    session = {
      id: crypto.randomUUID(),
      title: body.message.slice(0, 48),
      active_instrument_id: null,
      active_portfolio_id: null,
      created_at: now,
      updated_at: now,
      messages: [],
    }
    state.sessions.unshift(session)
  }

  let portfolio: StoredPortfolio | undefined
  if (body.portfolio_id) {
    portfolio = state.portfolios.find((item) => item.id === Number(body.portfolio_id))
    if (!portfolio) throw new Error('portfolio_not_found')
  } else if (!body.instrument_id && session.active_portfolio_id) {
    portfolio = state.portfolios.find(
      (item) => item.id === session!.active_portfolio_id
    )
  }

  const instrument = portfolio
    ? undefined
    : body.instrument_id
      ? findInstrument(state, body.instrument_id)
      : session.active_instrument_id
        ? findInstrument(state, session.active_instrument_id)
        : undefined

  session.active_portfolio_id = portfolio ? portfolio.id : null
  session.active_instrument_id = instrument ? instrument.id : null

  const userMessage: AIChatMessage = {
    id: `local-${Date.now()}`,
    role: 'user',
    content: body.message,
    created_at: now,
  }
  session.messages.push(userMessage)
  session.updated_at = now
  saveState(state)

  onEvent({
    type: 'accepted',
    request_id: crypto.randomUUID(),
    session_id: session.id,
    active_instrument: instrument
      ? { ...instrumentPublic(instrument), id: instrument.id }
      : null,
  })
  onEvent({ type: 'stage', stage: 'context' })

  if (signal?.aborted) {
    onEvent({ type: 'done', content: '' })
    return
  }

  const isPulseMode = body.mode === 'pulse'
  const contextPayload = isPulseMode
    ? null
    : portfolio
      ? await buildPortfolioChatContext(state, portfolio)
      : instrument
        ? await buildInstrumentChatContext(state, instrument)
        : null

  if (signal?.aborted) {
    onEvent({ type: 'done', content: '' })
    return
  }

  const isEnglish = state.settings.language === 'en-US'
  const languageNote = isEnglish
    ? 'Respond in crisp institutional English.'
    : i18n.t('mobile.report.languageInstruction')

  const systemMessages: Array<Record<string, unknown>> = isPulseMode
    ? [
        {
          role: 'system',
          content: [
            'You are a sharp, ultra-concise market event analyst for CrazyGame.',
            'Do NOT repeat, quote, or restate the headline or news summary as a standalone recap/facts section. Only weave in a brief phrase of background if strictly needed to explain how it drives sentiment.',
            'Do NOT mention or list any user account snapshot, fixed holdings, cash balance, or portfolio breakdown.',
            'Answer directly in 4 compact points with zero filler (keep total length under 240 Chinese characters / 140 English words, 1-2 short sentences per point):',
            isEnglish
              ? '1) Market Read 2) Sentiment & Market Impact 3) Affected Sectors 4) Actionable Stance.'
              : '1) \u5e02\u573a\u89e3\u8bfb 2) \u5e02\u573a\u60c5\u7eea\u4e0e\u5f71\u54cd 3) \u6ce2\u53ca\u677f\u5757 4) \u64cd\u4f5c\u5efa\u8bae.',
            'Never invent numbers, never promise returns, and never predict target prices. If the item has kind="rumor", add a brief caution that it is unverified market chatter.',
            isEnglish ? 'Respond in crisp English.' : 'Respond in crisp, concise Simplified Chinese.',
          ].join(' '),
        },
      ]
    : [
        {
          role: 'system',
          content: [
            'You are a sharp, evidence-aware investment research assistant for CrazyGame.',
            'Base every price, PnL, weight, and news claim strictly on the supplied live context or tool results; never invent numbers, never promise returns, and never predict target prices.',
            'When discussing news tagged kind="rumor", explicitly remind the user that it is unverified market chatter.',
            'You may call the provided local tools if the user asks about another ticker, deeper trend stats, or fresh news not present in the initial context.',
            languageNote,
          ].join(' '),
        },
      ]
  if (isPulseMode && body.pulse_context) {
    systemMessages.push({
      role: 'system',
      content: `Market hotspot reference (do not repeat verbatim): ${JSON.stringify(body.pulse_context)}`,
    })
  } else if (contextPayload) {
    systemMessages.push({
      role: 'system',
      content: `Live ${portfolio ? 'portfolio' : 'instrument'} context (as of ${new Date().toISOString()}): ${JSON.stringify(contextPayload)}`,
    })
  }

  const historyMessages = trimChatHistory(session.messages)

  let result: { content: string; toolsUsed: Array<{ name: string; ok: boolean }>; aborted: boolean }
  try {
    result = await runMobileChatAgent({
      messages: [...systemMessages, ...historyMessages],
      tools: isPulseMode ? undefined : CHAT_TOOLS,
      executeTool: (toolName, args) =>
        executeMobileChatTool(state, portfolio?.id ?? null, toolName, args),
      streamCall: (msgs, onStreamEvent, options) =>
        nativeAiStream(msgs, onStreamEvent, signal, state.settings.ai, false, options),
      onEvent,
      signal,
    })
  } catch (error) {
    const code =
      error instanceof Error && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? String((error as { code?: unknown }).code)
        : 'ai_provider_error'
    const message = error instanceof Error ? error.message : ''
    onEvent({ type: 'error', code, message })
    return
  }

  if (result.aborted) {
    if (result.content.trim()) {
      session.messages.push({
        id: `local-${Date.now()}-assistant`,
        role: 'assistant',
        content: result.content,
        metadata: result.toolsUsed.length ? { tools: result.toolsUsed } : undefined,
        created_at: new Date().toISOString(),
      })
      session.updated_at = new Date().toISOString()
      saveState(state)
    }
    onEvent({ type: 'done', content: result.content })
    return
  }

  if (!result.content.trim()) {
    onEvent({ type: 'error', code: 'ai_empty_answer' })
    return
  }

  session.messages.push({
    id: `local-${Date.now()}-assistant`,
    role: 'assistant',
    content: result.content,
    metadata: result.toolsUsed.length ? { tools: result.toolsUsed } : undefined,
    created_at: new Date().toISOString(),
  })
  session.updated_at = new Date().toISOString()
  saveState(state)
  onEvent({ type: 'done', content: result.content })
}

export async function mobileReportStream(
  instrumentId: number,
  onEvent: (event: AISseEvent) => void,
  signal?: AbortSignal
) {
  const state = readState()
  const instrument = findInstrument(state, instrumentId)
  if (!instrument) throw new Error('instrument_not_found')
  const quote = (await quotesFor(state, [instrument]))[instrumentKey(instrument)]
  const history = await seriesFor(state, instrument, 120)
  onEvent({ type: 'stage', stage: 'context' })
  onEvent({ type: 'stage', stage: 'generate' })
  let content = ''
  await nativeAiStream(
    [
      {
        role: 'system',
        content:
          'Create a concise long-term market observation report in Markdown. Do not predict prices or recommend trades. Include trend, risks, catalysts, data limitations, and a disclaimer.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          instrument,
          quote,
          recent_points: history.slice(-120),
          holdings: state.holdings.filter((item) => item.instrument_id === instrumentId),
        }),
      },
    ],
    (event) => {
      if (event.type === 'delta') content += event.content ?? ''
      if (event.type === 'error') onEvent({ type: 'error', code: event.code || 'ai_provider_error' })
    },
    signal,
    state.settings.ai
  )
  const report: AIDecisionReport = {
    instrument: instrumentPublic(instrument),
    score: 50,
    verdict: 'neutral',
    confidence: quote ? 'medium' : 'low',
    core_conclusion: content.split('\n').find((line) => line.trim()) ?? content,
    trend: content,
    quote: quote ?? {},
    hotspots: [],
    risks: [],
    catalysts: [],
    position_advice: { no_position: '', has_position: '' },
    price_plan: { support: null, resistance: null, invalidation_reference: null },
    action_checklist: [],
    data_quality: {
      level: quote ? 'limited' : 'poor',
      limitations: ['Local Android analysis uses public market endpoints.'],
      quote_as_of: quote?.as_of ?? '',
      quote_source: quote?.source ?? '',
      quote_freshness: quote?.freshness ?? 'stale',
    },
    disclaimer: 'For personal research only. Not investment advice.',
  }
  const record: AIReportRecord = {
    id: Date.now(),
    instrument: instrumentPublic(instrument),
    status: 'success',
    language: state.settings.language,
    title: `${instrument.name} AI report`,
    verdict: 'neutral',
    confidence: report.confidence,
    score: 50,
    content_markdown: content,
    report,
    model_label: state.settings.ai.model,
    error: '',
    created_at: new Date().toISOString(),
  }
  state.reports.unshift(record)
  saveState(state)
  onEvent({ type: 'done', id: record.id })
}

export function mobileSessions() {
  const state = readState()
  return { items: state.sessions.map((session) => sessionView(state, session)) }
}

export function mobileSession(id: string) {
  const state = readState()
  const session = state.sessions.find((item) => item.id === id)
  if (!session) throw new Error('session_not_found')
  return sessionDetail(state, session)
}

export function mobileDeleteSession(id: string) {
  const state = readState()
  state.sessions = state.sessions.filter((item) => item.id !== id)
  saveState(state)
  return { ok: true }
}

export function mobileReports(instrumentId?: number, limit = 30) {
  const state = readState()
  return {
    items: state.reports
      .filter((report) => !instrumentId || report.instrument.id === instrumentId)
      .slice(0, limit),
  }
}

export function mobileReport(id: number) {
  const state = readState()
  const report = state.reports.find((item) => item.id === id)
  if (!report) throw new Error('report_not_found')
  return report
}

export function mobileDeleteReport(id: number) {
  const state = readState()
  state.reports = state.reports.filter((item) => item.id !== id)
  saveState(state)
  return { ok: true }
}

function fileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error ?? new Error('file_read_failed'))
    reader.readAsDataURL(file)
  })
}

export async function mobileRecognizeImage(file: File) {
  const state = readState()
  const imageUrl = await fileDataUrl(file)
  let content = ''
  await nativeAiStream(
    [
      {
        role: 'system',
        content:
          'Identify visible stocks, ETFs, or funds. Return only a JSON array of objects with code, name, and confidence where confidence is high, medium, or low.',
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Identify the investment instruments in this screenshot.' },
          { type: 'image_url', image_url: { url: imageUrl } },
        ],
      },
    ],
    (event) => {
      if (event.type === 'delta') content += event.content ?? ''
      if (event.type === 'error') throw new Error(event.code || 'image_recognition_failed')
    },
    undefined,
    state.settings.ai,
    true
  )
  const normalized = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const parsed = JSON.parse(normalized) as Array<Record<string, unknown>>
  const items = await Promise.all(
    parsed.slice(0, 10).map(async (row) => {
      const code = String(row.code ?? '').trim()
      const matches = code ? await searchInstruments(code) : []
      return {
        code,
        name: row.name ? String(row.name) : null,
        confidence: ['high', 'medium', 'low'].includes(String(row.confidence))
          ? (String(row.confidence) as RecognizedInstrument['confidence'])
          : 'low',
        instrument: matches[0] ?? null,
      } satisfies RecognizedInstrument
    })
  )
  return { items }
}

export function mobileCancelRequest(id: string) {
  cancelNativeRequest(id)
}
