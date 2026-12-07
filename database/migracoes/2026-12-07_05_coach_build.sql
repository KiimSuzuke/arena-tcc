-- ===========================================================================
-- ARENA — Coach: skin em uso, runas, itens, feitiços e ordem de habilidades
-- (no campeão do coach e em cada guia de confronto). Idempotente.
-- ===========================================================================
BEGIN;

ALTER TABLE public.coach_campeoes
    ADD COLUMN IF NOT EXISTS skin_num SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS runas JSONB,
    ADD COLUMN IF NOT EXISTS itens JSONB,
    ADD COLUMN IF NOT EXISTS feiticos JSONB,
    ADD COLUMN IF NOT EXISTS habilidades VARCHAR(20) NOT NULL DEFAULT '';

ALTER TABLE public.coach_guias
    ADD COLUMN IF NOT EXISTS runas JSONB,
    ADD COLUMN IF NOT EXISTS itens JSONB,
    ADD COLUMN IF NOT EXISTS feiticos JSONB,
    ADD COLUMN IF NOT EXISTS habilidades VARCHAR(20) NOT NULL DEFAULT '';

-- Skin escolhida pelo coach: Katarina Rainha de Batalha (num 29 no Data Dragon).
UPDATE public.coach_campeoes SET skin_num = 29 WHERE campeao_id = 'Katarina' AND skin_num = 0;

COMMIT;
