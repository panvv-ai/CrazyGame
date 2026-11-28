import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Menu } from 'lucide-react'

import { api } from '../api'
import { changeLanguage } from '../i18n'
import { ChannelChips, ChannelManager } from '../components/NotifyChannels'
import { PageHeader } from '../components/ui'
import type { AISettings, AppSettings, NotifyChannel } from '../types'

const NAV_KEY = 'crazygame.settings.nav'

const SECTIONS = [
  { id: 'set-language', key: 'settings.language' },
  { id: 'set-llm', key: 'settings.ai' },
  { id: 'set-notify', key: 'settings.notifyTitle' },
  { id: 'set-about', key: 'settings.aboutTitle' },
  { id: 'set-privacy', key: 'settings.privacyTitle' },
]

export function SettingsPage() {
  const { t, i18n } = useTranslation()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [ai, setAi] = useState<AISettings>({
    base_url: '',
    api_key: '',
    model: '',
    vision_model: '',
  })
  const [version, setVersion] = useState<{ version: string; build_date: string } | null>(
    null
  )
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage.getItem(NAV_KEY) === 'collapsed'
  )
  const [capability, setCapability] = useState<string>('')
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [channelDialogOpen, setChannelDialogOpen] = useState(false)

  useEffect(() => {
    let active = true
    api
      .settings()
      .then((payload) => {
        if (!active) return
        setSettings(payload)
        setAi(payload.ai)
      })
      .catch(() => undefined)
    api
      .version()
      .then((payload) => {
        if (active) setVersion(payload)
      })
      .catch(() => undefined)
    api
      .channels()
      .then((payload) => {
        if (active) setChannels(payload.items)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  function toggleNav() {
    const next = !collapsed
    setCollapsed(next)
    window.localStorage.setItem(NAV_KEY, next ? 'collapsed' : 'open')
  }

  async function switchLanguage(next: 'zh-CN' | 'en-US') {
    await changeLanguage(next)
    if (!settings) return
    const payload = { ...settings, language: next }
    setSettings(payload)
    try {
      await api.updateSettings(payload)
    } catch {
      // The visible language already switched locally.
    }
  }

  async function saveAI() {
    if (!settings) return
    const payload = { ...settings, ai }
    try {
      const updated = await api.updateSettings(payload)
      setSettings(updated)
      setAi(updated.ai)
    } catch {
      // Keep the typed values so nothing is lost.
    }
  }

  async function setDailyReport(enabled: boolean) {
    if (!settings) return
    const previous = settings
    setSettings({ ...settings, daily_review_enabled: enabled })
    try {
      const updated = await api.updateSettings({
        ...settings,
        daily_review_enabled: enabled,
      })
      setSettings(updated)
    } catch {
      setSettings(previous)
    }
  }

  async function saveChannels(nextIds: number[], inApp: boolean) {
    if (!settings) return
    const previous = settings
    const optimistic: AppSettings = {
      ...settings,
      daily_review_channel_ids: nextIds,
      daily_review_in_app: inApp,
    }
    setSettings(optimistic)
    try {
      const updated = await api.updateSettings(optimistic)
      setSettings(updated)
    } catch {
      setSettings(previous)
    }
  }

  function toggleChannel(id: number) {
    if (!settings) return
    const current = settings.daily_review_channel_ids
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]
    void saveChannels(next, settings.daily_review_in_app)
  }

  function toggleInApp() {
    if (!settings) return
    void saveChannels(
      settings.daily_review_channel_ids,
      !settings.daily_review_in_app
    )
  }

  function handleChannelsChanged(next: NotifyChannel[]) {
    setChannels(next)
    if (!settings) return
    const known = new Set(next.map((item) => item.id))
    const kept = settings.daily_review_channel_ids.filter((id) => known.has(id))
    if (kept.length !== settings.daily_review_channel_ids.length) {
      void saveChannels(kept, settings.daily_review_in_app)
    }
  }

  async function testCapabilities() {
    try {
      const result = await api.testAICapabilities(ai)
      setCapability(result.ok ? t('settings.connected') : t('settings.connectionIssue'))
    } catch {
      setCapability(t('settings.connectionIssue'))
    }
  }

  return (
    <>
      <PageHeader title={t('settings.title')} />

      <div className={`settings-layout ${collapsed ? 'is-collapsed' : ''}`}>
        <nav className="settings-nav" aria-label={t('settings.navLabel')}>
          <button
            type="button"
            className="nav-toggle"
            data-testid="settings-nav-toggle"
            aria-expanded={!collapsed}
            aria-label={t('settings.navLabel')}
            onClick={toggleNav}
          >
            <Menu size={15} />
            <span className="label">{t('settings.navLabel')}</span>
            <ChevronLeft className="chev" size={14} />
          </button>
          <div className="settings-links">
            {SECTIONS.map((section) => (
              <a key={section.id} href={`#${section.id}`}>
                {t(section.key)}
              </a>
            ))}
          </div>
        </nav>

        <div className="settings-body">
          <section className="glass-panel pf-card" id="set-language">
            <header className="overview-card-head">
              <div>
                <h2>{t('settings.language')}</h2>
                <p>{t('settings.languageHint')}</p>
              </div>
            </header>
            <div className="segmented" role="group">
              <button
                type="button"
                data-testid="lang-zh"
                className={i18n.language === 'zh-CN' ? 'is-on' : ''}
                onClick={() => void switchLanguage('zh-CN')}
              >
                {t('settings.chinese')}
              </button>
              <button
                type="button"
                data-testid="lang-en"
                className={i18n.language === 'en-US' ? 'is-on' : ''}
                onClick={() => void switchLanguage('en-US')}
              >
                {t('settings.english')}
              </button>
            </div>
            <div className="pf-field">
              <label>{t('settings.theme')}</label>
              <span className="chip is-on">{t('settings.themeDark')}</span>
            </div>
          </section>

          <section className="glass-panel pf-card" id="set-llm">
            <header className="overview-card-head">
              <div>
                <h2>{t('settings.ai')}</h2>
                <p>{t('settings.model')}</p>
              </div>
            </header>
            <div className="field-grid">
              <div className="pf-field">
                <label htmlFor="llm-base">{t('settings.baseUrl')}</label>
                <input
                  id="llm-base"
                  value={ai.base_url}
                  onChange={(event) => setAi({ ...ai, base_url: event.target.value })}
                />
              </div>
              <div className="pf-field">
                <label htmlFor="llm-model">{t('settings.model')}</label>
                <input
                  id="llm-model"
                  value={ai.model}
                  onChange={(event) => setAi({ ...ai, model: event.target.value })}
                />
              </div>
              <div className="pf-field">
                <label htmlFor="llm-key">{t('settings.apiKey')}</label>
                <input
                  id="llm-key"
                  type="password"
                  value={ai.api_key}
                  onChange={(event) => setAi({ ...ai, api_key: event.target.value })}
                />
              </div>
              <div className="pf-field">
                <label htmlFor="llm-vision">{t('settings.visionModel')}</label>
                <input
                  id="llm-vision"
                  value={ai.vision_model}
                  onChange={(event) =>
                    setAi({ ...ai, vision_model: event.target.value })
                  }
                />
              </div>
            </div>
            <div className="pf-promise" data-testid="llm-promise">
              {t('settings.llmPromise')}
            </div>
            <div className="pf-head-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void testCapabilities()}
              >
                {t('settings.testCapabilities')}
              </button>
              {capability ? <span className="hint">{capability}</span> : null}
              <button
                type="button"
                className="button button-primary"
                onClick={() => void saveAI()}
              >
                {t('common.save')}
              </button>
            </div>
          </section>

          <section className="glass-panel pf-card" id="set-notify">
            <header className="overview-card-head">
              <div>
                <h2>{t('settings.notifyTitle')}</h2>
              </div>
            </header>
            <div className="setting-rows">
              <div className="setting-row" data-testid="setting-row">
                <div className="label">
                  <strong>{t('settings.dailyReport')}</strong>
                  <span>{t('settings.dailyReportHint')}</span>
                </div>
                <div className="control">
                  <div className="segmented">
                    <button
                      type="button"
                      data-testid="daily-report-on"
                      className={settings?.daily_review_enabled ? 'is-on' : ''}
                      onClick={() => void setDailyReport(true)}
                    >
                      {t('settings.enabledLabel')}
                    </button>
                    <button
                      type="button"
                      data-testid="daily-report-off"
                      className={settings?.daily_review_enabled ? '' : 'is-on'}
                      onClick={() => void setDailyReport(false)}
                    >
                      {t('settings.disabledLabel')}
                    </button>
                  </div>
                </div>
              </div>
              <div className="setting-row" data-testid="setting-row">
                <div className="label">
                  <strong>{t('settings.channelLabel')}</strong>
                  <span>{t('settings.channelHint')}</span>
                </div>
                <div className="control">
                  <button
                    type="button"
                    className={`chip ${settings?.daily_review_in_app ? 'is-on' : ''}`}
                    aria-pressed={Boolean(settings?.daily_review_in_app)}
                    data-testid="channel-in-app"
                    onClick={toggleInApp}
                  >
                    {t('settings.inApp')}
                  </button>
                  <ChannelChips
                    channels={channels}
                    selected={settings?.daily_review_channel_ids ?? []}
                    onToggle={toggleChannel}
                  />
                  <button
                    type="button"
                    className="button button-ghost"
                    data-testid="manage-channels"
                    onClick={() => setChannelDialogOpen(true)}
                  >
                    {t('settings.manageChannels')}
                  </button>
                </div>
              </div>
            </div>
            <p className="setting-footnote" data-testid="setting-footnote">
              {t('settings.notifyFootnote')}
            </p>
          </section>

          <ChannelManager
            open={channelDialogOpen}
            channels={channels}
            onClose={() => setChannelDialogOpen(false)}
            onChanged={handleChannelsChanged}
          />

          <section className="glass-panel pf-card" id="set-about">
            <header className="overview-card-head">
              <div>
                <h2>{t('settings.aboutTitle')}</h2>
              </div>
            </header>
            <p className="insight-lead">{t('settings.aboutBody')}</p>
            <div className="about-meta">
              <span>
                {t('settings.versionLabel', { version: version?.version ?? '--' })}
              </span>
            </div>
          </section>

          <section className="glass-panel pf-card" id="set-privacy">
            <header className="overview-card-head">
              <div>
                <h2>{t('settings.privacyTitle')}</h2>
              </div>
            </header>
            <p className="insight-lead" data-testid="privacy-intro">
              {t('settings.privacyIntro')}
              <br />
              {t('settings.privacyBody')}
            </p>
          </section>
        </div>
      </div>
    </>
  )
}
