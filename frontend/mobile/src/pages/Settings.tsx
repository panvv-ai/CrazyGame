import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import { changeLanguage } from '../../../src/crazygame/i18n'
import type { AISettings, AppSettings } from '../../../src/crazygame/types'
import { PageHeader, Segmented } from '../components/ui'
import { useMobile } from '../context'

export function Settings({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation()
  const { settings, setSettings, notify, bump, openModal } = useMobile()
  const [local, setLocal] = useState<AppSettings | null>(settings)
  const [ai, setAi] = useState<AISettings>({
    base_url: '',
    api_key: '',
    model: '',
    vision_model: '',
  })
  const [capability, setCapability] = useState<{ ok: boolean; text: string } | null>(
    null
  )
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .settings()
      .then((payload) => {
        if (!active) return
        setLocal(payload)
        setSettings(payload)
        setAi(payload.ai)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [setSettings])

  async function switchLanguage(next: 'zh-CN' | 'en-US') {
    await changeLanguage(next)
    if (!local) return
    const updated = { ...local, language: next }
    setLocal(updated)
    setSettings(updated)
    try {
      await api.updateSettings(updated)
    } catch {
      // The visible language already switched locally.
    }
  }

  async function saveAI() {
    if (!local || busy) return
    setBusy(true)
    setError('')
    try {
      const updated = await api.updateSettings({ ...local, ai })
      setLocal(updated)
      setSettings(updated)
      notify(t('settings.saved'))
      bump()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function testCapabilities() {
    if (testing) return
    setTesting(true)
    setCapability(null)
    setError('')
    let timer = 0
    try {
      const result = await Promise.race([
        api.testAICapabilities(ai),
        new Promise<never>((_resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error('timeout')), 20_000)
        }),
      ])
      setCapability({
        ok: result.ok,
        text: result.ok ? t('mobile.aiTestOk') : t('mobile.aiTestFail'),
      })
    } catch {
      setCapability({ ok: false, text: t('mobile.aiTestFail') })
    } finally {
      window.clearTimeout(timer)
      setTesting(false)
    }
  }

  return (
    <>
      <PageHeader
        title={t('nav.settings')}
        subtitle={t('mobile.settingsSubtitle')}
        back
        onBack={onBack}
        disclaimer={false}
      />
      <div className="page settings-page">
        {error ? <p className="form-error">{error}</p> : null}

        <div className="set-group">
          <p className="set-group-title">{t('mobile.languageDisplay')}</p>
          <div className="set-card">
            <div className="set-row">
              <div className="label">
                <strong>{t('settings.language')}</strong>
                <span>{t('settings.languageHint')}</span>
              </div>
              <div className="control">
                <Segmented
                  compact
                  value={i18n.language === 'en-US' ? 'en-US' : 'zh-CN'}
                  onChange={(next) => void switchLanguage(next)}
                  options={[
                    { value: 'zh-CN', label: t('settings.chinese') },
                    { value: 'en-US', label: t('settings.english') },
                  ]}
                  ariaLabel={t('settings.language')}
                />
              </div>
            </div>
            <div className="set-row">
              <div className="label">
                <strong>{t('settings.theme')}</strong>
                <span>{t('mobile.themeHint')}</span>
              </div>
              <div className="control">
                <span className="tag soft">{t('settings.themeDark')}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="set-group">
          <p className="set-group-title">{t('settings.ai')}</p>
          <div className="set-card">
            <div className="set-body">
              <div className="field">
                <label>{t('settings.baseUrl')}</label>
                <input
                  value={ai.base_url}
                  onChange={(event) => setAi({ ...ai, base_url: event.target.value })}
                />
              </div>
              <div className="field">
                <label>{t('settings.model')}</label>
                <input
                  value={ai.model}
                  onChange={(event) => setAi({ ...ai, model: event.target.value })}
                />
              </div>
              <div className="field">
                <label>{t('settings.apiKey')}</label>
                <input
                  type="password"
                  value={ai.api_key}
                  onChange={(event) => setAi({ ...ai, api_key: event.target.value })}
                />
              </div>
              <div className="field">
                <label>{t('settings.visionModel')}</label>
                <input
                  value={ai.vision_model}
                  onChange={(event) =>
                    setAi({ ...ai, vision_model: event.target.value })
                  }
                />
              </div>
              <div className="promise-note">{t('settings.llmPromise')}</div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || testing}
                  onClick={() => void testCapabilities()}
                >
                  {testing ? t('mobile.aiTesting') : t('mobile.testAi')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || testing}
                  onClick={() => void saveAI()}
                >
                  {t('common.save')}
                </button>
              </div>
              {capability ? (
                <p className={capability.ok ? 'form-success' : 'form-error'}>
                  {capability.text}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="set-group">
          <p className="set-group-title">{t('settings.notifyTitle')}</p>
          <div className="set-card">
            <div className="set-row">
              <div className="label">
                <strong>{t('settings.channelLabel')}</strong>
                <span>{t('settings.channelHint')}</span>
              </div>
              <div className="control">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openModal({ type: 'channels' })}
                >
                  {t('settings.manageChannels')}
                </button>
              </div>
            </div>
            <div className="set-note">{t('settings.notifyFootnote')}</div>
          </div>
        </div>
      </div>
    </>
  )
}
