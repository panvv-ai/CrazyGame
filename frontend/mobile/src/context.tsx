import { createContext, useContext, type RefObject } from 'react'
import type { TFunction } from 'i18next'

import type { AppSettings } from '../../src/crazygame/types'
import type { ModalState } from './types'

export interface MobileContextValue {
  t: TFunction
  language: string
  notify: (message: string) => void
  refreshKey: number
  bump: () => void
  openModal: (modal: ModalState) => void
  closeModal: () => void
  settings: AppSettings | null
  setSettings: (settings: AppSettings) => void
  unread: number
  refreshUnread: () => void
  showDisclaimer: boolean
  dismissDisclaimer: () => void
  scrollRef: RefObject<HTMLDivElement>
}

export const MobileContext = createContext<MobileContextValue | null>(null)

export function useMobile() {
  const value = useContext(MobileContext)
  if (!value) throw new Error('MobileContext is unavailable')
  return value
}
