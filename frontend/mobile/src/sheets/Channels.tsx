import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import type { NotifyChannel } from '../../../src/crazygame/types'
import { ConfirmDialog, Sheet } from '../components/ui'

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

export function ChannelManagerSheet({
  open,
  channels,
  onClose,
  onChanged,
  notify,
}: {
  open: boolean
  channels: NotifyChannel[]
  onClose: () => void
  onChanged: (channels: NotifyChannel[]) => void
  notify: (message: string) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<ChannelDraft | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<NotifyChannel | null>(null)

  if (!open) return null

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
      notify(t('settings.channelSaved'))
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
      notify(t('settings.channelTestOk', { name: channel.name }))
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
      notify(t('settings.channelDeleted'))
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t('common.unknownError')
      setError(message === 'channel_in_use' ? t('settings.channelInUse') : message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={draft ? t('settings.channelFormTitle') : t('settings.manageChannels')}
      subtitle={
        draft ? t(`settings.${draft.type}`) : t('settings.manageChannelsHint')
      }
      onClose={() => {
        setDraft(null)
        setStatus('')
        setError('')
        onClose()
      }}
      footer={
        draft ? (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDraft(null)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void save()}
            >
              {t('common.save')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDraft(blankDraft('feishu', t('settings.feishu')))}
            >
              {t('settings.addFeishu')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDraft(blankDraft('aliyun_sms', t('settings.sms')))}
            >
              {t('settings.addSms')}
            </button>
          </>
        )
      }
    >
      {error ? <p className="form-error">{error}</p> : null}
      {status ? <p className="form-success">{status}</p> : null}
      {draft ? (
        <div className="form-section">
          <div className="field">
            <label>{t('settings.channelName')}</label>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          {CHANNEL_FIELDS[draft.type].map(([key, labelKey]) => (
            <div className="field" key={key}>
              <label>{t(labelKey)}</label>
              <input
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
        </div>
      ) : (
        <>
          {!channels.length ? (
            <p className="section-note">{t('settings.channelEmpty')}</p>
          ) : null}
          <div className="list">
            {channels.map((channel) => (
              <div className="sub-row" key={channel.id}>
                <span className="main">
                  <strong>{channel.name}</strong>
                  <small>
                    {t(channel.type === 'aliyun_sms' ? 'settings.sms' : 'settings.feishu')}
                  </small>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void test(channel)}
                >
                  {t('settings.channelTest')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => edit(channel)}
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--rose)' }}
                  disabled={busy}
                  onClick={() => setPendingDelete(channel)}
                >
                  {t('common.delete')}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {pendingDelete ? (
        <ConfirmDialog
          title={t('common.delete')}
          body={t('settings.deleteChannelConfirm')}
          confirmLabel={t('common.delete')}
          danger
          onClose={() => setPendingDelete(null)}
          onConfirm={() => {
            const channel = pendingDelete
            setPendingDelete(null)
            void remove(channel)
          }}
        />
      ) : null}
    </Sheet>
  )
}
