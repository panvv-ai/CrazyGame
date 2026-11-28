import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Lock, Pencil, SlidersHorizontal } from 'lucide-react'

import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { MarkdownReport } from '../components/MarkdownReport'
import { ChannelChips } from '../components/NotifyChannels'
import { SelectMenu } from '../components/SelectMenu'
import { SubscriptionDialog } from '../components/SubscriptionDialog'
import { useToast } from '../components/feedback'
import { PageHeader } from '../components/ui'
import type {
  AlertRule,
  InboxMessage,
  NotifyChannel,
  PortfolioSummary,
  WatchlistItem,
} from '../types'

type AlertFrequency = 'daily' | '30m' | '1h' | '6h' | 'custom'

const FREQUENCY_MINUTES: Record<Exclude<AlertFrequency, 'custom'>, number> = {
  daily: 1440,
  '30m': 30,
  '1h': 60,
  '6h': 360,
}

function tagLabelKey(item: { market: string; asset_type: string }) {
  if (item.asset_type === 'stock') return `market.${item.market}`
  return item.asset_type === 'listed_etf'
    ? 'asset.listed_etf'
    : 'asset.open_end_fund'
}

function ruleFrequency(rule: AlertRule): AlertFrequency {
  if (rule.once_per_day) return 'daily'
  if (rule.cooldown_minutes === 30) return '30m'
  if (rule.cooldown_minutes === 60) return '1h'
  if (rule.cooldown_minutes === 360) return '6h'
  return 'custom'
}

export function AlertsPage() {
  const { t } = useTranslation()
  const { notify } = useToast()
  const [rules, setRules] = useState<AlertRule[]>([])
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([])
  const [messages, setMessages] = useState<InboxMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null)
  const [instrumentId, setInstrumentId] = useState<number | ''>('')
  const [metric, setMetric] = useState<'price' | 'change_pct'>('price')
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [threshold, setThreshold] = useState('')
  const [frequency, setFrequency] = useState<AlertFrequency>('daily')
  const [alertError, setAlertError] = useState('')
  const [openMessage, setOpenMessage] = useState<InboxMessage | null>(null)
  const [subscriptionFor, setSubscriptionFor] = useState<PortfolioSummary | null>(null)
  const [inboxFilter, setInboxFilter] = useState<'all' | 'alert' | 'report' | 'system'>(
    'all'
  )
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [selectedChannels, setSelectedChannels] = useState<number[]>([])

  const selectedUnavailable = channels.some(
    (channel) => selectedChannels.includes(channel.id) && !channel.enabled
  )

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
        setSelectedChannels([])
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

  function resetAlertForm() {
    setEditingRule(null)
    setInstrumentId(watchlist[0]?.instrument_id ?? '')
    setMetric('price')
    setDirection('above')
    setThreshold('')
    setFrequency('daily')
    setSelectedChannels([])
    setAlertError('')
  }

  function openCreateAlert() {
    resetAlertForm()
    void refreshChannels()
    setDialogOpen(true)
  }

  function openEditAlert(rule: AlertRule) {
    setEditingRule(rule)
    setInstrumentId(rule.instrument_id)
    setMetric(rule.metric)
    setDirection(rule.direction)
    setThreshold(String(rule.threshold))
    setFrequency(ruleFrequency(rule))
    setSelectedChannels(
      rule.channel_ids.filter((id) => channels.some((channel) => channel.id === id))
    )
    setAlertError('')
    void refreshChannels()
    setDialogOpen(true)
  }

  async function refreshChannels() {
    try {
      const payload = await api.channels()
      setChannels(payload.items)
      const known = new Set(payload.items.map((item) => item.id))
      setSelectedChannels((current) => current.filter((id) => known.has(id)))
    } catch {
      // Keep the last known channel list.
    }
  }

  function closeAlertDialog() {
    setDialogOpen(false)
    resetAlertForm()
  }

  function frequencyPayload() {
    if (frequency === 'custom' && editingRule) {
      return {
        once_per_day: editingRule.once_per_day,
        cooldown_minutes: editingRule.cooldown_minutes,
      }
    }
    const preset = frequency === 'custom' ? 'daily' : frequency
    return {
      once_per_day: preset === 'daily',
      cooldown_minutes: FREQUENCY_MINUTES[preset],
    }
  }

  async function createRule() {
    if (instrumentId === '' || !threshold) return
    if (selectedUnavailable) {
      setAlertError(t('subscription.channelUnavailable'))
      return
    }
    setAlertError('')
    try {
      const created = await api.createAlert({
        instrument_id: Number(instrumentId),
        name: '',
        metric,
        direction,
        threshold: Number(threshold),
        channel_ids: selectedChannels,
        market_hours_only: true,
        ...frequencyPayload(),
      })
      setRules((current) => [...current, created])
      closeAlertDialog()
      notify(t('alerts.saved'), 'success')
    } catch (reason) {
      setAlertError(
        reason instanceof Error ? reason.message : t('common.unknownError')
      )
    }
  }

  async function updateRule() {
    if (!editingRule || !threshold) return
    if (selectedUnavailable) {
      setAlertError(t('subscription.channelUnavailable'))
      return
    }
    setAlertError('')
    try {
      const updated = await api.updateAlert(editingRule.id, {
        metric,
        direction,
        threshold: Number(threshold),
        channel_ids: selectedChannels,
        ...frequencyPayload(),
      })
      setRules((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry))
      )
      closeAlertDialog()
      notify(t('alerts.updated'), 'success')
    } catch (reason) {
      setAlertError(
        reason instanceof Error ? reason.message : t('common.unknownError')
      )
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

  function applySubscription(updated: PortfolioSummary) {
    setPortfolios((current) =>
      current.map((item) => (item.id === updated.id ? updated : item))
    )
  }

  function channelSummary(ids: number[]) {
    const names = ids
      .map((id) => channels.find((channel) => channel.id === id)?.name)
      .filter((name): name is string => Boolean(name))
    return names.length
      ? t('alerts.appAndPush', { channels: names.join('、') })
      : t('common.inAppOnly')
  }

  function pushFrequencyLabel(days: number) {
    if (days === 2) return t('subscription.frequency2')
    if (days === 7) return t('subscription.frequency7')
    if (days === 30) return t('subscription.frequency30')
    return t('subscription.frequency1')
  }

  function subscriptionSummary(item: PortfolioSummary) {
    const subscription = item.subscription
    if (!subscription?.push_enabled) return t('common.inAppOnly')
    const names = subscription.channel_ids
      .map((id) => channels.find((channel) => channel.id === id)?.name)
      .filter((name): name is string => Boolean(name))
    if (!names.length) return t('common.inAppOnly')
    return t('alerts.pushWithFrequency', {
      channels: names.join('、'),
      frequency: pushFrequencyLabel(subscription.frequency_days),
    })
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

  const inboxGroups = [
    {
      key: 'alert' as const,
      label: t('alerts.groupAlerts'),
      items: messages.filter((message) => message.kind === 'alert'),
    },
    {
      key: 'report' as const,
      label: t('alerts.groupReports'),
      items: messages.filter((message) => message.kind === 'report'),
    },
    {
      key: 'system' as const,
      label: t('alerts.groupSystem'),
      items: messages.filter((message) => message.kind === 'system'),
    },
  ].filter((group) => group.items.length > 0)
  const visibleGroups =
    inboxFilter === 'all'
      ? inboxGroups
      : inboxGroups.filter((group) => group.key === inboxFilter)
  const alertFrequencyOptions = [
    { value: 'daily', label: t('alerts.frequencyDaily') },
    { value: '30m', label: t('alerts.frequency30m') },
    { value: '1h', label: t('alerts.frequency1h') },
    { value: '6h', label: t('alerts.frequency6h') },
    ...(editingRule && frequency === 'custom'
      ? [{ value: 'custom', label: frequencyLabel(editingRule.cooldown_minutes) }]
      : []),
  ]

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
            onClick={openCreateAlert}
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
                      data-testid="rule-edit"
                      onClick={() => openEditAlert(rule)}
                    >
                      <Pencil size={14} />
                      {t('common.edit')}
                    </button>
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
                    <span>
                      {rule.once_per_day
                        ? t('alerts.frequencyDaily')
                        : frequencyLabel(rule.cooldown_minutes)}
                    </span>
                    {rule.market_hours_only ? <span>{t('alerts.marketHoursOnly')}</span> : null}
                    <span>{channelSummary(rule.channel_ids)}</span>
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
            <div className="subscription-list">
              {portfolios.map((item) => (
                <div
                  className="subscription-item"
                  key={item.id}
                  data-testid="subscription-item"
                >
                  <div className="subscription-item-main">
                    <strong>{item.name}</strong>
                    {item.report_subscribed ? (
                      <span className="subscription-item-meta">
                        {subscriptionSummary(item)} ·{' '}
                        {t('subscription.reportTimeShort', {
                          time: item.subscription?.report_time ?? '16:30',
                        })}
                      </span>
                    ) : null}
                  </div>
                  <div className="subscription-item-actions">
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
                    {item.report_subscribed ? (
                      <button
                        type="button"
                        className="button button-ghost"
                        data-testid="subscription-edit"
                        onClick={() => setSubscriptionFor(item)}
                      >
                        <SlidersHorizontal size={14} />
                        {t('common.edit')}
                      </button>
                    ) : null}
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

          <div className="inbox-filters" role="group" aria-label={t('alerts.inboxTitle')}>
            <button
              type="button"
              className={`chip ${inboxFilter === 'all' ? 'is-on' : ''}`}
              onClick={() => setInboxFilter('all')}
            >
              {t('common.all')}
            </button>
            <button
              type="button"
              className={`chip ${inboxFilter === 'alert' ? 'is-on' : ''}`}
              onClick={() => setInboxFilter('alert')}
            >
              {t('alerts.groupAlerts')}
            </button>
            <button
              type="button"
              className={`chip ${inboxFilter === 'report' ? 'is-on' : ''}`}
              onClick={() => setInboxFilter('report')}
            >
              {t('alerts.groupReports')}
            </button>
            {inboxGroups.some((group) => group.key === 'system') ? (
              <button
                type="button"
                className={`chip ${inboxFilter === 'system' ? 'is-on' : ''}`}
                onClick={() => setInboxFilter('system')}
              >
                {t('alerts.groupSystem')}
              </button>
            ) : null}
          </div>

          {!visibleGroups.length ? (
            <p className="overview-placeholder">{t('alerts.inboxEmpty')}</p>
          ) : null}

          <div className="inbox-groups">
            {visibleGroups.map((group) => (
              <section className="inbox-group" key={group.key}>
                <header className="inbox-group-head">
                  <h3>{group.label}</h3>
                  <span>{group.items.length}</span>
                </header>
                <div className="unread-list">
                  {group.items.map((message) => (
                    <button
                      type="button"
                      key={message.id}
                      className={`unread-row ${message.read_at ? '' : 'is-unread'}`}
                      data-testid="inbox-row"
                      data-unread={message.read_at ? 'false' : 'true'}
                      onClick={() => {
                        void markOne(message)
                        if (message.body) {
                          setOpenMessage(message)
                        }
                      }}
                    >
                      {message.read_at ? null : (
                        <span className="mark" aria-hidden="true" />
                      )}
                      <span>
                        <strong>{message.title}</strong>
                        <p>{message.summary}</p>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </aside>
      </div>

      <Dialog open={dialogOpen} onClose={closeAlertDialog}>
        <div className="pf-dialog alert-dialog">
          <header className="pf-dialog-head">
            <div>
              <h2>{editingRule ? t('alerts.edit') : t('alerts.create')}</h2>
              <p>
                {editingRule
                  ? editingRule.instrument_name || editingRule.name
                  : t('alerts.createHint')}
              </p>
            </div>
            <button
              type="button"
              className="pf-dialog-close"
              aria-label={t('common.close')}
              onClick={closeAlertDialog}
            >
              ✕
            </button>
          </header>
          <div className="pf-dialog-body">
            {alertError ? <p className="form-error">{alertError}</p> : null}
            {editingRule ? (
              <div className="pf-field">
                <span className="pf-dialog-label">{t('alerts.instrument')}</span>
                <div
                  className="alert-readonly"
                  data-testid="alert-instrument-readonly"
                >
                  <strong>
                    {editingRule.instrument_name || editingRule.name}
                  </strong>
                  <small>
                    {editingRule.symbol} · {t(tagLabelKey(editingRule))}
                  </small>
                </div>
              </div>
            ) : (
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
            )}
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
                options={alertFrequencyOptions}
                onChange={(next) => setFrequency(next as AlertFrequency)}
              />
            </div>
            <div className="pf-field">
              <span className="pf-dialog-label">{t('alerts.channels')}</span>
              <div className="alert-channels">
                <span className="chip is-on subscription-locked">
                  <Lock size={12} aria-hidden="true" />
                  {t('common.inAppOnly')}
                </span>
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
              {selectedUnavailable ? (
                <p className="form-error">
                  {t('subscription.channelUnavailable')}
                </p>
              ) : null}
              {!channels.length ? (
                <p className="subscription-empty">
                  {t('alerts.noChannels')}{' '}
                  <Link to="/settings#set-notify" className="link-button">
                    {t('settings.manageChannels')}
                  </Link>
                </p>
              ) : null}
            </div>
          </div>
          <footer className="pf-dialog-foot">
            <span className="hint">{t('portfolios.footHint')}</span>
            <div className="pf-dialog-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={closeAlertDialog}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button-primary"
                data-testid={editingRule ? 'alert-update' : 'alert-save'}
                onClick={() => void (editingRule ? updateRule() : createRule())}
              >
                {t('common.save')}
              </button>
            </div>
          </footer>
        </div>
      </Dialog>

      <Dialog open={openMessage !== null} onClose={() => setOpenMessage(null)}>
        {openMessage ? (
          <div className="pf-dialog" data-testid="report-dialog">
            <header className="pf-dialog-head">
              <div>
                <h2>{openMessage.title}</h2>
                <p>{openMessage.created_at.slice(0, 10)}</p>
              </div>
              <button
                type="button"
                className="pf-dialog-close"
                aria-label={t('common.close')}
                onClick={() => setOpenMessage(null)}
              >
                ✕
              </button>
            </header>
            <div className="pf-dialog-body">
              <div className="insight-markdown" data-testid="report-body">
                <MarkdownReport content={openMessage.body} />
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      <SubscriptionDialog
        open={subscriptionFor !== null}
        portfolio={subscriptionFor}
        onClose={() => setSubscriptionFor(null)}
        onSaved={applySubscription}
      />
    </>
  )
}
