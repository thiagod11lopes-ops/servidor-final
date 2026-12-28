import { describe, expect, it } from 'vitest'
import { clinicaHnmdId } from '@/utils/clinicaHnmdId'

describe('clinicaHnmdId', () => {
  it('repete o id estável usado no envio da clínica', () => {
    expect(clinicaHnmdId('Clínica São José', 'clinica')).toBe('clinica-hnmd-clinica-sao-jose')
    expect(clinicaHnmdId('Farmácia', 'medicamento')).toBe('medicamento-hnmd-farmacia')
  })
})
