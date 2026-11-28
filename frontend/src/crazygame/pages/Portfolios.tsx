import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'

import { api } from '../api'
import { DateField } from '../components/DateField'
import { Dialog } from '../components/Dialog'
import { MarkdownReport } from '../components/MarkdownReport'
import { NewBadge } from '../components/NewBadge'
import { ScopeTag } from '../components/ScopeTag'
import { SubscriptionDialog } from '../components/SubscriptionDialog'
import { Button, PageHeader } from '../components/ui'
import { SCOPE_LABELS, changeClass, formatMoney, formatPercent, type Language } from '../lib'
import type {
  Instrument,
  PortfolioDetail,
  PortfolioReport,
  PortfolioScope,
  PortfolioSummary,
  PortfolioTrade,
  WatchlistItem,
} from '../types'

function scopeOf(item: { market: string; asset_type: string }): PortfolioScope {
  if (item.asset_type === 'open_end_fund') return 'fund_open_end'
  if (item.asset_type === 'listed_etf') return 'cn'
  return item.market.toLowerCase() as PortfolioScope
}

function optionTagKey(option: { market: string; asset_type: string }) {
  if (option.asset_type === 'stock') return `market.${option.market}`
  return option.asset_type === 'listed_etf'
    ? 'asset.listed_etf'
    : 'asset.open_end_fund'
}

interface PickerInstrument {
  id?: number
  symbol: string
  name: string
  market: string
  asset_type: string
  quantity: number
}

interface StagedTrade {
  key: string
  instrument: PickerInstrument
  side: 'buy' | 'sell'
  mode: 'amount' | 'shares'
  amount: string
  shares: string
  price: number | null
  date: string
}

function Chart({ points }: { points: Array<{ date: string; value: number }> }) {
  if (points.length < 2) {
    return <p className="overview-placeholder">--</p>
  }
  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const path = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 720
      const y = 190 - ((value - min) / span) * 160
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg
      className="pf-chart"
      viewBox="0 0 720 210"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

export function PortfoliosPage() {
  const { t, i18n } = useTranslation()
  const language = i18n.language as Language
  const [searchParams, setSearchParams] = useSearchParams()
  const [items, setItems] = useState<PortfolioSummary[]>([])
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [detail, setDetail] = useState<PortfolioDetail | null>(null)
  const [series, setSeries] = useState<Array<{ date: string; value: number }>>([])
  const [report, setReport] = useState<PortfolioReport | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [tradeOpen, setTradeOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [remoteResults, setRemoteResults] = useState<Instrument[]>([])
  const [selected, setSelected] = useState<PickerInstrument | null>(null)
  const [tradeSide, setTradeSide] = useState<'buy' | 'sell'>('buy')
  const [tradeMode, setTradeMode] = useState<'amount' | 'shares'>('amount')
  const [tradeAmount, setTradeAmount] = useState('')
  const [tradeShares, setTradeShares] = useState('')
  const [tradePrice, setTradePrice] = useState<number | null>(null)
  const [staged, setStaged] = useState<StagedTrade[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [tradeError, setTradeError] = useState('')
  const [closeGuard, setCloseGuard] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  const [subscriptionOpen, setSubscriptionOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newCapital, setNewCapital] = useState('')
  const [editOpen, setEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editCapital, setEditCapital] = useState('')
  const [deleteGuard, setDeleteGuard] = useState(false)
  const [tradeDate, setTradeDate] = useState(
    new Date().toISOString().slice(0, 10)
  )
  const [railDrag, setRailDrag] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    api
      .portfolios()
      .then((payload) => {
        if (!active) return
        setItems(payload.items)
        const requested = Number(searchParams.get('id') || 0)
        const next =
          payload.items.find((item) => item.id === requested)?.id ??
          payload.items[0]?.id ??
          null
        setSelectedId(next)
      })
      .catch((reason) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : t('common.unknownError'))
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    api
      .watchlistQuotes()
      .then((payload) => setWatchlist(payload.items))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (selectedId == null) {
      setDetail(null)
      return
    }
    let active = true
    api
      .portfolio(selectedId)
      .then((payload) => {
        if (active) setDetail(payload)
      })
      .catch(() => {
        if (active) setDetail(null)
      })
    api
      .portfolioSeries(selectedId, 365)
      .then((payload) => {
        if (active) setSeries(payload.points)
      })
      .catch(() => {
        if (active) setSeries([])
      })
    api
      .portfolioReportLatest(selectedId)
      .then((payload) => {
        if (active) setReport(payload)
      })
      .catch(() => {
        if (active) setReport(null)
      })
    return () => {
      active = false
    }
  }, [selectedId])

  useEffect(() => {
    if (!pickerOpen) return
    const trimmed = pickerQuery.trim()
    if (!trimmed) {
      setRemoteResults([])
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      api
        .search(trimmed)
        .then((payload) => {
          if (active) setRemoteResults(payload.items)
        })
        .catch(() => {
          if (active) setRemoteResults([])
        })
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [pickerQuery, pickerOpen])

  useEffect(() => {
    if (!pickerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setPickerOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [pickerOpen])

  function select(id: number) {
    setSelectedId(id)
    setSearchParams({ id: String(id) }, { replace: true })
  }

  async function refreshDetail() {
    if (selectedId == null) return
    const [payload, freshItems] = await Promise.all([
      api.portfolio(selectedId),
      api.portfolios(),
    ])
    setDetail(payload)
    setItems(freshItems.items)
  }

  async function toggleSubscription() {
    if (!detail) return
    const next = !detail.report_subscribed
    setDetail({ ...detail, report_subscribed: next })
    try {
      await api.updatePortfolio(detail.id, { report_subscribed: next })
      setItems((current) =>
        current.map((item) =>
          item.id === detail.id ? { ...item, report_subscribed: next } : item
        )
      )
    } catch {
      setDetail({ ...detail, report_subscribed: !next })
    }
  }

  function applySubscription(updated: PortfolioSummary) {
    setDetail((current) => (current ? { ...current, ...updated } : current))
    setItems((current) =>
      current.map((item) => (item.id === updated.id ? updated : item))
    )
  }

  const hasTrades = (detail?.trades.length ?? 0) > 0
  const fixedScope = hasTrades && detail ? detail.scope : null

  const heldOptions = useMemo<PickerInstrument[]>(() => {
    const seen = new Set<string>()
    const options: PickerInstrument[] = []
    for (const position of detail?.positions ?? []) {
      const key = `${position.market}:${position.symbol}`
      if (seen.has(key)) continue
      seen.add(key)
      options.push({
        id: position.instrument_id,
        symbol: position.symbol,
        name: position.name,
        market: position.market,
        asset_type: position.asset_type,
        quantity: position.quantity,
      })
    }
    return options
  }, [detail])

  const watchOptions = useMemo<PickerInstrument[]>(() => {
    const held = new Set(heldOptions.map((option) => `${option.market}:${option.symbol}`))
    return watchlist
      .filter((item) => !held.has(`${item.market}:${item.symbol}`))
      .filter((item) => !fixedScope || scopeOf(item) === fixedScope)
      .map((item) => ({
        id: item.instrument_id,
        symbol: item.symbol,
        name: item.name,
        market: item.market,
        asset_type: item.asset_type,
        quantity: 0,
      }))
  }, [watchlist, heldOptions, fixedScope])

  const searchOptions = useMemo<PickerInstrument[]>(() => {
    const known = new Set(
      [...heldOptions, ...watchOptions].map((option) => `${option.market}:${option.symbol}`)
    )
    return remoteResults
      .filter((item) => !known.has(`${item.market}:${item.symbol}`))
      .filter((item) => !fixedScope || scopeOf(item) === fixedScope)
      .map((item) => ({
        symbol: item.symbol,
        name: item.name,
        market: item.market,
        asset_type: item.asset_type,
        quantity: 0,
      }))
  }, [remoteResults, heldOptions, watchOptions, fixedScope])

  function filterOptions(options: PickerInstrument[]) {
    const query = pickerQuery.trim().toLowerCase()
    if (!query) return options
    return options.filter(
      (option) =>
        option.name.toLowerCase().includes(query) ||
        option.symbol.toLowerCase().includes(query)
    )
  }

  const shareUnit =
    selected?.asset_type === 'open_end_fund'
      ? t('portfolios.unitFund')
      : t('portfolios.unitStock')

  const displayPrice = tradePrice

  const previewQuantity = useMemo(() => {
    if (tradeMode === 'shares') {
      const value = Number(tradeShares)
      return Number.isFinite(value) && value > 0 ? value : null
    }
    const amount = Number(tradeAmount)
    if (!Number.isFinite(amount) || amount <= 0 || !tradePrice) return null
    return amount / tradePrice
  }, [tradeMode, tradeShares, tradeAmount, tradePrice])

  const tradeAmountValue = useMemo(() => {
    if (tradeMode === 'amount') {
      const amount = Number(tradeAmount)
      return Number.isFinite(amount) && amount > 0 ? amount : null
    }
    if (previewQuantity == null || !tradePrice) return null
    return previewQuantity * tradePrice
  }, [tradeMode, tradeAmount, previewQuantity, tradePrice])

  const cashCovers =
    tradeSide === 'buy' && tradeAmountValue != null && detail
      ? tradeAmountValue <= detail.cash
      : null
  const sellExceeds =
    tradeSide === 'sell' && previewQuantity != null && selected
      ? previewQuantity > (selected.quantity || 0) + 1e-9
      : null

  function loadPrice(instrument: PickerInstrument) {
    setTradePrice(null)
    if (instrument.id == null) return
    api
      .instrumentSeries(instrument.id, 7)
      .then((payload) => {
        const last = payload.points[payload.points.length - 1]
        setTradePrice(last ? last.value : null)
      })
      .catch(() => setTradePrice(null))
  }

  function pickInstrument(instrument: PickerInstrument) {
    setSelected(instrument)
    setPickerOpen(false)
    setPickerQuery('')
    setRemoteResults([])
    loadPrice(instrument)
  }

  function resetTradeForm() {
    setTradeSide('buy')
    setTradeMode('amount')
    setTradeAmount('')
    setTradeShares('')
    setTradeDate(new Date().toISOString().slice(0, 10))
  }

  function openTrade() {
    if (!detail) return
    const first = heldOptions[0] ?? watchOptions[0] ?? null
    setSelected(first)
    setTradePrice(null)
    if (first) loadPrice(first)
    resetTradeForm()
    setStaged([])
    setTradeError('')
    setPickerOpen(false)
    setPickerQuery('')
    setRemoteResults([])
    setTradeOpen(true)
  }

  function currentDraft(): Omit<StagedTrade, 'key'> | null {
    if (!selected) return null
    if (tradeMode === 'amount') {
      const amount = Number(tradeAmount)
      if (!Number.isFinite(amount) || amount <= 0) return null
    } else {
      const shares = Number(tradeShares)
      if (!Number.isFinite(shares) || shares <= 0) return null
    }
    return {
      instrument: selected,
      side: tradeSide,
      mode: tradeMode,
      amount: tradeAmount,
      shares: tradeShares,
      price: tradePrice,
      date: tradeDate,
    }
  }

  // Stages the current row when it has a real edit, always resets the form and
  // reopens the picker so consecutive instruments can be entered in one pass.
  function stageNextTrade() {
    const draft = currentDraft()
    if (draft) {
      setStaged((current) => [
        ...current,
        { ...draft, key: `${Date.now()}-${current.length}` },
      ])
    }
    setTradeError('')
    setTradeSide('buy')
    setTradeMode('amount')
    setTradeAmount('')
    setTradeShares('')
    setSelected(null)
    setTradePrice(null)
    setPickerQuery('')
    setRemoteResults([])
    setPickerOpen(true)
  }

  function discardTrade() {
    setTradeOpen(false)
    setStaged([])
    setTradeError('')
    resetTradeForm()
    setSelected(null)
    setTradePrice(null)
    setPickerOpen(false)
    setPickerQuery('')
    setRemoteResults([])
  }

  function requestCloseTrade() {
    if (closeGuard) return
    if (staged.length) {
      setCloseGuard(true)
      return
    }
    discardTrade()
  }

  async function submitAll() {
    if (!detail || submitting) return
    const drafts = [...staged]
    const current = currentDraft()
    if (current) drafts.push({ ...current, key: 'current' })
    if (!drafts.length) return
    setSubmitting(true)
    setTradeError('')
    let submitted = 0
    try {
      for (const draft of drafts) {
        await api.addTrade(detail.id, {
          ...(draft.instrument.id != null
            ? { instrument_id: draft.instrument.id }
            : {
                instrument: {
                  symbol: draft.instrument.symbol,
                  name: draft.instrument.name,
                  market: draft.instrument.market,
                  asset_type: draft.instrument.asset_type,
                },
              }),
          side: draft.side,
          trade_date: draft.date,
          input_mode: draft.mode,
          amount: draft.mode === 'amount' ? Number(draft.amount) : undefined,
          quantity: draft.mode === 'shares' ? Number(draft.shares) : undefined,
        })
        submitted += 1
      }
      discardTrade()
      await refreshDetail()
    } catch (reason) {
      setStaged(
        drafts
          .slice(submitted)
          .map((draft, index) => ({ ...draft, key: `left-${index}` }))
      )
      setTradeError(reason instanceof Error ? reason.message : t('common.unknownError'))
      await refreshDetail()
    } finally {
      setSubmitting(false)
    }
  }

  async function createPortfolio() {
    const name = newName.trim()
    if (!name) return
    try {
      const created = await api.createPortfolio({
        name,
        description: newDescription.trim().slice(0, 50),
        capital: newCapital ? Number(newCapital) : null,
        instrument_ids: [],
      })
      const payload = await api.portfolios()
      setItems(payload.items)
      setSelectedId(created.id)
      setSearchParams({ id: String(created.id) }, { replace: true })
      setNewOpen(false)
      setNewName('')
      setNewDescription('')
      setNewCapital('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  function openEdit() {
    if (!detail) return
    setEditName(detail.name)
    setEditDescription(detail.description)
    setEditCapital(detail.capital != null ? String(detail.capital) : '')
    setEditOpen(true)
  }

  async function saveEdit() {
    if (!detail) return
    const name = editName.trim()
    if (!name) return
    try {
      await api.updatePortfolio(detail.id, {
        name,
        description: editDescription.trim().slice(0, 50),
        capital: editCapital ? Number(editCapital) : null,
      })
      setEditOpen(false)
      await refreshDetail()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function deletePortfolio() {
    if (!detail) return
    const target = detail
    try {
      await api.removePortfolio(target.id)
      setDeleteGuard(false)
      setEditOpen(false)
      const payload = await api.portfolios()
      setItems(payload.items)
      const next = payload.items[0]?.id ?? null
      setSelectedId(next)
      if (next != null) setSearchParams({ id: String(next) }, { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function dropRail(targetId: number) {
    const dragged = railDrag
    setRailDrag(null)
    if (dragged == null || dragged === targetId) return
    const ids = items.map((item) => item.id)
    const from = ids.indexOf(dragged)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    ids.splice(to, 0, ids.splice(from, 1)[0])
    const byId = new Map(items.map((item) => [item.id, item]))
    setItems(ids.map((id) => byId.get(id) as PortfolioSummary))
    try {
      const payload = await api.reorderPortfolios(ids)
      setItems(payload.items)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
      api.portfolios().then((payload) => setItems(payload.items)).catch(() => undefined)
    }
  }

  const detailScopeLabel = detail ? t(SCOPE_LABELS[detail.scope]) : ''

  return (
    <>
      <PageHeader
        title={t('portfolios.title')}
        subtitle={t('portfolios.subtitle')}
        action={
          <button
            type="button"
            className="button button-primary"
            data-testid="new-portfolio"
            onClick={() => setNewOpen(true)}
          >
            {t('portfolios.newPortfolio')}
          </button>
        }
      />

      {error ? <p className="form-error">{error}</p> : null}

      {loading ? (
        <p className="overview-placeholder">{t('common.loading')}</p>
      ) : null}

      <div className="pf-layout">
        <aside className="pf-rail" aria-label={t('portfolios.title')}>
          {items.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`pf-item ${item.id === selectedId ? 'is-on' : ''} ${
                railDrag === item.id ? 'is-dragging' : ''
              }`}
              data-testid="portfolio-rail-item"
              draggable
              onDragStart={() => setRailDrag(item.id)}
              onDragEnd={() => setRailDrag(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                void dropRail(item.id)
              }}
              onClick={() => select(item.id)}
            >
              <span className="pf-item-line">
                <span className="pf-item-name">
                  <strong>{item.name}</strong>
                  <NewBadge createdAt={item.created_at} />
                </span>
                <span className={`v ${changeClass(item.total_pnl_pct)}`}>
                  {formatPercent(item.total_pnl_pct)}
                </span>
              </span>
              <small>
                <ScopeTag scope={item.scope} />
                <span data-testid="rail-streak">
                  {item.streak > 0
                    ? t('overview.streakDays', { count: item.streak })
                    : t('overview.streakNone')}
                </span>
              </small>
            </button>
          ))}
        </aside>

        <div className="pf-detail">
          {detail ? (
            <>
              <section className="glass-panel pf-head">
                <div className="pf-head-main">
                  <div className="pf-title">
                    <h2>{detail.name}</h2>
                    <ScopeTag scope={detail.scope} />
                  </div>
                  <p>{detail.description || t('portfolios.subtitle')}</p>
                </div>
                <div className="pf-head-actions">
                  <label className="pf-switch">
                    <input
                      type="checkbox"
                      data-testid="subscribe-toggle"
                      checked={detail.report_subscribed}
                      onChange={() => void toggleSubscription()}
                    />
                    <span className="pf-switch-track" />
                    {t('portfolios.subscribe')}
                  </label>
                  {detail.report_subscribed ? (
                    <button
                      type="button"
                      className="button button-secondary pf-subscription-action"
                      data-testid="subscription-config"
                      onClick={() => setSubscriptionOpen(true)}
                    >
                      <SlidersHorizontal size={14} />
                      {t('subscription.configure')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button-secondary pf-edit-action"
                    data-testid="edit-portfolio"
                    onClick={openEdit}
                  >
                    <Pencil size={14} />
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="button pf-trade-action"
                    data-testid="open-trade"
                    onClick={() => openTrade()}
                  >
                    <ArrowLeftRight size={14} />
                    {t('portfolios.trade')}
                  </button>
                </div>
              </section>

              <section className="pf-metrics">
                <div className="pf-metric">
                  <span>{t('overview.marketValueLabel')}</span>
                  <strong>{formatMoney(detail.market_value, detail.currency, language)}</strong>
                </div>
                <div className="pf-metric">
                  <span>{t('overview.todayPnl')}</span>
                  <strong className={changeClass(detail.day_change)}>
                    {formatMoney(detail.day_change, detail.currency, language)}
                  </strong>
                  <span className="sub">{formatPercent(detail.day_change_pct)}</span>
                </div>
                <div className="pf-metric">
                  <span>{t('overview.totalPnl')}</span>
                  <strong className={changeClass(detail.total_pnl_pct)}>
                    {formatPercent(detail.total_pnl_pct)}
                  </strong>
                  <span className="sub">
                    {formatMoney(detail.invested, detail.currency, language)}
                  </span>
                </div>
                <div className="pf-metric">
                  <span>{t('overview.positionLabel')}</span>
                  <strong>{Math.round((detail.position_ratio ?? 0) * 100)}%</strong>
                  <span className="sub">
                    {formatMoney(detail.cash, detail.currency, language)}
                  </span>
                </div>
              </section>

              {detail.cash_overdrawn ? (
                <p className="form-error" data-testid="cash-warning">
                  {t('portfolios.cashOverdrawn')}
                </p>
              ) : null}

              <section className="glass-panel pf-card">
                <header className="overview-card-head">
                  <div>
                    <h2>{t('portfolios.curve')}</h2>
                    <p>{t('portfolios.curveSub')}</p>
                  </div>
                </header>
                <Chart points={series} />
              </section>

              <section className="glass-panel pf-card">
                <header className="overview-card-head">
                  <div>
                    <h2>{t('portfolios.positions')}</h2>
                  </div>
                </header>
                <table className="holdings">
                  <thead>
                    <tr>
                      <th>{t('portfolios.colName')}</th>
                      <th>{t('portfolios.colQuantity')}</th>
                      <th>{t('portfolios.colCost')}</th>
                      <th>{t('portfolios.colPrice')}</th>
                      <th>{t('portfolios.colValue')}</th>
                      <th>{t('portfolios.colPnl')}</th>
                      <th>{t('portfolios.colWeight')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.positions.map((position) => (
                      <tr key={position.instrument_id} data-testid="position-row">
                        <td>
                          <div className="h-name">
                            <strong>{position.name}</strong>
                            <small>{position.symbol}</small>
                          </div>
                        </td>
                        <td>{position.quantity.toFixed(2)}</td>
                        <td>{position.average_cost.toFixed(2)}</td>
                        <td>
                          {position.current_price != null
                            ? position.current_price.toFixed(2)
                            : '--'}
                        </td>
                        <td>
                          {formatMoney(position.market_value, detail.currency, language)}
                        </td>
                        <td className={changeClass(position.unrealized_pnl)}>
                          {formatMoney(position.unrealized_pnl, detail.currency, language)}
                        </td>
                        <td>{Math.round((position.weight ?? 0) * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <div className="pf-split">
                <section className="glass-panel pf-card">
                  <header className="overview-card-head">
                    <div>
                      <h2>{t('portfolios.recentTrades')}</h2>
                      <p>{t('portfolios.tradeHint')}</p>
                    </div>
                  </header>
                  <div className="trades">
                    {detail.trades.slice(0, 5).map((trade: PortfolioTrade) => (
                      <div className="trade-row" key={trade.id}>
                        <span className="d">{trade.trade_date}</span>
                        <span className={`side ${trade.side}`}>
                          {t(trade.side === 'buy' ? 'portfolios.buy' : 'portfolios.sell')}
                        </span>
                        <span>{trade.name}</span>
                        <span className="amt">
                          {formatMoney(trade.amount, detail.currency, language)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="glass-panel pf-card">
                  <header className="overview-card-head">
                    <div>
                      <h2>{t('portfolios.todayReport')}</h2>
                      <p>{report ? report.trade_date : t('portfolios.noReport')}</p>
                    </div>
                  </header>
                  {report ? (
                    <>
                      {report.payload?.fund_freshness === 'estimated' ? (
                        <span className="tag fund" data-testid="fund-estimated">
                          {t('portfolios.fundEstimated')}
                        </span>
                      ) : null}
                      <div className="insight-markdown" data-testid="report-markdown">
                        <MarkdownReport content={report.content_markdown} />
                      </div>
                    </>
                  ) : (
                    <p className="overview-placeholder">{t('portfolios.noReportHint')}</p>
                  )}
                </section>
              </div>
            </>
          ) : !loading ? (
            <p className="overview-placeholder">{t('portfolios.empty')}</p>
          ) : null}
        </div>
      </div>

      <Dialog open={newOpen} onClose={() => setNewOpen(false)}>
        <div className="pf-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{t('portfolios.newPortfolio')}</h2>
              <p>{t('portfolios.newHint')}</p>
            </div>
            <button
              type="button"
              className="pf-dialog-close"
              aria-label={t('common.close')}
              onClick={() => setNewOpen(false)}
            >
              ✕
            </button>
          </header>
          <div className="pf-dialog-body">
            <div className="pf-field">
              <label htmlFor="portfolio-name">{t('portfolios.nameLabel')}</label>
              <input
                id="portfolio-name"
                data-testid="portfolio-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
            </div>
            <div className="pf-field">
              <label htmlFor="portfolio-description">
                {t('portfolios.createDescription')}
              </label>
              <textarea
                id="portfolio-description"
                data-testid="portfolio-description"
                rows={2}
                maxLength={50}
                value={newDescription}
                onChange={(event) => setNewDescription(event.target.value)}
              />
            </div>
            <div className="pf-field">
              <label htmlFor="portfolio-capital">
                {t('portfolios.capitalLabel')}
              </label>
              <input
                id="portfolio-capital"
                data-testid="portfolio-capital"
                inputMode="decimal"
                value={newCapital}
                onChange={(event) => setNewCapital(event.target.value)}
              />
            </div>
            <p className="pf-dialog-note">{t('portfolios.scopeFromFirstTrade')}</p>
          </div>
          <footer className="pf-dialog-foot">
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setNewOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-primary"
                data-testid="portfolio-save"
                onClick={() => void createPortfolio()}
              >
                {t('common.save')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>

      <Dialog
        open={editOpen}
        onClose={() => {
          if (!deleteGuard) setEditOpen(false)
        }}
      >
        {detail ? (
          <div className="pf-dialog">
            <header className="pf-dialog-head">
              <div>
                <h2>{t('portfolios.editTitle')}</h2>
                <p>{detail.name}</p>
              </div>
              <button
                type="button"
                className="pf-dialog-close"
                aria-label={t('common.close')}
                onClick={() => setEditOpen(false)}
              >
                ✕
              </button>
            </header>
            <div className="pf-dialog-body">
              <div className="pf-field">
                <label htmlFor="edit-name">{t('portfolios.nameLabel')}</label>
                <input
                  id="edit-name"
                  data-testid="edit-name"
                  value={editName}
                  onChange={(event) => setEditName(event.target.value)}
                />
              </div>
              <div className="pf-field">
                <label htmlFor="edit-description">
                  {t('portfolios.createDescription')}
                </label>
                <textarea
                  id="edit-description"
                  data-testid="edit-description"
                  rows={2}
                  maxLength={50}
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.target.value)}
                />
              </div>
              <div className="pf-field">
                <label htmlFor="edit-capital">
                  {t('portfolios.capitalLabel')}
                </label>
                <input
                  id="edit-capital"
                  data-testid="edit-capital"
                  inputMode="decimal"
                  value={editCapital}
                  onChange={(event) => setEditCapital(event.target.value)}
                />
              </div>
              <button
                type="button"
                className="pf-delete-action"
                data-testid="delete-portfolio"
                onClick={() => setDeleteGuard(true)}
              >
                <Trash2 size={14} />
                {t('portfolios.deleteConfirm')}
              </button>
            </div>
            <footer className="pf-dialog-foot">
              <div className="pf-dialog-actions">
                <Button variant="secondary" onClick={() => setEditOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="primary"
                  data-testid="edit-save"
                  onClick={() => void saveEdit()}
                >
                  {t('common.save')}
                </Button>
              </div>
            </footer>
          </div>
        ) : null}
      </Dialog>

      <Dialog open={deleteGuard} onClose={() => setDeleteGuard(false)}>
        <div className="pf-dialog confirm-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{t('portfolios.deleteTitle')}</h2>
              <p>{t('portfolios.deleteBody', { name: detail?.name ?? '' })}</p>
            </div>
          </header>
          <footer className="pf-dialog-foot">
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDeleteGuard(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-danger"
                data-testid="confirm-delete-portfolio"
                onClick={() => void deletePortfolio()}
              >
                {t('portfolios.deleteConfirm')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>

      <Dialog open={tradeOpen} onClose={requestCloseTrade}>
        {detail ? (
          <div className="pf-dialog" data-testid="trade-dialog">
            <header className="pf-dialog-head">
              <div>
                <h2>{t('portfolios.trade')}</h2>
                <p>
                  <b>{detail.name}</b> · {detailScopeLabel} ·{' '}
                  {t('portfolios.tradePriceHint')}
                </p>
              </div>
              <button
                type="button"
                className="pf-dialog-close"
                aria-label={t('common.close')}
                onClick={requestCloseTrade}
              >
                ✕
              </button>
            </header>

            <div className="pf-dialog-body">
              {tradeError ? (
                <p className="form-error" data-testid="trade-error">
                  {tradeError}
                </p>
              ) : null}
              <div className="pf-dialog-field">
                <span className="pf-dialog-label">{t('portfolios.colName')}</span>
                <div className="trade-picker">
                  <button
                    type="button"
                    className="trade-picker-trigger"
                    data-testid="trade-instrument"
                    aria-haspopup="listbox"
                    aria-expanded={pickerOpen}
                    onClick={() => setPickerOpen((open) => !open)}
                  >
                    <span className="who">
                      <strong>{selected?.name ?? '--'}</strong>
                      <small>
                        {selected
                          ? `${selected.symbol} · ${t(optionTagKey(selected))}` +
                            (selected.quantity > 0
                              ? ` · ${t('portfolios.heldLabel', {
                                  qty: selected.quantity.toFixed(0),
                                  unit: shareUnit,
                                })}`
                              : '')
                          : ''}
                      </small>
                    </span>
                    <span className="px">
                      {displayPrice != null ? displayPrice.toFixed(2) : '--'}
                    </span>
                    <span className="chev" aria-hidden="true">
                      ▾
                    </span>
                  </button>

                  {pickerOpen ? (
                    <>
                      <button
                        type="button"
                        className="trade-menu-scrim"
                        tabIndex={-1}
                        aria-hidden="true"
                        onClick={() => setPickerOpen(false)}
                      />
                      <div className="trade-menu picker-menu" role="listbox">
                        <label className="picker-search">
                          <Search size={14} />
                          <input
                            data-testid="trade-instrument-search"
                            placeholder={t('portfolios.pickerSearch')}
                            value={pickerQuery}
                            onChange={(event) => setPickerQuery(event.target.value)}
                            autoFocus
                          />
                        </label>
                        <div className="picker-scroll">
                          {[
                            {
                              label: t('portfolios.pickerHeld'),
                              options: filterOptions(heldOptions),
                            },
                            {
                              label: t('portfolios.pickerWatchlist'),
                              options: filterOptions(watchOptions),
                            },
                            {
                              label: t('portfolios.pickerResults'),
                              options: filterOptions(searchOptions),
                            },
                          ]
                            .filter((group) => group.options.length > 0)
                            .map((group) => (
                              <div className="picker-group" key={group.label}>
                                <span className="picker-group-label">
                                  {group.label}
                                </span>
                                {group.options.map((option) => (
                                  <button
                                    key={`${group.label}-${option.market}-${option.symbol}`}
                                    type="button"
                                    role="option"
                                    aria-selected={
                                      selected?.symbol === option.symbol &&
                                      selected?.market === option.market
                                    }
                                    data-testid="trade-instrument-option"
                                    className={`trade-menu-row ${
                                      selected?.symbol === option.symbol &&
                                      selected?.market === option.market
                                        ? 'is-on'
                                        : ''
                                    }`}
                                    onClick={() => pickInstrument(option)}
                                  >
                                    <span className="who">
                                      <strong>{option.name}</strong>
                                      <small>
                                        {option.symbol} · {t(optionTagKey(option))}
                                      </small>
                                    </span>
                                    {option.quantity > 0 ? (
                                      <small className="qty">
                                        {t('portfolios.heldLabel', {
                                          qty: option.quantity.toFixed(0),
                                          unit:
                                            option.asset_type === 'open_end_fund'
                                              ? t('portfolios.unitFund')
                                              : t('portfolios.unitStock'),
                                        })}
                                      </small>
                                    ) : null}
                                  </button>
                                ))}
                              </div>
                            ))}
                          {pickerQuery &&
                          filterOptions(heldOptions).length === 0 &&
                          filterOptions(watchOptions).length === 0 &&
                          filterOptions(searchOptions).length === 0 ? (
                            <p className="picker-empty">{t('portfolios.pickerEmpty')}</p>
                          ) : null}
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="pf-dialog-field">
                <span className="pf-dialog-label">
                  {t('portfolios.directionLabel')}
                </span>
                <div className="trade-dirs" role="radiogroup">
                  <button
                    type="button"
                    className={`dir-card ${tradeSide === 'buy' ? 'is-buy' : ''}`}
                    aria-checked={tradeSide === 'buy'}
                    role="radio"
                    onClick={() => setTradeSide('buy')}
                  >
                    <span className="row">
                      <span className="arrow">↑</span>
                      <strong>{t('portfolios.buy')}</strong>
                    </span>
                    <small>{t('portfolios.buyHint')}</small>
                  </button>
                  <button
                    type="button"
                    className={`dir-card ${tradeSide === 'sell' ? 'is-sell' : ''}`}
                    aria-checked={tradeSide === 'sell'}
                    role="radio"
                    onClick={() => setTradeSide('sell')}
                  >
                    <span className="row">
                      <span className="arrow">↓</span>
                      <strong>{t('portfolios.sell')}</strong>
                    </span>
                    <small>{t('portfolios.sellHint')}</small>
                  </button>
                </div>
              </div>

              <div className="pf-dialog-field">
                <span className="pf-dialog-label">
                  {t('portfolios.tradeAmountLabel')}
                </span>
                <div className="trade-amount is-inline">
                  <input
                    data-testid="trade-amount"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={tradeMode === 'amount' ? tradeAmount : tradeShares}
                    onChange={(event) =>
                      tradeMode === 'amount'
                        ? setTradeAmount(event.target.value)
                        : setTradeShares(event.target.value)
                    }
                  />
                  <span className="unit" data-testid="trade-amount-unit">
                    {tradeMode === 'amount' ? t('portfolios.unitYuan') : shareUnit}
                  </span>
                  <span className="segmented" role="group">
                    <button
                      type="button"
                      className={tradeMode === 'amount' ? 'is-on' : ''}
                      onClick={() => setTradeMode('amount')}
                    >
                      {t('portfolios.byAmount')}
                    </button>
                    <button
                      type="button"
                      className={tradeMode === 'shares' ? 'is-on' : ''}
                      onClick={() => setTradeMode('shares')}
                    >
                      {t('portfolios.byShares')}
                    </button>
                  </span>
                </div>
                {tradeMode === 'amount' ? (
                  <span className="suffix" data-testid="trade-quantity-preview">
                    {previewQuantity != null
                      ? `≈ ${previewQuantity.toFixed(2)} ${shareUnit}`
                      : ''}
                  </span>
                ) : null}
              </div>

              <div className="pf-dialog-field">
                <span className="pf-dialog-label">
                  {t('portfolios.dateLabel')}
                </span>
                <DateField
                  value={tradeDate}
                  onChange={setTradeDate}
                  testId="trade-date"
                />
              </div>

              <div className="trade-capital">
                <span>{t('portfolios.capitalHeading')}</span>
                <b data-testid="trade-capital">
                  {detail.capital != null
                    ? `${formatMoney(detail.capital, detail.currency, language)}`
                    : t('portfolios.capitalEmpty')}
                </b>
                {detail.capital == null ? (
                  <button
                    type="button"
                    className="link-button"
                    data-testid="fill-capital"
                    onClick={() => {
                      discardTrade()
                      openEdit()
                    }}
                  >
                    {t('portfolios.capitalFill')}
                  </button>
                ) : null}
              </div>

              {staged.length ? (
                <div className="trade-staged" data-testid="staged-trades">
                  <header>
                    <span>{t('portfolios.stageTitle')}</span>
                    <span>{t('portfolios.stageCount', { count: staged.length })}</span>
                  </header>
                  {staged.map((draft) => (
                    <div className="trade-staged-row" key={draft.key}>
                      <Check size={13} />
                      <strong>{draft.instrument.name}</strong>
                      <span>
                        {t('portfolios.stageLine', {
                          side: t(
                            draft.side === 'buy' ? 'portfolios.buy' : 'portfolios.sell'
                          ),
                          qty:
                            draft.mode === 'amount'
                              ? draft.amount
                              : draft.shares,
                          unit:
                            draft.mode === 'amount'
                              ? t('portfolios.unitYuan')
                              : draft.instrument.asset_type === 'open_end_fund'
                                ? t('portfolios.unitFund')
                                : t('portfolios.unitStock'),
                        })}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={t('portfolios.stageRemove')}
                        onClick={() =>
                          setStaged((current) =>
                            current.filter((entry) => entry.key !== draft.key)
                          )
                        }
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="trade-summary">
                {previewQuantity != null && displayPrice != null ? (
                  <span className="line">
                    {t('portfolios.estFill', {
                      date: tradeDate,
                      price: displayPrice.toFixed(2),
                      side:
                        tradeSide === 'buy'
                          ? t('portfolios.buy')
                          : t('portfolios.sell'),
                      qty: previewQuantity.toFixed(2),
                      unit: shareUnit,
                    })}
                  </span>
                ) : (
                  <span className="line">
                    {tradeAmountValue != null
                      ? t('portfolios.priceUnknown')
                      : t('portfolios.fillEmpty')}
                  </span>
                )}
                {tradeSide === 'buy' && cashCovers != null ? (
                  <span className={`line ${cashCovers ? 'ok' : 'warn'}`}>
                    {cashCovers
                      ? t('portfolios.cashCovers')
                      : t('portfolios.cashShort')}
                  </span>
                ) : null}
                {tradeSide === 'sell' && selected ? (
                  <span className={`line ${sellExceeds ? 'warn' : 'ok'}`}>
                    {sellExceeds
                      ? t('portfolios.sellExceeds', {
                          qty: selected.quantity.toFixed(2),
                          unit: shareUnit,
                        })
                      : t('portfolios.sellAvailable', {
                          qty: selected.quantity.toFixed(2),
                          unit: shareUnit,
                        })}
                  </span>
                ) : null}
              </div>
            </div>

            <footer className="pf-dialog-foot">
              <button
                type="button"
                className="link-button stage-next"
                data-testid="stage-next"
                onClick={stageNextTrade}
              >
                <ChevronDown size={14} />
                {t('portfolios.stageNext')}
              </button>
              <div className="pf-dialog-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  data-testid="trade-cancel"
                  onClick={requestCloseTrade}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  data-testid="trade-submit"
                  disabled={submitting || (!staged.length && !currentDraft())}
                  onClick={() => void submitAll()}
                >
                  {t('portfolios.submitTrade')}
                </button>
              </div>
            </footer>
          </div>
        ) : null}
      </Dialog>

      <Dialog open={closeGuard} onClose={() => setCloseGuard(false)}>
        <div className="pf-dialog confirm-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{t('portfolios.pendingCloseTitle')}</h2>
              <p>
                {t('portfolios.pendingCloseBody', { count: staged.length })}
              </p>
            </div>
          </header>
          <footer className="pf-dialog-foot">
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setCloseGuard(false)}
              >
                {t('portfolios.keepEditing')}
              </button>
              <button
                type="button"
                className="button button-danger"
                data-testid="close-anyway"
                onClick={() => {
                  setCloseGuard(false)
                  discardTrade()
                }}
              >
                {t('portfolios.closeAnyway')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>

      <SubscriptionDialog
        open={subscriptionOpen}
        portfolio={detail}
        onClose={() => setSubscriptionOpen(false)}
        onSaved={applySubscription}
      />
    </>
  )
}
