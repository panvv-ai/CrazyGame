import { useTranslation } from 'react-i18next'

interface DisclaimerBannerProps {
  dismissed: boolean
  onDismiss: () => void
}

export function DisclaimerBanner({ dismissed, onDismiss }: DisclaimerBannerProps) {
  const { t } = useTranslation()
  if (dismissed) return null
  return (
    <div className="ai-banner" role="note">
      <span className="ico" aria-hidden="true">
        AI
      </span>
      <p>{t('disclaimer.text')}</p>
      <button
        type="button"
        className="banner-close"
        onClick={onDismiss}
        aria-label={t('disclaimer.dismiss')}
      >
        ×
      </button>
    </div>
  )
}
