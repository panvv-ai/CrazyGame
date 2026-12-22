import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { instrumentScope } from './lib'
import { isGoldMarketOpen } from './mobileGold'
import type {
  Instrument,
  PortfolioDetail,
  PortfolioTrade,
  WatchlistItem,
} from './types'

type NativeHttpHandler = (
  method: string,
  url: string,
  headersJson: string
) => { status: number; body: string }

let rawState = ''
let httpHandler: NativeHttpHandler = () => ({ status: 500, body: '' })
const requestedUrls: string[] = []

let mobileApiRequest: typeof import('./mobileApi').mobileApiRequest
let reloadMobileState: typeof import('./mobileApi').reloadMobileState

function resetState() {
  rawState = JSON.stringify({
    version: 1,
    instruments: [],
    watchlist: [],
    groups: [],
    holdings: [],
    alerts: [],
    alert_hits: [],
    channels: [],
    portfolios: [],
    portfolio_trades: [],
    portfolio_reports: [],
    inbox: [],
    settings: {
      language: 'zh-CN',
      ai: { base_url: '', api_key: '', model: '', vision_model: '' },
      news: { enabled: false, provider: 'eastmoney', api_key: '' },
    },
    quotes: {},
    series: {},
    reviews: [],
    reports: [],
    sessions: [],
    next_ids: {},
  })
  reloadMobileState?.()
}

beforeAll(async () => {
  const bridge = {
    readState: () => rawState,
    writeState: (value: string) => {
      rawState = value
      return true
    },
    getVersion: () => '1.6.6-test',
    request: (id: string, method: string, url: string, headersJson: string) => {
      requestedUrls.push(url)
      const result = httpHandler(method, url, headersJson)
      window.setTimeout(() => {
        window.__crazygameNativeResolve?.(id, JSON.stringify(result))
      }, 0)
    },
    cancelRequest: () => undefined,
    streamAi: () => undefined,
    notify: () => undefined,
    sendNotification: () => '{"ok":false}',
    requestNotificationPermission: () => undefined,
    scheduleAlerts: () => undefined,
    exportState: () => '',
    importState: () => '',
  }
  window.CrazyGameNative = bridge as unknown as Window['CrazyGameNative']
  const mod = await import('./mobileApi')
  mobileApiRequest = mod.mobileApiRequest
  reloadMobileState = mod.reloadMobileState
  resetState()
})

beforeEach(() => {
  requestedUrls.length = 0
  resetState()
  httpHandler = (_method, url) => {
    if (url.includes('searchapi.eastmoney.com')) {
      return {
        status: 200,
        body: JSON.stringify({
          QuotationCodeTable: {
            Data: [
              {
                Code: '518880',
                Name: '华安黄金ETF',
                Classify: 'ETF',
                SecurityTypeName: '基金',
                MarketType: '1',
                QuoteID: '1.518880',
              },
            ],
          },
        }),
      }
    }
    if (url.includes('push2.eastmoney.com/api/qt/stock/get') && url.includes('118.AU9999')) {
      return {
        status: 200,
        body: JSON.stringify({
          data: {
            f43: 77889,
            f57: 'AU9999',
            f58: '黄金9999',
            f59: 2,
            f60: 78958,
            f170: -135,
          },
        }),
      }
    }
    if (url.includes('qt.gtimg.cn/q=sh518880')) {
      const parts = Array(40).fill('0')
      parts[1] = '华安黄金ETF'
      parts[2] = '518880'
      parts[3] = '7.520'
      parts[4] = '7.600'
      parts[32] = '-1.05'
      return {
        status: 200,
        body: `v_sh518880="${parts.join('~')}";`,
      }
    }
    if (url.includes('push2his.eastmoney.com') && url.includes('118.AU9999')) {
      return {
        status: 200,
        body: JSON.stringify({
          data: {
            klines: [
              '2026-12-18,792.82',
              '2026-12-21,789.58',
              '2026-12-22,778.00',
            ],
          },
        }),
      }
    }
    if (url.includes('push2his.eastmoney.com') && url.includes('1.518880')) {
      return {
        status: 200,
        body: JSON.stringify({
          data: {
            klines: [
              '2026-12-18,7.620',
              '2026-12-21,7.600',
              '2026-12-22,7.520',
            ],
          },
        }),
      }
    }
    return { status: 404, body: '' }
  }
})

describe('mobile gold & bank accumulation support', () => {
  it('returns all 8 built-in gold instruments and merges with remote ETF results', async () => {
    const allGold = await mobileApiRequest<{ items: Instrument[] }>(
      '/instruments/search?q=' + encodeURIComponent('黄金')
    )
    const symbols = allGold.items.map((item) => item.symbol)
    expect(symbols).toEqual(
      expect.arrayContaining([
        'AU9999',
        'CMB_GOLD',
        'ICBC_GOLD',
        'ABC_GOLD',
        'BOC_GOLD',
        'CCB_GOLD',
        'BOCOM_GOLD',
        'ALIPAY_GOLD',
        '518880',
      ])
    )

    const cmb = await mobileApiRequest<{ items: Instrument[] }>(
      '/instruments/search?q=' + encodeURIComponent('招行积存金')
    )
    expect(cmb.items[0]?.symbol).toBe('CMB_GOLD')
    expect(cmb.items[0]?.market).toBe('GOLD')
    expect(cmb.items[0]?.asset_type).toBe('gold')

    const alipay = await mobileApiRequest<{ items: Instrument[] }>(
      '/instruments/search?q=' + encodeURIComponent('支付宝积存金')
    )
    expect(alipay.items[0]?.symbol).toBe('ALIPAY_GOLD')

    // Still returns local gold items even if remote Eastmoney search fails
    httpHandler = () => ({ status: 503, body: '' })
    const offline = await mobileApiRequest<{ items: Instrument[] }>(
      '/instruments/search?q=' + encodeURIComponent('如意金')
    )
    expect(offline.items[0]?.symbol).toBe('ICBC_GOLD')
  })

  it('fetches Au99.99 once for multiple gold watchlist items with accurate freshness labels', async () => {
    await mobileApiRequest<WatchlistItem>('/watchlist', {
      method: 'POST',
      body: JSON.stringify({
        symbol: 'CMB_GOLD',
        name: '招商银行积存金',
        market: 'GOLD',
        asset_type: 'gold',
        currency: 'CNY',
        quote_mode: 'realtime',
        quote_id: '118.AU9999',
        kind: 'gold',
      }),
    })
    await mobileApiRequest<WatchlistItem>('/watchlist', {
      method: 'POST',
      body: JSON.stringify({
        symbol: 'AU9999',
        name: '上金所现货 Au99.99',
        market: 'GOLD',
        asset_type: 'gold',
        currency: 'CNY',
        quote_mode: 'realtime',
        quote_id: '118.AU9999',
        kind: 'gold',
      }),
    })

    const quoted = await mobileApiRequest<{ items: WatchlistItem[] }>('/quotes')
    expect(quoted.items).toHaveLength(2)
    expect(instrumentScope(quoted.items[0])).toBe('gold')

    const cmb = quoted.items.find((item) => item.symbol === 'CMB_GOLD')
    const spot = quoted.items.find((item) => item.symbol === 'AU9999')
    expect(cmb?.quote?.current_price).toBe(778.89)
    expect(cmb?.quote?.previous_close).toBe(789.58)
    expect(cmb?.quote?.change_pct).toBe(-1.35)
    expect(cmb?.quote?.name).toBe('招商银行积存金')
    expect(cmb?.quote?.freshness).toBe('reference')
    expect(cmb?.quote?.source).toBe('sge_au9999')

    expect(spot?.quote?.current_price).toBe(778.89)
    expect(spot?.quote?.freshness).toBe('live')

    const goldRequests = requestedUrls.filter((url) => url.includes('118.AU9999'))
    expect(goldRequests).toHaveLength(1)
  })

  it('allows mixing bank gold accumulation and listed gold ETF in one portfolio', async () => {
    const created = await mobileApiRequest<PortfolioDetail>('/portfolios', {
      method: 'POST',
      body: JSON.stringify({
        name: '黄金',
        description: '招行积存金 + 黄金ETF',
        capital: 50000,
        instrument_ids: [],
      }),
    })

    const goldBuy = await mobileApiRequest<PortfolioTrade>(
      `/portfolios/${created.id}/trades`,
      {
        method: 'POST',
        body: JSON.stringify({
          instrument: {
            symbol: 'CMB_GOLD',
            name: '招商银行积存金',
            market: 'GOLD',
            asset_type: 'gold',
          },
          side: 'buy',
          trade_date: '2026-12-18',
          input_mode: 'shares',
          quantity: 10,
          price: 795,
        }),
      }
    )
    expect(goldBuy.quantity).toBe(10)
    expect(goldBuy.amount).toBe(7950)

    const etfBuy = await mobileApiRequest<PortfolioTrade>(
      `/portfolios/${created.id}/trades`,
      {
        method: 'POST',
        body: JSON.stringify({
          instrument: {
            symbol: '518880',
            name: '华安黄金ETF',
            market: 'CN',
            asset_type: 'listed_etf',
          },
          side: 'buy',
          trade_date: '2026-12-18',
          input_mode: 'shares',
          quantity: 1000,
          price: 7.62,
        }),
      }
    )
    expect(etfBuy.amount).toBe(7620)

    const detail = await mobileApiRequest<PortfolioDetail>(`/portfolios/${created.id}`)
    expect(detail.scope).toBe('cn')
    expect(detail.currency).toBe('CNY')
    expect(detail.position_count).toBe(2)
    expect(detail.market_value).toBeCloseTo(10 * 778.89 + 1000 * 7.52, 2)

    const series = await mobileApiRequest<{
      points: Array<{ date: string; value: number }>
    }>(`/portfolios/${created.id}/series?days=365`)
    expect(series.points.length).toBe(3)
  })

  it('evaluates SGE/bank gold trading hours accurately including night sessions', () => {
    // Asia/Shanghai (+08:00) timestamps
    expect(isGoldMarketOpen(new Date('2026-12-21T01:00:00+08:00'))).toBe(false) // Mon early morning (Sun has no night session)
    expect(isGoldMarketOpen(new Date('2026-12-21T09:30:00+08:00'))).toBe(true) // Mon morning session
    expect(isGoldMarketOpen(new Date('2026-12-21T12:30:00+08:00'))).toBe(false) // Mon midday break
    expect(isGoldMarketOpen(new Date('2026-12-21T14:30:00+08:00'))).toBe(true) // Mon afternoon session
    expect(isGoldMarketOpen(new Date('2026-12-21T16:00:00+08:00'))).toBe(false) // Mon after day close
    expect(isGoldMarketOpen(new Date('2026-12-21T21:00:00+08:00'))).toBe(true) // Mon night session
    expect(isGoldMarketOpen(new Date('2026-12-22T01:30:00+08:00'))).toBe(true) // Tue early morning (Mon night continuation)
    expect(isGoldMarketOpen(new Date('2026-12-22T02:30:00+08:00'))).toBe(false) // Tue after night close
    expect(isGoldMarketOpen(new Date('2026-12-26T01:30:00+08:00'))).toBe(true) // Sat early morning (Fri night continuation)
    expect(isGoldMarketOpen(new Date('2026-12-26T10:00:00+08:00'))).toBe(false) // Sat daytime
    expect(isGoldMarketOpen(new Date('2026-12-27T21:00:00+08:00'))).toBe(false) // Sun night
  })
})
