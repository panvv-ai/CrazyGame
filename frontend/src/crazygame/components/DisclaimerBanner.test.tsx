import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import '../i18n'
import { DisclaimerBanner } from './DisclaimerBanner'

describe('DisclaimerBanner', () => {
  it('renders the AI disclaimer', () => {
    render(<DisclaimerBanner dismissed={false} onDismiss={() => undefined} />)
    expect(screen.getByRole('note')).toBeInTheDocument()
  })

  it('reports dismissal to the caller', () => {
    const onDismiss = vi.fn()
    render(<DisclaimerBanner dismissed={false} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('stays hidden once dismissed', () => {
    const { container } = render(
      <DisclaimerBanner dismissed onDismiss={() => undefined} />
    )
    expect(container).toBeEmptyDOMElement()
  })
})
