# Imagem única do ARENA: o backend ASP.NET Core serve a API (/api) e o
# site React compilado (wwwroot) no mesmo endereço.

# 1) Frontend
FROM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ENV VITE_API_URL=/api
RUN npm run build

# 2) Backend
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend
WORKDIR /src
COPY backend/Arena.Api.csproj backend/
RUN dotnet restore backend/Arena.Api.csproj
COPY backend/ backend/
# Scripts do banco, embutidos no backend (MigradorBanco).
COPY database/ database/
RUN dotnet publish backend/Arena.Api.csproj -c Release -o /app --no-restore

# 3) Execução
FROM mcr.microsoft.com/dotnet/aspnet:10.0
# libgssapi-krb5-2: o Npgsql procura essa biblioteca ao conectar (sem ela o
# log mostra "cannot open libgssapi_krb5.so.2"); tzdata: horário de Brasília.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgssapi-krb5-2 tzdata \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=backend /app ./
COPY --from=frontend /src/dist ./wwwroot
ENV ASPNETCORE_ENVIRONMENT=Production \
    Arena__MigrarAoIniciar=true \
    Arena__DadosDemonstracao=true \
    Arena__ChavesNoBanco=true
EXPOSE 8080
# O Render informa a porta em PORT; localmente usa 8080.
CMD ["sh", "-c", "ASPNETCORE_HTTP_PORTS=${PORT:-8080} exec dotnet Arena.Api.dll"]
