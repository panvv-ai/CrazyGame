import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  Blocks,
  Check,
  ChevronDown,
  FileText,
  History,
  Maximize2,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { aiApi } from '../../../src/crazygame/ai'
import { api } from '../../../src/crazygame/api'
import { MarkdownReport } from '../../../src/crazygame/components/MarkdownReport'
import { formatDateTime, formatPercent, type Language } from '../../../src/crazygame/lib'
import type {
  AIChatSession,
  AISseEvent,
  PortfolioSummary,
  WatchlistItem,
} from '../../../src/crazygame/types'
import {
  ConfirmDialog,
  FullSheet,
  MarketTag,
  PageHeader,
  Sheet,
} from '../components/ui'
import { useMobile } from '../context'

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

interface Bubble {
  role: 'user' | 'assistant'
  content: string
}

function HistoryRow({
  session,
  active,
  swiped,
  onSwipe,
  onOpen,
  onDelete,
}: {
  session: AIChatSession
  active: boolean
  swiped: boolean
  onSwipe: (id: string | null) => void
  onOpen: () => void
  onDelete: () => void
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language as Language
  const [offset, setOffset] = useState(0)
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const ignoreClickRef = useRef(false)

  function ignoreClick() {
    ignoreClickRef.current = true
    window.setTimeout(() => {
      ignoreClickRef.current = false
    }, 220)
  }

  return (
    <div className={`ai-history-row${active ? ' is-on' : ''}`}>
      <div className="ai-history-actions">
        <button
          type="button"
          className="ai-history-remove"
          tabIndex={swiped || offset ? 0 : -1}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => {
            event.stopPropagation()
            onDelete()
          }}
          onClick={(event) => {
            event.stopPropagation()
            onDelete()
          }}
        >
          <Trash2 size={15} />
          <span>{t('common.delete')}</span>
        </button>
      </div>
      <button
        type="button"
        className="ai-history-main"
        style={
          swiped || offset
            ? { transform: `translateX(${swiped ? -88 : offset}px)` }
            : undefined
        }
        onPointerDown={(event) => {
          startRef.current = { x: event.clientX, y: event.clientY, moved: false }
        }}
        onPointerMove={(event) => {
          const start = startRef.current
          if (!start) return
          const dx = event.clientX - start.x
          const dy = event.clientY - start.y
          if (!start.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
            start.moved = true
          }
          if (start.moved) {
            setOffset(Math.max(-88, Math.min(0, dx + (swiped ? -88 : 0))))
          }
        }}
        onPointerUp={(event) => {
          const start = startRef.current
          startRef.current = null
          if (!start) return
          if (start.moved) {
            ignoreClick()
            const dx = event.clientX - start.x
            onSwipe(swiped ? (dx > 40 ? null : session.id) : dx < -50 ? session.id : null)
            setOffset(0)
            return
          }
          ignoreClick()
          if (swiped) {
            onSwipe(null)
            return
          }
          onOpen()
        }}
        onPointerCancel={() => {
          startRef.current = null
          setOffset(0)
        }}
        onClick={() => {
          if (ignoreClickRef.current) return
        }}
      >
        <span className="ai-history-icon">
          <Sparkles size={15} />
        </span>
        <span className="ai-history-copy">
          <strong>{session.title || t('ai.untitled')}</strong>
          <small>
            {t('ai.messageCount', { count: session.message_count })} ·{' '}
            {formatDateTime(session.updated_at, language)}
          </small>
        </span>
        {session.active_instrument ? (
          <MarketTag
            market={session.active_instrument.market}
            assetType={session.active_instrument.asset_type}
          />
        ) : null}
      </button>
    </div>
  )
}

export function AI({
  onOpenSettings,
  presetInstrumentId,
  onPresetConsumed,
}: {
  onOpenSettings: () => void
  presetInstrumentId?: number
  onPresetConsumed?: () => void
}) {
  const { t } = useTranslation()
  const { refreshKey, bump, refreshUnread, notify } = useMobile()
  const presetRef = useRef(presetInstrumentId)
  presetRef.current = presetInstrumentId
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
  const [contextOpen, setContextOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [swipedSessionId, setSwipedSessionId] = useState<string | null>(null)
  const [deleteSessionId, setDeleteSessionId] = useState<string | null>(null)
  const [contextQuery, setContextQuery] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorDraft, setEditorDraft] = useState('')
  const [canExpand, setCanExpand] = useState(false)
  const [resizeTick, setResizeTick] = useState(0)
  const threadRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const mirrorRef = useRef<HTMLDivElement>(null)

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
        const firstPortfolio = portfolioPayload.items[0]
        const firstInstrument = watchlistPayload.items[0]
        const preset = presetRef.current
          ? watchlistPayload.items.find(
              (item) => item.instrument_id === presetRef.current
            )
          : undefined
        setContext((current) => {
          if (preset) {
            return {
              kind: 'instrument',
              id: preset.instrument_id,
              name: preset.name,
              symbol: preset.symbol,
              market: preset.market,
              asset_type: preset.asset_type,
            }
          }
          if (current) return current
          if (firstPortfolio) {
            return {
              kind: 'portfolio',
              id: firstPortfolio.id,
              name: firstPortfolio.name,
              scope: firstPortfolio.scope,
            }
          }
          if (firstInstrument) {
            return {
              kind: 'instrument',
              id: firstInstrument.instrument_id,
              name: firstInstrument.name,
              symbol: firstInstrument.symbol,
              market: firstInstrument.market,
              asset_type: firstInstrument.asset_type,
            }
          }
          return null
        })
        if (preset) onPresetConsumed?.()
      })
      .catch((reason) => {
        if (!active) return
        setError(reason instanceof Error ? reason.message : t('common.unknownError'))
        setConfigured(true)
      })
    return () => {
      active = false
    }
  }, [refreshKey, t, onPresetConsumed])

  useEffect(() => {
    const thread = threadRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [bubbles, report])

  useEffect(() => {
    if (!contextOpen) return
    const onBack = (event: Event) => {
      event.preventDefault()
      setContextOpen(false)
    }
    window.addEventListener('crazygame:back', onBack)
    return () => window.removeEventListener('crazygame:back', onBack)
  }, [contextOpen])

  function selectContext(next: ChatContext) {
    setContext(next)
    setSessionId(undefined)
    setBubbles([])
    setReport('')
    setContextOpen(false)
    setContextQuery('')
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
      const code = typeof event.code === 'string' ? event.code : ''
      setError(
        code === 'ai_empty_answer'
          ? t('mobile.aiEmptyAnswer')
          : typeof event.message === 'string'
            ? event.message
            : t('common.unknownError')
      )
    }
  }

  async function send(value: string = draft) {
    const text = value.trim()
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
      refreshSessions()
    }
  }

  function refreshSessions() {
    aiApi
      .sessions()
      .then((payload) => setSessions(payload.items))
      .catch(() => undefined)
  }

  function openHistory() {
    setHistoryOpen(true)
    setSwipedSessionId(null)
    refreshSessions()
  }

  function startNewChat() {
    setSessionId(undefined)
    setBubbles([])
    setReport('')
    setError('')
    setDraft('')
    setHistoryOpen(false)
    setSwipedSessionId(null)
    notify(t('ai.newChatStarted'))
  }

  async function removeSession(id: string) {
    try {
      await aiApi.deleteSession(id)
      setSessions((current) => current.filter((item) => item.id !== id))
      setDeleteSessionId(null)
      setSwipedSessionId(null)
      if (sessionId === id) {
        setSessionId(undefined)
        setBubbles([])
        setReport('')
        setError('')
      }
    } catch {
      setError(t('common.unknownError'))
    }
  }

  async function generateReport() {
    if (!context || context.kind !== 'portfolio') return
    setBusy(true)
    try {
      const payload = await aiApi.portfolioReport(context.id)
      setReport(payload.content_markdown)
      window.dispatchEvent(new CustomEvent('crazygame:inbox-changed'))
      refreshUnread()
      bump()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function openSession(session: AIChatSession) {
    try {
      const payload = await aiApi.session(session.id)
      setSessionId(payload.id)
      setBubbles(
        payload.messages
          .filter((message) => message.role === 'user' || message.role === 'assistant')
          .map((message) => ({ role: message.role, content: message.content }))
      )
      setReport('')
      const instrument = payload.active_instrument
      if (instrument) {
        setContext({
          kind: 'instrument',
          id: instrument.instrument_id ?? instrument.id ?? 0,
          name: instrument.name,
          symbol: instrument.symbol,
          market: instrument.market,
          asset_type: instrument.asset_type,
        })
      }
      setHistoryOpen(false)
    } catch {
      setError(t('common.unknownError'))
    }
  }

  const needsSetup = configured === false
  const canReport = context?.kind === 'portfolio' && !needsSetup
  const emptyHint = !context
    ? t('ai.emptyHintNone')
    : context.kind === 'portfolio'
      ? t('ai.emptyHintPortfolio', { name: context.name })
      : t('ai.emptyHintInstrument')
  const composerPlaceholder = !context
    ? t('ai.placeholderNone')
    : context.kind === 'portfolio'
      ? t('ai.placeholderPortfolio')
      : t('ai.placeholderInstrument')

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    const lineHeight =
      parseFloat(window.getComputedStyle(textarea).lineHeight) || 19.5
    const maxHeight = lineHeight * 5
    let contentHeight: number
    if (draft) {
      textarea.style.height = '0px'
      contentHeight = textarea.scrollHeight
    } else {
      contentHeight = mirrorRef.current?.scrollHeight ?? lineHeight
    }
    const height = Math.min(maxHeight, Math.max(lineHeight, contentHeight))
    textarea.style.height = `${height}px`
    textarea.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden'
    setCanExpand(Boolean(draft.trim()) && contentHeight > lineHeight * 1.5)
  }, [draft, composerPlaceholder, canExpand, resizeTick])

  useEffect(() => {
    const onResize = () => setResizeTick((value) => value + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const filteredPortfolios = useMemo(
    () =>
      portfolios.filter((portfolio) =>
        portfolio.name.toLowerCase().includes(contextQuery.trim().toLowerCase())
      ),
    [portfolios, contextQuery]
  )
  const filteredInstruments = useMemo(
    () =>
      instruments.filter(
        (instrument) =>
          instrument.name.toLowerCase().includes(contextQuery.trim().toLowerCase()) ||
          instrument.symbol.toLowerCase().includes(contextQuery.trim().toLowerCase())
      ),
    [instruments, contextQuery]
  )

  return (
    <div className="ai-page">
      <PageHeader
        title={t('ai.title')}
        subtitle={t('ai.subtitle')}
        actions={
          <>
            <button
              type="button"
              className="icon-btn ai-history-btn"
              onClick={openHistory}
              aria-label={t('ai.history')}
            >
              <History size={17} />
              {sessions.length ? (
                <span className="ai-action-badge">
                  {sessions.length > 9 ? '9+' : sessions.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={startNewChat}
              aria-label={t('ai.newChatAction')}
            >
              <Plus size={18} />
            </button>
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

      <div className="ai-body">
        {error ? <p className="form-error" style={{ margin: '0 0 8px' }}>{error}</p> : null}

        <div className="ai-context-bar">
        <span className="ctx-icon">
          {context?.kind === 'portfolio' ? <Blocks size={16} /> : <Sparkles size={16} />}
        </span>
        <span className="ai-context-main">
          <small>{t('ai.activeContext')}</small>
          <strong>
            <span>{context?.name ?? t('ai.contexts')}</span>
            {context?.kind === 'portfolio' ? (
              <MarketTag scope={context.scope} />
            ) : context ? (
              <MarketTag market={context.market} assetType={context.asset_type} />
            ) : null}
          </strong>
        </span>
        {canReport ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void generateReport()}>
            <FileText size={14} />
            {t('mobile.diagnosisReport')}
          </button>
        ) : null}
        <button
          type="button"
          className="icon-btn sm"
          onClick={() => setContextOpen(true)}
          aria-label={t('ai.contexts')}
        >
          <ChevronDown size={16} />
        </button>
      </div>

      <div className="ai-thread" ref={threadRef}>
        {needsSetup ? (
          <div className="noconfig">
            <h3>{t('ai.noconfigTitle')}</h3>
            <p>{t('ai.noconfigBody')}</p>
            <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
              {t('ai.goSettings')}
            </button>
          </div>
        ) : bubbles.length || report ? (
          <>
            {bubbles.map((bubble, index) => (
              <div className={`bubble ${bubble.role}`} key={index}>
                {bubble.role === 'assistant' ? (
                  <div className="report-box">
                    <MarkdownReport content={bubble.content} />
                  </div>
                ) : (
                  bubble.content
                )}
              </div>
            ))}
            {report ? (
              <div className="bubble assistant">
                <div className="report-box">
                  <MarkdownReport content={report} />
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="ai-empty">
            <div className="orb" />
            <p>{emptyHint}</p>
          </div>
        )}
      </div>

      {needsSetup ? null : (
        <div className="ai-composer">
          <div className={`composer-deck${canExpand ? ' has-expand' : ''}`}>
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              placeholder={composerPlaceholder}
              onChange={(event) => setDraft(event.target.value)}
              aria-label={t('ai.placeholder')}
            />
            <div ref={mirrorRef} className="composer-mirror" aria-hidden="true">
              {composerPlaceholder}
            </div>
            {canExpand ? (
              <button
                type="button"
                className="composer-expand"
                onClick={() => {
                  setEditorDraft(draft)
                  setEditorOpen(true)
                }}
                aria-label={t('ai.expandEditor')}
              >
                <Maximize2 size={14} />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="send-btn"
            onClick={() => void send()}
            disabled={busy}
            aria-label={t('ai.send')}
          >
            <Send size={19} />
          </button>
        </div>
      )}
      </div>

      {contextOpen ? (
        <Sheet
          title={t('ai.contexts')}
          subtitle={t('mobile.contextHint')}
          onClose={() => setContextOpen(false)}
        >
          <div className="picker-search">
            <Search size={15} />
            <input
              value={contextQuery}
              onChange={(event) => setContextQuery(event.target.value)}
              placeholder={t('portfolios.pickerSearch')}
            />
          </div>
          {filteredPortfolios.length ? (
            <div className="picker-group">
              <span className="picker-group-label">{t('ai.contextPortfolio')}</span>
              {filteredPortfolios.map((portfolio) => (
                <button
                  type="button"
                  key={portfolio.id}
                  className={`picker-row ${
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
                  <span className="who">
                    <strong>{portfolio.name}</strong>
                    <small>
                      {t('mobile.positionsCount', { count: portfolio.position_count })} ·{' '}
                      {formatPercent(portfolio.total_pnl_pct)}
                    </small>
                  </span>
                  <MarketTag scope={portfolio.scope} />
                  {context?.kind === 'portfolio' && context.id === portfolio.id ? (
                    <Check size={16} />
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
          {filteredInstruments.length ? (
            <div className="picker-group">
              <span className="picker-group-label">{t('ai.contextInstrument')}</span>
              {filteredInstruments.slice(0, 20).map((instrument) => (
                <button
                  type="button"
                  key={`instrument-${instrument.instrument_id}`}
                  className={`picker-row ${
                    context?.kind === 'instrument' &&
                    context.id === instrument.instrument_id
                      ? 'is-on'
                      : ''
                  }`}
                  onClick={() =>
                    selectContext({
                      kind: 'instrument',
                      id: instrument.instrument_id,
                      name: instrument.name,
                      symbol: instrument.symbol,
                      market: instrument.market,
                      asset_type: instrument.asset_type,
                    })
                  }
                >
                  <span className="who">
                    <strong>{instrument.name}</strong>
                    <small>
                      {instrument.symbol} · {t(`market.${instrument.market}`)}
                    </small>
                  </span>
                  <MarketTag market={instrument.market} assetType={instrument.asset_type} />
                  {context?.kind === 'instrument' &&
                  context.id === instrument.instrument_id ? (
                    <Check size={16} />
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </Sheet>
      ) : null}

      {historyOpen ? (
        <Sheet
          title={t('ai.history')}
          subtitle={t('ai.historyHint')}
          onClose={() => setHistoryOpen(false)}
        >
          <button type="button" className="ai-history-new" onClick={startNewChat}>
            <Plus size={16} />
            {t('ai.newChatAction')}
          </button>
          {sessions.length ? (
            <div className="ai-history-list">
              {sessions.map((session) => (
                <HistoryRow
                  key={session.id}
                  session={session}
                  active={session.id === sessionId}
                  swiped={swipedSessionId === session.id}
                  onSwipe={setSwipedSessionId}
                  onOpen={() => void openSession(session)}
                  onDelete={() => {
                    setSwipedSessionId(null)
                    setDeleteSessionId(session.id)
                  }}
                />
              ))}
            </div>
          ) : (
            <p className="section-note">{t('ai.noSessions')}</p>
          )}
          <p className="sheet-note">{t('ai.historyNote')}</p>
        </Sheet>
      ) : null}

      {deleteSessionId ? (
        <ConfirmDialog
          title={t('ai.deleteSession')}
          body={t('ai.deleteSessionConfirm')}
          confirmLabel={t('common.delete')}
          danger
          onClose={() => setDeleteSessionId(null)}
          onConfirm={() => void removeSession(deleteSessionId)}
        />
      ) : null}

      {editorOpen
        ? createPortal(
            <FullSheet
              title={t('ai.editQuery')}
              subtitle={context?.name ?? t('ai.contexts')}
              onClose={() => setEditorOpen(false)}
              footer={
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setEditorOpen(false)}
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!editorDraft.trim() || busy}
                    onClick={() => {
                      setEditorOpen(false)
                      void send(editorDraft)
                    }}
                  >
                    {t('ai.send')}
                  </button>
                </>
              }
            >
              <textarea
                className="ai-editor-textarea"
                autoFocus
                value={editorDraft}
                placeholder={composerPlaceholder}
                onChange={(event) => setEditorDraft(event.target.value)}
                aria-label={t('ai.editQuery')}
              />
            </FullSheet>,
            document.body
          )
        : null}
    </div>
  )
}
