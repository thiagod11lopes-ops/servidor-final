# -*- coding: utf-8 -*-
"""Gera PDF do relatório de segurança AcompOPMS (somente AcompOPMS)."""
from pathlib import Path

from fpdf import FPDF

OUT = Path(__file__).resolve().parent / "Relatorio_Seguranca_AcompOPMS.pdf"
FONT = Path(r"C:\Windows\Fonts\arial.ttf")
FONT_BOLD = Path(r"C:\Windows\Fonts\arialbd.ttf")
FONT_ITALIC = Path(r"C:\Windows\Fonts\ariali.ttf")


class ReportPDF(FPDF):
    def header(self):
        if self.page_no() == 1:
            return
        self.set_font("Report", "I", 8)
        self.set_text_color(90, 90, 90)
        self.cell(0, 6, "AcompOPMS — Relatório de segurança do servidor", align="L")
        self.ln(8)

    def footer(self):
        self.set_y(-12)
        self.set_font("Report", "I", 8)
        self.set_text_color(120, 120, 120)
        self.cell(0, 8, f"Página {self.page_no()}/{{nb}}", align="C")


def ensure_space(pdf: ReportPDF, h: float = 20):
    if pdf.get_y() + h > pdf.page_break_trigger:
        pdf.add_page()


def h2(pdf: ReportPDF, text: str):
    ensure_space(pdf, 16)
    pdf.set_x(pdf.l_margin)
    pdf.ln(2)
    pdf.set_font("Report", "B", 12)
    pdf.set_text_color(30, 70, 55)
    pdf.multi_cell(0, 7, text)
    pdf.set_x(pdf.l_margin)
    pdf.ln(1)


def h3(pdf: ReportPDF, text: str):
    ensure_space(pdf, 12)
    pdf.set_x(pdf.l_margin)
    pdf.ln(1)
    pdf.set_font("Report", "B", 10)
    pdf.set_text_color(40, 40, 40)
    pdf.multi_cell(0, 6, text)
    pdf.set_x(pdf.l_margin)
    pdf.ln(0.5)


def body(pdf: ReportPDF, text: str):
    pdf.set_x(pdf.l_margin)
    pdf.set_font("Report", "", 10)
    pdf.set_text_color(30, 30, 30)
    pdf.multi_cell(0, 5.5, text)
    pdf.set_x(pdf.l_margin)
    pdf.ln(1)


def bullet(pdf: ReportPDF, text: str):
    pdf.set_x(pdf.l_margin)
    pdf.set_font("Report", "", 10)
    pdf.set_text_color(30, 30, 30)
    pdf.multi_cell(0, 5.5, f"-  {text}")
    pdf.set_x(pdf.l_margin)


def kv_block(pdf: ReportPDF, pairs: list[tuple[str, str]]):
    for k, v in pairs:
        ensure_space(pdf, 14)
        pdf.set_x(pdf.l_margin)
        pdf.set_font("Report", "B", 9)
        pdf.set_text_color(25, 25, 25)
        pdf.multi_cell(0, 5, k)
        pdf.set_x(pdf.l_margin)
        pdf.set_font("Report", "", 9)
        pdf.set_text_color(50, 50, 50)
        pdf.multi_cell(0, 5, v)
        pdf.set_x(pdf.l_margin)
        pdf.ln(1)


def main():
    if not FONT.exists() or not FONT_BOLD.exists():
        raise SystemExit(f"Fonte Arial não encontrada em {FONT}")

    pdf = ReportPDF(orientation="P", unit="mm", format="A4")
    pdf.add_font("Report", "", str(FONT))
    pdf.add_font("Report", "B", str(FONT_BOLD))
    pdf.add_font("Report", "I", str(FONT_ITALIC if FONT_ITALIC.exists() else FONT))
    pdf.alias_nb_pages()
    pdf.set_auto_page_break(auto=True, margin=16)
    pdf.add_page()

    pdf.set_font("Report", "B", 18)
    pdf.set_text_color(20, 50, 40)
    pdf.multi_cell(0, 9, "Relatório de segurança — AcompOPMS")
    pdf.ln(2)
    body(
        pdf,
        "Destinatário: responsável pela segurança do servidor\n"
        "Sistema: AcompOPMS (Timeline de processos, portais e Dashboard administrativo)\n"
        "Objetivo: apresentar os controles de segurança em vigor, o que foi reforçado "
        "recentemente e os riscos residuais que ainda merecem acompanhamento.",
    )

    h2(pdf, "1. Resumo executivo")
    body(pdf, "O AcompOPMS opera em modelo servidor portátil + aplicação web, com:")
    bullet(pdf, "Autenticação de usuários via Supabase Auth (senhas com hash no serviço de identidade)")
    bullet(pdf, "Isolamento por organização (tenant) no banco PostgreSQL (RLS)")
    bullet(
        pdf,
        "Dashboard administrativo na máquina do servidor, com login de Administrador do Windows",
    )
    bullet(pdf, "Token de primeiro acesso emitido pela CLTI/Dashboard (uso único operacional)")
    pdf.ln(1)
    body(
        pdf,
        "Foram eliminados caminhos de acesso sem senha e o uso de modo local/IndexedDB em "
        "ambiente real sem Supabase passa a ser bloqueado ou fortemente avisado.",
    )
    body(
        pdf,
        "O sistema está adequado a operação em intranet / servidor controlado pela CLTI, "
        "desde que o host, a rede e o Dashboard permaneçam sob custódia administrativa. "
        "Ainda há pontos de melhoria (seção 6).",
    )

    h2(pdf, "2. Escopo avaliado")
    kv_block(
        pdf,
        [
            ("App web (Vite/React)", "Portais Gestor, Clínica, Ordenador, Financeiro, bate-papo"),
            ("Supabase local (Auth + Postgres)", "Identidade, JWT, dados e políticas RLS"),
            ("Dashboard (127.0.0.1:9787)", "Cadastro HNMD, tokens, reset de senha, backup"),
            ("Gateway (Nginx)", "Exposição do app na LAN (HTTP/HTTPS)"),
        ],
    )
    body(
        pdf,
        "Fora deste relatório: segurança física do hardware, política de Active Directory da OM "
        "e varredura de vulnerabilidades de terceiros (Docker/SO), salvo onde impactam "
        "diretamente o produto.",
    )

    h2(pdf, "3. Modelo de ameaça (visão prática)")
    kv_block(
        pdf,
        [
            ("Acesso indevido de usuário de setor", "Controles: login/senha Auth + perfil/portal"),
            ("Conta sem senha inicial", "Controles: token de primeiro acesso + política forte na definição"),
            ("Outra organização ver dados", "Controles: RLS por tenant_id + JWT"),
            (
                "Setor alterar configuração da organização",
                "Controles: merge scoped no app_state (gestor vs setor)",
            ),
            (
                "Uso do Dashboard por quem não é admin do PC",
                "Controles: login Windows Administrators + bind localhost",
            ),
            ("Entrar sem autenticação", "Controles: modo aberto removido"),
            (
                "Operar produção em IndexedDB local",
                "Controles: bloqueio em ambiente real sem Supabase",
            ),
        ],
    )

    h2(pdf, "4. Controles de segurança em vigor")

    h3(pdf, "4.1 Identidade e senhas (usuários da Timeline)")
    bullet(pdf, "Contas no Supabase Auth; senhas com hash pelo serviço de identidade (padrão GoTrue/bcrypt).")
    bullet(pdf, "Identificação de setor: código HNMD-… e e-mail sintético interno (…@hnmd.local).")
    bullet(
        pdf,
        "Primeiro acesso: token gerado no Dashboard (8 caracteres) → usuário define senha "
        "(mín. 8, maiúscula, minúscula, número e símbolo) → token invalidado.",
    )
    bullet(pdf, "Logins seguintes: HNMD + senha (mín. 6 na tela de entrada; criação continua na política 8+).")
    bullet(
        pdf,
        "Recuperação operacional: CLTI / novo token ou reset no Dashboard (não depende de e-mail automático).",
    )
    bullet(
        pdf,
        'Opção "Confiar neste computador": lembra apenas o login, nunca a senha; sem confiança, '
        "a sessão não persiste ao fechar o navegador.",
    )

    h3(pdf, "4.2 Token de primeiro acesso")
    bullet(pdf, "Emitido e controlado no Dashboard do servidor.")
    bullet(pdf, "Uso único no fluxo de claim; após senha definida, o token é limpo do cadastro.")
    bullet(
        pdf,
        "Armazenado no estado local do servidor em forma legível para a CLTI entregar — não é hash "
        "(risco residual: acesso ao arquivo no host).",
    )
    bullet(pdf, "Segredos auxiliares no host podem usar DPAPI LocalMachine (proteção Windows no equipamento).")

    h3(pdf, "4.3 Sessões")
    bullet(pdf, "Sessão de aplicação: JWT Supabase.")
    bullet(pdf, "Marcadores de sessão por portal no navegador (IndexedDB) — subordinados ao Auth.")
    bullet(pdf, "Dashboard: cookie HttpOnly assinado com HMAC-SHA256, validade aproximada de 8 horas.")

    h3(pdf, "4.4 Autorização e dados")
    bullet(pdf, "Quatro portais com perfis distintos (Gestor, Clínica, Ordenador, Financeiro).")
    bullet(pdf, "Dados da organização vinculados a tenant_id; RLS restringe leitura/escrita ao tenant autenticado.")
    bullet(
        pdf,
        "Reforço recente: ao gravar o estado (app_state), membros de setor não podem sobrescrever "
        "configuração sensível (tenantMeta, credenciais, definição de workflow, exclusões em massa, "
        "marcadores de wipe/restore) nem apagar/rebaixar contas de gestor. Continuam podendo operar "
        "o fluxo (pedidos, planilhas, histórico, arquivamento, chat).",
    )

    h3(pdf, "4.5 Dashboard administrativo (host)")
    bullet(pdf, "Escuta em 127.0.0.1:9787 (não é o canal público do app na LAN).")
    bullet(pdf, "Login obrigatório com usuário e senha de conta Administrador do Windows.")
    bullet(pdf, "Funções admin (cadastro, reset, backup/wipe, UI) exigem sessão autenticada.")
    bullet(
        pdf,
        "Endpoints necessários ao primeiro acesso e ao diretório do bate-papo permanecem "
        "alcançáveis pelo app via proxy do gateway (sem senha Windows), pois fazem parte do "
        "fluxo de login dos setores — mitigados por token de uso único / senha já definida.",
    )

    h3(pdf, "4.6 Endurecimento operacional recente")
    kv_block(
        pdf,
        [
            ("Remoção do Entrar sem senha / modo aberto", "Elimina bypass de autenticação"),
            (
                "Bloqueio de modo local sem Supabase em ambiente real",
                "Impede operação produtiva só com IndexedDB",
            ),
            (
                "Aviso forte em DEV local e em modo demonstração",
                "Deixa explícito que não é ambiente de dados reais",
            ),
            ("Login Windows no Dashboard", "Alinha acesso admin à senha do próprio servidor"),
        ],
    )

    h2(pdf, "5. Arquitetura resumida")
    body(
        pdf,
        "Estações na LAN acessam o Gateway (HTTP/HTTPS). O gateway encaminha ao app web e ao "
        "Auth/API Supabase (JWT + RLS). Parte das APIs de primeiro acesso / diretório HNMD é "
        "proxied ao Dashboard em localhost no PC do servidor. O Dashboard (:9787) exige login de "
        "Administrador Windows para cadastro, tokens, reset e backup.",
    )
    body(
        pdf,
        "Premissa de confiança: quem controla o host do servidor (SO, backups, Dashboard, "
        "Docker/Supabase) controla a raiz da segurança. A aplicação reforça identidade, sessão e "
        "isolamento de dados entre usuários/organizações.",
    )

    h2(pdf, "6. Riscos residuais e recomendações")
    kv_block(
        pdf,
        [
            (
                "Risco: token de primeiro acesso em texto no host (Severidade: Média)",
                "Recomendação: restringir ACL da pasta state; considerar hash do token + revelação única na UI",
            ),
            (
                "Risco: APIs de verify/claim acessíveis via gateway (Severidade: Média)",
                "Recomendação: rate limit + auditoria de tentativas falhas; expiração curta do token",
            ),
            (
                "Risco: autorização fina de workflow ainda em grande parte no cliente (Severidade: Média)",
                "Recomendação: validar no servidor (RPC) avançar etapa / excluir / arquivar por perfil",
            ),
            (
                "Risco: Dashboard depende de perímetro localhost + senha Windows (Severidade: Baixa–média)",
                "Recomendação: manter RDP/admin só para CLTI; não publicar 9787 na LAN",
            ),
            (
                "Risco: gateway HTTP sem TLS na LAN (Severidade: conforme política da OM)",
                "Recomendação: preferir HTTPS + CA instalada nas estações",
            ),
            (
                "Risco: sem self-service de e-mail (Aceito no modelo portátil)",
                "Recomendação: manter procedimento formal CLTI documentado",
            ),
        ],
    )

    h2(pdf, "7. Procedimentos que a segurança/CLTI deve manter")
    bullet(pdf, "Cadastro de setor só no Dashboard, por administrador do servidor.")
    bullet(pdf, "Entrega do token por canal controlado; orientar uso imediato e não reutilizar.")
    bullet(pdf, "Reset de senha apenas via Dashboard (ou novo token).")
    bullet(pdf, "Backup periódico dos dados + teste de restauração.")
    bullet(pdf, "Não habilitar VITE_ALLOW_LOCAL_DATASOURCE em build/servidor real.")
    bullet(pdf, "Garantir dataSource supabase com URL e chave corretas no server-config do host.")
    bullet(pdf, "Acesso ao PC do servidor apenas com contas administrativas da OM.")

    h2(pdf, "8. Conclusão")
    body(
        pdf,
        "O AcompOPMS não opera mais com acesso aberto sem senha. A autenticação dos usuários "
        "finais está no Auth com hash de senha; o isolamento de dados usa tenant + RLS; o painel "
        "administrativo do host exige credencial de Administrador do Windows; e o modo local sem "
        "Supabase é tratado como não produtivo, com bloqueio em ambiente real.",
    )
    body(
        pdf,
        "O perfil de risco remanescente é típico de aplicação intranet em servidor dedicado: a "
        "segurança final depende do controle do host e da rede pela CLTI, complementado pelos "
        "controles de aplicação descritos neste relatório. Os próximos ganhos mais relevantes, "
        "se priorizados, são hash/expiração de tokens, rate limit nos endpoints de claim e "
        "validação server-side das ações críticas do workflow.",
    )
    pdf.ln(2)
    pdf.set_font("Report", "I", 9)
    pdf.set_text_color(80, 80, 80)
    pdf.multi_cell(
        0,
        5,
        "Documento preparado para apresentação à área de segurança do servidor.\n"
        "Pode ser anexado a ATA/checklist de homologação.",
    )

    pdf.output(OUT)

    print(str(OUT))


if __name__ == "__main__":
    main()
