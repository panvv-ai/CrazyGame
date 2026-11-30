import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Search, X } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import {
  formatMoney,
  type Language,
} from '../../../src/crazygame/lib'
import { portfolioScopeOf } from '../../../src/crazygame/mobilePortfolio'
import type {
  Instrument,
  PortfolioDetail,
  PortfolioScope,
  PortfolioSummary,
  WatchlistItem,
} from '../../../src/crazygame/types'
import {
  ConfirmDialog,
  FullSheet,
  MarketTag,
  Segmented,
  Sheet,
} from '../components/ui'
import { useMobile } from '../context'

interface PickerInstrument {
  id?: number
  symbol: string
  name: string
  market: string
  asset_type: string
  quantity: number
}

interface StagedTrade {
  key: string
  instrument: PickerInstrument
  side: 'buy' | 'sell'
  mode: 'amount' | 'shares'
  amount: string
  shares: string
  price: number | null
  unitPrice: string
  date: string
}

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

function today() {
  return localDate()
}

function oneYearAgo() {
  const date = new Date()
  date.setFullYear(date.getFullYear() - 1)
  return localDate(date)
}

export function TradeSheet({
  portfolio,
  onClose,
  onSaved,
  registerBack,
}: {
  portfolio: PortfolioSummary
  onClose: () => void
  onSaved: () => void
  registerBack: (handler: (() => void) | null) => void
}) {
  const { t, i18n } = useTranslation()
  const { openModal, notify } = useMobile()
  const language = i18n.language as Language
  const [detail, setDetail] = useState<PortfolioDetail | null>(null)
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [selected, setSelected] = useState<PickerInstrument | null>(null)
  const [side, setSide] = useState<'buy' | 'sell'>('buy')
  const [mode, setMode] = useState<'amount' | 'shares'>('amount')
  const [amount, setAmount] = useState('')
  const [shares, setShares] = useState('')
  const [date, setDate] = useState(today())
  const [price, setPrice] = useState<number | null>(null)
  const [unitPrice, setUnitPrice] = useState('')
  const [staged, setStaged] = useState<StagedTrade[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [remoteResults, setRemoteResults] = useState<Instrument[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [closeGuard, setCloseGuard] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([api.portfolio(portfolio.id), api.watchlistQuotes()])
      .then(([detailPayload, watchlistPayload]) => {
        if (!active) return
        setDetail(detailPayload)
        setWatchlist(watchlistPayload.items)
        const first =
          detailPayload.positions[0] ??
          watchlistPayload.items.find((item) =>
            detailPayload.trades.length
              ? portfolioScopeOf(item) === detailPayload.scope
              : true
          )
        if (first) {
          const next: PickerInstrument = {
            id: first.instrument_id,
            symbol: first.symbol,
            name: first.name,
            market: first.market,
            asset_type: first.asset_type,
            quantity: 'quantity' in first ? Number(first.quantity) : 0,
          }
          setSelected(next)
          void loadPrice(next)
        }
      })
      .catch((reason) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : t('common.unknownError'))
        }
      })
    return () => {
      active = false
    }
  }, [portfolio.id, t])

  useEffect(() => {
    if (!pickerOpen) return
    const trimmed = pickerQuery.trim()
    if (!trimmed) {
      setRemoteResults([])
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      api
        .search(trimmed)
        .then((payload) => {
          if (active) setRemoteResults(payload.items)
        })
        .catch(() => {
          if (active) setRemoteResults([])
        })
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [pickerQuery, pickerOpen])

  useEffect(() => {
    registerBack(() => {
      if (pickerOpen) {
        setPickerOpen(false)
        return
      }
      if (closeGuard) {
        setCloseGuard(false)
        return
      }
      if (staged.length) {
        setCloseGuard(true)
        return
      }
      onClose()
    })
    return () => registerBack(null)
  }, [registerBack, pickerOpen, closeGuard, staged.length, onClose])

  const fixedScope: PortfolioScope | null =
    detail && detail.trades.length ? detail.scope : null

  const heldOptions = useMemo<PickerInstrument[]>(() => {
    if (!detail) return []
    const seen = new Set<string>()
    const options: PickerInstrument[] = []
    for (const position of detail.positions) {
      const key = `${position.market}:${position.symbol}`
      if (seen.has(key)) continue
      seen.add(key)
      options.push({
        id: position.instrument_id,
        symbol: position.symbol,
        name: position.name,
        market: position.market,
        asset_type: position.asset_type,
        quantity: position.quantity,
      })
    }
    return options
  }, [detail])

  const watchOptions = useMemo<PickerInstrument[]>(() => {
    const held = new Set(heldOptions.map((item) => `${item.market}:${item.symbol}`))
    return watchlist
      .filter((item) => !held.has(`${item.market}:${item.symbol}`))
      .filter((item) => !fixedScope || portfolioScopeOf(item) === fixedScope)
      .map((item) => ({
        id: item.instrument_id,
        symbol: item.symbol,
        name: item.name,
        market: item.market,
        asset_type: item.asset_type,
        quantity: 0,
      }))
  }, [watchlist, heldOptions, fixedScope])

  const searchOptions = useMemo<PickerInstrument[]>(() => {
    const known = new Set(
      [...heldOptions, ...watchOptions].map((item) => `${item.market}:${item.symbol}`)
    )
    return remoteResults
      .filter((item) => !known.has(`${item.market}:${item.symbol}`))
      .filter((item) => !fixedScope || portfolioScopeOf(item) === fixedScope)
      .map((item) => ({
        id: item.id ?? item.instrument_id,
        symbol: item.symbol,
        name: item.name,
        market: item.market,
        asset_type: item.asset_type,
        quantity: 0,
      }))
  }, [remoteResults, heldOptions, watchOptions, fixedScope])

  const shareUnit =
    selected?.asset_type === 'open_end_fund'
      ? t('portfolios.unitFund')
      : t('portfolios.unitStock')

  const effectivePrice = useMemo(() => {
    if (unitPrice.trim()) {
      const value = Number(unitPrice)
      return Number.isFinite(value) && value > 0 ? value : null
    }
    return price
  }, [unitPrice, price])

  const previewQuantity = useMemo(() => {
    if (mode === 'shares') {
      const value = Number(shares)
      return Number.isFinite(value) && value > 0 ? value : null
    }
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0 || !effectivePrice) return null
    return value / effectivePrice
  }, [mode, shares, amount, effectivePrice])

  const tradeAmountValue = useMemo(() => {
    if (mode === 'amount') {
      const value = Number(amount)
      return Number.isFinite(value) && value > 0 ? value : null
    }
    if (previewQuantity == null || !effectivePrice) return null
    return previewQuantity * effectivePrice
  }, [mode, amount, previewQuantity, effectivePrice])

  const cashCovers =
    side === 'buy' && tradeAmountValue != null && detail
      ? tradeAmountValue <= detail.cash
      : null
  const sellExceeds =
    side === 'sell' && previewQuantity != null && selected
      ? previewQuantity > selected.quantity + 1e-9
      : null

  async function loadPrice(instrument: PickerInstrument) {
    setPrice(null)
    if (instrument.id == null) return
    try {
      const payload = await api.instrumentSeries(instrument.id, 7)
      const last = payload.points[payload.points.length - 1]
      setPrice(last ? last.value : null)
    } catch {
      setPrice(null)
    }
  }

  function pickInstrument(instrument: PickerInstrument) {
    setSelected(instrument)
    setPickerOpen(false)
    setPickerQuery('')
    setRemoteResults([])
    void loadPrice(instrument)
  }

  function resetForm() {
    setSide('buy')
    setMode('amount')
    setAmount('')
    setShares('')
    setUnitPrice('')
    setDate(today())
  }

  function currentDraft(): Omit<StagedTrade, 'key'> | null {
    if (!selected) return null
    if (mode === 'amount') {
      const value = Number(amount)
      if (!Number.isFinite(value) || value <= 0) return null
    } else {
      const value = Number(shares)
      if (!Number.isFinite(value) || value <= 0) return null
    }
    return {
      instrument: selected,
      side,
      mode,
      amount,
      shares,
      price,
      unitPrice,
      date,
    }
  }

  function stageNext() {
    const draft = currentDraft()
    if (draft) {
      setStaged((current) => [
        ...current,
        { ...draft, key: `${Date.now()}-${current.length}` },
      ])
    }
    setError('')
    resetForm()
    setSelected(null)
    setPrice(null)
    setPickerQuery('')
    setRemoteResults([])
    setPickerOpen(true)
  }

  function requestClose() {
    if (staged.length) {
      setCloseGuard(true)
      return
    }
    onClose()
  }

  async function submitAll() {
    if (!detail || submitting) return
    const drafts = [...staged]
    const current = currentDraft()
    if (current) drafts.push({ ...current, key: 'current' })
    if (!drafts.length) return
    setSubmitting(true)
    setError('')
    let submitted = 0
    try {
      for (const draft of drafts) {
        await api.addTrade(detail.id, {
          ...(draft.instrument.id != null
            ? { instrument_id: draft.instrument.id }
            : {
                instrument: {
                  symbol: draft.instrument.symbol,
                  name: draft.instrument.name,
                  market: draft.instrument.market,
                  asset_type: draft.instrument.asset_type,
                },
              }),
          side: draft.side,
          trade_date: draft.date,
          input_mode: draft.mode,
          amount: draft.mode === 'amount' ? Number(draft.amount) : undefined,
          quantity: draft.mode === 'shares' ? Number(draft.shares) : undefined,
          price: draft.unitPrice.trim() ? Number(draft.unitPrice) : undefined,
        })
        submitted += 1
      }
      onSaved()
      onClose()
      notify(t('mobile.saved'))
    } catch (reason) {
      setStaged(
        drafts
          .slice(submitted)
          .map((draft, index) => ({ ...draft, key: `left-${index}` }))
      )
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <FullSheet
        title={t('portfolios.trade')}
        subtitle={`${portfolio.name} · ${t(SCOPE_LABEL(portfolio.scope))} · ${t('portfolios.tradePriceHint')}`}
        onClose={requestClose}
        footer={
          <>
            <button
              type="button"
              className="text-btn"
              style={{ width: '100%', justifyContent: 'center', marginBottom: 6 }}
              onClick={stageNext}
            >
              <ChevronDown size={14} />
              {t('portfolios.stageNext')}
            </button>
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" onClick={requestClose}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || (!staged.length && !currentDraft())}
                onClick={() => void submitAll()}
              >
                {t('portfolios.submitTrade')}
              </button>
            </div>
          </>
        }
      >
        {error ? <p className="form-error">{error}</p> : null}
        <div className="form-section">
          <div className="field">
            <label>{t('portfolios.colName')}</label>
            <button type="button" className="trade-pick" onClick={() => setPickerOpen(true)}>
              <span className="who">
                <strong>{selected?.name ?? t('portfolios.colName')}</strong>
                <small>
                  {selected
                    ? `${selected.symbol} · ${t(`market.${selected.market}`)}${
                        selected.quantity > 0
                          ? ` · ${t('portfolios.heldLabel', {
                              qty: selected.quantity.toFixed(0),
                              unit: shareUnit,
                            })}`
                          : ''
                      }`
                    : t('portfolios.pickerSearch')}
                </small>
              </span>
              <span className="px">{price != null ? price.toFixed(2) : '--'}</span>
              <ChevronDown size={15} className="chev" />
            </button>
          </div>

          <div className="field">
            <label>{t('portfolios.dateLabel')}</label>
            <input
              type="date"
              value={date}
              min={oneYearAgo()}
              max={today()}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>

          <div className="field">
            <label>{t('portfolios.directionLabel')}</label>
            <div className="dir-grid">
              <button
                type="button"
                className={`dir-card ${side === 'buy' ? 'is-buy' : ''}`}
                onClick={() => setSide('buy')}
              >
                <span className="dir-top">
                  <span className="arrow">↑</span>
                  <strong>{t('portfolios.buy')}</strong>
                </span>
                <small>{t('portfolios.buyHint')}</small>
              </button>
              <button
                type="button"
                className={`dir-card ${side === 'sell' ? 'is-sell' : ''}`}
                onClick={() => setSide('sell')}
              >
                <span className="dir-top">
                  <span className="arrow">↓</span>
                  <strong>{t('portfolios.sell')}</strong>
                </span>
                <small>{t('portfolios.sellHint')}</small>
              </button>
            </div>
          </div>

          <div className="field">
            <div className="field-head">
              <label>{t('portfolios.tradeAmountLabel')}</label>
              <Segmented
                compact
                className="trade-mode-segment"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'amount', label: t('portfolios.byAmount') },
                  { value: 'shares', label: t('portfolios.byShares') },
                ]}
                ariaLabel={t('portfolios.tradeAmountLabel')}
              />
            </div>
            <div className="amount-row">
              <input
                className="amount-input"
                inputMode="decimal"
                placeholder="0.00"
                value={mode === 'amount' ? amount : shares}
                onChange={(event) =>
                  mode === 'amount'
                    ? setAmount(event.target.value)
                    : setShares(event.target.value)
                }
              />
              <span className="amount-unit">
                {mode === 'amount' ? t('portfolios.unitYuan') : shareUnit}
              </span>
            </div>
            <span className="amount-hint">
              {mode === 'amount'
                ? previewQuantity != null
                  ? `≈ ${previewQuantity.toFixed(2)} ${shareUnit}`
                  : t('portfolios.fillEmpty')
                : t('mobile.tradeEmpty')}
            </span>
          </div>

          <div className="field">
            <label>{t('portfolios.unitPriceLabel')}</label>
            <input
              inputMode="decimal"
              placeholder={price != null ? price.toFixed(2) : '0.00'}
              value={unitPrice}
              onChange={(event) => setUnitPrice(event.target.value)}
            />
            <span className="amount-hint">{t('portfolios.unitPriceHint')}</span>
          </div>

          <div className="capital-strip">
            <span>{t('portfolios.capitalHeading')}</span>
            <b>
              {detail?.capital != null
                ? formatMoney(detail.capital, detail.currency, language)
                : t('portfolios.capitalEmpty')}
            </b>
            {detail?.capital == null ? (
              <button
                type="button"
                className="text-btn"
                onClick={() => openModal({ type: 'editPortfolio', portfolio })}
              >
                {t('portfolios.capitalFill')}
              </button>
            ) : null}
          </div>

          {staged.length ? (
            <div className="staged-box">
              <div className="staged-head">
                <span>{t('portfolios.stageTitle')}</span>
                <span>{t('portfolios.stageCount', { count: staged.length })}</span>
              </div>
              {staged.map((draft, index) => (
                <div className="staged-row" key={draft.key}>
                  <Check size={13} />
                  <strong>{draft.instrument.name}</strong>
                  <span>
                    {draft.side === 'buy' ? t('portfolios.buy') : t('portfolios.sell')}{' '}
                    {draft.mode === 'amount'
                      ? `${draft.amount} ${t('portfolios.unitYuan')}`
                      : `${draft.shares} ${shareUnit}`}
                  </span>
                  <button
                    type="button"
                    className="x"
                    onClick={() =>
                      setStaged((current) => current.filter((_, i) => i !== index))
                    }
                    aria-label={t('portfolios.stageRemove')}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="trade-summary">
            <span className="line">
              {previewQuantity != null && effectivePrice != null
                ? t(
                    unitPrice.trim()
                      ? 'portfolios.estFillCustom'
                      : 'portfolios.estFill',
                    {
                      date,
                      price: effectivePrice.toFixed(2),
                      side: side === 'buy' ? t('portfolios.buy') : t('portfolios.sell'),
                      qty: previewQuantity.toFixed(2),
                      unit: shareUnit,
                    }
                  )
                : t('mobile.tradeEmpty')}
            </span>
            {side === 'buy' && cashCovers != null ? (
              <span className={`line ${cashCovers ? 'ok' : 'warn'}`}>
                {cashCovers ? t('portfolios.cashCovers') : t('portfolios.cashShort')}
              </span>
            ) : null}
            {side === 'sell' && selected ? (
              <span className={`line ${sellExceeds ? 'warn' : 'ok'}`}>
                {sellExceeds
                  ? t('portfolios.sellExceeds', {
                      qty: selected.quantity.toFixed(2),
                      unit: shareUnit,
                    })
                  : t('portfolios.sellAvailable', {
                      qty: selected.quantity.toFixed(2),
                      unit: shareUnit,
                    })}
              </span>
            ) : null}
          </div>
        </div>
      </FullSheet>

      {pickerOpen ? (
        <div className="trade-overlay">
          <Sheet
            title={t('portfolios.colName')}
            subtitle={t('portfolios.pickerSearch')}
            onClose={() => setPickerOpen(false)}
          >
            <div className="picker-search">
              <Search size={15} />
              <input
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                placeholder={t('portfolios.pickerSearch')}
              />
            </div>
            {[
              {
                label: t('portfolios.pickerHeld'),
                options: filterOptions(heldOptions, pickerQuery),
              },
              {
                label: t('portfolios.pickerWatchlist'),
                options: filterOptions(watchOptions, pickerQuery),
              },
              {
                label: t('portfolios.pickerResults'),
                options: filterOptions(searchOptions, pickerQuery),
              },
            ]
              .filter((group) => group.options.length)
              .map((group) => (
                <div className="picker-group" key={group.label}>
                  <span className="picker-group-label">{group.label}</span>
                  {group.options.map((option) => (
                    <button
                      type="button"
                      key={`${group.label}-${option.market}-${option.symbol}`}
                      className="picker-row"
                      onClick={() => pickInstrument(option)}
                    >
                      <span className="who">
                        <strong>{option.name}</strong>
                        <small>
                          {option.symbol} · {t(`market.${option.market}`)}
                        </small>
                      </span>
                      {option.quantity > 0 ? (
                        <span className="qty">
                          {t('portfolios.heldLabel', {
                            qty: option.quantity.toFixed(0),
                            unit:
                              option.asset_type === 'open_end_fund'
                                ? t('portfolios.unitFund')
                                : t('portfolios.unitStock'),
                          })}
                        </span>
                      ) : null}
                      <MarketTag market={option.market} assetType={option.asset_type} />
                    </button>
                  ))}
                </div>
              ))}
            {pickerQuery &&
            !filterOptions(heldOptions, pickerQuery).length &&
            !filterOptions(watchOptions, pickerQuery).length &&
            !filterOptions(searchOptions, pickerQuery).length ? (
              <p className="sheet-note" style={{ padding: '16px 4px' }}>
                {t('portfolios.pickerEmpty')}
              </p>
            ) : null}
          </Sheet>
        </div>
      ) : null}

      {closeGuard ? (
        <div className="trade-overlay">
          <ConfirmDialog
            title={t('portfolios.pendingCloseTitle')}
            body={t('portfolios.pendingCloseBody', { count: staged.length })}
            confirmLabel={t('portfolios.closeAnyway')}
            onClose={() => setCloseGuard(false)}
            onConfirm={() => {
              setCloseGuard(false)
              onClose()
            }}
            danger
          />
        </div>
      ) : null}
    </>
  )
}

function filterOptions(options: PickerInstrument[], query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return options
  return options.filter(
    (option) =>
      option.name.toLowerCase().includes(normalized) ||
      option.symbol.toLowerCase().includes(normalized)
  )
}

function SCOPE_LABEL(scope: PortfolioScope) {
  if (scope === 'cn') return 'market.CN'
  if (scope === 'hk') return 'market.HK'
  if (scope === 'us') return 'market.US'
  if (scope === 'fund_open_end') return 'asset.open_end_fund'
  return 'portfolios.scopeUndecided'
}
