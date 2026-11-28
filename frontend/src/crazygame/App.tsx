import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import {
  Settings,
} from 'lucide-react'
import { m } from 'motion/react'

import { api } from './api'
import { changeLanguage, default as i18n } from './i18n'
import { PageTransition } from './components/transitions'
import { DisclaimerBanner } from './components/DisclaimerBanner'
import { OverviewPage } from './pages/Overview'
import { WatchlistPage } from './pages/Watchlist'
import { PortfoliosPage } from './pages/Portfolios'
import { AlertsPage } from './pages/Alerts'
import { SettingsPage } from './pages/Settings'
import { Loading } from './components/ui'
import { primaryNavigation } from './navigation'
import { useScrollMemory } from './scroll'
import { useVisiblePolling } from './useVisiblePolling'

const AIPage = lazy(() =>
  import('./pages/AI').then((module) => ({ default: module.AIPage }))
)

function AuroraBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const root = document.documentElement
    let frame = 0
    let width = 0
    let height = 0
    let dpr = 1

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = Math.max(1, Math.round(rect.width * dpr))
      height = Math.max(1, Math.round(rect.height * dpr))
      canvas.width = width
      canvas.height = height
    }

    const draw = (time = 0) => {
      const styles = getComputedStyle(root)
      const colors = [
        styles.getPropertyValue('--color-glow-blue').trim(),
        styles.getPropertyValue('--color-glow-cyan').trim(),
        styles.getPropertyValue('--color-glow-violet').trim(),
        styles.getPropertyValue('--color-glow-white').trim(),
      ]
      const scroll = window.scrollY || 0
      const slowTime = reduceMotion.matches ? 0 : time * 0.000055
      const drift = reduceMotion.matches ? 0 : Math.min(scroll * 0.06, 120) * dpr

      context.clearRect(0, 0, width, height)
      context.globalCompositeOperation = 'screen'
      const blobs = [
        [width * (0.28 + Math.sin(slowTime) * 0.04), height * 0.18 + drift, 0.31, colors[0]],
        [width * (0.72 + Math.cos(slowTime * 1.15) * 0.035), height * 0.27 + drift * 0.75, 0.24, colors[2]],
        [width * (0.52 + Math.sin(slowTime * 0.8 + 1.8) * 0.06), height * 0.12 + drift * 0.5, 0.18, colors[1]],
        [width * (0.5 + Math.cos(slowTime * 0.5) * 0.05), height * 0.08 + drift * 0.35, 0.12, colors[3]],
      ] as const

      for (const [x, y, scale, color] of blobs) {
        const radius = Math.max(width, height) * scale
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, color)
        gradient.addColorStop(1, 'transparent')
        context.fillStyle = gradient
        context.beginPath()
        context.arc(x, y, radius, 0, Math.PI * 2)
        context.fill()
      }
      context.globalCompositeOperation = 'source-over'
    }

    const animate = (time: number) => {
      draw(time)
      if (!reduceMotion.matches) frame = requestAnimationFrame(animate)
    }
    const onScroll = () => {
      root.style.setProperty('--scroll-shift', String(Math.min(window.scrollY || 0, 900)))
      root.style.setProperty(
        '--surface-glint',
        String(22 + Math.min((window.scrollY || 0) * 0.025, 30))
      )
      if (reduceMotion.matches) draw()
    }
    const onMotionChange = () => {
      cancelAnimationFrame(frame)
      if (reduceMotion.matches) {
        draw()
      } else {
        frame = requestAnimationFrame(animate)
      }
    }

    resize()
    onScroll()
    draw()
    if (!reduceMotion.matches) frame = requestAnimationFrame(animate)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', onScroll, { passive: true })
    reduceMotion.addEventListener('change', onMotionChange)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('scroll', onScroll)
      reduceMotion.removeEventListener('change', onMotionChange)
    }
  }, [])

  return (
    <div className="aurora" aria-hidden="true">
      <canvas ref={canvasRef} className="aurora-canvas" />
      <div className="aurora-haze" />
      <div className="aurora-grid" />
      <div className="aurora-horizon" />
      <div className="aurora-noise" />
    </div>
  )
}

export default function App() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const direction = navigationType === 'POP' ? -1 : 1
  const [bannerDismissed, setBannerDismissed] = useState(true)
  const [unread, setUnread] = useState(0)
  useScrollMemory(location.pathname, navigationType)

  function refreshUnread() {
    api
      .inbox(true)
      .then((payload) => setUnread(payload.unread_count))
      .catch(() => undefined)
  }

  useEffect(() => {
    refreshUnread()
    const onInboxChanged = () => refreshUnread()
    window.addEventListener('crazygame:inbox-changed', onInboxChanged)
    return () =>
      window.removeEventListener('crazygame:inbox-changed', onInboxChanged)
  }, [location.pathname])

  useVisiblePolling(refreshUnread, 60_000)

  useEffect(() => {
    api.settings()
      .then((settings) => {
        setBannerDismissed(Boolean(settings.disclaimer_dismissed))
        if (settings.language !== i18n.language) {
          return changeLanguage(settings.language)
        }
      })
      .catch(() => undefined)
  }, [])

  async function dismissBanner() {
    setBannerDismissed(true)
    try {
      const current = await api.settings()
      await api.updateSettings({ ...current, disclaimer_dismissed: true })
    } catch {
      // The banner stays dismissed for this session even if saving fails.
    }
  }

  return (
    <div className={`app-shell ${bannerDismissed ? '' : 'has-banner'}`.trim()}>
      <AuroraBackground />
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img className="brand-logo" src="/icon.svg" alt="" aria-hidden="true" />
          <span className="brand-copy">
            <strong>{t('product.name')}</strong>
            <small>{t('product.tagline')}</small>
          </span>
        </NavLink>
        <nav className="desktop-nav" aria-label={t('nav.primary')}>
          {primaryNavigation.map(({ path, icon: Icon, key, end }) => (
            <NavLink
              key={path}
              to={path}
              end={end}
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <Icon size={16} />
              {t(key)}
              {path === '/portfolios' ? (
                <span className="nav-reco">{t('nav.recommended')}</span>
              ) : null}
              {path === '/alerts' && unread > 0 ? (
                <span
                  className="dot-badge"
                  data-testid="nav-unread"
                  aria-label={t('nav.inbox')}
                >
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-actions">
          <span className="market-status">
            <i />
            {t('product.observing')}
          </span>
          <button
            className="utility-button"
            onClick={() => navigate('/settings')}
            aria-label={t('nav.settings')}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      <DisclaimerBanner dismissed={bannerDismissed} onDismiss={dismissBanner} />

      <main className="main-content">
        <PageTransition routeKey={location.pathname} direction={direction}>
          <Routes location={location}>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/watchlist" element={<WatchlistPage />} />
            <Route path="/portfolios" element={<PortfoliosPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route
              path="/ai"
              element={
                <Suspense fallback={<Loading />}>
                  <AIPage />
                </Suspense>
              }
            />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </PageTransition>
      </main>

      <nav className="mobile-nav" aria-label={t('nav.primary')}>
        {primaryNavigation.map(({ path, icon: Icon, key, end }) => (
          <NavLink
            key={path}
            to={path}
            end={end}
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('crazygame:haptic', {
                  detail: { kind: 'selection' },
                })
              )
            }
            className={({ isActive }) =>
              `mobile-nav-link ${isActive ? 'is-active' : ''}`
            }
          >
            <m.span
              className="mobile-nav-indicator"
              layoutId="mobile-nav-indicator"
              transition={{ type: 'spring', stiffness: 430, damping: 38, mass: 0.7 }}
              aria-hidden="true"
            />
            <Icon size={19} />
            <span>{t(key)}</span>
          </NavLink>
        ))}
      </nav>
      <footer className="app-footer">{t('product.disclaimer')}</footer>
    </div>
  )
}

