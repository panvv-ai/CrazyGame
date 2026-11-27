import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { api } from '../api'
import { DateField } from '../components/DateField'
import { Dialog } from '../components/Dialog'
import { NewBadge } from '../components/NewBadge'
import { ScopeTag } from '../components/ScopeTag'
import { Button, PageHeader } from '../components/ui'
import { SCOPE_LABELS, changeClass, formatMoney, formatPercent, type Language } from '../lib'
import type {
  PortfolioDetail,
  PortfolioReport,
  PortfolioScope,
  PortfolioSummary,
  PortfolioTrade,
  WatchlistItem,
} from '../types'

const SCOPE_OPTIONS: PortfolioScope[] = ['cn', 'hk', 'us', 'fund_open_end']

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
  const [tradeInstrument, setTradeInstrument] = useState<number | null>(null)
  const [tradeSide, setTradeSide] = useState<'buy' | 'sell'>('buy')
  const [tradeMode, setTradeMode] = useState<'amount' | 'shares'>('amount')
  const [tradeAmount, setTradeAmount] = useState('')
  const [tradeShares, setTradeShares] = useState('')
  const [tradePrice, setTradePrice] = useState<number | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newCapital, setNewCapital] = useState('')
  const [newScope, setNewScope] = useState<PortfolioScope>('cn')
  const [editOpen, setEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [tradeDate, setTradeDate] = useState(
    new Date().toISOString().slice(0, 10)
  )
  const [pickerOpen, setPickerOpen] = useState(false)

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

  const tradeOptions = useMemo(() => {
    const seen = new Set<number>()
    const options: Array<{
      id: number
      name: string
      symbol: string
      market: string
      asset_type: string
      quantity: number
    }> = []
    for (const position of detail?.positions ?? []) {
      if (seen.has(position.instrument_id)) continue
      seen.add(position.instrument_id)
      options.push({
        id: position.instrument_id,
        name: position.name,
        symbol: position.symbol,
        market: position.market,
        asset_type: position.asset_type,
        quantity: position.quantity,
      })
    }
    const scope = detail?.scope
    for (const item of watchlist) {
      if (!scope || scopeOf(item) !== scope) continue
      if (seen.has(item.instrument_id)) continue
      seen.add(item.instrument_id)
      options.push({
        id: item.instrument_id,
        name: item.name,
        symbol: item.symbol,
        market: item.market,
        asset_type: item.asset_type,
        quantity: 0,
      })
    }
    return options
  }, [detail, watchlist])

  const selectedOption = tradeOptions.find(
    (option) => option.id === tradeInstrument
  )
  const positionQuantity = detail?.positions.find(
    (position) => position.instrument_id === tradeInstrument
  )?.quantity ?? 0
  const displayPrice =
    tradePrice ?? detail?.positions.find((p) => p.instrument_id === tradeInstrument)?.current_price ?? null
  const shareUnit =
    selectedOption?.asset_type === 'open_end_fund'
      ? t('portfolios.unitFund')
      : t('portfolios.unitStock')
  const unitOf = (option?: { asset_type?: string }) =>
    option?.asset_type === 'open_end_fund'
      ? t('portfolios.unitFund')
      : t('portfolios.unitStock')

  async function createPortfolio() {
    const name = newName.trim()
    if (!name) return
    try {
      const created = await api.createPortfolio({
        name,
        description: '',
        scope: newScope,
        capital: newCapital ? Number(newCapital) : null,
        instrument_ids: [],
      })
      const payload = await api.portfolios()
      setItems(payload.items)
      setSelectedId(created.id)
      setSearchParams({ id: String(created.id) }, { replace: true })
      setNewOpen(false)
      setNewName('')
      setNewCapital('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  function openEdit() {
    if (!detail) return
    setEditName(detail.name)
    setEditDescription(detail.description)
    setEditOpen(true)
  }

  async function saveEdit() {
    if (!detail) return
    const name = editName.trim()
    if (!name) return
    try {
      await api.updatePortfolio(detail.id, {
        name,
        description: editDescription,
      })
      setEditOpen(false)
      await refreshDetail()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function openTrade() {
    if (!detail) return
    const first = tradeOptions[0]?.id ?? null
    setTradeInstrument(first)
    setTradeOpen(true)
    setPickerOpen(false)
    setTradeSide('buy')
    setTradeMode('amount')
    setTradeAmount('')
    setTradeShares('')
    if (first != null) await loadPrice(first)
  }

  async function loadPrice(instrumentId: number) {
    try {
      const payload = await api.instrumentSeries(instrumentId, 7)
      const last = payload.points[payload.points.length - 1]
      setTradePrice(last ? last.value : null)
    } catch {
      setTradePrice(null)
    }
  }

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
    tradeSide === 'sell' && previewQuantity != null
      ? previewQuantity > positionQuantity + 1e-9
      : null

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

  async function submitTrade() {
    if (!detail || tradeInstrument == null) return
    try {
      await api.addTrade(detail.id, {
        instrument_id: tradeInstrument,
        side: tradeSide,
        trade_date: tradeDate,
        input_mode: tradeMode,
        amount: tradeMode === 'amount' ? Number(tradeAmount) : undefined,
        quantity: tradeMode === 'shares' ? Number(tradeShares) : undefined,
      })
      setTradeOpen(false)
      await refreshDetail()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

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
              className={`pf-item ${item.id === selectedId ? 'is-on' : ''}`}
              data-testid="portfolio-rail-item"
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
                  <h2>{detail.name}</h2>
                  <p>
                    {detail.description || t('portfolios.subtitle')}
                  </p>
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
                  <Button variant="secondary" onClick={() => void openTrade()}>
                    <span data-testid="open-trade">{t('portfolios.trade')}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    data-testid="edit-portfolio"
                    onClick={openEdit}
                  >
                    {t('common.edit')}
                  </Button>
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
                      <p className="insight-lead">
                        {report.content_markdown
                          .split('\n')
                          .map((line) => line.trim())
                          .find(
                            (line) =>
                              line && !line.startsWith('#') && !line.startsWith('>')
                          )}
                      </p>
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
              <div className="pf-field">
                <label htmlFor="portfolio-scope">
                  {t('portfolios.scopeLabel')}
                </label>
                <select
                  id="portfolio-scope"
                  value={newScope}
                  onChange={(event) =>
                    setNewScope(event.target.value as PortfolioScope)
                  }
                >
                  {SCOPE_OPTIONS.map((scope) => (
                    <option key={scope} value={scope}>
                      {t(SCOPE_LABELS[scope])}
                    </option>
                  ))}
                </select>
              </div>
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

      <Dialog open={editOpen} onClose={() => setEditOpen(false)}>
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
                  {t('portfolios.descriptionLabel')}
                </label>
                <textarea
                  id="edit-description"
                  data-testid="edit-description"
                  rows={3}
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.target.value)}
                />
              </div>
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

      <Dialog open={tradeOpen} onClose={() => setTradeOpen(false)}>
        {detail ? (
          <div className="pf-dialog" data-testid="trade-dialog">
            <header className="pf-dialog-head">
              <div>
                <h2>{t('portfolios.trade')}</h2>
                <p>
                  <b>{detail.name}</b> · {t(SCOPE_LABELS[detail.scope])} ·{' '}
                  {t('portfolios.tradePriceHint')}
                </p>
              </div>
              <button
                type="button"
                className="pf-dialog-close"
                aria-label={t('common.close')}
                onClick={() => setTradeOpen(false)}
              >
                ✕
              </button>
            </header>

            <div className="pf-dialog-body">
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
                      <strong>{selectedOption?.name ?? '--'}</strong>
                      <small>
                        {selectedOption?.symbol}
                        {selectedOption
                          ? ` · ${t(optionTagKey(selectedOption))} · ${t(
                              'portfolios.heldLabel',
                              {
                                qty: positionQuantity.toFixed(0),
                                unit: shareUnit,
                              }
                            )}`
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
                      <div
                        className="trade-menu"
                        role="listbox"
                        data-testid="trade-instrument-menu"
                      >
                        {tradeOptions.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            role="option"
                            aria-selected={option.id === tradeInstrument}
                            data-testid="trade-instrument-option"
                            className={`trade-menu-row ${
                              option.id === tradeInstrument ? 'is-on' : ''
                            }`}
                            onClick={() => {
                              setTradeInstrument(option.id)
                              setPickerOpen(false)
                              void loadPrice(option.id)
                            }}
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
                                  unit: unitOf(option),
                                })}
                              </small>
                            ) : null}
                          </button>
                        ))}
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
                    className={`dir-card ${
                      tradeSide === 'buy' ? 'is-buy' : ''
                    }`}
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
                    className={`dir-card ${
                      tradeSide === 'sell' ? 'is-sell' : ''
                    }`}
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
                  {t('portfolios.quantityLabel')}
                  <span className="spacer" />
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
                </span>
                {tradeMode === 'amount' ? (
                  <label className="trade-amount">
                    <span className="unit">¥</span>
                    <input
                      id="trade-amount"
                      data-testid="trade-amount"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={tradeAmount}
                      onChange={(event) => setTradeAmount(event.target.value)}
                    />
                    <span className="suffix" data-testid="trade-quantity-preview">
                      {previewQuantity != null
                        ? `≈ ${previewQuantity.toFixed(2)} ${shareUnit}`
                        : ''}
                    </span>
                  </label>
                ) : (
                  <label className="trade-amount">
                    <span className="unit">#</span>
                    <input
                      id="trade-shares"
                      data-testid="trade-shares"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={tradeShares}
                      onChange={(event) => setTradeShares(event.target.value)}
                    />
                    <span className="suffix">{shareUnit}</span>
                  </label>
                )}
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
                  <span className="line">{t('portfolios.fillEmpty')}</span>
                )}
                {tradeSide === 'buy' && cashCovers != null ? (
                  <span className={`line ${cashCovers ? 'ok' : 'warn'}`}>
                    {cashCovers
                      ? t('portfolios.cashCovers')
                      : t('portfolios.cashShort')}
                  </span>
                ) : null}
                {tradeSide === 'sell' ? (
                  <span className={`line ${sellExceeds ? 'warn' : 'ok'}`}>
                    {sellExceeds
                      ? t('portfolios.sellExceeds', {
                          qty: positionQuantity.toFixed(2),
                          unit: shareUnit,
                        })
                      : t('portfolios.sellAvailable', {
                          qty: positionQuantity.toFixed(2),
                          unit: shareUnit,
                        })}
                  </span>
                ) : null}
              </div>
            </div>
            <footer className="pf-dialog-foot">
              <span className="hint">{t('portfolios.footHint')}</span>
              <div className="pf-dialog-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setTradeOpen(false)}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  data-testid="trade-submit"
                  onClick={() => void submitTrade()}
                >
                  {t('portfolios.submitTrade')}
                </button>
              </div>
            </footer>
          </div>
        ) : null}
      </Dialog>
    </>
  )
}
