import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, SlidersHorizontal, Trash2 } from 'lucide-react'

import { api } from '../../../src/crazygame/api'
import type { PortfolioSummary } from '../../../src/crazygame/types'
import { Sheet } from '../components/ui'
import { useMobile } from '../context'

export function PortfolioFormSheet({
  mode,
  portfolio,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit'
  portfolio?: PortfolioSummary
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { openModal, notify } = useMobile()
  const [name, setName] = useState(portfolio?.name ?? '')
  const [description, setDescription] = useState(portfolio?.description ?? '')
  const [capital, setCapital] = useState(
    portfolio?.capital != null ? String(portfolio.capital) : ''
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'create') {
        await api.createPortfolio({
          name: name.trim(),
          description: description.trim().slice(0, 50),
          capital: capital ? Number(capital) : null,
          instrument_ids: [],
        })
      } else if (portfolio) {
        await api.updatePortfolio(portfolio.id, {
          name: name.trim(),
          description: description.trim().slice(0, 50),
          capital: capital ? Number(capital) : null,
        })
      }
      onSaved()
      onClose()
      notify(t('mobile.saved'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common.unknownError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={mode === 'create' ? t('portfolios.newPortfolio') : t('portfolios.editTitle')}
      subtitle={mode === 'create' ? t('portfolios.newHint') : portfolio?.name}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !name.trim()}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      {error ? <p className="form-error">{error}</p> : null}
      <div className="form-section">
        <div className="field">
          <label>{t('portfolios.nameLabel')}</label>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('portfolios.newPortfolio')}
          />
        </div>
        <div className="field">
          <label>{t('portfolios.createDescription')}</label>
          <textarea
            rows={2}
            maxLength={50}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className="field">
          <label>{t('portfolios.capitalLabel')}</label>
          <input
            inputMode="decimal"
            value={capital}
            onChange={(event) => setCapital(event.target.value)}
            placeholder="0.00"
          />
        </div>
        <p className="sheet-note">{t('portfolios.scopeFromFirstTrade')}</p>
        {mode === 'edit' && portfolio ? (
          <button
            type="button"
            className="btn btn-danger btn-block"
            onClick={() => openModal({ type: 'deletePortfolio', portfolio })}
          >
            <Trash2 size={15} />
            {t('portfolios.deleteConfirm')}
          </button>
        ) : null}
      </div>
    </Sheet>
  )
}

export function PortfolioMenuSheet({
  portfolio,
  onClose,
}: {
  portfolio: PortfolioSummary
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { openModal } = useMobile()
  return (
    <Sheet title={portfolio.name} subtitle={t('mobile.portfolioActions')} onClose={onClose}>
      <div className="list">
        <button
          type="button"
          className="list-row"
          onClick={() => openModal({ type: 'editPortfolio', portfolio })}
        >
          <span className="row-main">
            <span className="row-title">{t('portfolios.editTitle')}</span>
            <span className="row-sub">{t('portfolios.capitalLabel')}</span>
          </span>
          <Pencil size={16} className="chev" />
        </button>
        {portfolio.report_subscribed ? (
          <button
            type="button"
            className="list-row"
            onClick={() => openModal({ type: 'subscription', portfolio })}
          >
            <span className="row-main">
              <span className="row-title">{t('subscription.configure')}</span>
              <span className="row-sub">{t('alerts.reportRulesHint')}</span>
            </span>
            <SlidersHorizontal size={16} className="chev" />
          </button>
        ) : null}
        <button
          type="button"
          className="list-row"
          onClick={() => openModal({ type: 'deletePortfolio', portfolio })}
        >
          <span className="row-main">
            <span className="row-title" style={{ color: 'var(--rose)' }}>
              {t('portfolios.deleteConfirm')}
            </span>
            <span className="row-sub">{t('portfolios.deleteTitle')}</span>
          </span>
          <Trash2 size={16} className="chev" />
        </button>
      </div>
    </Sheet>
  )
}
