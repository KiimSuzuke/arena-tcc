-- ===========================================================================
-- ARENA — Desempenho e higiene do banco. Idempotente.
--   * índices nas chaves estrangeiras usadas em junções e exclusões;
--   * e-mail único sem diferenciar maiúsculas (quando não houver duplicados);
--   * normalização de texto (sem acentos) e índices para a busca global;
--   * limpeza automática de dados temporários (função arena_manutencao).
-- ===========================================================================
BEGIN;

-- ---------------------------------------------------------------------------
-- Índices em chaves estrangeiras (junções, filtros e ON DELETE ficam rápidos).
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS arena_desempenhos_equipe_idx       ON public.arena_desempenhos (equipe_id);
CREATE INDEX IF NOT EXISTS auditoria_usuario_idx              ON public.auditoria (usuario_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS blog_posts_autor_idx               ON public.blog_posts (autor_id);
CREATE INDEX IF NOT EXISTS campeonato_inscricoes_equipe_idx   ON public.campeonato_inscricoes (equipe_id);
CREATE INDEX IF NOT EXISTS campeonato_organizadores_usuario_idx ON public.campeonato_organizadores (usuario_id);
CREATE INDEX IF NOT EXISTS campeonato_partidas_equipe_a_idx   ON public.campeonato_partidas (equipe_a_id);
CREATE INDEX IF NOT EXISTS campeonato_partidas_equipe_b_idx   ON public.campeonato_partidas (equipe_b_id);
CREATE INDEX IF NOT EXISTS chaves_capitao_equipe_idx          ON public.chaves_capitao (equipe_id);
CREATE INDEX IF NOT EXISTS chaves_capitao_usuario_idx         ON public.chaves_capitao (usuario_id);
CREATE INDEX IF NOT EXISTS coach_agendamentos_servico_idx     ON public.coach_agendamentos (servico_id);
CREATE INDEX IF NOT EXISTS draft_jogadores_usuario_idx        ON public.draft_jogadores (usuario_id);
CREATE INDEX IF NOT EXISTS drafts_criado_por_idx              ON public.drafts (criado_por);
CREATE INDEX IF NOT EXISTS equipe_candidaturas_usuario_idx    ON public.equipe_candidaturas (usuario_id);
CREATE INDEX IF NOT EXISTS equipe_integrantes_usuario_idx     ON public.equipe_integrantes (usuario_id);
CREATE INDEX IF NOT EXISTS equipes_capitao_idx                ON public.equipes (capitao_id);
CREATE INDEX IF NOT EXISTS mensagens_contato_usuario_idx      ON public.mensagens_contato (usuario_id);
CREATE INDEX IF NOT EXISTS partida_jogos_azul_idx             ON public.partida_jogos (equipe_azul_id);
CREATE INDEX IF NOT EXISTS partida_jogos_vermelha_idx         ON public.partida_jogos (equipe_vermelha_id);
CREATE INDEX IF NOT EXISTS recuperacoes_senha_usuario_idx     ON public.recuperacoes_senha (usuario_id);
CREATE INDEX IF NOT EXISTS transmissoes_campeonato_idx        ON public.transmissoes (campeonato_id);
CREATE INDEX IF NOT EXISTS transmissoes_partida_idx           ON public.transmissoes (partida_id);
CREATE INDEX IF NOT EXISTS usuario_campeoes_favoritos_campeao_idx ON public.usuario_campeoes_favoritos (campeao_id);
CREATE INDEX IF NOT EXISTS campeonatos_split_idx              ON public.campeonatos (split) WHERE split IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Login e cadastro procuram por lower(email): índice próprio. Vira único
-- quando não há contas repetidas com maiúsculas diferentes.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.usuarios GROUP BY lower(email) HAVING count(*) > 1
    ) THEN
        CREATE INDEX IF NOT EXISTS usuarios_email_lower_idx ON public.usuarios (lower(email));
    ELSE
        CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_lower_unico ON public.usuarios (lower(email));
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Texto normalizado (minúsculas, sem acentos) para a busca global.
-- translate() é imutável e não depende de extensões.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.arena_normalizar(texto TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
    SELECT lower(translate(
        texto,
        'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
    ))
$$;

-- Índices trigram (aceleram LIKE '%termo%'). Só se a extensão estiver
-- disponível; sem ela a busca continua funcionando, apenas sem índice.
DO $$
BEGIN
    BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'pg_trgm indisponível: busca seguirá sem índice trigram';
    END;

    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS usuarios_nome_busca_idx ON public.usuarios USING gin (public.arena_normalizar(nome) gin_trgm_ops)';
        EXECUTE 'CREATE INDEX IF NOT EXISTS equipes_nome_busca_idx ON public.equipes USING gin (public.arena_normalizar(nome) gin_trgm_ops)';
        EXECUTE 'CREATE INDEX IF NOT EXISTS campeonatos_nome_busca_idx ON public.campeonatos USING gin (public.arena_normalizar(nome) gin_trgm_ops)';
        EXECUTE 'CREATE INDEX IF NOT EXISTS blog_posts_titulo_busca_idx ON public.blog_posts USING gin (public.arena_normalizar(titulo) gin_trgm_ops)';
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Novos e-mails precisam ter formato válido (linhas antigas não são
-- revalidadas para não travar a atualização).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usuarios_email_formato') THEN
        ALTER TABLE public.usuarios
            ADD CONSTRAINT usuarios_email_formato
            CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') NOT VALID;
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Manutenção: remove dados temporários vencidos. Chamada uma vez por dia
-- pelo servidor e também pelo painel de administração.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.arena_manutencoes (
    id          BIGSERIAL PRIMARY KEY,
    executada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    origem      VARCHAR(20) NOT NULL DEFAULT 'automatica',
    removidos   JSONB NOT NULL
);

CREATE OR REPLACE FUNCTION public.arena_manutencao(p_origem TEXT DEFAULT 'automatica')
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    resultado JSONB := '{}'::jsonb;
    n INTEGER;
BEGIN
    DELETE FROM public.tentativas_login WHERE criado_em < now() - INTERVAL '30 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('tentativasLogin', n);

    DELETE FROM public.auditoria WHERE criado_em < now() - INTERVAL '180 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('auditoria', n);

    DELETE FROM public.notificacoes
    WHERE lida_em IS NOT NULL AND criado_em < now() - INTERVAL '90 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('notificacoesLidas', n);

    DELETE FROM public.verificacoes_email
    WHERE coalesce(utilizado_em, expira_em) < now() - INTERVAL '7 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('codigosEmail', n);

    DELETE FROM public.recuperacoes_senha
    WHERE coalesce(utilizado_em, expira_em) < now() - INTERVAL '7 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('linksSenha', n);

    DELETE FROM public.draft_salas WHERE atualizado_em < now() - INTERVAL '60 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('salasDraft', n);

    DELETE FROM public.arena_manutencoes WHERE executada_em < now() - INTERVAL '90 days';

    INSERT INTO public.arena_manutencoes (origem, removidos)
    VALUES (left(coalesce(p_origem, 'automatica'), 20), resultado);

    RETURN resultado;
END;
$$;

COMMIT;
