import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../src/crazygame/api'
import { default as i18n, changeLanguage } from '../../src/crazygame/i18n'
import { mobileCatchUpPortfolioReports, reloadMobileState } from '../../src/crazygame/mobileApi'
import { isNativeCrazyGame } from '../../src/crazygame/native'
import { useVisiblePolling } from '../../src/crazygame/useVisiblePolling'
import type { AppSettings } from '../../src/crazygame/types'
import { TabBar } from './components/TabBar'
import { MobileContext } from './context'
import { AI } from './pages/AI'
import { AISettingsPage } from './pages/AISettings'
import { Alerts } from './pages/Alerts'
import { NewsSettingsPage } from './pages/NewsSettings'
import { Overview } from './pages/Overview'
import { PortfolioDetail } from './pages/PortfolioDetail'
import { Portfolios } from './pages/Portfolios'
import { Settings } from './pages/Settings'
import { Watchlist } from './pages/Watchlist'
import { ModalHost } from './sheets/ModalHost'
import type { AlertTab, ModalState, Route, Tab, ToastItem } from './types'

const TAB_ORDER: Tab[] = ['overview', 'watchlist', 'portfolios', 'ai', 'alerts']
const ALERT_TAB_ORDER: AlertTab[] = ['targets', 'subscriptions', 'messages']

function blocksSwipe(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], .segmented, .chip-row, .mover-scroll, .watch-row-wrap, .pf-swipe-wrap, .ai-history-row, .tabbar, .overlay-root, .sheet, .dialog, .confirm-portal, .calendar'
    )
  )
}

export default function App() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('overview')
  const [stack, setStack] = useState<Route[]>([])
  const [modal, setModal] = useState<ModalState | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [unread, setUnread] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [alertTab, setAlertTab] = useState<AlertTab>('targets')
  const [aiPreset, setAiPreset] = useState<number | undefined>(undefined)
  const [aiPresetPrompt, setAiPresetPrompt] = useState<string | undefined>(undefined)
  const modalBackRef = useRef<(() => void) | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const registerModalBack = useCallback((handler: (() => void) | null) => {
    modalBackRef.current = handler
  }, [])

  const bump = useCallback(() => setRefreshKey((value) => value + 1), [])

  const notify = useCallback((message: string) => {
    const id = Date.now() + Math.random()
    setToasts((current) => [...current, { id, message }])
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id))
    }, 2200)
  }, [])

  const refreshUnread = useCallback(() => {
    if (isNativeCrazyGame()) reloadMobileState()
    api
      .inbox(true)
      .then((payload) => setUnread(payload.unread_count))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    api
      .settings()
      .then((payload) => {
        setSettings(payload)
        if (payload.language !== i18n.language) {
          void changeLanguage(payload.language)
        }
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    refreshUnread()
    const onChange = () => refreshUnread()
    window.addEventListener('crazygame:inbox-changed', onChange)
    return () => window.removeEventListener('crazygame:inbox-changed', onChange)
  }, [refreshUnread])

  useVisiblePolling(refreshUnread, 60_000)

  useEffect(() => {
    if (!isNativeCrazyGame()) return
    void mobileCatchUpPortfolioReports()
      .then(() => {
        bump()
        refreshUnread()
      })
      .catch(() => undefined)
  }, [bump, refreshUnread])

  useEffect(() => {
    const onBack = (event: Event) => {
      if (event.defaultPrevented) return
      if (modal) {
        event.preventDefault()
        if (modalBackRef.current) modalBackRef.current()
        else setModal(null)
        return
      }
      if (stack.length) {
        event.preventDefault()
        setStack((current) => current.slice(0, -1))
      }
    }
    window.addEventListener('crazygame:back', onBack)
    return () => window.removeEventListener('crazygame:back', onBack)
  }, [modal, stack.length])

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = 0
    element.style.setProperty('--nav-p', '0')
    element.classList.remove('is-scrolled')
  }, [tab, stack.length])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (modal) element.style.overflow = 'hidden'
    else element.style.overflow = ''
    return () => {
      element.style.overflow = ''
    }
  }, [modal])

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (!/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'center', behavior: 'auto' })
      }, 260)
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  const openModal = useCallback((next: ModalState) => setModal(next), [])
  const closeModal = useCallback(() => setModal(null), [])

  const dismissDisclaimer = useCallback(() => {
    if (!settings) return
    const next = { ...settings, disclaimer_dismissed: true }
    setSettings(next)
    api.updateSettings(next).catch(() => undefined)
  }, [settings])

  const selectTab = useCallback((next: Tab) => {
    setTab(next)
    setStack([])
    setModal(null)
    setAiPreset(undefined)
    setAiPresetPrompt(undefined)
  }, [])

  const push = useCallback((route: Route) => {
    setStack((current) => [...current, route])
  }, [])

  const consumeAiPreset = useCallback(() => setAiPreset(undefined), [])
  const consumeAiPresetPrompt = useCallback(() => setAiPresetPrompt(undefined), [])

  const pop = useCallback(() => {
    setStack((current) => current.slice(0, -1))
  }, [])

  const swipeStep = useCallback(
    (direction: 1 | -1) => {
      if (modal || stack.length) return
      if (tab === 'alerts') {
        const alertIndex = ALERT_TAB_ORDER.indexOf(alertTab)
        const nextAlert = alertIndex + direction
        if (nextAlert >= 0 && nextAlert < ALERT_TAB_ORDER.length) {
          setAlertTab(ALERT_TAB_ORDER[nextAlert])
          return
        }
        const mainIndex = TAB_ORDER.indexOf('alerts')
        const nextMain = mainIndex + direction
        if (nextMain >= 0 && nextMain < TAB_ORDER.length) {
          selectTab(TAB_ORDER[nextMain])
          return
        }
        notify(t(direction > 0 ? 'mobile.swipeLast' : 'mobile.swipeFirst'))
        return
      }
      const index = TAB_ORDER.indexOf(tab)
      const next = index + direction
      if (next >= 0 && next < TAB_ORDER.length) {
        selectTab(TAB_ORDER[next])
      } else {
        notify(t(direction > 0 ? 'mobile.swipeLast' : 'mobile.swipeFirst'))
      }
    },
    [alertTab, modal, notify, selectTab, stack.length, t, tab]
  )

  useEffect(() => {
    let startX = 0
    let startY = 0
    let tracking = false
    let fired = false

    function onTouchStart(event: TouchEvent) {
      if (event.touches.length !== 1) {
        tracking = false
        return
      }
      const touch = event.touches[0]
      startX = touch.clientX
      startY = touch.clientY
      tracking = true
      fired = false
    }

    function onTouchMove(event: TouchEvent) {
      if (!tracking || fired || event.touches.length !== 1) return
      const touch = event.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.2) return
      fired = true
      if (blocksSwipe(event.target)) return
      swipeStep(dx < 0 ? 1 : -1)
    }

    function onTouchEnd() {
      tracking = false
    }

    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchmove', onTouchMove, { passive: true })
    document.addEventListener('touchend', onTouchEnd, { passive: true })
    document.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onTouchEnd)
      document.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [swipeStep])

  const view: Route | { view: Tab } = stack.length
    ? stack[stack.length - 1]
    : { view: tab }
  const isSettings =
    view.view === 'settings' ||
    view.view === 'aiSettings' ||
    view.view === 'newsSettings'
  const isAI = view.view === 'ai'
  const scrollClass = `app-scroll${isAI ? ' is-fixed' : ''}${isSettings ? ' no-tabbar' : ''}`

  const openMessages = useCallback(() => {
    setTab('alerts')
    setStack([])
    setAlertTab('messages')
  }, [])

  useEffect(() => {
    function showMessage(id: number) {
      reloadMobileState()
      api
        .inbox()
        .then((payload) => {
          const message = payload.items.find((item) => item.id === id)
          setTab('alerts')
          setStack([])
          setAlertTab('messages')
          if (!message) return
          setModal({ type: 'message', message })
          if (!message.read_at) {
            api
              .markRead(id)
              .then(() => refreshUnread())
              .catch(() => undefined)
          }
        })
        .catch(() => undefined)
    }

    const onOpenMessage = (event: Event) => {
      const id = Number((event as CustomEvent<{ id?: number }>).detail?.id)
      if (Number.isFinite(id) && id > 0) showMessage(id)
    }
    const onOpenAlerts = () => {
      reloadMobileState()
      bump()
      openMessages()
    }

    const pendingWindow = window as Window & {
      __crazygamePendingMessage?: number
      __crazygamePendingAlerts?: boolean
    }
    if (pendingWindow.__crazygamePendingMessage) {
      const id = pendingWindow.__crazygamePendingMessage
      delete pendingWindow.__crazygamePendingMessage
      showMessage(id)
    } else if (pendingWindow.__crazygamePendingAlerts) {
      delete pendingWindow.__crazygamePendingAlerts
      onOpenAlerts()
    }

    window.addEventListener('crazygame:open-message', onOpenMessage)
    window.addEventListener('crazygame:open-alerts', onOpenAlerts)
    return () => {
      window.removeEventListener('crazygame:open-message', onOpenMessage)
      window.removeEventListener('crazygame:open-alerts', onOpenAlerts)
    }
  }, [bump, openMessages, refreshUnread])

  let page: ReactElement
  if (view.view === 'portfolioDetail') {
    page = (
      <PortfolioDetail
        portfolioId={view.id}
        onBack={pop}
      />
    )
  } else if (view.view === 'settings') {
    page = (
      <Settings
        onBack={pop}
        onOpenAI={() => push({ view: 'aiSettings' })}
        onOpenNews={() => push({ view: 'newsSettings' })}
      />
    )
  } else if (view.view === 'aiSettings') {
    page = <AISettingsPage onBack={pop} />
  } else if (view.view === 'newsSettings') {
    page = <NewsSettingsPage onBack={pop} />
  } else if (view.view === 'overview') {
    page = (
      <Overview
        onOpenPortfolio={(id) => push({ view: 'portfolioDetail', id })}
        onOpenSettings={() => push({ view: 'settings' })}
      />
    )
  } else if (view.view === 'watchlist') {
    page = (
      <Watchlist
        onOpenInstrument={(item) => openModal({ type: 'instrument', item })}
        onNewAlert={(instrumentId) =>
          openModal({ type: 'alertForm', presetInstrumentId: instrumentId })
        }
        onRemove={(item) => openModal({ type: 'removeWatch', item })}
        onOpenSettings={() => push({ view: 'settings' })}
      />
    )
  } else if (view.view === 'portfolios') {
    page = (
      <Portfolios
        onOpenPortfolio={(id) => push({ view: 'portfolioDetail', id })}
        onNewPortfolio={() => openModal({ type: 'newPortfolio' })}
        onOpenSettings={() => push({ view: 'settings' })}
      />
    )
  } else if (view.view === 'ai') {
    page = (
      <AI
        onOpenSettings={() => push({ view: 'settings' })}
        presetInstrumentId={aiPreset}
        onPresetConsumed={consumeAiPreset}
        presetPrompt={aiPresetPrompt}
        onPresetPromptConsumed={consumeAiPresetPrompt}
      />
    )
  } else {
    page = (
      <Alerts
        initialTab={alertTab}
        onTabChange={setAlertTab}
        onOpenSettings={() => push({ view: 'settings' })}
      />
    )
  }

  const contextValue = {
    t,
    language: i18n.language,
    notify,
    refreshKey,
    bump,
    openModal,
    closeModal,
    settings,
    setSettings,
    unread,
    refreshUnread,
    showDisclaimer: Boolean(settings && !settings.disclaimer_dismissed),
    dismissDisclaimer,
    scrollRef,
  }

  return (
    <MobileContext.Provider value={contextValue}>
      <div className="mobile-app">
        <div className="aurora" aria-hidden="true">
          <span className="a1" />
          <span className="a2" />
          <span className="a3" />
          <span className="a4" />
          <div className="grid" />
          <div className="horizon" />
          <div className="noise" />
        </div>
        <div className={scrollClass} ref={scrollRef}>
          {page}
        </div>
        {!isSettings ? (
          <TabBar
            active={tab}
            unread={unread}
            hasNewPortfolio={false}
            onSelect={selectTab}
          />
        ) : null}
        {modal ? (
          <div className="overlay-root">
            <ModalHost
              modal={modal}
              onClose={closeModal}
              registerBack={registerModalBack}
              onSaved={() => {
                bump()
                refreshUnread()
              }}
              notify={notify}
              onAskAi={(instrumentId) => {
                setModal(null)
                setStack([])
                setTab('ai')
                setAiPreset(instrumentId)
                setAiPresetPrompt(undefined)
              }}
              onAskAiPulse={(item) => {
                setModal(null)
                setStack([])
                setTab('ai')
                setAiPreset(item.matched_instrument_id ?? undefined)
                setAiPresetPrompt(
                  t('overview.pulseAskAiPrompt', {
                    title: item.title,
                    summary: item.summary,
                  })
                )
              }}
            />
          </div>
        ) : null}
        <div className="toast-root" aria-live="polite">
          {toasts.map((toast) => (
            <div className="toast" key={toast.id}>
              {toast.message}
            </div>
          ))}
        </div>
      </div>
    </MobileContext.Provider>
  )
}
