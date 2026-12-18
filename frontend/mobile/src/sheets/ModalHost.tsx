import { useTranslation } from 'react-i18next'

import { api } from '../../../src/crazygame/api'
import type { MarketPulseItem } from '../../../src/crazygame/types'
import { AlertFormSheet, RuleMenuSheet } from './AlertSheets'
import {
  ChannelsModal,
  InstrumentSheet,
  MarketPulseSheet,
  MessageSheet,
  RecognizeSheet,
} from './MiscSheets'
import { PortfolioFormSheet, PortfolioMenuSheet } from './PortfolioSheets'
import { SubscriptionSheet } from './SubscriptionSheet'
import { TradeSheet } from './TradeSheet'
import { ConfirmDialog } from '../components/ui'
import type { ModalState } from '../types'

export function ModalHost({
  modal,
  onClose,
  onSaved,
  notify,
  onAskAi,
  onAskAiPulse,
  registerBack,
}: {
  modal: ModalState
  onClose: () => void
  onSaved: () => void
  notify: (message: string) => void
  onAskAi: (instrumentId: number) => void
  onAskAiPulse: (item: MarketPulseItem) => void
  registerBack: (handler: (() => void) | null) => void
}) {
  const { t } = useTranslation()

  if (modal.type === 'newPortfolio') {
    return <PortfolioFormSheet mode="create" onClose={onClose} onSaved={onSaved} />
  }
  if (modal.type === 'editPortfolio') {
    return (
      <PortfolioFormSheet
        mode="edit"
        portfolio={modal.portfolio}
        onClose={onClose}
        onSaved={onSaved}
      />
    )
  }
  if (modal.type === 'deletePortfolio') {
    return (
      <ConfirmDialog
        title={t('portfolios.deleteTitle')}
        body={t('portfolios.deleteBody', { name: modal.portfolio.name })}
        confirmLabel={t('portfolios.deleteConfirm')}
        danger
        onClose={onClose}
        onConfirm={() => {
          void api
            .removePortfolio(modal.portfolio.id)
            .then(() => {
              onSaved()
              onClose()
              notify(t('mobile.deleted'))
            })
            .catch(() => notify(t('common.unknownError')))
        }}
      />
    )
  }
  if (modal.type === 'trade') {
    return (
      <TradeSheet
        portfolio={modal.portfolio}
        onClose={onClose}
        onSaved={onSaved}
        registerBack={registerBack}
      />
    )
  }
  if (modal.type === 'subscription') {
    return (
      <SubscriptionSheet
        portfolio={modal.portfolio}
        onClose={onClose}
        onSaved={onSaved}
      />
    )
  }
  if (modal.type === 'alertForm') {
    return (
      <AlertFormSheet
        rule={modal.rule}
        presetInstrumentId={modal.presetInstrumentId}
        onClose={onClose}
        onSaved={onSaved}
      />
    )
  }
  if (modal.type === 'channels') {
    return <ChannelsModal onClose={onClose} notify={notify} />
  }
  if (modal.type === 'message') {
    return <MessageSheet message={modal.message} onClose={onClose} />
  }
  if (modal.type === 'pulse') {
    return (
      <MarketPulseSheet
        item={modal.item}
        onClose={onClose}
        onAskAi={onAskAiPulse}
      />
    )
  }
  if (modal.type === 'deleteMessages') {
    return (
      <ConfirmDialog
        title={t('alerts.deleteConfirmTitle')}
        body={t('alerts.deleteConfirmBody')}
        confirmLabel={t('alerts.deleteConfirmLabel')}
        danger
        onClose={onClose}
        onConfirm={() => {
          void api
            .deleteMessages(modal.ids)
            .then(() => {
              onSaved()
              onClose()
              notify(t('mobile.deleted'))
            })
            .catch(() => notify(t('common.unknownError')))
        }}
      />
    )
  }
  if (modal.type === 'instrument') {
    return (
      <InstrumentSheet
        item={modal.item}
        onClose={onClose}
        onAskAi={onAskAi}
      />
    )
  }
  if (modal.type === 'recognize') {
    return (
      <RecognizeSheet
        items={modal.items}
        onClose={onClose}
        onSaved={onSaved}
      />
    )
  }
  if (modal.type === 'ruleMenu') {
    return (
      <RuleMenuSheet rule={modal.rule} onClose={onClose} onSaved={onSaved} />
    )
  }
  if (modal.type === 'portfolioMenu') {
    return (
      <PortfolioMenuSheet portfolio={modal.portfolio} onClose={onClose} />
    )
  }
  if (modal.type === 'removeWatch') {
    return (
      <ConfirmDialog
        title={t('watchlist.removeTitle')}
        body={t('watchlist.removeBody', { name: modal.item.name })}
        confirmLabel={t('watchlist.removeShort')}
        danger
        onClose={onClose}
        onConfirm={() => {
          void api
            .removeWatchlist(modal.item.id)
            .then(() => {
              onSaved()
              onClose()
              notify(t('watchlist.removed'))
            })
            .catch(() => notify(t('common.unknownError')))
        }}
      />
    )
  }
  return null
}
