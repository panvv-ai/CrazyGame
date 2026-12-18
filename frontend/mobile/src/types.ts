import type {
  AlertRule,
  InboxMessage,
  MarketPulseItem,
  PortfolioSummary,
  Quote,
  RecognizedInstrument,
  WatchlistItem,
} from '../../src/crazygame/types'

export type Tab = 'overview' | 'watchlist' | 'portfolios' | 'ai' | 'alerts'
export type AlertTab = 'targets' | 'subscriptions' | 'messages'

export type Route =
  | { view: 'portfolioDetail'; id: number }
  | { view: 'settings' }
  | { view: 'aiSettings' }
  | { view: 'newsSettings' }

export interface DetailInstrument {
  instrument_id: number
  name: string
  symbol: string
  market?: string
  asset_type?: string
  quote?: Quote | null
}

export type ModalState =
  | { type: 'newPortfolio' }
  | { type: 'editPortfolio'; portfolio: PortfolioSummary }
  | { type: 'deletePortfolio'; portfolio: PortfolioSummary }
  | { type: 'trade'; portfolio: PortfolioSummary }
  | { type: 'subscription'; portfolio: PortfolioSummary }
  | { type: 'alertForm'; rule?: AlertRule; presetInstrumentId?: number }
  | { type: 'channels' }
  | { type: 'message'; message: InboxMessage }
  | { type: 'pulse'; item: MarketPulseItem }
  | { type: 'deleteMessages'; ids: number[] }
  | { type: 'instrument'; item: DetailInstrument }
  | { type: 'recognize'; items: RecognizedInstrument[] }
  | { type: 'ruleMenu'; rule: AlertRule }
  | { type: 'portfolioMenu'; portfolio: PortfolioSummary }
  | { type: 'removeWatch'; item: WatchlistItem }

export interface ToastItem {
  id: number
  message: string
}
