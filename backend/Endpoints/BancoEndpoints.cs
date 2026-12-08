using Npgsql;

namespace Arena.Api;

// Busca global (Ctrl+K), exportação dos dados da conta (LGPD), saúde do
// banco no painel de administração e a manutenção diária automática.
public static class BancoEndpoints
{
    public static void MapearBanco(this WebApplication app)
    {
        app.MapGet("/api/busca", Buscar).RequireRateLimiting("busca");
        app.MapGet("/sitemap.xml", MapaDoSite);

        app.MapGet("/api/conta/meus-dados", MeusDados)
            .RequireAuthorization()
            .RequireRateLimiting("exportacao");

        app.MapGet("/api/admin/banco", Saude)
            .RequireAuthorization()
            .ApenasAdministradores();

        app.MapPost("/api/admin/banco/manutencao", async (NpgsqlDataSource banco, CancellationToken ct) =>
            {
                await using var comando = ArenaHttp.Comando(banco, "SELECT public.arena_manutencao('painel')::text");
                return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
            })
            .RequireAuthorization()
            .ComProtecaoDeEscrita()
            .ApenasAdministradores();
    }

    // Normaliza do mesmo jeito que arena_normalizar() e escapa os curingas do LIKE.
    public static string TermoBusca(string? q)
    {
        var termo = (q ?? "").Trim();
        if (termo.Length > 60) termo = termo[..60];

        termo = new string(termo
            .Normalize(System.Text.NormalizationForm.FormD)
            .Where(c => System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c)
                        != System.Globalization.UnicodeCategory.NonSpacingMark)
            .ToArray())
            .Normalize(System.Text.NormalizationForm.FormC)
            .ToLowerInvariant();

        return termo.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
    }

    private static async Task<IResult> Buscar(
        string? q, HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var termo = TermoBusca(q);
        if (termo.Replace("\\", "").Length < 2)
        {
            return Results.BadRequest(new { mensagem = "Digite ao menos 2 caracteres." });
        }

        context.Response.Headers.CacheControl = "public, max-age=30";

        // Começa com o termo → aparece antes; depois os mais curtos.
        // Só entram como "jogadores" pessoas que fazem parte de uma equipe ou
        // já jogaram uma partida (o perfil delas já é público).
        await using var comando = ArenaHttp.Comando(
            banco,
            """
            WITH t AS (SELECT $1::text AS termo, '%' || $1::text || '%' AS padrao)
            SELECT jsonb_build_object(
                'jogadores', COALESCE((
                    SELECT jsonb_agg(x ORDER BY x->>'ordem', length(x->>'nome'))
                    FROM (
                        SELECT jsonb_build_object(
                            'id', u.id, 'nome', u.nome,
                            'equipe', (SELECT e.nome FROM public.equipe_integrantes i
                                       JOIN public.equipes e ON e.id = i.equipe_id
                                       WHERE i.usuario_id = u.id ORDER BY e.nome LIMIT 1),
                            'ordem', CASE WHEN public.arena_normalizar(u.nome) LIKE t.termo || '%' THEN 0 ELSE 1 END
                        ) AS x
                        FROM public.usuarios u, t
                        WHERE NOT u.desativado
                          AND public.arena_normalizar(u.nome) LIKE t.padrao
                          AND (EXISTS (SELECT 1 FROM public.equipe_integrantes i WHERE i.usuario_id = u.id)
                               OR EXISTS (SELECT 1 FROM public.arena_desempenhos d WHERE d.usuario_id = u.id))
                        LIMIT 6
                    ) s
                ), '[]'::jsonb),
                'equipes', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'sigla', e.sigla)
                                     ORDER BY public.arena_normalizar(e.nome) NOT LIKE t.termo || '%', length(e.nome))
                    FROM (SELECT e.* FROM public.equipes e, t
                          WHERE public.arena_normalizar(e.nome) LIKE t.padrao
                             OR lower(e.sigla) LIKE t.padrao
                          LIMIT 6) e, t
                ), '[]'::jsonb),
                'campeonatos', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'status', c.status)
                                     ORDER BY public.arena_normalizar(c.nome) NOT LIKE t.termo || '%', length(c.nome))
                    FROM (SELECT c.* FROM public.campeonatos c, t
                          WHERE public.arena_normalizar(c.nome) LIKE t.padrao LIMIT 6) c, t
                ), '[]'::jsonb),
                'campeoes', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome,
                                     'imagem', 'https://ddragon.leagueoflegends.com/cdn/' || c.versao || '/img/champion/' || c.imagem)
                                     ORDER BY public.arena_normalizar(c.nome) NOT LIKE t.termo || '%', c.nome)
                    FROM (SELECT c.* FROM public.lol_campeoes c, t
                          WHERE c.ativo AND public.arena_normalizar(c.nome) LIKE t.padrao LIMIT 6) c, t
                ), '[]'::jsonb),
                'posts', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('slug', p.slug, 'titulo', p.titulo, 'categoria', p.categoria)
                                     ORDER BY p.publicado_em DESC)
                    FROM (SELECT p.* FROM public.blog_posts p, t
                          WHERE p.status = 'publicado' AND p.publicado_em <= now()
                            AND (public.arena_normalizar(p.titulo) LIKE t.padrao
                                 OR public.arena_normalizar(coalesce(p.resumo, '')) LIKE t.padrao)
                          LIMIT 5) p
                ), '[]'::jsonb)
            )::text
            """,
            termo);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    // Mapa do site para buscadores: páginas públicas, posts, campeonatos e equipes.
    private static async Task<IResult> MapaDoSite(HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var site = ArenaHttp.SitePrincipal;
        var xml = new System.Text.StringBuilder();
        xml.Append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        xml.Append("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");

        void Url(string caminho, DateTime? alterado = null)
        {
            xml.Append("  <url><loc>")
               .Append(System.Security.SecurityElement.Escape(site + caminho))
               .Append("</loc>");
            if (alterado is { } data) xml.Append("<lastmod>").Append(data.ToString("yyyy-MM-dd")).Append("</lastmod>");
            xml.Append("</url>\n");
        }

        foreach (var caminho in new[]
        {
            "/", "/campeonatos", "/equipes", "/torneios", "/rankings", "/blog", "/coach",
            "/transmissoes", "/academia", "/draft", "/campeoes", "/servicos", "/contato",
            "/tft", "/tft/montador", "/torneios/tft/classificacao",
            "/termos", "/privacidade"
        })
        {
            Url(caminho);
        }

        await using var comando = banco.CreateCommand(
            """
            SELECT '/blog/' || slug, atualizado_em FROM public.blog_posts
            WHERE status = 'publicado' AND publicado_em <= now()
            UNION ALL
            SELECT '/campeonatos/' || id, NULL::timestamptz FROM public.campeonatos
            UNION ALL
            SELECT '/equipes/' || id, NULL::timestamptz FROM public.equipes
            LIMIT 5000
            """);

        await using (var leitor = await comando.ExecuteReaderAsync(ct))
        {
            while (await leitor.ReadAsync(ct))
            {
                Url(leitor.GetString(0), leitor.IsDBNull(1) ? null : leitor.GetDateTime(1));
            }
        }

        xml.Append("</urlset>\n");
        context.Response.Headers.CacheControl = "public, max-age=3600";
        return Results.Text(xml.ToString(), "application/xml; charset=utf-8");
    }

    // Tudo o que o ARENA guarda sobre a pessoa, em JSON (direito de acesso).
    // Nunca inclui hash de senha, códigos ou tokens.
    private static async Task<IResult> MeusDados(HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        var id = ArenaHttp.UsuarioId(context);
        if (id <= 0) return Results.Unauthorized();

        context.Response.Headers.CacheControl = "no-store";

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            SELECT jsonb_pretty(jsonb_build_object(
                'geradoEm', now(),
                'conta', jsonb_build_object(
                    'id', u.id, 'nome', u.nome, 'email', u.email,
                    'primeiroNome', u.primeiro_nome, 'sobrenome', u.sobrenome,
                    'telefone', u.telefone, 'discord', u.discord, 'bio', u.bio,
                    'riotId', u.riot_id, 'criadoEm', u.criado_em,
                    'emailVerificado', u.email_verificado, 'temFoto', u.foto_png IS NOT NULL),
                'loginsVinculados', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'provedor', l.provedor, 'rotulo', l.rotulo, 'vinculadoEm', l.vinculado_em))
                    FROM public.usuario_logins_externos l WHERE l.usuario_id = u.id), '[]'::jsonb),
                'equipes', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'equipe', e.nome, 'posicao', i.posicao, 'capitao', e.capitao_id = u.id))
                    FROM public.equipe_integrantes i JOIN public.equipes e ON e.id = i.equipe_id
                    WHERE i.usuario_id = u.id), '[]'::jsonb),
                'candidaturas', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'equipe', e.nome, 'status', c.status, 'criadoEm', c.criado_em))
                    FROM public.equipe_candidaturas c JOIN public.equipes e ON e.id = c.equipe_id
                    WHERE c.usuario_id = u.id), '[]'::jsonb),
                'partidas', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'partidaId', d.partida_id, 'campeao', d.campeao_id, 'rota', d.lane,
                        'abates', d.abates, 'mortes', d.mortes, 'assistencias', d.assistencias,
                        'dano', d.dano, 'farm', d.farm, 'visao', d.visao, 'objetivos', d.objetivos))
                    FROM public.arena_desempenhos d WHERE d.usuario_id = u.id), '[]'::jsonb),
                'campeoesFavoritos', COALESCE((SELECT jsonb_agg(f.campeao_id)
                    FROM public.usuario_campeoes_favoritos f WHERE f.usuario_id = u.id), '[]'::jsonb),
                'coaching', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'campeao', a.campeao_id, 'riotId', a.riot_id, 'elo', a.elo, 'discord', a.discord,
                        'objetivo', a.objetivo, 'disponibilidade', a.disponibilidade, 'status', a.status,
                        'dataMarcada', a.data_marcada, 'resposta', a.resposta, 'criadoEm', a.criado_em))
                    FROM public.coach_agendamentos a WHERE a.usuario_id = u.id), '[]'::jsonb),
                'mensagensContato', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'protocolo', m.protocolo, 'assunto', m.assunto, 'mensagem', m.mensagem,
                        'status', m.status, 'resposta', m.resposta, 'criadoEm', m.criado_em))
                    FROM public.mensagens_contato m WHERE m.usuario_id = u.id), '[]'::jsonb),
                'academia', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'aula', a.titulo, 'concluidaEm', p.concluida_em))
                    FROM public.academia_progresso p JOIN public.academia_aulas a ON a.id = p.aula_id
                    WHERE p.usuario_id = u.id), '[]'::jsonb),
                'chatSuporte', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'conversa', c.id, 'status', c.status, 'criadoEm', c.criado_em,
                        'mensagens', (SELECT jsonb_agg(jsonb_build_object('autor', m.autor, 'texto', m.texto, 'criadoEm', m.criado_em) ORDER BY m.id)
                                      FROM public.suporte_mensagens m WHERE m.conversa_id = c.id)))
                    FROM public.suporte_conversas c WHERE c.usuario_id = u.id), '[]'::jsonb),
                'notificacoes', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                        'titulo', n.titulo, 'texto', n.texto, 'lida', n.lida_em IS NOT NULL, 'criadoEm', n.criado_em)
                        ORDER BY n.criado_em DESC)
                    FROM public.notificacoes n WHERE n.usuario_id = u.id), '[]'::jsonb)
            ))
            FROM public.usuarios u
            WHERE u.id = $1
            """,
            id);

        var json = await comando.ExecuteScalarAsync(ct) as string;
        if (json is null) return Results.NotFound();

        return Results.File(
            System.Text.Encoding.UTF8.GetBytes(json),
            "application/json; charset=utf-8",
            $"arena-meus-dados-{DateTime.UtcNow:yyyy-MM-dd}.json");
    }

    private static async Task<IResult> Saude(NpgsqlDataSource banco, CancellationToken ct)
    {
        await using var comando = banco.CreateCommand(
            """
            SELECT jsonb_build_object(
                'tamanho', pg_size_pretty(pg_database_size(current_database())),
                'tamanhoBytes', pg_database_size(current_database()),
                'versao', current_setting('server_version'),
                'conexoes', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()),
                'buscaComIndice', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'),
                'tabelas', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'nome', s.relname,
                        'linhas', s.n_live_tup,
                        'mortas', s.n_dead_tup,
                        'tamanho', pg_size_pretty(pg_total_relation_size(s.relid)),
                        'bytes', pg_total_relation_size(s.relid),
                        'ultimaLimpeza', GREATEST(s.last_autovacuum, s.last_vacuum)
                    ) ORDER BY pg_total_relation_size(s.relid) DESC)
                    FROM pg_stat_user_tables s WHERE s.schemaname = 'public'
                ), '[]'::jsonb),
                'manutencoes', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'executadaEm', m.executada_em, 'origem', m.origem, 'removidos', m.removidos)
                        ORDER BY m.executada_em DESC)
                    FROM (SELECT * FROM public.arena_manutencoes ORDER BY executada_em DESC LIMIT 10) m
                ), '[]'::jsonb)
            )::text
            """);

        return Results.Text((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }
}

// Roda a limpeza de dados temporários uma vez por dia.
public sealed class ManutencaoBanco : BackgroundService
{
    private readonly NpgsqlDataSource banco;
    private readonly ILogger<ManutencaoBanco> logger;

    public ManutencaoBanco(NpgsqlDataSource banco, ILogger<ManutencaoBanco> logger)
    {
        this.banco = banco;
        this.logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Delay(TimeSpan.FromMinutes(3), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                // Evita repetir se o serviço reiniciou há pouco.
                await using var comando = ArenaHttp.Comando(
                    banco,
                    """
                    SELECT CASE WHEN EXISTS (
                        SELECT 1 FROM public.arena_manutencoes
                        WHERE origem = 'automatica' AND executada_em > now() - INTERVAL '20 hours')
                    THEN NULL ELSE public.arena_manutencao('automatica')::text END
                    """);

                if (await comando.ExecuteScalarAsync(stoppingToken) is string removidos)
                {
                    logger.LogInformation("Manutenção do banco concluída: {Removidos}", removidos);
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Manutenção do banco falhou: {Erro}", ex.Message);
            }

            await Task.Delay(TimeSpan.FromHours(6), stoppingToken);
        }
    }
}
