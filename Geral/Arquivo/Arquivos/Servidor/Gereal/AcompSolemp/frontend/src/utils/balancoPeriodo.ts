export type BalancoPeriodoTipo = 'dia' | 'mes' | 'ano'

function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

export function dateMatchesBalancoPeriodo(
  date: Date,
  tipo: BalancoPeriodoTipo,
  referencia: Date,
): boolean {
  const a = startOfDay(date)
  const b = startOfDay(referencia)
  if (tipo === 'dia') return a.getTime() === b.getTime()
  if (tipo === 'mes') {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
  }
  return a.getFullYear() === b.getFullYear()
}
