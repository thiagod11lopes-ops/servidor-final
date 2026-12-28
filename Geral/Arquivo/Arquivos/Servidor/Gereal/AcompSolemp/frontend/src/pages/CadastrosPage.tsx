import { PageHeader } from '@/components/common/PageHeader'
import { UsuariosTab } from '@/components/cadastros/UsuariosTab'

export default function CadastrosPage() {
  return (
    <>
      <PageHeader
        title="Cadastros"
        subtitle="Consulta dos usuários cadastrados pelo Admin ou direto no servidor"
      />
      <UsuariosTab />
    </>
  )
}
