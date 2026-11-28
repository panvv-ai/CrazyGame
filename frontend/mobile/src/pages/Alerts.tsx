import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Settings } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import {
  formatDateTime,
  type Language,
} from '../../../src/crazygame/lib'
import type {
  AlertRule,
  InboxMessage,
  NotifyChannel,
  PortfolioSummary,
  WatchlistItem,
} from '../../../src/crazygame/types'
import {
  EmptyState,
  MarketTag,
  PageHeader,
  Segmented,
  Switch,
} from '../components/ui'
import { useMobile } from '../context'
import type { AlertTab } from '../types'

export function Alerts({
  initialTab,
  onTabChange,
  onOpenSettings,
}: {
  initialTab: AlertTab
  onTabChange: (tab: AlertTab) => void
  onOpenSettings: () => void
}) {
  const { t, i18n } = useTranslation()
  const { refreshKey, bump, openModal, notify, refreshUnread } = useMobile()
  const language = i18n.language as Language
  const [rules, setRules] = useState<AlertRule[]>([])
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([])
  const [messages, setMessages] = useState<InboxMessage[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([])
  const [channels, setChannels] = useState<NotifyChannel[]>([])
  const [loading, setLoading] = useState(true)
  const [inboxFilter, setInboxFilter] = useState<'all' | 'alert' | 'report' | 'system'>('all')
  const [tab, setTab] = useState<AlertTab>(initialTab)
  const remoteChannels = useMemo(
    () => channels.filter((channel) => channel.type !== 'local'),
    [channels]
  )

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    let active = true
    setLoading(true)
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
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  async function toggleRule(rule: AlertRule, next: boolean) {
    setRules((current) =>
      current.map((item) => (item.id === rule.id ? { ...item, enabled: next } : item))
    )
    try {
      await api.setAlertEnabled(rule.id, next)
    } catch {
      setRules((current) =>
        current.map((item) => (item.id === rule.id ? { ...item, enabled: !next } : item))
      )
      notify(t('common.unknownError'))
    }
  }

  async function toggleSubscription(portfolio: PortfolioSummary, next: boolean) {
    setPortfolios((current) =>
      current.map((item) =>
        item.id === portfolio.id ? { ...item, report_subscribed: next } : item
      )
    )
    try {
      await api.updatePortfolio(portfolio.id, { report_subscribed: next })
      bump()
    } catch {
      setPortfolios((current) =>
        current.map((item) =>
          item.id === portfolio.id ? { ...item, report_subscribed: !next } : item
        )
      )
      notify(t('common.unknownError'))
    }
  }

  async function markOne(message: InboxMessage) {
    if (!message.read_at) {
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, read_at: new Date().toISOString() } : item
        )
      )
      setUnreadCount((count) => Math.max(0, count - 1))
      try {
        await api.markRead(message.id)
      } catch {
        // Keep the optimistic state; the next load reconciles.
      }
      window.dispatchEvent(new CustomEvent('crazygame:inbox-changed'))
      refreshUnread()
    }
    openModal({ type: 'message', message })
  }

  async function markAll() {
    setMessages((current) =>
      current.map((item) =>
        item.read_at ? item : { ...item, read_at: new Date().toISOString() }
      )
    )
    setUnreadCount(0)
    try {
      await api.markAllRead()
    } catch {
      // Same as above.
    }
    window.dispatchEvent(new CustomEvent('crazygame:inbox-changed'))
    refreshUnread()
  }

  function frequencyLabel(rule: AlertRule) {
    if (rule.once_per_day) return t('alerts.frequencyDaily')
    if (rule.cooldown_minutes === 30) return t('alerts.frequency30m')
    if (rule.cooldown_minutes === 60) return t('alerts.frequency1h')
    if (rule.cooldown_minutes === 360) return t('alerts.frequency6h')
    return t('alerts.frequencyCustom', { count: rule.cooldown_minutes })
  }

  function channelSummary(ids: number[]) {
    const names = ids
      .map((id) => remoteChannels.find((channel) => channel.id === id)?.name)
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

  function subscriptionSummary(portfolio: PortfolioSummary) {
    const subscription = portfolio.subscription
    if (!subscription?.push_enabled) return t('common.inAppOnly')
    const names = subscription.channel_ids
      .map((id) => remoteChannels.find((channel) => channel.id === id)?.name)
      .filter((name): name is string => Boolean(name))
    if (!names.length) return t('common.inAppOnly')
    return t('alerts.pushWithFrequency', {
      channels: names.join('、'),
      frequency: pushFrequencyLabel(subscription.frequency_days),
    })
  }

  const groups = useMemo(() => {
    return [
      { key: 'alert' as const, label: t('alerts.groupAlerts') },
      { key: 'report' as const, label: t('alerts.groupReports') },
      { key: 'system' as const, label: t('alerts.groupSystem') },
    ]
      .map((group) => ({
        ...group,
        items: messages.filter((message) => message.kind === group.key),
      }))
      .filter((group) => group.items.length > 0)
      .filter((group) => inboxFilter === 'all' || inboxFilter === group.key)
  }, [messages, inboxFilter, t])

  return (
    <>
      <PageHeader
        title={t('alerts.title')}
        subtitle={t('alerts.subtitle')}
        actions={
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label={t('nav.settings')}
          >
            <Settings size={18} />
          </button>
        }
      />
      <div className="page">
        <Segmented
          accent
          className="alert-segment"
          value={tab}
          onChange={(next) => {
            setTab(next)
            onTabChange(next)
          }}
          options={[
            { value: 'targets', label: t('mobile.tabs.targets') },
            { value: 'subscriptions', label: t('mobile.tabs.subscriptions') },
            {
              value: 'messages',
              label: `${t('mobile.tabs.messages')}${unreadCount ? ` ${unreadCount}` : ''}`,
            },
          ]}
          ariaLabel={t('alerts.title')}
        />

        {loading ? <p className="loading-line">{t('common.loading')}</p> : null}

        {tab === 'targets' ? (
          rules.length ? (
            <>
              {rules.map((rule) => (
                <div className="alert-rule" key={rule.id}>
                  <div className="alert-rule-top">
                    <strong>{rule.instrument_name || rule.name}</strong>
                    <MarketTag market={rule.market} assetType={rule.asset_type} />
                    <Switch
                      checked={rule.enabled}
                      onChange={(next) => void toggleRule(rule, next)}
                      ariaLabel={t('alerts.rules')}
                    />
                  </div>
                  <div className="alert-rule-cond">
                    {rule.metric === 'price' ? t('alerts.metricPrice') : t('alerts.metricChange')}{' '}
                    {rule.direction === 'above' ? t('alerts.above') : t('alerts.below')}{' '}
                    <span>{rule.threshold}</span>
                  </div>
                  <div className="alert-meta">
                    <span className="tag soft">{frequencyLabel(rule)}</span>
                    {rule.market_hours_only ? (
                      <span className="tag soft">{t('alerts.marketHoursOnly')}</span>
                    ) : null}
                    <span className="tag soft">{channelSummary(rule.channel_ids)}</span>
                  </div>
                  <div className="alert-rule-foot">
                    <span className={`state ${rule.enabled ? '' : 'off'}`}>
                      <i />
                      {rule.enabled ? t('alerts.monitoring') : t('alerts.paused')}
                    </span>
                    <span className="spacer" />
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => openModal({ type: 'ruleMenu', rule })}
                    >
                      {t('mobile.manage')}
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="new-card"
                onClick={() => openModal({ type: 'alertForm' })}
              >
                <Plus size={15} />
                {t('alerts.create')}
              </button>
            </>
          ) : (
            <EmptyState
              title={t('alerts.noRules')}
              body={t('alerts.createHint')}
              action={
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openModal({ type: 'alertForm' })}
                >
                  {t('alerts.create')}
                </button>
              }
            />
          )
        ) : null}

        {tab === 'subscriptions' ? (
          <>
            <p className="section-note" style={{ margin: '2px 4px 12px' }}>
              {t('alerts.reportRulesHint')}
            </p>
            <div className="list">
              {portfolios.length ? (
                portfolios.map((portfolio) => (
                  <div className="sub-row" key={portfolio.id}>
                    <span className="main">
                      <strong>
                        {portfolio.name} <MarketTag scope={portfolio.scope} />
                      </strong>
                      <small>
                        {portfolio.report_subscribed
                          ? `${subscriptionSummary(portfolio)} · ${t(
                              'subscription.reportTimeShort',
                              { time: portfolio.subscription?.report_time ?? '16:30' }
                            )}`
                          : t('alerts.notSubscribed')}
                      </small>
                    </span>
                    <Switch
                      checked={portfolio.report_subscribed}
                      onChange={(next) => void toggleSubscription(portfolio, next)}
                      ariaLabel={t('alerts.reportRules')}
                    />
                    {portfolio.report_subscribed ? (
                      <button
                        type="button"
                        className="text-btn edit"
                        onClick={() =>
                          openModal({ type: 'subscription', portfolio })
                        }
                      >
                        {t('mobile.configure')}
                      </button>
                    ) : null}
                  </div>
                ))
              ) : (
                <EmptyState title={t('portfolios.empty')} body={t('portfolios.newHint')} />
              )}
            </div>
          </>
        ) : null}

        {tab === 'messages' ? (
          <>
            <div className="inbox-head">
              <span className="count">
                {unreadCount
                  ? t('alerts.unreadCount', { count: unreadCount })
                  : t('common.all')}
              </span>
              <button type="button" className="text-btn" onClick={() => void markAll()}>
                {t('alerts.markAllRead')}
              </button>
            </div>
            <div className="chip-row" style={{ margin: '0 -18px 4px', padding: '0 18px' }}>
              {[
                { key: 'all' as const, label: t('common.all') },
                { key: 'alert' as const, label: t('alerts.groupAlerts') },
                { key: 'report' as const, label: t('alerts.groupReports') },
                { key: 'system' as const, label: t('alerts.groupSystem') },
              ].map((filter) => (
                <button
                  type="button"
                  key={filter.key}
                  className={`chip ${inboxFilter === filter.key ? 'is-on' : ''}`}
                  onClick={() => setInboxFilter(filter.key)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            {groups.length ? (
              groups.map((group) => (
                <div className="inbox-group" key={group.key}>
                  <div className="inbox-group-head">
                    <span>{group.label}</span>
                    <span>{group.items.length}</span>
                  </div>
                  <div className="list">
                    {group.items.map((message) => (
                      <button
                        type="button"
                        className="message-row"
                        key={message.id}
                        onClick={() => void markOne(message)}
                      >
                        {message.read_at ? null : <span className="mark unread-dot" />}
                        <span className="body">
                          <strong>{message.title}</strong>
                          <p>{message.summary}</p>
                          <span className="time">
                            {formatDateTime(message.created_at, language)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title={t('alerts.inboxEmpty')} body={t('alerts.inboxTitle')} />
            )}
          </>
        ) : null}

        {tab === 'targets' && rules.length && remoteChannels.length === 0 ? (
          <p className="section-note" style={{ marginTop: 12 }}>
            {t('alerts.noChannels')}
          </p>
        ) : null}

        {tab === 'targets' && watchlist.length === 0 ? (
          <p className="section-note" style={{ marginTop: 12 }}>
            {t('watchlist.emptyStock')}
          </p>
        ) : null}
      </div>
    </>
  )
}
