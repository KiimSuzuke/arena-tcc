-- ===========================================================================
-- ARENA — Chat de suporte (assistente de IA + atendimento humano).
--   status: bot        → o assistente responde
--           oferta     → o assistente perguntou se pode transferir
--           email      → fora do horário, falta o e-mail para responder
--           aguardando → transferido, esperando um atendente
--           humano     → um atendente já respondeu
--           encerrada  → finalizada
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.suporte_conversas (
    id                 BIGSERIAL PRIMARY KEY,
    token_hash         CHAR(64) NOT NULL UNIQUE,
    usuario_id         INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    nome               VARCHAR(80),
    email              VARCHAR(160),
    status             VARCHAR(12) NOT NULL DEFAULT 'bot'
                       CHECK (status IN ('bot', 'oferta', 'email', 'aguardando', 'humano', 'encerrada')),
    tentativas         SMALLINT NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 50),
    respostas_bot      SMALLINT NOT NULL DEFAULT 0 CHECK (respostas_bot >= 0),
    atendente_id       INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    transferida_em     TIMESTAMPTZ,
    email_enviado_em   TIMESTAMPTZ,
    pagina             VARCHAR(200),
    criado_em          TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS suporte_conversas_status_idx
    ON public.suporte_conversas (status, atualizado_em DESC);
CREATE INDEX IF NOT EXISTS suporte_conversas_usuario_idx
    ON public.suporte_conversas (usuario_id) WHERE usuario_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS suporte_conversas_atendente_idx
    ON public.suporte_conversas (atendente_id) WHERE atendente_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.suporte_mensagens (
    id          BIGSERIAL PRIMARY KEY,
    conversa_id BIGINT NOT NULL REFERENCES public.suporte_conversas(id) ON DELETE CASCADE,
    autor       VARCHAR(10) NOT NULL CHECK (autor IN ('usuario', 'bot', 'atendente', 'sistema')),
    autor_id    INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    texto       VARCHAR(4000) NOT NULL CHECK (length(btrim(texto)) > 0),
    acoes       JSONB,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS suporte_mensagens_conversa_idx
    ON public.suporte_mensagens (conversa_id, id);
CREATE INDEX IF NOT EXISTS suporte_mensagens_autor_idx
    ON public.suporte_mensagens (autor_id) WHERE autor_id IS NOT NULL;

-- Manutenção diária: inclui conversas encerradas ou paradas há muito tempo.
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

    DELETE FROM public.arena_manutencoes WHERE executada_em < now() - INTERVAL '90 days';

    INSERT INTO public.arena_manutencoes (origem, removidos)
    VALUES (left(coalesce(p_origem, 'automatica'), 20), resultado);

    RETURN resultado;
END;
$$;

COMMIT;
