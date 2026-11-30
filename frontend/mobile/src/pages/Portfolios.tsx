import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Plus, Pencil, Settings, Trash2 } from 'lucide-react'
import { Reorder } from 'motion/react'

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
import { useLongPressDrag } from '../components/useLongPressDrag'
import { useMobile } from '../context'

function PortfolioCard({
  portfolio,
  swiped,
  onSwipe,
  onOpen,
  onEdit,
  onDelete,
  onDragEnd,
}: {
  portfolio: PortfolioSummary
  swiped: boolean
  onSwipe: (id: number | null) => void
  onOpen: () => void
  onEdit: () => void
  onDelete: () => void
  onDragEnd: () => void
}) {
  const { t } = useTranslation()
  const [offset, setOffset] = useState(0)
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const ignoreClickRef = useRef(false)
  const drag = useLongPressDrag({
    onDragEnd,
    onGrab: () => {
      onSwipe(null)
      setOffset(0)
    },
  })

  function ignoreClick() {
    ignoreClickRef.current = true
    window.setTimeout(() => {
      ignoreClickRef.current = false
    }, 220)
  }

  return (
    <Reorder.Item
      value={portfolio}
      as="div"
      className={`pf-reorder-item${drag.grabbed ? ' is-grabbed' : ''}`}
      dragListener={false}
      dragControls={drag.controls}
      whileDrag={{ scale: 1.01, zIndex: 5 }}
      onDragEnd={drag.handleDragEnd}
    >
      <div className="pf-swipe-wrap">
        {swiped || offset < 0 ? (
          <div className="pf-swipe-actions">
            <button type="button" className="edit" onClick={onEdit}>
              <Pencil size={16} />
              <span>{t('common.edit')}</span>
            </button>
            <button type="button" className="remove" onClick={onDelete}>
              <Trash2 size={16} />
              <span>{t('common.delete')}</span>
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className={`pf-card-row${drag.pressing ? ' is-pressing' : ''}${
            drag.grabbed ? ' is-grabbed' : ''
          }`}
          style={
            swiped || offset
              ? { transform: `translateX(${swiped ? -132 : offset}px)` }
              : undefined
          }
          onClick={() => {
            if (ignoreClickRef.current || drag.suppressClickRef.current) return
            onOpen()
          }}
          onPointerDown={(event) => {
            startRef.current = {
              x: event.clientX,
              y: event.clientY,
              moved: false,
            }
            drag.handlers.onPointerDown(event)
          }}
          onPointerMove={(event) => {
            drag.handlers.onPointerMove(event)
            if (drag.grabbedRef.current) return
            const start = startRef.current
            if (!start) return
            const dx = event.clientX - start.x
            const dy = event.clientY - start.y
            if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
              start.moved = true
              setOffset(Math.max(-132, Math.min(0, dx + (swiped ? -132 : 0))))
            }
          }}
          onPointerUp={(event) => {
            drag.handlers.onPointerUp()
            const start = startRef.current
            startRef.current = null
            if (!start) return
            if (drag.suppressClickRef.current) {
              ignoreClick()
              setOffset(0)
              return
            }
            if (!start.moved) {
              const dy = Math.abs(event.clientY - start.y)
              if (dy > 8) {
                setOffset(0)
                return
              }
              ignoreClick()
              if (swiped) {
                onSwipe(null)
                return
              }
              onOpen()
              return
            }
            ignoreClick()
            const dx = event.clientX - start.x
            if (swiped) onSwipe(dx > 40 ? null : portfolio.id)
            else onSwipe(dx < -50 ? portfolio.id : null)
            setOffset(0)
          }}
          onPointerCancel={() => {
            drag.handlers.onPointerCancel()
            startRef.current = null
            setOffset(0)
          }}
          onPointerLeave={drag.handlers.onPointerLeave}
          onContextMenu={drag.handlers.onContextMenu}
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
      </div>
    </Reorder.Item>
  )
}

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
  const { refreshKey, scrollRef, openModal } = useMobile()
  const [items, setItems] = useState<PortfolioSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [swipedId, setSwipedId] = useState<number | null>(null)
  const [dockPinned, setDockPinned] = useState(false)
  const itemsRef = useRef<PortfolioSummary[]>([])
  const naturalButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    if (loading || !items.length) {
      setDockPinned(false)
      return
    }
    const button = naturalButtonRef.current
    const scroller = scrollRef.current
    if (!button || !scroller) return
    let frame = 0
    const update = () => {
      frame = 0
      const rect = button.getBoundingClientRect()
      const tabbar = document.querySelector('.tabbar')
      const bottomEdge = tabbar
        ? tabbar.getBoundingClientRect().top
        : window.innerHeight
      setDockPinned(rect.bottom > bottomEdge + rect.height / 2)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    const settle = window.setTimeout(update, 380)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.clearTimeout(settle)
      scroller.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [loading, items.length, scrollRef])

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

  function reorder(next: PortfolioSummary[]) {
    setItems(next)
    itemsRef.current = next
  }

  function commitOrder() {
    api
      .reorderPortfolios(itemsRef.current.map((item) => item.id))
      .then((payload) => setItems(payload.items))
      .catch(() => undefined)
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
            <Reorder.Group
              as="div"
              axis="y"
              className="pf-list"
              values={items}
              onReorder={reorder}
            >
              {items.map((portfolio) => (
                <PortfolioCard
                  key={portfolio.id}
                  portfolio={portfolio}
                  swiped={swipedId === portfolio.id}
                  onSwipe={setSwipedId}
                  onOpen={() => onOpenPortfolio(portfolio.id)}
                  onEdit={() => openModal({ type: 'editPortfolio', portfolio })}
                  onDelete={() => openModal({ type: 'deletePortfolio', portfolio })}
                  onDragEnd={commitOrder}
                />
              ))}
            </Reorder.Group>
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
          <>
            <div className="new-card-dock">
              <button
                ref={naturalButtonRef}
                type="button"
                className={`new-card${dockPinned ? ' is-hidden' : ''}`}
                onClick={onNewPortfolio}
              >
                <Plus size={15} />
                {t('portfolios.newPortfolio')}
              </button>
            </div>
            {dockPinned
              ? createPortal(
                  <div className="new-card-dock is-fixed">
                    <button
                      type="button"
                      className="new-card"
                      onClick={onNewPortfolio}
                    >
                      <Plus size={15} />
                      {t('portfolios.newPortfolio')}
                    </button>
                  </div>,
                  document.body
                )
              : null}
          </>
        ) : null}

        <p className="section-note" style={{ marginTop: 18 }}>
          {t('portfolios.scopeFromFirstTrade')}
        </p>
      </div>
    </>
  )
}
