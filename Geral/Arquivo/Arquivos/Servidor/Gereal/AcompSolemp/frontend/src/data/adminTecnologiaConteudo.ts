export type AdminDocTabela = {
  colunas: string[]
  linhas: string[][]
}

export type AdminDocBloco = {
  titulo: string
  paragrafos?: string[]
  itens?: string[]
  tabela?: AdminDocTabela
}

export type AdminDocAba = {
  id: string
  label: string
  resumo: string
  blocos: AdminDocBloco[]
}

export const ADMIN_TECNOLOGIA_ABAS: AdminDocAba[] = [
  {
    id: 'visao',
    label: 'Visão geral',
    resumo: 'O que o sistema faz e o que o responsável recebe.',
    blocos: [
      {
        titulo: 'Finalidade',
        paragrafos: [
          'O AcompOPMS acompanha o ciclo de materiais consignados e medicamentos do hospital: a clínica ou o setor de medicamento monta a planilha, os setores conferem, a indenização é registrada e, quando há material, a SOLEMP segue até o empenho.',
          'Cada processo ganha um número PED e uma timeline. O andamento fica visível para o setor responsável, e o Gestor acompanha o conjunto.',
        ],
      },
      {
        titulo: 'O que esta tela entrega',
        itens: [
          'Funcionalidades de cada portal.',
          'Tecnologias usadas no aplicativo, no banco e no servidor.',
          'Fluxo da clínica, do medicamento e das duas trilhas paralelas.',
          'Perfis, acessos e limites de cada setor.',
          'Controles de segurança e cuidados de administração.',
          'Rotina do servidor: início, backup, atualização e acesso pela rede.',
        ],
      },
      {
        titulo: 'Quem administra',
        paragrafos: [
          'O Admin entra pelo login do sistema e escolhe o setor de teste. Só o Admin abre o painel do servidor e esta documentação.',
          'O cadastro de usuário é feito pelo Admin, no painel do servidor aberto pelo sistema, ou direto no servidor, no Dashboard local.',
          'O Gestor consulta a lista de cadastros e administra prazos, timelines, balanço, relatórios e arquivos. O Gestor não cadastra usuário e não abre o painel do servidor.',
        ],
      },
    ],
  },
  {
    id: 'funcionalidades',
    label: 'Funcionalidades',
    resumo: 'O que cada portal permite fazer.',
    blocos: [
      {
        titulo: 'Entrada',
        itens: [
          'Login único por setor e senha.',
          'Primeiro acesso com o usuário já cadastrado pelo Admin ou direto no servidor.',
          'Recuperação e redefinição de senha.',
          'Opção de confiar no computador, para uso pessoal ou controlado.',
        ],
      },
      {
        titulo: 'Clínica e Medicamento',
        itens: [
          'Montagem e envio da planilha.',
          'Lista de enviados e timeline do processo.',
          'Correção quando a planilha é devolvida.',
          'Balanço e bate-papo.',
          'A clínica envia IMH, Divisão de Material, ou as duas juntas.',
          'O medicamento envia a planilha de medicamentos para a IMH.',
        ],
      },
      {
        titulo: 'Setores da Divisão de Material',
        itens: [
          'Auditoria confere as linhas da planilha IMH e encaminha para a IMH.',
          'IMH registra a indenização. Ao concluir, o Indenizado é encerrado junto.',
          'Confecção recebe a planilha da Divisão de Material e confecciona a SOLEMP.',
          'Aguardando NE registra a nota fiscal. O empenho já consta no número da SOLEMP.',
          'Empenhado fica concluído quando Aguardando NE envia a planilha.',
          'Cada setor recebe a planilha antes de enviar, pode devolver com justificativa e consulta o arquivo da própria etapa.',
        ],
      },
      {
        titulo: 'Gestor',
        itens: [
          'Dashboard, timelines e detalhe do processo.',
          'Consulta da lista de clínicas, medicamentos, setores e usuários já cadastrados.',
          'Prazos das etapas.',
          'Balanço e relatórios.',
          'Arquivo de todos os setores.',
          'Reversões: ciência e resposta.',
          'Bate-papo e configurações.',
        ],
      },
      {
        titulo: 'Recursos comuns',
        itens: [
          'Notificações de pendência, devolução e andamento.',
          'Busca de processos.',
          'Checklist de linha: Auditar na Auditoria e Indenizar na IMH.',
          'Valor a indenizar e valor indenizado, com percentual conforme o vínculo.',
          'Anexos da planilha visíveis na timeline.',
          'Histórico e auditoria do PED: quem alterou, quando e em qual etapa.',
          'Arquivo automático quando o setor conclui ou encaminha o documento.',
        ],
      },
    ],
  },
  {
    id: 'tecnologia',
    label: 'Tecnologia',
    resumo: 'Peças que formam o sistema e onde cada uma roda.',
    blocos: [
      {
        titulo: 'Aplicativo',
        tabela: {
          colunas: ['Camada', 'Tecnologia'],
          linhas: [
            ['Interface', 'React 19, TypeScript e Material UI'],
            ['Empacotamento', 'Vite'],
            ['Rotas', 'React Router'],
            ['Consultas na tela', 'TanStack Query e TanStack Table'],
            ['Formulários', 'React Hook Form e Zod'],
            ['Planilhas e documentos', 'Leitura e geração de ODS, XLSX e PDF'],
            ['Sessão local', 'IndexedDB no navegador, sincronizada com o servidor'],
          ],
        },
      },
      {
        titulo: 'Servidor',
        tabela: {
          colunas: ['Peça', 'Função'],
          linhas: [
            ['Windows', 'Computador que hospeda o sistema na rede local'],
            ['Docker', 'Sobe o banco e os serviços do Supabase'],
            ['PostgreSQL', 'Dados do hospital, com isolamento por organização'],
            ['Supabase Auth', 'Login e senha dos usuários'],
            ['API', 'Leitura e gravação autenticadas'],
            ['Gateway nginx', 'Publica o sistema em HTTP na porta 80 e HTTPS na porta 443'],
            ['Painel do servidor', 'Administração local em 127.0.0.1, porta 9787'],
          ],
        },
      },
      {
        titulo: 'Publicação',
        itens: [
          'Na rede, o gateway entrega a versão compilada do aplicativo, pasta frontend/dist.',
          'O endereço de uso é https://IP-do-servidor/ ou o nome amigável cadastrado.',
          'HTTP na porta 80 atende quando o certificado ainda não foi instalado no cliente.',
          'A porta 5173 fica para desenvolvimento neste computador.',
          'O painel do servidor escuta só em 127.0.0.1. O Admin abre esse painel pelo próprio sistema, em tela cheia.',
        ],
      },
      {
        titulo: 'Pastas de referência',
        itens: [
          'Aplicativo: Geral/Arquivo/Arquivos/Servidor/Gereal/AcompSolemp/frontend',
          'Banco e migrações: AcompSolemp/supabase e supabase-master/docker',
          'Servidor portátil, gateway e painel: AcompSolemp/servidor-portatil',
          'Configuração de endereço: servidor-portatil/config.env e frontend/public/server-config.js',
        ],
      },
    ],
  },
  {
    id: 'fluxo',
    label: 'Fluxo',
    resumo: 'Como o processo anda da planilha até o encerramento.',
    blocos: [
      {
        titulo: 'Clínica com IMH e Divisão de Material',
        paragrafos: [
          'Quando a clínica envia as duas planilhas, o processo abre duas trilhas ao mesmo tempo. A Auditoria não espera a Confecção, e a Confecção não espera a Auditoria.',
        ],
        itens: [
          'Trilha da indenização: Auditoria, depois IMH, depois Indenizado.',
          'Trilha do material: Confecção de SOLEMP, depois Aguardando NE, depois Empenhado.',
          'O processo só encerra quando cada trilha iniciada chega ao fim.',
        ],
      },
      {
        titulo: 'Clínica só com IMH',
        itens: [
          'O envio segue para a Auditoria.',
          'A Auditoria encaminha para a IMH.',
          'A IMH conclui e o Indenizado é encerrado automaticamente.',
        ],
      },
      {
        titulo: 'Medicamento',
        itens: [
          'A planilha de medicamentos segue direto para a IMH.',
          'A IMH confere e indeniza.',
          'O processo encerra com a conclusão da IMH e do Indenizado.',
          'Não há trilha de Confecção, Aguardando NE nem Empenhado.',
        ],
      },
      {
        titulo: 'Regras de andamento',
        itens: [
          'O setor precisa receber a planilha antes de enviar.',
          'A devolução exige justificativa e volta para o destino escolhido, inclusive a origem.',
          'Se a clínica ou o medicamento reenviar a planilha, as marcas de Auditar e Indenizar são zeradas.',
          'O servidor valida a mudança de etapa. Perfil errado, processo encerrado e salto de etapa são recusados.',
          'Duas estações no mesmo processo usam revisão do registro. A segunda gravação conflitante é avisada e o estado local é refeito.',
        ],
      },
      {
        titulo: 'Arquivo',
        tabela: {
          colunas: ['Etapa', 'O que o arquivo guarda'],
          linhas: [
            ['Auditoria', 'Planilha encaminhada à IMH. Sem número de empenho. Com valor indenizado.'],
            ['IMH', 'Planilha arquivada ao concluir. Sem número de empenho. Com valor indenizado.'],
            ['Indenizado', 'Consulta do encerramento da indenização. Sem número de empenho.'],
            ['Confecção', 'SOLEMP encaminhada. Sem número de empenho.'],
            ['Aguardando NE', 'Nota fiscal e empenho da SOLEMP.'],
            ['Empenhado', 'Fluxo finalizado, com número da nota fiscal.'],
          ],
        },
      },
    ],
  },
  {
    id: 'perfis',
    label: 'Perfis e acessos',
    resumo: 'Quem entra em cada portal e o que pode alterar.',
    blocos: [
      {
        titulo: 'Perfis',
        tabela: {
          colunas: ['Perfil', 'Portal', 'Responsabilidade'],
          linhas: [
            ['Admin', 'Seleção de setores e painel do servidor', 'Cadastrar usuários, testar setores, administrar o servidor e consultar esta documentação.'],
            ['Gestor', 'Gestor', 'Consultar cadastros, prazos, acompanhamento, relatórios, arquivo e reversões.'],
            ['Clínica', 'Clínica', 'Planilhas e processos da própria clínica.'],
            ['Medicamento', 'Clínica', 'Planilhas e processos do setor de medicamento.'],
            ['Auditoria', 'Setor', 'Conferir e encaminhar a planilha IMH.'],
            ['IMH', 'Setor', 'Indenizar e concluir a trilha da indenização.'],
            ['Confecção', 'Setor', 'Confeccionar a SOLEMP e acompanhar a cadeia até o empenho, conforme o cadastro.'],
            ['Aguardando NE', 'Financeiro', 'Registrar a nota fiscal e concluir o envio.'],
            ['Empenhado', 'Clínica de consulta', 'Consultar os processos empenhados.'],
          ],
        },
      },
      {
        titulo: 'Limites',
        itens: [
          'A clínica vê e altera somente os próprios processos e planilhas.',
          'O setor age somente na etapa da qual é responsável.',
          'Um usuário pode ter mais de um setor no cadastro. O menu mostra as abas autorizadas.',
          'Quem tem IMH também consulta Indenizado. Quem tem Aguardando NE também consulta Empenhado, conforme o cadastro.',
          'O Gestor consulta os cadastros e não inclui nem exclui usuário.',
          'O Gestor não abre o painel do servidor.',
          'O Admin pode entrar em cada setor para teste. A barra Admin em teste permite trocar de setor.',
        ],
      },
      {
        titulo: 'Cadastro de acesso',
        itens: [
          'O cadastro de usuário é feito pelo Admin, pelo painel do servidor dentro do sistema, ou direto no servidor, pelo Dashboard local.',
          'O Gestor apenas consulta a lista. Inclusão, alteração e exclusão ficam com o Admin ou com o Dashboard do servidor.',
          'O primeiro acesso usa o cadastro já existente. A senha fica no serviço de autenticação.',
          'Conta pausada não entra até ser liberada.',
          'O perfil Admin nasce do cadastro do servidor. A tela de login não escolhe esse perfil.',
        ],
      },
    ],
  },
  {
    id: 'seguranca',
    label: 'Segurança',
    resumo: 'Controles que o administrador precisa manter.',
    blocos: [
      {
        titulo: 'Senhas',
        paragrafos: [
          'A senha do usuário é conferida pelo Supabase Auth, serviço GoTrue. O banco de autenticação guarda o resultado do algoritmo bcrypt, identificado pelo prefixo $2a$. O aplicativo envia a senha só no momento do login, da definição ou da troca, e não grava a senha em texto na tela.',
        ],
        itens: [
          'A senha precisa ter no mínimo 8 caracteres, com letra maiúscula, letra minúscula, número e símbolo.',
          'Essa regra vale na tela e no servidor. Senha fora da regra é recusada.',
          'No computador servidor, o painel também guarda uma cópia protegida pela DPAPI do Windows, no escopo LocalMachine. Essa cópia fica no próprio servidor e serve à administração local.',
          'A lista pública de login não mostra senha nem máscara de senha.',
          'A recuperação de senha gera um novo token de primeiro acesso. O usuário usa esse token para definir a senha nova.',
        ],
      },
      {
        titulo: 'Token de primeiro acesso',
        paragrafos: [
          'Enquanto o usuário ainda não definiu a senha, o servidor gera um token de primeiro acesso. Esse token não é o JWT da sessão. Ele só libera a criação da senha.',
          'Na redefinição de senha, o administrador gera um novo token de primeiro acesso. O usuário informa esse token e define a senha nova.',
        ],
        itens: [
          'O token tem 8 caracteres, gerados pelo servidor com letras e números, sem caracteres fáceis de confundir.',
          'O Admin vê o token no painel do servidor, ou o responsável vê o token direto no Dashboard local do servidor.',
          'No primeiro acesso, o usuário informa o token. O servidor compara o token com o cadastro.',
          'Token inválido impede a definição da senha.',
          'Depois que a senha é criada, o token é apagado do cadastro e deixa de valer.',
          'A lista pública de login não expõe o token.',
        ],
      },
      {
        titulo: 'Sessão e token de acesso',
        paragrafos: [
          'Depois do login, o GoTrue emite um token de acesso no formato JWT, assinado com HS256. Esse token identifica a sessão nas chamadas ao banco e à API.',
        ],
        itens: [
          'O token de acesso vale 1 hora.',
          'O cliente Supabase guarda a sessão no navegador e renova o token automaticamente.',
          'Sem sessão válida, as telas internas voltam para a entrada.',
          'A redefinição de senha gera um novo token de primeiro acesso, usado só para definir a senha nova.',
        ],
      },
      {
        titulo: 'Autenticação do painel do servidor',
        itens: [
          'O Dashboard local pede usuário e senha de Administrador do Windows. A conferência usa a API LogonUser do Windows.',
          'A sessão do painel fica em cookie HttpOnly, assinado com HMAC-SHA256, e vale 8 horas.',
          'O Admin abre o mesmo painel pelo sistema, com a sessão JWT do próprio login e uma sessão de visualização do painel.',
          'O Gestor não recebe essa sessão de visualização.',
        ],
      },
      {
        titulo: 'Autorização e dados',
        itens: [
          'O banco isola os dados por organização.',
          'A gravação passa por funções do servidor, com regra de perfil, clínica e etapa.',
          'A mudança de etapa é validada no servidor.',
          'Cada registro tem revisão. Conflito entre estações não sobrescreve em silêncio.',
          'Anexos e planilhas seguem o mesmo controle de acesso do processo.',
        ],
      },
      {
        titulo: 'Rede e painel',
        itens: [
          'O uso normal é pela rede local, de preferência em HTTPS.',
          'O certificado da autoridade local precisa estar instalado nos computadores clientes.',
          'O painel do servidor não fica aberto para a rede como página pública. O Admin entra por sessão do sistema.',
          'O Gestor não recebe sessão de visualização do painel.',
          'Há registro de acesso: entrada, cadastro, alteração e exclusão de usuário, e troca de senha.',
        ],
      },
      {
        titulo: 'Dados sensíveis',
        itens: [
          'Planilhas e processos contêm dados de pacientes, NIP e valores. O acesso deve ficar restrito aos setores cadastrados.',
          'Arquivos de configuração do banco e do servidor ficam no computador do servidor e não devem ser copiados para estações comuns.',
          'Backup em ZIP contém os dados do hospital. Guarde o arquivo em local controlado.',
          'A exclusão de um processo e a limpeza geral dos dados são ações administrativas. Faça backup antes.',
        ],
      },
    ],
  },
  {
    id: 'administracao',
    label: 'Administração',
    resumo: 'Rotina de quem recebe e mantém o servidor.',
    blocos: [
      {
        titulo: 'Ligar e usar',
        itens: [
          'No computador servidor, use o atalho de início do AcompOPMS ou Iniciar Servidor.',
          'Confirme Docker, banco, gateway e painel no Dashboard local.',
          'Os clientes abrem o endereço HTTPS do servidor depois de instalar o certificado.',
          'Para parar, use o comando de parada do servidor. Não desligue o computador no meio de uma gravação.',
          'O início automático pode subir o sistema após o login do Windows, se tiver sido instalado.',
        ],
      },
      {
        titulo: 'Painel do servidor',
        itens: [
          'Cadastro de usuários, setores e responsáveis, feito pelo Admin ou direto neste painel no servidor.',
          'Histórico de acessos.',
          'Estado dos serviços.',
          'Backup em ZIP, carga de dados e exclusão dos dados do sistema.',
          'Instalação de atualização a partir do executável gerado para o servidor.',
        ],
      },
      {
        titulo: 'Backup',
        itens: [
          'Faça o backup antes de atualizar, limpar dados ou alterar o servidor.',
          'O ZIP vai para a pasta Downloads do computador servidor.',
          'A restauração deve ser conferida: processos, planilhas, cadastros e anexos.',
          'Guarde pelo menos uma cópia fora do disco do servidor.',
        ],
      },
      {
        titulo: 'Atualização',
        itens: [
          'A versão usada na rede é a pasta compilada publicada pelo gateway.',
          'Depois de alterar o aplicativo, gere a versão compilada e aplique o endereço do servidor.',
          'O pacote de atualização registra o número instalado no painel.',
          'Não instale uma atualização sem backup e sem conferir o número da versão.',
          'Depois de atualizar, peça aos usuários para recarregar o sistema.',
        ],
      },
      {
        titulo: 'Rede',
        itens: [
          'O IP do servidor precisa permanecer o mesmo, ou o endereço e o certificado devem ser atualizados.',
          'O firewall do Windows precisa liberar o acesso da rede local ao sistema.',
          'Cada cliente instala o certificado uma vez.',
          'Se o nome amigável for usado, o DNS da rede deve apontar para este servidor.',
        ],
      },
    ],
  },
  {
    id: 'operacao',
    label: 'Operação',
    resumo: 'Cuidados do dia a dia e o que conferir na entrega.',
    blocos: [
      {
        titulo: 'Na entrega do sistema',
        itens: [
          'Confirmar o endereço de acesso, o nome amigável e o certificado.',
          'Confirmar os usuários cadastrados pelo Admin ou direto no servidor, e o responsável de cada setor.',
          'Confirmar que o Admin entra, cadastra usuário e que o Gestor só consulta a lista.',
          'Confirmar que o Gestor não abre o painel do servidor.',
          'Fazer um backup inicial e guardar o arquivo.',
          'Percorrer um processo de clínica e um de medicamento até o arquivo.',
          'Conferir se a versão publicada é a mesma que está em uso.',
        ],
      },
      {
        titulo: 'Uso simultâneo',
        paragrafos: [
          'O sistema atende vários usuários na rede local. A capacidade real depende do computador servidor e da quantidade de dados.',
          'Antes de liberar um teste com muitas pessoas ao mesmo tempo, meça de novo login, abertura das telas, gravação de planilha, chat e avanço de etapa. A medição anterior foi feita com a base quase vazia e não substitui essa conferência.',
        ],
      },
      {
        titulo: 'Quando algo falhar',
        itens: [
          'Se o cliente não abre o sistema, confira rede, IP, certificado e se o servidor está ligado.',
          'Se a tela abre e os dados não gravam, confira a sessão, o setor e se o processo ainda está na etapa daquele usuário.',
          'Se duas pessoas editam o mesmo processo, a segunda deve recarregar quando o sistema avisar conflito.',
          'Se o painel do servidor não abre, confira se o Dashboard está em execução no computador servidor.',
          'Os registros de início ficam em servidor-portatil/logs.',
        ],
      },
      {
        titulo: 'O que não fazer',
        itens: [
          'Não compartilhe a senha do Admin nem a senha de administrador do Windows.',
          'Não apague a pasta de dados do banco para “limpar” o sistema. Use o backup e a limpeza do painel.',
          'Não publique o painel do servidor para fora da rede local.',
          'Não avance, devolva ou exclua processo real durante um teste, salvo pedido expresso.',
        ],
      },
    ],
  },
]
