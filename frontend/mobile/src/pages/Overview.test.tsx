import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '../../../src/crazygame/api'
import '../../../src/crazygame/i18n'
import type { MarketPulsePayload } from '../../../src/crazygame/types'
import { MobileContext, type MobileContextValue } from '../context'
import { Overview } from './Overview'

vi.mock('../../../src/crazygame/api', () => ({
  api: {
    overviewRanking: vi.fn(),
    overviewInsight: vi.fn(),
    overviewPulse: vi.fn(),
    inbox: vi.fn(),
    watchlistMovers: vi.fn(),
  },
}))

const pulsePayload: MarketPulsePayload = {
  as_of: '2026-12-18T07:00:00Z',
  source: 'eastmoney_fastnews',
  freshness: 'live',
  items: [
    {
      id: 'pulse-1',
      title: '人工智能算力招标超预期，多只AI芯片股涨停',
      summary: '国产算力产业链景气度持续攀升，资金情绪显著回暖。',
      url: 'https://em.test/1',
      source: '东财7x24快讯',
      published_at: '2026-12-18T06:50:00Z',
      sentiment: 'bullish',
      category: 'sector',
      kind: 'media',
      scope_tags: ['CN'],
      matched_names: ['人工智能'],
      matched_instrument_id: 11,
      score: 92,
    },
    {
      id: 'pulse-2',
      title: '美联储释放鹰派信号，纳指承压下挫',
      summary: '市场重新定价年内降息节奏。',
      url: 'https://em.test/2',
      source: '财联社',
      published_at: '2026-12-18T06:30:00Z',
      sentiment: 'bearish',
      category: 'policy',
      kind: 'official',
      scope_tags: ['US', 'MACRO'],
      matched_names: [],
      matched_instrument_id: null,
      score: 84,
    },
  ],
}

function renderOverview(openModal = vi.fn()) {
  const ctx: MobileContextValue = {
    t: ((key: string) => key) as never,
    language: 'zh-CN',
    notify: vi.fn(),
    refreshKey: 0,
    bump: vi.fn(),
    openModal,
    closeModal: vi.fn(),
    settings: null,
    setSettings: vi.fn(),
    unread: 0,
    refreshUnread: vi.fn(),
    showDisclaimer: false,
    dismissDisclaimer: vi.fn(),
    scrollRef: { current: null },
  }
  return render(
    <MobileContext.Provider value={ctx}>
      <Overview
        onOpenPortfolio={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    </MobileContext.Provider>
  )
}

describe('Mobile Overview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.overviewRanking).mockResolvedValue({ items: [] })
    vi.mocked(api.overviewInsight).mockResolvedValue(null)
    vi.mocked(api.overviewPulse).mockResolvedValue(pulsePayload)
  })

  it('removes unread inbox and watchlist movers sections and renders Top 5 horizontal pulse cards', async () => {
    const openModal = vi.fn()
    renderOverview(openModal)

    const cardTitle = await screen.findByText('人工智能算力招标超预期，多只AI芯片股涨停')
    expect(cardTitle).toBeInTheDocument()
    expect(screen.getByText('美联储释放鹰派信号，纳指承压下挫')).toBeInTheDocument()

    // Removed sections should not exist and their APIs should not be called
    expect(screen.queryByText('今日未读日报')).not.toBeInTheDocument()
    expect(screen.queryByText('自选异动')).not.toBeInTheDocument()
    expect(api.inbox).not.toHaveBeenCalled()
    expect(api.watchlistMovers).not.toHaveBeenCalled()

    // Preserves horizontal scroll strip container class used by swipe-blocker
    const strip = document.querySelector('.mover-scroll')
    expect(strip).not.toBeNull()

    // Clicking a card opens the pulse detail sheet modal
    fireEvent.click(cardTitle.closest('button')!)
    expect(openModal).toHaveBeenCalledWith({
      type: 'pulse',
      item: pulsePayload.items[0],
    })
  })

  it('supports manual refresh on the market pulse section', async () => {
    renderOverview()
    await screen.findByText('人工智能算力招标超预期，多只AI芯片股涨停')

    const refreshBtn = screen.getByTestId('pulse-refresh')
    fireEvent.click(refreshBtn)
    expect(api.overviewPulse).toHaveBeenCalledWith(5, true)
  })

  it('shows a disabled hint with settings shortcut when news source is turned off', async () => {
    vi.mocked(api.overviewPulse).mockResolvedValue({
      items: [],
      as_of: '2026-12-18T07:00:00Z',
      source: 'eastmoney',
      freshness: 'live',
      disabled: true,
    })
    renderOverview()
    expect(await screen.findByText('已在设置中关闭资讯与情绪源')).toBeInTheDocument()
  })
})
