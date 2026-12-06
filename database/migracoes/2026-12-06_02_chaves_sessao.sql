-- ============================================================================
-- ARENA — Migração 2026-12-06_02
-- Guarda no banco as chaves que protegem o cookie de sessão (ASP.NET Data
-- Protection). Sem isso, cada reinício do servidor publicado desconectaria
-- todos os usuários. Usada quando Arena:ChavesNoBanco = true.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.arena_chaves_protecao (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(200) NOT NULL UNIQUE,
    xml TEXT NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
