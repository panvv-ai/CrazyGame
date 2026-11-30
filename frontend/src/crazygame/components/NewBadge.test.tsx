import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import '../i18n'
import { NewBadge } from './NewBadge'

const now = new Date('2026-11-27T12:00:00Z')

describe('NewBadge', () => {
  it('marks items created within three days', () => {
    render(<NewBadge createdAt="2026-11-25T12:00:00Z" now={now} />)
    expect(screen.getByText('new')).toBeInTheDocument()
  })

  it('stays hidden for older items', () => {
    const { container } = render(
      <NewBadge createdAt="2026-11-24T00:00:00Z" now={now} />
    )
    expect(container).toBeEmptyDOMElement()
  })
})
