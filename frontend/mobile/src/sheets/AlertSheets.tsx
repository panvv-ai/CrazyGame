import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Lock, Pencil, Trash2 } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { nativeBridge } from '../../../src/crazygame/native'
import type {
  AlertRule,
  NotifyChannel,
  WatchlistItem,
} from '../../../src/crazygame/types'
import { Chip, ConfirmDialog, MarketTag, Segmented, Sheet } from '../components/ui'
import { useMobile } from '../context'

type Frequency = 'once' | 'daily' | '30m' | '1h' | '6h' | 'custom'

const FREQUENCY_MINUTES: Record<Exclude<Frequency, 'custom' | 'once'>, number> = {
  daily: 1440,
  '30m': 30,
  '1h': 60,
  '6h': 360,
}

function ruleFrequency(rule: AlertRule): Frequency {
  if (rule.once) return 'once'
  if (rule.once_per_day) return 'daily'
  if (rule.cooldown_minutes === 30) return '30m'
  if (rule.cooldown_minutes === 60) return '1h'
  if (rule.cooldown_minutes === 360) return '6h'
  return 'custom'
}

export function AlertFormSheet({
  rule,
  presetInstrumentId,
  onClose,
  onSaved,
}: {
  rule?: AlertRule
  presetInstrumentId?: number
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { notify } = useMobile()
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [localChannel, setLocalChannel] = useState<NotifyChannel | null>(null)
  const [instrumentId, setInstrumentId] = useState<number | ''>(
    rule?.instrument_id ?? presetInstrumentId ?? ''
  )
  const [metric, setMetric] = useState<'price' | 'change_pct'>(rule?.metric ?? 'price')
  const [direction, setDirection] = useState<'above' | 'below'>(
    rule?.direction ?? 'above'
  )
  const [threshold, setThreshold] = useState(rule ? String(rule.threshold) : '')
  const [frequency, setFrequency] = useState<Frequency>(
    rule ? ruleFrequency(rule) : 'daily'
  )
  const [channelIds, setChannelIds] = useState<number[]>(rule?.channel_ids ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api.watchlistQuotes(), api.channels()])
      .then(([watchlistPayload, channelPayload]) => {
        if (!active) return
        const items = watchlistPayload.items
        setWatchlist(items)
        setInstrumentId((current) =>
          current === '' && items[0] ? items[0].instrument_id : current
        )
        const remote = channelPayload.items.filter((item) => item.type !== 'local')
        const local = channelPayload.items.find((item) => item.type === 'local') ?? null
        setChannels(remote)
        setLocalChannel(local)
        const known = new Set([
          ...remote.map((item) => item.id),
          ...(local ? [local.id] : []),
        ])
        setChannelIds((current) => {
          const filtered = current.filter((id) => known.has(id))
          if (!rule && local && !filtered.includes(local.id)) {
            return [...filtered, local.id]
          }
          return filtered
        })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const selectedUnavailable = channels.some(
    (channel) => channelIds.includes(channel.id) && !channel.enabled
  )

  function toggleChannel(id: number, requestPermission = false) {
    const next = channelIds.includes(id)
      ? channelIds.filter((item) => item !== id)
      : [...channelIds, id]
    setChannelIds(next)
    if (requestPermission && next.includes(id)) {
      nativeBridge()?.requestNotificationPermission()
    }
  }

  function frequencyPayload() {
    if (frequency === 'once') {
      return {
        once: true,
        once_per_day: false,
        cooldown_minutes: 0,
      }
    }
    if (frequency === 'custom' && rule) {
      return {
        once: false,
        once_per_day: rule.once_per_day,
        cooldown_minutes: rule.cooldown_minutes,
      }
    }
    const preset = frequency === 'custom' ? 'daily' : frequency
    return {
      once: false,
      once_per_day: preset === 'daily',
      cooldown_minutes: FREQUENCY_MINUTES[preset],
    }
  }

  async function save() {
    if (instrumentId === '' || !threshold) {
      setError(t('common.required'))
      return
    }
    if (selectedUnavailable) {
      setError(t('subscription.channelUnavailable'))
      return
    }
    setSaving(true)
    setError('')
    try {
      if (localChannel && channelIds.includes(localChannel.id)) {
        nativeBridge()?.requestNotificationPermission()
      }
      if (rule) {
        await api.updateAlert(rule.id, {
          metric,
          direction,
          threshold: Number(threshold),
          channel_ids: channelIds,
          ...frequencyPayload(),
        })
      } else {
        await api.createAlert({
          instrument_id: Number(instrumentId),
          name: '',
          metric,
          direction,
          threshold: Number(threshold),
          channel_ids: channelIds,
          market_hours_only: true,
          ...frequencyPayload(),
        })
      }
      onSaved()
      onClose()
      notify(rule ? t('alerts.updated') : t('alerts.saved'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={rule ? t('alerts.edit') : t('alerts.create')}
      subtitle={rule ? rule.instrument_name || rule.name : t('alerts.createHint')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      {error ? <p className="form-error">{error}</p> : null}
      <div className="form-section">
        {rule ? (
          <div className="trade-pick">
            <span className="who">
              <strong>{rule.instrument_name || rule.name}</strong>
              <small>
                {rule.symbol} · {t(`market.${rule.market}`)}
              </small>
            </span>
            <MarketTag market={rule.market} assetType={rule.asset_type} />
          </div>
        ) : (
          <div className="field">
            <label>{t('alerts.instrument')}</label>
            <div className="select-wrap">
              <select
                className="input"
                value={instrumentId}
                onChange={(event) => setInstrumentId(Number(event.target.value))}
              >
                {watchlist.map((item) => (
                  <option value={item.instrument_id} key={item.instrument_id}>
                    {item.name} · {item.symbol}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} />
            </div>
          </div>
        )}
        <div className="field">
          <span className="field-label">{t('alerts.metric')}</span>
          <Segmented
            accent
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'price', label: t('alerts.metricPrice') },
              { value: 'change_pct', label: t('alerts.metricChange') },
            ]}
            ariaLabel={t('alerts.metric')}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('alerts.direction')}</span>
          <Segmented
            accent
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'above', label: t('alerts.above') },
              { value: 'below', label: t('alerts.below') },
            ]}
            ariaLabel={t('alerts.direction')}
          />
        </div>
        <div className="field">
          <label>{t('alerts.threshold')}</label>
          <input
            inputMode="decimal"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            placeholder="0.00"
          />
        </div>
        <div className="field">
          <label>{t('alerts.frequency')}</label>
          <div className="select-wrap">
            <select
              className="input"
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as Frequency)}
            >
              <option value="once">{t('alerts.frequencyOnce')}</option>
              <option value="daily">{t('alerts.frequencyDaily')}</option>
              <option value="30m">{t('alerts.frequency30m')}</option>
              <option value="1h">{t('alerts.frequency1h')}</option>
              <option value="6h">{t('alerts.frequency6h')}</option>
              {rule && frequency === 'custom' ? (
                <option value="custom">
                  {t('alerts.frequencyCustom', { count: rule.cooldown_minutes })}
                </option>
              ) : null}
            </select>
            <ChevronDown size={15} />
          </div>
        </div>
        <div className="field">
          <span className="field-label">{t('alerts.channels')}</span>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            <span className="chip locked">
              <Lock size={12} />
              {t('common.inAppOnly')}
            </span>
            {localChannel ? (
              <Chip
                active={channelIds.includes(localChannel.id)}
                disabled={!localChannel.enabled}
                onClick={() => toggleChannel(localChannel.id, true)}
              >
                {t('common.localNotification')}
              </Chip>
            ) : null}
            {channels.map((channel) => (
              <Chip
                key={channel.id}
                active={channelIds.includes(channel.id)}
                disabled={!channel.enabled}
                onClick={() => toggleChannel(channel.id)}
              >
                {channel.name}
              </Chip>
            ))}
          </div>
          {!channels.length ? (
            <p className="hint">{t('alerts.noChannels')}</p>
          ) : null}
        </div>
      </div>
    </Sheet>
  )
}

export function RuleMenuSheet({
  rule,
  onClose,
  onSaved,
}: {
  rule: AlertRule
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { openModal, notify } = useMobile()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function remove() {
    if (busy) return
    setBusy(true)
    try {
      await api.removeAlert(rule.id)
      onSaved()
      onClose()
      notify(t('mobile.deleted'))
    } catch {
      notify(t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet
      title={rule.instrument_name || rule.name}
      subtitle={`${rule.metric === 'price' ? t('alerts.metricPrice') : t('alerts.metricChange')} ${
        rule.direction === 'above' ? t('alerts.above') : t('alerts.below')
      } ${rule.threshold}`}
      onClose={onClose}
    >
      <div className="list">
        <button
          type="button"
          className="list-row"
          onClick={() => openModal({ type: 'alertForm', rule })}
        >
          <span className="row-main">
            <span className="row-title">{t('alerts.edit')}</span>
            <span className="row-sub">{t('alerts.frequency')}</span>
          </span>
          <Pencil size={16} className="chev" />
        </button>
        <button
          type="button"
          className="list-row"
          onClick={() => setConfirming(true)}
          disabled={busy}
        >
          <span className="row-main">
            <span className="row-title" style={{ color: 'var(--rose)' }}>
              {t('common.delete')}
            </span>
            <span className="row-sub">{t('alerts.deleteConfirm')}</span>
          </span>
          <Trash2 size={16} className="chev" />
        </button>
      </div>
    </Sheet>
    {confirming ? (
      <ConfirmDialog
        title={t('common.delete')}
        body={t('alerts.deleteConfirm')}
        confirmLabel={t('alerts.deleteConfirmLabel')}
        danger
        onClose={() => setConfirming(false)}
        onConfirm={() => void remove()}
      />
    ) : null}
    </>
  )
}
