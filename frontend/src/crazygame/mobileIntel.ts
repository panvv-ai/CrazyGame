import { nativeHttpRequest, type NativeHttpResult } from './native'
import type {
  MarketPulseItem,
  MarketPulsePayload,
  NewsSettings,
  PulseCategory,
  PulseSentiment,
} from './types'

export type IntelKind = 'official' | 'media' | 'rumor'

export interface MobileIntelItem {
  title: string
  summary: string
  url: string
  source: string
  published_at: string | null
  kind: IntelKind
  score?: number
  holding_symbol?: string
  holding_name?: string
}

export interface HoldingIntelTarget {
  instrument_id: number
  symbol: string
  name: string
  market: string
  asset_type: string
  total_weight_pct: number
}

export interface PortfolioIntelBundle {
  enabled: boolean
  provider: NewsSettings['provider']
  fetched_at: string
  items: MobileIntelItem[]
  by_holding: Record<string, MobileIntelItem[]>
  limitations: string[]
}

export type IntelHttpFetcher = (
  method: string,
  url: string,
  headers?: Record<string, string>,
  body?: string
) => Promise<NativeHttpResult>

const SOURCE_EASTMONEY = '\u4e1c\u65b9\u8d22\u5bcc'
const SOURCE_ANNOUNCEMENT = '\u516c\u53f8\u516c\u544a'
const SOURCE_FAST_NEWS = '\u4e1c\u8d227x24\u5feb\u8baf'

const FUND_MANAGERS = [
  '\u534e\u6cf0\u67cf\u745e',
  '\u666f\u987a\u957f\u57ce',
  '\u6613\u65b9\u8fbe',
  '\u6c47\u6dfb\u5bcc',
  '\u56fd\u8054\u5b89',
  '\u6d77\u5bcc\u901a',
  '\u534e\u590f',
  '\u5609\u5b9e',
  '\u5e7f\u53d1',
  '\u535a\u65f6',
  '\u5357\u65b9',
  '\u62db\u5546',
  '\u56fd\u6cf0',
  '\u5bcc\u56fd',
  '\u9e4f\u534e',
  '\u5929\u5f18',
  '\u5de5\u94f6',
  '\u94f6\u534e',
  '\u5927\u6210',
  '\u534e\u5b9d',
  '\u5e73\u5b89',
  '\u4e07\u5bb6',
  '\u4e2d\u6b27',
  '\u6469\u6839',
  '\u6c38\u8d62',
  '\u4e1c\u8d22',
]

const RUMOR_MARKERS = [
  '\u5c0f\u4f5c\u6587',
  '\u7f51\u4f20',
  '\u4f20\u95fb',
  '\u5e02\u573a\u4f20',
  '\u636e\u4f20',
  '\u4f20\u8a00',
  '\u8f9f\u8c23',
  '\u6d88\u606f\u4eba\u58eb',
  '\u636e\u6089',
  'rumor',
  'unconfirmed',
  'speculation',
]

const OFFICIAL_MARKERS = [
  '\u516c\u544a',
  '\u4ea4\u6613\u6240',
  '\u8bc1\u76d1\u4f1a',
  '\u8d22\u8054\u793e',
  '\u8bc1\u5238\u65f6\u62a5',
  '\u4e2d\u56fd\u8bc1\u5238\u62a5',
  '\u4e0a\u6d77\u8bc1\u5238\u62a5',
  '\u8bc1\u5238\u65e5\u62a5',
  '\u65b0\u534e\u793e',
  '\u592e\u884c',
]

const QUERY_CATALYST_SUFFIX = '\u6700\u65b0\u6d88\u606f \u4f20\u95fb \u5f02\u52a8'
const MAX_AGE_MS = 72 * 3600 * 1000
const FETCH_TIMEOUT_MS = 8000

function cleanHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function parseChinaDateTime(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const ms = Date.parse(raw)
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null
  }
  const match = raw.match(
    /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/
  )
  if (!match) {
    const fallback = Date.parse(raw)
    return Number.isFinite(fallback) ? new Date(fallback).toISOString() : null
  }
  const timePart = match[2] ?? '00:00:00'
  const ms = Date.parse(`${match[1]}T${timePart}+08:00`)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export function classifyIntelKind(
  title: string,
  summary: string,
  source: string
): IntelKind {
  if (source.includes(SOURCE_ANNOUNCEMENT)) return 'official'
  const haystack = `${title} ${summary}`.toLowerCase()
  if (RUMOR_MARKERS.some((marker) => haystack.includes(marker))) {
    return 'rumor'
  }
  const sourceLower = source.toLowerCase()
  if (
    OFFICIAL_MARKERS.some(
      (marker) => sourceLower.includes(marker) || title.toLowerCase().includes(marker)
    )
  ) {
    return 'official'
  }
  return 'media'
}

export function extractSearchKeyword(name: string, assetType: string): string {
  const trimmed = name.trim()
  if (!trimmed) return ''
  if (assetType === 'gold') return '\u9ec4\u91d1'
  if (assetType === 'stock') return trimmed

  let cleaned = trimmed
    .replace(/\([^)]*\)/g, '')
    .replace(/\uff08[^\uff09]*\uff09/g, '')
  for (const manager of FUND_MANAGERS) {
    cleaned = cleaned.split(manager).join('')
  }
  cleaned = cleaned
    .replace(/ETF/gi, '')
    .replace(/LOF/gi, '')
    .replace(/\u8054\u63a5[AC]?/gi, '')
    .replace(/\u6307\u6570/g, '')
    .replace(/\u57fa\u91d1/g, '')
    .replace(/[A-C]$/i, '')
    .replace(/\s+/g, '')
    .trim()

  return cleaned.length >= 2 ? cleaned : trimmed
}

export function parseEastmoneyNewsJsonp(text: string): MobileIntelItem[] {
  let stripped = text.trim()
  if (!stripped) return []
  if (!stripped.startsWith('{') && !stripped.startsWith('[')) {
    const start = stripped.indexOf('(')
    const end = stripped.lastIndexOf(')')
    if (start >= 0 && end > start) {
      stripped = stripped.slice(start + 1, end)
    }
  }
  let payload: {
    result?: { cmsArticleWebOld?: Array<Record<string, unknown>> }
  }
  try {
    payload = JSON.parse(stripped)
  } catch {
    return []
  }
  const rows = payload?.result?.cmsArticleWebOld
  if (!Array.isArray(rows)) return []
  const items: MobileIntelItem[] = []
  for (const row of rows) {
    const title = cleanHtml(row.title)
    if (!title) continue
    const summary = cleanHtml(row.content).slice(0, 180)
    const source = cleanHtml(row.mediaName) || SOURCE_EASTMONEY
    items.push({
      title,
      summary,
      url: String(row.url ?? '').trim(),
      source,
      published_at: parseChinaDateTime(row.date),
      kind: classifyIntelKind(title, summary, source),
    })
  }
  return items
}

export function parseEastmoneyAnnouncements(
  payload: unknown,
  symbol: string
): MobileIntelItem[] {
  const rows = (
    payload as { data?: { list?: Array<Record<string, unknown>> } } | null
  )?.data?.list
  if (!Array.isArray(rows)) return []
  const items: MobileIntelItem[] = []
  for (const row of rows) {
    const title = cleanHtml(row.title ?? row.title_ch)
    const artCode = String(row.art_code ?? '').trim()
    if (!title || !artCode) continue
    const columns = Array.isArray(row.columns)
      ? (row.columns as Array<Record<string, unknown>>)
          .map((item) => cleanHtml(item.column_name))
          .filter(Boolean)
          .join(', ')
      : ''
    items.push({
      title,
      summary: columns,
      url: `https://data.eastmoney.com/notices/detail/${symbol}/${artCode}.html`,
      source: SOURCE_ANNOUNCEMENT,
      published_at: parseChinaDateTime(row.notice_date),
      kind: 'official',
    })
  }
  return items
}

export function parseEastmoneyFastNews(payload: unknown): MobileIntelItem[] {
  const rows = (
    payload as { data?: { fastNewsList?: Array<Record<string, unknown>> } } | null
  )?.data?.fastNewsList
  if (!Array.isArray(rows)) return []
  const items: MobileIntelItem[] = []
  for (const row of rows) {
    const title = cleanHtml(row.title)
    const summary = cleanHtml(row.digest ?? row.summary).slice(0, 180)
    if (!title && !summary) continue
    const finalTitle = title || summary.slice(0, 60)
    const code = String(row.code ?? '').trim()
    items.push({
      title: finalTitle,
      summary,
      url: code ? `https://finance.eastmoney.com/a/${code}.html` : '',
      source: SOURCE_FAST_NEWS,
      published_at: parseChinaDateTime(row.showTime ?? row.showtime),
      kind: classifyIntelKind(finalTitle, summary, SOURCE_FAST_NEWS),
    })
  }
  return items
}

export function parseBochaResults(payload: unknown): MobileIntelItem[] {
  const rows = (
    payload as {
      data?: { webPages?: { value?: Array<Record<string, unknown>> } }
    } | null
  )?.data?.webPages?.value
  if (!Array.isArray(rows)) return []
  const items: MobileIntelItem[] = []
  for (const row of rows) {
    const title = cleanHtml(row.name ?? row.title)
    if (!title) continue
    const summary = cleanHtml(row.summary ?? row.snippet).slice(0, 180)
    const source = cleanHtml(row.siteName) || 'Bocha'
    items.push({
      title,
      summary,
      url: String(row.url ?? '').trim(),
      source,
      published_at: parseChinaDateTime(row.datePublished),
      kind: classifyIntelKind(title, summary, source),
    })
  }
  return items
}

export function parseTavilyResults(payload: unknown): MobileIntelItem[] {
  const rows = (payload as { results?: Array<Record<string, unknown>> } | null)
    ?.results
  if (!Array.isArray(rows)) return []
  const items: MobileIntelItem[] = []
  for (const row of rows) {
    const title = cleanHtml(row.title)
    if (!title) continue
    const summary = cleanHtml(row.content).slice(0, 180)
    const source = 'Tavily'
    items.push({
      title,
      summary,
      url: String(row.url ?? '').trim(),
      source,
      published_at: parseChinaDateTime(row.published_date),
      kind: classifyIntelKind(title, summary, source),
    })
  }
  return items
}

function recencyScore(publishedAt: string | null, nowMs: number): number {
  if (!publishedAt) return 2
  const age = nowMs - Date.parse(publishedAt)
  if (!Number.isFinite(age) || age < 0) return 14
  if (age <= 6 * 3600 * 1000) return 20
  if (age <= 24 * 3600 * 1000) return 15
  if (age <= 48 * 3600 * 1000) return 9
  if (age <= MAX_AGE_MS) return 4
  return -1
}

export function rankHoldingIntel(
  items: MobileIntelItem[],
  options: {
    symbol: string
    name: string
    keyword: string
    industry?: string
    concepts?: string[]
    nowMs?: number
    limit?: number
  }
): MobileIntelItem[] {
  const nowMs = options.nowMs ?? Date.now()
  const limit = options.limit ?? 3
  const code = options.symbol.toLowerCase()
  const fullName = options.name.toLowerCase()
  const keyword = options.keyword.toLowerCase()
  const sectorTerms = [options.industry ?? '', ...(options.concepts ?? [])]
    .map((term) => term.trim().toLowerCase())
    .filter((term) => term.length >= 2)

  const deduped = new Map<string, MobileIntelItem>()
  for (const item of items) {
    const recency = recencyScore(item.published_at, nowMs)
    if (recency < 0) continue
    const key = (item.url || `${item.source}:${item.title}`)
      .split('#', 1)[0]
      .replace(/\/+$/, '')
    const existing = deduped.get(key)
    if (
      !existing ||
      ((item.published_at ?? '') > (existing.published_at ?? ''))
    ) {
      deduped.set(key, item)
    }
  }

  const scored: Array<MobileIntelItem & { score: number }> = []
  for (const item of deduped.values()) {
    const titleLower = item.title.toLowerCase()
    const summaryLower = item.summary.toLowerCase()
    let relevance = 0

    if (code && (titleLower.includes(code) || summaryLower.includes(code))) {
      relevance += titleLower.includes(code) ? 45 : 30
    }
    if (fullName && (titleLower.includes(fullName) || summaryLower.includes(fullName))) {
      relevance += titleLower.includes(fullName) ? 40 : 25
    } else if (
      keyword &&
      keyword.length >= 2 &&
      (titleLower.includes(keyword) || summaryLower.includes(keyword))
    ) {
      relevance += titleLower.includes(keyword) ? 34 : 20
    }

    if (
      sectorTerms.some(
        (term) => titleLower.includes(term) || summaryLower.includes(term)
      )
    ) {
      relevance += 14
    }

    if (relevance === 0) continue

    const recency = recencyScore(item.published_at, nowMs)
    const kindBonus = item.kind === 'official' ? 8 : item.kind === 'rumor' ? 6 : 2
    scored.push({
      ...item,
      score: Math.min(100, relevance + Math.max(0, recency) + kindBonus),
      holding_symbol: options.symbol,
      holding_name: options.name,
    })
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return (b.published_at ?? '').localeCompare(a.published_at ?? '')
  })

  return scored.slice(0, Math.max(0, limit))
}

function withTimeout<T>(promise: Promise<T>, ms = FETCH_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => reject(new Error('intel_timeout')), ms)
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        globalThis.clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function eastmoneySecid(holding: HoldingIntelTarget): string {
  if (holding.market === 'HK') return `116.${holding.symbol}`
  if (holding.market === 'US') return `105.${holding.symbol}`
  if (holding.market === 'CN') {
    return `${/^[5689]/.test(holding.symbol) ? '1' : '0'}.${holding.symbol}`
  }
  return ''
}

async function fetchEastmoneyTags(
  holding: HoldingIntelTarget,
  http: IntelHttpFetcher
): Promise<{ industry: string; concepts: string[] }> {
  const secid = eastmoneySecid(holding)
  if (!secid) return { industry: '', concepts: [] }
  const res = await withTimeout(
    http(
      'GET',
      `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(secid)}&fields=f127,f129`,
      { 'User-Agent': 'Mozilla/5.0 CrazyGame Android' }
    )
  )
  if (res.status < 200 || res.status >= 300) return { industry: '', concepts: [] }
  const parsed = JSON.parse(res.body) as { data?: Record<string, unknown> }
  const data = parsed.data ?? {}
  const industry = cleanHtml(data.f127)
  const concepts = String(data.f129 ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6)
  return { industry, concepts }
}

async function fetchEastmoneyNews(
  keyword: string,
  http: IntelHttpFetcher
): Promise<MobileIntelItem[]> {
  const param = JSON.stringify({
    uid: '',
    keyword,
    type: ['cmsArticleWebOld'],
    client: 'web',
    clientType: 'web',
    pageIndex: 1,
    pageSize: 12,
  })
  const query = new URLSearchParams({ cb: 'crazygame', param })
  const res = await withTimeout(
    http(
      'GET',
      `https://search-api-web.eastmoney.com/search/jsonp?${query.toString()}`,
      { 'User-Agent': 'Mozilla/5.0' }
    )
  )
  if (res.status < 200 || res.status >= 300) return []
  return parseEastmoneyNewsJsonp(res.body)
}

async function fetchEastmoneyAnnouncements(
  holding: HoldingIntelTarget,
  http: IntelHttpFetcher
): Promise<MobileIntelItem[]> {
  if (holding.market !== 'CN') return []
  const query = new URLSearchParams({
    sr: '-1',
    page_size: '8',
    page_index: '1',
    ann_type: 'A',
    client_source: 'web',
    stock_list: holding.symbol,
  })
  const res = await withTimeout(
    http(
      'GET',
      `https://np-anotice-stock.eastmoney.com/api/security/ann?${query.toString()}`,
      { 'User-Agent': 'CrazyGame/1.0' }
    )
  )
  if (res.status < 200 || res.status >= 300) return []
  return parseEastmoneyAnnouncements(JSON.parse(res.body), holding.symbol)
}

async function fetchEastmoneyFastNews(
  http: IntelHttpFetcher
): Promise<MobileIntelItem[]> {
  const trace = String(Date.now())
  const url = `https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=30&req_trace=${trace}`
  const res = await withTimeout(
    http('GET', url, {
      'User-Agent': 'Mozilla/5.0',
      Referer: 'https://kuaixun.eastmoney.com/',
    })
  )
  if (res.status < 200 || res.status >= 300) return []
  return parseEastmoneyFastNews(JSON.parse(res.body))
}

async function fetchExternalSearch(
  keyword: string,
  provider: NewsSettings['provider'],
  apiKey: string,
  http: IntelHttpFetcher
): Promise<MobileIntelItem[]> {
  if (!apiKey.trim()) return []
  if (provider === 'bocha') {
    const res = await withTimeout(
      http(
        'POST',
        'https://api.bocha.cn/v1/web-search',
        {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'User-Agent': 'CrazyGame/1.0',
        },
        JSON.stringify({
          query: `${keyword} ${QUERY_CATALYST_SUFFIX}`,
          summary: true,
          count: 8,
          freshness: 'oneWeek',
        })
      )
    )
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`bocha_http_${res.status}`)
    }
    return parseBochaResults(JSON.parse(res.body))
  }
  if (provider === 'tavily') {
    const res = await withTimeout(
      http(
        'POST',
        'https://api.tavily.com/search',
        {
          'Content-Type': 'application/json',
          'User-Agent': 'CrazyGame/1.0',
        },
        JSON.stringify({
          api_key: apiKey.trim(),
          query: `${keyword} ${QUERY_CATALYST_SUFFIX}`,
          topic: 'news',
          max_results: 8,
          search_depth: 'basic',
        })
      )
    )
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`tavily_http_${res.status}`)
    }
    return parseTavilyResults(JSON.parse(res.body))
  }
  return []
}

export async function testMobileNewsProvider(
  newsSettings: NewsSettings,
  http: IntelHttpFetcher = nativeHttpRequest
): Promise<{ ok: boolean; count: number; code: string }> {
  const provider = newsSettings.provider || 'eastmoney'
  try {
    if (provider === 'eastmoney') {
      const fast = await fetchEastmoneyFastNews(http)
      return {
        ok: fast.length > 0,
        count: fast.length,
        code: fast.length > 0 ? '' : 'news_empty',
      }
    }
    if (!newsSettings.api_key.trim()) {
      return { ok: false, count: 0, code: 'news_key_required' }
    }
    const items = await fetchExternalSearch(
      'A\u80a1 ETF',
      provider,
      newsSettings.api_key,
      http
    )
    return {
      ok: items.length > 0,
      count: items.length,
      code: items.length > 0 ? '' : 'news_empty',
    }
  } catch (error) {
    return {
      ok: false,
      count: 0,
      code: error instanceof Error ? error.message : 'news_test_failed',
    }
  }
}

export async function fetchPortfolioIntel(options: {
  holdings: HoldingIntelTarget[]
  newsSettings: NewsSettings
  nowMs?: number
  http?: IntelHttpFetcher
}): Promise<PortfolioIntelBundle> {
  const { holdings, newsSettings } = options
  const nowMs = options.nowMs ?? Date.now()
  const http = options.http ?? nativeHttpRequest
  const fetchedAt = new Date(nowMs).toISOString()

  if (!newsSettings.enabled || !holdings.length) {
    return {
      enabled: newsSettings.enabled,
      provider: newsSettings.provider,
      fetched_at: fetchedAt,
      items: [],
      by_holding: {},
      limitations: [],
    }
  }

  const limitations: string[] = []
  const topHoldings = [...holdings]
    .sort((a, b) => b.total_weight_pct - a.total_weight_pct)
    .slice(0, 5)

  let fastNews: MobileIntelItem[] = []
  try {
    fastNews = await fetchEastmoneyFastNews(http)
  } catch {
    limitations.push('fast_news_unavailable')
  }

  const byHolding: Record<string, MobileIntelItem[]> = {}
  const allItems: MobileIntelItem[] = []

  await Promise.all(
    topHoldings.map(async (holding) => {
      const keyword = extractSearchKeyword(holding.name, holding.asset_type)
      const raw: MobileIntelItem[] = [...fastNews]
      let industry = ''
      let concepts: string[] = []

      const [tagsRes, newsRes, annRes, extRes] = await Promise.allSettled([
        fetchEastmoneyTags(holding, http),
        fetchEastmoneyNews(keyword || holding.name, http),
        fetchEastmoneyAnnouncements(holding, http),
        newsSettings.provider !== 'eastmoney' && newsSettings.api_key.trim()
          ? fetchExternalSearch(
              `${keyword || holding.name} ${holding.symbol}`,
              newsSettings.provider,
              newsSettings.api_key,
              http
            )
          : Promise.resolve([] as MobileIntelItem[]),
      ])

      if (tagsRes.status === 'fulfilled') {
        industry = tagsRes.value.industry
        concepts = tagsRes.value.concepts
      }
      if (newsRes.status === 'fulfilled') {
        raw.push(...newsRes.value)
      } else {
        limitations.push(`eastmoney_news_failed:${holding.symbol}`)
      }
      if (annRes.status === 'fulfilled') {
        raw.push(...annRes.value)
      }
      if (extRes.status === 'fulfilled') {
        raw.push(...extRes.value)
      } else {
        limitations.push(`${newsSettings.provider}_failed:${holding.symbol}`)
      }

      const ranked = rankHoldingIntel(raw, {
        symbol: holding.symbol,
        name: holding.name,
        keyword,
        industry,
        concepts,
        nowMs,
        limit: 3,
      })
      if (ranked.length) {
        byHolding[holding.symbol] = ranked
        allItems.push(...ranked)
      }
    })
  )

  const uniqueAll = new Map<string, MobileIntelItem>()
  for (const item of allItems) {
    const key = (item.url || `${item.source}:${item.title}`).replace(/\/+$/, '')
    if (!uniqueAll.has(key)) uniqueAll.set(key, item)
  }
  const merged = [...uniqueAll.values()]
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 8)

  return {
    enabled: true,
    provider: newsSettings.provider,
    fetched_at: fetchedAt,
    items: merged,
    by_holding: byHolding,
    limitations: [...new Set(limitations)],
  }
}

export interface PulseTarget {
  instrument_id: number
  symbol: string
  name: string
  market: string
  asset_type: string
}

const BULLISH_MARKERS = [
  '\u5927\u6da8',
  '\u6da8\u505c',
  '\u62c9\u5347',
  '\u8d70\u5f3a',
  '\u7a81\u7834',
  '\u65b0\u9ad8',
  '\u98d9\u5347',
  '\u66b4\u6da8',
  '\u5229\u597d',
  '\u589e\u6301',
  '\u56de\u8d2d',
  '\u8d85\u9884\u671f',
  '\u964d\u606f',
  '\u964d\u51c6',
  '\u523a\u6fc0',
  '\u51c0\u6d41\u5165',
  '\u52a0\u4ed3',
  '\u4e0a\u8c03',
  '\u83b7\u6279',
  '\u4e2d\u6807',
  '\u5927\u5355',
  '\u666f\u6c14',
  '\u590d\u82cf',
  '\u56de\u6696',
  '\u9884\u589e',
  '\u7ffb\u500d',
  '\u53cd\u5f39',
  '\u653e\u91cf',
  '\u63d0\u632f',
  'surge',
  'rally',
  'beat',
  'upgrade',
  'rate cut',
]

const BEARISH_MARKERS = [
  '\u5927\u8dcc',
  '\u8dcc\u505c',
  '\u8df3\u6c34',
  '\u4e0b\u632b',
  '\u66b4\u8dcc',
  '\u8d70\u5f31',
  '\u65b0\u4f4e',
  '\u5229\u7a7a',
  '\u51cf\u6301',
  '\u4e0b\u8c03',
  '\u4e0d\u53ca\u9884\u671f',
  '\u52a0\u606f',
  '\u653e\u9e70',
  '\u9e70\u6d3e',
  '\u653e\u7f13\u964d\u606f',
  '\u5236\u88c1',
  '\u5173\u7a0e',
  '\u51c0\u6d41\u51fa',
  '\u9884\u8b66',
  '\u98ce\u9669',
  '\u7acb\u6848',
  '\u8c03\u67e5',
  '\u8fdd\u7ea6',
  '\u4e8f\u635f',
  '\u4e0b\u6ed1',
  '\u6536\u7d27',
  '\u627f\u538b',
  '\u907f\u9669',
  'plunge',
  'drop',
  'miss',
  'downgrade',
  'tariff',
  'sanction',
  'rate hike',
]

const POLICY_MARKERS = [
  '\u592e\u884c',
  '\u7f8e\u8054\u50a8',
  '\u8bc1\u76d1\u4f1a',
  '\u56fd\u52a1\u9662',
  '\u53d1\u6539\u59d4',
  '\u8d22\u653f\u90e8',
  '\u5de5\u4fe1\u90e8',
  '\u5546\u52a1\u90e8',
  '\u964d\u606f',
  '\u964d\u51c6',
  '\u5229\u7387',
  '\u5173\u7a0e',
  '\u653f\u7b56',
  '\u76d1\u7ba1',
  '\u653f\u6cbb\u5c40',
  '\u56fd\u5e38\u4f1a',
  '\u8bae\u606f',
  'fomc',
  'pboc',
  'fed',
]

const MACRO_MARKERS = [
  'cpi',
  'ppi',
  'gdp',
  'pmi',
  '\u975e\u519c',
  '\u901a\u80c0',
  '\u6c47\u7387',
  '\u7f8e\u5143',
  '\u9ec4\u91d1',
  '\u539f\u6cb9',
  '\u7f8e\u503a',
  '\u5730\u7f18',
  '\u4e2d\u4e1c',
  '\u793e\u878d',
  '\u8fdb\u51fa\u53e3',
  '\u5916\u6c47',
  '\u6d41\u52a8\u6027',
  '\u8d35\u91d1\u5c5e',
]

const SECTOR_MARKERS = [
  '\u677f\u5757',
  '\u6982\u5ff5',
  '\u5f02\u52a8',
  '\u7b97\u529b',
  '\u82af\u7247',
  '\u534a\u5bfc\u4f53',
  '\u4eba\u5de5\u667a\u80fd',
  'ai',
  '\u65b0\u80fd\u6e90',
  '\u9502\u7535',
  '\u533b\u836f',
  '\u6d88\u8d39',
  '\u767d\u9152',
  '\u673a\u5668\u4eba',
  '\u519b\u5de5',
  '\u7ea2\u5229',
  '\u6709\u8272',
  '\u94f6\u884c',
  '\u5238\u5546',
  '\u5149\u4f0f',
  '\u4f4e\u7a7a',
  '\u56fa\u6001\u7535\u6c60',
  '\u79d1\u6280\u80a1',
  'etf',
]

const HIGH_IMPACT_MARKERS = [
  '\u91cd\u78c5',
  '\u7a81\u53d1',
  '\u6da8\u505c',
  '\u8dcc\u505c',
  '\u66b4\u6da8',
  '\u66b4\u8dcc',
  '\u8df3\u6c34',
  '\u65b0\u9ad8',
  '\u65b0\u4f4e',
  '\u964d\u51c6',
  '\u964d\u606f',
  '\u52a0\u606f',
  '\u7f8e\u8054\u50a8',
  '\u592e\u884c',
  '\u653f\u6cbb\u5c40',
  '\u5173\u7a0e',
  '\u56de\u8d2d',
  '\u8d85\u9884\u671f',
]

const ROUTINE_FILLER_MARKERS = [
  '\u5927\u5b97\u4ea4\u6613',
  '\u878d\u8d44\u878d\u5238',
  '\u4e24\u878d\u4f59\u989d',
  '\u9f99\u864e\u699c\u6570\u636e',
]

export function classifyPulseSentiment(
  title: string,
  summary: string
): PulseSentiment {
  const titleLower = title.toLowerCase()
  const summaryLower = summary.toLowerCase()
  let bullish = 0
  let bearish = 0

  for (const marker of BULLISH_MARKERS) {
    if (titleLower.includes(marker)) bullish += 2
    else if (summaryLower.includes(marker)) bullish += 1
  }
  for (const marker of BEARISH_MARKERS) {
    if (titleLower.includes(marker)) bearish += 2
    else if (summaryLower.includes(marker)) bearish += 1
  }

  if (bullish > bearish) return 'bullish'
  if (bearish > bullish) return 'bearish'
  return 'neutral'
}

export function classifyPulseCategory(
  title: string,
  summary: string,
  kind: IntelKind
): PulseCategory {
  if (kind === 'rumor') return 'rumor'
  const haystack = `${title} ${summary}`.toLowerCase()
  if (POLICY_MARKERS.some((marker) => haystack.includes(marker))) return 'policy'
  if (MACRO_MARKERS.some((marker) => haystack.includes(marker))) return 'macro'
  if (SECTOR_MARKERS.some((marker) => haystack.includes(marker))) return 'sector'
  return 'market'
}

export function detectPulseScopes(title: string, summary: string): string[] {
  const haystack = `${title} ${summary}`.toLowerCase()
  const scopes: string[] = []
  if (
    ['a\u80a1', '\u6caa\u6307', '\u6df1\u6210\u6307', '\u521b\u4e1a\u677f', '\u79d1\u521b', '\u5317\u4ea4\u6240', '\u4e0a\u8bc1', '\u6caa\u6df1', '\u4e2d\u8bc1', '\u592e\u884c', '\u8bc1\u76d1\u4f1a'].some(
      (m) => haystack.includes(m)
    )
  ) {
    scopes.push('CN')
  }
  if (['\u6e2f\u80a1', '\u6052\u751f', '\u6052\u6307', '\u6052\u79d1', '\u5357\u5411', '\u6e2f\u4ea4\u6240', '\u817e\u8baf', '\u963f\u91cc'].some((m) => haystack.includes(m))) {
    scopes.push('HK')
  }
  if (
    ['\u7f8e\u80a1', '\u7eb3\u65af\u8fbe\u514b', '\u7eb3\u6307', '\u6807\u666e', '\u9053\u6307', '\u7f8e\u8054\u50a8', '\u534e\u5c14\u8857', '\u7f8e\u503a', '\u4e2d\u6982', 'nasdaq', 'fomc', 'fed'].some(
      (m) => haystack.includes(m)
    )
  ) {
    scopes.push('US')
  }
  if (
    ['\u9ec4\u91d1', '\u539f\u6cb9', '\u7f8e\u5143', '\u6c47\u7387', '\u975e\u519c', 'cpi', 'gdp', '\u5730\u7f18', '\u592e\u884c', '\u7f8e\u8054\u50a8', '\u5173\u7a0e'].some(
      (m) => haystack.includes(m)
    )
  ) {
    scopes.push('MACRO')
  }
  return scopes.length ? scopes : ['CN']
}

function titleFingerprint(title: string): string {
  return title
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
}

function isNearDuplicateTitle(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b || a.includes(b) || b.includes(a)) return true
  if (a.length < 6 || b.length < 6) return false
  const bigramsA = new Set<string>()
  for (let i = 0; i < a.length - 1; i += 1) bigramsA.add(a.slice(i, i + 2))
  let overlap = 0
  const totalB = b.length - 1
  for (let i = 0; i < totalB; i += 1) {
    if (bigramsA.has(b.slice(i, i + 2))) overlap += 1
  }
  const similarity = (2 * overlap) / (bigramsA.size + totalB)
  return similarity >= 0.68
}

function pulseId(item: MobileIntelItem): string {
  const seed = item.url || `${item.source}:${titleFingerprint(item.title)}`
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `pulse-${(hash >>> 0).toString(36)}`
}

export function rankMarketPulse(
  items: MobileIntelItem[],
  options: {
    targets?: PulseTarget[]
    nowMs?: number
    limit?: number
  } = {}
): MarketPulseItem[] {
  const nowMs = options.nowMs ?? Date.now()
  const limit = Math.max(1, options.limit ?? 5)
  const targets = options.targets ?? []

  const preparedTargets = targets.map((target) => ({
    ...target,
    codeLower: target.symbol.trim().toLowerCase(),
    nameLower: target.name.trim().toLowerCase(),
    keyword: extractSearchKeyword(target.name, target.asset_type),
    keywordLower: extractSearchKeyword(target.name, target.asset_type).toLowerCase(),
  }))
  const userMarkets = new Set(
    targets.map((target) => (target.market === 'FUND' ? 'CN' : target.market))
  )

  // Step 1: filter stale & dedupe by URL and near-duplicate title
  const dedupedByKey = new Map<string, MobileIntelItem>()
  for (const item of items) {
    if (!item.title.trim()) continue
    if (recencyScore(item.published_at, nowMs) < 0) continue
    const key = (item.url || `${item.source}:${titleFingerprint(item.title)}`)
      .split('#', 1)[0]
      .replace(/\/+$/, '')
    const existing = dedupedByKey.get(key)
    if (!existing || (item.published_at ?? '') > (existing.published_at ?? '')) {
      dedupedByKey.set(key, item)
    }
  }

  // Step 2: score each candidate
  const candidates: Array<{ item: MarketPulseItem; fp: string }> = []
  for (const raw of dedupedByKey.values()) {
    const titleLower = raw.title.toLowerCase()
    const summaryLower = raw.summary.toLowerCase()
    const sentiment = classifyPulseSentiment(raw.title, raw.summary)
    const category = classifyPulseCategory(raw.title, raw.summary, raw.kind)
    const scopeTags = detectPulseScopes(raw.title, raw.summary)

    let matchScore = 0
    const matchedNames: string[] = []
    let matchedInstrumentId: number | null = null

    for (const target of preparedTargets) {
      let hit = 0
      if (target.codeLower && target.codeLower.length >= 3) {
        if (titleLower.includes(target.codeLower)) hit = Math.max(hit, 46)
        else if (summaryLower.includes(target.codeLower)) hit = Math.max(hit, 30)
      }
      if (target.nameLower && target.nameLower.length >= 2) {
        if (titleLower.includes(target.nameLower)) hit = Math.max(hit, 44)
        else if (summaryLower.includes(target.nameLower)) hit = Math.max(hit, 28)
      }
      if (
        target.keywordLower &&
        target.keywordLower.length >= 2 &&
        target.keywordLower !== target.nameLower
      ) {
        if (titleLower.includes(target.keywordLower)) hit = Math.max(hit, 36)
        else if (summaryLower.includes(target.keywordLower)) hit = Math.max(hit, 22)
      }
      if (hit > 0) {
        if (hit > matchScore) {
          matchScore = hit
          matchedInstrumentId = target.instrument_id
        }
        const label =
          target.asset_type === 'stock'
            ? target.name
            : target.keyword || target.name
        if (!matchedNames.includes(label)) {
          matchedNames.push(label)
        }
      }
    }

    const scopeBonus = scopeTags.some((scope) => userMarkets.has(scope)) ? 12 : 0
    const categoryBonus =
      category === 'policy'
        ? 16
        : category === 'macro'
          ? 14
          : category === 'sector'
            ? 12
            : 8
    const sentimentBonus = sentiment === 'neutral' ? 0 : 6
    const impactBonus = HIGH_IMPACT_MARKERS.some(
      (marker) => titleLower.includes(marker) || summaryLower.includes(marker)
    )
      ? 10
      : 0
    const fillerPenalty = ROUTINE_FILLER_MARKERS.some((marker) =>
      titleLower.includes(marker)
    )
      ? -22
      : 0
    const recency = Math.max(0, recencyScore(raw.published_at, nowMs))
    const kindBonus = raw.kind === 'official' ? 6 : raw.kind === 'media' ? 3 : 2

    const totalScore = Math.max(
      0,
      Math.min(
        100,
        matchScore +
          scopeBonus +
          categoryBonus +
          sentimentBonus +
          impactBonus +
          fillerPenalty +
          recency +
          kindBonus
      )
    )

    candidates.push({
      fp: titleFingerprint(raw.title),
      item: {
        id: pulseId(raw),
        title: raw.title,
        summary: raw.summary || raw.title,
        url: raw.url,
        source: raw.source,
        published_at: raw.published_at,
        sentiment,
        category,
        kind: raw.kind,
        scope_tags: scopeTags,
        matched_names: matchedNames.slice(0, 2),
        matched_instrument_id: matchedInstrumentId,
        score: totalScore,
      },
    })
  }

  candidates.sort((a, b) => {
    if (b.item.score !== a.item.score) return b.item.score - a.item.score
    return (b.item.published_at ?? '').localeCompare(a.item.published_at ?? '')
  })

  // Step 3: deduplicate near-identical titles
  const uniqueCandidates: Array<{ item: MarketPulseItem; fp: string }> = []
  for (const candidate of candidates) {
    if (uniqueCandidates.some((kept) => isNearDuplicateTitle(kept.fp, candidate.fp))) {
      continue
    }
    uniqueCandidates.push(candidate)
  }

  // Step 4: prioritize user-matched items first (capped at 2 per target for diversity),
  // then backfill remaining slots up to limit with market-wide events.
  const matchedPool = uniqueCandidates.filter(
    (entry) => entry.item.matched_names.length > 0
  )
  const marketPool = uniqueCandidates.filter(
    (entry) => entry.item.matched_names.length === 0
  )

  const picked: MarketPulseItem[] = []
  const perTargetCount = new Map<string, number>()
  const overflowMatched: MarketPulseItem[] = []

  for (const entry of matchedPool) {
    if (picked.length >= limit) break
    const primary = entry.item.matched_names[0] ?? ''
    const seen = perTargetCount.get(primary) ?? 0
    if (seen < 2) {
      picked.push(entry.item)
      perTargetCount.set(primary, seen + 1)
    } else {
      overflowMatched.push(entry.item)
    }
  }

  for (const entry of marketPool) {
    if (picked.length >= limit) break
    picked.push(entry.item)
  }

  for (const item of overflowMatched) {
    if (picked.length >= limit) break
    picked.push(item)
  }

  return picked
}

const PULSE_FALLBACK_QUERY =
  'A\u80a1 \u6e2f\u7f8e\u80a1 \u5e02\u573a\u70ed\u70b9 \u5927\u4e8b\u4ef6 \u60c5\u7eea'

export async function fetchMarketPulse(options: {
  targets?: PulseTarget[]
  newsSettings?: NewsSettings
  nowMs?: number
  limit?: number
  http?: IntelHttpFetcher
}): Promise<MarketPulsePayload> {
  const nowMs = options.nowMs ?? Date.now()
  const limit = Math.max(1, options.limit ?? 5)
  const targets = options.targets ?? []
  const newsSettings: NewsSettings = options.newsSettings ?? {
    enabled: true,
    provider: 'eastmoney',
    api_key: '',
  }
  const http = options.http ?? nativeHttpRequest
  const asOf = new Date(nowMs).toISOString()

  if (!newsSettings.enabled) {
    return {
      items: [],
      as_of: asOf,
      source: newsSettings.provider || 'eastmoney',
      freshness: 'live',
      disabled: true,
    }
  }

  // Pick up to 3 distinct keywords from user watchlist/portfolio for targeted lookup
  const seenKeywords = new Set<string>()
  const targetKeywords: string[] = []
  for (const target of targets) {
    const keyword = extractSearchKeyword(target.name, target.asset_type)
    if (!keyword || seenKeywords.has(keyword)) continue
    seenKeywords.add(keyword)
    targetKeywords.push(keyword)
    if (targetKeywords.length >= 3) break
  }

  const useExternal =
    newsSettings.provider !== 'eastmoney' && Boolean(newsSettings.api_key.trim())
  const externalQuery = targetKeywords.length
    ? `${targetKeywords.slice(0, 2).join(' ')} ${PULSE_FALLBACK_QUERY}`
    : PULSE_FALLBACK_QUERY

  const [fastRes, targetRes, extRes] = await Promise.all([
    fetchEastmoneyFastNews(http)
      .then((items) => ({ ok: true as const, items }))
      .catch(() => ({ ok: false as const, items: [] as MobileIntelItem[] })),
    Promise.allSettled(
      targetKeywords.map((keyword) => fetchEastmoneyNews(keyword, http))
    ),
    useExternal
      ? fetchExternalSearch(
          externalQuery,
          newsSettings.provider,
          newsSettings.api_key,
          http
        )
          .then((items) => ({ ok: true as const, items }))
          .catch(() => ({ ok: false as const, items: [] as MobileIntelItem[] }))
      : Promise.resolve({ ok: false as const, items: [] as MobileIntelItem[] }),
  ])

  const raw: MobileIntelItem[] = []
  let hasEastmoney = false
  if (fastRes.ok) {
    raw.push(...fastRes.items)
    if (fastRes.items.length > 0) hasEastmoney = true
  }
  for (const result of targetRes) {
    if (result.status === 'fulfilled') {
      raw.push(...result.value)
      if (result.value.length > 0) hasEastmoney = true
    }
  }
  const hasExternal = extRes.ok && extRes.items.length > 0
  if (hasExternal) {
    raw.push(...extRes.items)
  }

  const source =
    hasEastmoney && hasExternal
      ? `eastmoney+${newsSettings.provider}`
      : hasExternal
        ? newsSettings.provider
        : 'eastmoney'
  const anySuccess = fastRes.ok || extRes.ok || targetRes.some((r) => r.status === 'fulfilled')

  const ranked = rankMarketPulse(raw, { targets, nowMs, limit })
  return {
    items: ranked,
    as_of: asOf,
    source,
    freshness: anySuccess && ranked.length > 0 ? 'live' : 'stale',
  }
}
