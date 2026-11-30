import { useEffect, useRef, useState } from 'react'
import { useDragControls } from 'motion/react'

const LONG_PRESS_MS = 240

export function useLongPressDrag({
  onDragEnd,
  onGrab,
}: {
  onDragEnd: () => void
  onGrab?: () => void
}) {
  const controls = useDragControls()
  const timerRef = useRef<number | null>(null)
  const originRef = useRef<{ x: number; y: number } | null>(null)
  const suppressClickRef = useRef(false)
  const grabbedRef = useRef(false)
  const unblockScrollRef = useRef<(() => void) | null>(null)
  const [pressing, setPressing] = useState(false)
  const [grabbed, setGrabbed] = useState(false)

  function unblockScroll() {
    unblockScrollRef.current?.()
    unblockScrollRef.current = null
  }

  function blockScroll() {
    if (unblockScrollRef.current) return
    const prevent = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    document.addEventListener('touchmove', prevent, { passive: false })
    unblockScrollRef.current = () => {
      document.removeEventListener('touchmove', prevent)
    }
  }

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      unblockScroll()
    },
    []
  )

  function cancelPress() {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    originRef.current = null
    setPressing(false)
  }

  function handlePointerDown(event: React.PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelPress()
    originRef.current = { x: event.clientX, y: event.clientY }
    setPressing(true)
    const originEvent = event
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setPressing(false)
      setGrabbed(true)
      grabbedRef.current = true
      suppressClickRef.current = true
      blockScroll()
      onGrab?.()
      if (typeof navigator.vibrate === 'function') navigator.vibrate(12)
      controls.start(originEvent)
      const finish = () => {
        unblockScroll()
        grabbedRef.current = false
        setGrabbed(false)
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 120)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
      }
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(event: React.PointerEvent) {
    const origin = originRef.current
    if (!origin) return
    if (
      Math.abs(event.clientX - origin.x) > 8 ||
      Math.abs(event.clientY - origin.y) > 8
    ) {
      cancelPress()
    }
  }

  function releasePress() {
    cancelPress()
    unblockScroll()
    grabbedRef.current = false
    setGrabbed(false)
    if (suppressClickRef.current) {
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 120)
    }
  }

  function handleDragEnd() {
    unblockScroll()
    grabbedRef.current = false
    setGrabbed(false)
    setPressing(false)
    suppressClickRef.current = true
    window.setTimeout(() => {
      suppressClickRef.current = false
    }, 120)
    onDragEnd()
  }

  return {
    controls,
    pressing,
    grabbed,
    grabbedRef,
    suppressClickRef,
    handleDragEnd,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: releasePress,
      onPointerCancel: releasePress,
      onPointerLeave: cancelPress,
      onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
    },
  }
}
