-- ============================================================================
-- ARENA — Dados de demonstração
--
-- Cria a função public.arena_criar_demonstracao(senha_hash). O backend a chama
-- uma única vez, num banco sem campeonatos, quando Arena:DadosDemonstracao é
-- true. Os campeões vêm do catálogo já sincronizado com o Data Dragon.
--
-- Contas de demonstração usam e-mails @arena.invalid e uma senha impossível:
-- servem só para preencher times, partidas e estatísticas.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.arena_criar_demonstracao(senha TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $funcao$
DECLARE
    apelidos TEXT[] := ARRAY[
        'Kaio Thunder', 'Vini Shadow', 'Lari Nova', 'Duda Arrow', 'Theo Guardião',
        'Bia Phoenix', 'Rafa Ember', 'Juh Blaze', 'Nando Flare', 'Lu Cinzas',
        'Pedro Storm', 'Ana Gale', 'Caio Bolt', 'Mari Tide', 'Gabi Escudo',
        'Leo Viper', 'Nina Fang', 'Tomás Veneno', 'Sofi Noir', 'Igor Abismo'
    ];
    times TEXT[][] := ARRAY[
        ARRAY['Lobos de Aço', 'LOB'],
        ARRAY['Fênix Rubra', 'FNX'],
        ARRAY['Tempestade Azul', 'TMP'],
        ARRAY['Serpentes Noturnas', 'SRP']
    ];
    posicoes TEXT[] := ARRAY['TOP', 'JGL', 'MID', 'AD', 'SUP'];
    -- Sequência do formato competitivo padrão (DraftRegras.cs).
    seq_tipo TEXT[] := ARRAY['BAN','BAN','BAN','BAN','BAN','BAN','PICK','PICK','PICK','PICK','PICK','PICK','BAN','BAN','BAN','BAN','PICK','PICK','PICK','PICK'];
    seq_lado TEXT[] := ARRAY['AZUL','VERMELHO','AZUL','VERMELHO','AZUL','VERMELHO','AZUL','VERMELHO','VERMELHO','AZUL','AZUL','VERMELHO','VERMELHO','AZUL','VERMELHO','AZUL','VERMELHO','AZUL','AZUL','VERMELHO'];
    -- Ordem em que cada lado preenche as rotas nos seus cinco picks.
    rotas_azul TEXT[] := ARRAY['MID', 'JGL', 'AD', 'SUP', 'TOP'];
    rotas_vermelho TEXT[] := ARRAY['JGL', 'MID', 'TOP', 'AD', 'SUP'];
    -- Confrontos (índices dos times): rodada, A, B, vencedor (0 = agendada).
    confrontos INT[][] := ARRAY[
        ARRAY[1, 1, 4, 1], ARRAY[1, 2, 3, 2],
        ARRAY[2, 1, 3, 3], ARRAY[2, 4, 2, 2],
        ARRAY[3, 1, 2, 0], ARRAY[3, 3, 4, 0]
    ];
    usuarios INT[] := '{}';
    equipes INT[] := '{}';
    campeonato INT;
    partida INT;
    jogo INT;
    draft INT;
    admin INT;
    i INT;
    j INT;
    k INT;
    pick_azul INT;
    pick_vermelho INT;
    rota TEXT;
    lado TEXT;
    campeao TEXT;
    jogador INT;
    equipe_lado INT;
    venceu BOOLEAN;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.lol_campeoes WHERE ativo) THEN
        RAISE EXCEPTION 'Catálogo de campeões vazio: sincronize antes da demonstração.';
    END IF;

    SELECT id INTO admin FROM public.usuarios WHERE administrador ORDER BY id LIMIT 1;

    FOR i IN 1..20 LOOP
        INSERT INTO public.usuarios (nome, email, senha_hash, bio, riot_id)
        VALUES (
            apelidos[i],
            format('demo-%s@arena.invalid', lpad(i::text, 2, '0')),
            senha,
            'Conta de demonstração do ARENA.',
            replace(apelidos[i], ' ', '') || '#BR1'
        )
        RETURNING id INTO jogador;

        usuarios := usuarios || jogador;
    END LOOP;

    FOR i IN 1..4 LOOP
        INSERT INTO public.equipes (nome, sigla, capitao_id)
        VALUES (times[i][1], times[i][2], usuarios[(i - 1) * 5 + 1])
        RETURNING id INTO k;

        equipes := equipes || k;

        FOR j IN 1..5 LOOP
            INSERT INTO public.equipe_integrantes (equipe_id, usuario_id, posicao)
            VALUES (k, usuarios[(i - 1) * 5 + j], posicoes[j]);
        END LOOP;
    END LOOP;

    INSERT INTO public.campeonatos (
        nome, jogo, status, equipes_inscritas, limite_equipes,
        descricao, formato, inicio_em, premiacao, regulamento
    )
    VALUES (
        'Copa ARENA — Demonstração',
        'League of Legends',
        'Em andamento',
        4,
        8,
        'Campeonato de exemplo criado automaticamente para apresentar o ARENA: times, confrontos, Drafts, resultados e estatísticas.',
        'Pontos corridos · MD1 · Draft competitivo',
        NOW() - INTERVAL '14 days',
        'Troféu simbólico e destaque na página inicial.',
        'Partidas MD1 com Draft no formato de torneio (bans 3-3, picks, bans 2-2, picks). Vitória vale 3 pontos.'
    )
    RETURNING id INTO campeonato;

    IF admin IS NOT NULL THEN
        INSERT INTO public.campeonato_organizadores (campeonato_id, usuario_id)
        VALUES (campeonato, admin);
    END IF;

    FOR i IN 1..4 LOOP
        INSERT INTO public.campeonato_inscricoes (protocolo, campeonato_id, equipe_id, inscrito_por)
        VALUES (gen_random_uuid(), campeonato, equipes[i], usuarios[(i - 1) * 5 + 1]);
    END LOOP;

    FOR i IN 1..array_length(confrontos, 1) LOOP
        INSERT INTO public.campeonato_partidas (
            campeonato_id, rodada, equipe_a_id, equipe_b_id, inicio_em, status, formato_serie
        )
        VALUES (
            campeonato,
            confrontos[i][1],
            equipes[confrontos[i][2]],
            equipes[confrontos[i][3]],
            NOW() + make_interval(days => (confrontos[i][1] - 3) * 7, hours => 20 + (i % 2)),
            'agendada',
            'MD1'
        )
        RETURNING id INTO partida;

        INSERT INTO public.partida_jogos (partida_id, numero, equipe_azul_id, equipe_vermelha_id)
        VALUES (partida, 1, equipes[confrontos[i][2]], equipes[confrontos[i][3]])
        RETURNING id INTO jogo;

        INSERT INTO public.drafts (jogo_id, formato, segundos_por_acao, criado_por, status)
        VALUES (jogo, 'torneio_padrao', 30, COALESCE(admin, usuarios[1]), 'preparando')
        RETURNING id INTO draft;

        INSERT INTO public.draft_jogadores (draft_id, lado, posicao, usuario_id)
        SELECT draft, l.lado, p.posicao, ei.usuario_id
        FROM (VALUES ('AZUL', equipes[confrontos[i][2]]), ('VERMELHO', equipes[confrontos[i][3]])) AS l (lado, equipe)
        CROSS JOIN unnest(posicoes) AS p (posicao)
        LEFT JOIN public.equipe_integrantes ei
            ON ei.equipe_id = l.equipe AND ei.posicao = p.posicao;

        -- Rodada 3 fica agendada, com o Draft pronto para ser feito ao vivo.
        CONTINUE WHEN confrontos[i][4] = 0;

        pick_azul := 0;
        pick_vermelho := 0;

        FOR k IN 1..20 LOOP
            lado := seq_lado[k];

            IF seq_tipo[k] = 'PICK' THEN
                IF lado = 'AZUL' THEN
                    pick_azul := pick_azul + 1;
                    rota := rotas_azul[pick_azul];
                ELSE
                    pick_vermelho := pick_vermelho + 1;
                    rota := rotas_vermelho[pick_vermelho];
                END IF;

                -- Prefere campeões jogados naquela rota; senão, qualquer livre.
                SELECT c.id INTO campeao
                FROM public.lol_campeoes c
                WHERE c.ativo
                  AND NOT EXISTS (
                      SELECT 1 FROM public.draft_acoes a
                      WHERE a.draft_id = draft AND a.campeao_id = c.id
                  )
                ORDER BY
                    EXISTS (
                        SELECT 1 FROM public.lol_campeao_posicoes p
                        WHERE p.campeao_id = c.id AND p.posicao = rota
                    ) DESC,
                    md5(c.id || partida::text || k::text)
                LIMIT 1;
            ELSE
                rota := NULL;

                SELECT c.id INTO campeao
                FROM public.lol_campeoes c
                WHERE c.ativo
                  AND NOT EXISTS (
                      SELECT 1 FROM public.draft_acoes a
                      WHERE a.draft_id = draft AND a.campeao_id = c.id
                  )
                ORDER BY md5('ban' || c.id || partida::text || k::text)
                LIMIT 1;
            END IF;

            INSERT INTO public.draft_acoes (
                draft_id, ordem, tipo, lado, campeao_id, posicao, realizado_por, realizado_em
            )
            VALUES (
                draft, k, seq_tipo[k], lado, campeao, rota, admin,
                NOW() + make_interval(days => (confrontos[i][1] - 3) * 7, hours => 20, secs => k * 25)
            );
        END LOOP;

        UPDATE public.drafts
        SET status = 'concluido',
            acao_atual = 21,
            iniciado_em = NOW() + make_interval(days => (confrontos[i][1] - 3) * 7, hours => 20),
            concluido_em = NOW() + make_interval(days => (confrontos[i][1] - 3) * 7, hours => 20, mins => 9)
        WHERE id = draft;

        UPDATE public.partida_jogos
        SET status = 'finalizado', vencedora_id = equipes[confrontos[i][4]]
        WHERE id = jogo;

        UPDATE public.campeonato_partidas
        SET status = 'finalizada', vencedora_id = equipes[confrontos[i][4]]
        WHERE id = partida;

        -- Estatísticas coerentes com o resultado: quem venceu tem K/D/A melhor.
        FOR k IN 1..20 LOOP
            CONTINUE WHEN seq_tipo[k] <> 'PICK';

            SELECT a.campeao_id, a.posicao, dj.usuario_id
            INTO campeao, rota, jogador
            FROM public.draft_acoes a
            JOIN public.draft_jogadores dj
                ON dj.draft_id = a.draft_id AND dj.lado = a.lado AND dj.posicao = a.posicao
            WHERE a.draft_id = draft AND a.ordem = k;

            equipe_lado := CASE WHEN seq_lado[k] = 'AZUL'
                THEN equipes[confrontos[i][2]] ELSE equipes[confrontos[i][3]] END;
            venceu := equipe_lado = equipes[confrontos[i][4]];

            INSERT INTO public.arena_desempenhos (
                partida_id, usuario_id, equipe_id, campeao_id, lane, abates, mortes, assistencias
            )
            VALUES (
                partida, jogador, equipe_lado, campeao, rota,
                CASE WHEN rota = 'SUP' THEN 0 ELSE 1 END
                    + abs(hashtext(campeao || 'k')) % (CASE WHEN venceu THEN 9 ELSE 5 END),
                CASE WHEN venceu THEN 1 ELSE 3 END + abs(hashtext(campeao || 'd')) % 4,
                CASE WHEN venceu THEN 6 ELSE 2 END
                    + abs(hashtext(campeao || 'a')) % (CASE WHEN rota IN ('SUP', 'JGL') THEN 12 ELSE 7 END)
            );
        END LOOP;
    END LOOP;
END;
$funcao$;
