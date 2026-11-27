import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { api } from '../api'
import { changeClass, formatMoney, formatPercent, type Language } from '../lib'
import type {
  InboxMessage,
  OverviewAggregate,
  OverviewInsight,
  RankingItem,
  WatchlistMover,
} from '../types'
import { NewBadge } from './NewBadge'
import { ScopeTag } from './ScopeTag'

function CardShell({
  title,
  subtitle,
  children,
  action,
  testId,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
  action?: React.ReactNode
  testId?: string
}) {
  return (
    <section className="glass-panel overview-card" data-testid={testId}>
      <header className="overview-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action ? <div className="overview-card-action">{action}</div> : null}
      </header>
      {children}
    </section>
  )
}

export function AggregateCard() {
  const { t, i18n } = useTranslation()
  const language = i18n.language as Language
  const [data, setData] = useState<OverviewAggregate | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    api
      .overviewAggregate()
      .then((payload) => {
        if (active) setData(payload)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <CardShell title={t('overview.totalAssets')} subtitle={t('overview.aggregateSub')}>
      {failed ? (
        <p className="card-error" data-testid="aggregate-error">
          {t('common.unknownError')}
        </p>
      ) : null}
      {!failed && !data ? <p className="overview-placeholder">{t('common.loading')}</p> : null}
      {data ? (
        <div className="agg-body">
          <div className="agg-figure">
            <span className="agg-total" data-testid="aggregate-total">
              {formatMoney(data.total_value, data.currency, language)}
            </span>
          </div>
          <div className="agg-delta">
            <div>
              <span>{t('overview.todayPnl')}</span>
              <strong className={changeClass(data.day_pnl)}>
                {formatMoney(data.day_pnl, data.currency, language)}{' '}
                <em>{formatPercent(data.day_pnl_pct)}</em>
              </strong>
            </div>
            <div>
              <span>{t('overview.totalPnl')}</span>
              <strong className={changeClass(data.total_pnl)}>
                {formatMoney(data.total_pnl, data.currency, language)}{' '}
                <em>{formatPercent(data.total_pnl_pct)}</em>
              </strong>
            </div>
            <div>
              <span>{t('overview.invested')}</span>
              <strong>{formatMoney(data.invested, data.currency, language)}</strong>
            </div>
          </div>
          <div className="alloc-bar" role="img" aria-label={t('overview.positionLabel')}>
            <i
              style={{ width: `${Math.round((data.position_ratio ?? 0) * 100)}%` }}
            />
          </div>
          <div className="alloc-legend">
            <span>
              {t('overview.marketValueLabel')}{' '}
              <b>{Math.round((data.position_ratio ?? 0) * 100)}%</b>
            </span>
            <span>
              {t('overview.cashLabel')}{' '}
              <b>{formatMoney(data.cash, data.currency, language)}</b>
            </span>
          </div>
        </div>
      ) : null}
    </CardShell>
  )
}

export function RankingCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [sort, setSort] = useState<'return' | 'day'>('return')
  const [reloadKey, setReloadKey] = useState(0)
  const [items, setItems] = useState<RankingItem[]>([])
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .overviewRanking(sort)
      .then((payload) => {
        if (!active) return
        setItems(payload.items)
        setFailed(false)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sort, reloadKey])

  return (
    <CardShell
      title={t('overview.ranking')}
      subtitle={t('overview.rankingSub')}
      action={
        <div className="segmented compact" role="group">
          <button
            type="button"
            className={sort === 'return' ? 'is-on' : ''}
            onClick={() => setSort('return')}
          >
            {t('overview.sortByReturn')}
          </button>
          <button
            type="button"
            className={sort === 'day' ? 'is-on' : ''}
            onClick={() => setSort('day')}
          >
            {t('overview.sortByDay')}
          </button>
        </div>
      }
    >
      {failed ? (
        <div className="card-error" data-testid="ranking-error">
          <b>{t('overview.rankingFailed')}</b>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            {t('overview.rankingRetry')}
          </button>
        </div>
      ) : null}

      {!failed && loading && !items.length ? (
        <p className="overview-placeholder">{t('common.loading')}</p>
      ) : null}

      {!failed && !loading && !items.length ? (
        <p className="overview-placeholder">{t('overview.rankingEmpty')}</p>
      ) : null}

      {!failed && items.length ? (
        <div className="rank-list">
          {items.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className="rank-row"
              onClick={() => navigate(`/portfolios?id=${item.id}`)}
            >
              <span className="rank-idx">{index + 1}</span>
              <span className="rank-name">
                <strong>{item.name}</strong>
                <ScopeTag scope={item.scope} />
                <NewBadge createdAt={item.created_at} />
              </span>
              <span className={`col-return ${changeClass(item.total_pnl_pct)}`}>
                {formatPercent(item.total_pnl_pct)}
              </span>
              <span className={`col-day ${changeClass(item.day_change_pct)}`}>
                {formatPercent(item.day_change_pct)}
              </span>
              <span className="col-streak">
                {item.streak > 0 ? (
                  <span className="streak">
                    ▲ {t('overview.streakDays', { count: item.streak })}
                  </span>
                ) : (
                  <span className="streak is-off">{t('overview.streakNone')}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </CardShell>
  )
}

function firstParagraph(markdown: string): string {
  return (
    markdown
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#') && !line.startsWith('>')) ?? ''
  )
}

export function InsightCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [data, setData] = useState<OverviewInsight | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    api
      .overviewInsight()
      .then((payload) => {
        if (active) setData(payload)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  if (failed) {
    return (
      <CardShell title={t('overview.insight')} subtitle={t('overview.insightSub')}>
        <p className="card-error">{t('common.unknownError')}</p>
      </CardShell>
    )
  }

  if (!data) {
    return (
      <CardShell title={t('overview.insight')} subtitle={t('overview.insightSub')}>
        <p className="overview-placeholder" data-testid="insight-empty">
          {t('overview.insightEmpty')}
        </p>
      </CardShell>
    )
  }

  return (
    <CardShell
      title={`${data.portfolio_name} · ${t('overview.insight')}`}
      subtitle={t('overview.insightSub')}
      testId="insight-card"
    >
      <p className="insight-lead">{firstParagraph(data.content_markdown)}</p>
      <div className="insight-meta">
        <span>{data.model_label || 'CrazyGame'}</span>
        <span>·</span>
        <span>{data.trade_date}</span>
      </div>
      <button
        type="button"
        className="button button-ghost"
        onClick={() => navigate(`/portfolios?id=${data.portfolio_id}`)}
      >
        {t('overview.viewFull')}
      </button>
    </CardShell>
  )
}

export function InboxCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [messages, setMessages] = useState<InboxMessage[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api
      .inbox(true)
      .then((payload) => {
        if (active) setMessages(payload.items)
      })
      .catch(() => {
        if (active) setMessages([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <CardShell
      title={t('overview.unreadTitle')}
      subtitle={`${messages.length} · ${t('common.unread')}`}
    >
      {loading ? <p className="overview-placeholder">{t('common.loading')}</p> : null}
      {!loading && !messages.length ? (
        <p className="overview-placeholder">{t('overview.unreadEmpty')}</p>
      ) : null}
      {messages.length ? (
        <div className="unread-list" data-testid="unread-list">
          {messages.map((message) => (
            <button
              type="button"
              key={message.id}
              className="unread-row"
              onClick={() => navigate('/alerts')}
            >
              <span className="mark" aria-hidden="true" />
              <span>
                <strong>{message.title}</strong>
                <p>{message.summary}</p>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        className="button button-ghost"
        onClick={() => navigate('/alerts')}
      >
        {t('overview.viewAllMessages')}
      </button>
    </CardShell>
  )
}

export function MoversCard() {
  const { t, i18n } = useTranslation()
  const language = i18n.language as Language
  const [items, setItems] = useState<WatchlistMover[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api
      .watchlistMovers(4)
      .then((payload) => {
        if (active) setItems(payload.items)
      })
      .catch(() => {
        if (active) setItems([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <CardShell title={t('overview.movers')} subtitle={t('overview.moversSub')}>
      {loading ? <p className="overview-placeholder">{t('common.loading')}</p> : null}
      {!loading && !items.length ? (
        <p className="overview-placeholder">{t('overview.moversEmpty')}</p>
      ) : null}
      {items.length ? (
        <div className="mover-strip" data-testid="movers">
          {items.map((item) => (
            <div className="mover" key={item.instrument_id}>
              <div className="who">
                <strong>{item.name}</strong>
                <small>
                  {item.symbol} · {t(`market.${item.market}`)}
                </small>
              </div>
              <div className={`px ${changeClass(item.change_pct)}`}>
                {formatMoney(item.current_price, 'CNY', language)}
                <small>{formatPercent(item.change_pct)}</small>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </CardShell>
  )
}
