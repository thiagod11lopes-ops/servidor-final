# AcompOPMS — Pacote Servidor (offline)

Pacote completo para transformar um PC Windows no **servidor** do sistema AcompOPMS (Dashboard verde + frontend + Supabase local).

## Download

Baixe o ZIP da **Release** mais recente deste repositório (arquivo `AcompOPMS-Servidor-offline.zip`).

1. Extraia no **Desktop** do PC servidor
2. Renomeie a pasta extraída para `Servidor-final` (se necessário)
3. Duplo clique em `Instalar-Servidor-AcompOPMS.cmd`
4. Senha do assistente: **Marinha**
5. Conclua as 12 etapas (aceite UAC; Docker Ready)

## O que vem no pacote

- Instaladores offline: Docker Desktop, Node.js 22, VC++, WSL
- Frontend com `node_modules` (sem precisar de `npm install` na 1ª vez, salvo atualização)
- Supabase self-hosted (`supabase-master/docker`)
- Scripts, Dashboard, gateway HTTPS, certificado/mkcert
- Documentação de atualização e reinício

## Internet

- **Não precisa** de internet para instalar Docker/Node/VC++/WSL (vêm no ZIP)
- **Na primeira subida do Supabase**, o Docker pode baixar imagens da internet uma vez (nginx, Postgres, etc.), se ainda não existirem neste PC
- Depois disso, o servidor opera na rede local

## Atualizações futuras

Quando houver update do app, use a pasta `atualização` (gerada na área de trabalho) — cole dentro de `Servidor-final` e rode `Atualizar.cmd`. Não substitua a pasta inteira.

## Reinício após desligar o PC

1. Login no Windows  
2. Abrir **Docker Desktop** → esperar **Ready**  
3. Atalho **Servidor AcompOPMS** → **Iniciar servidor**

## Relacionado

Código do app (frontend): https://github.com/thiagod11lopes-ops/AcompSolemp
