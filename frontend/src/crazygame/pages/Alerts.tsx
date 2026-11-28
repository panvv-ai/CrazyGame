import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { MarkdownReport } from '../components/MarkdownReport'
import { ChannelChips } from '../components/NotifyChannels'
import { SelectMenu } from '../components/SelectMenu'
import { PageHeader } from '../components/ui'
import type {
  AlertRule,
  InboxMessage,
  NotifyChannel,
  PortfolioSummary,
  WatchlistItem,
} from '../types'

function tagLabelKey(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'stock') return `market.${item.market}`
  return item.asset_type === 'listed_etf'
    ? 'asset.listed_etf'
    : 'asset.open_end_fund'
}

export function AlertsPage() {
  const { t } = useTranslation()
  const [rules, setRules] = useState<AlertRule[]>([])
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([])
  const [messages, setMessages] = useState<InboxMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [instrumentId, setInstrumentId] = useState<number | ''>('')
  const [metric, setMetric] = useState<'price' | 'change_pct'>('price')
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [threshold, setThreshold] = useState('')
  const [frequency, setFrequency] = useState<'daily' | '30m' | '1h' | '6h'>('daily')
  const [openReport, setOpenReport] = useState<InboxMessage | null>(null)
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [selectedChannels, setSelectedChannels] = useState<number[]>([])

  useEffect(() => {
    let active = true
    Promise.all([
      api.alerts(),
      api.portfolios(),
      api.inbox(),
      api.watchlistQuotes(),
      api.channels(),
    ])
      .then(([rulePayload, portfolioPayload, inboxPayload, watchlistPayload, channelPayload]) => {
        if (!active) return
        setRules(rulePayload.items)
        setPortfolios(portfolioPayload.items)
        setMessages(inboxPayload.items)
        setUnreadCount(inboxPayload.unread_count)
        setWatchlist(watchlistPayload.items)
        setChannels(channelPayload.items)
        setSelectedChannels(
          channelPayload.items.filter((item) => item.enabled).map((item) => item.id)
        )
        setInstrumentId(watchlistPayload.items[0]?.instrument_id ?? '')
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const FREQUENCY_MINUTES: Record<string, number> = {
    daily: 1440,
    '30m': 30,
    '1h': 60,
    '6h': 360,
  }

  async function createRule() {
    if (instrumentId === '' || !threshold) return
    try {
      const created = await api.createAlert({
        instrument_id: Number(instrumentId),
        name: '',
        metric,
        direction,
        threshold: Number(threshold),
        channel_ids: selectedChannels,
        once_per_day: frequency === 'daily',
        market_hours_only: true,
        cooldown_minutes: FREQUENCY_MINUTES[frequency],
      })
      setRules((current) => [...current, created])
      setDialogOpen(false)
      setThreshold('')
    } catch {
      // Keep the dialog open so the input is not lost.
    }
  }

  async function toggleRule(rule: AlertRule) {
    const next = !rule.enabled
    setRules((current) =>
      current.map((entry) => (entry.id === rule.id ? { ...entry, enabled: next } : entry))
    )
    try {
      await api.setAlertEnabled(rule.id, next)
    } catch {
      setRules((current) =>
        current.map((entry) =>
          entry.id === rule.id ? { ...entry, enabled: !next } : entry
        )
      )
    }
  }

  async function removeRule(rule: AlertRule) {
    setRules((current) => current.filter((entry) => entry.id !== rule.id))
    try {
      await api.removeAlert(rule.id)
    } catch {
      // The next load restores it if deletion failed.
    }
  }

  async function toggleSubscription(item: PortfolioSummary) {
    const next = !item.report_subscribed
    setPortfolios((current) =>
      current.map((entry) =>
        entry.id === item.id ? { ...entry, report_subscribed: next } : entry
      )
    )
    try {
      await api.updatePortfolio(item.id, { report_subscribed: next })
    } catch {
      setPortfolios((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, report_subscribed: !next } : entry
        )
      )
    }
  }

  function frequencyLabel(minutes: number) {
    if (minutes >= 1440) return t('alerts.frequencyDaily')
    if (minutes === 360) return t('alerts.frequency6h')
    if (minutes === 60) return t('alerts.frequency1h')
    if (minutes === 30) return t('alerts.frequency30m')
    return t('alerts.frequencyCustom', { count: minutes })
  }

  async function markOne(message: InboxMessage) {
    if (message.read_at) return
    const stamp = new Date().toISOString()
    setMessages((current) =>
      current.map((entry) =>
        entry.id === message.id ? { ...entry, read_at: stamp } : entry
      )
    )
    setUnreadCount((count) => Math.max(0, count - 1))
    try {
      await api.markRead(message.id)
    } catch {
      // The badge stays decremented until the next load.
    }
    window.dispatchEvent(new CustomEvent('crazygame:inbox-changed'))
  }

  async function markAll() {
    setMessages((current) =>
      current.map((entry) =>
        entry.read_at ? entry : { ...entry, read_at: new Date().toISOString() }
      )
    )
    setUnreadCount(0)
    try {
      await api.markAllRead()
    } catch {
      // Same as above: optimistic state stands.
    }
    window.dispatchEvent(new CustomEvent('crazygame:inbox-changed'))
  }

  return (
    <>
      <PageHeader
        title={t('alerts.title')}
        subtitle={t('alerts.subtitle')}
        action={
          <button
            type="button"
            className="button button-primary"
            data-testid="new-alert"
            onClick={() => setDialogOpen(true)}
          >
            {t('alerts.create')}
          </button>
        }
      />

      {loading ? <p className="overview-placeholder">{t('common.loading')}</p> : null}

      <div className="two-col">
        <div className="stack">
          <section className="glass-panel pf-card">
            <header className="overview-card-head">
              <div>
                <h2>{t('alerts.rules')}</h2>
              </div>
            </header>
            {!rules.length ? (
              <p className="overview-placeholder">{t('alerts.noRules')}</p>
            ) : null}
            <div className="ar-list">
              {rules.map((rule) => (
                <div className="ar-card" key={rule.id} data-testid="alert-rule">
                  <div className="ar-line">
                    <strong>{rule.instrument_name || rule.name}</strong>
                    <label className="pf-switch">
                      <input
                        type="checkbox"
                        data-testid="rule-toggle"
                        checked={rule.enabled}
                        onChange={() => void toggleRule(rule)}
                      />
                      <span className="pf-switch-track" />
                    </label>
                    <button
                      type="button"
                      className="button button-ghost"
                      data-testid="rule-delete"
                      onClick={() => void removeRule(rule)}
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                  <div className="ar-cond">
                    {rule.metric === 'price'
                      ? t('alerts.metricPrice')
                      : t('alerts.metricChange')}
                    {' · '}
                    {t(rule.direction === 'above' ? 'alerts.above' : 'alerts.below')}
                    {' '}
                    {rule.threshold}
                  </div>
                  <div className="ar-meta">
                    <span>{frequencyLabel(rule.cooldown_minutes)}</span>
                    {rule.market_hours_only ? <span>{t('alerts.marketHoursOnly')}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="glass-panel pf-card">
            <header className="overview-card-head">
              <div>
                <h2>{t('alerts.reportRules')}</h2>
                <p>{t('alerts.reportRulesHint')}</p>
              </div>
            </header>
            {!portfolios.length ? (
              <p className="overview-placeholder">{t('portfolios.empty')}</p>
            ) : null}
            <div className="ar-list">
              {portfolios.map((item) => (
                <div className="ar-card" key={item.id}>
                  <div className="ar-line">
                    <strong>{item.name}</strong>
                    <label className="pf-switch">
                      <input
                        type="checkbox"
                        data-testid="report-toggle"
                        checked={item.report_subscribed}
                        onChange={() => void toggleSubscription(item)}
                      />
                      <span className="pf-switch-track" />
                      {item.report_subscribed
                        ? t('alerts.subscribed')
                        : t('alerts.notSubscribed')}
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="glass-panel pf-card">
          <header className="overview-card-head">
            <div>
              <h2>{t('alerts.inboxTitle')}</h2>
              {unreadCount > 0 ? (
                <p data-testid="inbox-unread-count">
                  {t('alerts.unreadCount', { count: unreadCount })}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="button button-ghost"
              data-testid="mark-all-read"
              onClick={() => void markAll()}
            >
              {t('alerts.markAllRead')}
            </button>
          </header>

          {!messages.length ? (
            <p className="overview-placeholder">{t('alerts.inboxEmpty')}</p>
          ) : null}

          <div className="unread-list">
            {messages.map((message) => (
              <button
                type="button"
                key={message.id}
                className={`unread-row ${message.read_at ? '' : 'is-unread'}`}
                data-testid="inbox-row"
                data-unread={message.read_at ? 'false' : 'true'}
                onClick={() => {
                  void markOne(message)
                  if (message.kind === 'report' && message.body) {
                    setOpenReport(message)
                  }
                }}
              >
                {message.read_at ? null : <span className="mark" aria-hidden="true" />}
                <span>
                  <strong>{message.title}</strong>
                  <p>{message.summary}</p>
                </span>
              </button>
            ))}
          </div>
        </aside>
      </div>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)}>
        <div className="pf-dialog alert-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{t('alerts.create')}</h2>
              <p>{t('alerts.createHint')}</p>
            </div>
            <button
              type="button"
              className="pf-dialog-close"
              aria-label={t('common.close')}
              onClick={() => setDialogOpen(false)}
            >
              ✕
            </button>
          </header>
          <div className="pf-dialog-body">
            <div className="pf-field">
              <label htmlFor="alert-instrument">{t('alerts.instrument')}</label>
              <SelectMenu
                id="alert-instrument"
                testId="alert-instrument"
                value={instrumentId === '' ? '' : String(instrumentId)}
                options={watchlist.map((item) => ({
                  value: String(item.instrument_id),
                  label: item.name,
                  hint: `${item.symbol} · ${t(tagLabelKey(item))}`,
                }))}
                onChange={(next) => setInstrumentId(Number(next))}
              />
            </div>
            <div className="alert-condition-row">
              <div className="pf-dialog-field">
                <span className="pf-dialog-label">{t('alerts.metric')}</span>
                <span className="segmented" role="group">
                  <button
                    type="button"
                    className={metric === 'price' ? 'is-on' : ''}
                    onClick={() => setMetric('price')}
                  >
                    {t('alerts.metricPrice')}
                  </button>
                  <button
                    type="button"
                    className={metric === 'change_pct' ? 'is-on' : ''}
                    onClick={() => setMetric('change_pct')}
                  >
                    {t('alerts.metricChange')}
                  </button>
                </span>
              </div>
              <div className="pf-dialog-field">
                <span className="pf-dialog-label">{t('alerts.direction')}</span>
                <span className="segmented" role="group">
                  <button
                    type="button"
                    className={direction === 'above' ? 'is-on' : ''}
                    onClick={() => setDirection('above')}
                  >
                    {t('alerts.above')}
                  </button>
                  <button
                    type="button"
                    className={direction === 'below' ? 'is-on' : ''}
                    onClick={() => setDirection('below')}
                  >
                    {t('alerts.below')}
                  </button>
                </span>
              </div>
              <div className="pf-field alert-threshold-field">
                <label htmlFor="alert-threshold">{t('alerts.threshold')}</label>
                <input
                  id="alert-threshold"
                  data-testid="alert-threshold"
                  inputMode="decimal"
                  value={threshold}
                  onChange={(event) => setThreshold(event.target.value)}
                />
              </div>
            </div>
            <div className="pf-field">
              <label htmlFor="alert-frequency">{t('alerts.frequency')}</label>
              <SelectMenu
                id="alert-frequency"
                testId="alert-frequency"
                value={frequency}
                options={[
                  { value: 'daily', label: t('alerts.frequencyDaily') },
                  { value: '30m', label: t('alerts.frequency30m') },
                  { value: '1h', label: t('alerts.frequency1h') },
                  { value: '6h', label: t('alerts.frequency6h') },
                ]}
                onChange={(next) => setFrequency(next as typeof frequency)}
              />
            </div>
            {channels.length ? (
              <div className="pf-field">
                <label>{t('settings.channelLabel')}</label>
                <div className="channel-chips">
                  <ChannelChips
                    channels={channels}
                    selected={selectedChannels}
                    onToggle={(id) =>
                      setSelectedChannels((current) =>
                        current.includes(id)
                          ? current.filter((item) => item !== id)
                          : [...current, id]
                      )
                    }
                  />
                </div>
              </div>
            ) : null}
          </div>
          <footer className="pf-dialog-foot">
            <span className="hint">{t('portfolios.footHint')}</span>
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDialogOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-primary"
                data-testid="alert-save"
                onClick={() => void createRule()}
              >
                {t('common.save')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>

      <Dialog open={openReport !== null} onClose={() => setOpenReport(null)}>
        {openReport ? (
          <div className="pf-dialog" data-testid="report-dialog">
            <header className="pf-dialog-head">
              <div>
                <h2>{openReport.title}</h2>
                <p>{openReport.created_at.slice(0, 10)}</p>
              </div>
              <button
                type="button"
                className="pf-dialog-close"
                aria-label={t('common.close')}
                onClick={() => setOpenReport(null)}
              >
                ✕
              </button>
            </header>
            <div className="pf-dialog-body">
              <div className="insight-markdown" data-testid="report-body">
                <MarkdownReport content={openReport.body} />
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  )
}
