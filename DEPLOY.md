# Publicar o ARENA na internet

Um único serviço no **Render** (Docker) serve o site React e a API no mesmo
endereço, e o banco fica na **Neon** (PostgreSQL gratuito e permanente; o banco
gratuito do Render expira em 30 dias). A senha do banco nunca vai para o
código: fica numa variável de ambiente do Render.

Na primeira inicialização o próprio backend:

1. aplica os scripts de `database/migracoes` (uma vez cada, registrados em `arena_migracoes`);
2. sincroniza os campeões com o Riot Data Dragon;
3. cria o campeonato de demonstração, se o banco não tiver nenhum campeonato;
4. dá o papel de administrador à conta de `Arena__AdministradorEmail` (na hora do cadastro).

> Plano gratuito do Render: o serviço "dorme" após ~15 min sem acesso e o
> primeiro acesso depois disso leva cerca de 1 min. Abra o site alguns minutos
> antes da banca. As sessões ficam salvas no banco e sobrevivem aos reinícios.

## 1. Código no GitHub

Repositório com todo o projeto (sem `node_modules`, `bin`, `obj` e sem senhas).
Cada envio (push) dispara o GitHub Actions (`.github/workflows/ci.yml`), que
compila tudo e roda `testes/ponta-a-ponta.sh` contra um PostgreSQL de teste.

## 2. Banco na Neon

1. https://neon.tech → entrar com o GitHub → criar um projeto (PostgreSQL 16+).
2. Em **Connect**, copie a connection string (`postgresql://...`). O backend
   aceita esse formato diretamente.

Não é preciso rodar nenhum script: as tabelas são criadas pelo backend.

## 3. Site no Render

1. https://render.com → entrar com o GitHub.
2. New + → **Blueprint** → escolha o repositório. O `render.yaml` cria o serviço.
3. Preencha as variáveis pedidas:
   - `ConnectionStrings__Arena`: a connection string da Neon;
   - `Arena__AdministradorEmail`: o e-mail que você vai usar para criar a sua conta no site.
4. Aguarde o build (~5 min na primeira vez). O endereço fica como
   `https://arena-tcc.onrender.com`.
5. Abra o site e **cadastre-se com o e-mail de administrador**.

### Variáveis opcionais

| Variável | Para quê |
| --- | --- |
| `Arena__Origens` | Outros endereços do site (domínio próprio), separados por vírgula |
| `Arena__DadosDemonstracao` | `false` para não criar a demonstração |
| `Email__Host`, `Email__Porta`, `Email__Usuario`, `Email__Senha`, `Email__Remetente` | E-mail de recuperação de senha (SMTP) |

## Levar o banco local para a Neon (opcional)

Só se quiser os dados do seu computador online, num projeto Neon vazio,
**antes** do primeiro deploy (com dados existentes a demonstração não é criada):

```powershell
pg_dump -h localhost -U SEU_USUARIO -d SEU_BANCO --no-owner --no-privileges -f arena_local.sql
psql "postgresql://...neon..." -v ON_ERROR_STOP=1 -f arena_local.sql
```

Apague `arena_local.sql` depois: ele contém dados dos usuários.

## Atualizar depois

Cada push para o GitHub publica uma nova versão automaticamente. Mudanças no
banco entram como um novo arquivo em `database/migracoes` (nome em ordem
alfabética); ele é aplicado uma vez na próxima inicialização.
