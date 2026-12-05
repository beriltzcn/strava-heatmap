// Shape of the data returned by the backend's /api/activities endpoint.

export interface ActivitySummary {
  id: number
  name: string | null
  sportType: string | null
  startDate: string
  distanceKm: number
  movingTimeMinutes: number
  elevationGainMeters: number
  hasRoute: boolean
  polyline: string | null
  location: string | null
}

export interface ActivitiesResponse {
  count: number
  sportTypes: string[]
  activities: ActivitySummary[]
}

export interface ActivityFilters {
  sportType: string
  from: string
  to: string
}

export interface StravaStatus {
  connected: boolean
  athleteId?: number
  athleteName?: string | null
  expiresAt?: string
}

// A single route ready to be drawn on the map.
export interface RouteLine {
    id: number
    name: string | null
    sportType: string | null
    startDate: string
    distanceKm: number
    movingTimeMinutes: number
    location: string | null
    points: [number, number][]
}
