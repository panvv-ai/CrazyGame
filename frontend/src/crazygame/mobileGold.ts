import i18n from './i18n'
import type { Instrument } from './types'

export const SGE_AU9999_SECID = '118.AU9999'
export const SGE_AU9999_SYMBOL = 'AU9999'

interface GoldCatalogEntry {
  symbol: string
  nameKey: string
  aliases: string[]
}

const KW_GOLD = '\u9ec4\u91d1'
const KW_JICUNJIN = '\u79ef\u5b58\u91d1'
const KW_BANK = '\u94f6\u884c'

export const GOLD_CATALOG: GoldCatalogEntry[] = [
  {
    symbol: 'CMB_GOLD',
    nameKey: 'goldCatalog.CMB_GOLD',
    aliases: [
      'cmb',
      'cmb_gold',
      'zhaohang',
      'zhaoshang',
      'gold',
      '\u62db\u884c',
      '\u62db\u5546',
      '\u62db\u5546\u94f6\u884c',
      '\u62db\u884c\u91d1',
      '\u62db\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'ICBC_GOLD',
    nameKey: 'goldCatalog.ICBC_GOLD',
    aliases: [
      'icbc',
      'icbc_gold',
      'gonghang',
      'gongshang',
      'ruyi',
      'gold',
      '\u5de5\u884c',
      '\u5de5\u5546',
      '\u5de5\u5546\u94f6\u884c',
      '\u5982\u610f\u91d1',
      '\u5982\u610f\u91d1\u79ef\u5b58',
      '\u5de5\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'ABC_GOLD',
    nameKey: 'goldCatalog.ABC_GOLD',
    aliases: [
      'abc',
      'abc_gold',
      'nonghang',
      'nongye',
      'cunjintong',
      'gold',
      '\u519c\u884c',
      '\u519c\u4e1a',
      '\u519c\u4e1a\u94f6\u884c',
      '\u5b58\u91d1\u901a',
      '\u519c\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'BOC_GOLD',
    nameKey: 'goldCatalog.BOC_GOLD',
    aliases: [
      'boc',
      'boc_gold',
      'zhonghang',
      'zhongguo',
      'jilijin',
      'gold',
      '\u4e2d\u884c',
      '\u4e2d\u56fd\u94f6\u884c',
      '\u79ef\u5229\u91d1',
      '\u4e2d\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'CCB_GOLD',
    nameKey: 'goldCatalog.CCB_GOLD',
    aliases: [
      'ccb',
      'ccb_gold',
      'jianhang',
      'jianshe',
      'yicunjin',
      'gold',
      '\u5efa\u884c',
      '\u5efa\u8bbe',
      '\u5efa\u8bbe\u94f6\u884c',
      '\u6613\u5b58\u91d1',
      '\u5efa\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'BOCOM_GOLD',
    nameKey: 'goldCatalog.BOCOM_GOLD',
    aliases: [
      'bocom',
      'bocom_gold',
      'jiaohang',
      'jiaotong',
      'gold',
      '\u4ea4\u884c',
      '\u4ea4\u901a',
      '\u4ea4\u901a\u94f6\u884c',
      '\u8d35\u91d1\u5c5e\u94b1\u5305',
      '\u6c83\u5fb7\u91d1',
      '\u4ea4\u884c\u79ef\u5b58\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
      KW_BANK,
    ],
  },
  {
    symbol: 'ALIPAY_GOLD',
    nameKey: 'goldCatalog.ALIPAY_GOLD',
    aliases: [
      'alipay',
      'alipay_gold',
      'zhifubao',
      'gold',
      '\u652f\u4ed8\u5b9d',
      '\u652f\u4ed8\u5b9d\u79ef\u5b58\u91d1',
      '\u8682\u8681\u9ec4\u91d1',
      '\u6512\u91d1',
      KW_JICUNJIN,
      KW_GOLD,
    ],
  },
  {
    symbol: SGE_AU9999_SYMBOL,
    nameKey: 'goldCatalog.AU9999',
    aliases: [
      'au9999',
      'au99.99',
      'sge',
      'spot',
      'gold',
      '\u4e0a\u91d1\u6240',
      '\u4e0a\u6d77\u9ec4\u91d1\u4ea4\u6613\u6240',
      '\u73b0\u8d27\u9ec4\u91d1',
      '\u9ec4\u91d19999',
      '\u8db3\u91d1',
      KW_GOLD,
    ],
  },
]

export function isGoldInstrument(
  instrument: { market?: string; asset_type?: string } | null | undefined
): boolean {
  if (!instrument) return false
  return instrument.market === 'GOLD' || instrument.asset_type === 'gold'
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[\s._-]+/g, '')
}

function toInstrument(entry: GoldCatalogEntry): Instrument {
  return {
    symbol: entry.symbol,
    name: String(i18n.t(entry.nameKey)),
    market: 'GOLD',
    asset_type: 'gold',
    currency: 'CNY',
    quote_mode: 'realtime',
    quote_id: SGE_AU9999_SECID,
  }
}

export function searchGoldCatalog(
  query: string,
  market = '',
  assetType = ''
): Instrument[] {
  if (market && market !== 'GOLD') return []
  if (assetType && assetType !== 'gold') return []
  const trimmed = query.trim()
  if (!trimmed) return []

  const compactQuery = normalizeToken(trimmed)
  const rawTokens = trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((token) => normalizeToken(token))
    .filter(Boolean)

  const scored: Array<{ entry: GoldCatalogEntry; score: number }> = []
  for (const entry of GOLD_CATALOG) {
    const zhName = String(i18n.t(entry.nameKey, { lng: 'zh-CN' }))
    const enName = String(i18n.t(entry.nameKey, { lng: 'en-US' }))
    const fields = [entry.symbol, zhName, enName, ...entry.aliases].map(normalizeToken)
    const haystack = fields.join(' ')

    let score = 0
    if (fields.some((field) => field === compactQuery)) {
      score = 100
    } else if (fields.some((field) => field.startsWith(compactQuery))) {
      score = 80
    } else if (fields.some((field) => field.includes(compactQuery))) {
      score = 60
    } else if (
      rawTokens.length > 1 &&
      rawTokens.every((token) => haystack.includes(token))
    ) {
      score = 50
    } else if (
      compactQuery.length >= 2 &&
      fields.some((field) => field.length >= 2 && compactQuery.includes(field))
    ) {
      // Match compound bank+gold queries against multiple aliases
      const matched = fields.filter(
        (field) => field.length >= 2 && compactQuery.includes(field)
      )
      if (matched.length >= 2) score = 70
    }

    if (score > 0) scored.push({ entry, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.map((item) => toInstrument(item.entry))
}

/**
 * Evaluates SGE / Chinese bank gold accumulation regular trading hours in Asia/Shanghai:
 * - Day sessions (Mon–Fri): 09:00–11:30, 13:30–15:30
 * - Night session: Mon–Fri 20:00–24:00, continuing Tue–Sat 00:00–02:30
 * - Closed: Sat after 02:30, all of Sun, and Mon 00:00–09:00
 */
export function isGoldMarketOpen(now: Date = new Date()): boolean {
  const shanghaiMs = now.getTime() + 8 * 60 * 60 * 1000
  const shanghai = new Date(shanghaiMs)
  const day = shanghai.getUTCDay() // 0=Sun, 1=Mon, ..., 6=Sat
  const minutes = shanghai.getUTCHours() * 60 + shanghai.getUTCMinutes()

  // Early morning continuation of previous night's session (Tue–Sat 00:00–02:30)
  if (day >= 2 && day <= 6 && minutes < 2 * 60 + 30) {
    return true
  }
  // Weekends (Saturday after 02:30 and all of Sunday) are closed
  if (day === 0 || day === 6) {
    return false
  }
  // Weekday day sessions: 09:00–11:30 and 13:30–15:30
  if (minutes >= 9 * 60 && minutes < 11 * 60 + 30) {
    return true
  }
  if (minutes >= 13 * 60 + 30 && minutes < 15 * 60 + 30) {
    return true
  }
  // Weekday night session: 20:00–24:00
  if (minutes >= 20 * 60) {
    return true
  }
  return false
}
