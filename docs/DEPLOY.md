# Publicar o ARENA na internet

Um único serviço no **Render** (Docker) serve o site React e a API no mesmo
endereço, e o banco fica na **Neon** (PostgreSQL gratuito e permanente; o banco
gratuito do Render expira em 30 dias). A senha do banco nunca vai para o
código: fica numa variável de ambiente do Render.

Na primeira inicialização o próprio backend:

1. aplica os scripts de `database/migracoes` (uma vez cada, registrados em `arena_migracoes`);
2. sincroniza os campeões com o Riot Data Dragon;
3. cria o campeonato de demonstração, se o banco não tiver nenhum campeonato;
4. dá o papel de administrador à conta de `Arena__AdministradorEmail` (na hora do cadastro).

> Plano gratuito do Render: o serviço "dorme" após ~15 min sem acesso e o
> primeiro acesso depois disso leva cerca de 1 min. Abra o site alguns minutos
> antes da banca. As sessões ficam salvas no banco e sobrevivem aos reinícios.

## 1. Código no GitHub

Repositório com todo o projeto (sem `node_modules`, `bin`, `obj` e sem senhas).
Cada envio (push) dispara o GitHub Actions (`.github/workflows/ci.yml`), que
compila tudo e roda `testes/ponta-a-ponta.sh` contra um PostgreSQL de teste.

## 2. Banco na Neon

1. https://neon.tech → entrar com o GitHub → criar um projeto (PostgreSQL 16+).
2. Em **Connect**, copie a connection string (`postgresql://...`). O backend
   aceita esse formato diretamente.

Não é preciso rodar nenhum script: as tabelas são criadas pelo backend.

## 3. Site no Render

1. https://render.com → entrar com o GitHub.
2. New + → **Blueprint** → escolha o repositório. O `render.yaml` cria o serviço.
3. Preencha as variáveis pedidas:
   - `ConnectionStrings__Arena`: a connection string da Neon;
   - `Arena__AdministradorEmail`: o e-mail que você vai usar para criar a sua conta no site.
4. Aguarde o build (~5 min na primeira vez). O endereço fica como
   `https://arena-tcc.onrender.com`.
5. Abra o site e **cadastre-se com o e-mail de administrador**.

### Variáveis opcionais

| Variável | Para quê |
| --- | --- |
| `Arena__Origens` | Outros endereços do site (domínio próprio), separados por vírgula |
| `Arena__DadosDemonstracao` | `false` para não criar a demonstração |
| `Arena__EmailAtendimento` | Caixa que recebe o Contato e os pedidos de Coach (padrão: pensenumpense@gmail.com) |
| `Arena__Empresa__RazaoSocial`, `Arena__Empresa__Cnpj`, `Arena__Empresa__Endereco` | Dados da empresa exibidos nos Termos, na Privacidade e no rodapé |
| `Arena__ExigirEmailVerificado` | `false` para não exigir e-mail confirmado ao criar equipes, campeonatos e pedidos de coaching |
| `Elite__LinkAssinatura`, `Elite__PrecoMensal`, `Elite__PrecoAnual` | Link de pagamento do ARENA Elite (do seu provedor) e preços exibidos em `/lobby/elite`; sem link, o Elite é ativado só por código de presente ou pelo administrador |

### E-mails (verificação, contato, coach, recuperação de senha)

O plano gratuito do Render **bloqueia SMTP** (portas 25, 465 e 587). Use um
provedor com API HTTPS:

1. Crie uma conta gratuita no [Brevo](https://www.brevo.com) (300 e-mails/dia).
2. Em *Senders & IP → Senders*, adicione e confirme o remetente (por exemplo
   pensenumpense@gmail.com; com domínio próprio, autentique o domínio para
   evitar a caixa de spam).
3. Em *SMTP & API → API Keys*, gere uma chave.
4. No Render → Environment, crie:
   - `Email__ChaveApi` = a chave do Brevo (começa com `xkeysib-`)
   - `Email__Remetente` = o remetente confirmado
5. Salve e faça o deploy. Em Administração → E-mails, use **Enviar e-mail de teste**.

O Resend também funciona (`Email__ChaveApi` começando com `re_`), mas exige domínio próprio.

### Entrar com Google

1. [Google Cloud Console](https://console.cloud.google.com) → crie um projeto →
   *APIs e serviços → Tela de consentimento OAuth* (externo, nome ARENA, e-mail de suporte).
2. *Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web*.
3. URI de redirecionamento autorizado: `https://arena-tcc.onrender.com/api/auth/google/retorno`
4. No Render: `Autenticacao__Google__ClientId` e `Autenticacao__Google__ClientSecret`.

### Riot Sign On (RSO)

O RSO só é liberado pela Riot para produtos aprovados:

1. [developer.riotgames.com](https://developer.riotgames.com) → *Register Product* (Production key) descrevendo o ARENA.
2. Após a aprovação, peça o acesso ao RSO e cadastre o redirect
   `https://arena-tcc.onrender.com/api/auth/riot/retorno`.
3. No Render: `Autenticacao__Riot__ClientId` e `Autenticacao__Riot__ClientSecret`.

Sem essas variáveis os botões simplesmente não aparecem.

## Levar o banco local para a Neon (opcional)

Só se quiser os dados do seu computador online, num projeto Neon vazio,
**antes** do primeiro deploy (com dados existentes a demonstração não é criada):

```powershell
pg_dump -h localhost -U SEU_USUARIO -d SEU_BANCO --no-owner --no-privileges -f arena_local.sql
psql "postgresql://...neon..." -v ON_ERROR_STOP=1 -f arena_local.sql
```

Apague `arena_local.sql` depois: ele contém dados dos usuários.

## Atualizar depois

Depois do push para o GitHub, no Render use **Manual Deploy → Deploy latest commit**
(ou ative o deploy automático conectando o app do Render ao GitHub). Mudanças no
banco entram como um novo arquivo em `database/migracoes` (nome em ordem
alfabética); ele é aplicado uma vez na próxima inicialização.
