import type { PortfolioIntelBundle, IntelKind } from './mobileIntel'
import type { PortfolioReport, PortfolioScope } from './types'

const TRADING_DAYS = 252
const CORRELATION_WINDOW = 60
const SINGLE_POSITION_CAP_PCT = 20
const MIN_TRIM_DELTA_PCT = 2.0
const MIN_TRIM_AMOUNT: Record<string, number> = {
  USD: 70,
  HKD: 500,
  CNY: 500,
}

export type HealthGrade = 'unhealthy' | 'pass' | 'good' | 'perfect'
export type ReportActionLevel = 'rebalance' | 'watch' | 'steady'
export type ActionCardKind = 'trim' | 'add' | 'build' | 'watch' | 'hold'
export type IntelImpact = 'positive' | 'negative' | 'neutral' | 'rumor'

export interface ReportHistoryPoint {
  date: string
  value: number
}

export interface ReportHoldingInput {
  instrument_id: number
  name: string
  symbol: string
  market: string
  asset_type: string
  quantity: number
  average_cost: number
  current_price: number | null
  market_value: number | null
  weight: number | null
  change_pct: number | null
  history: ReportHistoryPoint[]
}

export interface ReportTradeInput {
  instrument_id: number
  name: string
  symbol: string
  side: 'buy' | 'sell'
  quantity: number
  amount: number | null
  trade_date: string
}

export interface PreviousReportSnapshot {
  trade_date: string
  health_score: number
  position_pct: number
  holding_symbols: string[]
  prev_headline?: string
  prev_new_industries?: string[]
}

export interface ReportDiff {
  prev_trade_date: string
  score_delta: number
  position_delta: number
  structure_unchanged: boolean
  prev_headline?: string
  prev_new_industries?: string[]
}

export interface ReportAnalysisInput {
  currency: string
  scope: PortfolioScope
  trade_date: string
  market_value: number
  total_value: number
  cash: number
  day_pnl: number
  day_pnl_pct: number | null
  total_pnl_pct: number | null
  holdings: ReportHoldingInput[]
  trades: ReportTradeInput[]
  previous_report?: PreviousReportSnapshot | null
}

export interface HoldingSnapshot {
  instrument_id: number
  name: string
  symbol: string
  market: string
  asset_type: string
  equity_weight_pct: number
  total_weight_pct: number
  change_pct: number | null
  volatility_pct: number | null
}

export interface CorrelationPair {
  a_name: string
  b_name: string
  rho: number
  a_total_pct: number
  b_total_pct: number
}

export interface HealthFactor {
  key: string
  points: number
  params: Record<string, string | number>
}

export interface RebalanceAction {
  kind: 'trim' | 'hold'
  instrument_id: number
  name: string
  symbol: string
  current_pct: number
  target_pct: number
  quantity: number
  amount: number
}

export interface ReportAnalysis {
  currency: string
  scope: PortfolioScope
  trade_date: string
  position_pct: number
  cash_pct: number
  holding_count: number
  top1_pct: number
  top2_pct: number
  top3_pct: number
  equity_top1_pct: number
  equity_top2_pct: number
  equity_top3_pct: number
  effective_holdings: number
  holdings: HoldingSnapshot[]
  correlations: CorrelationPair[]
  correlation_days: number
  portfolio_volatility_pct: number | null
  today_trades: ReportTradeInput[]
  health_score: number
  health_grade: HealthGrade
  factors: HealthFactor[]
  rebalance_actions: RebalanceAction[]
  watch_actions: RebalanceAction[]
  deployable_pct: number
  new_position_cap_pct: number
  diff?: ReportDiff
}

export interface NewPositionSuggestion {
  industry: string
  weight_pct: number
  reason: string
  instruments: Array<{ name: string; symbol: string }>
}

export interface ActionCard {
  action: ActionCardKind
  priority: 'high' | 'medium' | 'low'
  target: string
  symbol?: string
  summary: string
  detail: string
  quantity_hint?: string
  catalyst_kind?: IntelKind | null
}

export interface IntelHighlight {
  target: string
  title: string
  source: string
  kind: IntelKind
  impact: IntelImpact
  note: string
}

export interface ReportNarrative {
  action_level?: ReportActionLevel
  headline?: string
  action_items?: ActionCard[]
  today_trades_review?: string
  intel_highlights?: IntelHighlight[]
  structure_summary?: string
  position_review?: string
  new_positions: NewPositionSuggestion[]
}

export interface StructuredReport {
  version: 2
  action_level: ReportActionLevel
  headline: string
  action_items: ActionCard[]
  today_trades_review: string
  intel_highlights: IntelHighlight[]
  structure_summary: string
  new_positions: NewPositionSuggestion[]
  score_delta: number | null
  structure_unchanged: boolean
  news_count: number
  news_provider: string
}

export interface FeishuInteractiveCard {
  schema: '2.0'
  config: {
    width_mode: 'fill'
  }
  header: {
    template: 'red' | 'orange' | 'green' | 'blue'
    title: { tag: 'plain_text'; content: string }
    subtitle?: { tag: 'plain_text'; content: string }
  }
  body: {
    elements: Array<Record<string, unknown>>
  }
}

type Translate = (key: string, params?: Record<string, string | number>) => string

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function pct(value: number, digits = 1) {
  return Number.isFinite(value) ? value.toFixed(digits) : '--'
}

function dailyReturns(history: ReportHistoryPoint[]): Map<string, number> {
  const output = new Map<string, number>()
  const ordered = [...history].sort((a, b) => a.date.localeCompare(b.date))
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1].value
    const current = ordered[index].value
    if (previous > 0 && current > 0) {
      output.set(ordered[index].date, current / previous - 1)
    }
  }
  return output
}

function pearson(a: Map<string, number>, b: Map<string, number>): number | null {
  const dates = [...a.keys()]
    .filter((date) => b.has(date))
    .sort()
    .slice(-CORRELATION_WINDOW)
  if (dates.length < 20) return null
  const xs = dates.map((date) => a.get(date) as number)
  const ys = dates.map((date) => b.get(date) as number)
  const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length
  const meanY = ys.reduce((sum, value) => sum + value, 0) / ys.length
  let covariance = 0
  let varianceX = 0
  let varianceY = 0
  for (let index = 0; index < xs.length; index += 1) {
    const dx = xs[index] - meanX
    const dy = ys[index] - meanY
    covariance += dx * dy
    varianceX += dx * dx
    varianceY += dy * dy
  }
  if (varianceX <= 0 || varianceY <= 0) return null
  return covariance / Math.sqrt(varianceX * varianceY)
}

function annualizedVolatility(returns: Map<string, number>): number | null {
  const values = [...returns.values()]
  if (values.length < 20) return null
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, values.length - 1)
  return Math.sqrt(variance * TRADING_DAYS)
}

function portfolioVolatility(
  holdings: Array<{ total_pct: number; returns: Map<string, number> }>
): number | null {
  const active = holdings.filter((item) => item.total_pct >= 1 && item.returns.size)
  if (active.length < 2) return null
  const dates = [...active[0].returns.keys()]
    .filter((date) => active.every((item) => item.returns.has(date)))
    .sort()
  if (dates.length < 20) return null
  const values: number[] = []
  for (const date of dates) {
    let value = 0
    for (const item of active) {
      value += (item.total_pct / 100) * (item.returns.get(date) as number)
    }
    values.push(value)
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, values.length - 1)
  return Math.sqrt(variance * TRADING_DAYS)
}

function gradeOf(score: number): HealthGrade {
  if (score < 60) return 'unhealthy'
  if (score < 80) return 'pass'
  if (score < 90) return 'good'
  return 'perfect'
}

function sameSymbolSet(a: string[], b: string[]): boolean {
  const sa = new Set(a.map((s) => s.toUpperCase()))
  const sb = new Set(b.map((s) => s.toUpperCase()))
  if (sa.size !== sb.size) return false
  for (const item of sa) {
    if (!sb.has(item)) return false
  }
  return true
}

function computeDiff(
  prev: PreviousReportSnapshot | null | undefined,
  score: number,
  positionPct: number,
  symbols: string[],
  todayTradesCount: number
): ReportDiff | undefined {
  if (!prev) return undefined
  const scoreDelta = score - prev.health_score
  const positionDelta = Number((positionPct - prev.position_pct).toFixed(1))
  const unchanged =
    todayTradesCount === 0 &&
    scoreDelta === 0 &&
    Math.abs(positionDelta) < 1.5 &&
    sameSymbolSet(symbols, prev.holding_symbols)
  return {
    prev_trade_date: prev.trade_date,
    score_delta: scoreDelta,
    position_delta: positionDelta,
    structure_unchanged: unchanged,
    ...(prev.prev_headline ? { prev_headline: prev.prev_headline } : {}),
    ...(prev.prev_new_industries?.length
      ? { prev_new_industries: prev.prev_new_industries }
      : {}),
  }
}

export function analyzePortfolioReport(input: ReportAnalysisInput): ReportAnalysis {
  const holdings = [...input.holdings].sort(
    (a, b) => (b.market_value ?? 0) - (a.market_value ?? 0)
  )
  const equityTotal = holdings.reduce(
    (sum, item) => sum + Math.max(0, item.market_value ?? 0),
    0
  )
  const totalValue = Math.max(
    input.total_value,
    equityTotal + Math.max(0, input.cash),
    0
  )
  const cashPct = totalValue > 0 ? (input.cash / totalValue) * 100 : 0
  const positionPct = totalValue > 0 ? (equityTotal / totalValue) * 100 : 0

  const snapshots: HoldingSnapshot[] = holdings.map((item) => {
    const value = Math.max(0, item.market_value ?? 0)
    const returns = dailyReturns(item.history)
    return {
      instrument_id: item.instrument_id,
      name: item.name,
      symbol: item.symbol,
      market: item.market,
      asset_type: item.asset_type,
      equity_weight_pct: equityTotal > 0 ? (value / equityTotal) * 100 : 0,
      total_weight_pct: totalValue > 0 ? (value / totalValue) * 100 : 0,
      change_pct: item.change_pct,
      volatility_pct: (() => {
        const volatility = annualizedVolatility(returns)
        return volatility === null ? null : volatility * 100
      })(),
    }
  })
  const sortedEquity = [...snapshots].sort(
    (a, b) => b.equity_weight_pct - a.equity_weight_pct
  )
  const sortedTotal = [...snapshots].sort(
    (a, b) => b.total_weight_pct - a.total_weight_pct
  )
  const top12 = sortedTotal.slice(0, 3)
  const top1Pct = top12[0]?.total_weight_pct ?? 0
  const top2Pct = top12.slice(0, 2).reduce((sum, item) => sum + item.total_weight_pct, 0)
  const top3Pct = top12.reduce((sum, item) => sum + item.total_weight_pct, 0)
  const equityTop1 = sortedEquity[0]?.equity_weight_pct ?? 0
  const equityTop2 = sortedEquity
    .slice(0, 2)
    .reduce((sum, item) => sum + item.equity_weight_pct, 0)
  const equityTop3 = sortedEquity
    .slice(0, 3)
    .reduce((sum, item) => sum + item.equity_weight_pct, 0)
  const hhi = snapshots.reduce(
    (sum, item) => sum + (item.equity_weight_pct / 100) ** 2,
    0
  )
  const effectiveHoldings = hhi > 0 ? 1 / hhi : 0

  const factorList: HealthFactor[] = []
  const addFactor = (
    key: string,
    points: number,
    params: Record<string, string | number> = {}
  ) => {
    if (points === 0) return
    factorList.push({ key, points, params })
  }

  if (!snapshots.length) {
    factorList.push({ key: 'factor.empty', points: 0, params: {} })
    const diff = computeDiff(
      input.previous_report,
      60,
      0,
      [],
      input.trades.length
    )
    return {
      currency: input.currency,
      scope: input.scope,
      trade_date: input.trade_date,
      position_pct: 0,
      cash_pct: Math.max(0, cashPct),
      holding_count: 0,
      top1_pct: 0,
      top2_pct: 0,
      top3_pct: 0,
      equity_top1_pct: 0,
      equity_top2_pct: 0,
      equity_top3_pct: 0,
      effective_holdings: 0,
      holdings: [],
      correlations: [],
      correlation_days: 0,
      portfolio_volatility_pct: null,
      today_trades: input.trades,
      health_score: 60,
      health_grade: 'pass',
      factors: factorList,
      rebalance_actions: [],
      watch_actions: [],
      deployable_pct: 0,
      new_position_cap_pct: 0,
      diff,
    }
  }

  if (top1Pct > 50) addFactor('factor.top1', -30, { pct: pct(top1Pct), points: -30 })
  else if (top1Pct > 40) addFactor('factor.top1', -25, { pct: pct(top1Pct), points: -25 })
  else if (top1Pct > 25) addFactor('factor.top1', -18, { pct: pct(top1Pct), points: -18 })
  else if (top1Pct > 15) addFactor('factor.top1', -10, { pct: pct(top1Pct), points: -10 })

  if (snapshots.length >= 2) {
    if (effectiveHoldings < 1.8)
      addFactor('factor.effective', -15, { count: effectiveHoldings.toFixed(1), points: -15 })
    else if (effectiveHoldings < 2.5)
      addFactor('factor.effective', -10, { count: effectiveHoldings.toFixed(1), points: -10 })
    else if (effectiveHoldings < 3)
      addFactor('factor.effective', -6, { count: effectiveHoldings.toFixed(1), points: -6 })
  }

  if (snapshots.length === 1) addFactor('factor.countFew', -15, { count: 1, points: -15 })
  else if (snapshots.length === 2) addFactor('factor.countFew', -8, { count: 2, points: -8 })
  else if (snapshots.length === 3) addFactor('factor.countFew', -3, { count: 3, points: -3 })
  else if (snapshots.length > 20) addFactor('factor.countMany', -8, { count: snapshots.length, points: -8 })
  else if (snapshots.length > 12) addFactor('factor.countMany', -5, { count: snapshots.length, points: -5 })

  const returnsById = new Map<number, Map<string, number>>()
  for (const item of holdings) {
    returnsById.set(item.instrument_id, dailyReturns(item.history))
  }

  const pairCandidates: CorrelationPair[] = []
  for (let index = 0; index < snapshots.length; index += 1) {
    for (let inner = index + 1; inner < snapshots.length; inner += 1) {
      const a = snapshots[index]
      const b = snapshots[inner]
      if (a.total_weight_pct < 3 || b.total_weight_pct < 3) continue
      const rho = pearson(
        returnsById.get(a.instrument_id) ?? new Map(),
        returnsById.get(b.instrument_id) ?? new Map()
      )
      if (rho === null) continue
      pairCandidates.push({
        a_name: a.name,
        b_name: b.name,
        rho,
        a_total_pct: a.total_weight_pct,
        b_total_pct: b.total_weight_pct,
      })
    }
  }
  pairCandidates.sort((a, b) => b.rho - a.rho)
  const overlaps = pairCandidates.filter((pair) => pair.rho >= 0.85)
  const related = pairCandidates.filter((pair) => pair.rho >= 0.7 && pair.rho < 0.85)
  let overlapPenalty = 0
  for (const pair of overlaps.slice(0, 2)) {
    if (overlapPenalty <= -20) break
    const points = Math.max(-10, -20 - overlapPenalty)
    overlapPenalty += points
    addFactor('factor.overlap', points, {
      a: pair.a_name,
      b: pair.b_name,
      rho: pair.rho.toFixed(2),
      days: CORRELATION_WINDOW,
      points,
    })
  }
  let relatedPenalty = 0
  for (const pair of related.slice(0, 2)) {
    if (relatedPenalty <= -12) break
    const points = Math.max(-6, -12 - relatedPenalty)
    relatedPenalty += points
    addFactor('factor.overlap', points, {
      a: pair.a_name,
      b: pair.b_name,
      rho: pair.rho.toFixed(2),
      days: CORRELATION_WINDOW,
      points,
    })
  }
  const correlationDays = [...returnsById.values()].reduce(
    (max, returns) => Math.max(max, returns.size),
    0
  )

  let volatilityPenalty = 0
  for (const item of snapshots) {
    if (item.volatility_pct === null) continue
    if (item.total_weight_pct < 5) continue
    if (item.volatility_pct >= 60 && item.total_weight_pct >= 10) {
      const points = volatilityPenalty > -20 ? -10 : 0
      if (points === 0) continue
      volatilityPenalty += points
      addFactor('factor.volatility', points, {
        name: item.name,
        vol: pct(item.volatility_pct, 0),
        weight: pct(item.total_weight_pct),
        points,
      })
    } else if (item.volatility_pct >= 45 && item.total_weight_pct >= 15) {
      const points = volatilityPenalty > -20 ? -6 : 0
      if (points === 0) continue
      volatilityPenalty += points
      addFactor('factor.volatility', points, {
        name: item.name,
        vol: pct(item.volatility_pct, 0),
        weight: pct(item.total_weight_pct),
        points,
      })
    }
  }

  const portfolioVol = portfolioVolatility(
    snapshots.map((item) => ({
      total_pct: item.total_weight_pct,
      returns: returnsById.get(item.instrument_id) ?? new Map(),
    }))
  )
  const portfolioVolPct = portfolioVol === null ? null : portfolioVol * 100
  if (portfolioVolPct !== null) {
    if (portfolioVolPct >= 35)
      addFactor('factor.portfolioVol', -8, { vol: pct(portfolioVolPct, 0), points: -8 })
    else if (portfolioVolPct >= 28)
      addFactor('factor.portfolioVol', -4, { vol: pct(portfolioVolPct, 0), points: -4 })
  }

  if (input.cash < 0)
    addFactor('factor.cashOverdrawn', -15, { points: -15 })
  else if (cashPct > 70)
    addFactor('factor.cashHigh', -6, { pct: pct(cashPct), points: -6 })
  else if (cashPct > 50)
    addFactor('factor.cashHigh', -3, { pct: pct(cashPct), points: -3 })

  const score = clamp(
    Math.round(100 + factorList.reduce((sum, factor) => sum + factor.points, 0)),
    0,
    100
  )

  const minTrimAmount = MIN_TRIM_AMOUNT[input.currency] ?? 500
  const rebalanceActions: RebalanceAction[] = []
  const watchActions: RebalanceAction[] = []
  const equitySleevePct = totalValue > 0 ? (equityTotal / totalValue) * 100 : 0
  for (const item of snapshots) {
    const inputHolding = holdings.find((row) => row.instrument_id === item.instrument_id)
    const price = inputHolding?.current_price ?? null
    const targetCandidates: number[] = []
    if (item.total_weight_pct > SINGLE_POSITION_CAP_PCT) {
      targetCandidates.push(SINGLE_POSITION_CAP_PCT)
    }
    if (item.equity_weight_pct > 35 && equitySleevePct > 0) {
      targetCandidates.push(35 * (equitySleevePct / 100))
    }
    if (targetCandidates.length) {
      const targetPct = Math.min(...targetCandidates)
      const deltaPct = item.total_weight_pct - targetPct
      const excessValue = (deltaPct / 100) * totalValue
      if (excessValue >= minTrimAmount && deltaPct >= MIN_TRIM_DELTA_PCT) {
        rebalanceActions.push({
          kind: 'trim',
          instrument_id: item.instrument_id,
          name: item.name,
          symbol: item.symbol,
          current_pct: item.total_weight_pct,
          target_pct: targetPct,
          quantity: price && price > 0 ? excessValue / price : 0,
          amount: excessValue,
        })
      } else if (item.total_weight_pct >= 8 && watchActions.length < 3) {
        watchActions.push({
          kind: 'hold',
          instrument_id: item.instrument_id,
          name: item.name,
          symbol: item.symbol,
          current_pct: item.total_weight_pct,
          target_pct: targetPct,
          quantity: 0,
          amount: Math.max(0, inputHolding?.market_value ?? 0),
        })
      }
    } else if (
      item.total_weight_pct >= 15 &&
      snapshots.length > 1 &&
      watchActions.length < 3
    ) {
      watchActions.push({
        kind: 'hold',
        instrument_id: item.instrument_id,
        name: item.name,
        symbol: item.symbol,
        current_pct: item.total_weight_pct,
        target_pct: SINGLE_POSITION_CAP_PCT,
        quantity: 0,
        amount: Math.max(0, inputHolding?.market_value ?? 0),
      })
    }
  }

  const trimProceeds = rebalanceActions.reduce(
    (sum, action) => sum + (action.amount / Math.max(totalValue, 1)) * 100,
    0
  )
  const deployablePct = Math.max(0, cashPct - 5) + trimProceeds
  const newPositionCapPct = clamp(deployablePct / 2, 0, 10)
  const diff = computeDiff(
    input.previous_report,
    score,
    positionPct,
    snapshots.map((item) => item.symbol),
    input.trades.length
  )

  return {
    currency: input.currency,
    scope: input.scope,
    trade_date: input.trade_date,
    position_pct: positionPct,
    cash_pct: cashPct,
    holding_count: snapshots.length,
    top1_pct: top1Pct,
    top2_pct: top2Pct,
    top3_pct: top3Pct,
    equity_top1_pct: equityTop1,
    equity_top2_pct: equityTop2,
    equity_top3_pct: equityTop3,
    effective_holdings: effectiveHoldings,
    holdings: snapshots,
    correlations: pairCandidates.filter((pair) => pair.rho >= 0.7).slice(0, 5),
    correlation_days: Math.min(CORRELATION_WINDOW, correlationDays),
    portfolio_volatility_pct: portfolioVolPct,
    today_trades: input.trades,
    health_score: score,
    health_grade: gradeOf(score),
    factors: factorList,
    rebalance_actions: rebalanceActions,
    watch_actions: watchActions,
    deployable_pct: deployablePct,
    new_position_cap_pct: newPositionCapPct,
    diff,
  }
}

function currencySymbol(currency: string) {
  if (currency === 'USD') return '$'
  if (currency === 'HKD') return 'HK$'
  return '\u00a5'
}

function money(value: number, currency: string) {
  const [whole, decimals] = (Math.round(value * 100) / 100).toFixed(2).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${currencySymbol(currency)}${grouped}.${decimals}`
}

function signedMoney(value: number, currency: string) {
  if (!Number.isFinite(value)) return '--'
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${money(Math.abs(value), currency)}`
}

function numberText(value: number, digits = 2) {
  if (!Number.isFinite(value)) return '--'
  return String(Number(value.toFixed(digits)))
}

function pctText(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  return value.toFixed(digits)
}

function signedPct(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`
}

export function reportInstrumentName(item: { name: string; symbol: string }, t: Translate) {
  return t('mobile.report.instrument', { name: item.name, symbol: item.symbol })
}

function defaultActionLevel(
  analysis: ReportAnalysis,
  intel?: PortfolioIntelBundle
): ReportActionLevel {
  if (analysis.rebalance_actions.length > 0 || analysis.health_score < 60) {
    return 'rebalance'
  }
  const hasRumorOrBigMove =
    Boolean(intel?.items.some((item) => item.kind === 'rumor')) ||
    analysis.holdings.some((item) => Math.abs(item.change_pct ?? 0) >= 3) ||
    analysis.watch_actions.length > 0
  if (hasRumorOrBigMove || analysis.health_score < 80) return 'watch'
  return 'steady'
}

function deterministicActionItems(
  analysis: ReportAnalysis,
  currency: string,
  t: Translate,
  intel?: PortfolioIntelBundle
): ActionCard[] {
  const cards: ActionCard[] = []
  for (const action of analysis.rebalance_actions) {
    const holdingIntel = intel?.by_holding[action.symbol]?.[0]
    const quantityHint =
      action.quantity > 0
        ? t('mobile.report.actionQuantityHint', {
            quantity: numberText(action.quantity, 2),
            amount: money(action.amount, currency),
          })
        : ''
    cards.push({
      action: 'trim',
      priority: 'high',
      target: action.name,
      symbol: action.symbol,
      summary: t('mobile.report.actionTrimSummary', {
        current: pctText(action.current_pct),
        target: pctText(action.target_pct),
      }),
      detail: holdingIntel
        ? t('mobile.report.actionTrimWithIntel', {
            headline: holdingIntel.title,
            source: holdingIntel.source,
          })
        : t('mobile.report.actionTrimDetail', {
            current: pctText(action.current_pct),
            target: pctText(action.target_pct),
          }),
      quantity_hint: quantityHint || undefined,
      catalyst_kind: holdingIntel?.kind ?? null,
    })
  }

  for (const action of analysis.watch_actions.slice(0, 2)) {
    const holdingIntel = intel?.by_holding[action.symbol]?.[0]
    cards.push({
      action: holdingIntel?.kind === 'rumor' ? 'watch' : 'hold',
      priority: 'medium',
      target: action.name,
      symbol: action.symbol,
      summary: t('mobile.report.actionHoldSummary', {
        current: pctText(action.current_pct),
      }),
      detail: holdingIntel
        ? t('mobile.report.actionWatchWithIntel', {
            headline: holdingIntel.title,
            source: holdingIntel.source,
          })
        : t('mobile.report.actionHoldDetail', {
            current: pctText(action.current_pct),
          }),
      catalyst_kind: holdingIntel?.kind ?? null,
    })
  }

  if (analysis.deployable_pct >= 20) {
    cards.push({
      action: 'build',
      priority: analysis.cash_pct > 70 ? 'high' : 'medium',
      target: t('mobile.report.actionCashTarget'),
      summary: t('mobile.report.actionCashSummary', {
        cash: pctText(analysis.cash_pct),
      }),
      detail: t('mobile.report.actionCashDetail', {
        cap: pctText(analysis.new_position_cap_pct),
      }),
    })
  }

  if (!cards.length) {
    cards.push({
      action: 'hold',
      priority: 'low',
      target: t('mobile.report.actionPortfolioTarget'),
      summary: t('mobile.report.actionSteadySummary'),
      detail: t('mobile.report.actionSteadyDetail'),
    })
  }
  return cards
}

function deterministicIntelHighlights(
  intel?: PortfolioIntelBundle
): IntelHighlight[] {
  if (!intel?.items.length) return []
  return intel.items.slice(0, 4).map((item) => ({
    target: item.holding_name || item.holding_symbol || item.source,
    title: item.title,
    source: item.source,
    kind: item.kind,
    impact: item.kind === 'rumor' ? 'rumor' : 'neutral',
    note: item.summary.slice(0, 90),
  }))
}

export function buildStructuredReport(input: {
  name: string
  currency: string
  payload: PortfolioReport['payload']
  analysis: ReportAnalysis
  t: Translate
  narrative?: ReportNarrative | null
  intel?: PortfolioIntelBundle
}): StructuredReport {
  const { analysis, payload, currency, t, narrative, intel } = input
  const fallbackLevel = defaultActionLevel(analysis, intel)
  const actionLevel = narrative?.action_level ?? fallbackLevel

  const fallbackActions = deterministicActionItems(analysis, currency, t, intel)
  const trimBySymbol = new Map(
    analysis.rebalance_actions.map((item) => [item.symbol.toUpperCase(), item])
  )
  const actionItems: ActionCard[] =
    narrative?.action_items && narrative.action_items.length
      ? narrative.action_items.slice(0, 5).map((item) => {
          const matchedTrim = item.symbol
            ? trimBySymbol.get(item.symbol.toUpperCase())
            : undefined
          const quantityHint =
            item.quantity_hint ||
            (matchedTrim && matchedTrim.quantity > 0 && item.action === 'trim'
              ? t('mobile.report.actionQuantityHint', {
                  quantity: numberText(matchedTrim.quantity, 2),
                  amount: money(matchedTrim.amount, currency),
                })
              : undefined)
          return {
            ...item,
            quantity_hint: quantityHint,
          }
        })
      : fallbackActions

  const intelHighlights =
    narrative?.intel_highlights && narrative.intel_highlights.length
      ? narrative.intel_highlights.slice(0, 5)
      : deterministicIntelHighlights(intel)

  const headline =
    narrative?.headline?.trim() ||
    t(`mobile.report.defaultHeadline.${actionLevel}`, {
      score: analysis.health_score,
      dayPct: signedPct(payload.day_pnl_pct),
    })

  const todayTradesReview = analysis.today_trades.length
    ? narrative?.today_trades_review?.trim() ||
      analysis.today_trades
        .map((trade) =>
          trade.side === 'buy'
            ? t('mobile.report.tradeBuy', {
                name: trade.name,
                quantity: numberText(trade.quantity, 2),
                amount: money(trade.amount ?? 0, currency),
              })
            : t('mobile.report.tradeSell', {
                name: trade.name,
                quantity: numberText(trade.quantity, 2),
                amount: money(trade.amount ?? 0, currency),
              })
        )
        .join(t('mobile.report.tradeSeparator'))
    : ''

  const structureSummary =
    narrative?.structure_summary?.trim() ||
    narrative?.position_review?.trim() ||
    t('mobile.report.positionLine', {
      position: pctText(analysis.position_pct),
      cash: pctText(analysis.cash_pct),
      count: analysis.holding_count,
      top1: pctText(analysis.top1_pct),
      top3: pctText(analysis.equity_top3_pct),
    }).replace(/^-\s*/, '')

  return {
    version: 2,
    action_level: actionLevel,
    headline,
    action_items: actionItems,
    today_trades_review: todayTradesReview,
    intel_highlights: intelHighlights,
    structure_summary: structureSummary,
    new_positions: narrative?.new_positions ?? [],
    score_delta: analysis.diff ? analysis.diff.score_delta : null,
    structure_unchanged: Boolean(analysis.diff?.structure_unchanged),
    news_count: intel?.items.length ?? 0,
    news_provider: intel?.provider ?? 'eastmoney',
  }
}

function actionLabelKey(action: ActionCardKind): string {
  return `mobile.report.actionTag.${action}`
}

function intelKindTagKey(kind: IntelKind): string {
  return `mobile.report.intelTag.${kind}`
}

function scoreDeltaText(delta: number | null, t: Translate): string {
  if (delta === null) return ''
  if (delta === 0) return t('mobile.report.deltaFlat')
  return delta > 0
    ? t('mobile.report.deltaUp', { value: delta })
    : t('mobile.report.deltaDown', { value: Math.abs(delta) })
}

export function renderPortfolioReport(input: {
  name: string
  currency: string
  payload: PortfolioReport['payload']
  analysis: ReportAnalysis
  t: Translate
  structured?: StructuredReport
  review?: string
  newPositions?: NewPositionSuggestion[]
}): string {
  const { t, analysis, payload, currency } = input
  const structured =
    input.structured ??
    buildStructuredReport({
      name: input.name,
      currency,
      payload,
      analysis,
      t,
      narrative:
        input.review || input.newPositions?.length
          ? {
              structure_summary: input.review,
              new_positions: input.newPositions ?? [],
            }
          : undefined,
    })

  const lines: string[] = []
  lines.push(
    `## ${t('mobile.report.title', { name: input.name, date: analysis.trade_date })}`,
    ''
  )
  lines.push(`> **${structured.headline}**`, '')

  // 1. Core rebalance / action recommendations right at the top
  lines.push(`### ${t('mobile.report.rebalanceTitle')}`, '')
  for (const item of structured.action_items) {
    const tag = t(actionLabelKey(item.action))
    const targetText = item.symbol ? `${item.target} (${item.symbol})` : item.target
    const qtySuffix = item.quantity_hint ? ` (${item.quantity_hint})` : ''
    const rumorTag =
      item.catalyst_kind === 'rumor' ? ` [${t('mobile.report.intelTag.rumor')}]` : ''
    lines.push(
      `- **[${tag}] ${targetText}**：**${item.summary}**${qtySuffix}${rumorTag} — ${item.detail}`
    )
  }

  // 2. Conditional today trades review (strictly omitted when no trades today)
  if (analysis.today_trades.length > 0 && structured.today_trades_review) {
    lines.push('', `### ${t('mobile.report.tradesReviewTitle')}`, '')
    lines.push(structured.today_trades_review)
  }

  // 3. News & market chatter radar
  if (structured.intel_highlights.length > 0) {
    lines.push('', `### ${t('mobile.report.intelTitle')}`, '')
    for (const intel of structured.intel_highlights) {
      const kindTag = t(intelKindTagKey(intel.kind))
      const note = intel.note ? ` — ${intel.note}` : ''
      lines.push(
        `- **[${kindTag}] ${intel.target}**：${intel.title}（${intel.source}）${note}`
      )
    }
  }

  // 4. Compact metrics + health checkup
  lines.push('', `### ${t('mobile.report.positionTitle')}`, '')
  const deltaStr = scoreDeltaText(structured.score_delta, t)
  const healthBadge = `${analysis.health_score}/100 · ${t(
    `mobile.report.grade.${analysis.health_grade}`
  )}${deltaStr ? `（${deltaStr}）` : ''}`
  lines.push(`| ${t('mobile.report.metricLabel')} | ${t('mobile.report.valueLabel')} |`)
  lines.push('| --- | --- |')
  lines.push(
    `| ${t('mobile.report.marketValue')} | ${money(payload.market_value, currency)}（${t('mobile.report.positionRatioInline', { position: pctText(analysis.position_pct), cash: pctText(analysis.cash_pct) })}） |`
  )
  lines.push(
    `| ${t('mobile.report.dayPnl')} | ${signedMoney(payload.day_pnl, currency)}（${signedPct(payload.day_pnl_pct)}%） |`
  )
  lines.push(
    `| ${t('mobile.report.totalReturn')} | ${signedPct(payload.total_pnl_pct)}% |`
  )
  lines.push(`| ${t('mobile.report.healthLabel')} | **${healthBadge}** |`)

  if (structured.structure_summary) {
    lines.push('', structured.structure_summary)
  }

  if (analysis.factors.length > 0) {
    lines.push('')
    for (const factor of analysis.factors) {
      lines.push(
        `- ${t(`mobile.report.${factor.key}`, {
          ...factor.params,
          points: Math.abs(factor.points),
        })}`
      )
    }
  }

  // 5. New diversification ideas (only when present)
  if (structured.new_positions.length > 0) {
    lines.push('', `### ${t('mobile.report.newTitle')}`, '')
    for (const suggestion of structured.new_positions) {
      const names = suggestion.instruments
        .map((item) => reportInstrumentName(item, t))
        .join(t('mobile.report.listSeparator'))
      lines.push(
        names
          ? t('mobile.report.newLine', {
              industry: suggestion.industry,
              instruments: names,
              weight: pctText(suggestion.weight_pct),
              reason: suggestion.reason,
            })
          : t('mobile.report.newNoCodeLine', {
              industry: suggestion.industry,
              weight: pctText(suggestion.weight_pct),
              reason: suggestion.reason,
            })
      )
    }
  }

  lines.push('', t('mobile.report.notice'))
  return lines.join('\n')
}

function feishuActionColor(action: ActionCardKind): string {
  if (action === 'trim') return 'red'
  if (action === 'add' || action === 'build') return 'green'
  if (action === 'watch') return 'orange'
  return 'blue'
}

function feishuHeaderTemplate(
  level: ReportActionLevel,
  dayPnl: number
): 'red' | 'orange' | 'green' | 'blue' {
  if (level === 'rebalance') return 'red'
  if (level === 'watch') return 'orange'
  return dayPnl >= 0 ? 'green' : 'blue'
}

function feishuPnlColor(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return 'grey'
  return value > 0 ? 'red' : 'green'
}

export function buildFeishuReportCard(input: {
  name: string
  tradeDate: string
  currency: string
  payload: PortfolioReport['payload']
  analysis: ReportAnalysis
  structured: StructuredReport
  t: Translate
}): FeishuInteractiveCard {
  const { name, tradeDate, currency, payload, analysis, structured, t } = input
  const elements: Array<Record<string, unknown>> = []

  // 1. Top priority action section with colored tags
  const actionLines = structured.action_items.map((item) => {
    const color = feishuActionColor(item.action)
    const tag = t(actionLabelKey(item.action))
    const targetText = item.symbol ? `${item.target} (${item.symbol})` : item.target
    const qty = item.quantity_hint ? ` · \`${item.quantity_hint}\`` : ''
    const rumorBadge =
      item.catalyst_kind === 'rumor'
        ? ` <font color='orange'>[${t('mobile.report.intelTag.rumor')}]</font>`
        : ''
    return `<font color='${color}'>**[${tag}]**</font> **${targetText}** — **${item.summary}**${qty}${rumorBadge}\n${item.detail}`
  })
  elements.push({
    tag: 'markdown',
    content: `**${t('mobile.report.rebalanceTitle')}**\n${actionLines.join('\n\n')}`,
  })

  elements.push({ tag: 'hr' })

  // 2. Metrics row (column_set)
  const dayColor = feishuPnlColor(payload.day_pnl)
  const totalColor = feishuPnlColor(payload.total_pnl_pct)
  const deltaStr = scoreDeltaText(structured.score_delta, t)
  const scoreColor =
    analysis.health_score < 60
      ? 'red'
      : analysis.health_score < 80
        ? 'orange'
        : 'green'

  elements.push({
    tag: 'column_set',
    flex_mode: 'none',
    horizontal_spacing: 'small',
    columns: [
      {
        tag: 'column',
        width: 'weighted',
        weight: 1,
        vertical_align: 'top',
        elements: [
          {
            tag: 'markdown',
            content: `<font color='grey'>${t('mobile.report.dayPnl')}</font>\n<font color='${dayColor}'>**${signedMoney(payload.day_pnl, currency)}**</font>\n<font color='${dayColor}'>${signedPct(payload.day_pnl_pct)}%</font>`,
          },
        ],
      },
      {
        tag: 'column',
        width: 'weighted',
        weight: 1,
        vertical_align: 'top',
        elements: [
          {
            tag: 'markdown',
            content: `<font color='grey'>${t('mobile.report.totalReturn')}</font>\n<font color='${totalColor}'>**${signedPct(payload.total_pnl_pct)}%**</font>\n<font color='grey'>${money(payload.market_value, currency)}</font>`,
          },
        ],
      },
      {
        tag: 'column',
        width: 'weighted',
        weight: 1,
        vertical_align: 'top',
        elements: [
          {
            tag: 'markdown',
            content: `<font color='grey'>${t('mobile.report.healthLabel')}</font>\n<font color='${scoreColor}'>**${analysis.health_score}/100 · ${t(`mobile.report.grade.${analysis.health_grade}`)}**</font>${deltaStr ? `\n<font color='grey'>${deltaStr}</font>` : ''}`,
          },
        ],
      },
    ],
  })

  // 3. Conditional today trades review
  if (analysis.today_trades.length > 0 && structured.today_trades_review) {
    elements.push({ tag: 'hr' })
    elements.push({
      tag: 'markdown',
      content: `**${t('mobile.report.tradesReviewTitle')}**\n${structured.today_trades_review}`,
    })
  }

  // 4. News & rumor radar
  if (structured.intel_highlights.length > 0) {
    elements.push({ tag: 'hr' })
    const intelLines = structured.intel_highlights.map((item) => {
      const color =
        item.kind === 'rumor'
          ? 'orange'
          : item.kind === 'official'
            ? 'blue'
            : 'grey'
      const tag = t(intelKindTagKey(item.kind))
      const note = item.note ? `\n<font color='grey'>${item.note}</font>` : ''
      return `<font color='${color}'>**[${tag}]**</font> **${item.target}**：${item.title}（${item.source}）${note}`
    })
    elements.push({
      tag: 'markdown',
      content: `**${t('mobile.report.intelTitle')}**\n${intelLines.join('\n')}`,
    })
  }

  // 5. Collapsible portfolio health & structure details
  const detailLines: string[] = []
  detailLines.push(
    t('mobile.report.positionLine', {
      position: pctText(analysis.position_pct),
      cash: pctText(analysis.cash_pct),
      count: analysis.holding_count,
      top1: pctText(analysis.top1_pct),
      top3: pctText(analysis.equity_top3_pct),
    })
  )
  if (structured.structure_summary) {
    detailLines.push('', structured.structure_summary)
  }
  if (analysis.factors.length) {
    detailLines.push('')
    for (const factor of analysis.factors) {
      detailLines.push(
        `- ${t(`mobile.report.${factor.key}`, {
          ...factor.params,
          points: Math.abs(factor.points),
        })}`
      )
    }
  }
  if (structured.new_positions.length) {
    detailLines.push('', `**${t('mobile.report.newTitle')}**`)
    for (const suggestion of structured.new_positions) {
      const names = suggestion.instruments
        .map((item) => reportInstrumentName(item, t))
        .join(t('mobile.report.listSeparator'))
      detailLines.push(
        names
          ? t('mobile.report.newLine', {
              industry: suggestion.industry,
              instruments: names,
              weight: pctText(suggestion.weight_pct),
              reason: suggestion.reason,
            })
          : t('mobile.report.newNoCodeLine', {
              industry: suggestion.industry,
              weight: pctText(suggestion.weight_pct),
              reason: suggestion.reason,
            })
      )
    }
  }

  elements.push({
    tag: 'collapsible_panel',
    expanded: !structured.structure_unchanged,
    background_color: 'grey',
    header: {
      title: {
        tag: 'plain_text',
        content: t('mobile.report.feishuDetailsToggle'),
      },
      icon: {
        tag: 'standard_icon',
        token: 'down-small-ccm_outlined',
      },
      icon_position: 'right',
    },
    border: {
      color: 'grey',
      corner_radius: '6px',
    },
    elements: [
      {
        tag: 'markdown',
        content: detailLines.join('\n'),
      },
    ],
  })

  // 6. Footer notice
  elements.push({
    tag: 'markdown',
    content: `<font color='grey'>${t('mobile.report.notice').replace(/^>\s*/, '')}</font>`,
  })

  return {
    schema: '2.0',
    config: { width_mode: 'fill' },
    header: {
      template: feishuHeaderTemplate(structured.action_level, payload.day_pnl),
      title: {
        tag: 'plain_text',
        content: t('mobile.report.inboxTitle', { name, date: tradeDate }),
      },
      subtitle: {
        tag: 'plain_text',
        content: structured.headline,
      },
    },
    body: { elements },
  }
}

function normalizeActionKind(value: unknown): ActionCardKind {
  const raw = String(value ?? '').toLowerCase()
  if (raw === 'trim' || raw === 'add' || raw === 'build' || raw === 'watch' || raw === 'hold') {
    return raw
  }
  return 'watch'
}

function normalizePriority(value: unknown): 'high' | 'medium' | 'low' {
  const raw = String(value ?? '').toLowerCase()
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw
  return 'medium'
}

function normalizeIntelKind(value: unknown): IntelKind {
  const raw = String(value ?? '').toLowerCase()
  if (raw === 'official' || raw === 'media' || raw === 'rumor') return raw
  return 'media'
}

function normalizeIntelImpact(value: unknown): IntelImpact {
  const raw = String(value ?? '').toLowerCase()
  if (raw === 'positive' || raw === 'negative' || raw === 'neutral' || raw === 'rumor') {
    return raw
  }
  return 'neutral'
}

export function parseReportNarrative(text: string): ReportNarrative | null {
  if (!text || !text.trim()) return null
  const candidates: string[] = []
  const fenced = /```(?:json)?\s*([\s\S]*?)```/gi
  let match: RegExpExecArray | null
  while ((match = fenced.exec(text)) !== null) candidates.push(match[1].trim())
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1))
  candidates.push(text.trim())

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (!parsed || typeof parsed !== 'object') continue

      const headline = typeof parsed.headline === 'string' ? parsed.headline.trim() : ''
      const structureSummary =
        typeof parsed.structure_summary === 'string'
          ? parsed.structure_summary.trim()
          : typeof parsed.position_review === 'string'
            ? parsed.position_review.trim()
            : ''
      const todayTradesReview =
        typeof parsed.today_trades_review === 'string'
          ? parsed.today_trades_review.trim()
          : ''
      const rawLevel = String(parsed.action_level ?? '').toLowerCase()
      const actionLevel: ReportActionLevel | undefined =
        rawLevel === 'rebalance' || rawLevel === 'watch' || rawLevel === 'steady'
          ? rawLevel
          : undefined

      const actionItems: ActionCard[] = []
      if (Array.isArray(parsed.action_items)) {
        for (const item of parsed.action_items.slice(0, 5)) {
          if (!item || typeof item !== 'object') continue
          const target = typeof item.target === 'string' ? item.target.trim() : ''
          const summary = typeof item.summary === 'string' ? item.summary.trim() : ''
          if (!target || !summary) continue
          const detail = typeof item.detail === 'string' ? item.detail.trim() : ''
          const symbol = typeof item.symbol === 'string' ? item.symbol.trim() : ''
          const quantityHint =
            typeof item.quantity_hint === 'string' ? item.quantity_hint.trim() : ''
          const catalystRaw = item.catalyst_kind
          const catalystKind: IntelKind | null =
            catalystRaw === 'official' || catalystRaw === 'media' || catalystRaw === 'rumor'
              ? catalystRaw
              : null
          actionItems.push({
            action: normalizeActionKind(item.action),
            priority: normalizePriority(item.priority),
            target,
            symbol: symbol || undefined,
            summary,
            detail,
            quantity_hint: quantityHint || undefined,
            catalyst_kind: catalystKind,
          })
        }
      }

      const intelHighlights: IntelHighlight[] = []
      if (Array.isArray(parsed.intel_highlights)) {
        for (const item of parsed.intel_highlights.slice(0, 5)) {
          if (!item || typeof item !== 'object') continue
          const title = typeof item.title === 'string' ? item.title.trim() : ''
          if (!title) continue
          intelHighlights.push({
            target: typeof item.target === 'string' ? item.target.trim() : '',
            title,
            source: typeof item.source === 'string' ? item.source.trim() : '',
            kind: normalizeIntelKind(item.kind),
            impact: normalizeIntelImpact(item.impact),
            note: typeof item.note === 'string' ? item.note.trim() : '',
          })
        }
      }

      const positions: NewPositionSuggestion[] = []
      if (Array.isArray(parsed.new_positions)) {
        for (const item of parsed.new_positions.slice(0, 3)) {
          if (!item || typeof item !== 'object') continue
          const industry = typeof item.industry === 'string' ? item.industry.trim() : ''
          if (!industry) continue
          const weight = Number(item.weight_pct)
          const instruments: Array<{ name: string; symbol: string }> = []
          if (Array.isArray(item.instruments)) {
            for (const instrument of item.instruments.slice(0, 2)) {
              if (!instrument || typeof instrument !== 'object') continue
              const name = typeof instrument.name === 'string' ? instrument.name.trim() : ''
              const symbol =
                typeof instrument.symbol === 'string' ? instrument.symbol.trim() : ''
              if (name && symbol) instruments.push({ name, symbol })
            }
          }
          positions.push({
            industry,
            weight_pct: Number.isFinite(weight) ? clamp(weight, 0, 100) : 0,
            reason: typeof item.reason === 'string' ? item.reason.trim() : '',
            instruments,
          })
        }
      }

      if (
        headline ||
        actionItems.length ||
        intelHighlights.length ||
        structureSummary ||
        positions.length
      ) {
        return {
          action_level: actionLevel,
          headline: headline || undefined,
          action_items: actionItems,
          today_trades_review: todayTradesReview || undefined,
          intel_highlights: intelHighlights,
          structure_summary: structureSummary || undefined,
          position_review: structureSummary || undefined,
          new_positions: positions,
        }
      }
    } catch {
      continue
    }
  }
  return null
}

export function clampNewPositionWeights(
  suggestions: NewPositionSuggestion[],
  budgetPct: number,
  perPositionCapPct: number
): NewPositionSuggestion[] {
  const output = suggestions.map((item) => ({
    ...item,
    weight_pct: clamp(item.weight_pct, 0, perPositionCapPct),
  }))
  const total = output.reduce((sum, item) => sum + item.weight_pct, 0)
  if (total <= budgetPct || total <= 0) return output
  const scale = budgetPct / total
  return output.map((item) => ({
    ...item,
    weight_pct: Math.round(item.weight_pct * scale * 10) / 10,
  }))
}

export function reportNarrativeMessages(
  portfolioName: string,
  payload: PortfolioReport['payload'],
  languageInstruction: string,
  analysis: ReportAnalysis,
  intel?: PortfolioIntelBundle
) {
  const system = [
    'You are a sharp, disciplined evening investment research analyst writing a daily closing memo for a single simulated portfolio.',
    'Style: concise institutional evening research memo with grounded market intuition. Avoid filler, avoid repeating raw bullet metrics verbatim, and NEVER use template slogans like "target path: pass -> good -> perfect".',
    'Never compare this portfolio against other portfolios (no cross-portfolio horse-race commentary).',
    'Every numeric metric is already computed deterministically by the app; never recalculate or invent numbers, and never predict target prices or promise returns.',
    'Return ONLY a JSON object, no markdown fences or extra text, matching this schema:',
    '{"action_level":"rebalance|watch|steady","headline":"1 crisp sentence (<=28 chars in Chinese) capturing today\'s core move or key risk","action_items":[{"action":"trim|add|build|watch|hold","priority":"high|medium|low","target":"instrument or sleeve name","symbol":"optional ticker","summary":"short bold directive","detail":"1-2 concise sentences integrating position risk, today\'s move, and news/rumor catalysts","catalyst_kind":"official|media|rumor|null"}],"today_trades_review":"ONLY fill if today_trades is non-empty; otherwise return empty string","intel_highlights":[{"target":"instrument name","title":"concise news headline","source":"source name","kind":"official|media|rumor","impact":"positive|negative|neutral|rumor","note":"1 sentence on how this news or rumor affects holding risk/sentiment"}],"structure_summary":"1-2 crisp sentences focusing on what changed vs previous report or the single biggest structural bottleneck; do NOT restate every deduction point","new_positions":[{"industry":"...","weight_pct":8,"reason":"1 crisp sentence","instruments":[{"name":"...","symbol":"..."}]}]}',
    'Rules:',
    '1. Action guidance uses deterministic candidate_actions as risk guardrails, but you may add nuance from today\'s move and holdings_intel (e.g. trim into a rumor-driven spike, pause/watch before unverified chatter settles, or stage cash deployment). Ignore trivial micro-adjustments.',
    '2. When holdings_intel contains an item with kind="rumor", explicitly flag it as unverified market chatter ("rumor") in both intel_highlights and the corresponding action_items detail so the operator knows it may cause short-term A-share sentiment whipsaws.',
    '3. If holdings_intel is empty, return intel_highlights: [] and NEVER fabricate news or rumors.',
    '4. If today_trades is empty, today_trades_review MUST be "". Do not write "no trades today".',
    '5. new_positions: 1-3 industries matching portfolio scope (cn = A-share/CN ETF, hk = HK stocks, us = US stocks, fund_open_end = open-end funds), never repeating existing holdings; sum of weight_pct <= available_cash_pct and each <= new_position_cap_pct.',
    '6. Anti-repetition: when diff_vs_previous includes prev_headline or prev_new_industries, never repeat the previous headline phrasing and avoid blindly repeating identical new_positions industries unless there is a fresh daily catalyst.',
    '7. All user-facing strings must be in the requested language.',
  ].join(' ')

  const compact = {
    portfolio: {
      name: portfolioName,
      trade_date: analysis.trade_date,
      currency: analysis.currency,
      scope: analysis.scope,
      market_value: payload.market_value,
      total_value: payload.total_value,
      day_pnl: payload.day_pnl,
      day_pnl_pct: payload.day_pnl_pct,
      total_pnl_pct: payload.total_pnl_pct,
      position_pct: Number(analysis.position_pct.toFixed(1)),
      cash_pct: Number(analysis.cash_pct.toFixed(1)),
    },
    diff_vs_previous: analysis.diff ?? null,
    health: {
      score: analysis.health_score,
      grade: analysis.health_grade,
      factors: analysis.factors.map((factor) => ({
        key: factor.key,
        points: factor.points,
        params: factor.params,
      })),
    },
    holdings: analysis.holdings.map((item) => ({
      name: item.name,
      symbol: item.symbol,
      total_weight_pct: Number(item.total_weight_pct.toFixed(1)),
      equity_weight_pct: Number(item.equity_weight_pct.toFixed(1)),
      change_pct: item.change_pct,
      volatility_pct:
        item.volatility_pct === null ? null : Number(item.volatility_pct.toFixed(0)),
    })),
    correlations: analysis.correlations.map((pair) => ({
      a: pair.a_name,
      b: pair.b_name,
      rho: Number(pair.rho.toFixed(2)),
    })),
    today_trades: analysis.today_trades.map((trade) => ({
      name: trade.name,
      symbol: trade.symbol,
      side: trade.side,
      quantity: trade.quantity,
      amount: trade.amount,
    })),
    candidate_actions: [
      ...analysis.rebalance_actions,
      ...analysis.watch_actions,
    ].map((action) => ({
      name: action.name,
      symbol: action.symbol,
      kind: action.kind,
      current_pct: Number(action.current_pct.toFixed(1)),
      target_pct: Number(action.target_pct.toFixed(1)),
      trim_amount: action.kind === 'trim' ? Number(action.amount.toFixed(2)) : 0,
    })),
    holdings_intel: (intel?.items ?? []).map((item) => ({
      holding: item.holding_name || item.holding_symbol || '',
      symbol: item.holding_symbol || '',
      title: item.title,
      summary: item.summary,
      source: item.source,
      kind: item.kind,
      published_at: item.published_at,
    })),
    available_cash_pct: Number(analysis.deployable_pct.toFixed(1)),
    new_position_cap_pct: Number(analysis.new_position_cap_pct.toFixed(1)),
  }

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: `${languageInstruction}\n\n${JSON.stringify(compact, null, 2)}`,
    },
  ]
}

export function reportNarrativeRepairMessages(
  brokenOutput: string,
  languageInstruction: string
) {
  return [
    {
      role: 'system',
      content: [
        'You repair malformed or truncated model output into strictly valid JSON.',
        'Return ONLY a single valid JSON object with no markdown fences or commentary, matching:',
        '{"action_level":"rebalance|watch|steady","headline":"...","action_items":[{"action":"trim|add|build|watch|hold","priority":"high|medium|low","target":"...","symbol":"...","summary":"...","detail":"...","catalyst_kind":"official|media|rumor|null"}],"today_trades_review":"","intel_highlights":[],"structure_summary":"...","new_positions":[]}',
        'Preserve existing facts and numbers from the draft without inventing new numbers.',
      ].join(' '),
    },
    {
      role: 'user',
      content: `${languageInstruction}\n\nFix this output into valid JSON:\n${brokenOutput.slice(0, 3500)}`,
    },
  ]
}
