import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Bell, LineChart, Trash2 } from 'lucide-react'

import { aiApi } from '../ai'
import { api } from '../api'
import { InstrumentDetailModal } from '../components/InstrumentDetailModal'
import { useToast } from '../components/feedback'
import { Button, EmptyState, PageHeader } from '../components/ui'
import {
  changeClass,
  formatPercent,
  instrumentScope,
  type InstrumentScope,
} from '../lib'
import type {
  Instrument,
  RecognizedInstrument,
  WatchlistItem,
} from '../types'

const FILTERS: Array<'all' | InstrumentScope> = [
  'all',
  'stock_cn',
  'stock_hk',
  'stock_us',
  'fund_listed',
  'fund_open_end',
]

const FILTER_LABELS: Record<string, string> = {
  all: 'watchlist.filterAll',
  stock_cn: 'market.CN',
  stock_hk: 'market.HK',
  stock_us: 'market.US',
  fund_listed: 'asset.listed_etf',
  fund_open_end: 'asset.open_end_fund',
}

const ASSET_LABELS: Record<string, string> = {
  stock: 'asset.stock',
  listed_etf: 'asset.listed_etf',
  open_end_fund: 'asset.open_end_fund',
}

function tagLabelKey(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'stock') return `market.${item.market}`
  return ASSET_LABELS[item.asset_type]
}

function tagClass(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'open_end_fund') return 'tag fund'
  if (item.asset_type === 'listed_etf') return 'tag etf'
  return `tag ${item.market.toLowerCase()}`
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100
      const y = 32 - ((value - min) / span) * 28
      return `${x},${y}`
    })
    .join(' ')
  return (
    <svg
      className="spark-line"
      viewBox="0 0 100 34"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

export function WatchlistPage() {
  const { t } = useTranslation()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Instrument[]>([])
  const [searching, setSearching] = useState(false)
  const [items, setItems] = useState<WatchlistItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | InstrumentScope>('all')
  const [sparklines, setSparklines] = useState<Record<number, number[]>>({})
  const [chartItem, setChartItem] = useState<WatchlistItem | null>(null)
  const [recognized, setRecognized] = useState<RecognizedInstrument[]>([])
  const [error, setError] = useState('')

  async function reload() {
    const payload = await api.watchlistQuotes()
    setItems(payload.items)
  }

  useEffect(() => {
    let active = true
    api
      .watchlistQuotes()
      .then((payload) => {
        if (active) setItems(payload.items)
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
    const trimmed = query.trim()
    if (!trimmed) {
      setResults([])
      setSearching(false)
      return
    }
    let active = true
    setSearching(true)
    const timer = window.setTimeout(() => {
      api
        .search(trimmed)
        .then((payload) => {
          if (active) setResults(payload.items)
        })
        .catch((reason) => {
          if (!active) return
          const message =
            reason instanceof Error ? reason.message : t('common.unknownError')
          setResults([])
          setError(
            message === 'instrument search unavailable'
              ? t('watchlist.searchUnavailable')
              : message
          )
        })
        .finally(() => {
          if (active) setSearching(false)
        })
    }, 320)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query])

  useEffect(() => {
    if (!items.length) {
      setSparklines({})
      return
    }
    let active = true
    Promise.allSettled(
      items.slice(0, 20).map(async (item) => {
        const payload = await api.instrumentSeries(item.instrument_id, 31)
        return [item.instrument_id, payload.points.map((point) => point.value)] as const
      })
    ).then((settled) => {
      if (!active) return
      const next: Record<number, number[]> = {}
      for (const entry of settled) {
        if (entry.status === 'fulfilled') {
          next[entry.value[0]] = entry.value[1]
        }
      }
      setSparklines(next)
    })
    return () => {
      active = false
    }
  }, [items])

  const visible = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => instrumentScope(item) === filter)),
    [items, filter]
  )

  async function add(item: Instrument) {
    try {
      await api.addWatchlist({
        ...item,
        kind: item.asset_type === 'stock' ? 'stock' : 'fund',
      })
      notify(t('watchlist.added'), 'success')
      setQuery('')
      setResults([])
      await reload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function remove(item: WatchlistItem) {
    if (!window.confirm(t('watchlist.removeConfirm'))) return
    await api.removeWatchlist(item.id)
    notify(t('watchlist.removed'), 'success')
    await reload()
  }

  async function recognize(file: File) {
    try {
      const payload = await aiApi.recognizeImage(file)
      setRecognized(payload.items)
    } catch {
      setError(t('watchlist.imageFailed'))
    }
  }

  async function addRecognized() {
    for (const item of recognized) {
      if (!item.instrument) continue
      await api.addWatchlist({
        ...item.instrument,
        kind: item.instrument.asset_type === 'stock' ? 'stock' : 'fund',
      })
    }
    setRecognized([])
    await reload()
  }

  return (
    <>
      <PageHeader
        title={t('watchlist.title')}
        subtitle={t('watchlist.subtitle')}
        action={
          <>
            <Button
              variant="secondary"
              onClick={() => document.getElementById('watch-image')?.click()}
            >
              {t('watchlist.recognize')}
            </Button>
            <Button
              variant="primary"
              onClick={() => document.getElementById('watch-search')?.focus()}
            >
              {t('watchlist.addTitle')}
            </Button>
          </>
        }
      />

      <div className="search-deck" role="search">
        <input
          id="watch-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('watchlist.addHint')}
          aria-label={t('watchlist.addTitle')}
          autoComplete="off"
        />
        {searching ? <span className="search-status">{t('common.loading')}</span> : null}
      </div>
      <input
        id="watch-image"
        type="file"
        hidden
        accept=".jpg,.jpeg,.png,.webp,.gif"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void recognize(file)
          event.target.value = ''
        }}
      />

      {results.length ? (
        <div className="glass-panel result-preview">
          {results.map((item) => (
            <div className="result-row" key={`${item.market}:${item.symbol}`}>
              <span className="who">
                <strong>{item.name}</strong>
                <small>{item.symbol}</small>
              </span>
              <span className="side">
                <span className={tagClass(item)}>{t(tagLabelKey(item))}</span>
                <span className="faint tiny">{item.currency}</span>
                <button
                  type="button"
                  className="button button-secondary"
                  data-testid="add-result"
                  onClick={() => void add(item)}
                >
                  {t('watchlist.addToWatchlist')}
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {recognized.length ? (
        <div className="glass-panel recognized-panel">
          <div className="section-head">
            <p>{t('watchlist.recognized')}</p>
            <Button onClick={() => void addRecognized()}>
              {t('watchlist.addSelected')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="filter-row">
        {FILTERS.map((option) => (
          <button
            type="button"
            key={option}
            className={`chip ${filter === option ? 'is-on' : ''}`}
            onClick={() => setFilter(option)}
          >
            {t(FILTER_LABELS[option])}
          </button>
        ))}
        <span className="filter-count">
          {t('watchlist.count', { count: visible.length })}
        </span>
      </div>

      {error ? <p className="form-error">{error}</p> : null}

      {loading ? (
        <p className="overview-placeholder">{t('common.loading')}</p>
      ) : visible.length ? (
        <div className="grid-cards">
          {visible.map((item) => (
            <article
              className="glass-panel q-card"
              key={item.id}
              data-testid="watch-card"
            >
              <div className="q-top">
                <div className="who">
                  <strong>{item.name}</strong>
                  <small>{item.symbol}</small>
                </div>
                <span className={tagClass(item)}>{t(tagLabelKey(item))}</span>
              </div>
              <div className="q-price">
                <span className="px">
                  {item.quote?.current_price != null
                    ? item.quote.current_price.toFixed(2)
                    : '--'}
                </span>
                <span className={`chg ${changeClass(item.quote?.change_pct)}`}>
                  {formatPercent(item.quote?.change_pct)}
                </span>
              </div>
              <div className={changeClass(item.quote?.change_pct)}>
                <Sparkline values={sparklines[item.instrument_id] ?? []} />
              </div>
              <div className="q-actions">
                <button
                  type="button"
                  className="q-action"
                  onClick={() => setChartItem(item)}
                >
                  <LineChart size={13} />
                  {t('watchlist.detailShort')}
                </button>
                <button
                  type="button"
                  className="q-action"
                  onClick={() => navigate(`/alerts?instrument=${item.instrument_id}`)}
                >
                  <Bell size={13} />
                  {t('watchlist.alertShort')}
                </button>
                <button
                  type="button"
                  className="q-action is-danger"
                  onClick={() => void remove(item)}
                >
                  <Trash2 size={13} />
                  {t('watchlist.removeShort')}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState compact title={t('watchlist.emptyStock')} />
      )}

      <InstrumentDetailModal item={chartItem} onClose={() => setChartItem(null)} />
    </>
  )
}
