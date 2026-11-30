import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Settings } from 'lucide-react'
import { Reorder, useDragControls } from 'motion/react'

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

const LONG_PRESS_MS = 240

function PortfolioCard({
  portfolio,
  onOpen,
  onDragEnd,
}: {
  portfolio: PortfolioSummary
  onOpen: () => void
  onDragEnd: () => void
}) {
  const { t } = useTranslation()
  const controls = useDragControls()
  const timerRef = useRef<number | null>(null)
  const originRef = useRef<{ x: number; y: number } | null>(null)
  const suppressClickRef = useRef(false)
  const unblockScrollRef = useRef<(() => void) | null>(null)
  const [pressing, setPressing] = useState(false)
  const [grabbed, setGrabbed] = useState(false)

  function unblockScroll() {
    unblockScrollRef.current?.()
    unblockScrollRef.current = null
  }

  function blockScroll() {
    if (unblockScrollRef.current) return
    const prevent = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    document.addEventListener('touchmove', prevent, { passive: false })
    unblockScrollRef.current = () => {
      document.removeEventListener('touchmove', prevent)
    }
  }

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      unblockScroll()
    },
    []
  )

  function cancelPress() {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    originRef.current = null
    setPressing(false)
  }

  function handlePointerDown(event: React.PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelPress()
    originRef.current = { x: event.clientX, y: event.clientY }
    setPressing(true)
    const originEvent = event
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setPressing(false)
      setGrabbed(true)
      suppressClickRef.current = true
      blockScroll()
      if (typeof navigator.vibrate === 'function') navigator.vibrate(12)
      controls.start(originEvent)
      const finish = () => {
        unblockScroll()
        setGrabbed(false)
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 120)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
      }
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(event: React.PointerEvent) {
    const origin = originRef.current
    if (!origin) return
    if (
      Math.abs(event.clientX - origin.x) > 8 ||
      Math.abs(event.clientY - origin.y) > 8
    ) {
      cancelPress()
    }
  }

  function releasePress() {
    cancelPress()
    unblockScroll()
    setGrabbed(false)
    if (suppressClickRef.current) {
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 120)
    }
  }

  return (
    <Reorder.Item
      value={portfolio}
      as="div"
      className="pf-reorder-item"
      dragListener={false}
      dragControls={controls}
      whileDrag={{ scale: 1.01, zIndex: 5 }}
      onDragEnd={() => {
        unblockScroll()
        setGrabbed(false)
        setPressing(false)
        suppressClickRef.current = true
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 120)
        onDragEnd()
      }}
    >
      <button
        type="button"
        className={`pf-card-row${pressing ? ' is-pressing' : ''}${
          grabbed ? ' is-grabbed' : ''
        }`}
        onClick={() => {
          if (suppressClickRef.current) return
          onOpen()
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={releasePress}
        onPointerCancel={releasePress}
        onPointerLeave={cancelPress}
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
  const { refreshKey } = useMobile()
  const [items, setItems] = useState<PortfolioSummary[]>([])
  const [loading, setLoading] = useState(true)
  const itemsRef = useRef<PortfolioSummary[]>([])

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
                  onOpen={() => onOpenPortfolio(portfolio.id)}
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
