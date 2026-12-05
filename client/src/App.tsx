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
  const [searchQuery, setSearchQuery] = useState('')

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
          location: a.location,
          points: decodePolyline(a.polyline!),
        })),
    [activities],
  )

  const hasPendingLocations = useMemo(
    () => activities.some((a) => a.hasRoute && !a.location),
    [activities],
  )

  // Poll gently while background reverse-geocoding fills in missing locations.
  useEffect(() => {
    if (!hasPendingLocations) return

    let attempts = 0
    const intervalId = window.setInterval(async () => {
      attempts += 1
      if (attempts > 15) {
        window.clearInterval(intervalId)
        return
      }

      try {
        const data = await fetchActivities(filters)
        setActivities(data.activities)
        setSportTypes(data.sportTypes)
      } catch {
        // Ignore transient polling errors; user can still use existing data.
      }
    }, 4000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [hasPendingLocations, filters])

  const visibleRoutes = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase()
    if (!query) return routes

    return routes.filter((route) => {
      const name = (route.name ?? '').toLocaleLowerCase()
      const sport = (route.sportType ?? '').toLocaleLowerCase()
      const formattedSport = route.sportType
        ? formatSportType(route.sportType).toLocaleLowerCase()
        : ''
      const location = (route.location ?? '').toLocaleLowerCase()
      return (
        name.includes(query) ||
        sport.includes(query) ||
        formattedSport.includes(query) ||
        location.includes(query)
      )
    })
  }, [routes, searchQuery])

  const activeSelectedId = useMemo(
    () => (visibleRoutes.some((r) => r.id === selectedId) ? selectedId : null),
    [visibleRoutes, selectedId],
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
  const hasActiveSearch = Boolean(searchQuery.trim())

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
          {visibleRoutes.length} {visibleRoutes.length === 1 ? 'route' : 'routes'}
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
          {activeSelectedId !== null && (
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
              <span className="count-pill">
                {hasActiveSearch ? `${visibleRoutes.length} / ${routes.length}` : routes.length}
              </span>
            </div>

            <div className="sidebar-search">
              <div className="search-input-wrap">
                <svg
                  className="search-icon"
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
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="text"
                  className="search-input"
                  aria-label="Search activities"
                  placeholder="Search by name, sport, or location..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {hasActiveSearch && (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            <div className="activity-list">
              {visibleRoutes.length === 0 ? (
                <div className="sidebar-empty">
                  <p>
                    {hasActiveSearch
                      ? `No activities match "${searchQuery.trim()}".`
                      : 'No activities with GPS data.'}
                  </p>
                  {hasActiveSearch && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setSearchQuery('')}
                    >
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                visibleRoutes.map((route) => {
                  const isSelected = route.id === activeSelectedId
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
                      <div className="activity-footer">
                        {route.location && (
                          <span className="activity-location">
                            <svg
                              width="11"
                              height="11"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                              <circle cx="12" cy="10" r="3" />
                            </svg>
                            <span>{route.location}</span>
                          </span>
                        )}
                        <span className="activity-date">{dateLabel}</span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </aside>
        )}

        <div className="map-stage">
          <RouteMap
            routes={visibleRoutes}
            mode={mode}
            selectedId={activeSelectedId}
            onSelectRoute={setSelectedId}
          />

          {visibleRoutes.length === 0 && (
            <div className="map-empty-overlay">
              <div className="map-empty-card">
                <h2>
                  {hasActiveSearch || hasActiveFilters
                    ? 'No routes match your filters'
                    : 'No GPS routes yet'}
                </h2>
                <p>
                  {hasActiveSearch || hasActiveFilters
                    ? 'Try adjusting your search or filter criteria.'
                    : isConnected
                      ? 'Click Sync to import your Strava activities onto the map.'
                      : 'Connect your Strava account and sync to see your routes.'}
                </p>
                {hasActiveSearch || hasActiveFilters ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setSelectedId(null)
                      setSearchQuery('')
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
