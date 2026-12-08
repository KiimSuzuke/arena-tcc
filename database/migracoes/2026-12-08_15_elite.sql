-- ARENA Elite: o plano premium do ARENA Lobby (no estilo do Nitro).
--   elite_assinaturas  quem é Elite e até quando
--   elite_presentes    códigos de presente (dão dias de Elite a quem resgatar)
--   lobby_perfis       perfil do Lobby: bio e status (todos); banner, cor,
--                      decoração do avatar e tema do app (Elite)
--   lobby_emojis       emojis próprios de cada servidor
--   lobby_impulsos     impulsos de servidor (cada Elite tem 2): sobem o nível
--   lobby_anexos       imagens enviadas nas conversas
-- E as mensagens passam a aceitar até 4000 caracteres (Elite) ou só anexos.

CREATE TABLE IF NOT EXISTS public.elite_assinaturas (
    usuario_id    INTEGER PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
    desde         TIMESTAMPTZ NOT NULL DEFAULT now(),
    ate           TIMESTAMPTZ NOT NULL,
    origem        VARCHAR(12) NOT NULL DEFAULT 'presente' CHECK (origem IN ('presente', 'admin', 'pagamento')),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.elite_presentes (
    codigo        VARCHAR(24) PRIMARY KEY,
    dias          INTEGER NOT NULL CHECK (dias BETWEEN 1 AND 3650),
    observacao    VARCHAR(120) NOT NULL DEFAULT '',
    criado_por    INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    resgatado_por INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    resgatado_em  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.lobby_perfis (
    usuario_id    INTEGER PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
    bio           VARCHAR(190) NOT NULL DEFAULT '',
    status_texto  VARCHAR(60) NOT NULL DEFAULT '',
    status_emoji  VARCHAR(16) NOT NULL DEFAULT '',
    cor_destaque  CHAR(7) CHECK (cor_destaque ~ '^#[0-9a-fA-F]{6}$'),
    banner_de     CHAR(7) CHECK (banner_de ~ '^#[0-9a-fA-F]{6}$'),
    banner_ate    CHAR(7) CHECK (banner_ate ~ '^#[0-9a-fA-F]{6}$'),
    decoracao     VARCHAR(12) NOT NULL DEFAULT 'nenhuma'
                  CHECK (decoracao IN ('nenhuma', 'neon', 'fogo', 'galaxia', 'cristal', 'aurora')),
    tema          VARCHAR(12) NOT NULL DEFAULT 'padrao'
                  CHECK (tema IN ('padrao', 'meia-noite', 'aurora', 'sakura', 'oceano', 'brasa')),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.lobby_emojis (
    id          SERIAL PRIMARY KEY,
    servidor_id INTEGER NOT NULL REFERENCES public.lobby_servidores(id) ON DELETE CASCADE,
    nome        VARCHAR(32) NOT NULL CHECK (nome ~ '^[a-z0-9_]{2,32}$'),
    tipo        VARCHAR(10) NOT NULL CHECK (tipo IN ('image/png', 'image/gif', 'image/webp')),
    imagem      BYTEA NOT NULL CHECK (octet_length(imagem) BETWEEN 1 AND 262144),
    criado_por  INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (servidor_id, nome)
);

CREATE TABLE IF NOT EXISTS public.lobby_impulsos (
    id          SERIAL PRIMARY KEY,
    usuario_id  INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    servidor_id INTEGER NOT NULL REFERENCES public.lobby_servidores(id) ON DELETE CASCADE,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lobby_impulsos_servidor_idx ON public.lobby_impulsos (servidor_id);
CREATE INDEX IF NOT EXISTS lobby_impulsos_usuario_idx ON public.lobby_impulsos (usuario_id);

CREATE TABLE IF NOT EXISTS public.lobby_anexos (
    id          BIGSERIAL PRIMARY KEY,
    mensagem_id BIGINT REFERENCES public.lobby_mensagens(id) ON DELETE CASCADE,
    autor_id    INTEGER NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    nome        VARCHAR(120) NOT NULL,
    tipo        VARCHAR(12) NOT NULL CHECK (tipo IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
    tamanho     INTEGER NOT NULL CHECK (tamanho BETWEEN 1 AND 10485760),
    largura     INTEGER CHECK (largura BETWEEN 1 AND 20000),
    altura      INTEGER CHECK (altura BETWEEN 1 AND 20000),
    dados       BYTEA NOT NULL,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lobby_anexos_mensagem_idx ON public.lobby_anexos (mensagem_id);
CREATE INDEX IF NOT EXISTS lobby_anexos_soltos_idx ON public.lobby_anexos (criado_em) WHERE mensagem_id IS NULL;

-- Mensagens: até 4000 caracteres (o limite de cada plano é conferido no
-- backend) e podem ter só imagens, sem texto.
ALTER TABLE public.lobby_mensagens ALTER COLUMN texto TYPE VARCHAR(4000);
ALTER TABLE public.lobby_mensagens DROP CONSTRAINT IF EXISTS lobby_mensagens_texto_check;
ALTER TABLE public.lobby_mensagens ALTER COLUMN texto SET DEFAULT '';
