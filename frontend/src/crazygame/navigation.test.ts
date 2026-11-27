import { describe, expect, it } from 'vitest'

import { primaryNavigation } from './navigation'

describe('primary navigation', () => {
  it('keeps the product loop in the primary bar', () => {
    expect(primaryNavigation.map((item) => item.path)).toEqual([
      '/',
      '/watchlist',
      '/portfolios',
      '/ai',
      '/alerts',
    ])
  })

  it('keeps settings in the utility controls', () => {
    expect(primaryNavigation.some((item) => item.path === '/settings')).toBe(false)
  })
})
