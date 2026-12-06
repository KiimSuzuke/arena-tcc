-- ===========================================================================
-- ARENA — plataforma: contas (verificação de e-mail, Google, Riot Sign On),
-- notificações, atendimento, blog, transmissões, Academia e Coach.
-- Idempotente: pode ser executado mais de uma vez.
-- ===========================================================================
BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Contas
-- ---------------------------------------------------------------------------
ALTER TABLE public.usuarios
    ADD COLUMN IF NOT EXISTS email_verificado BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS email_verificado_em TIMESTAMPTZ;

-- Logins externos vinculados a uma conta ARENA (um por provedor).
CREATE TABLE IF NOT EXISTS public.usuario_logins_externos (
    provedor VARCHAR(10) NOT NULL CHECK (provedor IN ('google', 'riot')),
    sujeito VARCHAR(200) NOT NULL,          -- "sub" do Google ou PUUID da Riot
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    rotulo VARCHAR(254) NOT NULL DEFAULT '', -- e-mail do Google ou Riot ID
    vinculado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (provedor, sujeito),
    CONSTRAINT usuario_logins_externos_um_por_provedor UNIQUE (usuario_id, provedor)
);

-- Código de verificação de e-mail (6 dígitos). Só o hash é gravado.
CREATE TABLE IF NOT EXISTS public.verificacoes_email (
    id SERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    codigo_hash CHAR(64) NOT NULL,
    tentativas SMALLINT NOT NULL DEFAULT 0,
    expira_em TIMESTAMPTZ NOT NULL,
    utilizado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS verificacoes_email_usuario_idx
    ON public.verificacoes_email (usuario_id, criado_em DESC);

-- ---------------------------------------------------------------------------
-- 2. Notificações
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificacoes (
    id BIGSERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    tipo VARCHAR(30) NOT NULL,
    titulo VARCHAR(140) NOT NULL,
    texto VARCHAR(500) NOT NULL DEFAULT '',
    link VARCHAR(300),
    lida_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notificacoes_usuario_idx
    ON public.notificacoes (usuario_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS notificacoes_nao_lidas_idx
    ON public.notificacoes (usuario_id) WHERE lida_em IS NULL;

CREATE OR REPLACE FUNCTION public.arena_notificar(
    p_usuario INTEGER, p_tipo TEXT, p_titulo TEXT, p_texto TEXT, p_link TEXT)
RETURNS VOID
LANGUAGE sql
AS $$
    INSERT INTO public.notificacoes (usuario_id, tipo, titulo, texto, link)
    SELECT p_usuario, left(p_tipo, 30), left(p_titulo, 140),
           left(COALESCE(p_texto, ''), 500), left(p_link, 300)
    WHERE p_usuario IS NOT NULL
      AND EXISTS (
          SELECT 1 FROM public.usuarios u
          WHERE u.id = p_usuario AND u.desativado = FALSE
      );
$$;

-- Candidaturas: capitão recebe o pedido; jogador recebe a resposta.
CREATE OR REPLACE FUNCTION public.arena_tg_candidaturas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_equipe RECORD;
    v_jogador TEXT;
BEGIN
    SELECT id, nome, capitao_id INTO v_equipe
    FROM public.equipes WHERE id = NEW.equipe_id;

    IF NEW.status = 'pendente'
       AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pendente') THEN
        SELECT nome INTO v_jogador FROM public.usuarios WHERE id = NEW.usuario_id;

        PERFORM public.arena_notificar(
            v_equipe.capitao_id, 'candidatura',
            'Nova candidatura em ' || v_equipe.nome,
            COALESCE(v_jogador, 'Um jogador') || ' quer entrar no seu time.',
            '/equipes/' || v_equipe.id);
    ELSIF TG_OP = 'UPDATE'
          AND NEW.status IS DISTINCT FROM OLD.status
          AND NEW.status IN ('aceita', 'recusada') THEN
        PERFORM public.arena_notificar(
            NEW.usuario_id, 'candidatura',
            CASE NEW.status
                WHEN 'aceita' THEN 'Você entrou em ' || v_equipe.nome
                ELSE 'Candidatura recusada em ' || v_equipe.nome
            END,
            CASE NEW.status
                WHEN 'aceita' THEN 'O capitão aceitou a sua candidatura. Bem-vindo ao elenco!'
                ELSE 'O capitão não aceitou a candidatura desta vez.'
            END,
            '/equipes/' || v_equipe.id);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS arena_notifica_candidaturas ON public.equipe_candidaturas;
CREATE TRIGGER arena_notifica_candidaturas
    AFTER INSERT OR UPDATE ON public.equipe_candidaturas
    FOR EACH ROW EXECUTE FUNCTION public.arena_tg_candidaturas();

-- Inscrições: organizadores e integrantes da equipe são avisados.
CREATE OR REPLACE FUNCTION public.arena_tg_inscricoes()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_campeonato TEXT;
    v_equipe TEXT;
BEGIN
    SELECT nome INTO v_campeonato FROM public.campeonatos WHERE id = NEW.campeonato_id;
    SELECT nome INTO v_equipe FROM public.equipes WHERE id = NEW.equipe_id;

    PERFORM public.arena_notificar(
        o.usuario_id, 'inscricao',
        'Nova equipe inscrita',
        v_equipe || ' se inscreveu em ' || v_campeonato || '.',
        '/campeonatos/' || NEW.campeonato_id)
    FROM public.campeonato_organizadores o
    WHERE o.campeonato_id = NEW.campeonato_id;

    PERFORM public.arena_notificar(
        i.usuario_id, 'inscricao',
        'Sua equipe está inscrita',
        v_equipe || ' foi inscrita em ' || v_campeonato || '.',
        '/campeonatos/' || NEW.campeonato_id)
    FROM public.equipe_integrantes i
    WHERE i.equipe_id = NEW.equipe_id
      AND i.usuario_id IS DISTINCT FROM NEW.inscrito_por;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS arena_notifica_inscricoes ON public.campeonato_inscricoes;
CREATE TRIGGER arena_notifica_inscricoes
    AFTER INSERT ON public.campeonato_inscricoes
    FOR EACH ROW EXECUTE FUNCTION public.arena_tg_inscricoes();

-- Partidas: agendamento e resultado para os elencos das duas equipes.
CREATE OR REPLACE FUNCTION public.arena_tg_partidas()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_a TEXT;
    v_b TEXT;
    v_vencedora TEXT;
    v_link TEXT := '/campeonatos/' || NEW.campeonato_id || '/partidas/' || NEW.id;
BEGIN
    SELECT nome INTO v_a FROM public.equipes WHERE id = NEW.equipe_a_id;
    SELECT nome INTO v_b FROM public.equipes WHERE id = NEW.equipe_b_id;

    IF TG_OP = 'INSERT' THEN
        PERFORM public.arena_notificar(
            i.usuario_id, 'partida',
            'Partida marcada: ' || v_a || ' x ' || v_b,
            'Rodada ' || NEW.rodada
                || COALESCE(' · ' || to_char(NEW.inicio_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI'), '')
                || '.',
            v_link)
        FROM public.equipe_integrantes i
        WHERE i.equipe_id IN (NEW.equipe_a_id, NEW.equipe_b_id);
    ELSIF NEW.status = 'finalizada' AND OLD.status IS DISTINCT FROM 'finalizada' THEN
        SELECT nome INTO v_vencedora FROM public.equipes WHERE id = NEW.vencedora_id;

        PERFORM public.arena_notificar(
            i.usuario_id, 'partida',
            'Resultado: ' || v_a || ' x ' || v_b,
            COALESCE(v_vencedora || ' venceu a série.', 'A partida foi encerrada.'),
            v_link)
        FROM public.equipe_integrantes i
        WHERE i.equipe_id IN (NEW.equipe_a_id, NEW.equipe_b_id);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS arena_notifica_partidas ON public.campeonato_partidas;
CREATE TRIGGER arena_notifica_partidas
    AFTER INSERT OR UPDATE OF status ON public.campeonato_partidas
    FOR EACH ROW EXECUTE FUNCTION public.arena_tg_partidas();

-- Draft: os jogadores escalados são avisados quando começa.
CREATE OR REPLACE FUNCTION public.arena_tg_drafts()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status = 'em_andamento' AND OLD.status = 'preparando' THEN
        PERFORM public.arena_notificar(
            j.usuario_id, 'draft',
            'O Draft começou',
            'Bans e picks estão abertos. Cada ação tem ' || NEW.segundos_por_acao || ' segundos.',
            '/drafts/' || NEW.id)
        FROM public.draft_jogadores j
        WHERE j.draft_id = NEW.id AND j.usuario_id IS NOT NULL;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS arena_notifica_drafts ON public.drafts;
CREATE TRIGGER arena_notifica_drafts
    AFTER UPDATE OF status ON public.drafts
    FOR EACH ROW EXECUTE FUNCTION public.arena_tg_drafts();

-- ---------------------------------------------------------------------------
-- 3. Atendimento (mensagens do formulário de Contato)
-- ---------------------------------------------------------------------------
ALTER TABLE public.mensagens_contato
    ADD COLUMN IF NOT EXISTS usuario_id INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'nova',
    ADD COLUMN IF NOT EXISTS resposta VARCHAR(5000),
    ADD COLUMN IF NOT EXISTS respondido_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS respondido_por INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS notas VARCHAR(2000) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS email_encaminhado BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'mensagens_contato_status_valido'
    ) THEN
        ALTER TABLE public.mensagens_contato
            ADD CONSTRAINT mensagens_contato_status_valido
            CHECK (status IN ('nova', 'em_analise', 'respondida', 'recusada', 'arquivada'));
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS mensagens_contato_status_idx
    ON public.mensagens_contato (status, criado_em DESC);

-- ---------------------------------------------------------------------------
-- 4. Blog
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blog_posts (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(140) NOT NULL,
    titulo VARCHAR(140) NOT NULL,
    resumo VARCHAR(300) NOT NULL DEFAULT '',
    conteudo TEXT NOT NULL DEFAULT '',
    capa_url VARCHAR(500),
    categoria VARCHAR(12) NOT NULL DEFAULT 'noticia'
        CHECK (categoria IN ('noticia', 'anuncio', 'guia', 'atualizacao', 'evento')),
    status VARCHAR(10) NOT NULL DEFAULT 'rascunho'
        CHECK (status IN ('rascunho', 'publicado')),
    destaque BOOLEAN NOT NULL DEFAULT FALSE,
    autor_id INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    publicado_em TIMESTAMPTZ,
    anunciado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT blog_posts_slug_unico UNIQUE (slug),
    CONSTRAINT blog_posts_publicado_coerente
        CHECK (status = 'rascunho' OR publicado_em IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS blog_posts_publicados_idx
    ON public.blog_posts (publicado_em DESC) WHERE status = 'publicado';

-- ---------------------------------------------------------------------------
-- 5. Transmissões ao vivo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transmissoes (
    id SERIAL PRIMARY KEY,
    titulo VARCHAR(120) NOT NULL,
    descricao VARCHAR(500) NOT NULL DEFAULT '',
    plataforma VARCHAR(8) NOT NULL CHECK (plataforma IN ('twitch', 'youtube')),
    canal VARCHAR(100) NOT NULL,            -- canal da Twitch ou id do vídeo/live do YouTube
    campeonato_id INTEGER REFERENCES public.campeonatos (id) ON DELETE SET NULL,
    partida_id INTEGER REFERENCES public.campeonato_partidas (id) ON DELETE SET NULL,
    inicio_previsto TIMESTAMPTZ,
    status VARCHAR(10) NOT NULL DEFAULT 'agendada'
        CHECK (status IN ('agendada', 'ao_vivo', 'encerrada')),
    destaque_coach BOOLEAN NOT NULL DEFAULT FALSE, -- canal usado em "Assistir a live" do Coach
    criado_por INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS transmissoes_status_idx
    ON public.transmissoes (status, inicio_previsto);

-- ---------------------------------------------------------------------------
-- 6. Academia ARENA
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.academia_cursos (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(120) NOT NULL,
    titulo VARCHAR(120) NOT NULL,
    resumo VARCHAR(400) NOT NULL DEFAULT '',
    nivel VARCHAR(13) NOT NULL DEFAULT 'iniciante'
        CHECK (nivel IN ('iniciante', 'intermediario', 'avancado')),
    categoria VARCHAR(40) NOT NULL DEFAULT 'Fundamentos',
    ordem SMALLINT NOT NULL DEFAULT 0,
    publicado BOOLEAN NOT NULL DEFAULT FALSE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT academia_cursos_slug_unico UNIQUE (slug)
);

CREATE TABLE IF NOT EXISTS public.academia_aulas (
    id SERIAL PRIMARY KEY,
    curso_id INTEGER NOT NULL REFERENCES public.academia_cursos (id) ON DELETE CASCADE,
    ordem SMALLINT NOT NULL CHECK (ordem > 0),
    titulo VARCHAR(140) NOT NULL,
    conteudo TEXT NOT NULL DEFAULT '',
    video_url VARCHAR(300),
    duracao_min SMALLINT CHECK (duracao_min IS NULL OR duracao_min BETWEEN 1 AND 600),
    CONSTRAINT academia_aulas_ordem_unica UNIQUE (curso_id, ordem)
);

CREATE TABLE IF NOT EXISTS public.academia_progresso (
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    aula_id INTEGER NOT NULL REFERENCES public.academia_aulas (id) ON DELETE CASCADE,
    concluida_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (usuario_id, aula_id)
);

-- ---------------------------------------------------------------------------
-- 7. Coach (guias de matchup e agendamentos)
-- ---------------------------------------------------------------------------
-- Campeões que o coach ensina (hoje: Katarina, mid). Sem FK para o catálogo:
-- a migração roda antes da primeira sincronização com o Data Dragon.
CREATE TABLE IF NOT EXISTS public.coach_campeoes (
    campeao_id VARCHAR(40) PRIMARY KEY,
    rota VARCHAR(3) NOT NULL CHECK (rota IN ('TOP', 'JGL', 'MID', 'AD', 'SUP')),
    guia_geral TEXT NOT NULL DEFAULT '',
    build TEXT NOT NULL DEFAULT '',
    status VARCHAR(10) NOT NULL DEFAULT 'rascunho'
        CHECK (status IN ('rascunho', 'publicado')),
    ordem SMALLINT NOT NULL DEFAULT 0,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Guia de cada confronto (campeão do coach x inimigo).
CREATE TABLE IF NOT EXISTS public.coach_guias (
    campeao_id VARCHAR(40) NOT NULL REFERENCES public.coach_campeoes (campeao_id) ON DELETE CASCADE,
    inimigo_id VARCHAR(40) NOT NULL,
    dificuldade SMALLINT CHECK (dificuldade IS NULL OR dificuldade BETWEEN 1 AND 5),
    resumo VARCHAR(300) NOT NULL DEFAULT '',
    conteudo TEXT NOT NULL DEFAULT '',
    status VARCHAR(10) NOT NULL DEFAULT 'rascunho'
        CHECK (status IN ('rascunho', 'publicado')),
    atualizado_por INTEGER REFERENCES public.usuarios (id) ON DELETE SET NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (campeao_id, inimigo_id)
);

-- Modalidades de atendimento. Preço opcional: sem preço = "valor a combinar".
CREATE TABLE IF NOT EXISTS public.coach_servicos (
    id SERIAL PRIMARY KEY,
    titulo VARCHAR(80) NOT NULL,
    descricao VARCHAR(500) NOT NULL DEFAULT '',
    duracao_min SMALLINT CHECK (duracao_min IS NULL OR duracao_min BETWEEN 10 AND 600),
    preco_centavos INTEGER CHECK (preco_centavos IS NULL OR preco_centavos >= 0),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    ordem SMALLINT NOT NULL DEFAULT 0,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.coach_agendamentos (
    id SERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
    servico_id INTEGER REFERENCES public.coach_servicos (id) ON DELETE SET NULL,
    campeao_id VARCHAR(40) NOT NULL,
    riot_id VARCHAR(100) NOT NULL,
    elo VARCHAR(40) NOT NULL DEFAULT '',
    discord VARCHAR(60) NOT NULL DEFAULT '',
    objetivo VARCHAR(1500) NOT NULL,
    disponibilidade VARCHAR(500) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'confirmado', 'recusado', 'concluido', 'cancelado')),
    data_marcada TIMESTAMPTZ,
    resposta VARCHAR(1500) NOT NULL DEFAULT '',
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coach_agendamentos_usuario_idx
    ON public.coach_agendamentos (usuario_id, criado_em DESC);

-- Katarina, mid. O guia geral nasce como RASCUNHO: só administradores o veem
-- até o coach revisar e publicar.
INSERT INTO public.coach_campeoes (campeao_id, rota, status, ordem, guia_geral)
VALUES ('Katarina', 'MID', 'rascunho', 1, $guia$
## O kit em 30 segundos

- **Voracidade (passiva):** participar de um abate reduz muito a recarga das habilidades básicas. É o que permite as "resets" em luta.
- **Adagas:** Lâmina Saltitante (Q) e Preparação (W) deixam adagas no chão. Pegar uma adaga causa dano em área ao redor dela.
- **Shunpo (E):** teleporte para qualquer unidade — aliada, inimiga ou adaga. Pegar adagas reduz a recarga do Shunpo.
- **Lótus da Morte (R):** canalização que atinge os campeões mais próximos e aplica Feridas Dolorosas. Qualquer controle de grupo interrompe.

## Fase de rotas

- Antes do nível 3, farme com a Q e evite trocas longas contra magos de alcance.
- Procure trocas curtas quando o adversário gastar a habilidade principal: Q no alvo, Shunpo na adaga e saia.
- Nível 3 já permite uma troca completa (Q + W + E). Garanta que a adaga vai cair onde você consegue pegar.
- Rotacione (roam) depois de empurrar a onda, nunca com a onda chegando na sua torre.

## Lutas em equipe

- Espere o controle de grupo inimigo ser usado antes de entrar.
- Entre pela lateral, use o Shunpo em aliados ou adagas e procure o primeiro abate para iniciar as resets.
- Se a Lótus for interrompida, não force: saia com o Shunpo e volte quando as recargas permitirem.

## Erros comuns

- Usar o Shunpo para entrar sem ter como sair.
- Canalizar a Lótus com controle de grupo inimigo disponível.
- Deixar a onda bater na torre para rotacionar.
$guia$)
ON CONFLICT (campeao_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 8. Academia: primeiros cursos (publicados; o administrador pode editar)
-- ---------------------------------------------------------------------------
INSERT INTO public.academia_cursos (slug, titulo, resumo, nivel, categoria, ordem, publicado)
VALUES
    ('fundamentos-do-lol', 'Fundamentos do League of Legends',
     'Ondas de tropas, visão e objetivos: a base que separa quem só joga de quem evolui.',
     'iniciante', 'Fundamentos', 1, TRUE),
    ('mid-lane-essencial', 'Mid Lane essencial',
     'Prioridade de rota, rotações e como jogar junto com o caçador a partir do meio do mapa.',
     'intermediario', 'Rotas', 2, TRUE),
    ('mentalidade-competitiva', 'Mentalidade competitiva e trabalho em equipe',
     'Comunicação, controle emocional e revisão de partidas para evoluir de forma consistente.',
     'iniciante', 'Competitivo', 3, TRUE)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.academia_aulas (curso_id, ordem, titulo, duracao_min, conteudo)
SELECT c.id, a.ordem, a.titulo, a.duracao, a.conteudo
FROM public.academia_cursos c
JOIN (VALUES
    ('fundamentos-do-lol', 1, 'Como funciona uma partida', 6, $a$
Uma partida de League of Legends é decidida por **recursos**: ouro, experiência, visão e objetivos. Abates ajudam, mas o time que converte vantagem em torres e objetivos é o que vence.

## As três fases

- **Rotas:** cada jogador cuida da sua rota, farma e tenta ganhar vantagem no confronto direto.
- **Meio de jogo:** as torres externas caem, os times se agrupam e começam as disputas por objetivos.
- **Fim de jogo:** recargas e tempo de renascimento longos tornam cada luta decisiva.

## O que levar desta aula

- Ouro e experiência valem mais do que um abate arriscado.
- Toda vantagem deve virar algo no mapa: torre, objetivo ou visão.
$a$),
    ('fundamentos-do-lol', 2, 'Gerenciamento de ondas', 10, $a$
A **onda de tropas** decide quando você pode sair da rota, quando está seguro e quando o adversário perde ouro.

## Os quatro estados da onda

- **Congelar:** manter a onda perto da sua torre, finalizando só no último golpe. O adversário precisa avançar para farmar e fica exposto.
- **Empurrar devagar:** finalizar só os últimos golpes para acumular uma onda grande, que chega forte à torre inimiga.
- **Empurrar rápido:** limpar a onda o quanto antes para ganhar tempo — voltar à base, rotacionar ou ajudar em um objetivo.
- **Quebrar a onda:** empurrar uma onda grande para dentro da torre inimiga, para que ela volte em sua direção.

## Regras práticas

- Antes de voltar à base, empurre a onda.
- Antes de rotacionar, empurre a onda.
- Se estiver em desvantagem, deixe a onda vir até você.
$a$),
    ('fundamentos-do-lol', 3, 'Visão e controle do mapa', 8, $a$
Visão é informação. Quem sabe onde o adversário está decide quando lutar.

## Onde colocar sentinelas

- Na fase de rotas, cubra os caminhos que o caçador inimigo usa para chegar até você.
- Antes de um objetivo, coloque visão **cedo**, por volta de um minuto antes.
- Use a lente para limpar sentinelas inimigas nos pontos de entrada dos objetivos.

## Boas práticas

- Compre sentinelas de controle sempre que voltar à base.
- Não entre sozinho em áreas sem visão quando o caçador inimigo não aparece no mapa.
$a$),
    ('fundamentos-do-lol', 4, 'Objetivos e tomada de decisão', 8, $a$
Objetivos neutros e torres são o que realmente aproxima o time da vitória.

## Antes de disputar um objetivo

- Quem tem **prioridade** nas rotas próximas? Ondas empurradas permitem chegar primeiro.
- Quem tem mais visão na área?
- As habilidades mais importantes estão disponíveis?

## Trocas de objetivos

Nem toda disputa precisa de luta. Se o adversário vai garantir um objetivo, pegue outro do lado oposto do mapa: uma torre, campos da selva ou visão.
$a$),
    ('mid-lane-essencial', 1, 'Prioridade de rota', 8, $a$
Ter **prioridade** é poder sair da rota antes do adversário. No meio do mapa, isso define quem chega primeiro em escaramuças na selva e nos objetivos.

## Como ganhar prioridade

- Limpe a onda mais rápido que o adversário.
- Domine os últimos golpes e force o adversário a recuar.
- Conte as ondas: a cada três ondas há uma tropa de cerco, que ajuda a empurrar.

## Como usar a prioridade

- Acompanhe o seu caçador quando ele invadir a selva inimiga.
- Coloque visão na selva do adversário.
- Chegue primeiro ao rio quando um objetivo estiver para nascer.
$a$),
    ('mid-lane-essencial', 2, 'Rotações (roaming)', 9, $a$
Rotacionar é sair da sua rota para ajudar outra. Feito na hora errada, custa ouro e uma torre.

## A hora certa

- A sua onda está empurrada contra a torre inimiga.
- O adversário da rota alvo está avançado e sem visão.
- Você tem as habilidades e os feitiços necessários.

## O caminho

- Evite o rio quando ele estiver vigiado; prefira a selva.
- Se o plano falhar, volte para a rota em vez de insistir.
$a$),
    ('mid-lane-essencial', 3, 'Jogando com o caçador', 7, $a$
O meio e a selva formam a dupla que controla o centro do mapa.

## Comunicação

- Avise quando o adversário usar o Flash ou uma habilidade importante.
- Avise antes de voltar à base: o caçador precisa saber se você chega a tempo.

## Juntos

- Empurre a onda antes de o caçador invadir a selva inimiga, para chegar primeiro em uma briga.
- Ao ver o caçador inimigo em outra parte do mapa, procure uma jogada no lado oposto.
$a$),
    ('mentalidade-competitiva', 1, 'Comunicação que vence partidas', 6, $a$
No competitivo, cada mensagem precisa ser **curta, objetiva e no tempo certo**.

## Boas práticas

- Use alertas para informações que mudam a decisão: Flash usado, caçador visto, objetivo nascendo.
- Fale o que fazer, não o que deu errado.
- Uma voz decide a jogada; o time segue e discute depois.
$a$),
    ('mentalidade-competitiva', 2, 'Controle emocional', 6, $a$
Frustração toma decisões ruins. O objetivo é jogar a próxima jogada bem, não vencer a discussão.

## Ferramentas

- Silencie o chat quando ele atrapalhar a concentração.
- Depois de duas derrotas seguidas, faça uma pausa antes da próxima partida.
- Foque no que está sob o seu controle: farm, visão e posicionamento.
$a$),
    ('mentalidade-competitiva', 3, 'Como revisar as suas partidas', 10, $a$
Assistir às próprias partidas é a forma mais rápida de evoluir.

## Um método simples

1. Escolha **um** tema por revisão: mortes, farm ou visão.
2. Pause em cada morte e pergunte: onde estava o adversário? Eu tinha essa informação?
3. Anote um erro que se repete e trabalhe nele nas próximas partidas.

## Use o ARENA

A **Análise de Desempenho** mostra a sua evolução nas partidas registradas nos campeonatos do ARENA.
$a$)
) AS a(curso_slug, ordem, titulo, duracao, conteudo)
    ON a.curso_slug = c.slug
ON CONFLICT (curso_id, ordem) DO NOTHING;

-- Rascunho do primeiro post do blog (o administrador revisa e publica).
INSERT INTO public.blog_posts (slug, titulo, resumo, categoria, status, conteudo)
VALUES (
    'arena-plataforma-de-esports',
    'O ARENA agora é uma plataforma de e-sports',
    'Coach, transmissões ao vivo, Academia, análise de desempenho e notificações: veja o que chegou.',
    'anuncio',
    'rascunho',
    $p$
O ARENA cresceu. O que começou como um espaço para organizar campeonatos de League of Legends agora reúne tudo o que um jogador e uma equipe precisam para evoluir.

## O que há de novo

- **Coach de Mid Lane:** guias de confronto da Katarina contra cada campeão e agendamento de sessões.
- **Transmissões ao vivo:** acompanhe as partidas dos campeonatos dentro do ARENA.
- **Academia ARENA:** cursos gratuitos de fundamentos, mid lane e mentalidade competitiva.
- **Análise de desempenho:** a sua evolução, campeão a campeão, nas partidas registradas.
- **Notificações:** candidaturas, inscrições, partidas e Drafts avisados no sino do topo do site.

## Fale com a gente

Dúvidas, parcerias e sugestões pela página de Contato, de segunda a sexta, das 10h às 22h.
$p$)
ON CONFLICT (slug) DO NOTHING;

COMMIT;
