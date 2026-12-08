using Microsoft.AspNetCore.RateLimiting;
using Arena.Api.Models;
using Npgsql;
using Microsoft.AspNetCore.Identity;
using System.Net.Mail;
using System.Data.Common;
using System.Linq;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Security.Claims;
using System.Threading.RateLimiting;
using System.Buffers.Binary;
using Microsoft.AspNetCore.Http.Features;
using NpgsqlTypes;
using Arena.Api;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.Extensions.Options;

namespace Arena.Api;

// Rotas centrais do ARENA: campeonatos (lista, cadastro e detalhe), cadastro
// de usuários, login/sessão/logout, foto de perfil e equipes. Os demais
// módulos ficam cada um no seu arquivo *Endpoints.cs.
public static class NucleoEndpoints
{
    public static void MapearNucleo(this WebApplication app)
    {
        // Consulta os campeonatos no banco de dados.
        app.MapGet("/api/campeonatos", async (
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            var campeonatos = new List<Campeonato>();

            const string sql = """
                SELECT
                    id,
                    nome,
                    jogo,
                    status,
                    equipes_inscritas,
                    limite_equipes
                FROM public.campeonatos
                ORDER BY id;
                """;

            await using var comando = dataSource.CreateCommand(sql);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            while (await leitor.ReadAsync(cancellationToken))
            {
                var campeonato = new Campeonato
                {
                    Id = leitor.GetInt32(0),
                    Nome = leitor.GetString(1),
                    Jogo = leitor.GetString(2),
                    Status = leitor.GetString(3),
                    EquipesInscritas = leitor.GetInt32(4),
                    LimiteEquipes = leitor.GetInt32(5)
                };

                campeonatos.Add(campeonato);
            }

            return Results.Ok(campeonatos);
        });

        // API
        // Cadastro de campeonatos.
        app.MapPost("/api/campeonatos", async Task<IResult> (
            CriarCampeonatoRequest dados,
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            // Somente contas conectadas criam campeonatos; quem cria vira organizador.
            var requisicaoInvalida = ArenaHttp.ValidarEscrita(context);

            if (requisicaoInvalida is not null)
            {
                return requisicaoInvalida;
            }

            if (await PlataformaEndpoints.ExigirEmailVerificado(context, dataSource, cancellationToken) is IResult semVerificacao)
            {
                return semVerificacao;
            }

            var organizadorId = ArenaHttp.UsuarioId(context);

            var erros = new Dictionary<string, string[]>();

            // O ?. evita erro caso Nome seja enviado como null.
            var nome = dados.Nome?.Trim() ?? "";

            if (nome.Length < 3 || nome.Length > 50)
            {
                erros["nome"] = new[]
                {
                    "O nome deve ter entre 3 e 50 caracteres."
                };
            }

            var ehTft = string.Equals(dados.Jogo?.Trim(), "tft", StringComparison.OrdinalIgnoreCase);

            if (ehTft)
            {
                if (dados.LimiteEquipes is not (8 or 16 or 24 or 32 or 48 or 64))
                {
                    erros["limiteEquipes"] = new[]
                    {
                        "O torneio de TFT deve ter 8, 16, 24, 32, 48 ou 64 vagas."
                    };
                }
            }
            else if (dados.LimiteEquipes is not (4 or 8 or 12 or 16 or 20))
            {
                erros["limiteEquipes"] = new[]
                {
                    "O campeonato deve ter 4, 8, 12, 16 ou 20 equipes."
                };
            }

            if (erros.Count > 0)
            {
                return Results.ValidationProblem(erros);
            }

            var jogo = ehTft ? TftEndpoints.Jogo : "League of Legends";
            const string status = "Inscrições abertas";

            const string sql = """
                INSERT INTO public.campeonatos
                    (nome, jogo, status, equipes_inscritas, limite_equipes)
                VALUES
                    ($1, $2, $3, 0, $4)
                RETURNING id;
                """;

            await using var conexao =
                await dataSource.OpenConnectionAsync(cancellationToken);

            await using var transacao =
                await conexao.BeginTransactionAsync(cancellationToken);

            object? resultado;

            await using (var comando = new NpgsqlCommand(sql, conexao, transacao))
            {
                comando.Parameters.AddWithValue(nome);
                comando.Parameters.AddWithValue(jogo);
                comando.Parameters.AddWithValue(status);
                comando.Parameters.AddWithValue(dados.LimiteEquipes);

                resultado = await comando.ExecuteScalarAsync(cancellationToken);
            }

            await using (var comando = new NpgsqlCommand(
                """
                INSERT INTO public.campeonato_organizadores (campeonato_id, usuario_id)
                VALUES ($1, $2);
                """,
                conexao,
                transacao))
            {
                comando.Parameters.AddWithValue((int)resultado!);
                comando.Parameters.AddWithValue(organizadorId);
                await comando.ExecuteNonQueryAsync(cancellationToken);
            }

            await transacao.CommitAsync(cancellationToken);

            var campeonato = new Campeonato
            {
                Id = (int)resultado!,
                Nome = nome,
                Jogo = jogo,
                Status = status,
                EquipesInscritas = 0,
                LimiteEquipes = dados.LimiteEquipes
            };

            return Results.Created(
                $"/api/campeonatos/{campeonato.Id}",
                campeonato
            );
        }).RequireAuthorization();

        // consultar campeonato por ID 
        app.MapGet("/api/campeonatos/{id:int}", async Task<IResult> (
            int id,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            const string sql = """
                SELECT
                    id,
                    nome,
                    jogo,
                    status,
                    equipes_inscritas,
                    limite_equipes
                FROM public.campeonatos
                WHERE id = $1;
                """;

            await using var comando = dataSource.CreateCommand(sql);

            comando.Parameters.AddWithValue(id);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            if (!await leitor.ReadAsync(cancellationToken))
            {
                return Results.NotFound(new
                {
                    mensagem = "Campeonato não encontrado."
                });
            }

            var campeonato = new Campeonato
            {
                Id = leitor.GetInt32(0),
                Nome = leitor.GetString(1),
                Jogo = leitor.GetString(2),
                Status = leitor.GetString(3),
                EquipesInscritas = leitor.GetInt32(4),
                LimiteEquipes = leitor.GetInt32(5)
            };

            return Results.Ok(campeonato);
        });

        // Cadastrar Usuarios

        // Cadastro de usuários.
        app.MapPost("/api/usuarios", async Task<IResult> (
            CriarUsuarioRequest dados,
            IConfiguration configuracao,
            EnviadorEmail enviadorEmail,
            NpgsqlDataSource dataSource,
            IPasswordHasher<CriarUsuarioRequest> passwordHasher,
            CancellationToken cancellationToken) =>
        {
            var erros = new Dictionary<string, string[]>();

            var nome = dados.Nome?.Trim() ?? "";
            var email = dados.Email?.Trim().ToLowerInvariant() ?? "";
            var senha = dados.Senha ?? "";

            if (nome.Length < 3 || nome.Length > 80)
            {
                erros["nome"] = new[]
                {
                    "O nome deve ter entre 3 e 80 caracteres."
                };
            }

            if (email.Length > 254 ||
                !MailAddress.TryCreate(email, out var endereco) ||
                endereco.Address != email)
            {
                erros["email"] = new[]
                {
                    "Informe um e-mail válido."
                };
            }

            var errosSenha = new List<string>();

            if (senha.Length < 12 || senha.Length > 15)
            {
                errosSenha.Add(
                    "A senha deve ter entre 12 e 15 caracteres."
                );
            }

            if (!senha.Any(char.IsUpper))
            {
                errosSenha.Add(
                    "A senha deve conter pelo menos uma letra maiúscula."
                );
            }

            if (!senha.Any(char.IsDigit))
            {
                errosSenha.Add(
                    "A senha deve conter pelo menos um número."
                );
            }

            if (!senha.Any(c => char.IsPunctuation(c) || char.IsSymbol(c)))
            {
                errosSenha.Add(
                    "A senha deve conter pelo menos um caractere especial."
                );
            }

            if (senha.Any(char.IsWhiteSpace))
            {
                errosSenha.Add(
                    "A senha não pode conter espaços, tabulações ou quebras de linha."
                );
            }

            if (errosSenha.Count > 0)
            {
                erros["senha"] = errosSenha.ToArray();
            }

            if (erros.Count > 0)
            {
                return Results.ValidationProblem(erros);
            }

            // A senha original não será gravada no banco.
            var senhaHash = passwordHasher.HashPassword(dados, senha);

            const string sql = """
                INSERT INTO public.usuarios (nome, email, senha_hash)
                VALUES ($1, $2, $3)
                RETURNING id;
                """;

            await using var comando = dataSource.CreateCommand(sql);

            comando.Parameters.AddWithValue(nome);
            comando.Parameters.AddWithValue(email);
            comando.Parameters.AddWithValue(senhaHash);

            try
            {
                var resultado = await comando.ExecuteScalarAsync(
                    cancellationToken
                );

                // A conta configurada em Arena:AdministradorEmail já nasce administradora.
                await MigradorBanco.DefinirAdministrador(
                    dataSource,
                    configuracao["Arena:AdministradorEmail"] is string admin &&
                        string.Equals(admin.Trim(), email, StringComparison.OrdinalIgnoreCase)
                        ? admin
                        : null
                );

                // Código de verificação de e-mail (quando o envio está configurado).
                var verificacaoEnviada = await PlataformaEndpoints.EnviarCodigo(
                    dataSource, enviadorEmail, (int)resultado!, email, nome, cancellationToken);

                // A resposta não inclui a senha nem o hash.
                return Results.Json(
                    new
                    {
                        id = (int)resultado!,
                        nome,
                        email,
                        verificacaoEnviada
                    },
                    statusCode: StatusCodes.Status201Created
                );
            }
            catch (PostgresException ex) when (
                ex.SqlState == PostgresErrorCodes.UniqueViolation &&
                ex.ConstraintName == "usuarios_email_unico")
            {
                return Results.Conflict(new
                {
                    mensagem = "Este e-mail já está cadastrado."
                });
            }
        });

        app.MapPost("/api/login", async Task<IResult> (
            LoginRequest dados,
            NpgsqlDataSource dataSource,
            IPasswordHasher<CriarUsuarioRequest> passwordHasher,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var email = dados.Email?.Trim().ToLowerInvariant() ?? "";
            var senha = dados.Senha ?? "";

            if (email.Length == 0 || email.Length > 254 ||
                senha.Length == 0 || senha.Length > 128)
            {
                return Results.Json(
                    new { mensagem = "E-mail ou senha incorretos." },
                    statusCode: StatusCodes.Status401Unauthorized
                );
            }

            // Bloqueio por conta: 5 senhas erradas em 15 minutos.
            if (await Seguranca.ContaBloqueada(dataSource, email, cancellationToken))
            {
                return Seguranca.Bloqueio();
            }

            const string sql = """
                SELECT id, nome, email, senha_hash
                FROM public.usuarios
                WHERE lower(email) = $1
                AND desativado = FALSE;
            """;

            int id;
            string nome;
            string emailSalvo;
            string senhaHash;

            await using (var comando = dataSource.CreateCommand(sql))
            {
                comando.Parameters.AddWithValue(email);

                await using var leitor =
                    await comando.ExecuteReaderAsync(cancellationToken);

                if (!await leitor.ReadAsync(cancellationToken))
                {
                    await leitor.DisposeAsync();
                    await Seguranca.RegistrarTentativa(dataSource, email, Seguranca.Ip(context), false, cancellationToken);

                    return Results.Json(
                        new { mensagem = "E-mail ou senha incorretos." },
                        statusCode: StatusCodes.Status401Unauthorized
                    );
                }

                id = leitor.GetInt32(0);
                nome = leitor.GetString(1);
                emailSalvo = leitor.GetString(2);
                senhaHash = leitor.GetString(3);
            }

            var usuario = new CriarUsuarioRequest
            {
                Nome = nome,
                Email = emailSalvo
            };

            var verificacao = passwordHasher.VerifyHashedPassword(
                usuario,
                senhaHash,
                senha
            );

            if (verificacao == PasswordVerificationResult.Failed)
            {
                await Seguranca.RegistrarTentativa(dataSource, email, Seguranca.Ip(context), false, cancellationToken);

                return Results.Json(
                    new { mensagem = "E-mail ou senha incorretos." },
                    statusCode: StatusCodes.Status401Unauthorized
                );
            }

            if (verificacao == PasswordVerificationResult.SuccessRehashNeeded)
            {
                const string atualizarSql = """
                    UPDATE public.usuarios
                    SET senha_hash = $1
                    WHERE id = $2 AND senha_hash = $3;
                    """;

                await using var atualizar = dataSource.CreateCommand(atualizarSql);

                atualizar.Parameters.AddWithValue(
                    passwordHasher.HashPassword(usuario, senha)
                );
                atualizar.Parameters.AddWithValue(id);
                atualizar.Parameters.AddWithValue(senhaHash);

                await atualizar.ExecuteNonQueryAsync(cancellationToken);
            }

            await Seguranca.RegistrarTentativa(dataSource, email, Seguranca.Ip(context), true, cancellationToken);

            var claims = new[]
            {
                new Claim(ClaimTypes.NameIdentifier, id.ToString()),
                new Claim(ClaimTypes.Name, nome),
                new Claim(ClaimTypes.Email, emailSalvo)
            };

            var identidade = new ClaimsIdentity(
                claims,
                CookieAuthenticationDefaults.AuthenticationScheme
            );

            await context.SignInAsync(
                CookieAuthenticationDefaults.AuthenticationScheme,
                new ClaimsPrincipal(identidade),
                new AuthenticationProperties
                {
                    IsPersistent = false
                }
            );

            return Results.Ok(new
            {
                id,
                nome,
                email = emailSalvo
            });
        }).RequireRateLimiting("login");

        app.MapGet("/api/me", async Task<IResult> (
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            if (!int.TryParse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier),
                out var id))
            {
                return Results.Unauthorized();
            }

            context.Response.Headers.CacheControl = "no-store";

            const string sql = """
                SELECT nome, email, foto_png, email_verificado, administrador, senha_hash,
                       COALESCE((
                           SELECT jsonb_agg(jsonb_build_object('provedor', l.provedor, 'rotulo', l.rotulo))
                           FROM public.usuario_logins_externos l
                           WHERE l.usuario_id = u.id
                       ), '[]'::jsonb)::text
                FROM public.usuarios u
                WHERE id = $1;
                """;

            await using var comando = dataSource.CreateCommand(sql);
            comando.Parameters.AddWithValue(id);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            if (!await leitor.ReadAsync(cancellationToken))
            {
                await context.SignOutAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme
                );

                return Results.Unauthorized();
            }

            string? foto = null;

            if (!leitor.IsDBNull(2))
            {
                var bytes = leitor.GetFieldValue<byte[]>(2);

                foto = "data:image/png;base64," +
                    Convert.ToBase64String(bytes);
            }

            return Results.Ok(new
            {
                id,
                nome = leitor.GetString(0),
                email = leitor.GetString(1),
                foto,
                emailVerificado = leitor.GetBoolean(3),
                administrador = leitor.GetBoolean(4),
                senhaDefinida = LoginExternoEndpoints.TemSenha(leitor.GetString(5)),
                logins = System.Text.Json.JsonDocument.Parse(leitor.GetString(6)).RootElement.Clone()
            });
        }).RequireAuthorization();

        app.MapPost("/api/logout", async Task<IResult> (
            HttpContext context) =>
        {
            if (context.Request.Headers["X-Arena-Request"] != "1")
            {
                return Results.Json(
                    new { mensagem = "Requisição inválida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            var origem = context.Request.Headers.Origin.ToString();

            if (
                !ArenaHttp.OrigemPermitida(origem)
            )
            {
                return Results.Json(
                    new { mensagem = "Origem não permitida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            await context.SignOutAsync(
                CookieAuthenticationDefaults.AuthenticationScheme
            );

            return Results.NoContent();
        });

        app.MapPost("/api/perfil/foto", async Task<IResult> (
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            if (context.Request.Headers["X-Arena-Request"] != "1")
            {
                return Results.Json(
                    new { mensagem = "Requisição inválida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            var origem = context.Request.Headers.Origin.ToString();

            if (
                !ArenaHttp.OrigemPermitida(origem)
            )
            {
                return Results.Json(
                    new { mensagem = "Origem não permitida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            if (!int.TryParse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier),
                out var id))
            {
                return Results.Unauthorized();
            }

            var limite = context.Features
                .Get<IHttpMaxRequestBodySizeFeature>();

            if (limite is { IsReadOnly: false })
            {
                limite.MaxRequestBodySize = 800_000;
            }

            if (context.Request.ContentLength > 800_000)
            {
                return Results.Json(
                    new { mensagem = "A imagem enviada é muito grande." },
                    statusCode: StatusCodes.Status413PayloadTooLarge
                );
            }

            if (!context.Request.HasJsonContentType())
            {
                return Results.BadRequest(new
                {
                    mensagem = "Envie os dados da foto em JSON."
                });
            }

            AtualizarFotoRequest? dados;

            try
            {
                dados = await context.Request
                    .ReadFromJsonAsync<AtualizarFotoRequest>(
                        cancellationToken: cancellationToken
                    );
            }
            catch (System.Text.Json.JsonException)
            {
                return Results.BadRequest(new
                {
                    mensagem = "Os dados enviados são inválidos."
                });
            }

            if (dados is null)
            {
                return Results.BadRequest(new
                {
                    mensagem = "Informe os dados da foto."
                });
            }

            byte[]? foto = null;

            if (dados.FotoBase64 is not null)
            {
                if (dados.FotoBase64.Length > 700_000)
                {
                    return Results.BadRequest(new
                    {
                        mensagem = "A imagem enviada é muito grande."
                    });
                }

                try
                {
                    foto = Convert.FromBase64String(dados.FotoBase64);
                }
                catch (FormatException)
                {
                    return Results.BadRequest(new
                    {
                        mensagem = "A imagem enviada é inválida."
                    });
                }

                byte[] assinaturaPng =
                {
                    137, 80, 78, 71, 13, 10, 26, 10
                };

                if (
                    foto.Length < 45 ||
                    foto.Length > 512_000 ||
                    !foto.AsSpan(0, 8).SequenceEqual(assinaturaPng)
                )
                {
                    return Results.BadRequest(new
                    {
                        mensagem = "Envie uma foto PNG válida."
                    });
                }

                var tamanhoCabecalho =
                    BinaryPrimitives.ReadUInt32BigEndian(
                        foto.AsSpan(8, 4)
                    );

                if (
                    tamanhoCabecalho != 13 ||
                    !foto.AsSpan(12, 4).SequenceEqual("IHDR"u8)
                )
                {
                    return Results.BadRequest(new
                    {
                        mensagem = "O cabeçalho da imagem é inválido."
                    });
                }

                var largura = BinaryPrimitives.ReadUInt32BigEndian(
                    foto.AsSpan(16, 4)
                );

                var altura = BinaryPrimitives.ReadUInt32BigEndian(
                    foto.AsSpan(20, 4)
                );

                if (largura != 256 || altura != 256)
                {
                    return Results.BadRequest(new
                    {
                        mensagem = "A foto deve ter 256 por 256 pixels."
                    });
                }
            }

            const string sql = """
                UPDATE public.usuarios
                SET foto_png = $1
                WHERE id = $2;
                """;

            await using var comando = dataSource.CreateCommand(sql);

            comando.Parameters.Add(new NpgsqlParameter
            {
                NpgsqlDbType = NpgsqlDbType.Bytea,
                Value = (object?)foto ?? DBNull.Value
            });

            comando.Parameters.AddWithValue(id);

            var alterados = await comando.ExecuteNonQueryAsync(
                cancellationToken
            );

            if (alterados == 0)
            {
                return Results.Unauthorized();
            }

            return Results.NoContent();
        }).RequireAuthorization();

        app.MapPost("/api/equipes", async Task<IResult> (
            CriarEquipeRequest dados,
            HttpContext context,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            if (context.Request.Headers["X-Arena-Request"] != "1")
            {
                return Results.Json(
                    new { mensagem = "Requisição inválida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            var origem = context.Request.Headers.Origin.ToString();

            if (
                !ArenaHttp.OrigemPermitida(origem)
            )
            {
                return Results.Json(
                    new { mensagem = "Origem não permitida." },
                    statusCode: StatusCodes.Status403Forbidden
                );
            }

            if (!int.TryParse(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier),
                out var capitaoId))
            {
                return Results.Unauthorized();
            }

            if (await PlataformaEndpoints.ExigirEmailVerificado(context, dataSource, cancellationToken) is IResult semVerificacao)
            {
                return semVerificacao;
            }

            var nome = dados.Nome?.Trim() ?? "";
            var sigla = dados.Sigla?.Trim().ToUpperInvariant() ?? "";

            var erros = new Dictionary<string, string[]>();

            if (nome.Length < 3 || nome.Length > 80)
            {
                erros["nome"] = new[]
                {
                    "O nome do time deve ter entre 3 e 80 caracteres."
                };
            }

            if (
                sigla.Length < 2 ||
                sigla.Length > 5 ||
                !sigla.All(c =>
                    (c >= 'A' && c <= 'Z') ||
                    (c >= '0' && c <= '9'))
            )
            {
                erros["sigla"] = new[]
                {
                    "A sigla deve ter entre 2 e 5 letras ou números, sem espaços."
                };
            }

            if (erros.Count > 0)
            {
                return Results.ValidationProblem(erros);
            }

            await using var conexao =
                await dataSource.OpenConnectionAsync(cancellationToken);

            await using var transacao =
                await conexao.BeginTransactionAsync(cancellationToken);

            try
            {
                const string sqlEquipe = """
                    INSERT INTO public.equipes (nome, sigla, capitao_id)
                    VALUES ($1, $2, $3)
                    RETURNING id;
                    """;

                int equipeId;

                await using (var comando = new NpgsqlCommand(
                    sqlEquipe,
                    conexao,
                    transacao))
                {
                    comando.Parameters.AddWithValue(nome);
                    comando.Parameters.AddWithValue(sigla);
                    comando.Parameters.AddWithValue(capitaoId);

                    var resultado = await comando.ExecuteScalarAsync(
                        cancellationToken
                    );

                    equipeId = (int)resultado!;
                }

                const string sqlIntegrante = """
                    INSERT INTO public.equipe_integrantes
                        (equipe_id, usuario_id)
                    VALUES ($1, $2);
                    """;

                await using (var comando = new NpgsqlCommand(
                    sqlIntegrante,
                    conexao,
                    transacao))
                {
                    comando.Parameters.AddWithValue(equipeId);
                    comando.Parameters.AddWithValue(capitaoId);

                    await comando.ExecuteNonQueryAsync(cancellationToken);
                }

                await transacao.CommitAsync(cancellationToken);

                return Results.Json(
                    new
                    {
                        id = equipeId,
                        nome,
                        sigla,
                        capitaoId,
                        quantidadeIntegrantes = 1
                    },
                    statusCode: StatusCodes.Status201Created
                );
            }
            catch (PostgresException ex) when (
                ex.SqlState == PostgresErrorCodes.UniqueViolation &&
                ex.ConstraintName == "equipes_nome_unico")
            {
                await transacao.RollbackAsync(cancellationToken);

                return Results.Conflict(new
                {
                    mensagem = "Já existe um time com esse nome."
                });
            }
            catch (PostgresException ex) when (
                ex.SqlState == PostgresErrorCodes.ForeignKeyViolation &&
                ex.ConstraintName == "equipes_capitao_fk")
            {
                await transacao.RollbackAsync(cancellationToken);

                await context.SignOutAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme
                );

                return Results.Json(
                    new { mensagem = "Sua conta não foi encontrada. Entre novamente." },
                    statusCode: StatusCodes.Status401Unauthorized
                );
            }
        }).RequireAuthorization();

        app.MapGet("/api/equipes", async (
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            const string sql = """
                SELECT
                    e.id,
                    e.nome,
                    e.sigla,
                    e.capitao_id,
                    u.nome AS capitao_nome,
                    (
                        SELECT COUNT(*)::int
                        FROM public.equipe_integrantes AS integrante
                        WHERE integrante.equipe_id = e.id
                    ) AS quantidade_integrantes
                FROM public.equipes AS e
                JOIN public.usuarios AS u
                    ON u.id = e.capitao_id
                ORDER BY e.nome, e.id;
                """;

            var equipes = new List<object>();

            await using var comando = dataSource.CreateCommand(sql);

            await using var leitor =
                await comando.ExecuteReaderAsync(cancellationToken);

            while (await leitor.ReadAsync(cancellationToken))
            {
                equipes.Add(new
                {
                    id = leitor.GetInt32(0),
                    nome = leitor.GetString(1),
                    sigla = leitor.GetString(2),
                    capitaoId = leitor.GetInt32(3),
                    capitaoNome = leitor.GetString(4),
                    quantidadeIntegrantes = leitor.GetInt32(5)
                });
            }

            return Results.Ok(equipes);
        });

        app.MapGet("/api/equipes/{id:int}", async Task<IResult> (
            int id,
            NpgsqlDataSource dataSource,
            CancellationToken cancellationToken) =>
        {
            const string sqlEquipe = """
                SELECT
                    e.nome,
                    e.sigla,
                    e.capitao_id,
                    u.nome AS capitao_nome
                FROM public.equipes AS e
                JOIN public.usuarios AS u
                    ON u.id = e.capitao_id
                WHERE e.id = $1;
                """;

            string nome;
            string sigla;
            int capitaoId;
            string capitaoNome;

            await using (var comando = dataSource.CreateCommand(sqlEquipe))
            {
                comando.Parameters.AddWithValue(id);

                await using var leitor =
                    await comando.ExecuteReaderAsync(cancellationToken);

                if (!await leitor.ReadAsync(cancellationToken))
                {
                    return Results.NotFound(new
                    {
                        mensagem = "Time não encontrado."
                    });
                }

                nome = leitor.GetString(0);
                sigla = leitor.GetString(1);
                capitaoId = leitor.GetInt32(2);
                capitaoNome = leitor.GetString(3);
            }

            const string sqlIntegrantes = """
                SELECT
                    u.id,
                    u.nome
                FROM public.equipe_integrantes AS integrante
                JOIN public.usuarios AS u
                    ON u.id = integrante.usuario_id
                WHERE integrante.equipe_id = $1
                ORDER BY
                    CASE WHEN u.id = $2 THEN 0 ELSE 1 END,
                    u.nome,
                    u.id;
                """;

            var integrantes = new List<object>();

            await using (var comando = dataSource.CreateCommand(sqlIntegrantes))
            {
                comando.Parameters.AddWithValue(id);
                comando.Parameters.AddWithValue(capitaoId);

                await using var leitor =
                    await comando.ExecuteReaderAsync(cancellationToken);

                while (await leitor.ReadAsync(cancellationToken))
                {
                    var usuarioId = leitor.GetInt32(0);

                    integrantes.Add(new
                    {
                        id = usuarioId,
                        nome = leitor.GetString(1),
                        capitao = usuarioId == capitaoId
                    });
                }
            }

            return Results.Ok(new
            {
                id,
                nome,
                sigla,
                capitaoId,
                capitaoNome,
                quantidadeIntegrantes = integrantes.Count,
                integrantes
            });
        });
    }
}
