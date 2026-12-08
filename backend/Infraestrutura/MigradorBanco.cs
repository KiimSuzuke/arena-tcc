using System.Reflection;
using System.Security.Cryptography;
using Npgsql;

namespace Arena.Api;

// Prepara o banco na inicialização (opcional, ligado por configuração):
//
//   Arena:MigrarAoIniciar = true   -> aplica database/migracoes/*.sql em ordem,
//                                     uma única vez cada (tabela arena_migracoes).
//   Arena:DadosDemonstracao = true -> num banco sem campeonatos, cria o
//                                     campeonato de demonstração (uma vez).
//   Arena:AdministradorEmail       -> conta que recebe o papel de administrador.
//
// Localmente nada disso roda sem configuração: as migrações continuam manuais
// (database/README.md). Na imagem Docker as duas primeiras vêm ligadas.
public static class MigradorBanco
{
    public static async Task Preparar(WebApplication app)
    {
        var config = app.Configuration;
        var banco = app.Services.GetRequiredService<NpgsqlDataSource>();
        var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Arena.Banco");

        if (config.GetValue<bool>("Arena:MigrarAoIniciar"))
        {
            await AplicarMigracoes(banco, logger);
        }

        if (config.GetValue<bool>("Arena:DadosDemonstracao"))
        {
            await CriarDemonstracao(app, banco, logger);
        }

        await DefinirAdministrador(banco, config["Arena:AdministradorEmail"], logger);
    }

    private static IEnumerable<(string Nome, string Sql)> Scripts(string pasta)
    {
        var assembly = Assembly.GetExecutingAssembly();

        foreach (var recurso in assembly.GetManifestResourceNames()
            .Where(n => n.StartsWith(pasta + "/", StringComparison.Ordinal))
            .OrderBy(n => n, StringComparer.Ordinal))
        {
            using var leitor = new StreamReader(assembly.GetManifestResourceStream(recurso)!);
            yield return (recurso[(pasta.Length + 1)..], leitor.ReadToEnd());
        }
    }

    private static async Task AplicarMigracoes(NpgsqlDataSource banco, ILogger logger)
    {
        await using (var tabela = banco.CreateCommand(
            """
            CREATE TABLE IF NOT EXISTS public.arena_migracoes (
                nome VARCHAR(200) PRIMARY KEY,
                aplicada_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """))
        {
            await tabela.ExecuteNonQueryAsync();
        }

        foreach (var (nome, sql) in Scripts("migracoes"))
        {
            await using (var verificar = ArenaHttp.Comando(
                banco,
                "SELECT 1 FROM public.arena_migracoes WHERE nome = $1",
                nome))
            {
                if (await verificar.ExecuteScalarAsync() is not null) continue;
            }

            // Cada script controla a própria transação (BEGIN/COMMIT).
            await using (var executar = banco.CreateCommand(sql))
            {
                await executar.ExecuteNonQueryAsync();
            }

            await using (var registrar = ArenaHttp.Comando(
                banco,
                "INSERT INTO public.arena_migracoes (nome) VALUES ($1)",
                nome))
            {
                await registrar.ExecuteNonQueryAsync();
            }

            logger.LogInformation("Migração aplicada: {Nome}", nome);
        }
    }

    private static async Task CriarDemonstracao(
        WebApplication app, NpgsqlDataSource banco, ILogger logger)
    {
        await using (var existe = banco.CreateCommand(
            """
            SELECT EXISTS (SELECT 1 FROM public.campeonatos)
                OR EXISTS (SELECT 1 FROM public.arena_migracoes WHERE nome = 'demonstracao')
            """))
        {
            if (await existe.ExecuteScalarAsync() is true) return;
        }

        // O Draft de exemplo usa campeões reais do catálogo.
        try
        {
            await app.Services.GetRequiredService<SincronizadorCampeoes>()
                .GarantirCatalogo(true, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Demonstração adiada: catálogo de campeões indisponível.");
            return;
        }

        var (_, sql) = Scripts("demo").First();

        // O script cria a função; ela é executada uma vez e removida.
        await using (var criarFuncao = banco.CreateCommand(sql))
        {
            await criarFuncao.ExecuteNonQueryAsync();
        }

        await using (var executar = ArenaHttp.Comando(
            banco,
            "SELECT public.arena_criar_demonstracao($1)",
            // Senha impossível (formato desconhecido pelo PasswordHasher):
            // contas de demonstração não fazem login.
            Convert.ToBase64String(new byte[] { 0xFF }.Concat(RandomNumberGenerator.GetBytes(48)).ToArray())))
        {
            await executar.ExecuteNonQueryAsync();
        }

        await using (var remover = banco.CreateCommand(
            "DROP FUNCTION IF EXISTS public.arena_criar_demonstracao(TEXT)"))
        {
            await remover.ExecuteNonQueryAsync();
        }

        await using (var registrar = banco.CreateCommand(
            "INSERT INTO public.arena_migracoes (nome) VALUES ('demonstracao') ON CONFLICT DO NOTHING"))
        {
            await registrar.ExecuteNonQueryAsync();
        }

        logger.LogInformation("Campeonato de demonstração criado.");
    }

    public static async Task DefinirAdministrador(
        NpgsqlDataSource banco, string? email, ILogger? logger = null)
    {
        email = email?.Trim().ToLowerInvariant();

        if (string.IsNullOrEmpty(email)) return;

        await using var comando = ArenaHttp.Comando(
            banco,
            """
            UPDATE public.usuarios
            SET administrador = TRUE
            WHERE lower(email) = $1 AND desativado = FALSE AND NOT administrador
            """,
            email
        );

        if (await comando.ExecuteNonQueryAsync() > 0)
        {
            logger?.LogInformation("Administrador definido pela configuração.");
        }

        await EliteDaEquipe(banco, logger);
    }

    // A equipe do ARENA (administradores) tem ARENA Elite vitalício.
    public static async Task EliteDaEquipe(NpgsqlDataSource banco, ILogger? logger = null)
    {
        try
        {
            await using var comando = ArenaHttp.Comando(
                banco,
                """
                INSERT INTO public.elite_assinaturas (usuario_id, ate, origem)
                SELECT id, $1, 'admin' FROM public.usuarios WHERE administrador AND desativado = FALSE
                ON CONFLICT (usuario_id) DO UPDATE SET ate = EXCLUDED.ate, origem = 'admin', atualizado_em = now()
                WHERE public.elite_assinaturas.ate < $1
                """,
                EliteEndpoints.Vitalicio
            );
            var novos = await comando.ExecuteNonQueryAsync();
            if (novos > 0) logger?.LogInformation("ARENA Elite vitalício ativado para {Quantidade} conta(s) da equipe.", novos);
        }
        catch (PostgresException erro) when (erro.SqlState == "42P01")
        {
            // Banco sem as tabelas do Elite (migrações desligadas).
        }
    }
}
