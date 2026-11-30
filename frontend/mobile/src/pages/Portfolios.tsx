import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Settings } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import {
  changeClass,
  formatPercent,
} from '../../../src/crazygame/lib'
import type { PortfolioSummary } from '../../../src/crazygame/types'
import {
  EmptyState,
  InstrumentBadge,
  MarketTag,
  PageHeader,
} from '../components/ui'
import { useMobile } from '../context'

export function Portfolios({
  onOpenPortfolio,
  onNewPortfolio,
  onOpenSettings,
}: {
  onOpenPortfolio: (id: number) => void
  onNewPortfolio: () => void
  onOpenSettings: () => void
}) {
  const { t } = useTranslation()
  const { refreshKey } = useMobile()
  const [items, setItems] = useState<PortfolioSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const itemsRef = useRef<PortfolioSummary[]>([])
  const draggingRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const longPressRef = useRef<{
    timer: number
    x: number
    y: number
  } | null>(null)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .portfolios()
      .then((portfolios) => {
        if (!active) return
        setItems(portfolios.items)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  function cancelLongPress() {
    const pending = longPressRef.current
    if (pending) {
      window.clearTimeout(pending.timer)
      longPressRef.current = null
    }
  }

  function beginDrag(id: number) {
    draggingRef.current = id
    setDraggingId(id)
    const onMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault()
      const target = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest('[data-portfolio-row]') as HTMLElement | null
      if (!target) return
      const targetId = Number(target.dataset.portfolioRow)
      if (!targetId || targetId === draggingRef.current) return
      setItems((current) => {
        const sourceIndex = current.findIndex((item) => item.id === draggingRef.current)
        const targetIndex = current.findIndex((item) => item.id === targetId)
        if (sourceIndex < 0 || targetIndex < 0) return current
        const next = [...current]
        const [moved] = next.splice(sourceIndex, 1)
        next.splice(targetIndex, 0, moved)
        itemsRef.current = next
        return next
      })
    }
    const onUp = () => {
      draggingRef.current = null
      setDraggingId(null)
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 80)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      const ids = itemsRef.current.map((item) => item.id)
      api
        .reorderPortfolios(ids)
        .then((payload) => setItems(payload.items))
        .catch(() => undefined)
    }
    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp, { once: true })
  }

  function onCardPointerDown(event: React.PointerEvent, id: number) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelLongPress()
    const x = event.clientX
    const y = event.clientY
    const timer = window.setTimeout(() => {
      longPressRef.current = null
      if (typeof navigator.vibrate === 'function') navigator.vibrate(12)
      beginDrag(id)
    }, 420)
    longPressRef.current = { timer, x, y }
  }

  function onCardPointerMove(event: React.PointerEvent) {
    const pending = longPressRef.current
    if (!pending) return
    if (Math.abs(event.clientX - pending.x) > 8 || Math.abs(event.clientY - pending.y) > 8) {
      cancelLongPress()
    }
  }

  return (
    <>
      <PageHeader
        title={t('portfolios.title')}
        subtitle={t('portfolios.subtitle')}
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
        <div className="pf-summary">
          <div>
            <span>{t('mobile.portfolioCountLabel')}</span>
            <b>{t('mobile.portfolioCount', { count: items.length })}</b>
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          {loading ? (
            <p className="loading-line">{t('common.loading')}</p>
          ) : items.length ? (
            items.map((portfolio) => (
              <button
                type="button"
                key={portfolio.id}
                data-portfolio-row={portfolio.id}
                className={`pf-card-row${draggingId === portfolio.id ? ' is-dragging' : ''}`}
                onClick={() => {
                  if (suppressClickRef.current) return
                  onOpenPortfolio(portfolio.id)
                }}
                onPointerDown={(event) => onCardPointerDown(event, portfolio.id)}
                onPointerMove={onCardPointerMove}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onContextMenu={(event) => event.preventDefault()}
              >
                <span className="pf-card-main">
                  <span className="pf-card-title">
                    <strong>{portfolio.name}</strong>
                    <InstrumentBadge createdAt={portfolio.created_at} />
                  </span>
                  <span className="pf-card-meta">
                    <MarketTag scope={portfolio.scope} />
                    <span>
                      {portfolio.streak
                        ? `▲ ${t('overview.streakDays', { count: portfolio.streak })}`
                        : t('overview.streakNone')}
                    </span>
                  </span>
                </span>
                <span className="pf-card-nums">
                  <span className={`total ${changeClass(portfolio.total_pnl_pct)}`}>
                    {formatPercent(portfolio.total_pnl_pct)}
                  </span>
                  <span className="day">
                    {t('common.today')}{' '}
                    <b className={changeClass(portfolio.day_change_pct)}>
                      {formatPercent(portfolio.day_change_pct)}
                    </b>
                  </span>
                </span>
              </button>
            ))
          ) : (
            <EmptyState
              title={t('portfolios.empty')}
              body={t('portfolios.newHint')}
              action={
                <button type="button" className="btn btn-primary" onClick={onNewPortfolio}>
                  {t('portfolios.newPortfolio')}
                </button>
              }
            />
          )}
        </div>

        {!loading && items.length ? (
          <div className="new-card-dock">
            <button type="button" className="new-card" onClick={onNewPortfolio}>
              <Plus size={15} />
              {t('portfolios.newPortfolio')}
            </button>
          </div>
        ) : null}

        <p className="section-note" style={{ marginTop: 18 }}>
          {t('portfolios.scopeFromFirstTrade')}
        </p>
      </div>
    </>
  )
}
