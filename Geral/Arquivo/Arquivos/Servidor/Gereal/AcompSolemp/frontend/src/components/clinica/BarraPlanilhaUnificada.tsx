import type { ReactNode } from 'react'
import { Box, type SxProps, type Theme } from '@mui/material'
import { useBarraMedicamentosUmaLinha } from '@/components/clinica/useBarraMedicamentosUmaLinha'
import '@/components/clinica/spreadsheet-excel.css'

interface Props {
  titulo?: string
  label?: string
  children: ReactNode
  sx?: SxProps<Theme>
}

export function BarraPlanilhaUnificada({ titulo, label, children, sx }: Props) {
  const barraRef = useBarraMedicamentosUmaLinha()

  return (
    <Box
      ref={barraRef}
      className="excel-sheet-toolbar med-barra-unificada barra-planilha-compartilhada"
      role="toolbar"
      aria-label={label ?? (titulo ? `Barra de ${titulo}` : 'Barra da planilha')}
      sx={[
        {
          display: 'flex',
          alignItems: 'center',
          minHeight: 48,
          px: 1,
          py: 0.75,
          flexShrink: 0,
          background: '#d3e2da',
          borderTopLeftRadius: 'inherit',
          borderTopRightRadius: 'inherit',
          borderBottomLeftRadius: 0,
          borderBottomRightRadius: 0,
          borderBottom: '1px solid rgba(63, 107, 86, 0.32)',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.9)',
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <Box className="med-barra-conteudo" sx={{ width: '100%', minWidth: 0 }}>
        <Box
          className="barra-planilha-itens"
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 0.75,
            minWidth: 0,
          }}
        >
          {titulo ? (
            <>
              <Box
                component="span"
                sx={{
                  px: 1,
                  color: '#1f4d38',
                  fontSize: 13,
                  fontWeight: 750,
                  letterSpacing: '-0.02em',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {titulo}
              </Box>
              <Box
                aria-hidden
                sx={{
                  display: { xs: 'none', sm: 'block' },
                  width: '1px',
                  height: 20,
                  bgcolor: 'rgba(63,107,86,0.3)',
                  flexShrink: 0,
                }}
              />
            </>
          ) : null}
          {children}
        </Box>
      </Box>
    </Box>
  )
}
