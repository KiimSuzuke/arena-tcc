-- ===========================================================================
-- ARENA — Erros do navegador (para corrigir problemas que os usuários
-- encontram) e histórico diário de posições do ranking (setas ▲▼).
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.erros_frontend (
    id          BIGSERIAL PRIMARY KEY,
    assinatura  CHAR(64) NOT NULL UNIQUE,
    mensagem    VARCHAR(500) NOT NULL,
    pilha       VARCHAR(4000),
    pagina      VARCHAR(300),
    navegador   VARCHAR(300),
    ocorrencias INTEGER NOT NULL DEFAULT 1 CHECK (ocorrencias > 0),
    primeiro_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS erros_frontend_ultimo_idx ON public.erros_frontend (ultimo_em DESC);

CREATE TABLE IF NOT EXISTS public.ranking_posicoes (
    dia     DATE NOT NULL,
    tipo    CHAR(1) NOT NULL CHECK (tipo IN ('j', 't')),
    ref_id  INTEGER NOT NULL,
    posicao INTEGER NOT NULL CHECK (posicao > 0),
    score   NUMERIC(5, 1),
    PRIMARY KEY (dia, tipo, ref_id)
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

    -- Fecha conversas de suporte paradas há 2 dias e apaga as de mais de 180 dias.
    UPDATE public.suporte_conversas SET status = 'encerrada', atualizado_em = now()
    WHERE status <> 'encerrada' AND atualizado_em < now() - INTERVAL '2 days';

    DELETE FROM public.suporte_conversas WHERE atualizado_em < now() - INTERVAL '180 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('conversasSuporte', n);

    DELETE FROM public.erros_frontend WHERE ultimo_em < now() - INTERVAL '30 days';
    GET DIAGNOSTICS n = ROW_COUNT; resultado := resultado || jsonb_build_object('errosNavegador', n);

    DELETE FROM public.ranking_posicoes WHERE dia < current_date - 120;

    DELETE FROM public.arena_manutencoes WHERE executada_em < now() - INTERVAL '90 days';

    INSERT INTO public.arena_manutencoes (origem, removidos)
    VALUES (left(coalesce(p_origem, 'automatica'), 20), resultado);

    RETURN resultado;
END;
$$;

COMMIT;
