import { useEffect, useMemo } from 'react'
import { MapContainer, TileLayer, Polyline, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import type { RouteLine } from './types'
import HeatLayer from './HeatLayer'

export type MapMode = 'routes' | 'heat'

// Fits the map to the selected route, or all routes when none is selected.
function FitBounds({
    routes,
    selectedId,
}: {
    routes: RouteLine[]
    selectedId: number | null
}) {
    const map = useMap()

    useEffect(() => {
        const container = map.getContainer()
        const observer = new ResizeObserver(() => {
            map.invalidateSize()
        })
        observer.observe(container)
        return () => observer.disconnect()
    }, [map])

    useEffect(() => {
        if (routes.length === 0) return

        const targetRoutes =
            selectedId != null ? routes.filter((r) => r.id === selectedId) : routes

        const points = targetRoutes.flatMap((route) => route.points)
        if (points.length === 0) return

        map.fitBounds(points, {
            padding: [40, 40],
            maxZoom: selectedId != null ? 15 : undefined,
        })
    }, [map, routes, selectedId])

    return null
}

interface Props {
    routes: RouteLine[]
    mode: MapMode
    selectedId: number | null
    onSelectRoute: (id: number | null) => void
}

export default function RouteMap({
    routes,
    mode,
    selectedId,
    onSelectRoute,
}: Props) {
    // Collect every route's points into one list for the heatmap.
    const allPoints = useMemo(() => routes.flatMap((route) => route.points), [routes])

    return (
        <MapContainer
      center= { [41.01, 28.98]} // Istanbul; fitBounds takes over once routes load
    zoom = { 11}
    style = {{ height: '100%', width: '100%' }
}
    >
{/* Map tiles. OpenStreetMap is free, but attribution is required. */ }
    < TileLayer
attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
url = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
    />

{ mode === 'routes' &&
    routes.map((route) => {
        const isSelected = route.id === selectedId
        const hasSelection = selectedId != null

        return (
            <Polyline
              key= { route.id }
        positions = { route.points }
        eventHandlers = {{
            click: () => onSelectRoute(isSelected ? null : route.id),
              }
    }
              pathOptions = {{
        color: isSelected ? '#fc4c02' : '#e11d48',
        weight: isSelected ? 5 : 3,
        opacity: isSelected ? 1 : hasSelection ? 0.3 : 0.65,
    }}
            >
        <Tooltip sticky >
        <strong>{ route.name ?? 'Untitled activity' } </strong>
        { route.location && <div>{ route.location }</div> }
        <div>
                  { route.distanceKm } km · { route.movingTimeMinutes } min
    </div>
    </Tooltip>
    </Polyline>
    )
        })}

{ mode === 'heat' && <HeatLayer points={ allPoints } /> }

<FitBounds routes={ routes } selectedId = { selectedId } />
    </MapContainer>
  )
}