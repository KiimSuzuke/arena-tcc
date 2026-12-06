# Banco de dados do ARENA

O esquema base (usuarios, equipes, campeonatos, campeonato_partidas,
arena_desempenhos, chaves_capitao...) foi criado direto no PostgreSQL durante o
desenvolvimento. Esta pasta passa a registrar as alterações em arquivos SQL
versionados, para que o banco possa ser reconstruído e revisado.

## 1. Antes de qualquer migração: backup

```powershell
pg_dump -h localhost -U SEU_USUARIO -d SEU_BANCO -F c -f arena_backup.dump
```

Para guardar a estrutura atual dentro do projeto (sem dados nem senhas):

```powershell
pg_dump -h localhost -U SEU_USUARIO -d SEU_BANCO --schema-only --no-owner -f database\esquema_atual.sql
```

## 2. Aplicar as migrações (em ordem)

```powershell
psql -h localhost -U SEU_USUARIO -d SEU_BANCO -v ON_ERROR_STOP=1 -f database\migracoes\2026-12-06_01_campeoes_draft_gestao.sql
```

A migração só adiciona tabelas, colunas e índices, roda numa transação e pode
ser executada de novo sem efeito colateral. Também pode ser aberta e executada
no DBeaver/pgAdmin (executar o script inteiro).

**Ela é obrigatória para os módulos novos**: Biblioteca de Campeões, Draft,
séries MD3/MD5, gestão de campeonatos/equipes, perfis, rankings, administração e
recuperação de senha. As telas antigas continuam funcionando, com uma exceção:
a consulta de confrontos passou a ler `formato_serie`, então a classificação
depende da migração.

## 3. Definir o primeiro administrador

```sql
UPDATE public.usuarios SET administrador = TRUE WHERE email = 'seu-email@exemplo.com';
```

Depois disso, novos administradores podem ser definidos em `/admin`.

## O que a migração cria

| Objeto | Para quê |
| --- | --- |
| `usuarios.administrador` | Papel de administrador da plataforma |
| `equipe_integrantes.posicao` | Posição titular (TOP/JGL/MID/AD/SUP) de cada integrante |
| `campeonato_partidas.formato_serie` | MD1, MD3 ou MD5 (padrão MD1 para as partidas existentes) |
| `lol_catalogo`, `lol_campeoes` | Campeões sincronizados do Riot Data Dragon |
| `lol_campeao_posicoes` | Posições jogáveis de cada campeão (várias por campeão) |
| `usuario_campeoes_favoritos` | Favoritos da Biblioteca |
| `partida_jogos` | Cada jogo de uma série, com lado azul/vermelho e vencedor |
| `drafts`, `draft_jogadores`, `draft_acoes` | Draft 5v5: estado, escalação e cada ban/pick |
| `recuperacoes_senha` | Tokens de redefinição de senha (somente o hash) |

Regras garantidas pelo próprio banco: campeão repetido no mesmo Draft, posição
repetida no mesmo lado, pick sem posição e vencedor fora do jogo são recusados
por restrições (`UNIQUE`/`CHECK`), mesmo que alguém chame a API diretamente.
