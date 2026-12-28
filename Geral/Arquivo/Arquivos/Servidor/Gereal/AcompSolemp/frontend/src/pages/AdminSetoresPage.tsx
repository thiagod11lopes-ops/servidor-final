import { useMemo, useState } from 'react'
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { loadAppData } from '@/mocks/seed'
import {
  ADMIN_SETORES_TESTE,
  ADMIN_TECNOLOGIA_ROUTE,
  clinicaTipoDoPerfil,
  type AdminSetorEscolha,
} from '@/utils/adminTeste'

export default function AdminSetoresPage() {
  const { adminTeste, adminEntrarNoSetor, logoutAdmin } = useAuth()
  const navigate = useNavigate()
  const [escolha, setEscolha] = useState<AdminSetorEscolha | null>(null)
  const [clinicaId, setClinicaId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const clinicas = useMemo(() => {
    if (!escolha?.precisaClinica) return []
    const tipo = clinicaTipoDoPerfil(escolha.perfil)
    return (loadAppData().clinicas ?? []).filter((c) => (c.tipo ?? 'clinica') === tipo)
  }, [escolha])

  if (!adminTeste) return <Navigate to="/login" replace />

  const entrar = async (item: AdminSetorEscolha, clinica?: string) => {
    setBusy(true)
    setError('')
    try {
      const route = await adminEntrarNoSetor(item.perfil, clinica, item.etapa, item.label)
      navigate(item.rota || route)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível abrir o setor.')
    } finally {
      setBusy(false)
    }
  }

  const onEscolher = (item: AdminSetorEscolha) => {
    setError('')
    if (!item.precisaClinica) {
      void entrar(item)
      return
    }
    setEscolha(item)
    setClinicaId('')
  }

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Admin
        </Typography>
        <Typography variant="body2" sx={{ mt: 0.5, color: 'text.secondary' }}>
          {adminTeste.nome} · escolha o setor para testar
        </Typography>
      </Box>

      {error ? <Alert severity="error">{error}</Alert> : null}

      {!escolha ? (
        <Stack spacing={1}>
          {ADMIN_SETORES_TESTE.map((item) => (
            <Button
              key={item.id}
              variant="outlined"
              disabled={busy}
              onClick={() => onEscolher(item)}
              sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
            >
              {item.label}
            </Button>
          ))}
          <Button
            variant="contained"
            disabled={busy}
            onClick={() => navigate(ADMIN_TECNOLOGIA_ROUTE)}
            sx={{ justifyContent: 'flex-start', textTransform: 'none', mt: 1 }}
          >
            Tecnologia e funcionalidade
          </Button>
        </Stack>
      ) : (
        <Stack spacing={1.5}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            {escolha.label}
          </Typography>
          {clinicas.length > 0 ? (
            <TextField
              select
              label="Clínica"
              value={clinicaId}
              onChange={(e) => setClinicaId(e.target.value)}
              fullWidth
            >
              {clinicas.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.nome}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <Alert severity="info">
              Ainda não há clínica deste tipo. O teste abre uma clínica de teste do Admin.
            </Alert>
          )}
          <Button
            variant="contained"
            disabled={busy || (clinicas.length > 0 && !clinicaId)}
            onClick={() => void entrar(escolha, clinicaId || undefined)}
            sx={{ textTransform: 'none' }}
          >
            Entrar
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              setEscolha(null)
              setClinicaId('')
            }}
            sx={{ textTransform: 'none' }}
          >
            Voltar
          </Button>
        </Stack>
      )}

      <Button
        color="inherit"
        disabled={busy}
        onClick={() => {
          void logoutAdmin().then(() => navigate('/login'))
        }}
        sx={{ textTransform: 'none' }}
      >
        Sair
      </Button>
    </Stack>
  )
}
