import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api'
import type { NotifyChannel } from '../types'

import { Dialog } from './Dialog'

type ChannelType = 'feishu' | 'aliyun_sms'

const CHANNEL_FIELDS: Record<ChannelType, ReadonlyArray<readonly [string, string]>> = {
  feishu: [
    ['webhook_url', 'settings.webhook'],
    ['secret', 'settings.webhookSecret'],
    ['app_url', 'settings.channelAppUrl'],
  ],
  aliyun_sms: [
    ['access_key_id', 'settings.accessKeyId'],
    ['access_key_secret', 'settings.accessKeySecret'],
    ['sign_name', 'settings.smsSign'],
    ['phone_numbers', 'settings.phoneNumbers'],
    ['template_code', 'settings.channelTemplate'],
  ],
}

interface ChannelDraft {
  id: number | null
  type: ChannelType
  name: string
  config: Record<string, string>
}

function blankDraft(type: ChannelType, label: string): ChannelDraft {
  return { id: null, type, name: label, config: {} }
}

export function ChannelChips({
  channels,
  selected,
  onToggle,
  disabled = false,
  disabledHint,
}: {
  channels: NotifyChannel[]
  selected: number[]
  onToggle: (id: number) => void
  disabled?: boolean
  disabledHint?: string
}) {
  return (
    <>
      {channels.map((channel) => {
        const on = selected.includes(channel.id)
        return (
          <span
            key={channel.id}
            className="chip-wrap"
            data-tip={disabled ? disabledHint : undefined}
          >
            <button
              type="button"
              className={`chip ${on ? 'is-on' : ''} ${disabled ? 'is-disabled' : ''}`}
              aria-pressed={on}
              aria-disabled={disabled || undefined}
              data-testid="channel-chip"
              onClick={disabled ? undefined : () => onToggle(channel.id)}
            >
              {channel.name}
            </button>
          </span>
        )
      })}
    </>
  )
}

export function ChannelManager({
  open,
  channels,
  onClose,
  onChanged,
}: {
  open: boolean
  channels: NotifyChannel[]
  onClose: () => void
  onChanged: (channels: NotifyChannel[]) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<ChannelDraft | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function close() {
    setDraft(null)
    setStatus('')
    setError('')
    onClose()
  }

  async function reload() {
    const payload = await api.channels()
    onChanged(payload.items)
    return payload.items
  }

  function edit(channel: NotifyChannel) {
    setStatus('')
    setError('')
    setDraft({
      id: channel.id,
      type: channel.type === 'aliyun_sms' ? 'aliyun_sms' : 'feishu',
      name: channel.name,
      config: Object.fromEntries(
        Object.entries(channel.config).map(([key, value]) => [key, String(value ?? '')])
      ),
    })
  }

  async function save() {
    if (!draft || busy) return
    setBusy(true)
    setError('')
    try {
      if (draft.id == null) {
        await api.createChannel({
          name: draft.name.trim() || t(`settings.${draft.type}`),
          type: draft.type,
          config: draft.config,
          enabled: true,
        })
      } else {
        await api.updateChannel(draft.id, {
          name: draft.name.trim() || t(`settings.${draft.type}`),
          config: draft.config,
        })
      }
      await reload()
      setDraft(null)
      setStatus(t('settings.channelSaved'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function test(channel: NotifyChannel) {
    setStatus('')
    setError('')
    setBusy(true)
    try {
      await api.testChannel(channel.id)
      setStatus(t('settings.channelTestOk', { name: channel.name }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function remove(channel: NotifyChannel) {
    setStatus('')
    setError('')
    setBusy(true)
    try {
      await api.removeChannel(channel.id)
      await reload()
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : t('common.unknownError')
      setError(
        message === 'channel_in_use'
          ? t('settings.channelInUse')
          : message
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={close}>
      <div className="pf-dialog" data-testid="channel-manager">
        <header className="pf-dialog-head">
          <div>
            <h2>{draft ? t('settings.channelFormTitle') : t('settings.manageChannels')}</h2>
            <p>{draft ? t(`settings.${draft.type}`) : t('settings.manageChannelsHint')}</p>
          </div>
          <button
            type="button"
            className="pf-dialog-close"
            aria-label={t('common.close')}
            onClick={close}
          >
            ✕
          </button>
        </header>

        <div className="pf-dialog-body">
          {error ? <p className="form-error">{error}</p> : null}
          {status ? <p className="form-success">{status}</p> : null}

          {draft ? (
            <>
              <div className="pf-field">
                <label htmlFor="channel-name">{t('settings.channelName')}</label>
                <input
                  id="channel-name"
                  data-testid="channel-name"
                  value={draft.name}
                  onChange={(event) =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                />
              </div>
              {CHANNEL_FIELDS[draft.type].map(([key, labelKey]) => (
                <div className="pf-field" key={key}>
                  <label htmlFor={`channel-${key}`}>{t(labelKey)}</label>
                  <input
                    id={`channel-${key}`}
                    data-testid={`channel-${key}`}
                    value={draft.config[key] ?? ''}
                    autoComplete="off"
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        config: { ...draft.config, [key]: event.target.value },
                      })
                    }
                  />
                </div>
              ))}
            </>
          ) : (
            <>
              {!channels.length ? (
                <p className="overview-placeholder">{t('settings.channelEmpty')}</p>
              ) : null}
              {channels.map((channel) => (
                <div className="setting-row" key={channel.id} data-testid="channel-row">
                  <div className="label">
                    <strong>{channel.name}</strong>
                    <span>
                      {t(channel.type === 'aliyun_sms' ? 'settings.sms' : 'settings.feishu')}
                    </span>
                  </div>
                  <div className="control">
                    <button
                      type="button"
                      className="button button-ghost"
                      disabled={busy}
                      onClick={() => void test(channel)}
                    >
                      {t('settings.channelTest')}
                    </button>
                    <button
                      type="button"
                      className="button button-ghost"
                      onClick={() => edit(channel)}
                    >
                      {t('common.edit')}
                    </button>
                    <button
                      type="button"
                      className="button button-ghost"
                      disabled={busy}
                      onClick={() => void remove(channel)}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>

        <footer className="pf-dialog-foot">
          {draft ? (
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDraft(null)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-primary"
                data-testid="channel-save"
                disabled={busy}
                onClick={() => void save()}
              >
                {t('common.save')}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="button button-ghost"
                data-testid="add-feishu"
                onClick={() => setDraft(blankDraft('feishu', t('settings.feishu')))}
              >
                {t('settings.addFeishu')}
              </button>
              <button
                type="button"
                className="button button-ghost"
                data-testid="add-sms"
                onClick={() => setDraft(blankDraft('aliyun_sms', t('settings.sms')))}
              >
                {t('settings.addSms')}
              </button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  )
}
