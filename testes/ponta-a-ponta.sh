#!/usr/bin/env bash
# Testes de ponta a ponta do ARENA pela API (usados no GitHub Actions).
# Uso: bash testes/ponta-a-ponta.sh http://localhost:5050
set -uo pipefail

API="${1:-http://localhost:5050}/api"
ORIGEM="http://localhost:5173"
COOKIES="$(mktemp)"
FALHAS=0

ok()    { echo "  ✔ $1"; }
falha() { echo "  ✘ $1"; FALHAS=$((FALHAS + 1)); }
checar() { if eval "$2"; then ok "$1"; else falha "$1"; fi; }

get()  { curl -s -b "$COOKIES" -c "$COOKIES" "$API$1"; }
post() { curl -s -b "$COOKIES" -c "$COOKIES" -o /tmp/resposta -w "%{http_code}" \
           -H "Content-Type: application/json" -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" \
           -X POST "$API$1" -d "${2:-{\}}"; }

echo "1. Dados públicos e demonstração"
CAMP=$(get /campeonatos)
checar "campeonato de demonstração criado" '[[ $(echo "$CAMP" | jq "[.[] | select(.nome | test(\"Demonstra\"))] | length") -ge 1 ]]'
CAMPEOES=$(get /campeoes)
checar "catálogo do Data Dragon com mais de 150 campeões" '[[ $(echo "$CAMPEOES" | jq ".campeoes | length") -gt 150 ]]'
checar "campeões com posições" '[[ $(echo "$CAMPEOES" | jq "[.campeoes[] | select(.posicoes | length > 0)] | length") -gt 100 ]]'
checar "página inicial com temporada e destaques" '[[ $(get /inicio | jq -r ".temporada") != "null" ]]'
checar "ranking com 4 equipes" '[[ $(get /rankings | jq ".equipes | length") -eq 4 ]]'
DRAFTS=$(get /drafts)
checar "histórico com 4 Drafts concluídos" '[[ $(echo "$DRAFTS" | jq "[.[] | select(.status == \"concluido\")] | length") -eq 4 ]]'
CONCLUIDO=$(echo "$DRAFTS" | jq "[.[] | select(.status == \"concluido\")][0].id")
checar "Draft concluído com 20 ações" '[[ $(get /drafts/$CONCLUIDO | jq ".draft.acoes | length") -eq 20 ]]'

echo "2. Conta, sessão e administrador"
SENHA='Arena#Teste2026'
checar "cadastro" '[[ $(post /usuarios "{\"nome\":\"Admin CI\",\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 201 ]]'
checar "login" '[[ $(post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "sessão ativa (/me)" '[[ $(get /me | jq -r ".email") == "admin.ci@arena.test" ]]'
checar "conta configurada virou administradora" '[[ $(get /admin/status | jq ".administrador") == true ]]'
checar "origem desconhecida é recusada" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" -H "X-Arena-Request: 1" -H "Origin: https://malicioso.example" -X POST "$API/logout") == 403 ]]'

echo "3. Draft ao vivo"
VIVO=$(echo "$DRAFTS" | jq "[.[] | select(.status == \"preparando\")][0].id")
checar "iniciar Draft" '[[ $(post /drafts/$VIVO/iniciar) == 200 ]]'
USADOS=$(get /drafts/$VIVO | jq -c "[.draft.acoes[].campeaoId]")
LIVRE=$(echo "$CAMPEOES" | jq -r --argjson u "$USADOS" "[.campeoes[].id | select(. as \$i | \$u | index(\$i) | not)][0]")
checar "ban 1 registrado" '[[ $(post /drafts/$VIVO/acoes "{\"ordem\":1,\"campeaoId\":\"$LIVRE\"}") == 200 ]]'
checar "mesmo campeão não pode ser banido de novo" '[[ $(post /drafts/$VIVO/acoes "{\"ordem\":2,\"campeaoId\":\"$LIVRE\"}") == 409 ]]'
checar "envio fora da vez é recusado" '[[ $(post /drafts/$VIVO/acoes "{\"ordem\":5,\"campeaoId\":\"Ahri\"}") == 409 ]]'
checar "Draft avançou para a ação 2" '[[ $(get /drafts/$VIVO | jq ".draft.acaoAtual") -eq 2 ]]'
checar "pausar" '[[ $(post /drafts/$VIVO/pausar) == 200 ]]'
checar "desfazer" '[[ $(post /drafts/$VIVO/desfazer) == 200 && $(get /drafts/$VIVO | jq ".draft.acaoAtual") -eq 1 ]]'

echo "4. Gestão"
checar "criar campeonato" '[[ $(post /campeonatos "{\"nome\":\"Copa CI\",\"limiteEquipes\":8}") == 201 ]]'
NOVO=$(jq ".id" /tmp/resposta)
checar "criador é organizador" '[[ $(get /campeonatos/$NOVO/gestao | jq ".podeGerenciar") == true ]]'
checar "editar campeonato" '[[ $(post /campeonatos/$NOVO/gestao/editar "{\"nome\":\"Copa CI 2\",\"limiteEquipes\":8,\"status\":\"Inscrições abertas\",\"descricao\":\"Teste\"}") == 200 ]]'
checar "excluir campeonato sem partidas" '[[ $(post /campeonatos/$NOVO/gestao/excluir "{\"confirmacao\":\"Copa CI 2\"}") == 200 ]]'
EQUIPE=$(get /equipes | jq ".[0].id")
checar "perfil competitivo da equipe" '[[ $(get /equipes/$EQUIPE/perfil | jq ".resumo.partidas") -ge 1 ]]'
JOGADOR=$(get /equipes/$EQUIPE/perfil | jq ".integrantes[0].usuarioId")
checar "perfil público do jogador sem e-mail" '[[ $(get /jogadores/$JOGADOR | jq "has(\"email\")") == false ]]'

echo "5. Plataforma: contato, notificações e atendimento"
PLAT=$(get /plataforma)
checar "contato com Discord e horário" '[[ $(echo "$PLAT" | jq -r ".contato.discord") == "yuutinhaqwq" && $(echo "$PLAT" | jq -r ".contato.horario") != "null" ]]'
checar "Google e Riot desligados sem credenciais" '[[ $(echo "$PLAT" | jq ".googleAtivo or .riotAtivo") == false ]]'
checar "login Google sem credenciais volta ao login com aviso" '[[ $(curl -s -o /dev/null -w "%{redirect_url}" "$API/auth/google") == *"/login?erro="* ]]'
checar "verificação de e-mail responde 503 sem provedor" '[[ $(post /conta/verificacao/enviar) == 503 ]]'
checar "mensagem de contato registrada" '[[ $(post /contato "{\"nome\":\"Visitante CI\",\"email\":\"visitante@arena.test\",\"assunto\":\"Parceria\",\"mensagem\":\"Mensagem de teste do CI.\"}") == 201 ]]'
PROTOCOLO=$(jq -r ".protocolo" /tmp/resposta)
checar "administrador notificado" '[[ $(get /notificacoes | jq ".naoLidas") -ge 1 ]]'
checar "marcar todas como lidas" '[[ $(post /notificacoes/lidas) == 200 && $(get /notificacoes | jq ".naoLidas") -eq 0 ]]'
checar "mensagem na caixa do atendimento" '[[ $(get /admin/atendimento | jq "[.mensagens[] | select(.protocolo == \"$PROTOCOLO\")] | length") -eq 1 ]]'
checar "mudar status do atendimento" '[[ $(post /admin/atendimento/$PROTOCOLO/status "{\"status\":\"em_analise\",\"notas\":\"ok\"}") == 200 ]]'

echo "6. Blog"
checar "publicar post" '[[ $(post /blog/admin/posts "{\"titulo\":\"Post do CI\",\"resumo\":\"Resumo\",\"conteudo\":\"## Título\\n\\nTexto do post publicado pelo CI.\",\"categoria\":\"noticia\",\"status\":\"publicado\"}") == 201 ]]'
POST=$(jq ".id" /tmp/resposta); SLUG=$(jq -r ".slug" /tmp/resposta)
checar "post público" '[[ $(get /blog/posts/$SLUG | jq -r ".titulo") == "Post do CI" ]]'
checar "anunciar post" '[[ $(post /blog/admin/posts/$POST/anunciar) == 200 ]]'
checar "anúncio vira notificação" '[[ $(get /notificacoes | jq "[.itens[] | select(.tipo == \"anuncio\")] | length") -ge 1 ]]'
checar "anúncio só uma vez" '[[ $(post /blog/admin/posts/$POST/anunciar) == 400 ]]'

echo "7. Academia"
checar "três cursos publicados" '[[ $(get /academia | jq ".cursos | length") -ge 3 ]]'
AULA=$(get /academia/cursos/fundamentos-do-lol | jq ".aulas[0].id")
checar "concluir aula" '[[ $(post /academia/aulas/$AULA/concluir "{\"concluida\":true}") == 200 ]]'
checar "progresso salvo" '[[ $(get /academia | jq "[.cursos[] | select(.slug == \"fundamentos-do-lol\")][0].concluidas") -eq 1 ]]'

echo "8. Coach"
checar "Katarina no coach" '[[ $(get /coach | jq -r ".campeoes[0].id") == "Katarina" ]]'
checar "dados oficiais do Data Dragon" '[[ $(get /campeoes/Katarina/detalhes | jq ".habilidades | length") -eq 4 ]]'
checar "publicar guia contra Ahri" '[[ $(post /coach/admin/campeoes/Katarina/guias/Ahri "{\"dificuldade\":3,\"resumo\":\"Teste\",\"conteudo\":\"## Plano\\n- Guia de teste do CI.\",\"status\":\"publicado\"}") == 200 ]]'
checar "guia publicado" '[[ $(get /coach/campeoes/Katarina/guias/Ahri | jq ".dificuldade") -eq 3 ]]'
checar "criar modalidade" '[[ $(post /coach/admin/servicos "{\"titulo\":\"Sessão CI\",\"duracaoMin\":60,\"ativo\":true,\"ordem\":1}") == 200 ]]'
checar "pedir coaching" '[[ $(post /coach/agendamentos "{\"campeaoId\":\"Katarina\",\"riotId\":\"Teste#BR1\",\"elo\":\"Ouro\",\"objetivo\":\"Melhorar a fase de rotas.\",\"disponibilidade\":\"Terça 20h\"}") == 201 ]]'
PEDIDO=$(jq ".id" /tmp/resposta)
checar "confirmar pedido com data" '[[ $(post /coach/admin/agendamentos/$PEDIDO "{\"status\":\"confirmado\",\"dataMarcada\":\"2030-01-10T23:00:00Z\",\"resposta\":\"Até lá\"}") == 200 ]]'
checar "jogador vê o pedido confirmado" '[[ $(get /coach/agendamentos/meus | jq -r ".[0].status") == "confirmado" ]]'

echo "9. Transmissões e análise"
checar "cadastrar transmissão pelo link" '[[ $(post /transmissoes "{\"titulo\":\"Live CI\",\"plataforma\":\"twitch\",\"canal\":\"https://www.twitch.tv/arena_ci\"}") == 201 ]]'
LIVE=$(jq ".id" /tmp/resposta)
checar "fixar transmissão" '[[ $(post /transmissoes/$LIVE/fixar "{\"fixada\":true}") == 200 && $(get /transmissoes | jq -r ".fixada.canal") == "arena_ci" ]]'
checar "canal do YouTube por @handle" '[[ $(post /transmissoes "{\"titulo\":\"Canal YT\",\"plataforma\":\"youtube\",\"canal\":\"https://www.youtube.com/@riotgames\"}") == 201 ]]'
checar "link inválido recusado" '[[ $(post /transmissoes "{\"titulo\":\"Ruim\",\"plataforma\":\"youtube\",\"canal\":\"https://exemplo.com/x\"}") == 400 ]]'
checar "meta dos Drafts" '[[ $(get /analise | jq ".drafts.jogos") -ge 4 ]]'
checar "análise do jogador" '[[ $(get /analise/jogadores/$JOGADOR | jq ".resumo.partidas") -ge 1 ]]'

echo "12. Coach: runas, build, skins"
RUNAS=$(get /lol/runas)
checar "árvores de runas do Data Dragon" '[[ $(echo "$RUNAS" | jq ".arvores | length") -ge 5 && $(echo "$RUNAS" | jq ".fragmentos | length") -eq 3 ]]'
checar "itens de Summoner's Rift" '[[ $(get /lol/itens | jq ".itens | length") -gt 50 ]]'
checar "feitiços com Flash" '[[ $(get /lol/feiticos | jq "[.feiticos[] | select(.id == \"SummonerFlash\")] | length") -eq 1 ]]'
checar "skins sem cromas" '[[ $(get /campeoes/Katarina/detalhes | jq ".skins | length") -lt 40 ]]'
checar "ficha com tipo de dano" '[[ $(get /campeoes/Zed/detalhes | jq -r ".dano") == "Físico" ]]'
PRIM=$(echo "$RUNAS" | jq ".arvores[0].id"); SEC=$(echo "$RUNAS" | jq ".arvores[1].id")
ESC=$(echo "$RUNAS" | jq -c "[.arvores[0].linhas[][0].id]")
SECS=$(echo "$RUNAS" | jq -c "[.arvores[1].linhas[1][0].id, .arvores[1].linhas[2][0].id]")
RUNA="{\"primaria\":$PRIM,\"escolhas\":$ESC,\"secundaria\":$SEC,\"secundarias\":$SECS,\"fragmentos\":[5005,5008,5001]}"
checar "salvar build padrão da Katarina" '[[ $(post /coach/admin/campeoes/Katarina/build "{\"runas\":$RUNA,\"itens\":{\"iniciais\":[1056],\"principais\":[],\"situacionais\":[]},\"feiticos\":[\"SummonerFlash\",\"SummonerDot\"],\"habilidades\":\"Q > E > W\"}") == 200 ]]'
checar "ordem de habilidades inválida recusada" '[[ $(post /coach/admin/campeoes/Katarina/build "{\"habilidades\":\"Q > Q > R\"}") == 400 ]]'
checar "guia contra Zed com runas" '[[ $(post /coach/admin/campeoes/Katarina/guias/Zed "{\"dificuldade\":4,\"resumo\":\"Zed\",\"conteudo\":\"## Plano\\n- Guia de teste do Zed.\",\"status\":\"publicado\",\"runas\":$RUNA,\"habilidades\":\"Q > E > W\"}") == 200 ]]'
checar "runas no guia publicado" '[[ $(get /coach/campeoes/Katarina/guias/Zed | jq ".runas.primaria") -eq $PRIM ]]'
checar "skin em uso" '[[ $(post /coach/admin/campeoes/Katarina/skin "{\"num\":29}") == 200 && $(get /coach/campeoes/Katarina | jq ".campeao.skinNum") -eq 29 ]]'
checar "nome do coach" '[[ $(get /coach/campeoes/Katarina | jq -r ".coachNome") == "Yuuta" ]]'

echo "10. Mata-mata (playoffs)"
DEMO=$(echo "$CAMP" | jq "[.[] | select(.nome | test(\"Demonstra\"))][0].id")
checar "cancelar o Draft iniciado no teste" '[[ $(post /drafts/$VIVO/cancelar) == 200 ]]'
checar "mata-mata bloqueado com partidas pendentes" '[[ $(post /campeonatos/$DEMO/gestao/playoffs "{\"equipes\":4,\"formatoSerie\":\"MD1\"}") == 409 ]]'
finalizar() {
  for P in $(get /campeonatos/$DEMO/confrontos | jq -r '.partidas[] | select(.status != "finalizada") | "\(.id):\(.equipeA.id)"'); do
    post /campeonatos/$DEMO/confrontos/${P%%:*}/resultado "{\"vencedoraId\":${P##*:}}" > /dev/null
  done
}
finalizar
checar "fase de grupos finalizada" '[[ $(get /campeonatos/$DEMO/confrontos | jq "[.partidas[] | select(.status != \"finalizada\")] | length") -eq 0 ]]'
checar "gerar semifinal com 4 equipes" '[[ $(post /campeonatos/$DEMO/gestao/playoffs "{\"equipes\":4,\"formatoSerie\":\"MD1\"}") == 200 && $(get /campeonatos/$DEMO/playoffs | jq ".fases[0].quantidade") -eq 2 ]]'
checar "partidas do mata-mata marcadas como playoffs" '[[ $(get /campeonatos/$DEMO/confrontos | jq "[.partidas[] | select(.fase == \"playoffs\")] | length") -eq 2 ]]'
finalizar
checar "gerar final" '[[ $(post /campeonatos/$DEMO/gestao/playoffs "{\"formatoSerie\":\"MD1\"}") == 200 && $(get /campeonatos/$DEMO/playoffs | jq ".fases | length") -eq 2 ]]'
finalizar
checar "campeão definido" '[[ $(get /campeonatos/$DEMO/playoffs | jq -r ".campeao.nome") != "null" ]]'
checar "não gera fase depois da final" '[[ $(post /campeonatos/$DEMO/gestao/playoffs "{\"formatoSerie\":\"MD1\"}") == 409 ]]'

echo "11. Draft pelos capitães"
post /logout > /dev/null
checar "cadastro de jogador comum" '[[ $(post /usuarios "{\"nome\":\"Jogador CI\",\"email\":\"jogador.ci@arena.test\",\"senha\":\"$SENHA\"}") == 201 ]]'
checar "login do jogador" '[[ $(post /login "{\"email\":\"jogador.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "jogador sem time não escolhe no Draft" '[[ $(post /drafts/$CONCLUIDO/acoes "{\"ordem\":1,\"campeaoId\":\"Ahri\"}") == 403 ]]'
checar "estado do Draft informa lados do capitão" '[[ $(get /drafts/$CONCLUIDO | jq ".ladosCapitao | length") -eq 0 ]]'

echo "13. Draft rápido (salas)"
checar "criar sala Fearless MD2" '[[ $(post /salas "{\"nomeA\":\"Azuis\",\"nomeB\":\"Rubros\",\"modo\":\"fearless\",\"jogos\":2,\"segundos\":30,\"desativados\":[\"Zed\"]}") == 201 ]]'
SALA=$(jq -r ".id" /tmp/resposta); CA=$(jq -r ".codigoA" /tmp/resposta); CB=$(jq -r ".codigoB" /tmp/resposta)
checar "espectador não escolhe" '[[ $(post /salas/$SALA/pronto "{}") == 403 ]]'
checar "time 1 pronto" '[[ $(post /salas/$SALA/pronto "{\"codigo\":\"$CA\"}") == 200 ]]'
checar "time 2 pronto inicia o Draft" '[[ $(post /salas/$SALA/pronto "{\"codigo\":\"$CB\"}") == 200 && $(jq -r ".estado.status" /tmp/resposta) == "em_andamento" ]]'
checar "campeão desativado recusado" '[[ $(post /salas/$SALA/confirmar "{\"codigo\":\"$CA\",\"campeaoId\":\"Zed\"}") == 409 ]]'
checar "time fora da vez recusado" '[[ $(post /salas/$SALA/confirmar "{\"codigo\":\"$CB\",\"campeaoId\":\"Ahri\"}") == 409 ]]'
LIVRES=($(echo "$CAMPEOES" | jq -r '[.campeoes[].id | select(. != "Zed")][0:20][]'))
SEQ_TIMES=(A B A B A B A B B A A B B A B A B A A B)
for i in $(seq 0 19); do
  T=${SEQ_TIMES[$i]}; COD=$CA; [[ $T == B ]] && COD=$CB
  post /salas/$SALA/confirmar "{\"codigo\":\"$COD\",\"campeaoId\":\"${LIVRES[$i]}\"}" > /dev/null
done
checar "jogo 1 concluído com 20 ações" '[[ $(get /salas/$SALA | jq ".estado.jogos[0].acoes | length") -eq 20 && $(get /salas/$SALA | jq -r ".estado.status") == "jogo_concluido" ]]'
checar "próximo jogo trocando lados" '[[ $(post /salas/$SALA/proximo "{\"codigo\":\"$CB\",\"trocarLados\":true}") == 200 && $(jq -r ".estado.jogos[1].azul" /tmp/resposta) == "B" ]]'
checar "Fearless bloqueia os picks do jogo 1" '[[ $(get /salas/$SALA | jq "[.bloqueadosSerie[]] | length") -eq 10 ]]'

echo "14. Score, cabeçalhos e bloqueio de login"
SCORE=$(get /rankings/score)
checar "ranking por Score com jogadores e times" '[[ $(echo "$SCORE" | jq ".jogadores | length") -ge 10 && $(echo "$SCORE" | jq ".times | length") -ge 4 ]]'
checar "Score entre 0 e 100 e campeões mais jogados" '[[ $(echo "$SCORE" | jq "[.jogadores[] | select(.score < 0 or .score > 100)] | length") -eq 0 && $(echo "$SCORE" | jq ".jogadores[0].campeoes | length") -ge 1 ]]'
checar "filtro por rota" '[[ $(get "/rankings/score?rota=MID" | jq "[.jogadores[] | select(.lane != \"MID\")] | length") -eq 0 ]]'
checar "destaques calculados" '[[ $(echo "$SCORE" | jq -r ".destaques.melhorMedia.nome") != "null" ]]'
checar "cabeçalho nosniff" '[[ $(curl -sI "$API/plataforma" | grep -ci "x-content-type-options: nosniff") -eq 1 ]]'
checar "sem cabeçalho Server" '[[ $(curl -sI "$API/plataforma" | grep -ci "^server:") -eq 0 ]]'

echo "15. Busca global, exportação de dados, sitemap e banco"
EQUIPE_DEMO=$(get /equipes | jq -r '.[0].nome')
TERMO=$(echo "$EQUIPE_DEMO" | cut -c1-4)
checar "busca encontra a equipe ($TERMO)" '[[ $(get "/busca?q=$(jq -rn --arg t "$TERMO" "\$t|@uri")" | jq ".equipes | length") -ge 1 ]]'
checar "busca encontra campeão sem acento e minúsculo" '[[ $(get "/busca?q=ahri" | jq ".campeoes | length") -ge 1 ]]'
checar "busca recusa termo de 1 letra" '[[ $(curl -s -o /dev/null -w "%{http_code}" "$API/busca?q=a") == 400 ]]'
checar "busca trata % como texto" '[[ $(get "/busca?q=%25%25" | jq ".equipes | length") -eq 0 ]]'
DADOS=$(get /conta/meus-dados)
checar "exportação traz a conta e nenhuma senha" '[[ $(echo "$DADOS" | jq -r ".conta.email") == "jogador.ci@arena.test" && $(echo "$DADOS" | jq "[paths | .[-1] | strings | select(test(\"senha|hash|token|codigo\"; \"i\"))] | length") -eq 0 ]]'
checar "exportação exige login" '[[ $(curl -s -o /dev/null -w "%{http_code}" "$API/conta/meus-dados") == 401 ]]'
checar "saúde do banco só para administradores" '[[ $(curl -s -b "$COOKIES" -o /dev/null -w "%{http_code}" "$API/admin/banco") == 403 ]]'
checar "sitemap.xml" '[[ $(curl -s "${API%/api}/sitemap.xml" | grep -c "<urlset") -eq 1 ]]'
post /logout > /dev/null
checar "login do administrador" '[[ $(post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "saúde do banco (tabelas e tamanho)" '[[ $(get /admin/banco | jq ".tabelas | length") -ge 20 ]]'
checar "manutenção manual" '[[ $(post /admin/banco/manutencao "{}") == 200 && $(jq "has(\"tentativasLogin\")" /tmp/resposta) == "true" ]]'
checar "manutenção registrada" '[[ $(get /admin/banco | jq ".manutencoes | length") -ge 1 ]]'
EQ_ID=$(get /equipes | jq '.[0].id')
put() { curl -s -b "$COOKIES" -c "$COOKIES" -o /tmp/resposta -w "%{http_code}" -X PUT \
  -H "Content-Type: application/json" -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" "$API$1" -d "$2"; }
AUTO=$(get /rankings/score)
checar "divisões automáticas: todo time com partidas tem divisão" '[[ $(echo "$AUTO" | jq ".semDivisao | length") -eq 0 && $(echo "$AUTO" | jq "[.divisoes[].times[]] | length") -eq $(echo "$AUTO" | jq ".times | length") ]]'
checar "divisões automáticas: o melhor time fica na S" '[[ $(echo "$AUTO" | jq ".divisoes[0].times[0].id") == $(echo "$AUTO" | jq ".times[0].id") ]]'
checar "colocar equipe na Divisão A" '[[ $(put /admin/equipes/$EQ_ID/divisao "{\"divisao\":\"A\"}") == 200 ]]'
checar "divisão inválida recusada" '[[ $(put /admin/equipes/$EQ_ID/divisao "{\"divisao\":\"Z\"}") == 400 ]]'
checar "ranking lista a equipe na Divisão A" '[[ $(get /rankings/score | jq "[.divisoes[] | select(.divisao == \"A\") | .times[] | select(.id == $EQ_ID)] | length") -eq 1 ]]'
checar "5 divisões sempre presentes" '[[ $(get /rankings/score | jq ".divisoes | length") -eq 5 ]]'
checar "voltar a equipe para a divisão automática" '[[ $(put /admin/equipes/$EQ_ID/divisao "{\"divisao\":null}") == 200 ]]'
post /logout > /dev/null
sleep 61
for i in 1 2 3 4 5; do post /login "{\"email\":\"jogador.ci@arena.test\",\"senha\":\"errada-$i-Senha\"}" > /dev/null; done
checar "conta bloqueada após 5 senhas erradas" '[[ $(post /login "{\"email\":\"jogador.ci@arena.test\",\"senha\":\"$SENHA\"}") == 429 && $(jq -r ".codigo" /tmp/resposta) == "conta_bloqueada" ]]'

echo "16. Chat de suporte (IA + atendimento em tempo real)"
post /logout > /dev/null
NOVA=$(curl -s -X POST -H "Content-Type: application/json" -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" "$API/suporte/conversas" -d '{"pagina":"/rankings"}')
TK=$(echo "$NOVA" | jq -r ".token")
sup()  { curl -s -o /tmp/resposta -w "%{http_code}" -X POST -H "Content-Type: application/json" -H "X-Arena-Request: 1" \
           -H "Origin: $ORIGEM" -H "X-Suporte-Token: $TK" "$API/suporte/$1" -d "$2"; }
conv() { curl -s -H "X-Suporte-Token: $TK" "$API/suporte/conversa"; }
esperar_bot() { for i in $(seq 1 40); do [[ $(conv | jq "[.mensagens[] | select(.autor == \"bot\")] | length") -ge $1 ]] && return 0; sleep 0.5; done; return 1; }
checar "conversa criada com saudação da assistente" '[[ ${#TK} -ge 40 && $(echo "$NOVA" | jq -r ".mensagens[0].autor") == "bot" ]]'
checar "status do suporte" '[[ $(curl -s "$API/suporte/status" | jq ".online") == "true" ]]'
checar "conversa exige o token" '[[ $(curl -s -o /dev/null -w "%{http_code}" "$API/suporte/conversa") == 404 ]]'
checar "número do chamado (#100000 + id)" '[[ $(conv | jq -r ".numero") == $((100000 + $(conv | jq ".id"))) ]]'
checar "página do chamado e avatares dos e-mails" '[[ $(curl -s -o /dev/null -w "%{http_code}" "${API%/api}/suporte/chamado/100001") == 200 && $(curl -s -o /dev/null -w "%{http_code}" "${API%/api}/email/suporte.png") == 200 && $(curl -s -o /dev/null -w "%{http_code}" "${API%/api}/email/assinatura.png") == 200 ]]'
curl -sN --max-time 6 -H "X-Suporte-Token: $TK" "$API/suporte/eventos" > /tmp/sse.txt &
SSE=$!
sleep 1
checar "mensagem aceita" '[[ $(sup mensagens "{\"texto\":\"Quais times estão na Divisão S?\"}") == 202 ]]'
checar "IA respondeu com os dados do site" 'esperar_bot 2 && [[ $(conv | jq -r "[.mensagens[] | select(.autor == \"bot\")][-1].texto") == *"/rankings"* ]]'
checar "resposta com botões Resolveu / Não resolveu" '[[ $(conv | jq -r ".mensagens[-1].acoes[0]") == "resolveu" ]]'
wait $SSE
checar "tempo real (SSE) entregou as mensagens" '[[ $(grep -c "\"tipo\":\"mensagem\"" /tmp/sse.txt) -ge 2 && $(grep -c "\"quem\":\"bot\"" /tmp/sse.txt) -ge 1 ]]'
checar "Não resolveu gera nova tentativa" '[[ $(sup acoes "{\"acao\":\"nao_resolveu\"}") == 202 ]] && esperar_bot 3'
checar "segunda tentativa sem solução ainda não oferece" '[[ $(conv | jq -r ".status") == "bot" ]]'
sup mensagens '{"texto":"falha de novo"}' > /dev/null; esperar_bot 4
checar "terceira tentativa pergunta se pode transferir" '[[ $(conv | jq -r ".status") == "oferta" && $(conv | jq -r ".mensagens[-1].texto") == *"Deseja que eu transfira"* ]]'
checar "aceitar a transferência" '[[ $(sup acoes "{\"acao\":\"transferir_sim\"}") == 202 && $(conv | jq -r ".status") == "aguardando" ]]'
checar "mensagem para o atendente não passa pela IA" '[[ $(sup mensagens "{\"texto\":\"Oi, preciso de ajuda\"}") == 202 ]] && sleep 1 && [[ $(conv | jq -r ".mensagens[-1].autor") == "usuario" ]]'
CONV_ID=$(conv | jq ".id")
checar "login do administrador (suporte)" '[[ $(post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "conversa aparece como aguardando no painel" '[[ $(get /admin/suporte | jq "[.conversas[] | select(.id == $CONV_ID and .status == \"aguardando\")] | length") -eq 1 ]]'
checar "atendente responde" '[[ $(post /admin/suporte/$CONV_ID/mensagens "{\"texto\":\"Olá! Sou do suporte.\"}") == 200 ]]'
checar "pessoa recebe a resposta do atendente" '[[ $(conv | jq -r ".mensagens[-1].autor") == "atendente" && $(conv | jq -r ".status") == "humano" ]]'
checar "atendente encerra" '[[ $(post /admin/suporte/$CONV_ID/encerrar) == 204 && $(conv | jq -r ".status") == "encerrada" ]]'
checar "conversa encerrada não aceita mensagens" '[[ $(sup mensagens "{\"texto\":\"oi\"}") == 409 ]]'
checar "usuário comum não acessa o painel do suporte" '[[ $(post /logout) == 204 || true ]] && [[ $(curl -s -o /dev/null -w "%{http_code}" "$API/admin/suporte") == 401 ]]'
TK=$(curl -s -X POST -H "Content-Type: application/json" -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" "$API/suporte/conversas" -d '{}' | jq -r ".token")
sup mensagens '{"texto":"local: quais times estão na divisão s?"}' > /dev/null
checar "sem a IA, o assistente interno responde as divisões" 'esperar_bot 2 && [[ $(conv | jq -r ".mensagens[-1].texto") == *"Divisão S"* ]]'
sup mensagens '{"texto":"local: quero fazer uma parceria"}' > /dev/null
checar "parceria: envia os contatos (Discord)" 'esperar_bot 3 && [[ $(conv | jq -r ".mensagens[-1].texto") == *"yuutinhaqwq"* ]]'
sup mensagens '{"texto":"quero falar com um humano"}' > /dev/null
checar "pedido de humano oferece transferência na hora" 'esperar_bot 4 && [[ $(conv | jq -r ".status") == "oferta" ]]'
checar "recusar a transferência volta para a assistente" '[[ $(sup acoes "{\"acao\":\"transferir_nao\"}") == 202 && $(conv | jq -r ".status") == "bot" ]]'

echo "17. Saúde, erros do navegador e variação do ranking"
checar "saúde do serviço" '[[ $(curl -s "$API/saude" | jq -r ".status") == "ok" ]]'
erro_nav() { curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" "$API/erros" -d '{"mensagem":"TypeError: teste do CI","pilha":"at x","pagina":"/rankings"}'; }
checar "erro do navegador aceito sem login" '[[ $(erro_nav) == 204 && $(erro_nav) == 204 ]]'
checar "erro sem cabeçalho recusado" '[[ $(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" "$API/erros" -d "{}") == 403 ]]'
checar "login do administrador (erros)" '[[ $(post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "erros iguais agrupados com contador" '[[ $(get /admin/erros | jq "[.[] | select(.mensagem == \"TypeError: teste do CI\")][0].ocorrencias") -eq 2 ]]'
checar "limpar erros" '[[ $(post /admin/erros/limpar "{}") == 200 && $(get /admin/erros | jq "length") -eq 0 ]]'
checar "painel do suporte mostra o provedor da IA" '[[ $(get /admin/suporte | jq -r ".iaProvedor") == *Gemini* ]]'
checar "botão Testar IA (Gemini com modelo reserva)" '[[ $(post /admin/suporte/testar-ia "{}") == 200 && $(jq -r ".ok" /tmp/resposta) == "true" ]]'
RK=$(get /rankings/score)
checar "ranking sem filtro informa histórico" '[[ $(echo "$RK" | jq "has(\"temHistorico\")") == "true" ]]'
checar "foto do dia gravada (posições)" '[[ $(echo "$RK" | jq ".jogadores[0] | has(\"variacao\")") == "true" ]]'
post /logout > /dev/null

echo "18. Evolução do Score e prévia dos links compartilhados"
SITE="${API%/api}"
JID=$(echo "$RK" | jq -r ".jogadores[0].id")
JNOME=$(echo "$RK" | jq -r ".jogadores[0].nome")
TID=$(echo "$RK" | jq -r ".times[0].id")
DJ=$(get /rankings/jogadores/$JID)
checar "Score do jogador com posição 1" '[[ $(echo "$DJ" | jq ".posicao") -eq 1 && $(echo "$DJ" | jq -r ".atual.nome") == "$JNOME" ]]'
checar "evolução do jogador com a foto de hoje" '[[ $(echo "$DJ" | jq ".historico | length") -ge 1 && $(echo "$DJ" | jq -r ".historico[-1].posicao") -eq 1 ]]'
checar "Score do time" '[[ $(get /rankings/times/$TID | jq ".posicao") -eq 1 ]]'
checar "jogador sem Score responde vazio" '[[ $(get /rankings/jogadores/999999 | jq ".atual") == "null" ]]'
HTML=$(curl -s "$SITE/jogadores/$JID")
checar "link do jogador mostra o nome na prévia" '[[ "$HTML" == *"og:title\" content=\"$JNOME · ARENA"* && "$HTML" == *"<title>$JNOME · ARENA</title>"* ]]'
checar "prévia com imagem e endereço absolutos" '[[ "$HTML" == *"og:image\" content=\"http"* && "$HTML" == *"og:url\" content=\"$SITE/jogadores/$JID"* ]]'
checar "página inicial passa pela prévia" '[[ $(curl -s "$SITE/") == *"og:url"* ]]'
checar "página fixa (rankings) com título próprio" '[[ $(curl -s "$SITE/rankings") == *"<title>Rankings · ARENA</title>"* ]]'
checar "rota /api inexistente continua 404" '[[ $(curl -s -o /dev/null -w "%{http_code}" "$API/nao-existe") == 404 ]]'

echo "19. Teamfight Tactics"
TFTD=$(get /tft/conjunto)
checar "conjunto atual do TFT com campeões, traços e itens" '[[ $(echo "$TFTD" | jq ".campeoes | length") -ge 40 && $(echo "$TFTD" | jq ".tracos | length") -ge 10 && $(echo "$TFTD" | jq ".itens.completos | length") -ge 20 ]]'
checar "componentes básicos (8 a 10)" '[[ $(echo "$TFTD" | jq ".itens.componentes | length") -ge 8 ]]'
checar "custos de 1 a 5 e imagens da CommunityDragon" '[[ $(echo "$TFTD" | jq "[.campeoes[] | select(.custo < 1 or .custo > 5)] | length") -eq 0 && $(echo "$TFTD" | jq -r ".campeoes[0].imagem") == https://raw.communitydragon.org/* ]]'
checar "todo traço tem campeões e níveis" '[[ $(echo "$TFTD" | jq "[.tracos[] | select((.campeoes | length) == 0 or (.niveis | length) == 0)] | length") -eq 0 ]]'
echo "  conjunto: $(echo "$TFTD" | jq -r ".conjunto.nome") — $(echo "$TFTD" | jq ".campeoes | length") campeões, $(echo "$TFTD" | jq ".tracos | length") traços"
checar "login do administrador" '[[ $(post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}") == 200 ]]'
checar "limite inválido para TFT recusado" '[[ $(post /campeonatos "{\"nome\":\"TFT ruim\",\"limiteEquipes\":12,\"jogo\":\"tft\"}") == 400 ]]'
checar "criar torneio de TFT" '[[ $(post /campeonatos "{\"nome\":\"Copa TFT CI\",\"limiteEquipes\":16,\"jogo\":\"tft\"}") == 201 ]]'
TORNEIO=$(jq ".id" /tmp/resposta)
checar "torneio aparece na lista de TFT" '[[ $(get /tft/torneios | jq "[.[] | select(.id == $TORNEIO)] | length") -eq 1 && $(get /tft/torneios/$TORNEIO | jq -r ".jogo") == "Teamfight Tactics" ]]'
checar "inscrição de equipe recusada no TFT" '[[ $(post /campeonatos/$TORNEIO/inscricoes "{\"equipeId\":$EQ_ID}") == 409 ]]'
checar "Riot ID inválido recusado" '[[ $(post /tft/torneios/$TORNEIO/inscricao "{\"riotId\":\"semtag\"}") == 400 ]]'
checar "administrador se inscreve" '[[ $(post /tft/torneios/$TORNEIO/inscricao "{\"riotId\":\"Admin CI#BR1\"}") == 200 ]]'
checar "inscrição repetida recusada" '[[ $(post /tft/torneios/$TORNEIO/inscricao "{\"riotId\":\"Admin CI#BR1\"}") == 409 ]]'
ADMIN_COOKIES="$COOKIES"
INSCRITOS=0
for i in $(seq 1 9); do
  COOKIES="$(mktemp)"
  post /usuarios "{\"nome\":\"TFT $i\",\"email\":\"tft$i.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
  post /login "{\"email\":\"tft$i.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
  [[ $(post /tft/torneios/$TORNEIO/inscricao "{\"riotId\":\"Jogador $i#BR1\"}") == 200 ]] && INSCRITOS=$((INSCRITOS + 1))
done
JOGADOR_COOKIES="$COOKIES"
checar "nove jogadores inscritos" '[[ $INSCRITOS -eq 9 && $(get /tft/torneios/$TORNEIO | jq ".classificacao | length") -eq 10 ]]'
checar "jogador comum não gera rodada" '[[ $(post /tft/torneios/$TORNEIO/rodadas) == 403 ]]'
checar "jogador cancela e refaz a inscrição" '[[ $(post /tft/torneios/$TORNEIO/inscricao/cancelar) == 200 && $(post /tft/torneios/$TORNEIO/inscricao "{\"riotId\":\"Jogador 9#BR1\"}") == 200 ]]'
COOKIES="$ADMIN_COOKIES"
checar "rodada 1: dois lobbies de 5" '[[ $(post /tft/torneios/$TORNEIO/rodadas) == 200 && $(get /tft/torneios/$TORNEIO | jq -c "[.rodadas[0].lobbies[].jogadores | length]") == "[5,5]" ]]'
checar "torneio em andamento" '[[ $(get /tft/torneios/$TORNEIO | jq -r ".status") == "Em andamento" ]]'
checar "rodada 2 bloqueada sem resultados" '[[ $(post /tft/torneios/$TORNEIO/rodadas) == 409 ]]'
T=$(get /tft/torneios/$TORNEIO)
L1=$(echo "$T" | jq ".rodadas[0].lobbies[0].id"); O1=$(echo "$T" | jq -c "[.rodadas[0].lobbies[0].jogadores[].usuarioId]")
L2=$(echo "$T" | jq ".rodadas[0].lobbies[1].id"); O2=$(echo "$T" | jq -c "[.rodadas[0].lobbies[1].jogadores[].usuarioId]")
checar "colocação incompleta recusada" '[[ $(post /tft/lobbies/$L1/resultado "{\"ordem\":$(echo "$O1" | jq -c ".[0:4]")}") == 400 ]]'
checar "resultado dos dois lobbies" '[[ $(post /tft/lobbies/$L1/resultado "{\"ordem\":$O1}") == 200 && $(post /tft/lobbies/$L2/resultado "{\"ordem\":$O2}") == 200 ]]'
T=$(get /tft/torneios/$TORNEIO)
checar "pontos 8 a 4 em cada lobby (total 60)" '[[ $(echo "$T" | jq ".classificacao[0].pontos") -eq 8 && $(echo "$T" | jq "[.classificacao[].pontos] | add") -eq 60 ]]'
checar "vitórias e top 4 contados" '[[ $(echo "$T" | jq "[.classificacao[].vitorias] | add") -eq 2 && $(echo "$T" | jq "[.classificacao[].top4] | add") -eq 8 ]]'
P1=$(echo "$T" | jq ".classificacao[0].usuarioId"); P2=$(echo "$T" | jq ".classificacao[1].usuarioId")
checar "rodada 2 em serpentina (1º e 2º em lobbies diferentes)" '[[ $(post /tft/torneios/$TORNEIO/rodadas) == 200 && $(get /tft/torneios/$TORNEIO | jq "[.rodadas[1].lobbies[0].jogadores[].usuarioId] | (index($P1) != null) and (index($P2) == null)") == true ]]'
checar "só a última rodada pode ser excluída" '[[ $(post /tft/torneios/$TORNEIO/rodadas/1/excluir) == 409 && $(post /tft/torneios/$TORNEIO/rodadas/2/excluir) == 200 ]]'
checar "jogador com partidas não é removido" '[[ $(post /tft/torneios/$TORNEIO/jogadores/$P1/remover) == 409 ]]'
checar "ranking geral de TFT" '[[ $(get /tft/ranking | jq "length") -eq 10 && $(get /tft/ranking | jq ".[0].pontos") -eq 8 ]]'
checar "torneio com rodadas não é excluído" '[[ $(post /campeonatos/$TORNEIO/gestao/excluir "{\"confirmacao\":\"Copa TFT CI\"}") == 409 ]]'
checar "editar torneio de TFT com 32 vagas" '[[ $(post /campeonatos/$TORNEIO/gestao/editar "{\"nome\":\"Copa TFT CI\",\"limiteEquipes\":32,\"status\":\"Em andamento\"}") == 200 ]]'
C1=$(echo "$TFTD" | jq -r ".campeoes[0].id"); C2=$(echo "$TFTD" | jq -r ".campeoes[1].id"); IT=$(echo "$TFTD" | jq -r ".itens.completos[0].id")
COMP="{\"nome\":\"Comp CI\",\"publica\":true,\"observacoes\":\"Teste\",\"unidades\":[{\"id\":\"$C1\",\"linha\":0,\"coluna\":0,\"estrelas\":2,\"itens\":[\"$IT\"]},{\"id\":\"$C2\",\"linha\":3,\"coluna\":6,\"estrelas\":1,\"itens\":[]}]}"
checar "salvar composição no Montador" '[[ $(post /tft/composicoes "$COMP") == 200 ]]'
COMP_ID=$(jq ".id" /tmp/resposta)
checar "duas unidades na mesma casa recusadas" '[[ $(post /tft/composicoes "{\"nome\":\"Ruim\",\"publica\":true,\"unidades\":[{\"id\":\"$C1\",\"linha\":0,\"coluna\":0,\"estrelas\":1},{\"id\":\"$C2\",\"linha\":0,\"coluna\":0,\"estrelas\":1}]}") == 400 ]]'
checar "composição pública e nas minhas" '[[ $(get /tft/composicoes/$COMP_ID | jq -r ".unidades[0].itens[0]") == "$IT" && $(get /tft/composicoes/minhas | jq "length") -eq 1 && $(get /tft/composicoes | jq "length") -ge 1 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "outro jogador não edita a composição" '[[ $(post /tft/composicoes/$COMP_ID "$COMP") == 404 && $(post /tft/composicoes/$COMP_ID/excluir) == 404 ]]'
COOKIES="$ADMIN_COOKIES"
checar "excluir composição" '[[ $(post /tft/composicoes/$COMP_ID/excluir) == 200 ]]'
checar "prévia do link do torneio de TFT" '[[ $(curl -s "$SITE/campeonatos/$TORNEIO") == *"<title>Copa TFT CI · ARENA</title>"* ]]'
post /logout > /dev/null

echo "20. ARENA Lobby (amigos, conversas, servidores e chamadas)"
COOKIES="$ADMIN_COOKIES"
post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
EU=$(get /lobby/estado | jq ".eu.id")
checar "estado do Lobby" '[[ $EU -gt 0 && $(get /lobby/estado | jq ".servidores | length") -ge 0 ]]'
T1=$(get "/lobby/usuarios?q=TFT%201" | jq ".[0].id")
checar "busca de pessoas por nome" '[[ $T1 -gt 0 ]]'
checar "busca por Nome#id" '[[ $(get "/lobby/usuarios?q=x%23$T1" | jq ".[0].id") -eq $T1 ]]'
checar "conversa direta exige amizade" '[[ $(post /lobby/diretas/$T1) == 403 ]]'
checar "pedido de amizade" '[[ $(post /lobby/amigos/$T1) == 200 && $(jq -r ".status" /tmp/resposta) == "pendente" ]]'
T1_COOKIES="$(mktemp)"; COOKIES="$T1_COOKIES"
post /login "{\"email\":\"tft1.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
checar "pedido aparece para quem recebeu" '[[ $(get /lobby/estado | jq "[.amizades[] | select(.usuario.id == $EU and .status == \"pendente\" and .enviada == false)] | length") -eq 1 ]]'
checar "aceitar amizade" '[[ $(post /lobby/amigos/$EU/aceitar) == 200 ]]'
COOKIES="$ADMIN_COOKIES"
checar "abrir conversa direta" '[[ $(post /lobby/diretas/$T1) == 200 ]]'
DM=$(jq -r ".chave" /tmp/resposta)
checar "mensagem direta" '[[ $(post /lobby/conversas/$DM/mensagens "{\"texto\":\"Bora jogar? @TFT 1\"}") == 200 ]]'
MSG=$(jq ".id" /tmp/resposta)
checar "resposta citando a mensagem" '[[ $(post /lobby/conversas/$DM/mensagens "{\"texto\":\"bora!\",\"respondeA\":$MSG}") == 200 && $(jq ".respondeA.id" /tmp/resposta) -eq $MSG ]]'
COOKIES="$T1_COOKIES"
checar "não lidas na conversa direta" '[[ $(get /lobby/estado | jq "[.diretas[] | select(.chave == \"$DM\")][0].naoLidas") -eq 2 ]]'
checar "ler mensagens e marcar como lida" '[[ $(get /lobby/conversas/$DM/mensagens | jq "length") -eq 2 && $(post /lobby/conversas/$DM/lida) == 204 && $(get /lobby/estado | jq "[.diretas[] | select(.chave == \"$DM\")][0].naoLidas") -eq 0 ]]'
checar "reagir com emoji (liga e desliga)" '[[ $(post /lobby/mensagens/$MSG/reacoes "{\"emoji\":\"🔥\"}") == 200 && $(jq ".reacoes[0].usuarios | length" /tmp/resposta) -eq 1 && $(post /lobby/mensagens/$MSG/reacoes "{\"emoji\":\"🔥\"}") == 200 && $(jq ".reacoes | length" /tmp/resposta) -eq 0 ]]'
checar "não edita nem apaga mensagem dos outros" '[[ $(post /lobby/mensagens/$MSG/editar "{\"texto\":\"x\"}") == 404 && $(post /lobby/mensagens/$MSG/excluir) == 404 ]]'
COOKIES="$ADMIN_COOKIES"
checar "editar a própria mensagem" '[[ $(post /lobby/mensagens/$MSG/editar "{\"texto\":\"Bora jogar hoje?\"}") == 200 && $(jq -r ".editadaEm" /tmp/resposta) != null ]]'
checar "criar servidor com canais padrão" '[[ $(post /lobby/servidores "{\"nome\":\"Time CI\"}") == 200 ]]'
SV=$(jq ".id" /tmp/resposta)
SVJ=$(get /lobby/servidores/$SV)
CONVITE=$(echo "$SVJ" | jq -r ".servidor.convite")
GERAL=$(echo "$SVJ" | jq -r "[.servidor.canais[] | select(.tipo == \"texto\")][0].chave")
VOZ=$(echo "$SVJ" | jq -r "[.servidor.canais[] | select(.tipo == \"voz\")][0].chave")
checar "servidor com 2 canais de texto e 2 de voz" '[[ $(echo "$SVJ" | jq "[.servidor.canais[] | select(.tipo == \"texto\")] | length") -eq 2 && $(echo "$SVJ" | jq "[.servidor.canais[] | select(.tipo == \"voz\")] | length") -eq 2 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "quem não é membro não vê o canal" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/conversas/$GERAL/mensagens") == 404 && $(get /lobby/convites/$CONVITE | jq -r ".nome") == "Time CI" ]]'
checar "entrar pelo convite" '[[ $(post /lobby/convites/$CONVITE) == 200 && $(get /lobby/servidores/$SV | jq ".servidor.membros | length") -eq 2 ]]'
checar "membro manda mensagem no #geral" '[[ $(post /lobby/conversas/$GERAL/mensagens "{\"texto\":\"Cheguei!\"}") == 200 ]]'
checar "membro comum não cria canal nem apaga o servidor" '[[ $(post /lobby/servidores/$SV/canais "{\"nome\":\"x\"}") == 403 && $(post /lobby/servidores/$SV/excluir) == 403 ]]'
checar "canal de voz tem bate-papo (como no Discord)" '[[ $(post /lobby/conversas/$VOZ/mensagens "{\"texto\":\"oi da call\"}") == 200 && $(get /lobby/conversas/$VOZ/mensagens | jq -r ".[-1].texto") == "oi da call" ]]'
COOKIES="$ADMIN_COOKIES"
checar "não lidas do servidor (texto e bate-papo da voz)" '[[ $(get /lobby/estado | jq "[.servidores[] | select(.id == $SV)][0].naoLidas") -eq 2 && $(get /lobby/servidores/$SV | jq "[.servidor.canais[] | select(.chave == \"$VOZ\")][0].naoLidas") -eq 1 ]]'
checar "moderação cria canal" '[[ $(post /lobby/servidores/$SV/canais "{\"nome\":\"Estratégias LoL\",\"tipo\":\"texto\"}") == 200 && $(get /lobby/servidores/$SV | jq -r ".servidor.canais[-1].nome") == "estratégias-lol" ]]'
checar "chamada exige estar conectado ao Lobby" '[[ $(post /lobby/voz/$VOZ/entrar) == 409 ]]'
curl -s -N -b "$COOKIES" "$API/lobby/eventos" > /tmp/lobby_eventos.txt &
SSE=$!
sleep 1
checar "entrar no canal de voz" '[[ $(post /lobby/voz/$VOZ/entrar) == 200 && $(jq ".participantes | length" /tmp/resposta) -eq 1 ]]'
checar "sala aparece no estado" '[[ $(get /lobby/estado | jq ".voz[\"$VOZ\"] | length") -eq 1 ]]'
checar "estado de microfone e tela" '[[ $(post /lobby/voz/$VOZ/estado "{\"mudo\":true,\"surdo\":false,\"tela\":true,\"camera\":false}") == 204 && $(get /lobby/estado | jq ".voz[\"$VOZ\"][0].tela") == true ]]'
checar "sinal só para quem está na sala" '[[ $(post /lobby/voz/sinal "{\"para\":$T1,\"sala\":\"$VOZ\",\"dados\":{\"tipo\":\"oferta\"}}") == 409 ]]'
checar "status ocupado" '[[ $(post /lobby/status "{\"status\":\"ocupado\"}") == 200 && $(get /lobby/estado | jq -r ".status") == "ocupado" ]]'
checar "sair do canal de voz" '[[ $(post /lobby/voz/$VOZ/sair) == 204 && $(get /lobby/estado | jq ".voz | length") -eq 0 ]]'
sleep 1
kill $SSE 2>/dev/null; wait $SSE 2>/dev/null
checar "eventos em tempo real chegaram (presença e voz)" '[[ $(grep -c "\"tipo\":\"voz\"" /tmp/lobby_eventos.txt) -ge 2 ]]'
checar "dono exclui o servidor" '[[ $(post /lobby/servidores/$SV/excluir) == 200 && $(get /lobby/estado | jq "[.servidores[] | select(.id == $SV)] | length") -eq 0 ]]'
checar "desfazer amizade" '[[ $(post /lobby/amigos/$T1/remover) == 200 ]]'
checar "Lobby exige login" '[[ $(curl -s -o /dev/null -w "%{http_code}" "$API/lobby/estado") == 401 ]]'
checar "página do Lobby" '[[ $(curl -s -o /dev/null -w "%{http_code}" "${API%/api}/lobby") == 200 ]]'
checar "Lobby pode usar microfone, câmera e tela" 'curl -s -D - -o /dev/null "${API%/api}/lobby" | grep -i "^permissions-policy:" | grep -q "microphone=(self)"'
checar "Versão do app Android para o aviso de atualização" 'curl -sf "$API/aplicativo/android" | grep -q "ARENA.apk"'
post /logout > /dev/null

echo "21. ARENA Elite (premium do Lobby: presentes, limites, perfil, emojis, impulsos e imagens)"
COOKIES="$ADMIN_COOKIES"
post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
upload() { curl -s -b "$COOKIES" -c "$COOKIES" -o /tmp/resposta -w "%{http_code}" -H "Content-Type: application/octet-stream" \
             -H "X-Arena-Request: 1" -H "Origin: $ORIGEM" -X POST --data-binary @"$2" "$API$1"; }
echo "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" | base64 -d > /tmp/ci.png
echo "isto não é uma imagem" > /tmp/ci.txt
LONGA=$(printf 'a%.0s' $(seq 1 2500))
checar "planos do Elite (página pública)" '[[ $(curl -s "$API/elite" | jq ".planos | length") -eq 2 ]]'
post /lobby/servidores "{\"nome\":\"Elite CI\"}" > /dev/null
SE=$(jq ".id" /tmp/resposta)
SEJ=$(get /lobby/servidores/$SE)
SEG=$(echo "$SEJ" | jq -r "[.servidor.canais[] | select(.tipo == \"texto\")][0].chave")
COOKIES="$T1_COOKIES"
post /lobby/convites/$(echo "$SEJ" | jq -r ".servidor.convite") > /dev/null
checar "sem Elite: situação e limites do plano grátis" '[[ $(get /elite | jq ".elite") == false && $(get /elite | jq ".limites.texto") -eq 2000 ]]'
checar "sem Elite: bio e status liberados" '[[ $(post /lobby/perfil "{\"bio\":\"Jogo TFT\",\"statusTexto\":\"ranqueando\",\"statusEmoji\":\"🎮\"}") == 200 ]]'
checar "sem Elite: banner e tema bloqueados" '[[ $(post /lobby/perfil "{\"bannerDe\":\"#ff0000\",\"tema\":\"sakura\"}") == 403 ]]'
checar "sem Elite: mensagem de 2500 caracteres recusada" '[[ $(post /lobby/conversas/$SEG/mensagens "{\"texto\":\"$LONGA\"}") == 400 ]]'
checar "sem Elite: não impulsiona servidor" '[[ $(post /lobby/servidores/$SE/impulsionar) == 403 ]]'
checar "enviar imagem" '[[ $(upload "/lobby/anexos?nome=ci.png&largura=1&altura=1" /tmp/ci.png) == 200 ]]'
ANX=$(jq ".id" /tmp/resposta)
checar "arquivo que não é imagem é recusado" '[[ $(upload "/lobby/anexos?nome=x.png" /tmp/ci.txt) == 400 ]]'
checar "mensagem só com imagem" '[[ $(post /lobby/conversas/$SEG/mensagens "{\"texto\":\"\",\"anexos\":[$ANX]}") == 200 && $(jq ".anexos | length" /tmp/resposta) -eq 1 ]]'
COOKIES="$ADMIN_COOKIES"
checar "membro do servidor vê a imagem" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/anexos/$ANX") == 200 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "quem não está no servidor não vê a imagem" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/anexos/$ANX") == 404 ]]'
COOKIES="$ADMIN_COOKIES"
checar "moderação adiciona emoji ao servidor" '[[ $(upload "/lobby/servidores/$SE/emojis?nome=gg_ci" /tmp/ci.png) == 200 ]]'
EMO=$(jq ".id" /tmp/resposta)
checar "servidor com o emoji, nível 0 e 10 vagas" '[[ $(get /lobby/servidores/$SE | jq ".servidor.emojis | length") -eq 1 && $(get /lobby/servidores/$SE | jq ".servidor.nivel") -eq 0 && $(get /lobby/servidores/$SE | jq ".servidor.vagasEmoji") -eq 10 ]]'
checar "imagem do emoji" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/emojis/$EMO/imagem") == 200 ]]'
checar "admin gera códigos de presente" '[[ $(post /elite/admin/presentes "{\"dias\":30,\"quantidade\":2,\"observacao\":\"CI\"}") == 200 && $(jq ".codigos | length" /tmp/resposta) -eq 2 ]]'
CODIGO=$(jq -r ".codigos[0]" /tmp/resposta)
checar "lista de presentes (admin)" '[[ $(get /elite/admin/presentes | jq "[.[] | select(.observacao == \"CI\")] | length") -ge 2 ]]'
COOKIES="$T1_COOKIES"
checar "quem não é admin não gera presentes" '[[ $(post /elite/admin/presentes "{\"dias\":30,\"quantidade\":1}") == 403 ]]'
post /lobby/amigos/$EU > /dev/null
COOKIES="$ADMIN_COOKIES"
post /lobby/amigos/$T1/aceitar > /dev/null
post /lobby/diretas/$T1 > /dev/null
DM2=$(jq -r ".chave" /tmp/resposta)
COOKIES="$T1_COOKIES"
checar "sem Elite: emoji do servidor funciona no próprio servidor" '[[ $(post /lobby/conversas/$SEG/mensagens "{\"texto\":\"<:gg_ci:$EMO>\"}") == 200 && $(jq -r ".texto" /tmp/resposta) == "<:gg_ci:$EMO>" ]]'
checar "sem Elite: emoji de servidor vira texto na conversa direta" '[[ $(post /lobby/conversas/$DM2/mensagens "{\"texto\":\"<:gg_ci:$EMO>\"}") == 200 && $(jq -r ".texto" /tmp/resposta) == ":gg_ci:" ]]'
checar "resgatar código de presente" '[[ $(post /elite/resgatar "{\"codigo\":\"$CODIGO\"}") == 200 && $(get /elite | jq ".elite") == true ]]'
checar "código não vale duas vezes" '[[ $(post /elite/resgatar "{\"codigo\":\"$CODIGO\"}") == 404 ]]'
checar "com Elite: mensagem de 2500 caracteres e selo Elite" '[[ $(post /lobby/conversas/$SEG/mensagens "{\"texto\":\"$LONGA\"}") == 200 && $(jq ".autor.elite" /tmp/resposta) == true ]]'
checar "com Elite: emoji de qualquer servidor na conversa direta" '[[ $(post /lobby/conversas/$DM2/mensagens "{\"texto\":\"<:gg_ci:$EMO>\"}") == 200 && $(jq -r ".texto" /tmp/resposta) == "<:gg_ci:$EMO>" ]]'
checar "com Elite: banner, decoração e tema no perfil" '[[ $(post /lobby/perfil "{\"bio\":\"Elite\",\"bannerDe\":\"#ff0000\",\"bannerAte\":\"#0000ff\",\"decoracao\":\"neon\",\"tema\":\"sakura\"}") == 200 && $(get /lobby/perfis/$T1 | jq -r ".perfil.tema") == "sakura" && $(get /lobby/perfis/$T1 | jq ".perfil.elite") == true ]]'
checar "2 impulsos sobem o servidor ao nível 1 (25 vagas)" '[[ $(post /lobby/servidores/$SE/impulsionar) == 200 && $(post /lobby/servidores/$SE/impulsionar) == 200 && $(get /lobby/servidores/$SE | jq ".servidor.nivel") -eq 1 && $(get /lobby/servidores/$SE | jq ".servidor.vagasEmoji") -eq 25 ]]'
checar "terceiro impulso recusado" '[[ $(post /lobby/servidores/$SE/impulsionar) == 409 ]]'
checar "retirar um impulso volta ao nível 0" '[[ $(post /lobby/servidores/$SE/impulsos/remover) == 200 && $(get /lobby/servidores/$SE | jq ".servidor.nivel") -eq 0 ]]'
COOKIES="$ADMIN_COOKIES"
checar "admin tira os dias de Elite" '[[ $(post /elite/admin/conceder "{\"usuarioId\":$T1,\"dias\":-400}") == 200 ]]'
COOKIES="$T1_COOKIES"
checar "Elite encerrado volta aos limites grátis" '[[ $(get /elite | jq ".elite") == false && $(post /lobby/conversas/$SEG/mensagens "{\"texto\":\"$LONGA\"}") == 400 ]]'
COOKIES="$ADMIN_COOKIES"
post /lobby/servidores/$SE/excluir > /dev/null
post /lobby/amigos/$T1/remover > /dev/null
post /logout > /dev/null

echo "22. Lobby: mensagens fixadas, busca, enquetes, moderação, bloqueio e silenciar"
COOKIES="$ADMIN_COOKIES"
post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
post /lobby/servidores "{\"nome\":\"Recursos CI\"}" > /dev/null
SR=$(jq ".id" /tmp/resposta)
SRJ=$(get /lobby/servidores/$SR)
SRG=$(echo "$SRJ" | jq -r "[.servidor.canais[] | select(.tipo == \"texto\")][0].chave")
CONV=$(echo "$SRJ" | jq -r ".servidor.convite")
COOKIES="$JOGADOR_COOKIES"
post /login "{\"email\":\"tft9.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
JOG=$(get /lobby/estado | jq ".eu.id")
checar "quem não está no servidor não busca nele" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/buscar?q=zebra&servidor=$SR") == 404 ]]'
post /lobby/convites/$CONV > /dev/null
COOKIES="$T1_COOKIES"
post /lobby/convites/$CONV > /dev/null
checar "três pessoas no servidor" '[[ $(get /lobby/servidores/$SR | jq ".servidor.membros | length") -eq 3 ]]'
checar "mensagem para fixar" '[[ $(post /lobby/conversas/$SRG/mensagens "{\"texto\":\"Treino às 20h, palavra-chave Zebra\"}") == 200 && $(jq ".fixada" /tmp/resposta) == false ]]'
MF=$(jq ".id" /tmp/resposta)
checar "membro comum não fixa no canal" '[[ $(post /lobby/mensagens/$MF/fixar) == 403 ]]'
checar "enquete com opções repetidas recusada" '[[ $(post /lobby/conversas/$SRG/mensagens "{\"enquete\":{\"pergunta\":\"Mapa?\",\"opcoes\":[\"ARAM\",\"aram\"],\"horas\":24}}") == 400 ]]'
checar "enquete com duração inválida recusada" '[[ $(post /lobby/conversas/$SRG/mensagens "{\"enquete\":{\"pergunta\":\"Mapa?\",\"opcoes\":[\"A\",\"B\"],\"horas\":5}}") == 400 ]]'
checar "criar enquete" '[[ $(post /lobby/conversas/$SRG/mensagens "{\"texto\":\"\",\"enquete\":{\"pergunta\":\"Qual mapa hoje?\",\"opcoes\":[\"Summoner\",\"ARAM\",\"TFT\"],\"horas\":24}}") == 200 && $(jq ".enquete.opcoes | length" /tmp/resposta) -eq 3 && $(jq ".enquete.encerrada" /tmp/resposta) == false ]]'
EQ=$(jq ".id" /tmp/resposta)
checar "votar" '[[ $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[1]}") == 200 && $(jq ".enquete.opcoes[1].votos | length" /tmp/resposta) -eq 1 ]]'
checar "enquete de uma escolha recusa duas opções" '[[ $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[0,1]}") == 400 ]]'
checar "opção inexistente recusada" '[[ $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[7]}") == 400 ]]'
checar "trocar o voto" '[[ $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[2]}") == 200 && $(jq ".enquete.opcoes[1].votos | length" /tmp/resposta) -eq 0 && $(jq ".enquete.opcoes[2].votos | length" /tmp/resposta) -eq 1 ]]'
COOKIES="$ADMIN_COOKIES"
checar "outra pessoa vota" '[[ $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[2]}") == 200 && $(jq ".enquete.opcoes[2].votos | length" /tmp/resposta) -eq 2 ]]'
checar "só quem criou encerra a enquete" '[[ $(post /lobby/mensagens/$EQ/encerrar) == 403 ]]'
COOKIES="$T1_COOKIES"
checar "autor encerra a enquete e os votos param" '[[ $(post /lobby/mensagens/$EQ/encerrar) == 200 && $(jq ".enquete.encerrada" /tmp/resposta) == true && $(post /lobby/mensagens/$EQ/votar "{\"opcoes\":[0]}") == 409 ]]'
COOKIES="$ADMIN_COOKIES"
checar "moderação fixa mensagem" '[[ $(post /lobby/mensagens/$MF/fixar) == 200 && $(jq ".fixada" /tmp/resposta) == true && $(get /lobby/conversas/$SRG/fixadas | jq "length") -eq 1 ]]'
checar "buscar no servidor sem diferenciar maiúsculas" '[[ $(get "/lobby/buscar?q=zebra&servidor=$SR" | jq ".[0].id") -eq $MF && $(get "/lobby/buscar?q=zebra&servidor=$SR" | jq -r ".[0].local") != null ]]'
checar "buscar a enquete pela pergunta" '[[ $(get "/lobby/buscar?q=qual%20mapa&chave=$SRG" | jq ".[0].id") -eq $EQ ]]'
checar "busca filtrando por autor" '[[ $(get "/lobby/buscar?q=zebra&chave=$SRG&autor=$EU" | jq "length") -eq 0 && $(get "/lobby/buscar?q=zebra&chave=$SRG&autor=$T1" | jq "length") -eq 1 ]]'
checar "busca trata % como texto" '[[ $(get "/lobby/buscar?q=%25%25&chave=$SRG" | jq "length") -eq 0 ]]'
checar "busca curta recusada" '[[ $(curl -s -o /dev/null -w "%{http_code}" -b "$COOKIES" "$API/lobby/buscar?q=z&chave=$SRG") == 400 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "membro comum não expulsa" '[[ $(post /lobby/servidores/$SR/membros/$T1/expulsar) == 403 ]]'
COOKIES="$ADMIN_COOKIES"
checar "dono promove a moderador" '[[ $(post /lobby/servidores/$SR/membros/$T1/papel "{\"papel\":\"moderador\"}") == 200 && $(get /lobby/servidores/$SR | jq -r "[.servidor.membros[] | select(.id == $T1)][0].papel") == "moderador" ]]'
COOKIES="$T1_COOKIES"
checar "moderador desafixa" '[[ $(post /lobby/mensagens/$MF/fixar) == 200 && $(jq ".fixada" /tmp/resposta) == false && $(get /lobby/conversas/$SRG/fixadas | jq "length") -eq 0 ]]'
checar "moderador não expulsa o dono nem muda cargos" '[[ $(post /lobby/servidores/$SR/membros/$EU/expulsar) == 403 && $(post /lobby/servidores/$SR/membros/$JOG/papel "{\"papel\":\"moderador\"}") == 403 ]]'
checar "moderador bane membro" '[[ $(post /lobby/servidores/$SR/membros/$JOG/banir "{\"motivo\":\"spam\"}") == 200 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "banido sai do servidor e não volta pelo convite" '[[ $(get /lobby/estado | jq "[.servidores[] | select(.id == $SR)] | length") -eq 0 && $(post /lobby/convites/$CONV) == 403 ]]'
COOKIES="$T1_COOKIES"
checar "lista de banidos com o motivo" '[[ $(get /lobby/servidores/$SR/banidos | jq -r ".[0].motivo") == "spam" ]]'
checar "tirar o banimento" '[[ $(post /lobby/servidores/$SR/banidos/$JOG/remover) == 200 ]]'
COOKIES="$JOGADOR_COOKIES"
checar "desbanido volta pelo convite" '[[ $(post /lobby/convites/$CONV) == 200 ]]'
COOKIES="$ADMIN_COOKIES"
checar "dono expulsa" '[[ $(post /lobby/servidores/$SR/membros/$JOG/expulsar) == 200 && $(get /lobby/servidores/$SR | jq ".servidor.membros | length") -eq 2 ]]'
checar "dono rebaixa o moderador" '[[ $(post /lobby/servidores/$SR/membros/$T1/papel "{\"papel\":\"membro\"}") == 200 ]]'
checar "silenciar o servidor" '[[ $(post /lobby/silenciar "{\"alvo\":\"s$SR\",\"ligado\":true}") == 200 && $(get /lobby/estado | jq "[.silenciados[] | select(. == \"s$SR\")] | length") -eq 1 ]]'
checar "não silencia conversa alheia" '[[ $(post /lobby/silenciar "{\"alvo\":\"d999999\",\"ligado\":true}") == 404 ]]'
checar "reativar as notificações" '[[ $(post /lobby/silenciar "{\"alvo\":\"s$SR\",\"ligado\":false}") == 200 && $(get /lobby/estado | jq ".silenciados | length") -eq 0 ]]'
post /lobby/diretas/$T1 > /dev/null
DMB=$(jq -r ".chave" /tmp/resposta)
checar "na conversa direta os dois fixam" '[[ $(post /lobby/conversas/$DMB/mensagens "{\"texto\":\"lembrete\"}") == 200 && $(post /lobby/mensagens/$(jq ".id" /tmp/resposta)/fixar) == 200 && $(get /lobby/conversas/$DMB/fixadas | jq "length") -ge 1 ]]'
COOKIES="$T1_COOKIES"
checar "bloquear" '[[ $(post /lobby/bloqueios/$EU) == 200 && $(get /lobby/estado | jq ".bloqueados[0].id") -eq $EU ]]'
COOKIES="$ADMIN_COOKIES"
checar "bloqueado não manda mensagem direta nem pede amizade" '[[ $(post /lobby/conversas/$DMB/mensagens "{\"texto\":\"oi\"}") == 403 && $(post /lobby/amigos/$T1) == 403 ]]'
COOKIES="$T1_COOKIES"
checar "quem bloqueou também não manda" '[[ $(post /lobby/conversas/$DMB/mensagens "{\"texto\":\"oi\"}") == 403 ]]'
checar "desbloquear" '[[ $(post /lobby/bloqueios/$EU/remover) == 200 && $(get /lobby/estado | jq ".bloqueados | length") -eq 0 ]]'
COOKIES="$ADMIN_COOKIES"
checar "depois do desbloqueio a conversa volta" '[[ $(post /lobby/conversas/$DMB/mensagens "{\"texto\":\"oi de novo\"}") == 200 ]]'
post /lobby/servidores/$SR/excluir > /dev/null
post /logout > /dev/null
COOKIES="$JOGADOR_COOKIES"
post /logout > /dev/null

echo "23. Lobby: configurações (perfil, nota, privacidade e Elite vitalício)"
COOKIES="$ADMIN_COOKIES"
post /login "{\"email\":\"admin.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
checar "equipe do ARENA tem Elite vitalício" '[[ $(get /elite | jq ".elite") == true && $(get /elite | jq -r ".ate") == 9999-* ]]'
checar "perfil da equipe mostra o selo" '[[ $(get /lobby/perfis/$EU | jq ".perfil.equipe") == true ]]'
COOKIES="$T1_COOKIES"
checar "sem Elite: pronomes liberados" '[[ $(post /lobby/perfil "{\"bio\":\"TFT\",\"pronomes\":\"ele/dele\"}") == 200 && $(get /lobby/perfis/$T1 | jq -r ".perfil.pronomes") == "ele/dele" ]]'
checar "sem Elite: estilo do nome e efeito bloqueados" '[[ $(post /lobby/perfil "{\"estiloNome\":\"neon\"}") == 403 && $(post /lobby/perfil "{\"efeito\":\"neve\"}") == 403 ]]'
checar "pronomes longos recusados" '[[ $(post /lobby/perfil "{\"pronomes\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"}") == 400 ]]'
checar "nota pessoal sobre alguém" '[[ $(post /lobby/notas/$EU "{\"texto\":\"capitão do time\"}") == 200 && $(get /lobby/perfis/$EU | jq -r ".perfil.nota") == "capitão do time" ]]'
checar "nota sobre si mesmo recusada" '[[ $(post /lobby/notas/$T1 "{\"texto\":\"oi\"}") == 400 ]]'
COOKIES="$ADMIN_COOKIES"
checar "a pessoa da nota não vê a nota" '[[ $(get /lobby/perfis/$EU | jq ".perfil.nota") == null ]]'
COOKIES="$T1_COOKIES"
checar "apagar a nota" '[[ $(post /lobby/notas/$EU "{\"texto\":\"\"}") == 200 && $(get /lobby/perfis/$EU | jq ".perfil.nota") == null ]]'
checar "privacidade padrão" '[[ $(get /lobby/privacidade | jq -r ".pedidosDe") == "todos" && $(get /lobby/privacidade | jq ".dmServidores") == true ]]'
checar "não aceitar pedidos nem conversas de servidores" '[[ $(post /lobby/privacidade "{\"dmServidores\":false,\"pedidosDe\":\"ninguem\"}") == 200 && $(post /lobby/privacidade "{\"dmServidores\":false,\"pedidosDe\":\"talvez\"}") == 400 ]]'
post /lobby/servidores "{\"nome\":\"Privacidade CI\"}" > /dev/null
SP=$(jq ".id" /tmp/resposta)
CP=$(get /lobby/servidores/$SP | jq -r ".servidor.convite")
COOKIES="$JOGADOR_COOKIES"
post /login "{\"email\":\"tft9.ci@arena.test\",\"senha\":\"$SENHA\"}" > /dev/null
checar "pedido recusado quando a pessoa não aceita ninguém" '[[ $(post /lobby/amigos/$T1) == 403 ]]'
post /lobby/convites/$CP > /dev/null
checar "conversa de membro do servidor recusada pela privacidade" '[[ $(post /lobby/diretas/$T1) == 403 ]]'
COOKIES="$T1_COOKIES"
post /lobby/privacidade "{\"dmServidores\":true,\"pedidosDe\":\"servidores\"}" > /dev/null
COOKIES="$JOGADOR_COOKIES"
checar "com a permissão, membro do servidor abre conversa e pede amizade" '[[ $(post /lobby/diretas/$T1) == 200 && $(post /lobby/amigos/$T1) == 200 && $(jq -r ".status" /tmp/resposta) == "pendente" ]]'
post /lobby/amigos/$T1/remover > /dev/null
post /logout > /dev/null
COOKIES="$T1_COOKIES"
post /lobby/servidores/$SP/excluir > /dev/null
post /lobby/privacidade "{\"dmServidores\":true,\"pedidosDe\":\"todos\"}" > /dev/null
COOKIES="$ADMIN_COOKIES"
checar "admin concede Elite vitalício" '[[ $(post /elite/admin/conceder "{\"usuarioId\":$T1,\"dias\":1,\"vitalicio\":true}") == 200 && $(jq -r ".ate" /tmp/resposta) == 9999-* ]]'
COOKIES="$T1_COOKIES"
checar "com Elite: estilo do nome e efeito no perfil" '[[ $(post /lobby/perfil "{\"pronomes\":\"ele/dele\",\"estiloNome\":\"neon\",\"efeito\":\"neve\"}") == 200 && $(get /lobby/perfis/$T1 | jq -r ".perfil.efeito") == "neve" ]]'
checar "estilo do nome aparece nas mensagens" '[[ $(post /lobby/conversas/$DM2/mensagens "{\"texto\":\"oi\"}") == 200 && $(jq -r ".autor.estiloNome" /tmp/resposta) == "neon" ]]'
COOKIES="$ADMIN_COOKIES"
checar "admin tira o Elite vitalício" '[[ $(post /elite/admin/conceder "{\"usuarioId\":$T1,\"dias\":-1}") == 200 ]]'
COOKIES="$T1_COOKIES"
checar "sem o vitalício volta ao plano grátis (e o estilo some)" '[[ $(get /elite | jq ".elite") == false && $(post /lobby/conversas/$DM2/mensagens "{\"texto\":\"oi\"}") == 200 && $(jq ".autor.estiloNome" /tmp/resposta) == null ]]'
COOKIES="$ADMIN_COOKIES"
post /logout > /dev/null

rm -f "$COOKIES"
echo
if [[ $FALHAS -eq 0 ]]; then echo "Todos os testes passaram."; else echo "$FALHAS teste(s) falharam."; exit 1; fi
