import { describe, expect, it, vi } from 'vitest'

import { api } from './api'

function mockFetch(body: unknown) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input))
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
  )
  return calls
}

describe('api client', () => {
  it('searches instruments with a single query parameter', async () => {
    const calls = mockFetch({ items: [] })
    await api.search('腾讯')
    expect(calls[0]).toBe(`/api/instruments/search?q=${encodeURIComponent('腾讯')}`)
  })

  it('requests the day ranking sort', async () => {
    const calls = mockFetch({ items: [] })
    await api.overviewRanking('day')
    expect(calls[0]).toBe('/api/overview/ranking?sort=day')
  })

  it('requests unread messages only when asked', async () => {
    const calls = mockFetch({ items: [], unread_count: 0 })
    await api.inbox(true)
    expect(calls[0]).toBe('/api/inbox?unread=1')
  })

  it('returns null for an empty 204 response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 }))
    )
    await expect(api.overviewInsight()).resolves.toBeNull()
  })
})
