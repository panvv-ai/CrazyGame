import { describe, expect, it } from 'vitest'

import {
  classifyIntelKind,
  extractSearchKeyword,
  fetchPortfolioIntel,
  parseBochaResults,
  parseEastmoneyAnnouncements,
  parseEastmoneyFastNews,
  parseEastmoneyNewsJsonp,
  parseTavilyResults,
  rankHoldingIntel,
  type MobileIntelItem,
} from './mobileIntel'

describe('mobileIntel helpers', () => {
  it('extracts clean theme keywords for CN ETFs while keeping stock names intact', () => {
    expect(extractSearchKeyword('人工智能ETF华夏', 'listed_etf')).toBe('人工智能')
    expect(extractSearchKeyword('科创芯片ETF嘉实', 'listed_etf')).toBe('科创芯片')
    expect(extractSearchKeyword('红利ETF华泰柏瑞', 'listed_etf')).toBe('红利')
    expect(extractSearchKeyword('沪深300ETF易方达', 'listed_etf')).toBe('沪深300')
    expect(extractSearchKeyword('贵州茅台', 'stock')).toBe('贵州茅台')
  })

  it('parses Eastmoney JSONP news, announcements, and 7x24 fast news', () => {
    const jsonp =
      'crazygame({"result":{"cmsArticleWebOld":[{"title":"<em>人工智能</em>算力需求大增","content":"<p>多地加大智算中心投入。</p>","url":"https://finance.eastmoney.com/a/1.html","mediaName":"财联社","date":"2026-12-18 14:20:00"}]}})'
    const news = parseEastmoneyNewsJsonp(jsonp)
    expect(news).toHaveLength(1)
    expect(news[0].title).toBe('人工智能算力需求大增')
    expect(news[0].summary).toBe('多地加大智算中心投入。')
    expect(news[0].source).toBe('财联社')
    expect(news[0].kind).toBe('official')

    const ann = parseEastmoneyAnnouncements(
      {
        data: {
          list: [
            {
              title: '关于回购股份进展公告',
              art_code: 'AN20261218001',
              notice_date: '2026-12-18 08:00:00',
              columns: [{ column_name: '重大事项' }],
            },
          ],
        },
      },
      '600519'
    )
    expect(ann).toHaveLength(1)
    expect(ann[0].kind).toBe('official')
    expect(ann[0].url).toContain('AN20261218001')

    const fast = parseEastmoneyFastNews({
      data: {
        fastNewsList: [
          {
            title: '网传国产算力芯片大单落地，板块午后异动',
            digest: '市场传闻某头部厂商加单，相关公司暂未公开回应。',
            showTime: '2026-12-18 13:35:00',
            code: '202612180001',
          },
        ],
      },
    })
    expect(fast).toHaveLength(1)
    expect(fast[0].kind).toBe('rumor')
  })

  it('parses Bocha and Tavily search results and flags rumors properly', () => {
    const bocha = parseBochaResults({
      data: {
        webPages: {
          value: [
            {
              name: '小作文传闻国产芯片出口政策调整，科创芯片板块震荡',
              summary: '午盘市场流传相关小作文，引发半导体情绪波动。',
              url: 'https://example.com/b1',
              siteName: '雪球',
              datePublished: '2026-12-18T11:30:00+08:00',
            },
          ],
        },
      },
    })
    expect(bocha).toHaveLength(1)
    expect(bocha[0].kind).toBe('rumor')
    expect(bocha[0].source).toBe('雪球')

    const tavily = parseTavilyResults({
      results: [
        {
          title: 'Chip ETF rallies after earnings guidance beat',
          content: 'Foundry demand accelerates.',
          url: 'https://example.com/t1',
          published_date: '2026-12-18T05:00:00Z',
        },
      ],
    })
    expect(tavily).toHaveLength(1)
    expect(tavily[0].source).toBe('Tavily')
  })

  it('classifies official, media, and rumor items accurately', () => {
    expect(classifyIntelKind('交易所问询函回复公告', '', '公司公告')).toBe('official')
    expect(classifyIntelKind('网传大基金三期加码先进封装', '市场小作文发酵', '东方财富')).toBe('rumor')
    expect(classifyIntelKind('机构看好消费电子温和复苏', '研报点评', '第一财经')).toBe('media')
  })

  it('ranks recent relevant items and filters stale ones (>72h)', () => {
    const now = Date.parse('2026-12-18T08:00:00Z')
    const items: MobileIntelItem[] = [
      {
        title: '旧闻：人工智能上周回顾',
        summary: '一周前的新闻',
        url: 'https://example.com/old',
        source: '东方财富',
        published_at: '2026-12-10T08:00:00Z',
        kind: 'media',
      },
      {
        title: '人工智能算力招标超预期',
        summary: '515070 标的成分股活跃',
        url: 'https://example.com/new',
        source: '财联社',
        published_at: '2026-12-18T06:00:00Z',
        kind: 'official',
      },
    ]
    const ranked = rankHoldingIntel(items, {
      symbol: '515070',
      name: '人工智能ETF华夏',
      keyword: '人工智能',
      industry: '科技',
      concepts: ['算力'],
      nowMs: now,
      limit: 3,
    })
    expect(ranked).toHaveLength(1)
    expect(ranked[0].title).toBe('人工智能算力招标超预期')
  })

  it('fetches free Eastmoney sources plus optional Bocha search and fails open', async () => {
    const calls: string[] = []
    const http = async (
      method: string,
      url: string,
      _headers?: Record<string, string>,
      _body?: string
    ) => {
      calls.push(`${method} ${url}`)
      if (url.includes('getFastNewsList')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              fastNewsList: [
                {
                  title: '网传人工智能算力补贴新政将出台',
                  digest: '市场传闻引发午后拉升',
                  showTime: '2026-12-18 14:10:00',
                  code: 'fast-1',
                },
              ],
            },
          }),
        }
      }
      if (url.includes('search-api-web.eastmoney.com')) {
        return {
          status: 200,
          body: 'crazygame({"result":{"cmsArticleWebOld":[{"title":"人工智能板块成交额放大","content":"资金关注AI算力","url":"https://em.com/1","mediaName":"证券时报","date":"2026-12-18 11:00:00"}]}})',
        }
      }
      if (url.includes('api.bocha.cn')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              webPages: {
                value: [
                  {
                    name: '小作文：某龙头AI服务器订单上修',
                    summary: '传闻刺激人工智能ETF走强',
                    url: 'https://bocha.test/1',
                    siteName: '财经热议',
                    datePublished: '2026-12-18T13:00:00+08:00',
                  },
                ],
              },
            },
          }),
        }
      }
      return { status: 500, body: '' }
    }

    const bundle = await fetchPortfolioIntel({
      holdings: [
        {
          instrument_id: 1,
          symbol: '515070',
          name: '人工智能ETF华夏',
          market: 'CN',
          asset_type: 'listed_etf',
          total_weight_pct: 15.4,
        },
      ],
      newsSettings: {
        enabled: true,
        provider: 'bocha',
        api_key: 'bocha-test-key',
      },
      nowMs: Date.parse('2026-12-18T07:30:00Z'),
      http,
    })

    expect(bundle.enabled).toBe(true)
    expect(bundle.items.length).toBeGreaterThanOrEqual(2)
    expect(bundle.by_holding['515070']?.length).toBeGreaterThanOrEqual(1)
    expect(bundle.items.some((item) => item.kind === 'rumor')).toBe(true)
    expect(calls.some((call) => call.includes('api.bocha.cn'))).toBe(true)
  })
})
