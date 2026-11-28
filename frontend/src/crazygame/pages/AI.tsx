import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { FileText } from 'lucide-react'

import { aiApi } from '../ai'
import { api } from '../api'
import { ScopeTag } from '../components/ScopeTag'
import { PageHeader } from '../components/ui'
import { formatPercent } from '../lib'
import type {
  AIChatSession,
  AISseEvent,
  PortfolioSummary,
  WatchlistItem,
} from '../types'

type ChatContext =
  | { kind: 'portfolio'; id: number; name: string; scope: PortfolioSummary['scope'] }
  | {
      kind: 'instrument'
      id: number
      name: string
      symbol: string
      market: string
      asset_type: string
    }

function tagLabelKey(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'stock') return `market.${item.market}`
  return item.asset_type === 'listed_etf'
    ? 'asset.listed_etf'
    : 'asset.open_end_fund'
}

function tagClass(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'open_end_fund') return 'tag fund'
  if (item.asset_type === 'listed_etf') return 'tag etf'
  return `tag ${item.market.toLowerCase()}`
}

interface Bubble {
  role: 'user' | 'assistant'
  content: string
}

export function AIPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([])
  const [instruments, setInstruments] = useState<WatchlistItem[]>([])
  const [sessions, setSessions] = useState<AIChatSession[]>([])
  const [context, setContext] = useState<ChatContext | null>(null)
  const [sessionId, setSessionId] = useState<string | undefined>(undefined)
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      api.settings(),
      api.portfolios(),
      api.watchlistQuotes(),
      aiApi.sessions(),
    ])
      .then(([settings, portfolioPayload, watchlistPayload, sessionPayload]) => {
        if (!active) return
        setConfigured(Boolean(settings.ai?.api_key))
        setPortfolios(portfolioPayload.items)
        setInstruments(watchlistPayload.items)
        setSessions(sessionPayload.items)
        const requested = Number(searchParams.get('instrument') || 0)
        const requestedItem = watchlistPayload.items.find(
          (item) => item.instrument_id === requested
        )
        const firstPortfolio = portfolioPayload.items[0]
        const firstInstrument = watchlistPayload.items[0]
        if (requestedItem) {
          setContext({
            kind: 'instrument',
            id: requestedItem.instrument_id,
            name: requestedItem.name,
            symbol: requestedItem.symbol,
            market: requestedItem.market,
            asset_type: requestedItem.asset_type,
          })
        } else if (firstPortfolio) {
          setContext({
            kind: 'portfolio',
            id: firstPortfolio.id,
            name: firstPortfolio.name,
            scope: firstPortfolio.scope,
          })
        } else if (firstInstrument) {
          setContext({
            kind: 'instrument',
            id: firstInstrument.instrument_id,
            name: firstInstrument.name,
            symbol: firstInstrument.symbol,
            market: firstInstrument.market,
            asset_type: firstInstrument.asset_type,
          })
        }
      })
      .catch((reason) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : t('common.unknownError'))
          setConfigured(true)
        }
      })
    return () => {
      active = false
    }
  }, [])

  function selectContext(next: ChatContext) {
    setContext(next)
    setSessionId(undefined)
    setBubbles([])
    setReport('')
  }

  function handleEvent(event: AISseEvent) {
    if (event.session_id) setSessionId(event.session_id)
    if (event.type === 'delta' && typeof event.content === 'string') {
      setBubbles((current) => {
        const last = current[current.length - 1]
        if (last && last.role === 'assistant') {
          return [
            ...current.slice(0, -1),
            { role: 'assistant', content: last.content + event.content },
          ]
        }
        return [...current, { role: 'assistant', content: event.content as string }]
      })
    }
    if (event.type === 'error') {
      setError(typeof event.message === 'string' ? event.message : t('common.unknownError'))
    }
  }

  async function send() {
    const text = draft.trim()
    if (!text || !context || busy) return
    setBusy(true)
    setError('')
    setDraft('')
    setBubbles((current) => [...current, { role: 'user', content: text }])
    const controller = new AbortController()
    try {
      await aiApi.chatStream(
        {
          message: text,
          session_id: sessionId,
          instrument_id: context.kind === 'instrument' ? context.id : undefined,
          portfolio_id: context.kind === 'portfolio' ? context.id : undefined,
        },
        handleEvent,
        controller.signal
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function generateReport() {
    if (!context || context.kind !== 'portfolio') return
    try {
      const payload = await aiApi.portfolioReport(context.id)
      setReport(payload.content_markdown)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  if (configured === null) {
    return (
      <>
        <PageHeader
          title={t('ai.title')}
          subtitle={t('ai.subtitle')}
        />
        <p className="overview-placeholder">{t('common.loading')}</p>
      </>
    )
  }

  const needsSetup = configured === false

  return (
    <>
      <PageHeader
        title={t('ai.title')}
        subtitle={t('ai.subtitle')}
      />

      {error ? <p className="form-error">{error}</p> : null}

      <div className="ai-layout">
        <aside className="glass-panel ai-contexts-panel">
          <h2>{t('ai.contexts')}</h2>
          <div className="ai-contexts">
            {portfolios.length ? (
              <div className="ctx-group">
                <h3>{t('ai.contextPortfolio')}</h3>
                <div className="ctx-grid">
                  {portfolios.map((portfolio) => (
                    <button
                      type="button"
                      key={`portfolio-${portfolio.id}`}
                      data-testid="ctx-portfolio"
                      className={`ctx-item ${
                        context?.kind === 'portfolio' && context.id === portfolio.id
                          ? 'is-on'
                          : ''
                      }`}
                      onClick={() =>
                        selectContext({
                          kind: 'portfolio',
                          id: portfolio.id,
                          name: portfolio.name,
                          scope: portfolio.scope,
                        })
                      }
                    >
                      <span className="ctx-title">
                        <span className="ico">{t('ai.contextPortfolio').slice(0, 1)}</span>
                        <strong>{portfolio.name}</strong>
                      </span>
                      <small>
                        {portfolio.position_count} ·{' '}
                        {formatPercent(portfolio.total_pnl_pct)}
                      </small>
                      <ScopeTag scope={portfolio.scope} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {instruments.length ? (
              <div className="ctx-group">
                <h3>{t('ai.contextInstrument')}</h3>
                <div className="ctx-grid">
                  {instruments.map((item) => (
                    <button
                      type="button"
                      key={`instrument-${item.instrument_id}`}
                      data-testid="ctx-instrument"
                      className={`ctx-item ${
                        context?.kind === 'instrument' &&
                        context.id === item.instrument_id
                          ? 'is-on'
                          : ''
                      }`}
                      onClick={() =>
                        selectContext({
                          kind: 'instrument',
                          id: item.instrument_id,
                          name: item.name,
                          symbol: item.symbol,
                          market: item.market,
                          asset_type: item.asset_type,
                        })
                      }
                    >
                      <span className="ctx-title">
                        <span className="ico">
                          {t(`asset.${item.asset_type}`).slice(0, 1)}
                        </span>
                        <strong>{item.name}</strong>
                      </span>
                      <small>{item.symbol}</small>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {sessions.length ? (
            <div className="ai-recent">
              <p className="tiny faint">{t('ai.recentSessions')}</p>
              {sessions.slice(0, 4).map((session) => (
                <button
                  type="button"
                  key={session.id}
                  className="ctx-item"
                  onClick={() => setSessionId(session.id)}
                >
                  <span>
                    <strong>{session.title || t('ai.untitled')}</strong>
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </aside>

        <section className="glass-panel ai-main">
          {needsSetup ? (
            <div className="ai-noconfig" data-testid="ai-noconfig">
              <h3>{t('ai.noconfigTitle')}</h3>
              <p>{t('ai.noconfigBody')}</p>
              <Link className="button button-primary" to="/settings">
                {t('ai.goSettings')}
              </Link>
            </div>
          ) : (
            <>
          <header className="ai-head">
            {context ? (
              <div className="ai-context-line">
                <span className="ai-context-label">{t('ai.activeContext')}</span>
                <strong className="ai-context-name">{context.name}</strong>
                {context.kind === 'portfolio' ? (
                  <ScopeTag scope={context.scope} />
                ) : (
                  <span className={tagClass(context)}>{t(tagLabelKey(context))}</span>
                )}
              </div>
            ) : null}
            {context?.kind === 'portfolio' ? (
              <button
                type="button"
                className="button button-ghost ai-report-btn"
                data-testid="report-button"
                onClick={() => void generateReport()}
              >
                <FileText size={14} aria-hidden="true" />
                {t('ai.report')}
              </button>
            ) : null}
          </header>

          <div className="ai-thread">
            {bubbles.map((bubble, index) => (
              <div className={`bubble ${bubble.role}`} key={index}>
                {bubble.content}
              </div>
            ))}
            {report ? <div className="bubble assistant">{report}</div> : null}
          </div>

          <div className="ai-composer">
            <textarea
              data-testid="ai-composer"
              rows={1}
              value={draft}
              placeholder={t('ai.placeholder')}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              type="button"
              className="send"
              data-testid="ai-send"
              onClick={() => void send()}
              disabled={busy}
            >
              {t('ai.send')}
            </button>
          </div>
            </>
          )}
        </section>
      </div>
    </>
  )
}
