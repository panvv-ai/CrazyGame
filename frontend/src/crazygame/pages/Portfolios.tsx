import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { api } from '../api'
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
  const [tradeDate, setTradeDate] = useState(
    new Date().toISOString().slice(0, 10)
  )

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
    const options: Array<{ id: number; name: string }> = []
    for (const position of detail?.positions ?? []) {
      if (seen.has(position.instrument_id)) continue
      seen.add(position.instrument_id)
      options.push({ id: position.instrument_id, name: position.name })
    }
    const scope = detail?.scope
    for (const item of watchlist) {
      if (!scope || scopeOf(item) !== scope) continue
      if (seen.has(item.instrument_id)) continue
      seen.add(item.instrument_id)
      options.push({ id: item.instrument_id, name: item.name })
    }
    return options
  }, [detail, watchlist])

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

  async function openTrade() {
    if (!detail) return
    const first = tradeOptions[0]?.id ?? null
    setTradeInstrument(first)
    setTradeOpen(true)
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
        eyebrow={t('portfolios.eyebrow')}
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

      {newOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="glass-panel trade-dialog">
            <h3>{t('portfolios.newPortfolio')}</h3>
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
              <label htmlFor="portfolio-capital">{t('portfolios.capitalLabel')}</label>
              <input
                id="portfolio-capital"
                data-testid="portfolio-capital"
                inputMode="decimal"
                value={newCapital}
                onChange={(event) => setNewCapital(event.target.value)}
              />
            </div>
            <div className="pf-field">
              <label htmlFor="portfolio-scope">{t('portfolios.scopeLabel')}</label>
              <select
                id="portfolio-scope"
                value={newScope}
                onChange={(event) => setNewScope(event.target.value as PortfolioScope)}
              >
                {SCOPE_OPTIONS.map((scope) => (
                  <option key={scope} value={scope}>
                    {t(SCOPE_LABELS[scope])}
                  </option>
                ))}
              </select>
            </div>
            <div className="pf-head-actions">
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
          </div>
        </div>
      ) : null}

      {tradeOpen && detail ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="glass-panel trade-dialog" data-testid="trade-dialog">
            <h3>{t('portfolios.trade')}</h3>
            <div className="pf-field">
              <label htmlFor="trade-instrument">{t('portfolios.colName')}</label>
              <select
                id="trade-instrument"
                data-testid="trade-instrument"
                value={tradeInstrument ?? ''}
                onChange={(event) => {
                  const id = Number(event.target.value)
                  setTradeInstrument(id)
                  void loadPrice(id)
                }}
              >
                {tradeOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={tradeSide === 'buy' ? 'is-on' : ''}
                onClick={() => setTradeSide('buy')}
              >
                {t('portfolios.buy')}
              </button>
              <button
                type="button"
                className={tradeSide === 'sell' ? 'is-on' : ''}
                onClick={() => setTradeSide('sell')}
              >
                {t('portfolios.sell')}
              </button>
            </div>
            <div className="segmented">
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
            </div>
            {tradeMode === 'amount' ? (
              <div className="pf-field">
                <label htmlFor="trade-amount">{t('portfolios.amountLabel')}</label>
                <input
                  id="trade-amount"
                  data-testid="trade-amount"
                  inputMode="decimal"
                  value={tradeAmount}
                  onChange={(event) => setTradeAmount(event.target.value)}
                />
              </div>
            ) : (
              <div className="pf-field">
                <label htmlFor="trade-shares">{t('portfolios.sharesLabel')}</label>
                <input
                  id="trade-shares"
                  inputMode="decimal"
                  value={tradeShares}
                  onChange={(event) => setTradeShares(event.target.value)}
                />
              </div>
            )}
            <div className="pf-field">
              <label htmlFor="trade-date">{t('portfolios.dateLabel')}</label>
              <input
                id="trade-date"
                type="date"
                value={tradeDate}
                onChange={(event) => setTradeDate(event.target.value)}
              />
            </div>
            <p className="trade-preview">
              {t('portfolios.previewQuantity')}{' '}
              <b data-testid="trade-quantity-preview">
                {previewQuantity != null ? previewQuantity.toFixed(2) : '--'}
              </b>
              {tradePrice != null ? (
                <span className="hint">
                  {' '}
                  @ {tradePrice.toFixed(2)}
                </span>
              ) : null}
            </p>
            <div className="pf-head-actions">
              <Button variant="secondary" onClick={() => setTradeOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" onClick={() => void submitTrade()}>
                {t('common.save')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
