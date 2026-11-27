import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import {
  AggregateCard,
  InboxCard,
  InsightCard,
  MoversCard,
  RankingCard,
} from '../components/OverviewCards'
import { Button, PageHeader } from '../components/ui'

export function OverviewPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <>
      <PageHeader
        eyebrow={t('overview.eyebrow')}
        title={t('nav.overview')}
        subtitle={t('overview.subtitle')}
        action={
          <>
            <Button variant="secondary" onClick={() => navigate('/portfolios')}>
              {t('overview.openGroups')}
            </Button>
            <Button variant="primary" onClick={() => navigate('/portfolios')}>
              {t('overview.createGroup')}
            </Button>
          </>
        }
      />

      <div className="row top">
        <AggregateCard />
        <RankingCard />
      </div>

      <div className="row mid">
        <InsightCard />
        <InboxCard />
      </div>

      <div className="row bot">
        <MoversCard />
      </div>
    </>
  )
}
