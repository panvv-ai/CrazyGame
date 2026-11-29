import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import type { AISettings, AppSettings } from '../../../src/crazygame/types'
import { PageHeader } from '../components/ui'
import { useMobile } from '../context'

export function AISettingsPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const { settings, setSettings, notify, bump } = useMobile()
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
        title={t('settings.ai')}
        subtitle={t('mobile.aiSubtitle')}
        back
        onBack={onBack}
        disclaimer={false}
      />
      <div className="page settings-page">
        {error ? <p className="form-error">{error}</p> : null}

        <div className="set-group">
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
      </div>
    </>
  )
}
