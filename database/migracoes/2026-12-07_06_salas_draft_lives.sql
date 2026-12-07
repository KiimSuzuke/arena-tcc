-- ===========================================================================
-- ARENA — salas de Draft rápido (links por time, séries, Fearless/Ironman)
-- e detecção automática de lives. Idempotente.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.draft_salas (
    id UUID PRIMARY KEY,
    codigo_a CHAR(64) NOT NULL,
    codigo_b CHAR(64) NOT NULL,
    nome_a VARCHAR(40) NOT NULL,
    nome_b VARCHAR(40) NOT NULL,
    modo VARCHAR(8) NOT NULL CHECK (modo IN ('normal', 'fearless', 'ironman')),
    total_jogos SMALLINT NOT NULL CHECK (total_jogos BETWEEN 1 AND 5),
    segundos SMALLINT NOT NULL CHECK (segundos BETWEEN 10 AND 300),
    desativados TEXT[] NOT NULL DEFAULT '{}',
    estado JSONB NOT NULL,
    versao INTEGER NOT NULL DEFAULT 1,
    criado_por INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS draft_salas_atualizado_idx ON public.draft_salas (atualizado_em);

-- Lives: o servidor verifica sozinho se o canal está ao vivo.
ALTER TABLE public.transmissoes
    ADD COLUMN IF NOT EXISTS fixada BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS verificado_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ao_vivo_desde TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS titulo_live VARCHAR(200),
    ADD COLUMN IF NOT EXISTS video_live VARCHAR(20);

COMMIT;
