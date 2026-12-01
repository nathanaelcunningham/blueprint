import { center, exitPoint } from "./geometry"
import type { Connector, Point, Rect } from "./types"

export type Route = {
  id: string
  from: Point
  to: Point
  /** Where the label goes. Staggered along the line for connectors that run side by side. */
  mid: Point
  /** Direction of travel in radians, for the arrowhead. */
  angle: number
}

const FAN_SPACING = 22

/**
 * Labels of side-by-side connectors would overlap at the midpoint, so each is
 * moved along its line in proportion to its position in the group.
 */
function labelPoint(from: Point, to: Point, slot: number): Point {
  const t = Math.min(0.8, Math.max(0.2, 0.5 + slot * 0.3))
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

/**
 * Lays out connectors as straight lines between shape edges. Connectors that
 * join the same two shapes (in either direction) are spread apart so they do
 * not sit on top of each other.
 */
export function routeConnectors(
  connectors: readonly Connector[],
  rects: ReadonlyMap<string, Rect>,
): Route[] {
  const pairKey = (c: Connector) => (c.from < c.to ? `${c.from}|${c.to}` : `${c.to}|${c.from}`)
  const siblings = new Map<string, string[]>()
  for (const c of connectors) siblings.set(pairKey(c), [...(siblings.get(pairKey(c)) ?? []), c.id])

  const routes: Route[] = []
  for (const connector of connectors) {
    const fromRect = rects.get(connector.from)
    const toRect = rects.get(connector.to)
    if (!fromRect || !toRect || connector.from === connector.to) continue

    const a = center(fromRect)
    const b = center(toRect)
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length === 0) continue

    // Offset sideways relative to a direction that is the same for both
    // directions of a pair, so opposite connectors fan to opposite sides.
    const group = siblings.get(pairKey(connector)) ?? []
    const slot = group.indexOf(connector.id) - (group.length - 1) / 2
    const flip = connector.from < connector.to ? 1 : -1
    const normal = { x: (-(b.y - a.y) / length) * flip, y: ((b.x - a.x) / length) * flip }
    const shift = { x: normal.x * slot * FAN_SPACING, y: normal.y * slot * FAN_SPACING }

    const start = { x: a.x + shift.x, y: a.y + shift.y }
    const end = { x: b.x + shift.x, y: b.y + shift.y }
    const from = exitPoint(fromRect, start, end)
    const to = exitPoint(toRect, end, start)
    routes.push({
      id: connector.id,
      from,
      to,
      mid: labelPoint(from, to, slot * flip),
      angle: Math.atan2(to.y - from.y, to.x - from.x),
    })
  }
  return routes
}
