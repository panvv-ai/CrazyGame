import { describe, expect, it } from 'vitest'

import {
  analyzePortfolioReport,
  buildFeishuReportCard,
  buildStructuredReport,
  clampNewPositionWeights,
  parseReportNarrative,
  renderPortfolioReport,
  reportNarrativeMessages,
  reportNarrativeRepairMessages,
  type ReportAnalysisInput,
  type ReportHoldingInput,
} from './portfolioReport'
import type { PortfolioIntelBundle } from './mobileIntel'
import type { PortfolioReport } from './types'

function history(start: number, dailyReturn: number, days = 80) {
  const points: Array<{ date: string; value: number }> = []
  let value = start
  for (let index = 0; index < days; index += 1) {
    const date = new Date(Date.UTC(2026, 0, 1 + index))
      .toISOString()
      .slice(0, 10)
    const wave = index % 2 === 0 ? dailyReturn : -dailyReturn * 0.6
    value = value * (1 + wave)
    points.push({ date, value })
  }
  return points
}

function holding(overrides: Partial<ReportHoldingInput> = {}): ReportHoldingInput {
  return {
    instrument_id: 1,
    name: 'A',
    symbol: 'AAA',
    market: 'US',
    asset_type: 'stock',
    quantity: 100,
    average_cost: 10,
    current_price: 10,
    market_value: 1000,
    weight: 1,
    change_pct: 0,
    history: history(10, 0.01),
    ...overrides,
  }
}

function input(overrides: Partial<ReportAnalysisInput> = {}): ReportAnalysisInput {
  return {
    currency: 'USD',
    scope: 'us',
    trade_date: '2026-12-18',
    market_value: 1000,
    total_value: 1000,
    cash: 0,
    day_pnl: 0,
    day_pnl_pct: 0,
    total_pnl_pct: 10,
    holdings: [holding()],
    trades: [],
    ...overrides,
  }
}

const t = (key: string, params?: Record<string, string | number>) =>
  `${key}${params ? `:${JSON.stringify(params)}` : ''}`

function payload(
  analysis: ReturnType<typeof analyzePortfolioReport>
): PortfolioReport['payload'] {
  return {
    market_value: 4304.1,
    total_value: 17840.2,
    day_pnl: 34.7,
    day_pnl_pct: 0.81,
    total_pnl_pct: -42.34,
    position_ratio: 0.241,
    streak: 1,
    ranking_position: 1,
    ranking_total: 2,
    fund_freshness: 'official_nav',
    members: [],
    analysis,
  }
}

const sampleIntel: PortfolioIntelBundle = {
  enabled: true,
  provider: 'eastmoney',
  fetched_at: '2026-12-18T07:30:00Z',
  items: [
    {
      title: '网传国产算力芯片大单落地，人工智能ETF午后异动',
      summary: '市场小作文引发短线情绪升温，相关公司尚未正式回应。',
      url: 'https://finance.eastmoney.com/a/1.html',
      source: '东财7x24快讯',
      published_at: '2026-12-18T05:30:00Z',
      kind: 'rumor',
      holding_symbol: '515070',
      holding_name: '人工智能ETF华夏',
    },
  ],
  by_holding: {
    '515070': [
      {
        title: '网传国产算力芯片大单落地，人工智能ETF午后异动',
        summary: '市场小作文引发短线情绪升温，相关公司尚未正式回应。',
        url: 'https://finance.eastmoney.com/a/1.html',
        source: '东财7x24快讯',
        published_at: '2026-12-18T05:30:00Z',
        kind: 'rumor',
        holding_symbol: '515070',
        holding_name: '人工智能ETF华夏',
      },
    ],
  },
  limitations: [],
}

describe('portfolio report analysis', () => {
  it('flags heavily correlated holdings as overlap', () => {
    const analysis = analyzePortfolioReport(
      input({
        market_value: 2000,
        total_value: 2000,
        holdings: [
          holding({ instrument_id: 1, name: 'Micron', market_value: 1000, weight: 0.5 }),
          holding({
            instrument_id: 2,
            name: 'Nvidia',
            symbol: 'NVDA',
            market_value: 1000,
            weight: 0.5,
            history: history(20, 0.01),
          }),
        ],
      })
    )
    expect(analysis.correlations[0]?.rho).toBeCloseTo(1, 5)
    expect(analysis.factors.some((factor) => factor.key === 'factor.overlap')).toBe(true)
  })

  it('scores a single-holding portfolio as unhealthy', () => {
    const analysis = analyzePortfolioReport(
      input({
        market_value: 10000,
        total_value: 10000,
        holdings: [holding({ market_value: 10000 })],
      })
    )
    expect(analysis.health_score).toBeLessThan(60)
    expect(analysis.health_grade).toBe('unhealthy')
    expect(analysis.factors.some((factor) => factor.key === 'factor.top1')).toBe(true)
  })

  it('filters trivial tiny trims (<500 CNY or <2% delta) into watch observations', () => {
    const analysis = analyzePortfolioReport(
      input({
        currency: 'CNY',
        scope: 'cn',
        market_value: 4304.1,
        total_value: 17840.2,
        cash: 13536.1,
        holdings: [
          holding({
            instrument_id: 1,
            name: '人工智能ETF华夏',
            symbol: '515070',
            market: 'CN',
            asset_type: 'listed_etf',
            current_price: 0.86,
            market_value: 2747.4,
            weight: 0.638,
          }),
          holding({
            instrument_id: 2,
            name: '科创芯片ETF嘉实',
            symbol: '588200',
            market: 'CN',
            asset_type: 'listed_etf',
            current_price: 0.91,
            market_value: 1556.7,
            weight: 0.362,
            history: history(1, 0.015),
          }),
        ],
      })
    )
    // 人工智能ETF华夏 delta is ~7% (~1245 CNY) -> stays as a real trim action
    expect(analysis.rebalance_actions.map((item) => item.symbol)).toEqual(['515070'])
    // 科创芯片ETF嘉实 delta is only ~0.3% (~45 CNY) -> filtered out from forced trims
    expect(analysis.rebalance_actions.some((item) => item.symbol === '588200')).toBe(false)
    expect(analysis.watch_actions.some((item) => item.symbol === '588200')).toBe(true)
  })

  it('computes diff against previous report and detects unchanged structure', () => {
    const analysis = analyzePortfolioReport(
      input({
        market_value: 10000,
        total_value: 10000,
        holdings: [holding({ symbol: 'AAA', market_value: 10000 })],
        previous_report: {
          trade_date: '2026-12-17',
          health_score: 40,
          position_pct: 100,
          holding_symbols: ['AAA'],
        },
      })
    )
    expect(analysis.diff?.prev_trade_date).toBe('2026-12-17')
    expect(analysis.diff?.score_delta).toBe(analysis.health_score - 40)
  })

  it('puts rebalance advice before metrics, omits cliché pathLine, and omits trade review when no trades', () => {
    const analysis = analyzePortfolioReport(input())
    const structured = buildStructuredReport({
      name: '场内ETF',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      intel: sampleIntel,
      t,
    })
    const markdown = renderPortfolioReport({
      name: '场内ETF',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      structured,
      t,
    })
    expect(markdown).not.toContain('mobile.report.pathLine')
    expect(markdown).not.toContain('mobile.report.noTrades')
    expect(markdown).not.toContain('mobile.report.tradesReviewTitle')
    const rebalanceIndex = markdown.indexOf('mobile.report.rebalanceTitle')
    const metricsIndex = markdown.indexOf('mobile.report.positionTitle')
    expect(rebalanceIndex).toBeGreaterThan(-1)
    expect(metricsIndex).toBeGreaterThan(rebalanceIndex)
    expect(markdown).toContain('mobile.report.intelTitle')
  })

  it('includes trade review section when trades exist today', () => {
    const analysis = analyzePortfolioReport(
      input({
        trades: [
          {
            instrument_id: 1,
            name: '人工智能ETF华夏',
            symbol: '515070',
            side: 'sell',
            quantity: 500,
            amount: 430,
            trade_date: '2026-12-18',
          },
        ],
      })
    )
    const structured = buildStructuredReport({
      name: '场内ETF',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      narrative: {
        action_level: 'rebalance',
        headline: '今日小幅兑现科技仓位，但组合重叠度仍偏高',
        action_items: [],
        today_trades_review: '今日卖出人工智能ETF华夏，有助于缓解单一科技敞口压力。',
        intel_highlights: [],
        structure_summary: '仓位仍集中在高波动成长方向。',
        new_positions: [],
      },
      t,
    })
    const markdown = renderPortfolioReport({
      name: '场内ETF',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      structured,
      t,
    })
    expect(markdown).toContain('mobile.report.tradesReviewTitle')
    expect(markdown).toContain('今日卖出人工智能ETF华夏')
  })

  it('parses v2 structured narrative JSON, strips today_trades_review if no trades, and clamps weights', () => {
    const parsed = parseReportNarrative(
      '```json\n' +
        JSON.stringify({
          action_level: 'rebalance',
          headline: '算力传闻催化科技反弹，借反抽控单一敞口',
          action_items: [
            {
              action: 'trim',
              priority: 'high',
              target: '人工智能ETF华夏',
              symbol: '515070',
              summary: '借传闻反弹分批减至 8.4%',
              detail: '午后网传算力大单带动修复，但尚未证实且与芯片高度重叠，宜趁反弹降集中度。',
              catalyst_kind: 'rumor',
            },
          ],
          today_trades_review: '今日未做交易',
          intel_highlights: [
            {
              target: '人工智能ETF华夏',
              title: '网传国产算力芯片大单落地',
              source: '东财7x24快讯',
              kind: 'rumor',
              impact: 'rumor',
              note: '传闻待核实，谨防情绪脉冲后回落。',
            },
          ],
          structure_summary: '高相关科技仓位偏集中，现金闲置较多。',
          new_positions: [
            {
              industry: '高股息红利',
              weight_pct: 30,
              reason: '与科技成长低相关，平滑回撤。',
              instruments: [{ name: '红利ETF华泰柏瑞', symbol: '510880' }],
            },
          ],
        }) +
        '\n```'
    )
    expect(parsed?.headline).toContain('算力传闻')
    expect(parsed?.action_items).toHaveLength(1)
    expect(parsed?.intel_highlights?.[0]?.kind).toBe('rumor')
    const clamped = clampNewPositionWeights(parsed?.new_positions ?? [], 8, 10)
    expect(clamped[0].weight_pct).toBe(8)
  })

  it('includes news intel and forbids horse-race commentary in LLM prompt', () => {
    const analysis = analyzePortfolioReport(input())
    const messages = reportNarrativeMessages(
      '场内ETF',
      payload(analysis),
      '请使用简体中文输出。',
      analysis,
      sampleIntel
    )
    expect(messages[0].content).toContain('evening investment research')
    expect(messages[0].content).toContain('rumor')
    expect(messages[1].content).toContain('515070')
    expect(messages[1].content).toContain('网传国产算力芯片大单落地')
  })

  it('builds a valid Feishu Interactive Card JSON 2.0 with colored header, actions, and collapsible details', () => {
    const analysis = analyzePortfolioReport(input())
    const structured = buildStructuredReport({
      name: '场内ETF',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      intel: sampleIntel,
      t,
    })
    const card = buildFeishuReportCard({
      name: '场内ETF',
      tradeDate: '2026-12-18',
      currency: 'CNY',
      payload: payload(analysis),
      analysis,
      structured,
      t,
    })
    expect(card.schema).toBe('2.0')
    expect(card.header.template).toBe('red')
    expect(card.header.title.content).toContain('场内ETF')
    const elements = card.body.elements as Array<{ tag: string }>
    expect(elements.some((el) => el.tag === 'column_set')).toBe(true)
    expect(elements.some((el) => el.tag === 'collapsible_panel')).toBe(true)
    const serialized = JSON.stringify(card)
    expect(serialized).toContain('<font color=')
    expect(serialized).not.toContain('mobile.report.pathLine')
  })

  it('carries previous headline and industries into anti-repeat memory and builds JSON repair prompt', () => {
    const analysis = analyzePortfolioReport(
      input({
        market_value: 10000,
        total_value: 10000,
        holdings: [holding({ symbol: 'AAA', market_value: 10000 })],
        previous_report: {
          trade_date: '2026-12-17',
          health_score: 40,
          position_pct: 100,
          holding_symbols: ['AAA'],
          prev_headline: '科技双核高位震荡，建议控制集中度',
          prev_new_industries: ['高股息红利', '国债ETF'],
        },
      })
    )
    expect(analysis.diff?.prev_headline).toBe('科技双核高位震荡，建议控制集中度')
    expect(analysis.diff?.prev_new_industries).toEqual(['高股息红利', '国债ETF'])

    const messages = reportNarrativeMessages(
      '场内ETF',
      payload(analysis),
      '请使用专业精炼的中文投研晚报口吻输出。',
      analysis
    )
    expect(messages[0].content).toContain('never repeat')
    expect(messages[1].content).toContain('科技双核高位震荡，建议控制集中度')
    expect(messages[1].content).toContain('高股息红利')

    const repair = reportNarrativeRepairMessages('{"headline": "broken', '请使用中文')
    expect(repair).toHaveLength(2)
    expect(repair[0].content).toContain('valid JSON')
    expect(repair[1].content).toContain('{"headline": "broken')
  })
})
