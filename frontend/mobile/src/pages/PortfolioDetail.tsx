import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeftRight,
  Settings,
  SlidersHorizontal,
  MoreHorizontal,
} from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { MarkdownReport } from '../../../src/crazygame/components/MarkdownReport'
import {
  changeClass,
  formatMoney,
  formatPercent,
  SCOPE_LABELS,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  PortfolioDetail as PortfolioDetailData,
  PortfolioReport,
} from '../../../src/crazygame/types'
import {
  ChartAxis,
  LineChart,
  MarketTag,
  PageHeader,
  SectionHead,
  Switch,
} from '../components/ui'
import { useMobile } from '../context'

export function PortfolioDetail({
  portfolioId,
  onBack,
  onOpenSettings,
}: {
  portfolioId: number
  onBack: () => void
  onOpenSettings: () => void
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

  return (
    <>
      <PageHeader
        title={title}
        subtitle={t('mobile.portfolioDetail')}
        back
        onBack={onBack}
        compactTitle={title}
        actions={
          <>
            {detail ? (
              <button
                type="button"
                className="icon-btn"
                onClick={() => openModal({ type: 'portfolioMenu', portfolio: detail })}
                aria-label={t('mobile.portfolioActions')}
              >
                <MoreHorizontal size={18} />
              </button>
            ) : null}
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
                          {position.quantity.toFixed(2)} × {position.average_cost.toFixed(2)} →{' '}
                          {position.current_price?.toFixed(2) ?? '--'}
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
                title={t('portfolios.recentTrades')}
                subtitle={t('portfolios.tradeHint')}
              />
              <div className="card" style={{ padding: '4px 14px' }}>
                {detail.trades.length ? (
                  detail.trades.slice(0, 5).map((trade) => (
                    <div className="trade-row" key={trade.id}>
                      <span className="d">{trade.trade_date}</span>
                      <span className={`side ${trade.side}`}>
                        {trade.side === 'buy' ? t('portfolios.buy') : t('portfolios.sell')}
                      </span>
                      <span className="name">{trade.name}</span>
                      <span className="amt">
                        {formatMoney(trade.amount, detail.currency, language)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="loading-line">{t('mobile.noTrades')}</p>
                )}
              </div>
            </section>

            <section className="section">
              <SectionHead
                title={t('portfolios.todayReport')}
                subtitle={
                  report
                    ? `${report.trade_date} · ${report.model_label || 'CrazyGame'}`
                    : t('portfolios.noReport')
                }
                action={
                  report ? (
                    <button
                      type="button"
                      className="section-action"
                      onClick={() => setExpanded((value) => !value)}
                    >
                      {expanded ? t('mobile.collapse') : t('overview.viewFull')}
                    </button>
                  ) : null
                }
              />
              <div className="card">
                {report ? (
                  <>
                    {report.payload?.fund_freshness === 'estimated' ? (
                      <span className="tag fund">{t('portfolios.fundEstimated')}</span>
                    ) : null}
                    <div className={expanded ? '' : 'report-clamp'}>
                      <MarkdownReport content={report.content_markdown} />
                    </div>
                  </>
                ) : (
                  <p className="section-note">{t('portfolios.noReportHint')}</p>
                )}
              </div>
            </section>

            <p className="section-note" style={{ textAlign: 'center', margin: '26px 0 6px' }}>
              {t('product.disclaimer')}
            </p>
          </>
        ) : null}
      </div>
    </>
  )
}
