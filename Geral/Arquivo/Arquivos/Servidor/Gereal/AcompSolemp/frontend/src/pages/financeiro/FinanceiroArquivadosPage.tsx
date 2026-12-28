import { Button, Paper, Alert } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { ArquivadosSetorConteudo } from '@/components/workflow/ArquivadosSetorConteudo'
import { useProcessosArquivadosSetor } from '@/hooks/useProcessosArquivados'
import { useFinanceiroAuth } from '@/contexts/AuthContext'
import { abasArquivadosParaUsuario } from '@/utils/setorNav'

export default function FinanceiroArquivadosPage() {
  const { navigatePortal } = usePortalPaths()
  const { user } = useFinanceiroAuth()
  const abas = user ? abasArquivadosParaUsuario(user) : []
  const { data: processos = [], isLoading } = useProcessosArquivadosSetor(
    abas.map((aba) => aba.etapa),
  )

  if (isLoading) return <LoadingSpinner />

  return (
    <>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={() => navigatePortal('/financeiro/pagamentos')}
        sx={{ mb: 2 }}
      >
        Voltar aos pagamentos
      </Button>

      <PageHeader
        title="Arquivados"
        subtitle="Processos arquivados pelos setores deste usuário"
      />

      <Paper sx={{ p: 2, borderRadius: 3 }}>
        <Alert severity="info" sx={{ mb: 2 }}>
          Documentos arquivados ao finalizar ou encaminhar processos para a próxima fase.
        </Alert>
        <ArquivadosSetorConteudo
          abas={abas}
          processos={processos}
          emptyMessage="Nenhum processo arquivado neste setor ainda."
        />
      </Paper>
    </>
  )
}
