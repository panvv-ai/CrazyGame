import { useCallback, useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { ChevronRight, RefreshCw, Settings } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { PortfolioReportView } from '../components/PortfolioReportView'
import {
  changeClass,
  formatPercent,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  MarketPulseItem,
  MarketPulsePayload,
  OverviewInsight,
  RankingItem,
} from '../../../src/crazygame/types'
import {
  EmptyState,
  InstrumentBadge,
  MarketTag,
  PageHeader,
  SectionHead,
  Segmented,
} from '../components/ui'
import { useMobile } from '../context'

function sentimentKey(sentiment: MarketPulseItem['sentiment']): string {
  if (sentiment === 'bullish') return 'overview.pulseSentimentBullish'
  if (sentiment === 'bearish') return 'overview.pulseSentimentBearish'
  return 'overview.pulseSentimentNeutral'
}

function categoryKey(category: MarketPulseItem['category']): string {
  if (category === 'policy') return 'overview.pulseCategoryPolicy'
  if (category === 'macro') return 'overview.pulseCategoryMacro'
  if (category === 'sector') return 'overview.pulseCategorySector'
  if (category === 'rumor') return 'overview.pulseCategoryRumor'
  return 'overview.pulseCategoryMarket'
}

function formatPulseTime(
  value: string | null,
  language: Language,
  t: TFunction
): string {
  if (!value) return ''
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return ''
  const diffMin = Math.floor((Date.now() - ms) / 60_000)
  if (diffMin >= 0 && diffMin < 2) return t('overview.pulseJustNow')
  if (diffMin >= 2 && diffMin < 60) {
    return t('overview.pulseMinutesAgo', { count: diffMin })
  }
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr >= 1 && diffHr < 24) {
    return t('overview.pulseHoursAgo', { count: diffHr })
  }
  return new Intl.DateTimeFormat(language, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms))
}

export function Overview({
  onOpenPortfolio,
  onOpenSettings,
}: {
  onOpenPortfolio: (id: number) => void
  onOpenSettings: () => void
}) {
  const { t, i18n } = useTranslation()
  const { refreshKey, openModal } = useMobile()
  const language = i18n.language as Language
  const [ranking, setRanking] = useState<RankingItem[]>([])
  const [insight, setInsight] = useState<OverviewInsight | null>(null)
  const [pulse, setPulse] = useState<MarketPulsePayload | null>(null)
  const [sort, setSort] = useState<'return' | 'day'>('return')
  const [loading, setLoading] = useState(true)
  const [pulseLoading, setPulseLoading] = useState(true)
  const [rankingLoading, setRankingLoading] = useState(true)

  const loadPulse = useCallback((forceRefresh = false) => {
    setPulseLoading(true)
    return api
      .overviewPulse(5, forceRefresh)
      .then((payload) => {
        setPulse(payload)
      })
      .catch(() => {
        setPulse((current) => current ?? null)
      })
      .finally(() => {
        setPulseLoading(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .overviewInsight()
      .then((payload) => {
        if (active) setInsight(payload)
      })
      .catch(() => {
        if (active) setInsight(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  useEffect(() => {
    let active = true
    setPulseLoading(true)
    api
      .overviewPulse(5, false)
      .then((payload) => {
        if (active) setPulse(payload)
      })
      .catch(() => {
        if (active) setPulse((current) => current ?? null)
      })
      .finally(() => {
        if (active) setPulseLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  useEffect(() => {
    let active = true
    setRankingLoading(true)
    api
      .overviewRanking(sort)
      .then((payload) => {
        if (active) setRanking(payload.items)
      })
      .catch(() => {
        if (active) setRanking([])
      })
      .finally(() => {
        if (active) setRankingLoading(false)
      })
    return () => {
      active = false
    }
  }, [sort, refreshKey])

  const pulseItems = pulse?.items ?? []

  return (
    <>
      <PageHeader
        title={t('nav.overview')}
        subtitle={t('overview.subtitle')}
        actions={
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label={t('nav.settings')}
          >
            <Settings size={18} />
          </button>
        }
      />
      <div className="page">
        <section className="section">
          <SectionHead
            title={t('overview.ranking')}
            subtitle={
              sort === 'return' ? t('overview.rankingSub') : t('overview.sortByDay')
            }
            action={
              <Segmented
                compact
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'return', label: t('overview.sortByReturn') },
                  { value: 'day', label: t('overview.sortByDay') },
                ]}
                ariaLabel={t('overview.ranking')}
              />
            }
          />
          <div className="card flush" style={{ padding: '2px 12px' }}>
            {rankingLoading ? (
              <p className="loading-line">{t('common.loading')}</p>
            ) : ranking.length ? (
              ranking.map((item, index) => (
                <button
                  type="button"
                  className="rank-row"
                  key={item.id}
                  onClick={() => onOpenPortfolio(item.id)}
                >
                  <span className="rank-idx">{index + 1}</span>
                  <span className="rank-name">
                    <span className="name-line">
                      <strong>{item.name}</strong>
                      <InstrumentBadge createdAt={item.created_at} />
                    </span>
                    <span className="meta">
                      <MarketTag scope={item.scope} />
                      <span className={`streak ${item.streak ? '' : 'off'}`}>
                        {item.streak
                          ? `▲ ${t('overview.streakDays', { count: item.streak })}`
                          : t('overview.streakNone')}
                      </span>
                    </span>
                  </span>
                  <span className="rank-numbers">
                    <span className={`ret ${changeClass(item.total_pnl_pct)}`}>
                      {formatPercent(item.total_pnl_pct)}
                    </span>
                    <span className="day">
                      {t('common.today')}{' '}
                      <b className={changeClass(item.day_change_pct)}>
                        {formatPercent(item.day_change_pct)}
                      </b>
                    </span>
                  </span>
                  <ChevronRight className="chev" size={14} />
                </button>
              ))
            ) : (
              <p className="loading-line">{t('overview.rankingEmpty')}</p>
            )}
          </div>
        </section>

        <section className="section">
          <SectionHead
            title={insight ? `${insight.portfolio_name} · ${t('overview.insight')}` : t('overview.insight')}
            subtitle={t('overview.insightSub')}
          />
          <div className="card">
            {loading ? (
              <p className="loading-line">{t('common.loading')}</p>
            ) : insight ? (
              <>
                <PortfolioReportView
                  content={insight.content_markdown}
                  payload={insight.payload}
                  compact
                />
                <div className="insight-foot">
                  <span>
                    {insight.model_label || 'CrazyGame'} · {insight.trade_date}
                  </span>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => onOpenPortfolio(insight.portfolio_id)}
                  >
                    {t('overview.viewFull')}
                    <ChevronRight size={13} />
                  </button>
                </div>
              </>
            ) : (
              <p className="section-note">{t('overview.insightEmpty')}</p>
            )}
          </div>
        </section>

        <section className="section">
          <SectionHead
            title={t('overview.pulseTitle')}
            subtitle={
              pulse?.freshness === 'stale' && pulseItems.length
                ? `${t('overview.pulseSub')} · ${t('overview.pulseStale')}`
                : t('overview.pulseSub')
            }
            action={
              <button
                type="button"
                className="icon-btn sm"
                data-testid="pulse-refresh"
                disabled={pulseLoading}
                onClick={() => void loadPulse(true)}
                aria-label={t('overview.pulseRefresh')}
              >
                <RefreshCw
                  size={14}
                  className={pulseLoading ? 'is-spinning' : undefined}
                />
              </button>
            }
          />
          {pulseLoading && !pulseItems.length ? (
            <p className="loading-line">{t('common.loading')}</p>
          ) : pulseItems.length ? (
            <div className="mover-scroll pulse-scroll">
              {pulseItems.map((item, index) => (
                <button
                  type="button"
                  className={`pulse-card is-${item.sentiment}`}
                  key={item.id}
                  onClick={() => openModal({ type: 'pulse', item })}
                >
                  <div className="pulse-card-top">
                    <span className="pulse-rank">#{index + 1}</span>
                    <span className={`pulse-badge is-${item.sentiment}`}>
                      {t(sentimentKey(item.sentiment))}
                    </span>
                    <span className="tag soft">{t(categoryKey(item.category))}</span>
                  </div>
                  <strong className="pulse-card-title">{item.title}</strong>
                  <p className="pulse-card-summary">{item.summary}</p>
                  <div className="pulse-card-foot">
                    {item.matched_names.length ? (
                      <span className="pulse-match-pill">
                        {t('overview.pulseMatched', { name: item.matched_names[0] })}
                      </span>
                    ) : (
                      <span className="pulse-source">{item.source}</span>
                    )}
                    <span className="pulse-time">
                      {formatPulseTime(item.published_at, language, t)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : pulse?.disabled ? (
            <EmptyState
              inline
              title={t('overview.pulseDisabled')}
              body={t('overview.pulseDisabledSub')}
              action={
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenSettings}
                >
                  {t('nav.settings')}
                </button>
              }
            />
          ) : (
            <EmptyState
              inline
              title={t('overview.pulseEmpty')}
              body={t('overview.pulseEmptySub')}
            />
          )}
        </section>

        <p className="section-note" style={{ textAlign: 'center', margin: '26px 0 6px' }}>
          {t('product.disclaimer')}
        </p>
      </div>
    </>
  )
}
