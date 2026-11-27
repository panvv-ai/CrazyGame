import { useTranslation } from 'react-i18next'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

interface NewBadgeProps {
  createdAt?: string | null
  now?: Date
}

export function NewBadge({ createdAt, now = new Date() }: NewBadgeProps) {
  const { t } = useTranslation()
  if (!createdAt) return null
  const created = new Date(createdAt)
  if (Number.isNaN(created.getTime())) return null
  if (now.getTime() - created.getTime() > WEEK_MS) return null
  return <span className="badge-new">{t('common.newLabel')}</span>
}
