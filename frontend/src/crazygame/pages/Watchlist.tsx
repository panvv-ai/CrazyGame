import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  Bell,
  GripVertical,
  LayoutGrid,
  LineChart,
  Rows,
  Search,
  Trash2,
} from 'lucide-react'

import { aiApi } from '../ai'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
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
  WatchlistKind,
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

interface WatchGroup {
  key: string
  labelKey: string
  kind: WatchlistKind
  match: (item: WatchlistItem) => boolean
}

const GROUPS: WatchGroup[] = [
  {
    key: 'stock_cn',
    labelKey: 'market.CN',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'CN',
  },
  {
    key: 'stock_hk',
    labelKey: 'market.HK',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'HK',
  },
  {
    key: 'stock_us',
    labelKey: 'market.US',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'US',
  },
  {
    key: 'fund_listed',
    labelKey: 'asset.listed_etf',
    kind: 'fund',
    match: (item) => item.asset_type === 'listed_etf',
  },
  {
    key: 'fund_open_end',
    labelKey: 'asset.open_end_fund',
    kind: 'fund',
    match: (item) => item.asset_type === 'open_end_fund',
  },
]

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
  const [view, setView] = useState<'mixed' | 'grouped'>('grouped')
  const [sparklines, setSparklines] = useState<Record<number, number[]>>({})
  const [chartItem, setChartItem] = useState<WatchlistItem | null>(null)
  const [recognized, setRecognized] = useState<RecognizedInstrument[]>([])
  const [recognizedEmpty, setRecognizedEmpty] = useState(false)
  const [recognizing, setRecognizing] = useState(false)
  const [error, setError] = useState('')
  const [pendingRemove, setPendingRemove] = useState<WatchlistItem | null>(null)
  const [addedKeys, setAddedKeys] = useState<string[]>([])
  const [dragging, setDragging] = useState<number | null>(null)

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
    const missing = items
      .filter((item) => !(item.instrument_id in sparklines))
      .slice(0, 20)
    if (!missing.length) return
    let active = true
    Promise.allSettled(
      missing.map(async (item) => {
        const payload = await api.instrumentSeries(item.instrument_id, 31)
        return [item.instrument_id, payload.points.map((point) => point.value)] as const
      })
    ).then((settled) => {
      if (!active) return
      setSparklines((current) => {
        const next = { ...current }
        for (const entry of settled) {
          if (entry.status === 'fulfilled') {
            next[entry.value[0]] = entry.value[1]
          }
        }
        return next
      })
    })
    return () => {
      active = false
    }
  }, [items, sparklines])

  const visible = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => instrumentScope(item) === filter)),
    [items, filter]
  )

  const grouped = useMemo(
    () =>
      GROUPS.map((group) => ({
        group,
        items: visible.filter(group.match),
      })).filter((entry) => entry.items.length > 0),
    [visible]
  )

  const watchKeys = useMemo(
    () => new Set(items.map((item) => `${item.market}:${item.symbol}`)),
    [items]
  )

  function recognizeKey(item: RecognizedInstrument) {
    return item.instrument
      ? `${item.instrument.market}:${item.instrument.symbol}`
      : item.code
  }

  function canAddRecognized(item: RecognizedInstrument) {
    if (!item.instrument) return false
    const key = recognizeKey(item)
    return !watchKeys.has(key) && !addedKeys.includes(key)
  }

  function reloadItems() {
    return api.watchlistQuotes().then((payload) => {
      setItems(payload.items)
    })
  }

  async function add(item: Instrument) {
    try {
      await api.addWatchlist({
        ...item,
        kind: item.asset_type === 'stock' ? 'stock' : 'fund',
      })
      setAddedKeys((current) => [...current, `${item.market}:${item.symbol}`])
      notify(t('watchlist.added'), 'success')
      const payload = await api.watchlistQuotes()
      setItems(payload.items)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function confirmRemove() {
    if (!pendingRemove) return
    const target = pendingRemove
    setPendingRemove(null)
    setItems((current) => current.filter((item) => item.id !== target.id))
    try {
      await api.removeWatchlist(target.id)
      notify(t('watchlist.removed'), 'success')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
      await reloadItems().catch(() => undefined)
    }
  }

  async function recognize(file: File) {
    setRecognizing(true)
    setError('')
    setRecognized([])
    setRecognizedEmpty(false)
    try {
      const payload = await aiApi.recognizeImage(file)
      const seen = new Set<string>()
      const unique = payload.items.filter((item) => {
        const key = recognizeKey(item)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      setRecognized(unique)
      setRecognizedEmpty(unique.length === 0)
    } catch {
      setError(t('watchlist.imageFailed'))
    } finally {
      setRecognizing(false)
    }
  }

  async function addRecognizedItems(list: RecognizedInstrument[]) {
    let added = 0
    for (const item of list) {
      const instrument = item.instrument
      if (!instrument) continue
      try {
        await api.addWatchlist({
          ...instrument,
          kind: instrument.asset_type === 'stock' ? 'stock' : 'fund',
        })
        setAddedKeys((current) => [...current, recognizeKey(item)])
        added += 1
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : t('common.unknownError'))
      }
    }
    if (added) {
      notify(t('watchlist.added'), 'success')
      await reloadItems()
    }
  }

  async function dropOn(targetId: number) {
    const dragged = dragging
    setDragging(null)
    if (dragged == null || dragged === targetId) return
    const target = items.find((item) => item.id === targetId)
    if (!target) return
    const group = GROUPS.find((entry) => entry.match(target))
    const scope =
      view === 'grouped' && group ? visible.filter(group.match) : visible
    const ids = scope.map((item) => item.id)
    const from = ids.indexOf(dragged)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    ids.splice(to, 0, ids.splice(from, 1)[0])

    const byId = new Map(items.map((item) => [item.id, item]))
    const positions = items
      .map((item, index) => (ids.includes(item.id) ? index : -1))
      .filter((index) => index >= 0)
    const next = [...items]
    positions.forEach((position, index) => {
      next[position] = byId.get(ids[index]) as WatchlistItem
    })
    setItems(next)

    try {
      const kind = view === 'grouped' && group ? group.kind : 'all'
      const payload = await api.reorderWatchlist(kind, ids)
      setItems(payload.items)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
      await reloadItems().catch(() => undefined)
    }
  }

  function renderCard(item: WatchlistItem) {
    return (
      <article
        className={`glass-panel q-card ${dragging === item.id ? 'is-dragging' : ''}`}
        key={item.id}
        data-testid="watch-card"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          void dropOn(item.id)
        }}
      >
        <div
          className="q-top"
          draggable
          onDragStart={() => setDragging(item.id)}
          onDragEnd={() => setDragging(null)}
        >
          <div className="who">
            <strong>{item.name}</strong>
            <small>{item.symbol}</small>
          </div>
          <span className="q-tag-row">
            <span className={tagClass(item)}>{t(tagLabelKey(item))}</span>
            <span className="q-drag" aria-hidden="true">
              <GripVertical size={13} />
            </span>
          </span>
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
            onClick={() => setPendingRemove(item)}
          >
            <Trash2 size={13} />
            {t('watchlist.removeShort')}
          </button>
        </div>
      </article>
    )
  }

  return (
    <>
      <PageHeader
        title={t('watchlist.title')}
        subtitle={t('watchlist.subtitle')}
        action={
          <Button
            variant="secondary"
            data-testid="recognize-image"
            disabled={recognizing}
            onClick={() => document.getElementById('watch-image')?.click()}
          >
            {recognizing ? t('watchlist.recognizing') : t('watchlist.recognize')}
          </Button>
        }
      />

      <div className="watch-toolbar">
        <div className="search-deck-wrap" role="search">
          <div className="search-deck">
            <Search className="search-deck-icon" size={16} aria-hidden="true" />
            <input
              id="watch-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('watchlist.addHint')}
              aria-label={t('watchlist.addTitle')}
              autoComplete="off"
            />
            {searching ? (
              <span className="search-status">{t('common.loading')}</span>
            ) : null}
          </div>

          {results.length ? (
            <div className="glass-panel search-results" data-testid="search-results">
              {results.map((item) => {
                const key = `${item.market}:${item.symbol}`
                const added = addedKeys.includes(key)
                return (
                  <div className="result-row" key={key}>
                    <span className="who">
                      <strong>{item.name}</strong>
                      <small>{item.symbol}</small>
                    </span>
                    <span className="side">
                      <span className={tagClass(item)}>{t(tagLabelKey(item))}</span>
                      <span className="faint tiny">{item.currency}</span>
                      <button
                        type="button"
                        className="button button-secondary button-compact"
                        data-testid="add-result"
                        disabled={added}
                        onClick={() => void add(item)}
                      >
                        {added ? t('watchlist.addedShort') : t('watchlist.addToWatchlist')}
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>

        {recognizing || recognized.length || recognizedEmpty ? (
          <div className="glass-panel recognize-panel" data-testid="recognize-panel">
            <div className="recognize-head">
              <span data-testid="recognize-status">
                {recognizing
                  ? t('watchlist.recognizing')
                  : recognized.length
                    ? t('watchlist.recognizedCount', { count: recognized.length })
                    : t('watchlist.recognizedEmpty')}
              </span>
              <div className="recognize-actions">
                {recognized.some(canAddRecognized) ? (
                  <button
                    type="button"
                    className="button button-secondary button-compact"
                    data-testid="add-recognized"
                    onClick={() => void addRecognizedItems(recognized)}
                  >
                    {t('watchlist.addAll')}
                  </button>
                ) : null}
                {!recognizing ? (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t('watchlist.recognizedDismiss')}
                    data-testid="dismiss-recognized"
                    onClick={() => {
                      setRecognized([])
                      setRecognizedEmpty(false)
                    }}
                  >
                    ✕
                  </button>
                ) : null}
              </div>
            </div>

            {recognizing ? (
              <p className="recognize-hint">{t('watchlist.recognizingHint')}</p>
            ) : null}
            {!recognizing && recognizedEmpty ? (
              <p className="recognize-hint">{t('watchlist.recognizedEmptyHint')}</p>
            ) : null}

            {recognized.length ? (
              <div className="recognize-list">
                {recognized.map((item) => {
                  const key = recognizeKey(item)
                  const instrument = item.instrument
                  const added = watchKeys.has(key) || addedKeys.includes(key)
                  return (
                    <div className="result-row" key={key} data-testid="recognized-row">
                      <span className="who">
                        <strong>{instrument?.name ?? item.name ?? item.code}</strong>
                        <small>
                          {instrument
                            ? `${instrument.symbol} · ${t(tagLabelKey(instrument))}`
                            : `${item.code} · ${t('watchlist.imageUnresolved')}`}
                        </small>
                      </span>
                      <span className="side">
                        {item.confidence === 'low' ? (
                          <span className="tag">{t('watchlist.recognizedLow')}</span>
                        ) : null}
                        <button
                          type="button"
                          className="button button-secondary button-compact"
                          data-testid="add-recognized-item"
                          disabled={!instrument || added}
                          onClick={() => void addRecognizedItems([item])}
                        >
                          {!instrument
                            ? t('watchlist.recognizedUnmatched')
                            : added
                              ? t('watchlist.addedShort')
                              : t('watchlist.addToWatchlist')}
                        </button>
                      </span>
                    </div>
                  )
                })}
              </div>
            ) : null}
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
          <div className="segmented compact watch-view" role="group">
            <button
              type="button"
              className={view === 'mixed' ? 'is-on' : ''}
              data-testid="view-mixed"
              onClick={() => setView('mixed')}
            >
              <Rows size={13} />
              {t('watchlist.viewMixed')}
            </button>
            <button
              type="button"
              className={view === 'grouped' ? 'is-on' : ''}
              data-testid="view-grouped"
              onClick={() => setView('grouped')}
            >
              <LayoutGrid size={13} />
              {t('watchlist.viewGrouped')}
            </button>
          </div>
        </div>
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

      {error ? <p className="form-error">{error}</p> : null}

      {loading ? (
        <p className="overview-placeholder">{t('common.loading')}</p>
      ) : visible.length ? (
        view === 'mixed' ? (
          <div className="grid-cards">
            {visible.map((item) => renderCard(item))}
          </div>
        ) : (
          <div className="watch-groups">
            {grouped.map(({ group, items: groupItems }) => (
              <section className="watch-group" key={group.key}>
                <header className="watch-group-head">
                  <h2>{t(group.labelKey)}</h2>
                  <span>{t('watchlist.count', { count: groupItems.length })}</span>
                </header>
                <div className="grid-cards">
                  {groupItems.map((item) => renderCard(item))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : (
        <EmptyState compact title={t('watchlist.emptyStock')} />
      )}

      <InstrumentDetailModal item={chartItem} onClose={() => setChartItem(null)} />

      <Dialog open={pendingRemove != null} onClose={() => setPendingRemove(null)}>
        <div className="pf-dialog confirm-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{t('watchlist.removeTitle')}</h2>
              <p>{t('watchlist.removeBody', { name: pendingRemove?.name ?? '' })}</p>
            </div>
          </header>
          <footer className="pf-dialog-foot">
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setPendingRemove(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-danger"
                data-testid="confirm-remove"
                onClick={() => void confirmRemove()}
              >
                {t('watchlist.removeShort')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>
    </>
  )
}
