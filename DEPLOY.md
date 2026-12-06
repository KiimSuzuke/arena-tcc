# Publicar o ARENA na internet

Arquitetura publicada: **um único serviço** no Render (Docker) que serve o site
React e a API no mesmo endereço, e um **PostgreSQL na Neon**. As duas
plataformas têm plano gratuito. Nenhuma senha vai para o código: a conexão com
o banco fica numa variável de ambiente do Render.

> Limitações do plano gratuito do Render: o serviço "dorme" após ~15 min sem
> acesso (o primeiro acesso depois disso demora ~1 min) e, a cada reinício,
> quem estava conectado precisa entrar de novo. Para a banca, abra o site
> alguns minutos antes.

## 1. Testar localmente

Antes de publicar, rode o projeto no seu computador (veja `EVOLUCAO-ARENA.md`)
e confirme que `dotnet build` e `npm.cmd run build` terminam sem erro.

## 2. Colocar o código no GitHub

1. Crie uma conta em https://github.com (se ainda não tiver) e instale o
   GitHub Desktop.
2. File → Add local repository → escolha a pasta `arena-tcc` → aceite criar
   o repositório.
3. Confira que **não** aparecem `node_modules`, `bin`, `obj` nem arquivos `.env`
   (o `.gitignore` já os exclui). A senha do banco local fica no
   user-secrets do .NET, fora da pasta do projeto.
4. Commit → Publish repository (pode ser **privado**).

## 3. Criar o banco na Neon

1. Crie uma conta em https://neon.tech → New project → região mais próxima
   (ex.: São Paulo, se disponível) → PostgreSQL 16 ou superior.
2. Em **Connection details**, copie os dados de conexão.
3. Monte a connection string no formato do Npgsql:

   ```
   Host=ep-xxxx.sa-east-1.aws.neon.tech;Database=neondb;Username=neondb_owner;Password=SUA_SENHA;SSL Mode=Require
   ```

4. Leve o seu banco local para a Neon (no PowerShell, na pasta `arena-tcc`):

   ```powershell
   # estrutura + dados do banco local
   pg_dump -h localhost -U SEU_USUARIO -d SEU_BANCO --no-owner --no-privileges -f arena_local.sql

   # envia para a Neon (use a URL "postgresql://..." que a Neon mostra)
   psql "postgresql://neondb_owner:SUA_SENHA@ep-xxxx.neon.tech/neondb?sslmode=require" -v ON_ERROR_STOP=1 -f arena_local.sql

   # aplica a migração nova, se ainda não estava no banco local
   psql "postgresql://...neon..." -v ON_ERROR_STOP=1 -f database\migracoes\2026-12-06_01_campeoes_draft_gestao.sql
   ```

   Também dá para fazer pelo DBeaver: conecte na Neon e execute os dois scripts.
   Apague `arena_local.sql` depois (ele contém os dados dos usuários).

5. Defina o administrador no banco da Neon:

   ```sql
   UPDATE public.usuarios SET administrador = TRUE WHERE email = 'seu-email@exemplo.com';
   ```

## 4. Publicar no Render

1. Crie uma conta em https://render.com entrando com o GitHub.
2. New + → **Blueprint** → escolha o repositório `arena-tcc`. O Render lê o
   `render.yaml` e cria o serviço `arena-tcc` (Docker, plano free).
3. Quando pedir `ConnectionStrings__Arena`, cole a connection string do passo 3.3.
4. Aguarde o build (alguns minutos na primeira vez). O endereço fica parecido
   com `https://arena-tcc.onrender.com`.

O backend aceita automaticamente o endereço do Render (`RENDER_EXTERNAL_URL`).
Para usar um domínio próprio, acrescente a variável
`Arena__Origens = https://seu-dominio.com.br`.

### Variáveis opcionais

| Variável | Para quê |
| --- | --- |
| `Arena__Origens` | Outros endereços do site, separados por vírgula |
| `Arena__FrontendUrl` | Endereço usado no link do e-mail de senha |
| `Email__Host`, `Email__Porta`, `Email__Usuario`, `Email__Senha`, `Email__Remetente` | Envio do e-mail de recuperação de senha (SMTP) |

Sem SMTP, a tela "Esqueci minha senha" avisa que o recurso não está disponível
no site publicado.

## 5. Conferir

- Abra o endereço do Render, crie uma conta e entre.
- Abra **Campeões** (a primeira visita sincroniza o catálogo com a Riot).
- Crie um campeonato de teste e faça um Draft.

## Atualizar depois

Cada commit enviado ao GitHub (Push origin no GitHub Desktop) publica uma nova
versão automaticamente. Mudanças no banco continuam sendo feitas por scripts
em `database/migracoes`, executados na Neon antes do push.
