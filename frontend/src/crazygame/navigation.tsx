import {
  BellRing,
  Blocks,
  LayoutDashboard,
  Sparkles,
  Star,
  type LucideIcon,
} from 'lucide-react'

export interface NavigationItem {
  path: string
  icon: LucideIcon
  key: string
  end?: boolean
}

export const primaryNavigation: NavigationItem[] = [
  { path: '/', icon: LayoutDashboard, key: 'nav.overview', end: true },
  { path: '/watchlist', icon: Star, key: 'nav.watchlist' },
  { path: '/portfolios', icon: Blocks, key: 'nav.portfolios' },
  { path: '/ai', icon: Sparkles, key: 'nav.ai' },
  { path: '/alerts', icon: BellRing, key: 'nav.alerts' },
]
