import type { PortfolioReport, PortfolioScope, Quote } from './types'

export const PORTFOLIO_CURRENCY: Record<string, string> = {
  cn: 'CNY',
  hk: 'HKD',
  us: 'USD',
  fund_open_end: 'CNY',
}

export interface TradeLike {
  id?: number
  instrument_id: number
  side: 'buy' | 'sell'
  trade_date: string
  quantity: number
  amount: number
  price: number
}

export interface PositionState {
  instrument_id: number
  quantity: number
  cost_basis: number
  realized: number
}

export interface SeriesPoint {
  date: string
  value: number
  daily_return: number
}

export function portfolioScopeOf(
  instrument: { market: string; asset_type: string }
): PortfolioScope {
  if (instrument.asset_type === 'open_end_fund') return 'fund_open_end'
  if (instrument.asset_type === 'gold' || instrument.market === 'GOLD') {
    return 'cn'
  }
  if (instrument.asset_type === 'listed_etf') {
    if (instrument.market !== 'CN') throw new Error('unsupported_portfolio_scope')
    return 'cn'
  }
  if (instrument.asset_type === 'stock' && ['CN', 'HK', 'US'].includes(instrument.market)) {
    return instrument.market.toLowerCase() as PortfolioScope
  }
  throw new Error('unsupported_portfolio_scope')
}

export function singlePortfolioScope(
  instruments: Array<{ market: string; asset_type: string }>
): PortfolioScope {
  const scopes = new Set(instruments.map(portfolioScopeOf))
  if (scopes.size !== 1) throw new Error('mixed_scope')
  return [...scopes][0]
}

export const QTY_EPSILON = 1e-6
export const AMOUNT_CENT_TOLERANCE = 0.005

export function averageCost(position: PositionState): number {
  return position.quantity > 0 ? position.cost_basis / position.quantity : 0
}

export function positionsFromTrades(
  trades: TradeLike[]
): Map<number, PositionState> {
  const sorted = [...trades].sort((a, b) => {
    const byDate = a.trade_date.localeCompare(b.trade_date)
    if (byDate !== 0) return byDate
    return (a.id ?? 0) - (b.id ?? 0)
  })
  const positions = new Map<number, PositionState>()
  for (const trade of sorted) {
    const position = positions.get(trade.instrument_id) ?? {
      instrument_id: trade.instrument_id,
      quantity: 0,
      cost_basis: 0,
      realized: 0,
    }
    if (trade.side === 'buy') {
      position.quantity += trade.quantity
      position.cost_basis += trade.amount
    } else if (trade.side === 'sell') {
      if (trade.quantity > position.quantity + QTY_EPSILON) {
        throw new Error('insufficient_position')
      }
      const remaining = position.quantity - trade.quantity
      if (remaining <= QTY_EPSILON) {
        position.realized += trade.amount - position.cost_basis
        position.quantity = 0
        position.cost_basis = 0
      } else {
        const costSold = position.cost_basis * (trade.quantity / position.quantity)
        position.quantity = remaining
        position.cost_basis -= costSold
        position.realized += trade.amount - costSold
      }
    } else {
      throw new Error('unsupported_trade_side')
    }
    positions.set(trade.instrument_id, position)
  }
  return positions
}

export function cashBalance(trades: TradeLike[], capital: number | null): number {
  if (capital === null || capital === undefined) return 0
  let cents = Math.round(capital * 100)
  for (const trade of trades) {
    const tradeCents = Math.round(trade.amount * 100)
    if (trade.side === 'buy') cents -= tradeCents
    if (trade.side === 'sell') cents += tradeCents
  }
  return cents / 100
}

export function priceAt(
  history: Map<string, number> | undefined,
  day: string
): number | null {
  if (!history) return null
  let best: string | null = null
  for (const date of history.keys()) {
    if (date <= day && (best === null || date > best)) best = date
  }
  return best === null ? null : history.get(best) ?? null
}

export function seriesFromPrices(
  trades: TradeLike[],
  prices: Map<number, Map<string, number>>,
  capital: number | null
): SeriesPoint[] {
  const allDates = new Set<string>()
  for (const history of prices.values()) {
    for (const date of history.keys()) allDates.add(date)
  }
  const firstTrade = trades.reduce<string | null>(
    (first, trade) => (first === null || trade.trade_date < first ? trade.trade_date : first),
    null
  )
  const orderedDates = [...allDates]
    .filter((date) => firstTrade === null || date >= firstTrade)
    .sort()
  if (!orderedDates.length) return []

  const output: SeriesPoint[] = []
  let previousTotal: number | null = null
  let value = 100
  for (const day of orderedDates) {
    const active = trades.filter((trade) => trade.trade_date <= day)
    let positions: Map<number, PositionState>
    try {
      positions = positionsFromTrades(active)
    } catch {
      continue
    }
    let marketValue = 0
    for (const [instrumentId, position] of positions) {
      const price = priceAt(prices.get(instrumentId), day)
      if (price === null) continue
      marketValue += position.quantity * price
    }
    const total = marketValue + cashBalance(active, capital)
    if (previousTotal === null) {
      output.push({ date: day, value: 100, daily_return: 0 })
      previousTotal = total
      continue
    }
    let flow = 0
    if (capital === null) {
      for (const trade of active) {
        if (trade.trade_date !== day) continue
        flow += trade.side === 'buy' ? trade.amount : -trade.amount
      }
    }
    let dailyReturn = 0
    if (previousTotal > 0) {
      dailyReturn = (total - flow) / previousTotal - 1
      value = value * (1 + dailyReturn)
    }
    output.push({ date: day, value, daily_return: dailyReturn })
    previousTotal = total
  }
  return output
}

export function positiveStreak(points: SeriesPoint[]): number {
  let streak = 0
  for (let index = points.length - 1; index >= 0; index -= 1) {
    if (points[index].daily_return > 0) streak += 1
    else break
  }
  return streak
}

export interface PortfolioMetrics {
  market_value: number
  total_value: number
  cash: number
  cash_overdrawn: boolean
  position_ratio: number | null
  day_change: number
  day_change_pct: number | null
  total_pnl: number
  total_pnl_pct: number | null
  realized_pnl: number
  invested: number
  position_count: number
}

export function computeMetrics(
  trades: TradeLike[],
  quotes: Map<number, Quote | null | undefined>,
  capital: number | null
): PortfolioMetrics {
  const positions = positionsFromTrades(trades)
  let marketValue = 0
  let dayChange = 0
  let unrealized = 0
  let costBasis = 0
  let realized = 0
  for (const position of positions.values()) {
    realized += position.realized
    if (position.quantity <= 0) continue
    const quote = quotes.get(position.instrument_id)
    if (!quote || quote.current_price === null) continue
    const value = position.quantity * quote.current_price
    marketValue += value
    unrealized += value - position.cost_basis
    costBasis += position.cost_basis
    if (quote.previous_close) {
      dayChange += position.quantity * (quote.current_price - quote.previous_close)
    }
  }
  const cash = cashBalance(trades, capital)
  const totalValue = marketValue + cash
  const totalPnl = unrealized + realized
  const base = marketValue - dayChange
  return {
    market_value: round(marketValue, 2),
    total_value: round(totalValue, 2),
    cash: round(cash, 2),
    cash_overdrawn: cash < 0,
    position_ratio: totalValue > 0 ? round(marketValue / totalValue, 4) : null,
    day_change: round(dayChange, 2),
    day_change_pct: base > 0 ? round((dayChange / base) * 100, 4) : null,
    total_pnl: round(totalPnl, 2),
    total_pnl_pct: costBasis > 0 ? round((totalPnl / costBasis) * 100, 4) : null,
    realized_pnl: round(realized, 2),
    invested: round(costBasis, 2),
    position_count: [...positions.values()].filter((item) => item.quantity > 0).length,
  }
}

export function buildReportPayload(
  detail: {
    id: number
    market_value: number
    total_value: number
    day_change: number
    day_change_pct: number | null
    total_pnl_pct: number | null
    position_ratio: number | null
    positions: Array<{
      instrument_id: number
      name: string
      symbol: string
      weight: number | null
      quote: Quote | null
    }>
  },
  streak: number,
  rankingPosition: number | null,
  rankingTotal: number,
  analysis?: PortfolioReport['payload']['analysis']
): PortfolioReport['payload'] {
  const freshness = new Set<string>()
  for (const item of detail.positions) {
    if (item.quote?.freshness) freshness.add(item.quote.freshness)
  }
  let fundFreshness: PortfolioReport['payload']['fund_freshness'] = 'official_nav'
  if (freshness.has('estimated') && freshness.size > 1) fundFreshness = 'mixed'
  else if (freshness.has('estimated')) fundFreshness = 'estimated'
  return {
    market_value: detail.market_value,
    total_value: detail.total_value,
    day_pnl: detail.day_change,
    day_pnl_pct: detail.day_change_pct,
    total_pnl_pct: detail.total_pnl_pct,
    position_ratio: detail.position_ratio,
    streak,
    ranking_position: rankingPosition,
    ranking_total: rankingTotal,
    fund_freshness: fundFreshness,
    members: detail.positions.map((item) => ({
      instrument_id: item.instrument_id,
      name: item.name,
      symbol: item.symbol,
      weight: item.weight,
      change_pct: item.quote?.change_pct ?? null,
    })),
    ...(analysis ? { analysis } : {}),
  }
}

export function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
