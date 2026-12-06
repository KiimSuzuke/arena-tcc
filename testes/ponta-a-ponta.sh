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

rm -f "$COOKIES"
echo
if [[ $FALHAS -eq 0 ]]; then echo "Todos os testes passaram."; else echo "$FALHAS teste(s) falharam."; exit 1; fi
