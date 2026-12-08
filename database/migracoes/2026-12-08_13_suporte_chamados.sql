-- ===========================================================================
-- ARENA — Chamados do suporte por e-mail.
--
-- Cada e-mail do suporte leva um link "/suporte/chamado/{número}?chave=…"
-- que abre a conversa sem login. A chave é de uso do e-mail (a do navegador
-- continua valendo) e guarda só o hash; vale 30 dias.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.suporte_acessos (
    token_hash  CHAR(64) PRIMARY KEY,
    conversa_id BIGINT NOT NULL REFERENCES public.suporte_conversas(id) ON DELETE CASCADE,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_em   TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 days'
);

CREATE INDEX IF NOT EXISTS suporte_acessos_conversa_idx ON public.suporte_acessos (conversa_id);
CREATE INDEX IF NOT EXISTS suporte_acessos_expira_idx ON public.suporte_acessos (expira_em);

COMMIT;
