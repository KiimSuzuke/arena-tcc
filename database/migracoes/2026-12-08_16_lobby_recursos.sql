-- ARENA Lobby: mais recursos de bate-papo.
--   lobby_mensagens.fixada_*  mensagens fixadas em cada conversa
--   lobby_enquetes / _votos   enquetes dentro das mensagens
--   lobby_banimentos          quem foi banido de cada servidor
--   lobby_bloqueios           pessoas que alguém bloqueou
--   lobby_silenciados         conversas e servidores sem notificação

ALTER TABLE public.lobby_mensagens ADD COLUMN IF NOT EXISTS fixada_em TIMESTAMPTZ;
ALTER TABLE public.lobby_mensagens ADD COLUMN IF NOT EXISTS fixada_por INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS lobby_mensagens_fixadas_canal_idx
    ON public.lobby_mensagens (canal_id, fixada_em DESC) WHERE fixada_em IS NOT NULL AND canal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lobby_mensagens_fixadas_direta_idx
    ON public.lobby_mensagens (direta_id, fixada_em DESC) WHERE fixada_em IS NOT NULL AND direta_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.lobby_enquetes (
    mensagem_id BIGINT PRIMARY KEY REFERENCES public.lobby_mensagens(id) ON DELETE CASCADE,
    pergunta    VARCHAR(300) NOT NULL CHECK (length(btrim(pergunta)) > 0),
    opcoes      TEXT[] NOT NULL CHECK (cardinality(opcoes) BETWEEN 2 AND 10),
    multipla    BOOLEAN NOT NULL DEFAULT FALSE,
    termina_em  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.lobby_votos (
    mensagem_id BIGINT NOT NULL REFERENCES public.lobby_enquetes(mensagem_id) ON DELETE CASCADE,
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    opcao       SMALLINT NOT NULL CHECK (opcao BETWEEN 0 AND 9),
    PRIMARY KEY (mensagem_id, usuario_id, opcao)
);

CREATE TABLE IF NOT EXISTS public.lobby_banimentos (
    servidor_id INTEGER NOT NULL REFERENCES public.lobby_servidores(id) ON DELETE CASCADE,
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    por         INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    motivo      VARCHAR(200) NOT NULL DEFAULT '',
    em          TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (servidor_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS public.lobby_bloqueios (
    usuario_id   INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    bloqueado_id INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    em           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, bloqueado_id),
    CHECK (usuario_id <> bloqueado_id)
);

CREATE INDEX IF NOT EXISTS lobby_bloqueios_bloqueado_idx ON public.lobby_bloqueios (bloqueado_id);

-- alvo: "c<canal>", "d<direta>" ou "s<servidor>"
CREATE TABLE IF NOT EXISTS public.lobby_silenciados (
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    alvo       VARCHAR(16) NOT NULL CHECK (alvo ~ '^[cds][0-9]{1,9}$'),
    PRIMARY KEY (usuario_id, alvo)
);
