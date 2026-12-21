import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  MoreHorizontal,
} from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { isPortfolioReportRunning } from '../../../src/crazygame/mobileApi'
import { PortfolioReportView } from '../components/PortfolioReportView'
import {
  changeClass,
  formatMoney,
  formatPercent,
  formatQuantity,
  formatUnitPrice,
  SCOPE_LABELS,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  PortfolioDetail as PortfolioDetailData,
  PortfolioReport,
  PortfolioTrade,
} from '../../../src/crazygame/types'
import {
  ChartAxis,
  Chip,
  ConfirmDialog,
  LineChart,
  MarketTag,
  PageHeader,
  SectionHead,
  Switch,
} from '../components/ui'
import { useMobile } from '../context'

const DEFAULT_VISIBLE_TRADES = 8

export function PortfolioDetail({
  portfolioId,
  onBack,
}: {
  portfolioId: number
  onBack: () => void
}) {
  const { t, i18n } = useTranslation()
  const { refreshKey, bump, openModal, notify } = useMobile()
  const language = i18n.language as Language
  const [detail, setDetail] = useState<PortfolioDetailData | null>(null)
  const [series, setSeries] = useState<Array<{ date: string; value: number }>>([])
  const [report, setReport] = useState<PortfolioReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [tradesExpanded, setTradesExpanded] = useState(false)
  const [retryingReport, setRetryingReport] = useState(false)
  const [refreshingReport, setRefreshingReport] = useState(false)
  const [reportRunning, setReportRunning] = useState(() =>
    isPortfolioReportRunning(portfolioId)
  )
  const [tradeSide, setTradeSide] = useState<'all' | 'buy' | 'sell'>('all')
  const [tradeInstrument, setTradeInstrument] = useState<'all' | number>('all')
  const [rollbackTarget, setRollbackTarget] = useState<PortfolioTrade | null>(null)
  const [rollingBack, setRollingBack] = useState(false)

  useEffect(() => {
    setTradeSide('all')
    setTradeInstrument('all')
    setTradesExpanded(false)
    setReportRunning(isPortfolioReportRunning(portfolioId))
  }, [portfolioId])

  useEffect(() => {
    const onStatusChanged = (event: Event) => {
      const info = (
        event as CustomEvent<{ portfolioId?: number; running?: boolean }>
      ).detail
      if (info?.portfolioId !== portfolioId) return
      const nextRunning = Boolean(info.running)
      setReportRunning(nextRunning)
      if (!nextRunning) {
        api
          .portfolioReportLatest(portfolioId)
          .then((latest) => {
            if (latest) setReport(latest)
          })
          .catch(() => undefined)
      }
    }
    window.addEventListener('crazygame:report-status-changed', onStatusChanged)
    return () =>
      window.removeEventListener('crazygame:report-status-changed', onStatusChanged)
  }, [portfolioId])

  useEffect(() => {
    setTradesExpanded(false)
  }, [tradeSide, tradeInstrument])

  useEffect(() => {
    if (!rollbackTarget) return
    const onBack = (event: Event) => {
      event.preventDefault()
      if (!rollingBack) setRollbackTarget(null)
    }
    window.addEventListener('crazygame:back', onBack)
    return () => window.removeEventListener('crazygame:back', onBack)
  }, [rollbackTarget, rollingBack])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    Promise.all([
      api.portfolio(portfolioId),
      api.portfolioSeries(portfolioId, 365),
      api.portfolioReportLatest(portfolioId),
    ])
      .then(([payload, seriesPayload, reportPayload]) => {
        if (!active) return
        setDetail(payload)
        setSeries(seriesPayload.points)
        setReport(reportPayload)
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
  }, [portfolioId, refreshKey, t])

  const reportBusy = refreshingReport || retryingReport || reportRunning

  async function retryReport() {
    if (!detail || !report) return
    if (reportBusy) {
      notify(t('portfolios.reportInProgress'))
      return
    }
    setRetryingReport(true)
    try {
      const updated = await api.portfolioReportRun(detail.id, report.trade_date, {
        notify: true,
      })
      setReport(updated)
      window.dispatchEvent(new Event('crazygame:inbox-changed'))
      bump()
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t('common.unknownError')
      notify(
        message === 'report_in_progress' ? t('portfolios.reportInProgress') : message
      )
    } finally {
      setRetryingReport(false)
    }
  }

  async function refreshReport() {
    if (!detail) return
    if (reportBusy) {
      notify(t('portfolios.reportInProgress'))
      return
    }
    setRefreshingReport(true)
    try {
      const updated = await api.portfolioReportRun(detail.id, undefined, {
        notify: true,
      })
      setReport(updated)
      window.dispatchEvent(new Event('crazygame:inbox-changed'))
      bump()
      const pushed =
        detail.report_subscribed &&
        detail.subscription.push_enabled &&
        detail.subscription.channel_ids.length > 0
      notify(
        t(
          pushed
            ? 'portfolios.reportRefreshedPushed'
            : 'portfolios.reportRefreshed'
        )
      )
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t('common.unknownError')
      notify(
        message === 'report_in_progress' ? t('portfolios.reportInProgress') : message
      )
    } finally {
      setRefreshingReport(false)
    }
  }

  async function toggleSubscription(next: boolean) {
    if (!detail) return
    setDetail({ ...detail, report_subscribed: next })
    try {
      await api.updatePortfolio(detail.id, { report_subscribed: next })
      bump()
    } catch {
      setDetail({ ...detail, report_subscribed: !next })
      notify(t('common.unknownError'))
    }
  }

  const title = detail?.name ?? t('portfolios.title')
  const tone = (detail?.total_pnl_pct ?? 0) >= 0 ? 'up' : 'down'

  const sortedTrades = useMemo(
    () =>
      detail
        ? [...detail.trades].sort(
            (a, b) => b.trade_date.localeCompare(a.trade_date) || b.id - a.id
          )
        : [],
    [detail]
  )
  const tradeInstruments = useMemo(() => {
    const seen = new Map<number, string>()
    for (const trade of sortedTrades) {
      if (!seen.has(trade.instrument_id)) {
        seen.set(trade.instrument_id, trade.name)
      }
    }
    return [...seen.entries()] as Array<[number, string]>
  }, [sortedTrades])
  const filteredTrades = sortedTrades.filter(
    (trade) =>
      (tradeSide === 'all' || trade.side === tradeSide) &&
      (tradeInstrument === 'all' || trade.instrument_id === tradeInstrument)
  )
  const hasMoreTrades = filteredTrades.length > DEFAULT_VISIBLE_TRADES
  const visibleTrades = tradesExpanded
    ? filteredTrades
    : filteredTrades.slice(0, DEFAULT_VISIBLE_TRADES)

  const affectedRollbackTrades = useMemo(() => {
    if (!rollbackTarget) return []
    const index = sortedTrades.findIndex((item) => item.id === rollbackTarget.id)
    if (index < 0) return [rollbackTarget]
    return sortedTrades.slice(0, index + 1)
  }, [rollbackTarget, sortedTrades])

  const assetTypeByInstrumentId = useMemo(() => {
    const map = new Map<number, string>()
    for (const position of detail?.positions ?? []) {
      map.set(position.instrument_id, position.asset_type)
    }
    return map
  }, [detail])

  function tradeAssetType(trade: PortfolioTrade) {
    if (trade.asset_type) return trade.asset_type
    const held = assetTypeByInstrumentId.get(trade.instrument_id)
    if (held) return held
    if (detail?.scope === 'fund_open_end') return 'open_end_fund'
    return undefined
  }

  function tradeUnit(trade: PortfolioTrade) {
    return tradeAssetType(trade) === 'open_end_fund'
      ? t('portfolios.unitFund')
      : t('portfolios.unitStock')
  }

  async function confirmRollback() {
    if (!detail || !rollbackTarget || rollingBack) return
    setRollingBack(true)
    try {
      const result = await api.rollbackTrade(detail.id, rollbackTarget.id)
      setRollbackTarget(null)
      bump()
      notify(t('portfolios.rollbackDone', { count: result.rolled_back_count }))
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setRollingBack(false)
    }
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle={t('mobile.portfolioDetail')}
        back
        onBack={onBack}
        compactTitle={title}
        actions={
          detail ? (
            <button
              type="button"
              className="icon-btn"
              onClick={() => openModal({ type: 'portfolioMenu', portfolio: detail })}
              aria-label={t('mobile.portfolioActions')}
            >
              <MoreHorizontal size={18} />
            </button>
          ) : null
        }
      />
      <div className="page">
        {error ? <p className="form-error">{error}</p> : null}
        {loading && !detail ? <p className="loading-line">{t('common.loading')}</p> : null}

        {detail ? (
          <>
            <section className="card pf-hero">
              <div className="pf-hero-top">
                <span className="eyebrow">PORTFOLIO</span>
                <span className="spacer" />
                <MarketTag scope={detail.scope} />
                <span className="tag soft">
                  {t('mobile.positionsCount', { count: detail.position_count })}
                </span>
              </div>
              <p className="pf-hero-desc">
                {detail.description}
              </p>
              <div className="pf-actions">
                <Switch
                  checked={detail.report_subscribed}
                  onChange={(next) => void toggleSubscription(next)}
                  label={t('portfolios.subscribe')}
                  ariaLabel={t('portfolios.subscribe')}
                />
                {detail.report_subscribed ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      openModal({ type: 'subscription', portfolio: detail })
                    }
                  >
                    <SlidersHorizontal size={14} />
                    {t('mobile.configure')}
                  </button>
                ) : null}
                <span className="spacer" />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openModal({ type: 'trade', portfolio: detail })}
                >
                  <ArrowLeftRight size={15} />
                  {t('portfolios.trade')}
                </button>
              </div>
            </section>

            <div className="metric-grid" style={{ marginTop: 10 }}>
              <div className="metric">
                <span>{t('overview.marketValueLabel')}</span>
                <strong>{formatMoney(detail.market_value, detail.currency, language)}</strong>
                <small>{t(SCOPE_LABELS[detail.scope])}</small>
              </div>
              <div className="metric">
                <span>{t('overview.todayPnl')}</span>
                <strong className={changeClass(detail.day_change)}>
                  {formatMoney(detail.day_change, detail.currency, language)}
                </strong>
                <small className={changeClass(detail.day_change_pct)}>
                  {formatPercent(detail.day_change_pct)}
                </small>
              </div>
              <div className="metric">
                <span>{t('overview.totalPnl')}</span>
                <strong className={changeClass(detail.total_pnl_pct)}>
                  {formatPercent(detail.total_pnl_pct)}
                </strong>
                <small>{formatMoney(detail.invested, detail.currency, language)}</small>
              </div>
              <div className="metric">
                <span>{t('overview.positionLabel')}</span>
                <strong>
                  {Math.round((detail.position_ratio ?? 0) * 100)}%
                </strong>
                <small>{formatMoney(detail.cash, detail.currency, language)}</small>
              </div>
            </div>

            {detail.cash_overdrawn ? (
              <p className="cash-warning">{t('portfolios.cashOverdrawn')}</p>
            ) : null}

            <section className="section">
              <SectionHead
                title={t('portfolios.curve')}
                subtitle={t('portfolios.curveSub')}
              />
              <div className="card" style={{ padding: '14px 12px 10px' }}>
                {series.length > 1 ? (
                  <>
                    <LineChart points={series} tone={tone} />
                    <ChartAxis points={series} />
                  </>
                ) : (
                  <p className="loading-line">
                    {detail.trades.length ? t('mobile.curvePending') : t('mobile.noTrades')}
                  </p>
                )}
              </div>
            </section>

            <section className="section">
              <SectionHead
                title={t('portfolios.positions')}
                subtitle={t('mobile.positionsCount', { count: detail.position_count })}
              />
              <div className="list">
                {detail.positions.length ? (
                  detail.positions.map((position) => (
                    <div className="position-row" key={position.instrument_id}>
                      <div className="position-top">
                        <strong>{position.name}</strong>
                        <span className="mv">
                          {formatMoney(position.market_value, detail.currency, language)}
                        </span>
                      </div>
                      <div className="position-meta">
                        <span>{position.symbol}</span>
                        <span>
                          {formatQuantity(position.quantity)} ×{' '}
                          {formatUnitPrice(position.average_cost, position.asset_type)} →{' '}
                          {formatUnitPrice(position.current_price, position.asset_type)}
                        </span>
                        <span
                          className={`pnl ${changeClass(position.unrealized_pnl)}`}
                        >
                          {formatMoney(position.unrealized_pnl, detail.currency, language)}
                        </span>
                      </div>
                      <div className="weight-bar">
                        <i style={{ width: `${Math.round((position.weight ?? 0) * 100)}%` }} />
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="loading-line">{t('mobile.noPositions')}</p>
                )}
              </div>
            </section>

            <section className="section">
              <SectionHead
                title={t('mobile.tradeHistory')}
                subtitle={t('portfolios.tradeHint')}
              />
              {sortedTrades.length ? (
                <>
                  <div className="trade-filters">
                    <div className="chip-row">
                      <Chip
                        active={tradeSide === 'all'}
                        onClick={() => setTradeSide('all')}
                      >
                        {t('common.all')}
                      </Chip>
                      <Chip
                        active={tradeSide === 'buy'}
                        onClick={() => setTradeSide('buy')}
                      >
                        {t('portfolios.buy')}
                      </Chip>
                      <Chip
                        active={tradeSide === 'sell'}
                        onClick={() => setTradeSide('sell')}
                      >
                        {t('portfolios.sell')}
                      </Chip>
                    </div>
                    {tradeInstruments.length > 1 ? (
                      <div className="chip-row">
                        <Chip
                          active={tradeInstrument === 'all'}
                          onClick={() => setTradeInstrument('all')}
                        >
                          {t('mobile.allInstruments')}
                        </Chip>
                        {tradeInstruments.map(([id, name]) => (
                          <Chip
                            key={id}
                            active={tradeInstrument === id}
                            onClick={() => setTradeInstrument(id)}
                          >
                            {name}
                          </Chip>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="card trade-history">
                    {visibleTrades.length ? (
                      <>
                        {visibleTrades.map((trade) => {
                          const assetType = tradeAssetType(trade)
                          return (
                            <div className="trade-row" key={trade.id}>
                              <div className="trade-row-main">
                                <span className="d">{trade.trade_date}</span>
                                <span className={`side ${trade.side}`}>
                                  {trade.side === 'buy'
                                    ? t('portfolios.buy')
                                    : t('portfolios.sell')}
                                </span>
                                <span className="name">{trade.name}</span>
                                <span className="amt">
                                  {formatMoney(trade.amount, detail.currency, language)}
                                </span>
                                <button
                                  type="button"
                                  className="trade-rollback-btn"
                                  aria-label={`${t('portfolios.rollback')} ${trade.name} ${trade.trade_date}`}
                                  onClick={() => setRollbackTarget(trade)}
                                >
                                  <RotateCcw size={12} />
                                </button>
                              </div>
                              <div className="trade-row-sub">
                                {t('portfolios.tradeDetailMeta', {
                                  qty: formatQuantity(trade.quantity),
                                  unit: tradeUnit(trade),
                                  price: formatUnitPrice(trade.price, assetType),
                                })}
                              </div>
                            </div>
                          )
                        })}
                        {hasMoreTrades ? (
                          <button
                            type="button"
                            className="trade-history-toggle"
                            onClick={() => setTradesExpanded((value) => !value)}
                          >
                            {tradesExpanded ? (
                              <>
                                <ChevronUp size={14} />
                                {t('portfolios.collapseTrades', {
                                  count: DEFAULT_VISIBLE_TRADES,
                                })}
                              </>
                            ) : (
                              <>
                                <ChevronDown size={14} />
                                {t('portfolios.expandTrades', {
                                  count: filteredTrades.length,
                                })}
                              </>
                            )}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <p className="loading-line">{t('mobile.noMatchingTrades')}</p>
                    )}
                  </div>
                </>
              ) : (
                <div className="card">
                  <p className="loading-line">{t('mobile.noTrades')}</p>
                </div>
              )}
            </section>

            <section className="section">
              <SectionHead
                title={t('portfolios.todayReport')}
                subtitle={
                  report
                    ? `${report.trade_date} · ${report.model_label || 'CrazyGame'}`
                    : t('portfolios.noReportHint')
                }
                action={
                  <div className="section-actions">
                    <button
                      type="button"
                      className={`section-action refresh-report-btn${reportBusy ? ' is-busy' : ''}`}
                      onClick={() => void refreshReport()}
                    >
                      <RefreshCw
                        size={12}
                        className={reportBusy ? 'is-spinning' : ''}
                      />
                      {reportBusy
                        ? t('portfolios.reportGenerating')
                        : t('portfolios.refreshReport')}
                    </button>
                    {report ? (
                      <button
                        type="button"
                        className="section-action"
                        onClick={() => setExpanded((value) => !value)}
                      >
                        {expanded ? t('mobile.collapse') : t('overview.viewFull')}
                      </button>
                    ) : null}
                  </div>
                }
              />
              <div className="card">
                {report ? (
                  <>
                    {report.payload?.fund_freshness === 'estimated' ? (
                      <span className="tag fund">{t('portfolios.fundEstimated')}</span>
                    ) : null}
                    <PortfolioReportView
                      content={report.content_markdown}
                      payload={report.payload}
                      compact={!expanded}
                      error={report.error}
                      retrying={retryingReport}
                      onRetry={() => void retryReport()}
                    />
                  </>
                ) : (
                  <p className="section-note">{t('portfolios.noReport')}</p>
                )}
              </div>
            </section>

            <p className="section-note" style={{ textAlign: 'center', margin: '26px 0 6px' }}>
              {t('product.disclaimer')}
            </p>
          </>
        ) : null}
      </div>

      {rollbackTarget && detail ? (
        <ConfirmDialog
          title={
            affectedRollbackTrades.length > 1
              ? t('portfolios.rollbackCascadeTitle')
              : t('portfolios.rollbackSingleTitle')
          }
          body={
            affectedRollbackTrades.length > 1
              ? t('portfolios.rollbackCascadeBody', {
                  count: affectedRollbackTrades.length,
                })
              : t('portfolios.rollbackSingleBody', {
                  date: rollbackTarget.trade_date,
                  side:
                    rollbackTarget.side === 'buy'
                      ? t('portfolios.buy')
                      : t('portfolios.sell'),
                  name: rollbackTarget.name,
                })
          }
          details={
            affectedRollbackTrades.length > 1 ? (
              <div className="rollback-preview-list">
                {affectedRollbackTrades.map((item) => (
                  <div className="rollback-preview-row" key={item.id}>
                    <span className="d">{item.trade_date}</span>
                    <span className={`side ${item.side}`}>
                      {item.side === 'buy'
                        ? t('portfolios.buy')
                        : t('portfolios.sell')}
                    </span>
                    <span className="name">{item.name}</span>
                    <span className="amt">
                      {formatMoney(item.amount, detail.currency, language)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null
          }
          confirmLabel={
            affectedRollbackTrades.length > 1
              ? t('portfolios.rollbackCascadeConfirm', {
                  count: affectedRollbackTrades.length,
                })
              : t('portfolios.rollbackConfirm')
          }
          onClose={() => {
            if (!rollingBack) setRollbackTarget(null)
          }}
          onConfirm={() => void confirmRollback()}
          danger
          busy={rollingBack}
        />
      ) : null}
    </>
  )
}
