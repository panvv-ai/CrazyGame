import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Dialog } from './Dialog'

describe('Dialog', () => {
  it('locks the page scroll while open and restores it on close', () => {
    const { rerender } = render(
      <Dialog open onClose={() => undefined}>
        <p>One</p>
      </Dialog>
    )
    expect(document.documentElement.style.overflow).toBe('hidden')

    rerender(
      <Dialog open={false} onClose={() => undefined}>
        <p>One</p>
      </Dialog>
    )
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('keeps the page locked until the last open dialog closes', () => {
    function Stack({ second }: { second: boolean }) {
      return (
        <>
          <Dialog open onClose={() => undefined}>
            <p>One</p>
          </Dialog>
          <Dialog open={second} onClose={() => undefined}>
            <p>Two</p>
          </Dialog>
        </>
      )
    }

    const { rerender, unmount } = render(<Stack second />)
    expect(document.documentElement.style.overflow).toBe('hidden')

    rerender(<Stack second={false} />)
    expect(document.documentElement.style.overflow).toBe('hidden')

    unmount()
    expect(document.documentElement.style.overflow).toBe('')
  })
})
