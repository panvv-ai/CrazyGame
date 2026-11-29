import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  Camera,
  LayoutGrid,
  LineChart,
  Rows,
  Search,
  Settings,
  Trash2,
  GripVertical,
} from 'lucide-react'

import { aiApi } from '../../../src/crazygame/ai'
import { api } from '../../../src/crazygame/api'
import {
  changeClass,
  formatPercent,
  instrumentScope,
  type InstrumentScope,
} from '../../../src/crazygame/lib'
import type {
  Instrument,
  WatchlistItem,
  WatchlistKind,
} from '../../../src/crazygame/types'
import { isNativeCrazyGame, nativePickImage } from '../../../src/crazygame/native'
import {
  EmptyState,
  MarketTag,
  PageHeader,
  Segmented,
  Sparkline,
} from '../components/ui'
import { useMobile } from '../context'
import type { DetailInstrument } from '../types'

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

const GROUPS: Array<{
  key: InstrumentScope
  label: string
  kind: WatchlistKind
  match: (item: WatchlistItem) => boolean
}> = [
  {
    key: 'stock_cn',
    label: 'market.CN',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'CN',
  },
  {
    key: 'stock_hk',
    label: 'market.HK',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'HK',
  },
  {
    key: 'stock_us',
    label: 'market.US',
    kind: 'stock',
    match: (item) => item.asset_type === 'stock' && item.market === 'US',
  },
  {
    key: 'fund_listed',
    label: 'asset.listed_etf',
    kind: 'fund',
    match: (item) => item.asset_type === 'listed_etf',
  },
  {
    key: 'fund_open_end',
    label: 'asset.open_end_fund',
    kind: 'fund',
    match: (item) => item.asset_type === 'open_end_fund',
  },
]

export function Watchlist({
  onOpenInstrument,
  onNewAlert,
  onRemove,
  onOpenSettings,
}: {
  onOpenInstrument: (item: DetailInstrument) => void
  onNewAlert: (instrumentId: number) => void
  onRemove: (item: WatchlistItem) => void
  onOpenSettings: () => void
}) {
  const { t } = useTranslation()
  const { refreshKey, notify, openModal } = useMobile()
  const [items, setItems] = useState<WatchlistItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Instrument[]>([])
  const [searching, setSearching] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [filter, setFilter] = useState<'all' | InstrumentScope>('all')
  const [view, setView] = useState<'mixed' | 'grouped'>('grouped')
  const [sparklines, setSparklines] = useState<Record<number, number[]>>({})
  const [swipedId, setSwipedId] = useState<number | null>(null)
  const [recognizing, setRecognizing] = useState(false)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const itemsRef = useRef<WatchlistItem[]>([])
  const draggingRef = useRef<{ id: number; group: InstrumentScope | 'all'; kind: WatchlistKind | 'all' } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .watchlistQuotes()
      .then((payload) => {
        if (active) {
          setItems(payload.items)
          setError('')
        }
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
  }, [refreshKey, t])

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
        .catch(() => {
          if (active) setResults([])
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

  async function add(item: Instrument) {
    try {
      await api.addWatchlist({
        ...item,
        kind: item.asset_type === 'stock' ? 'stock' : 'fund',
      })
      const key = `${item.market}:${item.symbol}`
      setAdded((current) => [...current, key])
      notify(t('watchlist.added'))
      const payload = await api.watchlistQuotes()
      setItems(payload.items)
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('common.unknownError'))
    }
  }

  async function pickImage() {
    if (isNativeCrazyGame()) {
      const result = await nativePickImage()
      if (!result.granted) {
        notify(t('mobile.albumPermissionDenied'))
        return
      }
      if (!result.image) return
      const binary = atob(result.image.data)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index)
      }
      await recognize(new File([bytes], result.image.name, { type: result.image.type }))
      return
    }
    fileRef.current?.click()
  }

  async function recognize(file: File) {
    setRecognizing(true)
    setError('')
    try {
      const payload = await aiApi.recognizeImage(file)
      if (!payload.items.length) {
        notify(t('watchlist.recognizedEmpty'))
        return
      }
      openModal({ type: 'recognize', items: payload.items })
    } catch {
      notify(t('watchlist.imageFailed'))
    } finally {
      setRecognizing(false)
    }
  }

  function startDrag(
    event: React.PointerEvent,
    item: WatchlistItem,
    group: InstrumentScope | 'all',
    kind: WatchlistKind | 'all'
  ) {
    event.preventDefault()
    event.stopPropagation()
    draggingRef.current = { id: item.id, group, kind }
    setDraggingId(item.id)
    const onMove = (moveEvent: PointerEvent) => {
      const target = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest('[data-watch-row]') as HTMLElement | null
      if (!target) return
      const targetId = Number(target.dataset.watchRow)
      const state = draggingRef.current
      if (!state || targetId === state.id) return
      const targetItem = itemsRef.current.find((row) => row.id === targetId)
      if (!targetItem) return
      const targetGroup =
        state.group === 'all'
          ? 'all'
          : GROUPS.find((entry) => entry.match(targetItem))?.key
      if (targetGroup !== state.group) return
      setItems((current) => {
        const sourceIndex = current.findIndex((row) => row.id === state.id)
        const targetIndex = current.findIndex((row) => row.id === targetId)
        if (sourceIndex < 0 || targetIndex < 0) return current
        const next = [...current]
        const [moved] = next.splice(sourceIndex, 1)
        next.splice(targetIndex, 0, moved)
        itemsRef.current = next
        return next
      })
    }
    const onUp = () => {
      const state = draggingRef.current
      draggingRef.current = null
      setDraggingId(null)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      if (!state) return
      const ids = itemsRef.current
        .filter((row) =>
          state.group === 'all'
            ? true
            : GROUPS.find((entry) => entry.key === state.group)?.match(row)
        )
        .map((row) => row.id)
      api
        .reorderWatchlist(state.kind, ids)
        .then((payload) => setItems(payload.items))
        .catch(() => undefined)
    }
    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp, { once: true })
  }

  return (
    <>
      <PageHeader
        title={t('watchlist.title')}
        subtitle={t('watchlist.subtitle')}
        actions={
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label={t('nav.settings')}
          >
            <Settings size={18} />
          </button>
        }
      />
      <div className="page">
        <div className="sticky-tools">
          <div className="search-deck">
            <Search size={17} />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('mobile.watchSearch')}
              aria-label={t('watchlist.addTitle')}
              autoComplete="off"
            />
            <button
              type="button"
              className="scan-btn"
              onClick={() => void pickImage()}
              aria-label={t('watchlist.recognize')}
              disabled={recognizing}
            >
              <Camera size={17} />
            </button>
          </div>
          <div className="filter-line">
            <div className="chip-row" style={{ paddingRight: 4, marginRight: 0 }}>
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
            </div>
          </div>
          <div className="filter-line">
            <span className="filter-count">
              {t('watchlist.count', { count: visible.length })}
            </span>
            <Segmented
              compact
              className="view-toggle"
              value={view}
              onChange={setView}
              options={[
                {
                  value: 'mixed',
                  label: (
                    <>
                      <Rows size={13} />
                      {t('watchlist.viewMixed')}
                    </>
                  ),
                },
                {
                  value: 'grouped',
                  label: (
                    <>
                      <LayoutGrid size={13} />
                      {t('watchlist.viewGrouped')}
                    </>
                  ),
                },
              ]}
              ariaLabel={t('watchlist.title')}
            />
          </div>
        </div>

        <input
          ref={fileRef}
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

        {query.trim() ? (
          <div className="list search-results-card">
            {searching ? <p className="loading-line">{t('common.loading')}</p> : null}
            {!searching && results.length
              ? results.map((result) => {
                  const key = `${result.market}:${result.symbol}`
                  const isAdded = added.includes(key)
                  return (
                    <div className="result-row" key={key}>
                      <span className="who">
                        <strong>{result.name}</strong>
                        <small>
                          {result.symbol} <MarketTag market={result.market} assetType={result.asset_type} />
                        </small>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isAdded}
                        onClick={() => void add(result)}
                      >
                        {isAdded ? t('watchlist.addedShort') : t('watchlist.addToWatchlist')}
                      </button>
                    </div>
                  )
                })
              : null}
            {!searching && !results.length ? (
              <p className="loading-line">{t('watchlist.noSearchResults')}</p>
            ) : null}
          </div>
        ) : loading ? (
          <p className="loading-line">{t('common.loading')}</p>
        ) : visible.length ? (
          view === 'grouped' ? (
            grouped.map(({ group, items: groupItems }) => (
              <section className="watch-group" key={group.key}>
                <header className="watch-group-head">
                  <h3>{t(group.label)}</h3>
                  <span>{t('watchlist.count', { count: groupItems.length })}</span>
                </header>
                <div className="list">
                  {groupItems.map((item) => (
                    <WatchRow
                      key={item.id}
                      item={item}
                      sparkline={sparklines[item.instrument_id] ?? []}
                      swiped={swipedId === item.id}
                      dragging={draggingId === item.id}
                      onSwipe={setSwipedId}
                      onOpen={() => onOpenInstrument(item)}
                      onAlert={() => onNewAlert(item.instrument_id)}
                      onRemove={() => onRemove(item)}
                      onDragStart={(event) => startDrag(event, item, group.key, group.kind)}
                    />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <div className="list" style={{ marginTop: 6 }}>
              {visible.map((item) => (
                <WatchRow
                  key={item.id}
                  item={item}
                  sparkline={sparklines[item.instrument_id] ?? []}
                  swiped={swipedId === item.id}
                  dragging={draggingId === item.id}
                  onSwipe={setSwipedId}
                  onOpen={() => onOpenInstrument(item)}
                  onAlert={() => onNewAlert(item.instrument_id)}
                  onRemove={() => onRemove(item)}
                  onDragStart={(event) => startDrag(event, item, 'all', 'all')}
                />
              ))}
            </div>
          )
        ) : (
          <EmptyState
            title={t('mobile.watchEmptyTitle')}
            body={t('mobile.watchEmptyBody')}
            action={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => searchRef.current?.focus()}
              >
                {t('watchlist.addToWatchlist')}
              </button>
            }
          />
        )}
      </div>
    </>
  )
}

function WatchRow({
  item,
  sparkline,
  swiped,
  dragging,
  onSwipe,
  onOpen,
  onAlert,
  onRemove,
  onDragStart,
}: {
  item: WatchlistItem
  sparkline: number[]
  swiped: boolean
  dragging: boolean
  onSwipe: (id: number | null) => void
  onOpen: () => void
  onAlert: () => void
  onRemove: () => void
  onDragStart: (event: React.PointerEvent) => void
}) {
  const { t } = useTranslation()
  const [offset, setOffset] = useState(0)
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const tone = (item.quote?.change_pct ?? 0) >= 0 ? 'up' : 'down'

  return (
    <div className="watch-row-wrap" data-watch-row={item.id}>
      <div className="swipe-actions" aria-hidden="true">
        <button type="button" className="detail" onClick={onOpen}>
          <LineChart size={16} />
          <span>{t('watchlist.detailShort')}</span>
        </button>
        <button type="button" className="alert" onClick={onAlert}>
          <Bell size={16} />
          <span>{t('watchlist.alertShort')}</span>
        </button>
        <button type="button" className="remove" onClick={onRemove}>
          <Trash2 size={16} />
          <span>{t('watchlist.removeShort')}</span>
        </button>
      </div>
      <button
        type="button"
        className={`watch-row${swiped ? ' is-swiped' : ''}${dragging ? ' is-dragging' : ''}`}
        style={
          swiped || offset
            ? { transform: `translateX(${swiped ? -186 : offset}px)` }
            : undefined
        }
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('[data-drag-handle]')) return
          startRef.current = { x: event.clientX, y: event.clientY, moved: false }
        }}
        onPointerMove={(event) => {
          const start = startRef.current
          if (!start) return
          const dx = event.clientX - start.x
          const dy = event.clientY - start.y
          if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
            start.moved = true
            setOffset(Math.max(-186, Math.min(0, dx + (swiped ? -186 : 0))))
          }
        }}
        onPointerUp={(event) => {
          const start = startRef.current
          startRef.current = null
          if (!start) return
          if (!start.moved) {
            const dy = Math.abs(event.clientY - start.y)
            if (dy > 8) {
              setOffset(0)
              return
            }
            if (swiped) {
              onSwipe(null)
              return
            }
            onOpen()
            return
          }
          const dx = event.clientX - start.x
          if (swiped) onSwipe(dx > 40 ? null : item.id)
          else onSwipe(dx < -60 ? item.id : null)
          setOffset(0)
        }}
        onPointerCancel={() => {
          startRef.current = null
          setOffset(0)
        }}
      >
        <span className="watch-who">
          <strong>{item.name}</strong>
          <small>
            {item.symbol} <MarketTag market={item.market} assetType={item.asset_type} />
          </small>
        </span>
        <span className="watch-spark">
          <Sparkline values={sparkline} tone={tone} />
        </span>
        <span className="watch-quote">
          <span className="px">
            {item.quote?.current_price != null ? item.quote.current_price.toFixed(2) : '--'}
          </span>
          <span className={`chg ${changeClass(item.quote?.change_pct)}`}>
            {formatPercent(item.quote?.change_pct)}
          </span>
        </span>
        <span
          className="drag-handle"
          data-drag-handle
          onPointerDown={(event) => onDragStart(event)}
          aria-label={t('common.actions')}
        >
          <GripVertical size={14} />
        </span>
      </button>
    </div>
  )
}
