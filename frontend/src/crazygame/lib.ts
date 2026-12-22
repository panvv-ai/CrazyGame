export type Language = 'zh-CN' | 'en-US'
export type ChartRange = '1m' | '3m' | '1y' | '3y' | 'all'
export type InstrumentScope =
  | 'stock_cn'
  | 'stock_hk'
  | 'stock_us'
  | 'fund_listed'
  | 'fund_open_end'
  | 'gold'

export function instrumentScope(instrument: {
  market: string
  asset_type: string
}): InstrumentScope {
  if (instrument.asset_type === 'gold' || instrument.market === 'GOLD') return 'gold'
  if (instrument.asset_type === 'listed_etf') return 'fund_listed'
  if (instrument.asset_type === 'open_end_fund') return 'fund_open_end'
  if (instrument.asset_type === 'stock') {
    const market = instrument.market.toLowerCase()
    if (market === 'cn' || market === 'hk' || market === 'us') {
      return `stock_${market}` as InstrumentScope
    }
  }
  throw new Error(`Unsupported instrument scope: ${instrument.market}/${instrument.asset_type}`)
}

export function resolveInitialLanguage(stored: string | null): Language {
  return stored === 'en-US' ? 'en-US' : 'zh-CN'
}

export const SCOPE_LABELS: Record<string, string> = {
  '': 'portfolios.scopeUndecided',
  cn: 'market.CN',
  hk: 'market.HK',
  us: 'market.US',
  fund_open_end: 'asset.open_end_fund',
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
}

export function changeClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return 'market-flat'
  return value > 0 ? 'market-up' : 'market-down'
}

export function formatMoney(value: number | null | undefined, currency: string, language: Language): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '--'
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value)
}

export function priceDecimals(assetType?: string): number {
  if (assetType === 'open_end_fund') return 4
  if (assetType === 'listed_etf') return 3
  return 2
}

export function formatUnitPrice(
  value: number | null | undefined,
  assetType?: string
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  return value.toFixed(priceDecimals(assetType))
}

export function formatQuantity(
  value: number | null | undefined,
  maxDecimals = 6
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  const factor = 10 ** maxDecimals
  const rounded = Math.round(value * factor) / factor
  if (Math.abs(rounded) < 1e-9) return '0'
  return rounded.toFixed(maxDecimals).replace(/\.?0+$/, '')
}

export function formatDateTime(value: string | null | undefined, language: Language): string {
  if (!value) return '--'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function chartRangeDays(range: ChartRange): number {
  if (range === '1m') return 31
  if (range === '3m') return 92
  if (range === '3y') return 1095
  if (range === 'all') return 3650
  return 365
}

export function currencyTotals(
  rows: Array<{ currency: string; market_value: number | null }>
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const row of rows) {
    if (row.market_value === null) continue
    result[row.currency] = (result[row.currency] ?? 0) + row.market_value
  }
  return result
}

export interface PortfolioCurrencySnapshot {
  currency: string
  dayChange: number | null
  coverage: number
  marketValue: number
}

export function portfolioCurrencySnapshots(
  rows: Array<{
    currency: string
    market_value: number | null
    quote?: { change_pct: number | null } | null
  }>
): PortfolioCurrencySnapshot[] {
  const groups = new Map<
    string,
    { totalValue: number; availableValue: number; weightedChange: number }
  >()
  for (const row of rows) {
    if (row.market_value === null || !Number.isFinite(row.market_value)) continue
    const value = Math.max(0, row.market_value)
    if (value === 0) continue
    const current = groups.get(row.currency) ?? {
      totalValue: 0,
      availableValue: 0,
      weightedChange: 0,
    }
    current.totalValue += value
    if (row.quote?.change_pct !== null && row.quote?.change_pct !== undefined) {
      current.availableValue += value
      current.weightedChange += value * row.quote.change_pct
    }
    groups.set(row.currency, current)
  }
  return [...groups.entries()].map(([currency, value]) => ({
    currency,
    dayChange:
      value.availableValue > 0
        ? value.weightedChange / value.availableValue
        : null,
    coverage:
      value.totalValue > 0 ? value.availableValue / value.totalValue : 0,
    marketValue: value.totalValue,
  }))
}

export function moveItem<T extends { id: number }>(
  items: T[],
  sourceId: number,
  targetId: number
): T[] {
  if (sourceId === targetId) return items
  const sourceIndex = items.findIndex((item) => item.id === sourceId)
  const targetIndex = items.findIndex((item) => item.id === targetId)
  if (sourceIndex < 0 || targetIndex < 0) return items
  const next = [...items]
  const [moved] = next.splice(sourceIndex, 1)
  const insertionIndex = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
  next.splice(insertionIndex, 0, moved)
  return next
}

export function seriesViewState(
  points: Array<{ date: string; value: number }>,
  loading: boolean,
  error: string
): 'loading' | 'error' | 'empty' | 'ready' {
  if (loading) return 'loading'
  if (error) return 'error'
  return points.length > 1 ? 'ready' : 'empty'
}

export function latestSeriesChange(
  points: Array<{ date: string; value: number }>
): number | null {
  if (points.length < 2) return null
  const previous = points[points.length - 2].value
  const current = points[points.length - 1].value
  if (!Number.isFinite(previous) || previous <= 0 || !Number.isFinite(current)) {
    return null
  }
  const previousTime = Date.parse(`${points[points.length - 2].date}T00:00:00Z`)
  const currentTime = Date.parse(`${points[points.length - 1].date}T00:00:00Z`)
  if (
    !Number.isFinite(previousTime) ||
    !Number.isFinite(currentTime) ||
    currentTime - previousTime > 5 * 24 * 60 * 60 * 1000
  ) {
    return null
  }
  return (current / previous - 1) * 100
}

export function quantityUnitKey(assetType?: string): string {
  if (assetType === 'gold') return 'portfolios.unitGold'
  if (assetType === 'open_end_fund') return 'portfolios.unitFund'
  return 'portfolios.unitStock'
}

export function freshnessLabelKey(freshness: string): string {
  if (freshness === 'estimated') return 'freshness.estimated'
  if (freshness === 'official_nav') return 'freshness.officialNav'
  if (freshness === 'reference') return 'freshness.reference'
  if (freshness === 'stale') return 'freshness.stale'
  if (freshness === 'delayed') return 'freshness.delayed'
  return 'freshness.live'
}

