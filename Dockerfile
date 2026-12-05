# ---------- Stage 1: build the React frontend ----------
FROM node:22-alpine AS client-build

WORKDIR /client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ---------- Stage 2: build the .NET API ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build

WORKDIR /src
COPY src/StravaHeatmap.Api/StravaHeatmap.Api.csproj ./StravaHeatmap.Api/
RUN dotnet restore ./StravaHeatmap.Api/StravaHeatmap.Api.csproj
COPY src/StravaHeatmap.Api/ ./StravaHeatmap.Api/
RUN dotnet publish ./StravaHeatmap.Api/StravaHeatmap.Api.csproj -c Release -o /app

# ---------- Stage 3: runtime image ----------
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime

WORKDIR /app
COPY --from=api-build /app ./

# Copy the built React app into the API's wwwroot folder.
# Single container, single origin, no CORS needed.
COPY --from=client-build /client/dist ./wwwroot

ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "StravaHeatmap.Api.dll"]
