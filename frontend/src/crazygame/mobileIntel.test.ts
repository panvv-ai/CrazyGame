import { describe, expect, it } from 'vitest'

import {
  classifyIntelKind,
  classifyPulseCategory,
  classifyPulseSentiment,
  extractSearchKeyword,
  fetchMarketPulse,
  fetchPortfolioIntel,
  parseBochaResults,
  parseEastmoneyAnnouncements,
  parseEastmoneyFastNews,
  parseEastmoneyNewsJsonp,
  parseTavilyResults,
  rankHoldingIntel,
  rankMarketPulse,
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

  it('classifies market pulse sentiment and category deterministically', () => {
    expect(
      classifyPulseSentiment('央行宣布降准释放长期流动性，A股科技板块大涨', '市场情绪回暖')
    ).toBe('bullish')
    expect(
      classifyPulseSentiment('美联储释放鹰派信号引发美股跳水，芯片板块下挫', '避险情绪升温')
    ).toBe('bearish')
    expect(
      classifyPulseSentiment('国家统计局将于明日公布月度经济数据', '市场静待数据披露')
    ).toBe('neutral')

    expect(
      classifyPulseCategory('央行宣布降准降息支持实体经济', '', 'official')
    ).toBe('policy')
    expect(
      classifyPulseCategory('美国非农就业与CPI数据引发美元原油波动', '', 'media')
    ).toBe('macro')
    expect(
      classifyPulseCategory('人工智能与半导体算力板块午后异动拉升', '', 'media')
    ).toBe('sector')
    expect(
      classifyPulseCategory('网传算力芯片大单落地', '市场小作文发酵', 'rumor')
    ).toBe('rumor')
  })

  it('prioritizes watchlist/portfolio matches and backfills up to Top 5 with market events', () => {
    const now = Date.parse('2026-12-18T08:00:00Z')
    const raw: MobileIntelItem[] = [
      {
        title: '央行宣布降准0.25个百分点，释放流动性万亿元',
        summary: '宏观政策发力，提振市场风险偏好。',
        url: 'https://em.test/macro-1',
        source: '财联社',
        published_at: '2026-12-18T07:45:00Z',
        kind: 'official',
      },
      {
        title: '人工智能算力招标超预期，多只AI芯片股涨停',
        summary: '国产算力产业链景气度持续攀升。',
        url: 'https://em.test/ai-1',
        source: '东财7x24快讯',
        published_at: '2026-12-18T07:10:00Z',
        kind: 'media',
      },
      {
        title: '人工智能算力招标超预期，多只AI芯片股涨停！',
        summary: '重复快讯标题应被去重。',
        url: 'https://em.test/ai-1-dup',
        source: '东财7x24快讯',
        published_at: '2026-12-18T07:05:00Z',
        kind: 'media',
      },
      {
        title: '腾讯控股宣布加大回购力度，港股科技指数走强',
        summary: '南向资金连续净流入恒生科技板块。',
        url: 'https://em.test/hk-1',
        source: '东财7x24快讯',
        published_at: '2026-12-18T06:50:00Z',
        kind: 'official',
      },
      {
        title: '国际黄金期货突破新高，避险买盘涌入原油与贵金属',
        summary: '地缘局势与美债收益率波动推升黄金。',
        url: 'https://em.test/macro-2',
        source: '东财7x24快讯',
        published_at: '2026-12-18T06:20:00Z',
        kind: 'media',
      },
      {
        title: '美联储议息纪要放鹰，纳斯达克科技股承压下挫',
        summary: '市场重新定价年内降息节奏。',
        url: 'https://em.test/us-1',
        source: '东财7x24快讯',
        published_at: '2026-12-18T05:30:00Z',
        kind: 'official',
      },
      {
        title: '新能源锂电上游碳酸锂价格企稳反弹',
        summary: '行业排产环比改善。',
        url: 'https://em.test/sector-2',
        source: '东财7x24快讯',
        published_at: '2026-12-18T05:00:00Z',
        kind: 'media',
      },
      {
        title: '旧闻：上周A股成交额回顾',
        summary: '超过72小时应过滤。',
        url: 'https://em.test/stale',
        source: '东财7x24快讯',
        published_at: '2026-12-10T05:00:00Z',
        kind: 'media',
      },
    ]

    const top5 = rankMarketPulse(raw, {
      targets: [
        {
          instrument_id: 11,
          symbol: '515070',
          name: '人工智能ETF华夏',
          market: 'CN',
          asset_type: 'listed_etf',
        },
        {
          instrument_id: 12,
          symbol: '00700',
          name: '腾讯控股',
          market: 'HK',
          asset_type: 'stock',
        },
      ],
      nowMs: now,
      limit: 5,
    })

    expect(top5).toHaveLength(5)
    // User-matched items (AI ETF + Tencent) should be ranked first
    expect(top5[0].matched_names.length).toBeGreaterThan(0)
    expect(top5[1].matched_names.length).toBeGreaterThan(0)
    const matchedIds = top5.slice(0, 2).map((item) => item.matched_instrument_id)
    expect(matchedIds).toContain(11)
    expect(matchedIds).toContain(12)
    // Remaining 3 slots backfilled with market-wide events, excluding stale and near-duplicates
    expect(top5.some((item) => item.url.includes('stale'))).toBe(false)
    expect(top5.filter((item) => item.title.includes('算力招标超预期'))).toHaveLength(1)
    expect(top5.slice(2).every((item) => item.matched_names.length === 0)).toBe(true)
  })

  it('fetches free market pulse Top 5 with provenance metadata and fails open', async () => {
    const http = async (_method: string, url: string) => {
      if (url.includes('getFastNewsList')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              fastNewsList: [
                {
                  title: '央行降准利好落地，A股成交放量拉升',
                  digest: '流动性改善提振情绪。',
                  showTime: '2026-12-18 14:30:00',
                  code: 'p1',
                },
                {
                  title: '美联储暗示放缓降息，美股纳指跳水',
                  digest: '美债收益率走高。',
                  showTime: '2026-12-18 14:10:00',
                  code: 'p2',
                },
              ],
            },
          }),
        }
      }
      if (url.includes('search-api-web.eastmoney.com')) {
        return {
          status: 200,
          body: 'crazygame({"result":{"cmsArticleWebOld":[{"title":"贵州茅台回购进展披露，白酒板块走强","content":"业绩稳健","url":"https://em.test/mt","mediaName":"证券时报","date":"2026-12-18 13:50:00"}]}})',
        }
      }
      return { status: 500, body: '' }
    }

    const payload = await fetchMarketPulse({
      targets: [
        {
          instrument_id: 1,
          symbol: '600519',
          name: '贵州茅台',
          market: 'CN',
          asset_type: 'stock',
        },
      ],
      nowMs: Date.parse('2026-12-18T07:00:00Z'),
      limit: 5,
      http,
    })

    expect(payload.freshness).toBe('live')
    expect(payload.as_of).toBeTruthy()
    expect(payload.source).toBeTruthy()
    expect(payload.items).toHaveLength(3)
    expect(payload.items[0].matched_instrument_id).toBe(1)
    expect(payload.items[0].sentiment).toBe('bullish')
  })

  it('unifies market pulse with configured news settings (Bocha/Tavily and disabled toggle)', async () => {
    const calls: string[] = []
    const http = async (method: string, url: string) => {
      calls.push(`${method} ${url}`)
      if (url.includes('getFastNewsList')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              fastNewsList: [
                {
                  title: '央行宣布降准释放流动性',
                  digest: '提振风险偏好',
                  showTime: '2026-12-18 14:20:00',
                  code: 'f1',
                },
              ],
            },
          }),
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
                    name: '小作文传闻算力龙头拿到海外大单，板块大涨',
                    summary: '市场情绪明显升温',
                    url: 'https://bocha.test/hot-1',
                    siteName: '博查财经',
                    datePublished: '2026-12-18T14:15:00+08:00',
                  },
                ],
              },
            },
          }),
        }
      }
      return { status: 200, body: '{}' }
    }

    const enhanced = await fetchMarketPulse({
      targets: [],
      newsSettings: {
        enabled: true,
        provider: 'bocha',
        api_key: 'bocha-key',
      },
      nowMs: Date.parse('2026-12-18T07:00:00Z'),
      limit: 5,
      http,
    })

    expect(calls.some((call) => call.includes('api.bocha.cn'))).toBe(true)
    expect(enhanced.source).toBe('eastmoney+bocha')
    expect(enhanced.items.some((item) => item.source === '博查财经')).toBe(true)

    const disabledCalls: string[] = []
    const disabled = await fetchMarketPulse({
      targets: [],
      newsSettings: {
        enabled: false,
        provider: 'bocha',
        api_key: 'bocha-key',
      },
      http: async (method, url) => {
        disabledCalls.push(`${method} ${url}`)
        return { status: 200, body: '{}' }
      },
    })
    expect(disabled.disabled).toBe(true)
    expect(disabled.items).toHaveLength(0)
    expect(disabledCalls).toHaveLength(0)
  })
})
