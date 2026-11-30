import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Lock } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import { nativeBridge } from '../../../src/crazygame/native'
import type { NotifyChannel, PortfolioSummary } from '../../../src/crazygame/types'
import { Chip, Sheet, Switch } from '../components/ui'
import { useMobile } from '../context'

export function SubscriptionSheet({
  portfolio,
  onClose,
  onSaved,
}: {
  portfolio: PortfolioSummary
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { notify } = useMobile()
  const subscription = portfolio.subscription
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [localChannel, setLocalChannel] = useState<NotifyChannel | null>(null)
  const [push, setPush] = useState(Boolean(subscription?.push_enabled))
  const [channelIds, setChannelIds] = useState<number[]>(subscription?.channel_ids ?? [])
  const [frequency, setFrequency] = useState(String(subscription?.frequency_days ?? 1))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .channels()
      .then((payload) => {
        if (!active) return
        const remote = payload.items.filter((item) => item.type !== 'local')
        const local = payload.items.find((item) => item.type === 'local') ?? null
        setChannels(remote)
        setLocalChannel(local)
        const known = new Set([
          ...remote.map((item) => item.id),
          ...(local ? [local.id] : []),
        ])
        setChannelIds((current) => current.filter((id) => known.has(id)))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  const selectedUnavailable = channels.some(
    (channel) => channelIds.includes(channel.id) && !channel.enabled
  )

  function toggleChannel(id: number) {
    const next = channelIds.includes(id)
      ? channelIds.filter((item) => item !== id)
      : [...channelIds, id]
    setChannelIds(next)
    if (localChannel && id === localChannel.id && next.includes(id)) {
      nativeBridge()?.requestNotificationPermission()
    }
  }

  function togglePush(next: boolean) {
    setPush(next)
    if (next && !channelIds.length && localChannel) {
      setChannelIds([localChannel.id])
      nativeBridge()?.requestNotificationPermission()
    }
  }

  async function save() {
    if (saving) return
    if (push) {
      const enabledSelected =
        Boolean(
          localChannel &&
            localChannel.enabled &&
            channelIds.includes(localChannel.id)
        ) ||
        channelIds.some((id) =>
          channels.some((channel) => channel.id === id && channel.enabled)
        )
      if (!enabledSelected) {
        setError(t('subscription.pushRequired'))
        return
      }
      if (selectedUnavailable) {
        setError(t('subscription.channelUnavailable'))
        return
      }
    }
    setSaving(true)
    setError('')
    try {
      if (push && localChannel && channelIds.includes(localChannel.id)) {
        nativeBridge()?.requestNotificationPermission()
      }
      await api.updatePortfolioSubscription(portfolio.id, {
        push_enabled: push,
        channel_ids: channelIds,
        frequency_days: Number(frequency),
      })
      onSaved()
      onClose()
      notify(t('mobile.saved'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={t('subscription.title', { name: portfolio.name })}
      subtitle={t('subscription.reportTimeValue', {
        time: subscription?.report_time ?? '16:30',
      })}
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
        <div className="set-row" style={{ padding: 0 }}>
          <div className="label">
            <strong>{t('subscription.pushEnabled')}</strong>
            <span>
              {push ? t('subscription.pushOnHint') : t('subscription.pushOffHint')}
            </span>
          </div>
          <Switch
            checked={push}
            onChange={togglePush}
            ariaLabel={t('subscription.pushEnabled')}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('subscription.channels')}</span>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            <span className="chip locked">
              <Lock size={12} />
              {t('common.inAppOnly')}
            </span>
            {localChannel ? (
              <Chip
                active={channelIds.includes(localChannel.id)}
                disabled={!push || !localChannel.enabled}
                onClick={() => toggleChannel(localChannel.id)}
              >
                {t('common.localNotification')}
              </Chip>
            ) : null}
            {channels.map((channel) => (
              <Chip
                key={channel.id}
                active={channelIds.includes(channel.id)}
                disabled={!push || !channel.enabled}
                onClick={() => toggleChannel(channel.id)}
              >
                {channel.name}
              </Chip>
            ))}
          </div>
          <p className="hint">{t('mobile.inAppAlways')}</p>
        </div>
        <div className="field">
          <label>{t('subscription.frequency')}</label>
          <div className="select-wrap">
            <select
              className="input"
              value={frequency}
              disabled={!push}
              onChange={(event) => setFrequency(event.target.value)}
            >
              <option value="0">{t('subscription.frequencyOnce')}</option>
              <option value="1">{t('subscription.frequency1')}</option>
              <option value="2">{t('subscription.frequency2')}</option>
              <option value="7">{t('subscription.frequency7')}</option>
              <option value="30">{t('subscription.frequency30')}</option>
            </select>
            <ChevronDown size={15} />
          </div>
        </div>
        <p className="sheet-note">{t('subscription.pushRequired')}</p>
      </div>
    </Sheet>
  )
}
