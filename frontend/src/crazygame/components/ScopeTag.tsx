import { useTranslation } from 'react-i18next'

import { SCOPE_LABELS } from '../lib'
import type { PortfolioScope } from '../types'

export function ScopeTag({ scope }: { scope: PortfolioScope }) {
  const { t } = useTranslation()
  const tone =
    scope === 'fund_open_end' ? 'fund' : scope === '' ? 'undecided' : scope
  return <span className={`tag ${tone}`}>{t(SCOPE_LABELS[scope])}</span>
}
