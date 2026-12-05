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
          points: decodePolyline(a.polyline!),
        })),
    [activities],
  )

  if (loading) return <p style={{ padding: 24 }}>Loading...</p>
  if (error) return <p style={{ padding: 24, color: '#b91c1c' }}>Error: {error}</p>

  const isConnected = stravaStatus?.connected ?? false
  const hasActiveFilters = Boolean(filters.sportType || filters.from || filters.to)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <header
        style={{
          padding: '12px 20px',
          borderBottom: '1px solid #e5e7eb',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <strong>StravaHeatmap</strong>
        <span style={{ color: '#6b7280' }}>{routes.length} routes</span>

        {isConnected && (
          <span style={{ color: '#059669', fontSize: 14 }}>
            {stravaStatus?.athleteName
              ? `Connected as ${stravaStatus.athleteName}`
              : 'Strava connected'}
          </span>
        )}

        {message && (
          <span style={{ color: message.isError ? '#b91c1c' : '#2563eb' }}>
            {message.text}
          </span>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <a
            href="/api/strava/connect"
            style={{
              padding: '6px 14px',
              border: isConnected ? '1px solid #d1d5db' : '1px solid #fc4c02',
              borderRadius: 4,
              textDecoration: 'none',
              fontSize: 14,
              background: isConnected ? '#ffffff' : '#fc4c02',
              color: isConnected ? 'inherit' : '#ffffff',
              fontWeight: isConnected ? undefined : 500,
            }}
          >
            {isConnected ? 'Reconnect Strava' : 'Connect Strava'}
          </a>

          <button
            onClick={handleSync}
            disabled={syncing || !isConnected}
            title={isConnected ? undefined : 'Connect your Strava account first'}
            style={{ padding: '6px 14px', cursor: syncing || !isConnected ? 'not-allowed' : 'pointer' }}
          >
            {syncing ? 'Syncing...' : 'Sync with Strava'}
          </button>

          <button
            onClick={() => setMode('routes')}
            disabled={mode === 'routes'}
            style={{ padding: '6px 14px', cursor: 'pointer' }}
          >
            Routes
          </button>

          <button
            onClick={() => setMode('heat')}
            disabled={mode === 'heat'}
            style={{ padding: '6px 14px', cursor: 'pointer' }}
          >
            Heatmap
          </button>
        </div>
      </header>

      <div
        style={{
          padding: '8px 20px',
          borderBottom: '1px solid #e5e7eb',
          background: '#f9fafb',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          fontSize: 14,
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#4b5563' }}>Sport</span>
          <select
            aria-label="Filter by sport type"
            value={filters.sportType}
            onChange={(e) => setFilters((prev) => ({ ...prev, sportType: e.target.value }))}
            style={{ padding: '4px 8px' }}
          >
            <option value="">All sports</option>
            {sportTypes.map((type) => (
              <option key={type} value={type}>
                {formatSportType(type)}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#4b5563' }}>From</span>
          <input
            aria-label="From date"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => setFilters((prev) => ({ ...prev, from: e.target.value }))}
            style={{ padding: '3px 8px' }}
          />
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#4b5563' }}>To</span>
          <input
            aria-label="To date"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => setFilters((prev) => ({ ...prev, to: e.target.value }))}
            style={{ padding: '3px 8px' }}
          />
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => setFilters(INITIAL_FILTERS)}
            style={{ padding: '4px 10px', cursor: 'pointer' }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 0 }}>
        <RouteMap routes={routes} mode={mode} />
      </div>
    </div>
  )
}

export default App
