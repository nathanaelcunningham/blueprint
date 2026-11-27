import type { Point, Rect, ResizeHandle } from "./types"

export const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  }
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function contains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
}

/** The smallest rectangle around all given rectangles, or null for none. */
export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const r of rects) {
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.w)
    maxY = Math.max(maxY, r.y + r.h)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/**
 * Where the segment from a point inside the rectangle towards `target` leaves
 * the rectangle. Returns `inside` itself when it is not actually inside.
 */
export function exitPoint(rect: Rect, inside: Point, target: Point): Point {
  const dx = target.x - inside.x
  const dy = target.y - inside.y
  if ((dx === 0 && dy === 0) || !contains(rect, inside)) return inside

  let t = Number.POSITIVE_INFINITY
  if (dx > 0) t = Math.min(t, (rect.x + rect.w - inside.x) / dx)
  if (dx < 0) t = Math.min(t, (rect.x - inside.x) / dx)
  if (dy > 0) t = Math.min(t, (rect.y + rect.h - inside.y) / dy)
  if (dy < 0) t = Math.min(t, (rect.y - inside.y) / dy)
  return { x: inside.x + dx * t, y: inside.y + dy * t }
}

/** Resizes by dragging a corner, keeping the opposite corner fixed and a minimum size. */
export function resizeRect(
  rect: Rect,
  handle: ResizeHandle,
  delta: Point,
  min: { w: number; h: number },
): Rect {
  const west = handle === "nw" || handle === "sw"
  const north = handle === "nw" || handle === "ne"
  const w = Math.max(min.w, rect.w + (west ? -delta.x : delta.x))
  const h = Math.max(min.h, rect.h + (north ? -delta.y : delta.y))
  return {
    x: west ? rect.x + rect.w - w : rect.x,
    y: north ? rect.y + rect.h - h : rect.y,
    w,
    h,
  }
}
