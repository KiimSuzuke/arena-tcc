-- ===========================================================================
-- ARENA Lobby — bate-papo entre amigos (inspirado no Discord).
--
--   amizades           pedidos e amizades (um registro por par)
--   lobby_servidores   comunidades com canais de texto e de voz
--   lobby_membros      quem participa de cada servidor (dono, moderador, membro)
--   lobby_canais       canais "texto" e "voz" de cada servidor
--   lobby_diretas      conversas diretas entre duas pessoas
--   lobby_mensagens    mensagens de um canal OU de uma conversa direta
--   lobby_reacoes      reações (emoji) por pessoa
--   lobby_leituras     última mensagem lida por pessoa em cada conversa
--
-- Voz e transmissão de tela são ponto a ponto (WebRTC); o servidor só
-- repassa a sinalização e não guarda áudio nem vídeo.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.amizades (
    usuario_a    INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    usuario_b    INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    solicitante  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    status       VARCHAR(10) NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aceita')),
    criada_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    aceita_em    TIMESTAMPTZ,
    PRIMARY KEY (usuario_a, usuario_b),
    CHECK (usuario_a < usuario_b),
    CHECK (solicitante IN (usuario_a, usuario_b))
);

CREATE INDEX IF NOT EXISTS amizades_b_idx ON public.amizades (usuario_b);

CREATE TABLE IF NOT EXISTS public.lobby_servidores (
    id         SERIAL PRIMARY KEY,
    nome       VARCHAR(50) NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 50),
    cor        VARCHAR(7) NOT NULL DEFAULT '#7c5cff' CHECK (cor ~ '^#[0-9a-fA-F]{6}$'),
    dono_id    INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    convite    VARCHAR(12) NOT NULL UNIQUE,
    criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lobby_membros (
    servidor_id INTEGER NOT NULL REFERENCES public.lobby_servidores(id) ON DELETE CASCADE,
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    papel       VARCHAR(10) NOT NULL DEFAULT 'membro' CHECK (papel IN ('dono', 'moderador', 'membro')),
    entrou_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (servidor_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS lobby_membros_usuario_idx ON public.lobby_membros (usuario_id);

CREATE TABLE IF NOT EXISTS public.lobby_canais (
    id          SERIAL PRIMARY KEY,
    servidor_id INTEGER NOT NULL REFERENCES public.lobby_servidores(id) ON DELETE CASCADE,
    nome        VARCHAR(40) NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 40),
    tipo        VARCHAR(5) NOT NULL DEFAULT 'texto' CHECK (tipo IN ('texto', 'voz')),
    topico      VARCHAR(200),
    posicao     INTEGER NOT NULL DEFAULT 0,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lobby_canais_servidor_idx ON public.lobby_canais (servidor_id, posicao, id);

CREATE TABLE IF NOT EXISTS public.lobby_diretas (
    id         SERIAL PRIMARY KEY,
    usuario_a  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    usuario_b  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    criada_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (usuario_a < usuario_b),
    UNIQUE (usuario_a, usuario_b)
);

CREATE INDEX IF NOT EXISTS lobby_diretas_b_idx ON public.lobby_diretas (usuario_b);

CREATE TABLE IF NOT EXISTS public.lobby_mensagens (
    id           BIGSERIAL PRIMARY KEY,
    canal_id     INTEGER REFERENCES public.lobby_canais(id) ON DELETE CASCADE,
    direta_id    INTEGER REFERENCES public.lobby_diretas(id) ON DELETE CASCADE,
    autor_id     INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    texto        VARCHAR(2000) NOT NULL CHECK (length(btrim(texto)) > 0),
    responde_a   BIGINT REFERENCES public.lobby_mensagens(id) ON DELETE SET NULL,
    criada_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    editada_em   TIMESTAMPTZ,
    CHECK ((canal_id IS NULL) <> (direta_id IS NULL))
);

CREATE INDEX IF NOT EXISTS lobby_mensagens_canal_idx ON public.lobby_mensagens (canal_id, id DESC) WHERE canal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lobby_mensagens_direta_idx ON public.lobby_mensagens (direta_id, id DESC) WHERE direta_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lobby_mensagens_autor_idx ON public.lobby_mensagens (autor_id);

CREATE TABLE IF NOT EXISTS public.lobby_reacoes (
    mensagem_id BIGINT NOT NULL REFERENCES public.lobby_mensagens(id) ON DELETE CASCADE,
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    emoji       VARCHAR(16) NOT NULL,
    PRIMARY KEY (mensagem_id, usuario_id, emoji)
);

-- chave: "c<canal>" ou "d<direta>"
CREATE TABLE IF NOT EXISTS public.lobby_leituras (
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    chave       VARCHAR(16) NOT NULL,
    ultima_lida BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (usuario_id, chave)
);

COMMIT;
