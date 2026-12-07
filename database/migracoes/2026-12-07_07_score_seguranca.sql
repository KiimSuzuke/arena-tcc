-- ===========================================================================
-- ARENA — Score dos jogadores (estatísticas completas), divisões e splits dos
-- campeonatos, proteção de login por conta e trilha de auditoria. Idempotente.
-- ===========================================================================
BEGIN;

-- Estatísticas opcionais por partida (o organizador preenche quando tiver).
ALTER TABLE public.arena_desempenhos
    ADD COLUMN IF NOT EXISTS dano INTEGER CHECK (dano IS NULL OR dano BETWEEN 0 AND 500000),
    ADD COLUMN IF NOT EXISTS farm INTEGER CHECK (farm IS NULL OR farm BETWEEN 0 AND 3000),
    ADD COLUMN IF NOT EXISTS visao INTEGER CHECK (visao IS NULL OR visao BETWEEN 0 AND 1000),
    ADD COLUMN IF NOT EXISTS objetivos INTEGER CHECK (objetivos IS NULL OR objetivos BETWEEN 0 AND 100);

-- Divisão (S, A, B, C, D) e split (ex.: 2026-1) de cada campeonato.
ALTER TABLE public.campeonatos
    ADD COLUMN IF NOT EXISTS divisao CHAR(1) CHECK (divisao IS NULL OR divisao IN ('S', 'A', 'B', 'C', 'D')),
    ADD COLUMN IF NOT EXISTS split VARCHAR(20);

-- ---------------------------------------------------------------------------
-- Nota de cada jogador em cada partida (0 a 100).
-- Cada dimensão vira um percentil comparado com quem jogou na MESMA ROTA:
--   Combate   40%  (KDA e participação em abates)
--   Vitória   20%  (série vencida; partida sem resultado não conta)
--   Dano      15%  Farm 10%  Visão 10%  Objetivos 5%
-- Dimensões sem dado não entram: os pesos são redistribuídos.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.arena_notas AS
WITH base AS (
    SELECT
        d.partida_id, d.usuario_id, d.equipe_id, d.campeao_id, d.lane,
        d.abates, d.mortes, d.assistencias, d.dano, d.farm, d.visao, d.objetivos,
        p.campeonato_id, c.split, c.divisao,
        COALESCE(p.inicio_em, c.inicio_em) AS data_partida,
        (d.abates + d.assistencias)::numeric / GREATEST(d.mortes, 1) AS kda,
        (d.abates + d.assistencias)::numeric
            / NULLIF(SUM(d.abates) OVER (PARTITION BY d.partida_id, d.equipe_id), 0) AS kp,
        CASE WHEN p.status = 'finalizada' AND p.vencedora_id IS NOT NULL
             THEN (p.vencedora_id = d.equipe_id)::int END AS venceu
    FROM public.arena_desempenhos d
    JOIN public.campeonato_partidas p ON p.id = d.partida_id
    JOIN public.campeonatos c ON c.id = p.campeonato_id
),
pct AS (
    SELECT b.*,
        CASE WHEN COUNT(*) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane ORDER BY kda) ELSE 0.5 END AS p_kda,
        CASE WHEN kp IS NULL THEN NULL
             WHEN COUNT(kp) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane, kp IS NULL ORDER BY kp) ELSE 0.5 END AS p_kp,
        CASE WHEN dano IS NULL THEN NULL
             WHEN COUNT(dano) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane, dano IS NULL ORDER BY dano) ELSE 0.5 END AS p_dano,
        CASE WHEN farm IS NULL THEN NULL
             WHEN COUNT(farm) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane, farm IS NULL ORDER BY farm) ELSE 0.5 END AS p_farm,
        CASE WHEN visao IS NULL THEN NULL
             WHEN COUNT(visao) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane, visao IS NULL ORDER BY visao) ELSE 0.5 END AS p_visao,
        CASE WHEN objetivos IS NULL THEN NULL
             WHEN COUNT(objetivos) OVER (PARTITION BY lane) > 1
             THEN percent_rank() OVER (PARTITION BY lane, objetivos IS NULL ORDER BY objetivos) ELSE 0.5 END AS p_objetivos
    FROM base b
),
dim AS (
    SELECT pct.*,
        (p_kda + COALESCE(p_kp, p_kda)) / 2 AS combate
    FROM pct
)
SELECT dim.*,
    ROUND((100 * (
        0.40 * combate
        + 0.20 * COALESCE(venceu, 0)
        + 0.15 * COALESCE(p_dano, 0)
        + 0.10 * COALESCE(p_farm, 0)
        + 0.10 * COALESCE(p_visao, 0)
        + 0.05 * COALESCE(p_objetivos, 0)
    ) / (
        0.40
        + CASE WHEN venceu IS NULL THEN 0 ELSE 0.20 END
        + CASE WHEN p_dano IS NULL THEN 0 ELSE 0.15 END
        + CASE WHEN p_farm IS NULL THEN 0 ELSE 0.10 END
        + CASE WHEN p_visao IS NULL THEN 0 ELSE 0.10 END
        + CASE WHEN p_objetivos IS NULL THEN 0 ELSE 0.05 END
    ))::numeric, 1) AS nota
FROM dim;

-- ---------------------------------------------------------------------------
-- Segurança: tentativas de login por conta (além do limite por IP) e
-- trilha de auditoria das ações administrativas.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tentativas_login (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    ip VARCHAR(64),
    sucesso BOOLEAN NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tentativas_login_email_idx
    ON public.tentativas_login (lower(email), criado_em DESC);

CREATE TABLE IF NOT EXISTS public.auditoria (
    id BIGSERIAL PRIMARY KEY,
    usuario_id INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    metodo VARCHAR(8) NOT NULL,
    rota VARCHAR(300) NOT NULL,
    status SMALLINT NOT NULL,
    ip VARCHAR(64),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auditoria_criado_idx ON public.auditoria (criado_em DESC);

COMMIT;
