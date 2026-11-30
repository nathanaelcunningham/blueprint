import { boundsOf, intersects, type Point, type Rect } from "@/diagram"
import {
  type ArchitectureDocument,
  isOpenablePart,
  NATS_HUB,
  type Placement,
  publishesPanelId,
  ROOT_CANVAS,
  reactsPanelId,
  setPlacements,
} from "@/domain"
import { SIZE, sizeOnCanvas } from "./sizes"

const MARGIN = 20

/** Rectangles of everything already placed on a canvas. */
export function occupiedRects(doc: ArchitectureDocument, canvasId: string): Rect[] {
  return Object.entries(doc.canvases[canvasId]?.items ?? {}).map(([id, placement]) => ({
    x: placement.x,
    y: placement.y,
    ...sizeOnCanvas(doc, canvasId, id, placement),
  }))
}

/** Steps from `start` until a rectangle of the given size no longer overlaps anything. */
export function findFreeSpot(
  occupied: readonly Rect[],
  size: { w: number; h: number },
  start: Point,
  step: Point = { x: 0, y: size.h + MARGIN },
): Point {
  const position = { ...start }
  const padded = (r: Rect) => ({
    x: r.x - MARGIN / 2,
    y: r.y - MARGIN / 2,
    w: r.w + MARGIN,
    h: r.h + MARGIN,
  })
  for (let guard = 0; guard < 500; guard++) {
    const candidate = padded({ ...position, ...size })
    if (!occupied.some((r) => intersects(candidate, r))) break
    position.x += step.x
    position.y += step.y
  }
  return position
}

/** Where each kind of thing starts out inside a service, as loose columns and rows. */
const REGION = {
  overview: { x: 0, y: 0 },
  reacts: { x: 440, y: 0 },
  publishes: { x: 860, y: 0 },
  note: { x: 1280, y: 0 },
  part: { x: 0, y: 380 },
} as const

const TABLES_PER_ROW = 3

/** A free spot for something new of the given kind inside a service. */
export function spotInService(
  doc: ArchitectureDocument,
  serviceId: string,
  kind: keyof typeof REGION,
  size: { w: number; h: number },
): Point {
  const occupied = occupiedRects(doc, serviceId)
  // Parts run in a row, spaced so connector labels fit between them.
  if (kind === "part") {
    return findFreeSpot(occupied, size, REGION.part, { x: size.w + 90, y: 0 })
  }
  return findFreeSpot(occupied, size, REGION[kind])
}

/**
 * A free spot for a new table or route inside a database or API. Tables fill
 * rows of three; routes stack in a single column like a list.
 */
export function spotInPart(
  doc: ArchitectureDocument,
  partId: string,
  kind: "table" | "route",
  size: { w: number; h: number },
): Point {
  const occupied = occupiedRects(doc, partId)
  if (kind === "route")
    return findFreeSpot(occupied, size, { x: 0, y: 0 }, { x: 0, y: size.h + 12 })
  for (let row = 0; row < 200; row++) {
    for (let column = 0; column < TABLES_PER_ROW; column++) {
      const start = { x: column * (size.w + 110), y: row * 260 }
      // Take the first grid cell that is free as it is.
      const spot = findFreeSpot(occupied, size, start)
      if (spot.y === start.y) return spot
    }
  }
  return findFreeSpot(occupied, size, { x: 0, y: 0 })
}

/**
 * First layout of the system level: NATS runs through the middle like a bus,
 * with half of the services above it and half below.
 */
function busLayout(count: number): { services: Point[]; hub: Point } {
  const step = SIZE.service.w + 70
  const top = Math.ceil(count / 2)
  const bottom = count - top
  const width = (n: number) => (n > 0 ? n * step - 70 : 0)
  const total = Math.max(width(top), width(bottom), SIZE.hub.w)
  const hubY = SIZE.service.h + 120
  const row = (n: number, y: number) =>
    Array.from({ length: n }, (_, index) => ({
      x: Math.round((total - width(n)) / 2 + index * step),
      y,
    }))
  return {
    services: [...row(top, 0), ...row(bottom, hubY + SIZE.hub.h + 120)],
    hub: { x: Math.round((total - SIZE.hub.w) / 2), y: hubY },
  }
}

/**
 * Gives a position to everything that has none: a document's first open, a
 * hand-written import, or a file upgraded from an older version. Things that
 * are already placed never move.
 */
export function placeMissing(doc: ArchitectureDocument): ArchitectureDocument {
  let next = doc

  const root = next.canvases[ROOT_CANVAS]?.items ?? {}
  const unplaced = next.services.filter((s) => !root[s.id])
  if (Object.keys(root).length === 0) {
    const layout = busLayout(unplaced.length)
    next = setPlacements(next, ROOT_CANVAS, {
      ...(next.nats ? { [NATS_HUB]: layout.hub } : {}),
      ...Object.fromEntries(
        unplaced.map((service, index) => [service.id, layout.services[index] ?? { x: 0, y: 0 }]),
      ),
    })
  } else {
    const occupied = occupiedRects(next, ROOT_CANVAS)
    const placements: Record<string, Placement> = {}
    for (const service of unplaced) {
      const spot = findFreeSpot(
        occupied,
        SIZE.service,
        { x: 0, y: 0 },
        { x: SIZE.service.w + 60, y: 0 },
      )
      placements[service.id] = spot
      occupied.push({ ...spot, ...SIZE.service })
    }
    if (next.nats && !root[NATS_HUB]) {
      // Start from the middle of what is there and move down until it fits.
      const bounds = boundsOf(occupied) ?? { x: 0, y: 0, w: 0, h: 0 }
      placements[NATS_HUB] = findFreeSpot(occupied, SIZE.hub, {
        x: Math.round(bounds.x + bounds.w / 2 - SIZE.hub.w / 2),
        y: Math.round(bounds.y + bounds.h / 2 - SIZE.hub.h / 2),
      })
    }
    next = setPlacements(next, ROOT_CANVAS, placements)
  }

  for (const service of doc.services) {
    const members: { id: string; kind: keyof typeof REGION }[] = [
      { id: service.id, kind: "overview" },
      ...(service.usesEvents
        ? [
            { id: reactsPanelId(service.id), kind: "reacts" as const },
            { id: publishesPanelId(service.id), kind: "publishes" as const },
          ]
        : []),
      ...next.parts
        .filter((p) => p.serviceId === service.id)
        .map((p) => ({ id: p.id, kind: "part" as const })),
      ...next.notes
        .filter((n) => n.serviceId === service.id)
        .map((n) => ({ id: n.id, kind: "note" as const })),
    ]
    for (const member of members) {
      if (next.canvases[service.id]?.items[member.id]) continue
      const size = sizeOnCanvas(next, service.id, member.id)
      const spot = spotInService(next, service.id, member.kind, size)
      const resizable = member.kind === "overview" || member.kind === "note"
      next = setPlacements(next, service.id, {
        [member.id]: resizable ? { ...spot, ...size } : spot,
      })
    }
  }

  for (const part of doc.parts.filter(isOpenablePart)) {
    const members = [
      ...next.tables
        .filter((t) => t.partId === part.id)
        .map((t) => ({ id: t.id, kind: "table" as const })),
      ...next.routes
        .filter((r) => r.partId === part.id)
        .map((r) => ({ id: r.id, kind: "route" as const })),
    ]
    for (const member of members) {
      if (next.canvases[part.id]?.items[member.id]) continue
      const size = sizeOnCanvas(next, part.id, member.id)
      next = setPlacements(next, part.id, {
        [member.id]: spotInPart(next, part.id, member.kind, size),
      })
    }
  }

  return next
}
