-- ===========================================================================
-- ARENA — Divisão (S, A, B, C, D) definida direto na equipe.
-- Quando vazia, vale a divisão do último campeonato em que a equipe jogou.
-- ===========================================================================
BEGIN;

ALTER TABLE public.equipes ADD COLUMN IF NOT EXISTS divisao CHAR(1);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipes_divisao_valida') THEN
        ALTER TABLE public.equipes
            ADD CONSTRAINT equipes_divisao_valida CHECK (divisao IN ('S', 'A', 'B', 'C', 'D'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS equipes_divisao_idx ON public.equipes (divisao) WHERE divisao IS NOT NULL;

COMMIT;
