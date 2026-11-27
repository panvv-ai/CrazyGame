import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../api'
import i18n from '../i18n'
import { SettingsPage } from './Settings'

vi.mock('../api', () => ({
  api: {
    settings: vi.fn(),
    updateSettings: vi.fn(),
    testAICapabilities: vi.fn(),
    channels: vi.fn(),
    version: vi.fn(),
  },
}))

const settings = {
  language: 'zh-CN',
  ai: {
    base_url: 'https://api.example.com/v1',
    api_key: '••••••••',
    model: 'gpt-4o-mini',
    vision_model: '',
  },
  news: { enabled: true, provider: 'eastmoney', api_key: '' },
  daily_review_channel_ids: [],
  daily_review_enabled: true,
  disclaimer_dismissed: false,
}

function mockAll() {
  vi.mocked(api.settings).mockResolvedValue(settings as never)
  vi.mocked(api.updateSettings).mockResolvedValue(settings as never)
  vi.mocked(api.testAICapabilities).mockResolvedValue({ ok: true } as never)
  vi.mocked(api.channels).mockResolvedValue({ items: [] } as never)
  vi.mocked(api.version).mockResolvedValue({
    version: '1.0.0',
    build_date: '2026-11-27',
  } as never)
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>
  )
}

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('collapses the section nav and remembers it', async () => {
    mockAll()
    const { container } = renderPage()

    fireEvent.click(await screen.findByTestId('settings-nav-toggle'))

    expect(
      container.querySelector('.settings-layout')?.classList.contains('is-collapsed')
    ).toBe(true)
    expect(window.localStorage.getItem('crazygame.settings.nav')).toBe('collapsed')
  })

  it('states the local-only promise under the LLM fields', async () => {
    mockAll()
    renderPage()
    const promise = await screen.findByTestId('llm-promise')
    expect(promise.textContent).toContain(i18n.t('settings.llmPromise'))
  })

  it('saves the language when switching to English', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('lang-en'))

    await waitFor(() => {
      expect(api.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ language: 'en-US' })
      )
    })
  })

  it('states that private data never leaves the machine', async () => {
    mockAll()
    renderPage()
    const intro = await screen.findByTestId('privacy-intro')
    expect(intro.textContent).toContain(i18n.t('settings.privacyIntro'))
  })

  it('renders the notify settings as rows with a single footnote', async () => {
    mockAll()
    renderPage()

    expect(await screen.findAllByTestId('setting-row')).toHaveLength(2)
    expect(screen.getAllByTestId('setting-footnote')).toHaveLength(1)
  })

  it('persists the daily report switch immediately', async () => {
    mockAll()
    renderPage()

    fireEvent.click(await screen.findByTestId('daily-report-off'))

    await waitFor(() => {
      expect(api.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ daily_review_enabled: false })
      )
    })
  })
})
