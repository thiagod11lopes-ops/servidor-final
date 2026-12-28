import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, MenuItem, TextField } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import { ConfirmarDescartePlanilhaDialog } from '@/components/clinica/ConfirmarDescartePlanilhaDialog'
import {
  PlanilhaEditSection,
  PlanilhaLinhaEditDialog,
  planilhaEditFieldSx,
  planilhaEditMultilineSx,
  planilhaEditSelectSlotProps,
} from '@/components/clinica/PlanilhaLinhaEditDialog'
import { formatCnpj } from '@/utils/format'
import {
  formatImhData,
  formatImhMoeda,
  formatImhNip,
  formatImhNumeroCp,
  formatImhQuantidade,
  formatImhUppercase,
  isPctIndenizarManualPorVinculo,
  isVinculoTitular,
  normalizeImhVinculo,
  withRecalculatedImhLinha,
} from '@/utils/imhAbaForm'
import {
  camposInvalidosPar,
  type CampoParInvalido,
  type ImhDivMaterialParDraft,
} from '@/utils/imhDivMaterialPar'
import type { DivMaterialLinha } from '@/utils/divMaterialForm'
import type { ImhAbaLinha } from '@/types'

const campoInvalidoSx = {
  '@keyframes campoLancamentoInvalido': {
    '0%, 100%': {
      backgroundColor: 'rgba(254, 226, 226, 0.45)',
      boxShadow: '0 0 0 0 rgba(220, 38, 38, 0)',
    },
    '50%': {
      backgroundColor: 'rgba(254, 202, 202, 0.95)',
      boxShadow: '0 0 0 4px rgba(220, 38, 38, 0.2)',
    },
  },
  '& .MuiOutlinedInput-root': {
    animation: 'campoLancamentoInvalido 1.15s ease-in-out infinite',
    bgcolor: 'rgba(254, 226, 226, 0.7)',
    '& fieldset': { borderColor: '#dc2626', borderWidth: '1.5px' },
    '&:hover fieldset': { borderColor: '#b91c1c' },
    '&.Mui-focused fieldset': { borderColor: '#b91c1c', borderWidth: '1.5px' },
  },
  '& .MuiInputLabel-root': { color: '#b91c1c' },
  '@media (prefers-reduced-motion: reduce)': {
    '& .MuiOutlinedInput-root': { animation: 'none' },
  },
} as const

const VINCULOS = [
  'TITULAR',
  'DEPENDENTE DIRETO',
  'DEPENDENTE INDIRETO',
  'PENSIONISTA',
  'OUTROS',
] as const

interface ImhDivMaterialLancamentoDialogProps {
  open: boolean
  modo: 'adicionar' | 'editar'
  draft: ImhDivMaterialParDraft | null
  clinicaSomenteLeitura?: boolean
  anchorLinhaId?: string | null
  telaInteira?: boolean
  onClose: () => void
  onSave: (draft: ImhDivMaterialParDraft) => void
  onAdicionarMaterial?: (atual: ImhDivMaterialParDraft) => void
}

function syncShared(
  draft: ImhDivMaterialParDraft,
  patch: Partial<Pick<ImhAbaLinha, 'data' | 'nip' | 'nomeUsuario' | 'descricao'>>,
): ImhDivMaterialParDraft {
  const imh = withRecalculatedImhLinha({ ...draft.imh, ...patch })
  const div: DivMaterialLinha = {
    ...draft.div,
    dataProcedimento: patch.data ?? draft.div.dataProcedimento,
    nip: patch.nip ?? draft.div.nip,
    nomePaciente: patch.nomeUsuario ?? draft.div.nomePaciente,
    descricaoMaterial: patch.descricao ?? draft.div.descricaoMaterial,
    valorTotal: imh.valorTotal || draft.div.valorTotal,
  }
  return { ...draft, imh, div }
}

const layoutCabecalho = [
  [0, 11, 20], // Clínica
  [1, 9, 20], // Nº CP
  [2, 9, 20], // NIP
  [3, 9, 20], // Vínculo
  [4, 9, 20], // NIP do titular
  [5, 13, 20], // Nome do usuário
] as const

const layoutProcedimento = [
  [4, 60, 60], // Descrição do procedimento/medicamento
  [0, 12, 12], // Data
  [1, 12, 12], // Valor unitário
  [2, 12, 12], // Quantidade
  [3, 12, 12], // Valor total
  [5, 12, 12], // % a indenizar
] as const

const layoutDivMaterial = [
  [0, 12, 12], // Data do procedimento
  [5, 12, 12], // NIP
  [7, 18, 18], // Nome do paciente
  [8, 18, 18], // Fornecedor
  [6, 60, 60], // Descrição do material
  [1, 12, 12], // Modalidade licitatória
  [2, 12, 12], // UASG
  [3, 12, 12], // NUP (modalidade)
  [4, 12, 12], // Nº do item
  [13, 12, 12], // CNPJ
  [9, 12, 12], // Mapa
  [10, 12, 12], // Vale de sala
  [11, 12, 12], // Vigência
  [12, 12, 12], // NUP SIGAD
  [14, 12, 12], // Valor total
] as const

export function ImhDivMaterialLancamentoDialog({
  open,
  modo,
  draft,
  clinicaSomenteLeitura = false,
  anchorLinhaId = null,
  telaInteira = false,
  onClose,
  onSave,
  onAdicionarMaterial,
}: ImhDivMaterialLancamentoDialogProps) {
  const [local, setLocal] = useState<ImhDivMaterialParDraft | null>(draft)
  const [tentouSalvar, setTentouSalvar] = useState(false)
  const [confirmarDescarte, setConfirmarDescarte] = useState(false)

  useEffect(() => {
    setConfirmarDescarte(false)
    if (!open || !draft) return
    setLocal(draft)
    setTentouSalvar(false)
  }, [open, draft])

  const current = local ?? draft
  const invalidos = useMemo(
    () => (tentouSalvar && current ? camposInvalidosPar(current) : []),
    [current, tentouSalvar],
  )
  const invalido = (campo: CampoParInvalido) => invalidos.includes(campo)
  const sxCampo = (
    campo: CampoParInvalido,
    base: typeof planilhaEditFieldSx | typeof planilhaEditMultilineSx,
  ) => (invalido(campo) ? [base, campoInvalidoSx] : base)

  if (!current) return null

  const updateImh = (patch: Partial<ImhAbaLinha>) => {
    setLocal((prev) => {
      const base = prev ?? current
      const imh = withRecalculatedImhLinha({ ...base.imh, ...patch })
      return {
        ...base,
        imh,
        div: { ...base.div, valorTotal: imh.valorTotal || base.div.valorTotal },
      }
    })
  }

  const updateDiv = (patch: Partial<DivMaterialLinha>) => {
    setLocal((prev) => {
      const base = prev ?? current
      return { ...base, div: { ...base.div, ...patch } }
    })
  }

  const handleSave = () => {
    const ready = local ?? current
    const missing = camposInvalidosPar(ready)
    if (missing.length > 0) {
      setTentouSalvar(true)
      window.requestAnimationFrame(() => {
        document
          .querySelector('[data-campo-invalido="true"]')
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
      return
    }
    onSave(ready)
  }

  const solicitarFechamento = () => {
    if (
      telaInteira &&
      draft &&
      local &&
      JSON.stringify(local) !== JSON.stringify(draft)
    ) {
      setConfirmarDescarte(true)
      return
    }
    onClose()
  }

  return (
    <>
    <PlanilhaLinhaEditDialog
      open={open}
      title={modo === 'adicionar' ? 'Novo lançamento' : 'Editar lançamento'}
      subtitle="IMH e Div. Material"
      badge="IMH + Div. Material"
      onClose={solicitarFechamento}
      onSave={handleSave}
      saveLabel={modo === 'adicionar' ? 'Adicionar lançamento' : 'Salvar lançamento'}
      anchorLinhaId={anchorLinhaId}
      preferredMaxHeightPx={920}
      telaInteira={telaInteira}
      acoesExtras={
        onAdicionarMaterial ? (
          <Button
            variant="outlined"
            startIcon={<AddIcon />}
            onClick={() => onAdicionarMaterial(local ?? current)}
            sx={{ textTransform: 'none', fontWeight: 700, minHeight: 32 }}
          >
            Adicionar material
          </Button>
        ) : undefined
      }
    >
      <Box
        sx={{
          display: 'grid',
          gap: 1.25,
          ...(telaInteira
            ? {
                '@media (max-height: 700px) and (min-width: 900px)': {
                  gap: 0.75,
                  '& .MuiAlert-root': { py: 0 },
                },
              }
            : {}),
        }}
      >
        {invalidos.length > 0 ? (
          <Alert severity="error">Revise os campos em vermelho.</Alert>
        ) : null}

        <PlanilhaEditSection title="IMH — cabeçalho e beneficiário" columns={3} columnsTelaInteira={6} layoutTelaInteira={layoutCabecalho}>
          <TextField
            label="Clínica"
            value={current.clinica}
            onChange={(e) =>
              setLocal({ ...current, clinica: formatImhUppercase(e.target.value) })
            }
            size="small"
            fullWidth
            slotProps={{ input: { readOnly: clinicaSomenteLeitura } }}
            error={invalido('clinica')}
            data-campo-invalido={invalido('clinica') ? 'true' : undefined}
            sx={sxCampo('clinica', planilhaEditFieldSx)}
          />
          <TextField
            label="Nº CP (ANEXO)"
            value={current.numeroCp}
            onChange={(e) =>
              setLocal({ ...current, numeroCp: formatImhNumeroCp(e.target.value) })
            }
            size="small"
            fullWidth
            error={invalido('numeroCp')}
            data-campo-invalido={invalido('numeroCp') ? 'true' : undefined}
            sx={sxCampo('numeroCp', planilhaEditFieldSx)}
          />
          <TextField
            label="NIP"
            value={current.imh.nip}
            onChange={(e) => setLocal(syncShared(current, { nip: formatImhNip(e.target.value) }))}
            size="small"
            fullWidth
            error={invalido('nip')}
            data-campo-invalido={invalido('nip') ? 'true' : undefined}
            sx={sxCampo('nip', planilhaEditFieldSx)}
          />
          <TextField
            select
            label="VÍNCULO"
            value={normalizeImhVinculo(current.imh.vinculo) || current.imh.vinculo || ''}
            onChange={(e) => {
              const vinculo =
                normalizeImhVinculo(e.target.value) || formatImhUppercase(e.target.value)
              updateImh(
                isVinculoTitular(vinculo) ? { vinculo, nipTitular: current.imh.nip } : { vinculo },
              )
            }}
            size="small"
            fullWidth
            slotProps={planilhaEditSelectSlotProps}
            error={invalido('vinculo')}
            data-campo-invalido={invalido('vinculo') ? 'true' : undefined}
            sx={sxCampo('vinculo', planilhaEditFieldSx)}
          >
            <MenuItem value="">—</MenuItem>
            {VINCULOS.map((item) => (
              <MenuItem key={item} value={item}>
                {item}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="NIP DO TITULAR"
            value={isVinculoTitular(current.imh.vinculo) ? current.imh.nip : current.imh.nipTitular}
            onChange={(e) => updateImh({ nipTitular: formatImhNip(e.target.value) })}
            size="small"
            fullWidth
            slotProps={{ input: { readOnly: isVinculoTitular(current.imh.vinculo) } }}
            error={invalido('nipTitular')}
            data-campo-invalido={invalido('nipTitular') ? 'true' : undefined}
            sx={sxCampo('nipTitular', planilhaEditFieldSx)}
          />
          <TextField
            label="NOME DO USUÁRIO"
            value={current.imh.nomeUsuario}
            onChange={(e) =>
              setLocal(syncShared(current, { nomeUsuario: formatImhUppercase(e.target.value) }))
            }
            size="small"
            fullWidth
            error={invalido('nomeUsuario')}
            data-campo-invalido={invalido('nomeUsuario') ? 'true' : undefined}
            sx={sxCampo('nomeUsuario', planilhaEditFieldSx)}
          />
        </PlanilhaEditSection>

        <PlanilhaEditSection title="IMH — procedimento e valores" columns={4} columnsTelaInteira={6} layoutTelaInteira={layoutProcedimento}>
          <TextField
            label="DATA"
            value={current.imh.data}
            onChange={(e) => setLocal(syncShared(current, { data: formatImhData(e.target.value) }))}
            placeholder="dd/mm/aa"
            size="small"
            fullWidth
            error={invalido('data')}
            data-campo-invalido={invalido('data') ? 'true' : undefined}
            sx={sxCampo('data', planilhaEditFieldSx)}
          />
          <TextField
            label="VALOR UNIT"
            value={current.imh.valorUnit}
            onChange={(e) => updateImh({ valorUnit: formatImhMoeda(e.target.value) })}
            size="small"
            fullWidth
            error={invalido('valorUnit')}
            data-campo-invalido={invalido('valorUnit') ? 'true' : undefined}
            sx={sxCampo('valorUnit', planilhaEditFieldSx)}
          />
          <TextField
            label="QUANTI."
            value={current.imh.quantidade}
            onChange={(e) => updateImh({ quantidade: formatImhQuantidade(e.target.value) })}
            size="small"
            fullWidth
            error={invalido('quantidade')}
            data-campo-invalido={invalido('quantidade') ? 'true' : undefined}
            sx={sxCampo('quantidade', planilhaEditFieldSx)}
          />
          <TextField
            label="VALOR TOTAL"
            value={current.imh.valorTotal}
            size="small"
            fullWidth
            slotProps={{ input: { readOnly: true } }}
            error={invalido('valorTotal')}
            data-campo-invalido={invalido('valorTotal') ? 'true' : undefined}
            sx={sxCampo('valorTotal', planilhaEditFieldSx)}
          />
          <TextField
            label="DESCRIÇÃO DO PROCEDIMENTO/MEDICAMENTO"
            value={current.imh.descricao}
            onChange={(e) =>
              setLocal(syncShared(current, { descricao: formatImhUppercase(e.target.value) }))
            }
            size="small"
            fullWidth
            multiline
            minRows={1}
            maxRows={3}
            error={invalido('descricao')}
            data-campo-invalido={invalido('descricao') ? 'true' : undefined}
            sx={sxCampo('descricao', planilhaEditMultilineSx)}
          />
          <TextField
            label="% A INDENIZAR"
            value={current.imh.pctIndenizar}
            onChange={(e) => updateImh({ pctIndenizar: e.target.value })}
            size="small"
            fullWidth
            slotProps={{
              input: { readOnly: !isPctIndenizarManualPorVinculo(current.imh.vinculo) },
            }}
            error={invalido('pctIndenizar')}
            data-campo-invalido={invalido('pctIndenizar') ? 'true' : undefined}
            sx={sxCampo('pctIndenizar', planilhaEditFieldSx)}
          />
        </PlanilhaEditSection>

        <PlanilhaEditSection title="Div. Material" columns={3} columnsTelaInteira={5} layoutTelaInteira={layoutDivMaterial}>
          <TextField
            label="Data do procedimento"
            value={current.div.dataProcedimento}
            onChange={(e) =>
              setLocal(syncShared(current, { data: formatImhData(e.target.value) }))
            }
            size="small"
            fullWidth
            error={invalido('dataProcedimento')}
            data-campo-invalido={invalido('dataProcedimento') ? 'true' : undefined}
            sx={sxCampo('dataProcedimento', planilhaEditFieldSx)}
          />
          <TextField
            label="Modalidade licitatória"
            value={current.div.modalidadeLicitatoria}
            onChange={(e) =>
              updateDiv({ modalidadeLicitatoria: formatImhUppercase(e.target.value) })
            }
            size="small"
            fullWidth
            error={invalido('modalidadeLicitatoria')}
            data-campo-invalido={invalido('modalidadeLicitatoria') ? 'true' : undefined}
            sx={sxCampo('modalidadeLicitatoria', planilhaEditFieldSx)}
          />
          <TextField
            label="UASG"
            value={current.div.uasg}
            onChange={(e) => updateDiv({ uasg: e.target.value })}
            size="small"
            fullWidth
            error={invalido('uasg')}
            data-campo-invalido={invalido('uasg') ? 'true' : undefined}
            sx={sxCampo('uasg', planilhaEditFieldSx)}
          />
          <TextField
            label="NUP (modalidade)"
            value={current.div.nupModalidade}
            onChange={(e) => updateDiv({ nupModalidade: e.target.value })}
            size="small"
            fullWidth
            error={invalido('nupModalidade')}
            data-campo-invalido={invalido('nupModalidade') ? 'true' : undefined}
            sx={sxCampo('nupModalidade', planilhaEditFieldSx)}
          />
          <TextField
            label="N° do item"
            value={current.div.numeroItem}
            onChange={(e) => updateDiv({ numeroItem: e.target.value })}
            size="small"
            fullWidth
            error={invalido('numeroItem')}
            data-campo-invalido={invalido('numeroItem') ? 'true' : undefined}
            sx={sxCampo('numeroItem', planilhaEditFieldSx)}
          />
          <TextField
            label="NIP"
            value={current.div.nip}
            onChange={(e) => setLocal(syncShared(current, { nip: formatImhNip(e.target.value) }))}
            size="small"
            fullWidth
            error={invalido('nipDiv')}
            data-campo-invalido={invalido('nipDiv') ? 'true' : undefined}
            sx={sxCampo('nipDiv', planilhaEditFieldSx)}
          />
          <TextField
            label="Descrição do material"
            value={current.div.descricaoMaterial}
            onChange={(e) =>
              setLocal(syncShared(current, { descricao: formatImhUppercase(e.target.value) }))
            }
            size="small"
            fullWidth
            multiline
            minRows={1}
            maxRows={2}
            error={invalido('descricaoMaterial')}
            data-campo-invalido={invalido('descricaoMaterial') ? 'true' : undefined}
            sx={sxCampo('descricaoMaterial', planilhaEditMultilineSx)}
          />
          <TextField
            label="Nome do paciente"
            value={current.div.nomePaciente}
            onChange={(e) =>
              setLocal(syncShared(current, { nomeUsuario: formatImhUppercase(e.target.value) }))
            }
            size="small"
            fullWidth
            error={invalido('nomePaciente')}
            data-campo-invalido={invalido('nomePaciente') ? 'true' : undefined}
            sx={sxCampo('nomePaciente', planilhaEditFieldSx)}
          />
          <TextField
            label="Fornecedor"
            value={current.div.fornecedor}
            onChange={(e) => updateDiv({ fornecedor: formatImhUppercase(e.target.value) })}
            size="small"
            fullWidth
            error={invalido('fornecedor')}
            data-campo-invalido={invalido('fornecedor') ? 'true' : undefined}
            sx={sxCampo('fornecedor', planilhaEditFieldSx)}
          />
          <TextField
            label="Mapa"
            value={current.div.mapa}
            onChange={(e) => updateDiv({ mapa: e.target.value })}
            size="small"
            fullWidth
            error={invalido('mapa')}
            data-campo-invalido={invalido('mapa') ? 'true' : undefined}
            sx={sxCampo('mapa', planilhaEditFieldSx)}
          />
          <TextField
            label="Vale de sala"
            value={current.div.valeSala}
            onChange={(e) => updateDiv({ valeSala: e.target.value })}
            size="small"
            fullWidth
            error={invalido('valeSala')}
            data-campo-invalido={invalido('valeSala') ? 'true' : undefined}
            sx={sxCampo('valeSala', planilhaEditFieldSx)}
          />
          <TextField
            label="Vigência"
            value={current.div.vigencia}
            onChange={(e) => updateDiv({ vigencia: e.target.value })}
            size="small"
            fullWidth
            error={invalido('vigencia')}
            data-campo-invalido={invalido('vigencia') ? 'true' : undefined}
            sx={sxCampo('vigencia', planilhaEditFieldSx)}
          />
          <TextField
            label="NUP SIGAD"
            value={current.div.nupSigad}
            onChange={(e) => updateDiv({ nupSigad: e.target.value })}
            size="small"
            fullWidth
            error={invalido('nupSigad')}
            data-campo-invalido={invalido('nupSigad') ? 'true' : undefined}
            sx={sxCampo('nupSigad', planilhaEditFieldSx)}
          />
          <TextField
            label="CNPJ"
            value={current.div.cnpj}
            onChange={(e) => updateDiv({ cnpj: formatCnpj(e.target.value) || e.target.value })}
            size="small"
            fullWidth
            error={invalido('cnpj')}
            data-campo-invalido={invalido('cnpj') ? 'true' : undefined}
            sx={sxCampo('cnpj', planilhaEditFieldSx)}
          />
          <TextField
            label="Valor Total"
            value={current.div.valorTotal}
            size="small"
            fullWidth
            slotProps={{ input: { readOnly: true } }}
            error={invalido('valorTotalDiv')}
            data-campo-invalido={invalido('valorTotalDiv') ? 'true' : undefined}
            sx={sxCampo('valorTotalDiv', planilhaEditFieldSx)}
          />
        </PlanilhaEditSection>
      </Box>
    </PlanilhaLinhaEditDialog>
    <ConfirmarDescartePlanilhaDialog
      open={open && confirmarDescarte}
      onContinuar={() => setConfirmarDescarte(false)}
      onDescartar={() => {
        setConfirmarDescarte(false)
        onClose()
      }}
    />
    </>
  )
}
