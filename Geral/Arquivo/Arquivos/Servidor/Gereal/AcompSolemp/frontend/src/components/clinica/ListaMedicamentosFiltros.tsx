import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { Box, ButtonBase, Switch } from '@mui/material'
import type { ListaMedToolbarFiltro } from '@/utils/listaMedicamentosForm'

interface Props {
  total: number
  mostrarStatus: boolean
  onMostrarStatusChange: (mostrar: boolean) => void
  filtro: ListaMedToolbarFiltro
  onFiltroChange: (filtro: ListaMedToolbarFiltro) => void
  contagens: {
    baixo: number
    zerado: number
    vencido: number
    proximo: number
    pedidos: number
  }
}

export const secaoMedicamentosSx = {
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '2px',
  maxWidth: '100%',
  p: '3px',
} as const

export const divisorMedicamentosSx = {
  width: '1px',
  height: 18,
  bgcolor: 'rgba(63, 107, 86, 0.30)',
  mx: 0.25,
  flexShrink: 0,
  display: { xs: 'none', sm: 'block' },
} as const

export function ListaMedicamentosFiltros({
  total,
  mostrarStatus,
  onMostrarStatusChange,
  filtro,
  onFiltroChange,
  contagens,
}: Props) {
  const opcoes: {
    label: string
    valor: ListaMedToolbarFiltro
    quantidade: number
    cor: string
    fundo: string
  }[] = [
    {
      label: 'Baixo',
      valor: { tipo: 'estoque', value: 'baixo' },
      quantidade: contagens.baixo,
      cor: '#c2410c',
      fundo: '#fff1e6',
    },
    {
      label: 'Zerado',
      valor: { tipo: 'estoque', value: 'zerado' },
      quantidade: contagens.zerado,
      cor: '#dc2626',
      fundo: '#fef2f2',
    },
    {
      label: 'Vencido',
      valor: { tipo: 'validade', value: 'vencido' },
      quantidade: contagens.vencido,
      cor: '#be185d',
      fundo: '#fdf2f8',
    },
    {
      label: 'Próximo do Vencimento',
      valor: { tipo: 'validade', value: 'proximo' },
      quantidade: contagens.proximo,
      cor: '#a16207',
      fundo: '#fefce8',
    },
    {
      label: 'Pedidos Necessários',
      valor: { tipo: 'pedidos', value: 'marcados' },
      quantidade: contagens.pedidos,
      cor: '#1f4d38',
      fundo: '#e6f0ea',
    },
  ]

  return (
    <Box
      role="group"
      aria-label="Status e filtros de medicamentos"
      sx={{
        ...secaoMedicamentosSx,
        display: { xs: 'contents', sm: 'inline-flex' },
      }}
    >
      <Box
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          height: 28,
          px: 1,
          color: '#1f4d38',
          fontSize: 13,
          fontWeight: 750,
          letterSpacing: '-0.02em',
          whiteSpace: 'nowrap',
        }}
      >
        Medicamentos
        <Box
          component="span"
          aria-label={`${total} medicamentos`}
          sx={{
            minWidth: 22,
            height: 19,
            px: 0.7,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '6px',
            bgcolor: '#3f6b56',
            color: '#fff',
            fontSize: 11,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {total}
        </Box>
      </Box>

      <Box aria-hidden sx={divisorMedicamentosSx} />

      <Box
        component="label"
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          height: 28,
          px: 1,
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: 12,
          fontWeight: 650,
          color: '#1f4d38',
          borderRadius: '8px',
          '&:hover': { bgcolor: 'rgba(255,255,255,0.8)' },
          '&:has(input:focus-visible)': { outline: '2px solid #3b82f6', outlineOffset: -2 },
        }}
      >
        <Switch
          size="small"
          checked={mostrarStatus}
          onChange={(_, checked) => onMostrarStatusChange(checked)}
          slotProps={{ input: { 'aria-label': 'Status' } }}
          sx={{
            width: 28,
            height: 16,
            p: 0,
            flexShrink: 0,
            '& .MuiSwitch-switchBase': {
              p: '2px',
              transitionDuration: '180ms',
              '&.Mui-checked': {
                transform: 'translateX(12px)',
                color: '#fff',
                '& + .MuiSwitch-track': { bgcolor: '#3f6b56', opacity: 1 },
              },
            },
            '& .MuiSwitch-thumb': {
              width: 12,
              height: 12,
              boxShadow: '0 1px 2px rgba(15,23,42,0.2)',
            },
            '& .MuiSwitch-track': {
              borderRadius: 8,
              bgcolor: '#cbd5e1',
              opacity: 1,
            },
          }}
        />
        Status
      </Box>

      <Box aria-hidden sx={divisorMedicamentosSx} />

      {opcoes.map((opcao) => {
        const ativo =
          filtro.tipo !== 'todos' &&
          opcao.valor.tipo !== 'todos' &&
          filtro.tipo === opcao.valor.tipo &&
          filtro.value === opcao.valor.value
        return (
          <ButtonBase
            key={opcao.label}
            aria-pressed={ativo}
            onClick={() => onFiltroChange(ativo ? { tipo: 'todos' } : opcao.valor)}
            sx={{
              height: 28,
              px: 1,
              gap: 0.65,
              borderRadius: '8px',
              fontSize: 12,
              fontWeight: ativo ? 700 : 600,
              whiteSpace: 'nowrap',
              color: ativo ? opcao.cor : '#1f4d38',
              bgcolor: ativo ? '#fff' : 'transparent',
              boxShadow: ativo
                ? '0 1px 3px rgba(15,23,42,0.12), 0 0 0 1px rgba(15,23,42,0.04)'
                : 'none',
              transition: 'background-color 160ms ease, color 160ms ease, box-shadow 160ms ease',
              '&:hover': { bgcolor: '#fff', color: opcao.cor },
              '&.Mui-focusVisible': { outline: '2px solid #3b82f6', outlineOffset: -2 },
            }}
          >
            <Box
              component="span"
              sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: opcao.cor, flexShrink: 0 }}
            />
            {opcao.label}
            <Box
              component="span"
              sx={{
                minWidth: 19,
                height: 18,
                px: 0.55,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '6px',
                fontSize: 11,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                bgcolor: ativo ? opcao.cor : opcao.fundo,
                color: ativo ? '#fff' : opcao.cor,
              }}
            >
              {opcao.quantidade}
            </Box>
          </ButtonBase>
        )
      })}

      <Box aria-hidden sx={divisorMedicamentosSx} />

      <ButtonBase
        disabled={filtro.tipo === 'todos'}
        onClick={() => onFiltroChange({ tipo: 'todos' })}
        aria-label="Limpar filtros"
        sx={{
          height: 28,
          px: 1,
          gap: 0.4,
          borderRadius: '8px',
          fontSize: 12,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          color: '#1f4d38',
          transition: 'background-color 160ms ease, opacity 160ms ease',
          '&:hover': { bgcolor: 'rgba(255,255,255,0.8)', color: '#1f4d38' },
          '&.Mui-disabled': { color: '#3f6b56', opacity: 0.65 },
          '&.Mui-focusVisible': { outline: '2px solid #3b82f6', outlineOffset: -2 },
        }}
      >
        <CloseRoundedIcon sx={{ fontSize: 14 }} />
        Limpar
      </ButtonBase>
    </Box>
  )
}
