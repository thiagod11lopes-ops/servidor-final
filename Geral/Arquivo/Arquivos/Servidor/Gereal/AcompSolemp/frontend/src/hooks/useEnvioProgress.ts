import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Progresso visual 0–100% para envio de planilha entre cards da timeline.
 * Sobe até ~90% enquanto a ação roda; em sucesso vai a 100% e fecha.
 */
export function useEnvioProgress() {
  const [open, setOpen] = useState(false)
  const [percent, setPercent] = useState(0)
  const timerRef = useRef<number | null>(null)
  const activeRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => () => clearTimer(), [clearTimer])

  const start = useCallback(() => {
    clearTimer()
    activeRef.current = true
    setOpen(true)
    setPercent(0)
    let current = 0
    timerRef.current = window.setInterval(() => {
      if (!activeRef.current) return
      // Acelera no início e desacelera perto de 90%.
      const step = current < 40 ? 8 + Math.random() * 10 : current < 70 ? 4 + Math.random() * 6 : 1.5 + Math.random() * 3
      current = Math.min(90, current + step)
      setPercent(Math.floor(current))
      if (current >= 90) clearTimer()
    }, 180)
  }, [clearTimer])

  const finish = useCallback(async () => {
    clearTimer()
    activeRef.current = false
    setPercent(100)
    await new Promise((resolve) => window.setTimeout(resolve, 420))
    setOpen(false)
    setPercent(0)
  }, [clearTimer])

  const fail = useCallback(() => {
    clearTimer()
    activeRef.current = false
    setOpen(false)
    setPercent(0)
  }, [clearTimer])

  return { open, percent, start, finish, fail }
}
