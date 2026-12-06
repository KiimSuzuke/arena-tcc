-- ============================================================================
-- ARENA — Esquema base (2026-12-06_00)
--
-- Cria do zero, num banco vazio, todas as tabelas que o backend usa até a
-- migração 2026-12-06_01. Foi escrito a partir das consultas do código, para
-- permitir publicar o ARENA num PostgreSQL novo (ex.: Neon).
--
-- Num banco que já existe (o banco local do projeto), este script não altera
-- nada: todas as tabelas usam IF NOT EXISTS e a função da página inicial só é
-- criada se ainda não existir.
--
-- Ordem: este arquivo, depois 2026-12-06_01_campeoes_draft_gestao.sql.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid() em scripts manuais

CREATE TABLE IF NOT EXISTS public.usuarios (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(80) NOT NULL,
    email VARCHAR(254) NOT NULL,
    senha_hash TEXT NOT NULL,
    foto_png BYTEA,
    primeiro_nome VARCHAR(80) NOT NULL DEFAULT '',
    sobrenome VARCHAR(80) NOT NULL DEFAULT '',
    telefone VARCHAR(30) NOT NULL DEFAULT '',
    discord VARCHAR(60) NOT NULL DEFAULT '',
    bio VARCHAR(500) NOT NULL DEFAULT '',
    riot_id VARCHAR(100) NOT NULL DEFAULT '',
    desativado BOOLEAN NOT NULL DEFAULT FALSE,
    versao_sessao INTEGER NOT NULL DEFAULT 1,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT usuarios_email_unico UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS public.equipes (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(80) NOT NULL,
    sigla VARCHAR(5) NOT NULL,
    capitao_id INTEGER NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT equipes_nome_unico UNIQUE (nome),
    CONSTRAINT equipes_capitao_fk FOREIGN KEY (capitao_id) REFERENCES public.usuarios (id)
);

CREATE TABLE IF NOT EXISTS public.equipe_integrantes (
    equipe_id INTEGER NOT NULL REFERENCES public.equipes (id),
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    entrou_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (equipe_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS public.equipe_candidaturas (
    equipe_id INTEGER NOT NULL REFERENCES public.equipes (id),
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    status VARCHAR(10) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'aceita', 'recusada')),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    respondido_em TIMESTAMPTZ,
    PRIMARY KEY (equipe_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS public.chaves_capitao (
    id SERIAL PRIMARY KEY,
    equipe_id INTEGER NOT NULL REFERENCES public.equipes (id),
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    codigo_hash CHAR(64) NOT NULL UNIQUE,
    expira_em TIMESTAMPTZ NOT NULL,
    utilizado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.campeonatos (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(50) NOT NULL,
    jogo VARCHAR(50) NOT NULL DEFAULT 'League of Legends',
    status VARCHAR(40) NOT NULL DEFAULT 'Inscrições abertas',
    equipes_inscritas INTEGER NOT NULL DEFAULT 0 CHECK (equipes_inscritas >= 0),
    limite_equipes INTEGER NOT NULL CHECK (limite_equipes > 0),
    descricao TEXT,
    formato VARCHAR(120),
    inicio_em TIMESTAMPTZ,
    premiacao TEXT,
    regulamento TEXT
);

CREATE TABLE IF NOT EXISTS public.campeonato_organizadores (
    campeonato_id INTEGER NOT NULL REFERENCES public.campeonatos (id),
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    PRIMARY KEY (campeonato_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS public.campeonato_inscricoes (
    protocolo UUID PRIMARY KEY,
    campeonato_id INTEGER NOT NULL REFERENCES public.campeonatos (id),
    equipe_id INTEGER NOT NULL REFERENCES public.equipes (id),
    inscrito_por INTEGER NOT NULL REFERENCES public.usuarios (id),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT campeonato_inscricoes_equipe_unica UNIQUE (campeonato_id, equipe_id)
);

CREATE TABLE IF NOT EXISTS public.campeonato_partidas (
    id SERIAL PRIMARY KEY,
    campeonato_id INTEGER NOT NULL REFERENCES public.campeonatos (id),
    rodada INTEGER NOT NULL CHECK (rodada > 0),
    equipe_a_id INTEGER NOT NULL REFERENCES public.equipes (id),
    equipe_b_id INTEGER NOT NULL REFERENCES public.equipes (id),
    inicio_em TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'agendada'
        CHECK (status IN ('agendada', 'finalizada')),
    vencedora_id INTEGER REFERENCES public.equipes (id),
    CHECK (equipe_a_id <> equipe_b_id),
    CHECK (vencedora_id IS NULL OR vencedora_id IN (equipe_a_id, equipe_b_id))
);

-- O mesmo par de equipes só se enfrenta uma vez por rodada.
CREATE UNIQUE INDEX IF NOT EXISTS campeonato_partidas_confronto_unico
    ON public.campeonato_partidas (
        campeonato_id, rodada,
        LEAST(equipe_a_id, equipe_b_id), GREATEST(equipe_a_id, equipe_b_id)
    );

CREATE TABLE IF NOT EXISTS public.arena_desempenhos (
    partida_id INTEGER NOT NULL REFERENCES public.campeonato_partidas (id),
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    equipe_id INTEGER NOT NULL REFERENCES public.equipes (id),
    campeao_id VARCHAR(80) NOT NULL,
    lane VARCHAR(3) NOT NULL CHECK (lane IN ('TOP', 'JGL', 'MID', 'AD', 'SUP')),
    abates INTEGER NOT NULL CHECK (abates BETWEEN 0 AND 1000),
    mortes INTEGER NOT NULL CHECK (mortes BETWEEN 0 AND 1000),
    assistencias INTEGER NOT NULL CHECK (assistencias BETWEEN 0 AND 1000),
    versao INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (partida_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS public.mensagens_contato (
    protocolo UUID PRIMARY KEY,
    nome VARCHAR(80) NOT NULL,
    email VARCHAR(254) NOT NULL,
    assunto VARCHAR(120) NOT NULL,
    mensagem VARCHAR(3000) NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Resumo da página inicial (InicioEndpoints -> InicioAoVivo.jsx).
-- Só é criado se o banco ainda não tiver a sua própria versão.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'arena_inicio_resumo'
    ) THEN
        EXECUTE $funcao$
        CREATE FUNCTION public.arena_inicio_resumo()
        RETURNS jsonb
        LANGUAGE sql
        STABLE
        AS $corpo$
            WITH temporada AS (
                -- Campeonato em destaque: o mais recente com partidas finalizadas.
                SELECT c.id, c.nome
                FROM public.campeonatos c
                WHERE EXISTS (
                    SELECT 1 FROM public.campeonato_partidas p
                    WHERE p.campeonato_id = c.id AND p.status = 'finalizada'
                )
                ORDER BY (c.status = 'Em andamento') DESC, c.id DESC
                LIMIT 1
            ),
            jogadores AS (
                SELECT
                    u.id AS usuario_id,
                    u.nome,
                    e.nome AS equipe,
                    COUNT(*) AS games,
                    COUNT(*) FILTER (WHERE p.vencedora_id = d.equipe_id) AS vitorias,
                    (SUM(d.abates) + SUM(d.assistencias))::numeric
                        / GREATEST(SUM(d.mortes), 1) AS kda,
                    MODE() WITHIN GROUP (ORDER BY d.campeao_id) AS campeao_id,
                    MODE() WITHIN GROUP (ORDER BY d.lane) AS lane
                FROM public.arena_desempenhos d
                JOIN public.campeonato_partidas p ON p.id = d.partida_id
                JOIN temporada t ON t.id = p.campeonato_id
                JOIN public.usuarios u ON u.id = d.usuario_id AND NOT u.desativado
                JOIN public.equipes e ON e.id = d.equipe_id
                GROUP BY u.id, u.nome, e.nome
            )
            SELECT jsonb_build_object(
                'numeros', jsonb_build_object(
                    'jogadores', (SELECT COUNT(*) FROM public.usuarios WHERE NOT desativado),
                    'partidas', (SELECT COUNT(*) FROM public.campeonato_partidas WHERE status = 'finalizada'),
                    'times', (SELECT COUNT(*) FROM public.equipes),
                    'divisoes', (SELECT COUNT(*) FROM public.campeonatos WHERE status <> 'Encerrado'),
                    'temporadas', (SELECT COUNT(*) FROM public.campeonatos WHERE status = 'Encerrado')
                ),
                'temporada', (SELECT nome FROM temporada),
                'destaques', COALESCE((
                    SELECT jsonb_agg(item ORDER BY (item->>'posicao')::int)
                    FROM (
                        SELECT jsonb_build_object(
                            'posicao', ROW_NUMBER() OVER (ORDER BY kda DESC, games DESC, nome),
                            'usuarioId', usuario_id,
                            'nome', nome,
                            'equipe', equipe,
                            'campeaoId', campeao_id,
                            'lane', lane,
                            'games', games,
                            'winRate', ROUND(vitorias * 100.0 / games, 2),
                            'kda', ROUND(kda, 2)
                        ) AS item
                        FROM jogadores
                        ORDER BY kda DESC, games DESC, nome
                        LIMIT 5
                    ) AS top
                ), '[]'::jsonb)
            )
        $corpo$
        $funcao$;
    END IF;
END $$;

COMMIT;
