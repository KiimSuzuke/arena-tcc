# ARENA — plataforma de e-sports

Plataforma de e-sports de League of Legends: jogadores, equipes, campeonatos
com mata-mata, Draft 5v5 (de campeonato e Draft rápido com links por time,
Fearless/Ironman), estatísticas, rankings, Coach, transmissões ao vivo,
Academia, blog e biblioteca de campeões do Riot Data Dragon.

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 19 + Vite (`frontend/`) |
| Backend | C# ASP.NET Core Minimal API, .NET 10 (`backend/`) |
| Banco | PostgreSQL + Npgsql (`database/`) |

## Rodar localmente

```powershell
# banco: aplique os scripts de database/migracoes em ordem (veja database/README.md)
cd backend
dotnet user-secrets set "ConnectionStrings:Arena" "Host=localhost;Database=arena;Username=...;Password=..."
dotnet run            # http://localhost:5050

cd ../frontend
npm install
npm run dev           # http://localhost:5173
```

## Documentação

- `EVOLUCAO-ARENA.md` — o que foi implementado e como usar o Draft.
- `DEPLOY.md` — publicação (Render + Neon).
- `database/README.md` — banco de dados e migrações.
- `testes/ponta-a-ponta.sh` — testes executados no GitHub Actions a cada envio.

ARENA não é endossado pela Riot Games e não reflete as opiniões da Riot Games
nem de ninguém oficialmente envolvido na produção ou no gerenciamento de suas
propriedades. Riot Games e League of Legends são marcas registradas da Riot Games, Inc.
