import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Newspaper, ShieldAlert, Sparkles } from 'lucide-react'

import { MarkdownReport } from '../../../src/crazygame/components/MarkdownReport'
import type {
  ActionCardKind,
  StructuredReport,
} from '../../../src/crazygame/portfolioReport'
import type { PortfolioReport } from '../../../src/crazygame/types'

function actionTone(action: ActionCardKind): string {
  if (action === 'trim') return 'is-trim'
  if (action === 'add' || action === 'build') return 'is-add'
  if (action === 'watch') return 'is-watch'
  return 'is-hold'
}

function levelTone(level: StructuredReport['action_level']): string {
  if (level === 'rebalance') return 'is-rebalance'
  if (level === 'watch') return 'is-watch'
  return 'is-steady'
}

function scoreTone(score: number): string {
  if (score < 60) return 'is-low'
  if (score < 80) return 'is-mid'
  return 'is-high'
}

export function PortfolioReportView({
  content,
  payload,
  compact = false,
  error,
  retrying = false,
  onRetry,
}: {
  content: string
  payload?: PortfolioReport['payload']
  compact?: boolean
  error?: string
  retrying?: boolean
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  const structured = payload?.structured
  const analysis = payload?.analysis
  const [detailsOpen, setDetailsOpen] = useState(
    structured ? !structured.structure_unchanged : true
  )

  if (!structured) {
    return (
      <div className={compact ? 'report-clamp' : ''}>
        <MarkdownReport content={content} />
      </div>
    )
  }

  const visibleActions = compact
    ? structured.action_items.slice(0, 2)
    : structured.action_items

  const deltaText =
    structured.score_delta === null
      ? ''
      : structured.score_delta === 0
        ? t('mobile.report.deltaFlat')
        : structured.score_delta > 0
          ? t('mobile.report.deltaUp', { value: structured.score_delta })
          : t('mobile.report.deltaDown', { value: Math.abs(structured.score_delta) })

  return (
    <div className={`rpt-v2${compact ? ' is-compact' : ''}`}>
      {error ? (
        <div className="rpt-fallback-bar">
          <span>{t('mobile.aiStage.aiFallbackNotice', { reason: error })}</span>
          {onRetry ? (
            <button
              type="button"
              className="rpt-retry-btn"
              disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? t('mobile.aiStage.retryingAi') : t('mobile.aiStage.retryAi')}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={`rpt-hero ${levelTone(structured.action_level)}`}>
        <div className="rpt-hero-top">
          <span className={`rpt-level-pill ${levelTone(structured.action_level)}`}>
            {t(`mobile.report.actionLevel.${structured.action_level}`)}
          </span>
          {analysis ? (
            <span className={`rpt-score-pill ${scoreTone(analysis.health_score)}`}>
              {analysis.health_score}/100 · {t(`mobile.report.grade.${analysis.health_grade}`)}
              {deltaText ? <em>{deltaText}</em> : null}
            </span>
          ) : null}
        </div>
        <p className="rpt-headline">{structured.headline}</p>
      </div>

      <div className="rpt-block">
        <div className="rpt-block-head">
          <ShieldAlert size={13} />
          <span>{t('mobile.report.rebalanceTitle')}</span>
        </div>
        <div className="rpt-action-list">
          {visibleActions.map((item, idx) => (
            <div
              key={`${item.target}-${item.action}-${idx}`}
              className={`rpt-action-card ${actionTone(item.action)}`}
            >
              <div className="rpt-action-top">
                <span className={`rpt-action-tag ${actionTone(item.action)}`}>
                  {t(`mobile.report.actionTag.${item.action}`)}
                </span>
                <strong className="rpt-action-target">
                  {item.target}
                  {item.symbol ? <small>{item.symbol}</small> : null}
                </strong>
                {item.catalyst_kind === 'rumor' ? (
                  <span className="rpt-catalyst-pill is-rumor">
                    {t('mobile.report.intelTag.rumor')}
                  </span>
                ) : null}
              </div>
              <div className="rpt-action-summary">
                <strong>{item.summary}</strong>
                {item.quantity_hint ? (
                  <span className="rpt-qty-chip">{item.quantity_hint}</span>
                ) : null}
              </div>
              {item.detail ? <p className="rpt-action-detail">{item.detail}</p> : null}
            </div>
          ))}
        </div>
      </div>

      {!compact && structured.today_trades_review ? (
        <div className="rpt-block">
          <div className="rpt-block-head">
            <Sparkles size={13} />
            <span>{t('mobile.report.tradesReviewTitle')}</span>
          </div>
          <p className="rpt-prose">{structured.today_trades_review}</p>
        </div>
      ) : null}

      {!compact && structured.intel_highlights.length > 0 ? (
        <div className="rpt-block">
          <div className="rpt-block-head">
            <Newspaper size={13} />
            <span>{t('mobile.report.intelTitle')}</span>
          </div>
          <div className="rpt-intel-list">
            {structured.intel_highlights.map((item, idx) => (
              <div key={`${item.title}-${idx}`} className="rpt-intel-row">
                <div className="rpt-intel-top">
                  <span className={`rpt-intel-tag is-${item.kind}`}>
                    {t(`mobile.report.intelTag.${item.kind}`)}
                  </span>
                  {item.target ? <strong>{item.target}</strong> : null}
                  {item.source ? <small>{item.source}</small> : null}
                </div>
                <div className="rpt-intel-title">{item.title}</div>
                {item.note ? <p className="rpt-intel-note">{item.note}</p> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!compact ? (
        <div className="rpt-collapse">
          <button
            type="button"
            className="rpt-collapse-trigger"
            onClick={() => setDetailsOpen((open) => !open)}
          >
            <span>
              {t('mobile.report.appDetailsToggle')}
              {structured.structure_unchanged ? (
                <small>{t('mobile.report.structureUnchangedHint')}</small>
              ) : null}
            </span>
            {detailsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {detailsOpen ? (
            <div className="rpt-collapse-body">
              {structured.structure_summary ? (
                <p className="rpt-prose">{structured.structure_summary}</p>
              ) : null}

              {analysis?.factors.length ? (
                <ul className="rpt-factor-list">
                  {analysis.factors.map((factor, idx) => (
                    <li key={`${factor.key}-${idx}`}>
                      {t(`mobile.report.${factor.key}`, {
                        ...factor.params,
                        points: Math.abs(factor.points),
                      })}
                    </li>
                  ))}
                </ul>
              ) : null}

              {structured.new_positions.length > 0 ? (
                <div className="rpt-new-box">
                  <h4>{t('mobile.report.newTitle')}</h4>
                  {structured.new_positions.map((item, idx) => (
                    <div key={`${item.industry}-${idx}`} className="rpt-new-row">
                      <div className="rpt-new-head">
                        <strong>{item.industry}</strong>
                        <span className="rpt-weight-chip">
                          {item.weight_pct.toFixed(1)}%
                        </span>
                      </div>
                      {item.instruments.length ? (
                        <div className="rpt-new-tickers">
                          {item.instruments
                            .map((inst) =>
                              t('mobile.report.instrument', {
                                name: inst.name,
                                symbol: inst.symbol,
                              })
                            )
                            .join(t('mobile.report.listSeparator'))}
                        </div>
                      ) : null}
                      {item.reason ? <p>{item.reason}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {!compact ? (
        <p className="rpt-disclaimer">
          {t('mobile.report.notice').replace(/^>\s*/, '')}
        </p>
      ) : null}
    </div>
  )
}
