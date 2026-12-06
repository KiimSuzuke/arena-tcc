-- ============================================================================
-- ARENA — Migração 2026-12-06_01
-- Campeões (League of Legends), séries MD1/MD3/MD5, Draft 5v5, gestão de
-- equipes/campeonatos, administração e recuperação de senha.
--
-- Regras desta migração:
--   * Apenas ADICIONA tabelas, colunas e índices. Nada é apagado.
--   * Pode ser executada mais de uma vez (IF NOT EXISTS em tudo).
--   * Roda dentro de uma transação: se algo falhar, nada é aplicado.
--
-- Antes de executar: faça um backup do banco (pg_dump) e confira se o esquema
-- base do ARENA (usuarios, equipes, campeonatos, campeonato_partidas...) existe.
--
-- Como executar (exemplo):
--   psql -h localhost -U SEU_USUARIO -d SEU_BANCO -v ON_ERROR_STOP=1 -f 2026-12-06_01_campeoes_draft_gestao.sql
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Usuários: papel de administrador da plataforma
-- ---------------------------------------------------------------------------
ALTER TABLE public.usuarios
    ADD COLUMN IF NOT EXISTS administrador BOOLEAN NOT NULL DEFAULT FALSE;

-- O primeiro administrador é definido manualmente, por exemplo:
--   UPDATE public.usuarios SET administrador = TRUE WHERE email = 'voce@exemplo.com';

-- ---------------------------------------------------------------------------
-- 2. Equipes: posição de cada integrante no elenco
--    Códigos iguais aos já usados em arena_desempenhos.lane.
-- ---------------------------------------------------------------------------
ALTER TABLE public.equipe_integrantes
    ADD COLUMN IF NOT EXISTS posicao VARCHAR(3);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'equipe_integrantes_posicao_valida'
    ) THEN
        ALTER TABLE public.equipe_integrantes
            ADD CONSTRAINT equipe_integrantes_posicao_valida
            CHECK (posicao IS NULL OR posicao IN ('TOP', 'JGL', 'MID', 'AD', 'SUP'));
    END IF;
END $$;

-- Uma posição titular por equipe.
CREATE UNIQUE INDEX IF NOT EXISTS equipe_integrantes_posicao_unica
    ON public.equipe_integrantes (equipe_id, posicao)
    WHERE posicao IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Partidas: formato da série (melhor de 1, 3 ou 5)
-- ---------------------------------------------------------------------------
ALTER TABLE public.campeonato_partidas
    ADD COLUMN IF NOT EXISTS formato_serie VARCHAR(3) NOT NULL DEFAULT 'MD1';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'campeonato_partidas_formato_valido'
    ) THEN
        ALTER TABLE public.campeonato_partidas
            ADD CONSTRAINT campeonato_partidas_formato_valido
            CHECK (formato_serie IN ('MD1', 'MD3', 'MD5'));
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Catálogo de campeões (sincronizado com o Riot Data Dragon pelo backend)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lol_catalogo (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    versao VARCHAR(20) NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lol_campeoes (
    id VARCHAR(40) PRIMARY KEY,              -- id do Data Dragon, ex.: 'MonkeyKing'
    chave INTEGER NOT NULL UNIQUE,           -- chave numérica do Data Dragon, ex.: 62
    nome VARCHAR(80) NOT NULL,
    titulo VARCHAR(120) NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',       -- classes: Fighter, Mage, Tank...
    imagem VARCHAR(120) NOT NULL,            -- nome do arquivo, ex.: 'MonkeyKing.png'
    versao VARCHAR(20) NOT NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Posições jogáveis de cada campeão. Um campeão pode ter várias posições.
-- origem 'automatica' = taxa de jogo por posição obtida de fonte pública;
-- origem 'manual' = definida por um administrador (tem prioridade).
CREATE TABLE IF NOT EXISTS public.lol_campeao_posicoes (
    campeao_id VARCHAR(40) NOT NULL
        REFERENCES public.lol_campeoes (id),
    posicao VARCHAR(3) NOT NULL
        CHECK (posicao IN ('TOP', 'JGL', 'MID', 'AD', 'SUP')),
    origem VARCHAR(10) NOT NULL
        CHECK (origem IN ('automatica', 'manual')),
    taxa NUMERIC(7, 4),
    PRIMARY KEY (campeao_id, posicao)
);

CREATE TABLE IF NOT EXISTS public.usuario_campeoes_favoritos (
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    campeao_id VARCHAR(40) NOT NULL REFERENCES public.lol_campeoes (id),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (usuario_id, campeao_id)
);

-- ---------------------------------------------------------------------------
-- 5. Jogos de cada série (um registro por jogo de uma MD1/MD3/MD5)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partida_jogos (
    id SERIAL PRIMARY KEY,
    partida_id INTEGER NOT NULL REFERENCES public.campeonato_partidas (id),
    numero SMALLINT NOT NULL CHECK (numero BETWEEN 1 AND 5),
    equipe_azul_id INTEGER NOT NULL REFERENCES public.equipes (id),
    equipe_vermelha_id INTEGER NOT NULL REFERENCES public.equipes (id),
    vencedora_id INTEGER REFERENCES public.equipes (id),
    status VARCHAR(12) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'finalizado')),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT partida_jogos_numero_unico UNIQUE (partida_id, numero),
    CONSTRAINT partida_jogos_lados_diferentes
        CHECK (equipe_azul_id <> equipe_vermelha_id),
    CONSTRAINT partida_jogos_vencedora_valida
        CHECK (
            vencedora_id IS NULL
            OR vencedora_id IN (equipe_azul_id, equipe_vermelha_id)
        ),
    CONSTRAINT partida_jogos_status_coerente
        CHECK ((status = 'finalizado') = (vencedora_id IS NOT NULL))
);

-- ---------------------------------------------------------------------------
-- 6. Draft 5v5 (um Draft por jogo da série)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.drafts (
    id SERIAL PRIMARY KEY,
    jogo_id INTEGER NOT NULL UNIQUE REFERENCES public.partida_jogos (id),
    formato VARCHAR(30) NOT NULL DEFAULT 'torneio_padrao',
    segundos_por_acao SMALLINT NOT NULL DEFAULT 30
        CHECK (segundos_por_acao BETWEEN 10 AND 300),
    status VARCHAR(12) NOT NULL DEFAULT 'preparando'
        CHECK (status IN ('preparando', 'em_andamento', 'pausado', 'concluido')),
    acao_atual SMALLINT NOT NULL DEFAULT 1 CHECK (acao_atual BETWEEN 1 AND 21),
    prazo_em TIMESTAMPTZ,
    motivo_pausa VARCHAR(200),
    versao INTEGER NOT NULL DEFAULT 1,
    criado_por INTEGER NOT NULL REFERENCES public.usuarios (id),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    iniciado_em TIMESTAMPTZ,
    concluido_em TIMESTAMPTZ
);

-- Jogadores escalados em cada posição de cada lado.
CREATE TABLE IF NOT EXISTS public.draft_jogadores (
    draft_id INTEGER NOT NULL REFERENCES public.drafts (id),
    lado VARCHAR(8) NOT NULL CHECK (lado IN ('AZUL', 'VERMELHO')),
    posicao VARCHAR(3) NOT NULL
        CHECK (posicao IN ('TOP', 'JGL', 'MID', 'AD', 'SUP')),
    usuario_id INTEGER REFERENCES public.usuarios (id),
    PRIMARY KEY (draft_id, lado, posicao)
);

CREATE UNIQUE INDEX IF NOT EXISTS draft_jogadores_usuario_unico
    ON public.draft_jogadores (draft_id, usuario_id)
    WHERE usuario_id IS NOT NULL;

-- Cada ban/pick realizado, na ordem da sequência do formato.
CREATE TABLE IF NOT EXISTS public.draft_acoes (
    draft_id INTEGER NOT NULL REFERENCES public.drafts (id),
    ordem SMALLINT NOT NULL CHECK (ordem BETWEEN 1 AND 20),
    tipo VARCHAR(4) NOT NULL CHECK (tipo IN ('BAN', 'PICK')),
    lado VARCHAR(8) NOT NULL CHECK (lado IN ('AZUL', 'VERMELHO')),
    campeao_id VARCHAR(40) REFERENCES public.lol_campeoes (id),
    posicao VARCHAR(3)
        CHECK (posicao IS NULL OR posicao IN ('TOP', 'JGL', 'MID', 'AD', 'SUP')),
    expirou BOOLEAN NOT NULL DEFAULT FALSE,
    realizado_por INTEGER REFERENCES public.usuarios (id),
    realizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (draft_id, ordem),
    -- Pick sempre tem campeão e posição; ban não tem posição e só fica
    -- sem campeão quando o tempo expira.
    CONSTRAINT draft_acoes_coerente CHECK (
        (tipo = 'PICK' AND campeao_id IS NOT NULL AND posicao IS NOT NULL AND NOT expirou)
        OR
        (tipo = 'BAN' AND posicao IS NULL AND (campeao_id IS NOT NULL OR expirou))
    )
);

-- O mesmo campeão não pode aparecer duas vezes no Draft (ban ou pick).
CREATE UNIQUE INDEX IF NOT EXISTS draft_acoes_campeao_unico
    ON public.draft_acoes (draft_id, campeao_id)
    WHERE campeao_id IS NOT NULL;

-- Cada posição recebe um único pick por lado.
CREATE UNIQUE INDEX IF NOT EXISTS draft_acoes_posicao_unica
    ON public.draft_acoes (draft_id, lado, posicao)
    WHERE posicao IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Recuperação de senha (somente o hash do token é guardado)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recuperacoes_senha (
    id SERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id),
    token_hash CHAR(64) NOT NULL UNIQUE,
    expira_em TIMESTAMPTZ NOT NULL,
    utilizado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 8. Índices de apoio às consultas novas
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS campeonato_partidas_campeonato_idx
    ON public.campeonato_partidas (campeonato_id);

CREATE INDEX IF NOT EXISTS arena_desempenhos_usuario_idx
    ON public.arena_desempenhos (usuario_id);

CREATE INDEX IF NOT EXISTS partida_jogos_partida_idx
    ON public.partida_jogos (partida_id);

COMMIT;
