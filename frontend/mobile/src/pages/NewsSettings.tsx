import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import type { AppSettings, NewsSettings } from '../../../src/crazygame/types'
import { Chip, PageHeader, Switch } from '../components/ui'
import { useMobile } from '../context'

const DEFAULT_NEWS: NewsSettings = {
  enabled: true,
  provider: 'eastmoney',
  api_key: '',
}

export function NewsSettingsPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const { settings, setSettings, notify, bump } = useMobile()
  const [local, setLocal] = useState<AppSettings | null>(settings)
  const [news, setNews] = useState<NewsSettings>(settings?.news ?? DEFAULT_NEWS)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(
    null
  )
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .settings()
      .then((payload) => {
        if (!active) return
        setLocal(payload)
        setSettings(payload)
        setNews({
          enabled: payload.news?.enabled ?? true,
          provider: payload.news?.provider ?? 'eastmoney',
          api_key: payload.news?.api_key ?? '',
        })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [setSettings])

  async function saveNews() {
    if (!local || busy) return
    setBusy(true)
    setError('')
    try {
      const updated = await api.updateSettings({ ...local, news })
      setLocal(updated)
      setSettings(updated)
      setNews(updated.news)
      notify(t('settings.saved'))
      bump()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  async function testFeed() {
    if (testing) return
    setTesting(true)
    setTestResult(null)
    setError('')
    try {
      const result = await api.testNewsProvider(news)
      setTestResult({
        ok: result.ok,
        text: result.ok
          ? t('mobile.news.testOk', { count: result.count })
          : t('mobile.news.testFail'),
      })
    } catch {
      setTestResult({ ok: false, text: t('mobile.news.testFail') })
    } finally {
      setTesting(false)
    }
  }

  const providerName =
    news.provider === 'bocha'
      ? t('settings.providerBocha')
      : news.provider === 'tavily'
        ? t('settings.providerTavily')
        : t('settings.providerEastmoney')

  return (
    <>
      <PageHeader
        title={t('settings.newsIntel')}
        subtitle={t('mobile.news.subtitle')}
        back
        onBack={onBack}
        disclaimer={false}
      />
      <div className="page settings-page">
        {error ? <p className="form-error">{error}</p> : null}

        <div className="set-group">
          <div className="set-card">
            <div className="set-row">
              <div className="label">
                <strong>{t('mobile.news.enableTitle')}</strong>
                <span>{t('mobile.news.enableHint')}</span>
              </div>
              <div className="control">
                <Switch
                  checked={news.enabled}
                  onChange={(enabled) => {
                    setNews({ ...news, enabled })
                    setTestResult(null)
                  }}
                  ariaLabel={t('mobile.news.enableTitle')}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="set-group">
          <p className="set-group-title">{t('mobile.news.providerLabel')}</p>
          <div className="set-card">
            <div className="set-body">
              <div className="field">
                <span className="field-label">{t('mobile.news.providerHint')}</span>
                <div className="chip-row" style={{ marginTop: 4 }}>
                  <Chip
                    active={news.provider === 'eastmoney'}
                    disabled={!news.enabled}
                    onClick={() => {
                      setNews({ ...news, provider: 'eastmoney' })
                      setTestResult(null)
                    }}
                  >
                    {t('mobile.news.providerEastmoneyShort')}
                  </Chip>
                  <Chip
                    active={news.provider === 'bocha'}
                    disabled={!news.enabled}
                    onClick={() => {
                      setNews({ ...news, provider: 'bocha' })
                      setTestResult(null)
                    }}
                  >
                    {t('settings.providerBocha')}
                  </Chip>
                  <Chip
                    active={news.provider === 'tavily'}
                    disabled={!news.enabled}
                    onClick={() => {
                      setNews({ ...news, provider: 'tavily' })
                      setTestResult(null)
                    }}
                  >
                    {t('settings.providerTavily')}
                  </Chip>
                </div>
              </div>

              {news.provider !== 'eastmoney' ? (
                <>
                  <div className="field">
                    <label>{t('settings.newsApiKey')}</label>
                    <input
                      type="password"
                      disabled={!news.enabled}
                      value={news.api_key}
                      placeholder={t('mobile.news.apiKeyPlaceholder', {
                        provider: providerName,
                      })}
                      onChange={(event) => {
                        setNews({ ...news, api_key: event.target.value })
                        setTestResult(null)
                      }}
                    />
                  </div>
                  <div className="promise-note">
                    {news.provider === 'bocha'
                      ? t('mobile.news.keyHintBocha')
                      : t('mobile.news.keyHintTavily')}
                  </div>
                </>
              ) : (
                <div className="promise-note">{t('mobile.news.freeNote')}</div>
              )}

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!news.enabled || busy || testing}
                  onClick={() => void testFeed()}
                >
                  {testing ? t('mobile.news.testing') : t('mobile.news.testAction')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || testing}
                  onClick={() => void saveNews()}
                >
                  {t('common.save')}
                </button>
              </div>

              {testResult ? (
                <p className={testResult.ok ? 'form-success' : 'form-error'}>
                  {testResult.text}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
