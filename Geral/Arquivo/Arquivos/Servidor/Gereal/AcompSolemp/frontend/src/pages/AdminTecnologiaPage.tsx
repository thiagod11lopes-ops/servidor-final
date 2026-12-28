import { useState } from 'react'
import {
  Box,
  Button,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from '@mui/material'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { ADMIN_TECNOLOGIA_ABAS } from '@/data/adminTecnologiaConteudo'
import { ADMIN_SETORES_ROUTE } from '@/utils/adminTeste'
import { downloadAdminTecnologiaAbaPdf } from '@/utils/adminTecnologiaPdf'

export default function AdminTecnologiaPage() {
  const { adminTeste } = useAuth()
  const navigate = useNavigate()
  const [aba, setAba] = useState(0)
  const [gerandoPdf, setGerandoPdf] = useState(false)
  const [erroPdf, setErroPdf] = useState('')
  const atual = ADMIN_TECNOLOGIA_ABAS[aba] ?? ADMIN_TECNOLOGIA_ABAS[0]

  const gerarPdfDaAba = async () => {
    setGerandoPdf(true)
    setErroPdf('')
    try {
      await downloadAdminTecnologiaAbaPdf(atual)
    } catch (e) {
      setErroPdf(e instanceof Error ? e.message : 'Não foi possível gerar o PDF desta aba.')
    } finally {
      setGerandoPdf(false)
    }
  }

  if (!adminTeste) return <Navigate to="/login" replace />

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: '#F5F5F7', color: '#1D1D1F' }}>
      <Box
        sx={{
          px: { xs: 2, md: 4 },
          py: 2.5,
          bgcolor: '#FFFFFF',
          borderBottom: '1px solid rgba(0,0,0,0.08)',
        }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
        >
          <Box>
            <Typography variant="overline" sx={{ letterSpacing: 1.2, color: 'text.secondary' }}>
              AcompOPMS · documentação do Admin
            </Typography>
            <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15 }}>
              Tecnologia e funcionalidade
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.75, color: 'text.secondary', maxWidth: 760 }}>
              Relação para o profissional que vai receber e administrar o sistema: funções, tecnologia,
              fluxo, acessos, segurança e rotina do servidor.
            </Typography>
          </Box>
          <Button
            variant="outlined"
            onClick={() => navigate(ADMIN_SETORES_ROUTE)}
            sx={{ textTransform: 'none', alignSelf: { xs: 'flex-start', sm: 'center' } }}
          >
            Voltar aos setores
          </Button>
        </Stack>
      </Box>

      <Box sx={{ px: { xs: 1, md: 3 }, pt: 1, bgcolor: '#FFFFFF', borderBottom: '1px solid rgba(0,0,0,0.08)' }}>
        <Tabs
          value={aba}
          onChange={(_, value: number) => {
            setAba(value)
            setErroPdf('')
          }}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
        >
          {ADMIN_TECNOLOGIA_ABAS.map((item) => (
            <Tab key={item.id} label={item.label} sx={{ textTransform: 'none', fontWeight: 600 }} />
          ))}
        </Tabs>
      </Box>

      <Box sx={{ px: { xs: 2, md: 4 }, py: 3, maxWidth: 1080, mx: 'auto' }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ alignItems: { sm: 'flex-start' }, justifyContent: 'space-between', mb: 2.5 }}
        >
          <Box>
            <Typography variant="h5" sx={{ fontWeight: 750, mb: 0.5 }}>
              {atual.label}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {atual.resumo}
            </Typography>
            {erroPdf ? (
              <Typography variant="body2" sx={{ color: 'error.main', mt: 0.75 }}>
                {erroPdf}
              </Typography>
            ) : null}
          </Box>
          <Button
            variant="contained"
            disabled={gerandoPdf}
            onClick={() => void gerarPdfDaAba()}
            sx={{ textTransform: 'none', flexShrink: 0 }}
          >
            {gerandoPdf ? 'Gerando PDF…' : 'Gerar PDF'}
          </Button>
        </Stack>

        <Stack spacing={2}>
          {atual.blocos.map((bloco) => (
            <Paper
              key={bloco.titulo}
              elevation={0}
              sx={{
                p: { xs: 2, md: 2.5 },
                borderRadius: 2,
                border: '1px solid rgba(0,0,0,0.08)',
                bgcolor: '#FFFFFF',
              }}
            >
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
                {bloco.titulo}
              </Typography>
              {bloco.paragrafos?.map((texto) => (
                <Typography key={texto} variant="body2" sx={{ mb: 1, lineHeight: 1.6 }}>
                  {texto}
                </Typography>
              ))}
              {bloco.itens ? (
                <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                  {bloco.itens.map((item) => (
                    <Typography key={item} component="li" variant="body2" sx={{ mb: 0.6, lineHeight: 1.55 }}>
                      {item}
                    </Typography>
                  ))}
                </Box>
              ) : null}
              {bloco.tabela ? (
                <Table size="small" sx={{ mt: bloco.itens || bloco.paragrafos ? 1.5 : 0 }}>
                  <TableHead>
                    <TableRow>
                      {bloco.tabela.colunas.map((coluna) => (
                        <TableCell key={coluna} sx={{ fontWeight: 700 }}>
                          {coluna}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {bloco.tabela.linhas.map((linha) => (
                      <TableRow key={linha.join('|')}>
                        {linha.map((celula, index) => (
                          <TableCell key={`${linha[0]}-${index}`} sx={{ verticalAlign: 'top' }}>
                            {celula}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
            </Paper>
          ))}
        </Stack>
      </Box>
    </Box>
  )
}
