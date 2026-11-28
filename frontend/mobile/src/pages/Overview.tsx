import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Plus, Settings } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { MarkdownReport } from '../../../src/crazygame/components/MarkdownReport'
import {
  changeClass,
  formatMoney,
  formatPercent,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  InboxMessage,
  OverviewAggregate,
  OverviewInsight,
  RankingItem,
  WatchlistMover,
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

export function Overview({
  onOpenPortfolio,
  onOpenMessages,
  onNewPortfolio,
  onOpenSettings,
}: {
  onOpenPortfolio: (id: number) => void
  onOpenMessages: () => void
  onNewPortfolio: () => void
  onOpenSettings: () => void
}) {
  const { t, i18n } = useTranslation()
  const { refreshKey, openModal } = useMobile()
  const language = i18n.language as Language
  const [aggregate, setAggregate] = useState<OverviewAggregate | null>(null)
  const [ranking, setRanking] = useState<RankingItem[]>([])
  const [insight, setInsight] = useState<OverviewInsight | null>(null)
  const [unread, setUnread] = useState<InboxMessage[]>([])
  const [movers, setMovers] = useState<WatchlistMover[]>([])
  const [sort, setSort] = useState<'return' | 'day'>('return')
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [rankingLoading, setRankingLoading] = useState(true)

  useEffect(() => {
    let active = true
    setFailed(false)
    setLoading(true)
    Promise.allSettled([
      api.overviewAggregate(),
      api.overviewInsight(),
      api.inbox(true),
      api.watchlistMovers(4),
    ]).then((results) => {
      if (!active) return
      const [aggregateResult, insightResult, inboxResult, moversResult] = results
      if (aggregateResult.status === 'fulfilled') setAggregate(aggregateResult.value)
      else setFailed(true)
      if (insightResult.status === 'fulfilled') setInsight(insightResult.value)
      if (inboxResult.status === 'fulfilled') setUnread(inboxResult.value.items)
      if (moversResult.status === 'fulfilled') setMovers(moversResult.value.items)
    }).finally(() => {
      if (active) setLoading(false)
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

  return (
    <>
      <PageHeader
        title={t('nav.overview')}
        subtitle={t('overview.subtitle')}
        actions={
          <>
            <button
              type="button"
              className="icon-btn accent"
              onClick={onNewPortfolio}
              aria-label={t('overview.createGroup')}
            >
              <Plus size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenSettings}
              aria-label={t('nav.settings')}
            >
              <Settings size={18} />
            </button>
          </>
        }
      />
      <div className="page">
        {failed ? (
          <p className="loading-line">{t('common.unknownError')}</p>
        ) : null}

        <section className="card hero">
          <div className="hero-top">
            <span className="hero-label">{t('overview.totalAssets')}</span>
            <span className="tag soft">{t('overview.aggregateSub')}</span>
          </div>
          {aggregate ? (
            <>
              <div className="hero-total">
                {formatMoney(aggregate.total_value, aggregate.currency, language)}
              </div>
              <div className="pnl-grid">
                <div className="pnl-item">
                  <span>{t('overview.todayPnl')}</span>
                  <strong className={changeClass(aggregate.day_pnl)}>
                    {formatMoney(aggregate.day_pnl, aggregate.currency, language)}
                    <em>{formatPercent(aggregate.day_pnl_pct)}</em>
                  </strong>
                </div>
                <div className="pnl-item">
                  <span>{t('overview.totalPnl')}</span>
                  <strong className={changeClass(aggregate.total_pnl)}>
                    {formatMoney(aggregate.total_pnl, aggregate.currency, language)}
                    <em>{formatPercent(aggregate.total_pnl_pct)}</em>
                  </strong>
                </div>
              </div>
              <div className="invested">
                <span>{t('overview.invested')}</span>
                <b>{formatMoney(aggregate.invested, aggregate.currency, language)}</b>
              </div>
              <div className="alloc">
                <div className="alloc-bar">
                  <i style={{ width: `${Math.round((aggregate.position_ratio ?? 0) * 100)}%` }} />
                </div>
                <div className="alloc-legend">
                  <span>
                    {t('overview.marketValueLabel')}{' '}
                    <b>{Math.round((aggregate.position_ratio ?? 0) * 100)}%</b>
                  </span>
                  <span>
                    {t('overview.cashLabel')}{' '}
                    <b>{formatMoney(aggregate.cash, aggregate.currency, language)}</b>
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="loading-line">{t('common.loading')}</p>
          )}
        </section>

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
                <div className="report-clamp">
                  <MarkdownReport content={insight.content_markdown} />
                </div>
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
            title={t('overview.unreadTitle')}
            subtitle={t('alerts.unreadCount', { count: unread.length })}
          />
          <div className="card">
            {loading ? (
              <p className="loading-line">{t('common.loading')}</p>
            ) : unread.length ? (
              <div className="unread-list">
                {unread.map((message) => (
                  <button
                    type="button"
                    className="unread-row"
                    key={message.id}
                    onClick={() => openModal({ type: 'message', message })}
                  >
                    <span className="mark unread-dot" />
                    <span>
                      <strong>{message.title}</strong>
                      <p>{message.summary}</p>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="section-note">{t('overview.unreadEmpty')}</p>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-block"
              style={{ marginTop: 12 }}
              onClick={onOpenMessages}
            >
              {t('overview.viewAllMessages')}
            </button>
          </div>
        </section>

        <section className="section">
          <SectionHead title={t('overview.movers')} subtitle={t('overview.moversSub')} />
          {loading ? (
            <p className="loading-line">{t('common.loading')}</p>
          ) : movers.length ? (
            <div className="mover-scroll">
              {movers.map((mover) => (
                <div className="mover" key={mover.instrument_id}>
                  <div className="name">{mover.name}</div>
                  <div className="code">
                    {mover.symbol} · {t(`market.${mover.market}`)}
                  </div>
                  <div className="price">
                    {formatMoney(mover.current_price, 'CNY', language)}
                  </div>
                  <div className={`pct ${changeClass(mover.change_pct)}`}>
                    {formatPercent(mover.change_pct)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title={t('overview.moversEmpty')} body={t('overview.moversSub')} />
          )}
        </section>

        <p className="section-note" style={{ textAlign: 'center', margin: '26px 0 6px' }}>
          {t('product.disclaimer')}
        </p>
      </div>
    </>
  )
}
