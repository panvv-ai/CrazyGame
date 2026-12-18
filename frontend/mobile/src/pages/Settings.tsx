import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import { changeLanguage } from '../../../src/crazygame/i18n'
import type { AppSettings } from '../../../src/crazygame/types'
import { PageHeader, Segmented } from '../components/ui'
import { useMobile } from '../context'

export function Settings({
  onBack,
  onOpenAI,
  onOpenNews,
}: {
  onBack: () => void
  onOpenAI: () => void
  onOpenNews: () => void
}) {
  const { t, i18n } = useTranslation()
  const { settings, setSettings, openModal } = useMobile()
  const [local, setLocal] = useState<AppSettings | null>(settings)

  useEffect(() => {
    let active = true
    api
      .settings()
      .then((payload) => {
        if (!active) return
        setLocal(payload)
        setSettings(payload)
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
            <button type="button" className="set-row set-link" onClick={onOpenAI}>
              <div className="label">
                <strong>{t('settings.ai')}</strong>
                <span>
                  {local?.ai.api_key
                    ? t('mobile.aiConfigured')
                    : t('mobile.aiNotConfigured')}
                </span>
              </div>
              <div className="control">
                <ChevronRight size={16} />
              </div>
            </button>
            <button type="button" className="set-row set-link" onClick={onOpenNews}>
              <div className="label">
                <strong>{t('settings.newsIntel')}</strong>
                <span>
                  {!local?.news || local.news.enabled
                    ? local?.news?.provider &&
                      local.news.provider !== 'eastmoney' &&
                      local.news.api_key
                      ? t('mobile.news.enhancedSummary', {
                          provider:
                            local.news.provider === 'bocha'
                              ? t('settings.providerBocha')
                              : t('settings.providerTavily'),
                        })
                      : t('mobile.news.freeSummary')
                    : t('mobile.news.disabledSummary')}
                </span>
              </div>
              <div className="control">
                <ChevronRight size={16} />
              </div>
            </button>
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
