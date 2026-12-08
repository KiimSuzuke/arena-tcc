-- ===========================================================================
-- ARENA — Teamfight Tactics.
--
-- Torneios de TFT usam a mesma tabela public.campeonatos (jogo =
-- 'Teamfight Tactics'); a inscrição é individual e as partidas acontecem em
-- lobbies de até 8 jogadores. Pontuação por colocação: 1º = 8 … 8º = 1.
-- Também guarda o conjunto (set) atual do TFT e as composições montadas
-- pelos jogadores no Montador.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.tft_inscricoes (
    campeonato_id INTEGER NOT NULL REFERENCES public.campeonatos (id) ON DELETE CASCADE,
    usuario_id    INTEGER NOT NULL REFERENCES public.usuarios (id),
    riot_id       VARCHAR(40) NOT NULL CHECK (length(btrim(riot_id)) BETWEEN 3 AND 40),
    criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campeonato_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS tft_inscricoes_usuario_idx ON public.tft_inscricoes (usuario_id);

CREATE TABLE IF NOT EXISTS public.tft_rodadas (
    id            SERIAL PRIMARY KEY,
    campeonato_id INTEGER NOT NULL REFERENCES public.campeonatos (id) ON DELETE CASCADE,
    numero        INTEGER NOT NULL CHECK (numero BETWEEN 1 AND 50),
    criada_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (campeonato_id, numero)
);

CREATE TABLE IF NOT EXISTS public.tft_lobbies (
    id        SERIAL PRIMARY KEY,
    rodada_id INTEGER NOT NULL REFERENCES public.tft_rodadas (id) ON DELETE CASCADE,
    numero    INTEGER NOT NULL CHECK (numero BETWEEN 1 AND 64),
    UNIQUE (rodada_id, numero)
);

-- Uma linha por jogador no lobby; a colocação entra quando o resultado é
-- registrado (1 a 8, sem repetir dentro do lobby).
CREATE TABLE IF NOT EXISTS public.tft_resultados (
    lobby_id   INTEGER NOT NULL REFERENCES public.tft_lobbies (id) ON DELETE CASCADE,
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    colocacao  SMALLINT CHECK (colocacao IS NULL OR colocacao BETWEEN 1 AND 8),
    PRIMARY KEY (lobby_id, usuario_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS tft_resultados_colocacao_unica
    ON public.tft_resultados (lobby_id, colocacao)
    WHERE colocacao IS NOT NULL;

CREATE INDEX IF NOT EXISTS tft_resultados_usuario_idx ON public.tft_resultados (usuario_id);

-- Conjunto atual (campeões, traços e itens) já processado, para não baixar
-- os ~25 MB da CommunityDragon a cada reinício.
CREATE TABLE IF NOT EXISTS public.tft_conjunto (
    chave         VARCHAR(20) PRIMARY KEY,
    mutador       VARCHAR(60) NOT NULL,
    dados         TEXT NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tft_composicoes (
    id            SERIAL PRIMARY KEY,
    usuario_id    INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    nome          VARCHAR(60) NOT NULL CHECK (length(btrim(nome)) BETWEEN 3 AND 60),
    mutador       VARCHAR(60) NOT NULL,
    unidades      JSONB NOT NULL CHECK (jsonb_typeof(unidades) = 'array'),
    observacoes   VARCHAR(1000),
    publica       BOOLEAN NOT NULL DEFAULT TRUE,
    criada_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tft_composicoes_usuario_idx ON public.tft_composicoes (usuario_id, atualizada_em DESC);
CREATE INDEX IF NOT EXISTS tft_composicoes_publicas_idx ON public.tft_composicoes (atualizada_em DESC) WHERE publica;

-- Pontos por colocação (1º = 8 … 8º = 1).
CREATE OR REPLACE FUNCTION public.tft_pontos(p_colocacao SMALLINT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$ SELECT CASE WHEN p_colocacao BETWEEN 1 AND 8 THEN 9 - p_colocacao ELSE 0 END $$;

COMMIT;
