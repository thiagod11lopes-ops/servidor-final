import { createContext } from 'react'

/** Chaves das etapas do setor acessado (aba selecionada) — recebem a borda laranja. */
export const TimelineSetorContext = createContext<readonly string[]>([])
