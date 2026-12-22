export type Market = 'CN' | 'HK' | 'US' | 'FUND' | 'GOLD'
export type AssetType = 'stock' | 'listed_etf' | 'open_end_fund' | 'gold'
export type WatchlistKind = 'stock' | 'fund' | 'gold'
export type Freshness =
  | 'live'
  | 'delayed'
  | 'stale'
  | 'estimated'
  | 'official_nav'
  | 'reference'

export interface Instrument {
  id?: number
  instrument_id?: number
  symbol: string
  name: string
  market: Market
  asset_type: AssetType
  currency: string
  quote_mode: 'realtime' | 'estimated' | 'nav'
  quote_id?: string
}

export interface Quote {
  symbol: string
  name: string
  market: Market
  current_price: number | null
  change_pct: number | null
  previous_close: number | null
  as_of: string
  source: string
  freshness: Freshness
}

export interface WatchlistItem extends Instrument {
  id: number
  instrument_id: number
  kind: WatchlistKind
  sort_order: number
  created_at?: string
  quote?: Quote | null
}

export interface AlertRule extends Instrument {
  id: number
  instrument_id: number
  instrument_name: string
  name: string
  metric: 'price' | 'change_pct'
  direction: 'above' | 'below'
  threshold: number
  channel_ids: number[]
  enabled: boolean
  once?: boolean
  once_per_day: boolean
  market_hours_only: boolean
  cooldown_minutes: number
  last_triggered_at: string | null
  quote: Quote | null
}

export interface AlertRunResult {
  scan: {
    triggered: number
    skipped: number
    reason?: string
  }
  delivery: {
    processed: number
  }
}

export interface CreatedAlertRule extends AlertRule {
  run_result?: AlertRunResult
}

export interface Delivery {
  id: number
  channel_id: number
  status: string
  attempts: number
  error_code: string
}

export interface AlertHit {
  id: number
  rule_id: number
  rule_name: string
  symbol: string
  instrument_name: string
  market: Market
  triggered_at: string
  observed_value: number
  snapshot: Quote
  deliveries: Delivery[]
}

export interface NotifyChannel {
  id: number
  name: string
  type: 'feishu' | 'aliyun_sms' | 'local'
  config: Record<string, unknown>
  enabled: boolean
}

export interface AISettings {
  base_url: string
  api_key: string
  model: string
  vision_model: string
}

export interface NewsSettings {
  enabled: boolean
  provider: 'eastmoney' | 'tavily' | 'bocha'
  api_key: string
}

export interface AppSettings {
  language: 'zh-CN' | 'en-US'
  ai: AISettings
  news: NewsSettings
  disclaimer_dismissed?: boolean
}

export interface PortfolioSubscription {
  in_app: boolean
  push_enabled: boolean
  channel_ids: number[]
  frequency_days: number
  last_pushed_on: string | null
  report_time: string
}

export interface AIInstrument {
  id?: number
  instrument_id?: number
  symbol: string
  name: string
  market: string
  asset_type: string
  currency?: string
  quote_mode?: string
  quote?: Quote | null
}

export interface AIHotspot {
  title: string
  summary: string
  url: string
  source: string
  published_at: string | null
  relevance_kind: 'direct' | 'sector' | 'macro'
  relevance_score: number
}

export interface AIDecisionReport {
  instrument: AIInstrument
  score: number
  verdict: 'bullish' | 'neutral' | 'bearish'
  confidence: 'high' | 'medium' | 'low'
  core_conclusion: string
  trend: string
  quote: Quote | Record<string, never>
  hotspots: AIHotspot[]
  risks: string[]
  catalysts: string[]
  position_advice: {
    no_position: string
    has_position: string
  }
  price_plan: {
    support: number | null
    resistance: number | null
    invalidation_reference: number | null
  }
  action_checklist: string[]
  data_quality: {
    level: 'good' | 'limited' | 'poor' | 'unknown'
    limitations: string[]
    quote_as_of: string
    quote_source: string
    quote_freshness: string
  }
  disclaimer: string
}

export interface AIReportRecord {
  id: number
  instrument: AIInstrument
  status: 'pending' | 'success' | 'failed' | string
  language: string
  title: string
  verdict: 'bullish' | 'neutral' | 'bearish'
  confidence: 'high' | 'medium' | 'low'
  score: number
  content_markdown: string
  report: AIDecisionReport | Record<string, never>
  model_label: string
  error: string
  created_at: string
}

export interface AIChatMessage {
  id: number | string
  role: 'user' | 'assistant'
  content: string
  metadata?: {
    tools?: Array<{ name: string; ok: boolean }>
  }
  report_payload?: PortfolioReport['payload']
  created_at?: string
}

export interface AIChatSession {
  id: string
  title: string
  message_count: number
  updated_at: string
  active_instrument: AIInstrument | null
  active_portfolio?: {
    id: number
    name: string
    scope: PortfolioScope
  } | null
}

export interface AIChatSessionDetail {
  id: string
  title: string
  active_instrument: AIInstrument | null
  active_portfolio?: {
    id: number
    name: string
    scope: PortfolioScope
  } | null
  messages: AIChatMessage[]
}

export interface RecognizedInstrument {
  code: string
  name: string | null
  confidence: 'high' | 'medium' | 'low'
  instrument: Omit<Instrument, 'id' | 'instrument_id'> | null
}

export interface AISseEvent {
  type: string
  stage?: string
  tool?: string
  success?: boolean
  content?: string
  message?: string
  code?: string
  session_id?: string
  active_instrument?: AIInstrument | null
  candidates?: Array<{
    symbol: string
    name: string
    market: string
    asset_type: string
  }>
  report?: AIDecisionReport
  id?: number
  status?: string
  content_markdown?: string
  [key: string]: unknown
}

export type PortfolioScope = '' | 'cn' | 'hk' | 'us' | 'fund_open_end'

export interface PortfolioSummary {
  id: number
  name: string
  description: string
  scope: PortfolioScope
  currency: string
  capital: number | null
  report_subscribed: boolean
  subscription: PortfolioSubscription
  created_at: string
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
  streak: number
  position_count: number
}

export interface PortfolioTrade {
  id: number
  instrument_id: number
  name: string
  symbol: string
  asset_type?: AssetType
  side: 'buy' | 'sell'
  trade_date: string
  input_mode: 'amount' | 'shares'
  quantity: number
  amount: number | null
  price: number
  note: string
  priced_at: string
}

export interface PortfolioPosition {
  instrument_id: number
  symbol: string
  name: string
  market: Market
  asset_type: AssetType
  quantity: number
  average_cost: number
  current_price: number | null
  market_value: number | null
  unrealized_pnl: number | null
  weight: number | null
  quote: Quote | null
}

export interface PortfolioDetail extends PortfolioSummary {
  positions: PortfolioPosition[]
  trades: PortfolioTrade[]
}

export interface PortfolioReport {
  id: number
  portfolio_id: number
  trade_date: string
  status: string
  content_markdown: string
  model_label: string
  error: string
  generated_at: string
  payload: {
    market_value: number
    total_value: number
    day_pnl: number
    day_pnl_pct: number | null
    total_pnl_pct: number | null
    position_ratio: number | null
    streak: number
    ranking_position: number | null
    ranking_total: number
    fund_freshness: 'estimated' | 'official_nav' | 'mixed'
    members: Array<{
      instrument_id: number
      name: string
      symbol: string
      weight: number | null
      change_pct: number | null
    }>
    analysis?: import('./portfolioReport').ReportAnalysis
    structured?: import('./portfolioReport').StructuredReport
  }
}

export interface InboxMessage {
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

export interface OverviewAggregate {
  total_value: number
  market_value: number
  day_pnl: number
  day_pnl_pct: number | null
  total_pnl: number
  total_pnl_pct: number | null
  invested: number
  cash: number
  position_ratio: number | null
  currency: string
}

export interface RankingItem {
  id: number
  name: string
  scope: PortfolioScope
  total_pnl_pct: number | null
  day_change_pct: number | null
  streak: number
  created_at: string
}

export interface WatchlistMover {
  instrument_id: number
  symbol: string
  name: string
  market: Market
  asset_type: AssetType
  current_price: number | null
  change_pct: number | null
  quote: Quote
}

export interface OverviewInsight {
  portfolio_id: number
  portfolio_name: string
  trade_date: string
  generated_at: string
  content_markdown: string
  model_label: string
  payload?: PortfolioReport['payload']
}

export type PulseSentiment = 'bullish' | 'bearish' | 'neutral'
export type PulseCategory = 'policy' | 'macro' | 'sector' | 'market' | 'rumor'

export interface MarketPulseItem {
  id: string
  title: string
  summary: string
  url: string
  source: string
  published_at: string | null
  sentiment: PulseSentiment
  category: PulseCategory
  kind: 'official' | 'media' | 'rumor'
  scope_tags: string[]
  matched_names: string[]
  matched_instrument_id: number | null
  score: number
}

export interface MarketPulsePayload {
  items: MarketPulseItem[]
  as_of: string
  source: string
  freshness: 'live' | 'stale'
  disabled?: boolean
}

// Still referenced by the Android local store (mobileApi); the web client no longer uses these.
export type GroupScope =
  | 'stock_cn'
  | 'stock_hk'
  | 'stock_us'
  | 'fund_listed'
  | 'fund_open_end'
  | 'mixed'

export interface GroupMember extends Instrument {
  instrument_id: number
  weight: number
  normalized_weight: number
}

export interface AssetGroup {
  id: number
  name: string
  description: string
  scope: GroupScope
  members: GroupMember[]
  day_change_pct?: number | null
  coverage?: number
}

export interface GroupPoint {
  date: string
  value: number
  coverage: number
}

export interface GroupMemberPoint {
  instrument_id: number
  name: string
  symbol: string
  points: Array<{ date: string; value: number }>
}

export interface PortfolioSeries {
  currency: string
  points: GroupPoint[]
}

export interface Holding extends Instrument {
  id: number
  instrument_id: number
  quantity: number
  average_cost: number
  note: string
  current_price: number | null
  market_value: number | null
  unrealized_pnl: number | null
  quote: Quote | null
}

