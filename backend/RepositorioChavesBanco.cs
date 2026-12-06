using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Npgsql;

namespace Arena.Api;

// Chaves do cookie de sessão guardadas no PostgreSQL (tabela
// arena_chaves_protecao), para que reinícios do servidor não desconectem
// os usuários. A interface do ASP.NET é síncrona.
public sealed class RepositorioChavesBanco : IXmlRepository
{
    private readonly NpgsqlDataSource banco;

    public RepositorioChavesBanco(NpgsqlDataSource banco)
    {
        this.banco = banco;
    }

    public IReadOnlyCollection<XElement> GetAllElements()
    {
        var chaves = new List<XElement>();

        using var comando = banco.CreateCommand(
            "SELECT xml FROM public.arena_chaves_protecao ORDER BY id"
        );

        using var leitor = comando.ExecuteReader();

        while (leitor.Read())
        {
            chaves.Add(XElement.Parse(leitor.GetString(0)));
        }

        return chaves;
    }

    public void StoreElement(XElement element, string friendlyName)
    {
        using var comando = ArenaHttp.Comando(
            banco,
            """
            INSERT INTO public.arena_chaves_protecao (nome, xml)
            VALUES ($1, $2)
            ON CONFLICT (nome) DO UPDATE SET xml = EXCLUDED.xml
            """,
            friendlyName,
            element.ToString(SaveOptions.DisableFormatting)
        );

        comando.ExecuteNonQuery();
    }
}
