import { useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material'
import ChecklistIcon from '@mui/icons-material/Checklist'
import type { ImhAbaLinha } from '@/types'
import { divMaterialLinhaHasContent, type DivMaterialLinha } from '@/utils/divMaterialForm'
import { linhaHasContent, normalizeImhNipKey } from '@/utils/imhAbaForm'
import { formatNip } from '@/utils/format'
import { linhaPassaNoFiltroData, type PlanilhaDataFiltro } from '@/utils/planilhaDataFiltro'

interface Paciente {
  key: string
  nip: string
  nome: string
  imhIds: string[]
  divIds: string[]
}

interface Props {
  imhLinhas: ImhAbaLinha[]
  divLinhas: DivMaterialLinha[]
  finalizedImhIds?: string[]
  finalizedDivIds: ReadonlySet<string>
  selectedImhIds: ReadonlySet<string>
  selectedDivIds: ReadonlySet<string>
  disabled?: boolean
  selectedImhCount: number
  selectedDivCount: number
  imhFiltro: PlanilhaDataFiltro
  divFiltro: PlanilhaDataFiltro
  onToggle: (imhIds: string[], divIds: string[], selecionar: boolean) => void
}

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function SelecionarPacienteEnvio({
  imhLinhas,
  divLinhas,
  finalizedImhIds,
  finalizedDivIds,
  selectedImhIds,
  selectedDivIds,
  disabled,
  selectedImhCount,
  selectedDivCount,
  imhFiltro,
  divFiltro,
  onToggle,
}: Props) {
  const [open, setOpen] = useState(false)
  const [busca, setBusca] = useState('')

  const pacientes = useMemo(() => {
    const mapa = new Map<string, Paciente>()
    const obter = (nip: string, nome: string) => {
      const key = normalizeImhNipKey(nip ?? '')
      if (!key) return null
      let p = mapa.get(key)
      if (!p) {
        p = { key, nip, nome: nome ?? '', imhIds: [], divIds: [] }
        mapa.set(key, p)
      } else if (!p.nome && nome) {
        p.nome = nome
      }
      return p
    }
    const enviadosImh = new Set(finalizedImhIds ?? [])
    for (const l of imhLinhas) {
      if (enviadosImh.has(l.id) || !linhaHasContent(l)) continue
      obter(l.nip, l.nomeUsuario)?.imhIds.push(l.id)
    }
    for (const l of divLinhas) {
      if (finalizedDivIds.has(l.id) || !divMaterialLinhaHasContent(l)) continue
      obter(l.nip, l.nomePaciente)?.divIds.push(l.id)
    }
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [imhLinhas, divLinhas, finalizedImhIds, finalizedDivIds])

  const termo = normalizar(busca.trim())
  const digitos = termo.replace(/\D/g, '')
  const filtrados = pacientes.filter(
    (p) =>
      !termo ||
      normalizar(p.nome).includes(termo) ||
      normalizar(p.nip).includes(termo) ||
      Boolean(digitos && p.key.includes(digitos)),
  )

  const imhSelecionados = new Set<string>()
  const divSelecionados = new Set<string>()
  for (const p of pacientes) {
    for (const id of p.imhIds) if (selectedImhIds.has(id)) imhSelecionados.add(id)
    for (const id of p.divIds) if (selectedDivIds.has(id)) divSelecionados.add(id)
  }
  const ocultos =
    imhLinhas.filter((l) => imhSelecionados.has(l.id) && !linhaPassaNoFiltroData(l.data, imhFiltro))
      .length +
    divLinhas.filter(
      (l) => divSelecionados.has(l.id) && !linhaPassaNoFiltroData(l.dataProcedimento, divFiltro),
    ).length

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<ChecklistIcon sx={{ fontSize: 16 }} />}
        onClick={() => {
          setBusca('')
          setOpen(true)
        }}
        disabled={disabled}
        sx={{
          flexShrink: 0,
          height: 32,
          textTransform: 'none',
          fontWeight: 700,
          fontSize: '0.8rem',
          whiteSpace: 'nowrap',
          borderRadius: '8px',
          px: 1.5,
        }}
      >
        Selecionar paciente
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Selecionar materiais do paciente</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Marque um paciente para selecionar todos os seus materiais ainda não enviados na IMH e
            na Div. Material, incluindo os de outros meses.
          </Typography>
          {ocultos > 0 ? (
            <Alert severity="info" sx={{ mb: 1.5 }}>
              {ocultos === 1
                ? '1 lançamento selecionado está fora do filtro de data atual e também será enviado.'
                : `${ocultos} lançamentos selecionados estão fora do filtro de data atual e também serão enviados.`}{' '}
              Para conferir, marque Todos no filtro de data.
            </Alert>
          ) : null}
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Buscar por nome ou NIP"
            slotProps={{ inputLabel: { shrink: true } }}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            sx={{ mb: 1 }}
          />
          {filtrados.length === 0 ? (
            <Box sx={{ py: 3, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                {pacientes.length === 0
                  ? 'Nenhum paciente com materiais pendentes de envio.'
                  : 'Nenhum paciente encontrado.'}
              </Typography>
            </Box>
          ) : (
            <List disablePadding>
              {filtrados.map((p) => {
                const total = p.imhIds.length + p.divIds.length
                const marcados =
                  p.imhIds.filter((id) => selectedImhIds.has(id)).length +
                  p.divIds.filter((id) => selectedDivIds.has(id)).length
                const todos = marcados === total
                return (
                  <ListItemButton
                    key={p.key}
                    onClick={() => onToggle(p.imhIds, p.divIds, !todos)}
                    sx={{ borderRadius: 1 }}
                  >
                    <ListItemIcon sx={{ minWidth: 38 }}>
                      <Checkbox
                        edge="start"
                        checked={todos}
                        indeterminate={marcados > 0 && !todos}
                        tabIndex={-1}
                        disableRipple
                        slotProps={{
                          input: {
                            'aria-label': `Selecionar ${p.nome || p.nip}`,
                            tabIndex: -1,
                          },
                        }}
                        onChange={() => onToggle(p.imhIds, p.divIds, !todos)}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </ListItemIcon>
                    <ListItemText
                      primary={p.nome || 'Paciente sem nome'}
                      secondary={`NIP ${formatNip(p.nip) || p.nip} · IMH: ${p.imhIds.length} · Div. Material: ${p.divIds.length}`}
                    />
                  </ListItemButton>
                )
              })}
            </List>
          )}
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'space-between', px: 3, pb: 2 }}>
          <Typography variant="body2" color="text.secondary">
            Selecionados: IMH {selectedImhCount} · Div. Material {selectedDivCount}
          </Typography>
          <Button variant="contained" onClick={() => setOpen(false)} sx={{ textTransform: 'none' }}>
            Concluir
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
