using System.Security.Cryptography;
using System.Text;
using Npgsql;

namespace Arena.Api;

// Painel de administração da plataforma. O papel de administrador fica em
// public.usuarios.administrador e o primeiro administrador é definido
// diretamente no banco (ver database/README.md).
public static class AdministracaoEndpoints
{
    public sealed record AdministradorRequest(bool Administrador);

    public sealed record ChaveCapitaoRequest(int EquipeId, string? Email);

    public static void MapearAdministracao(this WebApplication app)
    {
        app.MapGet("/api/admin/status", Status).RequireAuthorization();

        var grupo = app
            .MapGroup("/api/admin")
            .RequireAuthorization()
            .ComProtecaoDeEscrita();

        grupo.AddEndpointFilter(async (contexto, proximo) =>
        {
            var http = contexto.HttpContext;
            var banco = http.RequestServices.GetRequiredService<NpgsqlDataSource>();

            if (!await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(http), http.RequestAborted))
            {
                return ArenaHttp.Erro("Área restrita a administradores.", 403);
            }

            return await proximo(contexto);
        });

        grupo.MapGet("/resumo", Resumo);
        grupo.MapPost("/usuarios/{usuarioId:int}/administrador", DefinirAdministrador);
        grupo.MapPost("/chaves-capitao", GerarChaveCapitao);
    }

    private static async Task<IResult> Status(
        HttpContext context, NpgsqlDataSource banco, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";

        return Results.Ok(new
        {
            administrador = await ArenaHttp.EhAdministrador(banco, ArenaHttp.UsuarioId(context), ct)
        });
    }

    private static async Task<IResult> Resumo(NpgsqlDataSource banco, CancellationToken ct)
    {
        const string sql = """
            SELECT jsonb_build_object(
                'totais', jsonb_build_object(
                    'usuarios', (SELECT COUNT(*) FROM public.usuarios WHERE desativado = FALSE),
                    'equipes', (SELECT COUNT(*) FROM public.equipes),
                    'campeonatos', (SELECT COUNT(*) FROM public.campeonatos),
                    'partidas', (SELECT COUNT(*) FROM public.campeonato_partidas),
                    'drafts', (SELECT COUNT(*) FROM public.drafts),
                    'campeoes', (SELECT COUNT(*) FROM public.lol_campeoes WHERE ativo)
                ),
                'catalogo', (
                    SELECT jsonb_build_object('versao', versao, 'atualizadoEm', atualizado_em)
                    FROM public.lol_catalogo WHERE id = 1
                ),
                'usuarios', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', u.id, 'nome', u.nome, 'email', u.email,
                            'administrador', u.administrador
                        )
                        ORDER BY u.administrador DESC, u.nome
                    )
                    FROM public.usuarios u
                    WHERE u.desativado = FALSE
                ), '[]'::jsonb),
                'equipes', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object('id', e.id, 'nome', e.nome, 'sigla', e.sigla, 'capitao', u.nome)
                        ORDER BY e.nome
                    )
                    FROM public.equipes e
                    JOIN public.usuarios u ON u.id = e.capitao_id
                ), '[]'::jsonb),
                'campeonatos', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', c.id, 'nome', c.nome, 'status', c.status,
                            'equipesInscritas', c.equipes_inscritas,
                            'limiteEquipes', c.limite_equipes,
                            'organizadores', COALESCE((
                                SELECT jsonb_agg(u.nome ORDER BY u.nome)
                                FROM public.campeonato_organizadores o
                                JOIN public.usuarios u ON u.id = o.usuario_id
                                WHERE o.campeonato_id = c.id
                            ), '[]'::jsonb)
                        )
                        ORDER BY c.id DESC
                    )
                    FROM public.campeonatos c
                ), '[]'::jsonb)
            )::text
            """;

        await using var comando = banco.CreateCommand(sql);
        return Results.Content((string)(await comando.ExecuteScalarAsync(ct))!, "application/json");
    }

    private static async Task<IResult> DefinirAdministrador(
        int usuarioId, AdministradorRequest dados, HttpContext context,
        NpgsqlDataSource banco, CancellationToken ct)
    {
        if (!dados.Administrador && usuarioId == ArenaHttp.UsuarioId(context))
        {
            return ArenaHttp.Erro("Você não pode remover o seu próprio acesso de administrador.", 409);
        }

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.usuarios
            SET administrador = $2
            WHERE id = $1 AND desativado = FALSE
            RETURNING id
            """,
            usuarioId, dados.Administrador
        );

        if (await comando.ExecuteScalarAsync(ct) is not int)
        {
            return ArenaHttp.Erro("Conta não encontrada.", 404);
        }

        // Equipe tem Elite vitalício; quem sai da equipe perde o vitalício dado por isso.
        if (dados.Administrador)
        {
            await MigradorBanco.EliteDaEquipe(banco);
        }
        else
        {
            await using var retirar = ArenaHttp.Comando(banco,
                "UPDATE public.elite_assinaturas SET ate = now(), atualizado_em = now() WHERE usuario_id = $1 AND origem = 'admin' AND ate >= $2",
                usuarioId, EliteEndpoints.Vitalicio);
            await retirar.ExecuteNonQueryAsync(ct);
        }

        return Results.Ok(new
        {
            mensagem = dados.Administrador ? "Administrador adicionado." : "Acesso de administrador removido."
        });
    }

    // Gera uma chave de capitão (usada em Minha conta > Ativar chave).
    // O código aparece uma única vez; o banco guarda apenas o hash,
    // exatamente como ContaEndpoints.AtivarChave espera.
    private static async Task<IResult> GerarChaveCapitao(
        ChaveCapitaoRequest dados, NpgsqlDataSource banco, CancellationToken ct)
    {
        var email = dados.Email?.Trim().ToLowerInvariant() ?? "";

        var codigo = "ARENA-" + Convert.ToHexString(RandomNumberGenerator.GetBytes(12));

        var hash = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes(codigo))
        ).ToLowerInvariant();

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.chaves_capitao (equipe_id, usuario_id, codigo_hash, expira_em)
            SELECT e.id, u.id, $3, NOW() + INTERVAL '7 days'
            FROM public.equipes e, public.usuarios u
            WHERE e.id = $1 AND lower(u.email) = $2 AND u.desativado = FALSE
            RETURNING id
            """,
            dados.EquipeId, email, hash
        );

        if (await comando.ExecuteScalarAsync(ct) is not int)
        {
            return ArenaHttp.Erro("Time ou conta não encontrados.", 404);
        }

        return Results.Ok(new
        {
            codigo,
            expiraEmDias = 7,
            mensagem = "Envie este código para a pessoa. Ele não será exibido novamente."
        });
    }
}
