import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react'

import logoUrl from '../assets/logo.png'

import { NewBadge } from '../../../src/crazygame/components/NewBadge'
import {
  changeClass,
  formatDateTime,
  freshnessLabelKey,
  SCOPE_LABELS,
  type Language,
} from '../../../src/crazygame/lib'
import type { Quote } from '../../../src/crazygame/types'
import { useMobile } from '../context'

export function PageHeader({
  title,
  subtitle,
  back = false,
  onBack,
  actions,
  disclaimer = true,
  compactTitle,
}: {
  title: string
  subtitle?: string
  back?: boolean
  onBack?: () => void
  actions?: ReactNode
  disclaimer?: boolean
  compactTitle?: string
}) {
  const { t, scrollRef, showDisclaimer, dismissDisclaimer } = useMobile()

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    let frame = 0
    const update = () => {
      frame = 0
      const progress = Math.min(1, Math.max(0, element.scrollTop / 44))
      element.style.setProperty('--nav-p', progress.toFixed(3))
      element.classList.toggle('is-scrolled', element.scrollTop > 0)
    }
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(update)
    }
    update()
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      element.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
      element.style.removeProperty('--nav-p')
    }
  }, [scrollRef, title])

  return (
    <>
      <header className="page-nav">
        <div className="nav-compact">
          {back ? (
            <button
              type="button"
              className="nav-back"
              onClick={onBack}
              aria-label={t('mobile.back')}
            >
              <ChevronLeft size={19} />
            </button>
          ) : (
            <span className="nav-brand">
              <span className="nav-brand-mark">
                <img src={logoUrl} alt="" />
              </span>
              <span className="nav-brand-name">CrazyGame</span>
            </span>
          )}
          <span className="nav-compact-title">{compactTitle ?? title}</span>
          <div className="nav-actions">{actions}</div>
        </div>
      </header>
      <div className="nav-large">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {disclaimer && showDisclaimer ? (
        <DisclaimerBanner onDismiss={dismissDisclaimer} />
      ) : null}
    </>
  )
}

function DisclaimerBanner({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="disclaimer-banner" role="note">
      <span className="disclaimer-icon">
        <AlertTriangle size={14} />
      </span>
      <p>{t('disclaimer.text')}</p>
      <button
        type="button"
        className="disclaimer-close"
        onClick={onDismiss}
        aria-label={t('disclaimer.dismiss')}
      >
        <X size={13} />
      </button>
    </div>
  )
}

export function SectionHead({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="section-head">
      <div>
        <h2>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {action}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  accent = false,
  compact = false,
  ariaLabel,
  className = '',
}: {
  value: T
  options: Array<{ value: T; label: ReactNode }>
  onChange: (value: T) => void
  accent?: boolean
  compact?: boolean
  ariaLabel?: string
  className?: string
}) {
  return (
    <div
      className={`segmented${accent ? ' accent' : ''}${compact ? ' compact' : ''} ${className}`.trim()}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={value === option.value ? 'is-on' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({
  active = false,
  onClick,
  children,
  disabled = false,
  className = '',
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      className={`chip${active ? ' is-on' : ''} ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  ariaLabel?: string
  disabled?: boolean
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={ariaLabel}
        disabled={disabled}
      />
      <span className="switch-track" />
      {label ? <span className="switch-text">{label}</span> : null}
    </label>
  )
}

export function MarketTag({
  market,
  assetType,
  scope,
}: {
  market?: string
  assetType?: string
  scope?: string
}) {
  const { t } = useTranslation()
  if (scope !== undefined) {
    const tone =
      scope === 'fund_open_end'
        ? 'fund'
        : scope === ''
          ? 'undecided'
          : scope
    return <span className={`tag ${tone}`}>{t(SCOPE_LABELS[scope])}</span>
  }
  if (assetType === 'gold' || market === 'GOLD') {
    return <span className="tag gold">{t('asset.gold')}</span>
  }
  if (assetType === 'open_end_fund') {
    return <span className="tag fund">{t('asset.open_end_fund')}</span>
  }
  if (assetType === 'listed_etf') {
    return <span className="tag etf">{t('asset.listed_etf')}</span>
  }
  const tone = (market ?? '').toLowerCase()
  return <span className={`tag ${tone}`}>{t(`market.${market ?? 'CN'}`)}</span>
}

export function InstrumentBadge({ createdAt }: { createdAt?: string | null }) {
  return <NewBadge createdAt={createdAt} />
}

export function EmptyState({
  title,
  body,
  action,
  inline = false,
}: {
  title: string
  body: string
  action?: ReactNode
  inline?: boolean
}) {
  return (
    <div className={inline ? 'empty is-inline' : 'empty'}>
      <div className="empty-orbit" />
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  )
}

export function DataState({ quote }: { quote?: Quote | null }) {
  const { t, i18n } = useTranslation()
  if (!quote) return null
  return (
    <span className="data-state">
      <span className="badge">{t(freshnessLabelKey(quote.freshness))}</span>
      <span>{formatDateTime(quote.as_of, i18n.language as Language)}</span>
    </span>
  )
}

export function Sparkline({
  values,
  tone,
}: {
  values: number[]
  tone: 'up' | 'down'
}) {
  const points = useMemo(() => {
    if (values.length < 2) return ''
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || 1
    return values
      .map((value, index) => {
        const x = (index / (values.length - 1)) * 100
        const y = 32 - ((value - min) / span) * 28
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(' ')
  }, [values])
  if (!points) return <span className="spark" />
  return (
    <svg
      className={`spark ${tone}`}
      viewBox="0 0 100 34"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function smoothPath(points: Array<[number, number]>) {
  if (points.length < 2) return ''
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index]
    const p1 = points[index]
    const p2 = points[index + 1]
    const p3 = points[index + 2] || p2
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return d
}

export function LineChart({
  points,
  tone,
}: {
  points: Array<{ date: string; value: number }>
  tone: 'up' | 'down'
}) {
  const reactId = useId().replace(/:/g, '')
  if (points.length < 2) {
    return <p className="loading-line">--</p>
  }
  const width = 334
  const height = 132
  const pad = 5
  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const coordinates: Array<[number, number]> = points.map((point, index) => [
    pad + (index / (points.length - 1)) * (width - pad * 2),
    pad + (1 - (point.value - min) / span) * (height - pad * 2),
  ])
  const path = smoothPath(coordinates)
  const area = `${path} L${coordinates[coordinates.length - 1][0].toFixed(1)} ${height} L${coordinates[0][0].toFixed(1)} ${height} Z`
  return (
    <svg
      className="chart"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`chart-${reactId}-up`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="oklch(73% 0.18 18)" stopOpacity=".3" />
          <stop offset="1" stopColor="oklch(73% 0.18 18)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`chart-${reactId}-down`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="oklch(79% 0.14 158)" stopOpacity=".28" />
          <stop offset="1" stopColor="oklch(79% 0.14 158)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line className="grid-line" x1={pad} y1={height * 0.32} x2={width - pad} y2={height * 0.32} />
      <line className="grid-line" x1={pad} y1={height * 0.68} x2={width - pad} y2={height * 0.68} />
      <path d={area} fill={`url(#chart-${reactId}-${tone})`} />
      <path className={`line ${tone}`} d={path} />
    </svg>
  )
}

export function ChartAxis({ points }: { points: Array<{ date: string; value: number }> }) {
  if (points.length < 2) return null
  const indexes = [0, Math.floor(points.length / 2), points.length - 1]
  return (
    <div className="chart-axis">
      {indexes.map((index) => (
        <span key={index}>{points[index].date.slice(0, 7)}</span>
      ))}
    </div>
  )
}

export function Sheet({
  title,
  subtitle,
  children,
  footer,
  onClose,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ startY: number } | null>(null)
  const dragYRef = useRef(0)

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    dragRef.current = { startY: event.clientY }
    dragYRef.current = 0
    setDragging(true)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointers and already-released touches cannot be captured.
    }
  }

  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    const next = Math.max(0, event.clientY - dragRef.current.startY)
    dragYRef.current = next
    setDragY(next)
  }

  function endDrag() {
    if (!dragRef.current) return
    dragRef.current = null
    setDragging(false)
    if (dragYRef.current > 96) onClose()
    dragYRef.current = 0
    setDragY(0)
  }

  return createPortal(
    <div className="sheet-portal">
      <div
        className="backdrop"
        style={dragY ? { opacity: Math.max(0.45, 1 - dragY / 700) } : undefined}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        <section
          className={`sheet${dragging ? ' is-dragging' : ''}`}
          style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <div
            className="sheet-drag"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div className="sheet-grab" />
            <header className="sheet-head">
              <div className="head-copy">
                <h2>{title}</h2>
                {subtitle ? <p>{subtitle}</p> : null}
              </div>
              <button
                type="button"
                className="sheet-close"
                onClick={onClose}
                aria-label={t('common.close')}
              >
                <X size={16} />
              </button>
            </header>
          </div>
          <div className="sheet-body">{children}</div>
          {footer ? <footer className="sheet-foot">{footer}</footer> : null}
        </section>
      </div>
    </div>,
    document.body
  )
}

export function FullSheet({
  title,
  subtitle,
  children,
  footer,
  onClose,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="fullsheet">
      <div className="fullsheet-nav">
        <button
          type="button"
          className="nav-back"
          onClick={onClose}
          aria-label={t('common.close')}
        >
          <X size={18} />
        </button>
        <div>
          <h2>{title}</h2>
          {subtitle ? <div className="sub">{subtitle}</div> : null}
        </div>
      </div>
      <div className="fullsheet-body">{children}</div>
      {footer ? <div className="fullsheet-foot">{footer}</div> : null}
    </div>
  )
}

export function ConfirmDialog({
  title,
  body,
  details,
  confirmLabel,
  onConfirm,
  onClose,
  danger = false,
  busy = false,
}: {
  title: string
  body: string
  details?: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  danger?: boolean
  busy?: boolean
}) {
  const { t } = useTranslation()
  return createPortal(
    <div className="backdrop confirm-wrap confirm-portal" onClick={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <div className="confirm">
        <h2>{title}</h2>
        <p>{body}</p>
        {details ? <div className="confirm-details">{details}</div> : null}
        <div className="actions">
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export function TrendText({
  value,
  children,
}: {
  value: number | null | undefined
  children: ReactNode
}) {
  return <span className={changeClass(value)}>{children}</span>
}

export function Arrow({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  if (direction === 'flat') return null
  return direction === 'up' ? <ChevronRight size={13} /> : <ChevronRight size={13} />
}
