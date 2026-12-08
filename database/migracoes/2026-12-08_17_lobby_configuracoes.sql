-- ARENA Lobby: configurações no estilo do Discord.
--   lobby_perfis: pronomes, estilo do nome e efeito do perfil (os dois últimos são do Elite)
--   lobby_notas: nota pessoal sobre outra pessoa (só quem escreveu vê)
--   lobby_privacidade: quem pode abrir conversa e mandar pedido de amizade

ALTER TABLE public.lobby_perfis ADD COLUMN IF NOT EXISTS pronomes VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE public.lobby_perfis ADD COLUMN IF NOT EXISTS estilo_nome VARCHAR(16) NOT NULL DEFAULT 'padrao';
ALTER TABLE public.lobby_perfis ADD COLUMN IF NOT EXISTS efeito VARCHAR(16) NOT NULL DEFAULT 'nenhum';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lobby_perfis_estilo_nome_check') THEN
        ALTER TABLE public.lobby_perfis ADD CONSTRAINT lobby_perfis_estilo_nome_check
            CHECK (estilo_nome IN ('padrao', 'neon', 'gradiente', 'fogo', 'gelo', 'ouro', 'pixel'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lobby_perfis_efeito_check') THEN
        ALTER TABLE public.lobby_perfis ADD CONSTRAINT lobby_perfis_efeito_check
            CHECK (efeito IN ('nenhum', 'estrelas', 'neve', 'confete', 'chamas', 'coracoes'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.lobby_notas (
    usuario_id    INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    alvo_id       INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    texto         VARCHAR(256) NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, alvo_id)
);

CREATE TABLE IF NOT EXISTS public.lobby_privacidade (
    usuario_id    INTEGER PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
    dm_servidores BOOLEAN NOT NULL DEFAULT TRUE,
    pedidos_de    VARCHAR(12) NOT NULL DEFAULT 'todos' CHECK (pedidos_de IN ('todos', 'servidores', 'ninguem')),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
