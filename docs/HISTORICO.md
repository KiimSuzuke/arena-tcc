# Evolução do ARENA — campeões, Draft 5v5 e gestão (dez/2026)

Registro das mudanças feitas sobre o projeto existente. Nenhuma tecnologia foi
trocada (React + Vite, ASP.NET Core Minimal API, PostgreSQL + Npgsql) e nenhuma
dependência nova foi adicionada.

## Como rodar depois desta atualização

1. Faça backup do banco e aplique a migração: veja `database/README.md`.
2. Defina o primeiro administrador (SQL no mesmo README).
3. Backend (a porta do `launchSettings.json` agora é 5050, igual ao frontend):
   ```powershell
   cd backend
   dotnet build
   dotnet run
   ```
4. Frontend:
   ```powershell
   cd frontend
   npm.cmd install
   npm.cmd run dev
   ```
   Para outro endereço de API, crie `frontend/.env.local` com
   `VITE_API_URL=http://localhost:5050/api`.

## Fluxo completo do Draft

1. Crie um campeonato (`/campeonatos/novo`). Quem cria vira organizador.
2. Os capitães inscrevem as equipes (`/torneios/lol/inscricao`).
3. Na página do campeonato, aba **Confrontos**, gere a tabela (pontos corridos,
   MD1/MD3/MD5) — ou cadastre partidas manualmente na classificação.
4. Em cada confronto, clique em **Jogos e Draft**. Crie o jogo 1 escolhendo o lado azul.
5. **Criar Draft**: os jogadores já vêm escalados pelas posições do elenco
   (definidas pelo capitão na página do time). Ajuste se precisar e clique em **Iniciar Draft**.
6. O organizador registra cada ban e pick. Cada ação é salva no banco na hora;
   quem abrir a página acompanha ao vivo (atualização a cada 2 s).
7. Ao final aparecem as duas composições, os bans e a **ordem do Draft para
   reproduzir no cliente do LoL** (botão Copiar roteiro).
8. Registre o vencedor do jogo. Na MD3/MD5 crie o próximo jogo; a série fecha
   sozinha quando alguém atinge as vitórias necessárias.
9. Com a série finalizada, registre as estatísticas (campeão, lane, K/D/A) na
   própria página da partida.

**Regra de tempo esgotado** (controlada pelo servidor, nunca escolhe campeão
aleatório): ban vazio e o Draft segue; no pick o Draft pausa até o organizador retomar.

**Cliente do LoL:** o ARENA prepara o Draft; os picks e bans são repetidos
manualmente no cliente. A LCU é uma API local sem suporte oficial da Riot e
não foi integrada.

## Arquivos criados

Backend: `ArenaHttp.cs`, `SincronizadorCampeoes.cs`, `CampeoesEndpoints.cs`,
`SeriesEndpoints.cs`, `DraftRegras.cs`, `DraftEndpoints.cs`,
`GestaoCampeonatosEndpoints.cs`, `GestaoEquipesEndpoints.cs`,
`JogadoresEndpoints.cs`, `AdministracaoEndpoints.cs`, `RecuperacaoSenhaEndpoints.cs`.

Frontend: `services/api.js`, `services/DraftService.js`, `services/GestaoService.js`,
`services/JogadoresService.js`, `components/GradeCampeoes.jsx`,
`components/GestaoCampeonato.jsx`, `components/EquipeCompetitivo.jsx`,
`pages/Campeoes.jsx`, `pages/DraftArena.jsx`, `pages/PartidaArena.jsx`,
`pages/HistoricoDrafts.jsx`, `pages/PerfilJogador.jsx`, `pages/Rankings.jsx`,
`pages/Administracao.jsx`, `pages/RecuperarSenha.jsx`, `LolArena.css`, `GestaoArena.css`.

Banco: `database/migracoes/2026-12-06_01_campeoes_draft_gestao.sql`, `database/README.md`.

## Arquivos alterados (mudanças localizadas)

| Arquivo | Mudança |
| --- | --- |
| `backend/Program.cs` | `POST /api/campeonatos` exige login e registra o criador como organizador (antes, qualquer visitante criava campeonatos); registro dos módulos novos |
| `backend/ConfrontosEndpoints.cs` | Formato da série no cadastro e na consulta (com placar); resultado direto só para MD1 |
| `backend/Properties/launchSettings.json` | Porta 5050 |
| `frontend/src/App.jsx` | Rotas novas; `/rankings` agora é real |
| `frontend/src/services/*.js`, `Inicio.jsx`, `InicioAoVivo.jsx`, `ClassificacaoTorneio.jsx` | Endereço da API centralizado em `services/api.js` |
| `frontend/src/services/CampeonatosService.js` | Envia sessão e `X-Arena-Request` ao criar campeonato; corrigida mensagem de erro com aspas simples |
| `frontend/src/services/CampeoesService.js` | Funções do catálogo do backend (a função antiga foi mantida) |
| `frontend/src/components/ConfrontosTorneio.jsx` | Formato da série, placar e link "Jogos e Draft" |
| `frontend/src/components/EstatisticasPartida.css` | Removido texto de conversa colado no fim do arquivo (quebrava o build) |
| `frontend/src/components/EstatisticasPartida.jsx` | Formulário agora aparece na página da partida (antes não era usado em nenhuma tela) |
| `frontend/src/pages/DetalhesCampeonato.jsx` | Painel de gestão para organizadores |
| `frontend/src/pages/DetalhesEquipe.jsx` | Elenco com posições, histórico competitivo e gestão do capitão |
| `frontend/src/pages/NovoCampeonato.jsx` | Abre a página do campeonato criado |
| `frontend/src/pages/Login.jsx` | Link "Esqueci minha senha" |
| `frontend/src/pages/PaginaArena.jsx` | Atalhos novos no Dashboard e link de administração |
| `frontend/src/pages/Torneios.jsx` | Acessos a Rankings, Drafts e Campeões |
| `frontend/src/components/IdentidadeArena.jsx` | Link "Campeões" no menu |
| `Cabecalho.jsx`, `EquipeArena.jsx`, `InicioAoVivo.jsx`, `ContaContext.jsx` | Correções do lint (7 erros → 0), sem mudar comportamento |

## Recuperação de senha

Sem SMTP configurado, em desenvolvimento o link aparece no terminal da API.
Para enviar e-mails de verdade, configure com `dotnet user-secrets`:
`Email:Host`, `Email:Porta`, `Email:Usuario`, `Email:Senha`, `Email:Remetente`
e, se o site não estiver em `http://localhost:5173`, `Arena:FrontendUrl`.

## Pontos em aberto

- Administradores gerenciam qualquer campeonato nas telas novas; nas telas
  antigas de confrontos (criar partida e resultado MD1 na classificação) ainda
  é preciso estar na lista de organizadores.
- Blog, Política de Privacidade e Termos de Uso continuam como páginas provisórias.
- As rotas `/campeonatos` e `/torneios` continuam como dois caminhos para os torneios.

## Segunda rodada (6/12/2026, tarde)

- **Estatísticas pelo Draft:** ao escolher um jogador no formulário de K/D/A,
  o campeão e a lane vêm do Draft concluído mais recente da partida
  (`EstatisticasEndpoints.cs`, `EstatisticasPartida.jsx`).
- **Administradores nas telas antigas:** criar partida, registrar resultado
  MD1 e estatísticas agora aceitam administradores, além dos organizadores
  (`ConfrontosEndpoints.cs`, `EstatisticasEndpoints.cs`).
- **Política de Privacidade e Termos de Uso** reais (`pages/PaginaLegal.jsx`),
  escritos a partir dos dados que o ARENA guarda, com os direitos da LGPD e o
  aviso exigido pela Riot. Revise com o orientador.
- **Excluir conta** também apaga favoritos e códigos de recuperação de senha.
- **Pronto para publicar:** origens aceitas configuráveis (`Arena:Origens`,
  `RENDER_EXTERNAL_URL`) em vez de `localhost` fixo em 8 arquivos; o backend
  serve o React compilado (`wwwroot`) no mesmo endereço da API; IP real do
  visitante atrás do proxy; `Dockerfile`, `render.yaml`, `.gitignore`.
  Passo a passo em `docs/DEPLOY.md`.

## Rodada de testes e melhorias (7/12/2026, noite)

- **Testes no navegador no CI** (`testes/navegador.py`): percorre todas as
  páginas como visitante e administrador, no computador e no celular, com
  verificação de acessibilidade (axe), e testa busca, ranking, chat e login.
- **Chat:** mostra "escrevendo…" assim que a mensagem sai e confere a
  conversa a cada 3 s se o tempo real atrasar.
- **Score ARENA no perfil do jogador e na página do time**
  (`CartaoScore.jsx`, `EvolucaoScore.jsx`, `GET /api/rankings/jogadores/{id}`
  e `/api/rankings/times/{id}`): nota, divisão, posição, radar e gráfico da
  evolução diária com tabela acessível.
- **Foto horária do ranking** (`Servicos/FotoRanking.cs`): o histórico do
  Score e as setas ▲▼ não dependem mais de alguém abrir a página de rankings.
- **Prévia dos links compartilhados** (`Infraestrutura/PreviaSocial.cs`):
  WhatsApp, Discord e X mostram o nome do jogador, do time, do campeonato ou
  do post, com imagem e endereço absolutos.
- **Botão Compartilhar** em jogadores, times, campeonatos e posts do blog.
- **Site sempre acordado** (`.github/workflows/manter-acordado.yml`): visita
  `/api/saude` a cada 10 minutos. Para desligar: Actions → "Manter o site
  acordado" → Disable workflow.
- Título da aba da página inicial corrigido ("ARENA — plataforma de e-sports").

## Teamfight Tactics (7/12/2026, noite)

- **Correção do cabeçalho:** a regra `:root, .lol-pagina` aplicava a largura da
  página do LoL (1280 px) ao site inteiro; o cabeçalho ficava preso e os ícones
  se sobrepunham. Agora só as variáveis ficam no `:root`, e o teste do navegador
  confere a largura do cabeçalho em todas as páginas.
- **TFT completo**, nos moldes do LoL: biblioteca do set atual (CommunityDragon),
  Montador de composições, torneios individuais com lobbies de 8 e pontuação 8→1,
  ranking geral, prévia dos links e página do torneio com gestão das rodadas.
  Backend: `Servicos/ConjuntoTft.cs`, `Endpoints/TftEndpoints.cs`, migração 12.

## E-mails, ícone e ARENA Lobby (8/12/2026)

- **E-mails no formato de chamado** (como o suporte da Riot): número do
  chamado (#100123), "Ei, {nome},", aviso de atualização com link, a conversa
  com avatar, nome e data de cada mensagem e a assinatura "Guardião Nº". O
  link abre a página do chamado (`/suporte/chamado/:numero`), onde a pessoa
  responde sem login (chave válida por 30 dias, migração 13).
  `Infraestrutura/ModeloEmail.cs`.
- **Ícone do ARENA** (hexágono com o "A" em degradê): favicon, ícones do
  aplicativo (192, 512, maskable, Apple) e avatares dos e-mails.
- **ARENA Lobby** (`/lobby`): bate-papo entre amigos, separado do site e
  inspirado no Discord. O ícone do ARENA no topo da barra volta ao site.
  - Amigos (pedido por nome ou `Nome#id`), mensagens diretas e servidores com
    canais de texto e de voz, convites por link, cargos (dono, moderador,
    membro), status (disponível, ausente, não perturbe, invisível).
  - Mensagens com respostas, reações, edição, exclusão, "digitando…", não
    lidas, menções e notificações; tudo em tempo real (SSE).
  - Chamadas de voz, câmera e **transmissão de tela** por WebRTC (até 10 por
    sala), com quem está falando destacado e tela cheia. O servidor só repassa
    a sinalização; voz e vídeo vão direto entre as pessoas.
  - Backend: `Endpoints/LobbyEndpoints.cs`, `Servicos/CanalLobby.cs`,
    migração 14. Teste: etapa 20 de `testes/ponta-a-ponta.sh`.

## Transmissão em todos os aplicativos e atualização por cima (8/12/2026)

- **App do PC (Windows/Linux):** seletor de tela próprio (telas e janelas com
  miniatura) e opção de transmitir o som do computador (Windows). Corrigido o
  erro em que cancelar a escolha travava o pedido de transmissão. Testado com o
  app real: quem assiste recebe 1920×1080 a 60 fps.
- **Som da transmissão:** o som do computador vai junto do vídeo, separado do
  microfone (quem assiste ouve os dois).
- **App Android:** transmissão da tela do celular por um módulo nativo
  (`apps/mobile/plugins/tela-nativa`: MediaProjection + WebRTC nativo).
- **Atualização por cima:** o app do PC se atualiza sozinho (electron-updater);
  o app Android tem número de versão crescente, assinatura fixa (segredos
  `ANDROID_*` no GitHub) e mostra "Atualizar" quando há versão nova
  (`GET /api/aplicativo/android`).

## App separado do bate-papo: ARENA Lobby (8/12/2026)

- O mesmo código gera dois aplicativos: **ARENA** e **ARENA Lobby** (só o
  bate-papo, abrindo direto no `/lobby`, com nome e ícone próprios).
  - PC: `apps/desktop/lobby.config.js` (`ARENA-Lobby-Setup.exe`, atualização
    própria pelo canal `lobby`). O app ARENA atende links `arena://`; o ícone
    do ARENA dentro do Lobby abre o app ARENA (ou o site).
  - Android: `apps/mobile/variante.mjs` (`gg.arena.lobby`, `ARENA-Lobby.apk`).
  - Navegador: `lobby.webmanifest` (instala "ARENA Lobby" separado do ARENA).
- Dentro do app do Lobby, páginas que não são do bate-papo abrem no ARENA.

## ARENA Elite — assinatura premium do Lobby (8/12/2026)

Recursos no estilo das assinaturas premium de apps de chat (nome próprio,
"Elite", para não usar marca de terceiros). Migração `2026-12-08_15_elite.sql`.

| Recurso | Grátis | Elite |
|---|---|---|
| Transmissão de tela | 1280×720, 30 fps | 1920×1080, 60 fps |
| Mensagem | 2000 caracteres | 4000 caracteres |
| Imagens anexadas | até 2 MB | até 10 MB |
| Emojis do servidor | só no próprio servidor | em qualquer servidor e nas diretas |
| Perfil | bio e status | + banner, cor de destaque, decoração do avatar e tema do app |
| Impulsos de servidor | — | 2 (nível 1/2/3 com 2/7/14 impulsos: 25/50/100 vagas de emoji) |

- Perfil clicável (cartão com bio, status, servidores em comum, Mensagem/Ligar).
- Envio de imagens (colar, arrastar ou botão +), emojis próprios de cada servidor.
- Ativação por código de presente (`XXXX-XXXX-XXXX-XXXX`) ou concessão do
  administrador em `/lobby/elite`. Pagamento: configure `Elite__LinkAssinatura`
  (link do seu provedor) e, se quiser, `Elite__PrecoMensal` / `Elite__PrecoAnual`.
- Testes: etapa 21 do `testes/ponta-a-ponta.sh`.

## Lobby: mais recursos de bate-papo (8/12/2026)

Migração `2026-12-08_16_lobby_recursos.sql`; testes na etapa 22 do `testes/ponta-a-ponta.sh`.

- **Formatação das mensagens:** `**negrito**`, `*itálico*`, `__sublinhado__`,
  `~~riscado~~`, `` `código` ``, blocos com três crases, `> citação` e
  `||spoiler||` (escondido até clicar; nas prévias e notificações continua escondido).
- **Enquetes** (botão 📊): de 2 a 10 opções, uma ou várias respostas, de 1 hora a
  1 semana. Dá para trocar ou tirar o voto; quem criou pode encerrar antes.
- **Mensagens fixadas** (📌): nas conversas diretas os dois fixam; nos servidores,
  a moderação. Até 50 por conversa.
- **Busca** (🔍): no canal, na conversa direta ou no servidor todo; o resultado
  leva até a mensagem (carrega as mais antigas se precisar) e a destaca.
- **Moderação:** o dono promove e rebaixa moderadores; dono e moderadores expulsam
  e banem (com motivo) e tiram banimentos (menu do servidor → Banimentos). Quem é
  banido não volta pelo convite. Sair, ser expulso ou banido devolve os impulsos.
- **Bloquear** (no perfil da pessoa): desfaz a amizade, impede mensagens diretas e
  pedidos de amizade nos dois sentidos e esconde as mensagens dela nos servidores
  (dá para mostrar uma a uma). Lista em Amigos → Bloqueados.
- **Silenciar** (🔔/🔕) uma conversa, um canal ou o servidor todo: sem som, sem
  notificação e sem contador de não lidas.

## Lobby: Configurações no estilo do Discord e Elite vitalício (8/12/2026)

Migração `2026-12-08_17_lobby_configuracoes.sql`; testes na etapa 23 do `testes/ponta-a-ponta.sh`.

- **Configurações de usuário** (⚙️ no painel do usuário): tela cheia com menu de
  seções, busca, fechar com Esc e aviso de alterações não salvas.
  - Minha conta: nome, e-mail (mascarado), foto, senha, status da conta, baixar dados, excluir conta.
  - Perfis: pronomes, sobre mim, status e, no Elite, cor da faixa, decoração do
    avatar, **efeito do perfil** (estrelas, neve, confete, chamas, corações),
    **estilo do nome** (neon, gradiente, fogo, gelo, ouro, pixel) e tema, com prévia ao vivo.
  - Privacidade e segurança: mensagens diretas de membros dos servidores e quem pode
    mandar pedido de amizade (todos, membros dos meus servidores, ninguém); bloqueados.
  - Conexões (Google e Riot), ARENA Elite, impulsos de servidor e presentes.
  - Aparência (densidade compacta e tamanho da fonte do chat), Acessibilidade,
    Voz e vídeo (microfone, saída, câmera, teste com medidor de volume, supressão
    de ruído, cancelamento de eco, ganho automático), Notificações e Atalhos.
- **Nota pessoal** no perfil de outra pessoa (só quem escreveu vê).
- **Equipe ARENA:** administradores ganham ARENA Elite vitalício e o selo ⚡ no perfil.
  O painel do Elite também concede Elite vitalício a qualquer conta.

## Lobby com o visual do Discord e chamadas sem queda (8/12/2026)

- **Correção importante:** o site recriava o Lobby inteiro a cada troca de
  endereço (o `LimiteDeErro` usava o caminho como chave). Por isso era preciso
  clicar duas vezes no canal de voz, e trocar de canal durante uma chamada ou
  transmissão derrubava a chamada da tela. Agora o Lobby fica montado: um clique
  entra na voz e dá para conversar em qualquer canal com a chamada ligada.
- **Bate-papo no canal de voz**, ao lado da chamada (como no Discord).
- **Visual:** paleta e tipografia do Discord, ícones em SVG (sem emojis como
  ícones), barra de servidores com indicador lateral, categorias recolhíveis,
  barra de ações flutuante nas mensagens, linha curva nas respostas, separador
  "Novas", "Pular para o presente", painel do usuário com microfone e áudio.
- **Novos atalhos e menus:** dicas ao passar o mouse, menu do botão direito em
  mensagens, canais, conversas, servidores e membros, troca rápida (Ctrl+K),
  ↑ para editar a última mensagem, link direto para uma mensagem.
- **Formatação:** títulos (`#`, `##`, `###`), listas (`-`) e texto pequeno (`-#`).
- Microfone e áudio desligados no painel continuam assim ao entrar numa chamada.
