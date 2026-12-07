-- ===========================================================================
-- ARENA — mata-mata (playoffs) e Draft conduzido pelos capitães.
-- Idempotente.
-- ===========================================================================
BEGIN;

-- Partidas da fase de grupos (pontos corridos) x mata-mata.
ALTER TABLE public.campeonato_partidas
    ADD COLUMN IF NOT EXISTS fase VARCHAR(8) NOT NULL DEFAULT 'grupos';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campeonato_partidas_fase_valida') THEN
        ALTER TABLE public.campeonato_partidas
            ADD CONSTRAINT campeonato_partidas_fase_valida CHECK (fase IN ('grupos', 'playoffs'));
    END IF;
END;
$$;

-- O Draft começou: avisa os jogadores escalados e os capitães das duas
-- equipes (são eles que fazem os bans e picks de cada lado).
CREATE OR REPLACE FUNCTION public.arena_tg_drafts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status = 'em_andamento' AND OLD.status = 'preparando' THEN
        PERFORM public.arena_notificar(
            x.usuario_id, 'draft',
            'O Draft começou',
            'Bans e picks estão abertos. Cada ação tem ' || NEW.segundos_por_acao || ' segundos.',
            '/drafts/' || NEW.id)
        FROM (
            SELECT j.usuario_id
            FROM public.draft_jogadores j
            WHERE j.draft_id = NEW.id AND j.usuario_id IS NOT NULL
            UNION
            SELECT e.capitao_id
            FROM public.partida_jogos pj
            JOIN public.equipes e ON e.id IN (pj.equipe_azul_id, pj.equipe_vermelha_id)
            WHERE pj.id = NEW.jogo_id
        ) x;
    END IF;

    RETURN NEW;
END;
$$;

COMMIT;
