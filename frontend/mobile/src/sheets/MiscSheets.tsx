import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { PortfolioReportView } from '../components/PortfolioReportView'
import {
  changeClass,
  formatDateTime,
  formatPercent,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  InboxMessage,
  MarketPulseItem,
  NotifyChannel,
  RecognizedInstrument,
} from '../../../src/crazygame/types'
import {
  ChartAxis,
  DataState,
  LineChart,
  MarketTag,
  Sheet,
} from '../components/ui'
import { useMobile } from '../context'
import type { DetailInstrument } from '../types'
import { ChannelManagerSheet } from './Channels'

export function MessageSheet({
  message,
  onClose,
}: {
  message: InboxMessage
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Sheet
      title={message.title}
      subtitle={message.created_at.slice(0, 10)}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="report-box">
        <PortfolioReportView
          content={message.body}
          payload={message.report_payload}
        />
      </div>
    </Sheet>
  )
}

function pulseSentimentKey(sentiment: MarketPulseItem['sentiment']): string {
  if (sentiment === 'bullish') return 'overview.pulseSentimentBullish'
  if (sentiment === 'bearish') return 'overview.pulseSentimentBearish'
  return 'overview.pulseSentimentNeutral'
}

function pulseCategoryKey(category: MarketPulseItem['category']): string {
  if (category === 'policy') return 'overview.pulseCategoryPolicy'
  if (category === 'macro') return 'overview.pulseCategoryMacro'
  if (category === 'sector') return 'overview.pulseCategorySector'
  if (category === 'rumor') return 'overview.pulseCategoryRumor'
  return 'overview.pulseCategoryMarket'
}

function pulseScopeKey(scope: string): string {
  if (scope === 'HK') return 'overview.pulseScopeHK'
  if (scope === 'US') return 'overview.pulseScopeUS'
  if (scope === 'MACRO') return 'overview.pulseScopeMACRO'
  return 'overview.pulseScopeCN'
}

export function MarketPulseSheet({
  item,
  onClose,
  onAskAi,
}: {
  item: MarketPulseItem
  onClose: () => void
  onAskAi: (item: MarketPulseItem) => void
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language as Language
  const timeText = item.published_at
    ? formatDateTime(item.published_at, language)
    : ''
  const subtitle = [item.source, timeText].filter(Boolean).join(' · ')

  return (
    <Sheet
      title={item.title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.close')}
          </button>
          <button
            type="button"
            className="btn btn-accent"
            onClick={() => onAskAi(item)}
          >
            <Sparkles size={15} />
            {t('overview.pulseAskAi')}
          </button>
        </>
      }
    >
      <div className="pulse-sheet-tags">
        <span className={`pulse-badge is-${item.sentiment}`}>
          {t(pulseSentimentKey(item.sentiment))}
        </span>
        <span className="tag soft">{t(pulseCategoryKey(item.category))}</span>
        {item.scope_tags.map((scope) => (
          <span className="tag soft" key={scope}>
            {t(pulseScopeKey(scope))}
          </span>
        ))}
        {item.matched_names.map((name) => (
          <span className="pulse-match-pill" key={name}>
            {t('overview.pulseMatched', { name })}
          </span>
        ))}
      </div>
      <div className="pulse-sheet-body">
        <p>{item.summary}</p>
      </div>
      <div className="pulse-sheet-meta">
        <span>{t('overview.pulseSourceLabel', { source: item.source })}</span>
        {timeText ? <span>{timeText}</span> : null}
      </div>
    </Sheet>
  )
}

export function InstrumentSheet({
  item,
  onClose,
  onAskAi,
}: {
  item: DetailInstrument
  onClose: () => void
  onAskAi: (instrumentId: number) => void
}) {
  const { t } = useTranslation()
  const [points, setPoints] = useState<Array<{ date: string; value: number }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .instrumentSeries(item.instrument_id, 365)
      .then((payload) => {
        if (active) setPoints(payload.points)
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : t('common.unknownError'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [item.instrument_id, t])

  const tone = (item.quote?.change_pct ?? 0) >= 0 ? 'up' : 'down'

  return (
    <Sheet
      title={`${item.name} · ${item.symbol}`}
      subtitle={t('watchlist.viewDetails')}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <div className="hero-total" style={{ fontSize: 30, margin: 0 }}>
            {item.quote?.current_price != null ? item.quote.current_price.toFixed(2) : '--'}
          </div>
          <div
            className={changeClass(item.quote?.change_pct)}
            style={{ fontFamily: 'var(--font-data)', fontSize: 12, marginTop: 3 }}
          >
            {formatPercent(item.quote?.change_pct)}
          </div>
        </div>
        <DataState quote={item.quote} />
      </div>
      {item.market ? (
        <div style={{ marginBottom: 10 }}>
          <MarketTag market={item.market} assetType={item.asset_type} />
        </div>
      ) : null}
      {loading ? (
        <p className="loading-line">{t('common.loading')}</p>
      ) : error ? (
        <p className="form-error">{error}</p>
      ) : (
        <>
          <LineChart points={points} tone={tone} />
          <ChartAxis points={points} />
        </>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-block"
        style={{ marginTop: 14 }}
        onClick={() => onAskAi(item.instrument_id)}
      >
        <Sparkles size={15} />
        {t('ai.ask')}
      </button>
    </Sheet>
  )
}

export function RecognizeSheet({
  items,
  onClose,
  onSaved,
}: {
  items: RecognizedInstrument[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { notify } = useMobile()
  const [added, setAdded] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  function keyOf(item: RecognizedInstrument) {
    return item.instrument
      ? `${item.instrument.market}:${item.instrument.symbol}`
      : item.code
  }

  async function addOne(item: RecognizedInstrument) {
    if (!item.instrument) return
    try {
      await api.addWatchlist({
        ...item.instrument,
        kind:
          item.instrument.asset_type === 'stock'
            ? 'stock'
            : item.instrument.asset_type === 'gold' || item.instrument.market === 'GOLD'
              ? 'gold'
              : 'fund',
      })
      setAdded((current) => [...current, keyOf(item)])
      notify(t('watchlist.added'))
      onSaved()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function addAll() {
    if (busy) return
    setBusy(true)
    let count = 0
    for (const item of items) {
      if (!item.instrument || added.includes(keyOf(item))) continue
      try {
        await api.addWatchlist({
          ...item.instrument,
          kind: item.instrument.asset_type === 'stock' ? 'stock' : 'fund',
        })
        count += 1
        setAdded((current) => [...current, keyOf(item)])
      } catch {
        // Continue with the remaining items.
      }
    }
    if (count) onSaved()
    setBusy(false)
    onClose()
  }

  return (
    <Sheet
      title={t('watchlist.recognize')}
      subtitle={t('watchlist.recognizedCount', { count: items.length })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('mobile.collapse')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void addAll()}
          >
            {t('watchlist.addAll')}
          </button>
        </>
      }
    >
      <div className="list">
        {items.map((item) => {
          const key = keyOf(item)
          const isAdded = added.includes(key)
          return (
            <div className="result-row" key={key}>
              <span className="who">
                <strong>{item.instrument?.name ?? item.name ?? item.code}</strong>
                <small>
                  {item.instrument
                    ? `${item.instrument.symbol} · ${t(`market.${item.instrument.market}`)}`
                    : t('watchlist.imageUnresolved')}
                </small>
              </span>
              {item.confidence === 'low' ? (
                <span className="tag soft">{t('watchlist.recognizedLow')}</span>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!item.instrument || isAdded}
                onClick={() => void addOne(item)}
              >
                {!item.instrument
                  ? t('watchlist.recognizedUnmatched')
                  : isAdded
                    ? t('watchlist.addedShort')
                    : t('watchlist.addToWatchlist')}
              </button>
            </div>
          )
        })}
      </div>
      <p className="sheet-note" style={{ marginTop: 10 }}>
        {t('mobile.recognizeHint')}
      </p>
    </Sheet>
  )
}

export function ChannelsModal({
  onClose,
  notify,
}: {
  onClose: () => void
  notify: (message: string) => void
}) {
  const [channels, setChannels] = useState<NotifyChannel[]>([])

  useEffect(() => {
    let active = true
    api
      .channels()
      .then((payload) => {
        if (active) setChannels(payload.items.filter((item) => item.type !== 'local'))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  return (
    <ChannelManagerSheet
      open
      channels={channels}
      onClose={onClose}
      onChanged={setChannels}
      notify={notify}
    />
  )
}
