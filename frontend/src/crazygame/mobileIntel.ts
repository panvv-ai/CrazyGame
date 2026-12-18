import { nativeHttpRequest, type NativeHttpResult } from './native'
import type { NewsSettings } from './types'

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
