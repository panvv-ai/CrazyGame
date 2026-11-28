import { BellRing, Blocks, LayoutDashboard, Sparkles, Star, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Tab } from '../types'

export function TabBar({
  active,
  unread,
  hasNewPortfolio,
  onSelect,
}: {
  active: Tab
  unread: number
  hasNewPortfolio: boolean
  onSelect: (tab: Tab) => void
}) {
  const { t } = useTranslation()
  const tabs: Array<{ key: Tab; label: string; icon: LucideIcon }> = [
    { key: 'overview', label: t('nav.overview'), icon: LayoutDashboard },
    { key: 'watchlist', label: t('nav.watchlist'), icon: Star },
    { key: 'portfolios', label: t('nav.portfolios'), icon: Blocks },
    { key: 'ai', label: t('nav.ai'), icon: Sparkles },
    { key: 'alerts', label: t('nav.alerts'), icon: BellRing },
  ]
  return (
    <nav className="tabbar" aria-label={t('nav.primary')}>
      {tabs.map((tab) => {
        const Icon = tab.icon
        return (
          <button
            type="button"
            key={tab.key}
            className={`tab${active === tab.key ? ' is-on' : ''}`}
            onClick={() => onSelect(tab.key)}
            aria-label={tab.label}
          >
            <Icon size={21} />
            <span>{tab.label}</span>
            {tab.key === 'alerts' && unread > 0 ? (
              <span className="tab-badge">{unread > 99 ? '99+' : unread}</span>
            ) : null}
            {tab.key === 'portfolios' && hasNewPortfolio ? (
              <span className="tab-dot" />
            ) : null}
          </button>
        )
      })}
    </nav>
  )
}
