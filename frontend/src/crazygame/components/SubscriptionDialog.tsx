import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { api } from '../api'
import { Dialog } from './Dialog'
import { ChannelChips } from './NotifyChannels'
import { SelectMenu } from './SelectMenu'
import type { NotifyChannel, PortfolioSummary } from '../types'

export function SubscriptionDialog({
  open,
  portfolio,
  onClose,
  onSaved,
}: {
  open: boolean
  portfolio: PortfolioSummary | null
  onClose: () => void
  onSaved: (updated: PortfolioSummary) => void
}) {
  const { t } = useTranslation()
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [pushEnabled, setPushEnabled] = useState(false)
  const [channelIds, setChannelIds] = useState<number[]>([])
  const [frequencyDays, setFrequencyDays] = useState(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !portfolio) return
    const subscription = portfolio.subscription
    setPushEnabled(Boolean(subscription?.push_enabled))
    setChannelIds(subscription?.channel_ids ?? [])
    setFrequencyDays(subscription?.frequency_days ?? 1)
    setError('')
    let active = true
    api
      .channels()
      .then((payload) => {
        if (!active) return
        setChannels(payload.items)
        const known = new Set(payload.items.map((item) => item.id))
        setChannelIds((current) => current.filter((id) => known.has(id)))
      })
      .catch(() => {
        if (active) setChannels([])
      })
    return () => {
      active = false
    }
  }, [open, portfolio])

  if (!portfolio) return null

  const selectedUnavailable = channels.some(
    (channel) => channelIds.includes(channel.id) && !channel.enabled
  )
  const frequencyOptions = [
    { value: '1', label: t('subscription.frequency1') },
    { value: '2', label: t('subscription.frequency2') },
    { value: '7', label: t('subscription.frequency7') },
    { value: '30', label: t('subscription.frequency30') },
  ]

  function toggleChannel(id: number) {
    setChannelIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    )
  }

  async function save() {
    if (!portfolio || saving) return
    if (pushEnabled) {
      const enabledSelected = channelIds.some((id) =>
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
      const updated = await api.updatePortfolioSubscription(portfolio.id, {
        push_enabled: pushEnabled,
        channel_ids: channelIds,
        frequency_days: frequencyDays,
      })
      onSaved(updated)
      onClose()
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : t('common.unknownError')
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="pf-dialog subscription-dialog" data-testid="subscription-dialog">
        <header className="pf-dialog-head">
          <div>
            <h2>{t('subscription.title', { name: portfolio.name })}</h2>
            <p>
              {t('subscription.reportTimeValue', {
                time: portfolio.subscription?.report_time ?? '16:30',
              })}
            </p>
          </div>
          <button
            type="button"
            className="pf-dialog-close"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            ✕
          </button>
        </header>

        <div className="pf-dialog-body">
          {error ? <p className="form-error">{error}</p> : null}

          <div className="subscription-row">
            <div className="label">
              <strong>{t('subscription.pushEnabled')}</strong>
              <span>
                {pushEnabled
                  ? t('subscription.pushOnHint')
                  : t('subscription.pushOffHint')}
              </span>
            </div>
            <label className="pf-switch">
              <input
                type="checkbox"
                data-testid="subscription-push-toggle"
                aria-label={t('subscription.pushEnabled')}
                checked={pushEnabled}
                onChange={(event) => setPushEnabled(event.target.checked)}
              />
              <span className="pf-switch-track" />
            </label>
          </div>

          <div className="subscription-block">
            <span className="pf-dialog-label">
              {t('subscription.channels')}
            </span>
            <div className="subscription-channels">
              <span
                className="chip is-on subscription-locked"
                data-testid="subscription-in-app"
              >
                <Lock size={12} aria-hidden="true" />
                {t('common.inAppOnly')}
              </span>
              <ChannelChips
                channels={channels}
                selected={channelIds}
                onToggle={toggleChannel}
                disabled={!pushEnabled}
                disabledHint={t('subscription.enablePushFirst')}
              />
            </div>
            {channels.length === 0 ? (
              <p className="subscription-empty">
                {t('subscription.noChannels')}{' '}
                <Link to="/settings#set-notify" className="link-button">
                  {t('subscription.manageChannels')}
                </Link>
              </p>
            ) : null}
            {selectedUnavailable && pushEnabled ? (
              <p className="form-error">
                {t('subscription.channelUnavailable')}
              </p>
            ) : null}
          </div>

          <div className="pf-field">
            <label htmlFor="subscription-frequency">
              {t('subscription.frequency')}
            </label>
            <SelectMenu
              id="subscription-frequency"
              testId="subscription-frequency"
              value={String(frequencyDays)}
              options={frequencyOptions}
              onChange={(next) => setFrequencyDays(Number(next))}
              disabled={!pushEnabled}
            />
          </div>
        </div>

        <footer className="pf-dialog-foot">
          <div className="pf-dialog-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={onClose}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button button-primary"
              data-testid="subscription-save"
              disabled={saving}
              onClick={() => void save()}
            >
              {t('common.save')}
            </button>
          </div>
        </footer>
      </div>
    </Dialog>
  )
}
