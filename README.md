# ARENA — plataforma de e-sports

Plataforma de e-sports de League of Legends: jogadores, equipes, campeonatos
com mata-mata, Draft 5v5 (de campeonato e Draft rápido com links por time,
Fearless/Ironman), rankings com Score e divisões automáticas, Coach,
transmissões ao vivo, Academia, blog, biblioteca de campeões e chat de
suporte com assistente de IA e atendimento humano em tempo real.

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 19 + Vite (`frontend/`) |
| Backend | C# ASP.NET Core Minimal API, .NET 10 (`backend/`) |
| Banco | PostgreSQL (Neon) + Npgsql, migrações SQL versionadas (`database/`) |
| Publicação | Docker no Render (`Dockerfile`, `render.yaml`) |
| Testes | GitHub Actions: lint, build e testes de ponta a ponta (`testes/`) |

## Estrutura do projeto

```
arena-tcc/
├── backend/                      API (ASP.NET Core) — também serve o site compilado
│   ├── Program.cs                Configuração, middlewares, autenticação e registro das rotas
│   ├── Endpoints/                Rotas HTTP agrupadas por área (um arquivo por módulo)
│   ├── Servicos/                 Regras e tarefas de fundo (IA do suporte, lives, Draft…)
│   ├── Infraestrutura/           HTTP, segurança, e-mail, migrações e chaves
│   ├── Models/                   Contratos de entrada (requests)
│   └── appsettings*.json         Configurações sem segredos
├── frontend/                     Site (React + Vite)
│   ├── public/                   Ícones, manifest, robots.txt
│   └── src/
│       ├── App.jsx               Rotas (páginas carregadas sob demanda)
│       ├── main.jsx              Entrada da aplicação
│       ├── pages/<área>/         Telas: campeonatos, equipes, draft, conta, competitivo,
│       │                         conteudo, lol, institucional, admin, inicio
│       ├── components/<área>/    Componentes: layout, ui, suporte, admin, campeonatos,
│       │                         equipes, inicio, lol, conta
│       ├── services/             Acesso à API (um serviço por domínio) e preferências
│       ├── context/              Estado global (sessão da conta)
│       └── styles/               Estilos globais e temas
├── database/
│   ├── migracoes/                Scripts SQL em ordem (aplicados uma única vez cada)
│   └── demo/                     Dados de demonstração
├── testes/                       Testes de ponta a ponta e IA falsa usada no CI
├── docs/                         Publicação (DEPLOY.md) e histórico do projeto
├── .github/workflows/            CI: lint, build e testes a cada envio
├── Dockerfile                    Imagem única (site + API)
└── render.yaml                   Blueprint do Render
```

## Convenções

- **Nomes em português** para domínio, arquivos e rotas; componentes React em
  `PascalCase.jsx`, serviços em `NomeService.js`.
- **Backend**: um arquivo `*Endpoints.cs` por módulo, com um método
  `MapearX(this WebApplication app)` chamado no `Program.cs`. SQL com
  parâmetros posicionais (`$1, $2…`) — nunca concatenar valores do usuário.
- **Escritas** exigem o cabeçalho `X-Arena-Request` e origem permitida
  (`ComProtecaoDeEscrita` com login, `ComProtecaoAnonima` sem login);
  rotas de administração usam `ApenasAdministradores` (com auditoria).
- **Banco**: toda mudança é uma nova migração em `database/migracoes/`
  (`AAAA-MM-DD_NN_descricao.sql`), idempotente e dentro de `BEGIN/COMMIT`.
  Migrações já publicadas nunca são editadas.
- **Segredos** só em variáveis de ambiente (Render) ou `dotnet user-secrets`;
  nunca no repositório.
- **Formatação**: `.editorconfig` (2 espaços; 4 no C#), quebras de linha LF
  (`.gitattributes`), ESLint no frontend (`npm run lint`).

## Rodar localmente

```powershell
# 1) Backend (aplica as migrações sozinho ao iniciar)
cd backend
dotnet user-secrets set "ConnectionStrings:Arena" "Host=localhost;Database=arena;Username=...;Password=..."
dotnet run            # http://localhost:5050

# 2) Frontend
cd ../frontend
npm install
npm run dev           # http://localhost:5173
```

Antes de enviar mudanças: `npm run lint` e `npm run build` no frontend e
`dotnet build` no backend. O GitHub Actions roda tudo isso e os testes de
ponta a ponta (`testes/ponta-a-ponta.sh`) a cada envio.

## Variáveis de ambiente principais

| Variável | Para quê |
| --- | --- |
| `ConnectionStrings__Arena` | Banco PostgreSQL (Neon) |
| `Arena__AdministradorEmail` | Conta que vira administradora |
| `Email__ChaveApi`, `Email__Remetente` | Envio de e-mails (Brevo) |
| `Suporte__ChaveIA` | Chave da IA do chat de suporte (opcional; sem ela usa o assistente interno) |
| `Suporte__HoraInicio`, `Suporte__HoraFim`, `Suporte__Dias` | Horário do atendimento humano (padrão seg–sex, 10h–15h) |
| `Tft__Mutador` | Fixa o set do TFT (ex.: `TFTSet18`); sem ela, usa o set padrão mais recente da CommunityDragon |
| `Arena__LimiteLoginPorMinuto` | Tentativas de login por minuto e por IP (padrão 10) |

## Teamfight Tactics

O TFT segue as mesmas seções do LoL em **Torneios**:

- **Biblioteca** (`/tft`): unidades, traços e itens do set atual, com a tabela de receitas.
  Os dados vêm da CommunityDragon e ficam salvos no banco (`tft_conjunto`), atualizados a cada 12 h.
- **Montador** (`/tft/montador`): tabuleiro 4×7 com traços ativos, estrelas e itens; composições
  salvas e públicas (`/tft/composicoes/:id`). Faz o papel do Draft.
- **Torneios** (`/torneios/tft/inscricao`, `/torneios/tft/classificacao`): inscrição individual com
  Riot ID, lobbies de até 8 (1ª rodada sorteada, as seguintes em serpentina pela classificação),
  pontos 8→1 por colocação e desempate por top 4, vitórias e última partida. Ranking geral de TFT.

## ARENA Lobby

Bate-papo entre amigos em `/lobby`, com layout próprio (inspirado no Discord) e o
ícone do ARENA para voltar ao site: amigos, mensagens diretas, servidores com
canais de texto e de voz, convites, reações, respostas, "digitando…" e status.
Chamadas de voz, câmera e transmissão de tela usam WebRTC direto entre as pessoas
(até 10 por sala); o backend só repassa a sinalização pelo canal de eventos (SSE).
Redes muito restritas (sem conexão direta) podem precisar de um servidor TURN.

Também tem formatação de texto (negrito, código, spoiler…), enquetes, mensagens fixadas,
busca, moderação (cargos, expulsar e banir), bloqueio e conversas silenciadas.

**ARENA Elite** (`/lobby/elite`): transmissão em 1080p60, mensagens e imagens maiores,
emojis do servidor em qualquer conversa, perfil personalizado e impulsos de servidor.
Ativação por código de presente ou pelo administrador; tabela completa em
[`docs/HISTORICO.md`](docs/HISTORICO.md).

Detalhes em [`docs/DEPLOY.md`](docs/DEPLOY.md) e [`database/README.md`](database/README.md).

---

ARENA não é endossado pela Riot Games e não reflete as opiniões da Riot Games
nem de ninguém oficialmente envolvido na produção ou no gerenciamento de suas
propriedades. Riot Games, League of Legends e Teamfight Tactics são marcas registradas da Riot Games, Inc.
