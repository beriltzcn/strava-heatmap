# StravaHeatmap

Self-hosted Strava activity visualizer. Connect your Strava account, import your
activities and see them on a real map: individual routes and a heatmap of
everywhere you have been.

Everything runs on your own machine. Your Strava data stays in your own SQLite
database, and no third party sees it.

## Features

- **Strava OAuth** — connect or reconnect your account straight from the header, with automatic redirect back to the app
- **Automatic token refresh** — keeps working after Strava's short-lived access tokens expire, with concurrency-safe refresh
- **Local storage** — activities and resolved locations are saved in SQLite, so the map loads without calling Strava
- **Route & heatmap views** — toggle between individual GPS routes and a density heatmap on OpenStreetMap
- **Activity sidebar & zoom-to-route** — browse activities, hover routes for details, and click any activity to highlight and zoom straight to it
- **Filters & instant search** — filter by sport type and date range, or search by activity name, sport, or location
- **Automatic location lookup** — resolves each route's start coordinates into a city and country label via OpenStreetMap Nominatim
- **One-click sync** — pull the latest activities from Strava with the **Sync** button

## Screenshot

<img width="2012" height="1663" alt="image" src="https://github.com/user-attachments/assets/e6fac38d-4ee3-47cd-9412-5ed4197a0818" />

## Requirements

- [.NET SDK 10](https://dotnet.microsoft.com/download)
- [Node.js 22](https://nodejs.org/)
- A Strava account

## Setup

### 1. Create a Strava API application

Go to <https://www.strava.com/settings/api> and create an application.

| Field | Value |
| --- | --- |
| Application Name | StravaHeatmap |
| Category | whichever fits best |
| Authorization Callback Domain | `localhost` |

After saving, the page shows a **Client ID** and a **Client Secret**.

> Strava limits new API applications to a single athlete. This project is built
> exactly for that model: your own instance, your own data, your own credentials.

### 2. Store your credentials

Credentials never go into the repository. .NET user secrets keeps them in your
user profile instead:

```bash
dotnet user-secrets init --project src/StravaHeatmap.Api
dotnet user-secrets set "Strava:ClientId" "YOUR_CLIENT_ID" --project src/StravaHeatmap.Api
dotnet user-secrets set "Strava:ClientSecret" "YOUR_CLIENT_SECRET" --project src/StravaHeatmap.Api
```

### 3. Run the backend

```bash
dotnet run --project src/StravaHeatmap.Api --launch-profile https
```

The API listens on <https://localhost:7050> (use `--launch-profile https` so it matches the Vite `/api` proxy and Strava `RedirectUri`). Pending EF Core migrations are applied automatically on startup.

### 4. Run the frontend

In a second terminal:

```bash
cd client
npm install
npm run dev
```

The app opens on <http://localhost:5173>. Vite proxies `/api` to the backend, so
there is no CORS configuration to worry about.

### 5. Connect Strava and import activities

Open <http://localhost:5173>, click **Connect Strava** (or open <https://localhost:7050/api/strava/connect>) and authorize the application. You will be redirected back to the UI automatically.
Then click **Sync** in the header to import your activities.

## Docker

Docker builds the frontend and the API into a single image and serves both from
the same origin.

```bash
cp .env.example .env
# edit .env and fill in your Strava credentials
docker compose up --build
```

The app is then available on <http://localhost:8080>.

Remember to set the **Authorization Callback Domain** in your Strava application
to match the host you use. The default redirect URI is
`http://localhost:8080/api/strava/callback`.

## Project structure

```
src/StravaHeatmap.Api/    ASP.NET Core Web API, EF Core, Strava integration
  Controllers/            HTTP endpoints
  Data/                   DbContext and migrations
  Dtos/                   Shapes of the data sent to the frontend
  Models/                 Database entities
  Options/                Strongly typed configuration
  Services/               Strava client, token refresh, sync logic, reverse geocoding
tests/                    Automated tests
client/                   React + TypeScript frontend (Vite)
```

## How it works

The backend talks to the Strava API and stores activities in a local SQLite
database, applying EF Core migrations automatically on startup. Strava access
tokens expire every six hours, so API calls check expiry and refresh the token
safely under a lock when needed. A background worker reverse-geocodes each
route's start coordinate via OpenStreetMap Nominatim (respecting the 1 req/s
rate limit and caching results locally in SQLite).

The frontend fetches activities from `/api/activities`, decodes Strava's encoded
polylines into coordinates, and renders them with Leaflet on OpenStreetMap tiles
alongside an interactive sidebar, filters, and search. The heatmap uses the same
coordinates projected into a density layer.

## Roadmap

- [x] Project skeleton
- [x] Strava OAuth
- [x] Activity import
- [x] Polyline decoding
- [x] Route map
- [x] Heatmap
- [x] Filters (date range, sport type)
- [x] Activity sidebar, search, and zoom-to-route
- [x] Reverse-geocoded activity locations
- [ ] Statistics panel
- [ ] Automated tests for the sync logic

## License

MIT — see [LICENSE](LICENSE).
