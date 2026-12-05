import { useEffect, useMemo, useState } from 'react'
import type {
  ActivitiesResponse,
  ActivityFilters,
  ActivitySummary,
  StravaStatus,
} from './types'
import { decodePolyline } from './polyline'
import RouteMap from './RouteMap'
import type { MapMode } from './RouteMap'

const INITIAL_FILTERS: ActivityFilters = {
  sportType: '',
  from: '',
  to: '',
}

async function fetchActivities(
  filters: ActivityFilters,
  signal?: AbortSignal,
): Promise<ActivitiesResponse> {
  const params = new URLSearchParams({
    onlyWithRoute: 'true',
    limit: '1000',
  })

  if (filters.sportType) params.set('sportType', filters.sportType)
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)

  const res = await fetch(`/api/activities?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Backend error: HTTP ${res.status}`)
  return res.json()
}

async function fetchStravaStatus(): Promise<StravaStatus> {
  const res = await fetch('/api/strava/status')
  if (!res.ok) throw new Error(`Status check failed: HTTP ${res.status}`)
  return res.json()
}

function formatSportType(sportType: string): string {
  return sportType.replace(/([a-z])([A-Z])/g, '$1 $2')
}

function App() {
  const [activities, setActivities] = useState<ActivitySummary[]>([])
  const [sportTypes, setSportTypes] = useState<string[]>([])
  const [filters, setFilters] = useState<ActivityFilters>(INITIAL_FILTERS)
  const [stravaStatus, setStravaStatus] = useState<StravaStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<MapMode>('routes')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)

  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState<{ text: string; isError?: boolean } | null>(null)

  // Runs once on mount to load Strava connection status and handle OAuth callback flags.
  useEffect(() => {
    let cancelled = false

    const params = new URLSearchParams(window.location.search)
    const connectedParam = params.get('connected')
    const authErrorParam = params.get('authError')
    if (connectedParam || authErrorParam) {
      window.history.replaceState({}, '', window.location.pathname)
    }

    async function loadStatus() {
      try {
        const status = await fetchStravaStatus()
        if (cancelled) return

        setStravaStatus(status)

        if (authErrorParam) {
          setMessage({ text: `Error: ${authErrorParam}`, isError: true })
        } else if (connectedParam) {
          setMessage({
            text: 'Strava account connected. Click "Sync with Strava" to import activities.',
          })
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message)
        }
      }
    }

    void loadStatus()

    return () => {
      cancelled = true
    }
  }, [])

  // Fetch activities on initial load and whenever filters change.
  useEffect(() => {
    const controller = new AbortController()

    async function loadActivities() {
      try {
        const data = await fetchActivities(filters, controller.signal)
        setActivities(data.activities)
        setSportTypes(data.sportTypes)
        setError(null)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError((err as Error).message)
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    void loadActivities()

    return () => {
      controller.abort()
    }
  }, [filters])

  // Fetches the latest activities from Strava and stores them in the database.
  async function handleSync() {
    setSyncing(true)
    setMessage(null)

    try {
      const res = await fetch('/api/strava/sync?maxPages=5', { method: 'POST' })

      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.message ?? `HTTP ${res.status}`)
      }

      const data = await res.json()
      setMessage({ text: `${data.added} added, ${data.updated} updated` })

      // New data may have arrived, so refresh the map and connection status.
      const [activityData, status] = await Promise.all([
        fetchActivities(filters),
        fetchStravaStatus(),
      ])
      setActivities(activityData.activities)
      setSportTypes(activityData.sportTypes)
      setStravaStatus(status)
    } catch (err) {
      setMessage({ text: `Error: ${(err as Error).message}`, isError: true })
    } finally {
      setSyncing(false)
    }
  }

  // Decode the polylines once and keep the result.
  const routes = useMemo(
    () =>
      activities
        .filter((a) => a.polyline)
        .map((a) => ({
          id: a.id,
          name: a.name,
          sportType: a.sportType,
          startDate: a.startDate,
          distanceKm: a.distanceKm,
          movingTimeMinutes: a.movingTimeMinutes,
          points: decodePolyline(a.polyline!),
        })),
    [activities],
  )

  if (loading) {
    return (
      <div className="state-screen">
        <div className="state-card">
          <svg className="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
          <span>Loading activities...</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="state-screen">
        <div className="state-card is-error">Error: {error}</div>
      </div>
    )
  }

  const isConnected = stravaStatus?.connected ?? false
  const hasActiveFilters = Boolean(filters.sportType || filters.from || filters.to)

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 17l6-6 4 4 8-8" />
              <path d="M17 7h4v4" />
            </svg>
          </span>
          <span>StravaHeatmap</span>
        </div>

        <span className="count-pill">
          {routes.length} {routes.length === 1 ? 'route' : 'routes'}
        </span>

        {isConnected && (
          <span className="status-badge">
            <span className="status-dot" aria-hidden="true" />
            {stravaStatus?.athleteName
              ? `Connected as ${stravaStatus.athleteName}`
              : 'Strava connected'}
          </span>
        )}

        {message && (
          <div className={`header-toast ${message.isError ? 'is-error' : ''}`} role="status">
            <span>{message.text}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss message"
              onClick={() => setMessage(null)}
            >
              ×
            </button>
          </div>
        )}

        <div className="header-actions">
          <a
            href="/api/strava/connect"
            className={`btn ${isConnected ? '' : 'btn-accent'}`}
          >
            {isConnected ? 'Reconnect' : 'Connect Strava'}
          </a>

          <button
            type="button"
            onClick={handleSync}
            disabled={syncing || !isConnected}
            title={isConnected ? undefined : 'Connect your Strava account first'}
            className="btn btn-primary"
          >
            <svg
              className={syncing ? 'spin' : undefined}
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            <span>{syncing ? 'Syncing...' : 'Sync'}</span>
          </button>

          <div className="segmented" role="group" aria-label="Map display mode">
            <button
              type="button"
              onClick={() => setMode('routes')}
              className={`segmented-btn ${mode === 'routes' ? 'is-active' : ''}`}
              aria-pressed={mode === 'routes'}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="6" cy="19" r="3" />
                <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
                <circle cx="18" cy="5" r="3" />
              </svg>
              <span>Routes</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('heat')}
              className={`segmented-btn ${mode === 'heat' ? 'is-active' : ''}`}
              aria-pressed={mode === 'heat'}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2c1 4-2 6-2 10a4 4 0 0 0 8 0c0-3-2-5-2-8 3 2 5 5 5 9a9 9 0 1 1-18 0c0-4 3-7 9-11z" />
              </svg>
              <span>Heatmap</span>
            </button>
          </div>
        </div>
      </header>

      <div className="filter-bar">
        <label className="filter-field">
          <span>Sport</span>
          <select
            className="filter-control"
            aria-label="Filter by sport type"
            value={filters.sportType}
            onChange={(e) => {
              setSelectedId(null)
              setFilters((prev) => ({ ...prev, sportType: e.target.value }))
            }}
          >
            <option value="">All sports</option>
            {sportTypes.map((type) => (
              <option key={type} value={type}>
                {formatSportType(type)}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span>From</span>
          <input
            className="filter-control"
            aria-label="From date"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => {
              setSelectedId(null)
              setFilters((prev) => ({ ...prev, from: e.target.value }))
            }}
          />
        </label>

        <label className="filter-field">
          <span>To</span>
          <input
            className="filter-control"
            aria-label="To date"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => {
              setSelectedId(null)
              setFilters((prev) => ({ ...prev, to: e.target.value }))
            }}
          />
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setSelectedId(null)
              setFilters(INITIAL_FILTERS)
            }}
          >
            × Clear filters
          </button>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {selectedId !== null && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSelectedId(null)}
            >
              Show all routes
            </button>
          )}
          <button
            type="button"
            className="btn"
            style={{ height: 30, fontSize: 12.5 }}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? 'Hide list' : 'Show list'}
          </button>
        </div>
      </div>

      <div className="main-workspace">
        {sidebarOpen && (
          <aside className="activity-sidebar" aria-label="Activity list">
            <div className="sidebar-header">
              <span>Activities</span>
              <span className="count-pill">{routes.length}</span>
            </div>

            <div className="activity-list">
              {routes.map((route) => {
                const isSelected = route.id === selectedId
                const dateLabel = new Date(route.startDate).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })

                return (
                  <button
                    key={route.id}
                    type="button"
                    className={`activity-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => setSelectedId(isSelected ? null : route.id)}
                  >
                    <div className="activity-title">
                      {route.name ?? 'Untitled activity'}
                    </div>
                    <div className="activity-meta">
                      <span>{route.sportType ? formatSportType(route.sportType) : 'Activity'}</span>
                      <span>·</span>
                      <span>{route.distanceKm} km</span>
                      <span>·</span>
                      <span>{route.movingTimeMinutes} min</span>
                    </div>
                    <div className="activity-date">{dateLabel}</div>
                  </button>
                )
              })}
            </div>
          </aside>
        )}

        <div className="map-stage">
          <RouteMap
            routes={routes}
            mode={mode}
            selectedId={selectedId}
            onSelectRoute={setSelectedId}
          />

          {routes.length === 0 && (
            <div className="map-empty-overlay">
              <div className="map-empty-card">
                <h2>
                  {hasActiveFilters ? 'No routes match your filters' : 'No GPS routes yet'}
                </h2>
                <p>
                  {hasActiveFilters
                    ? 'Try adjusting the sport type or date range.'
                    : isConnected
                      ? 'Click Sync to import your Strava activities onto the map.'
                      : 'Connect your Strava account and sync to see your routes.'}
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setSelectedId(null)
                      setFilters(INITIAL_FILTERS)
                    }}
                  >
                    Clear filters
                  </button>
                ) : !isConnected ? (
                  <a href="/api/strava/connect" className="btn btn-accent">
                    Connect Strava
                  </a>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSync}
                    disabled={syncing}
                  >
                    {syncing ? 'Syncing...' : 'Sync activities'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default App
