import type { Rect } from "./types"

/** A line drawn while dragging to show what the moving shapes aligned with. */
export type Guide = { axis: "x" | "y"; at: number; from: number; to: number }

type Axis = { start: (r: Rect) => number; size: (r: Rect) => number }
const X: Axis = { start: (r) => r.x, size: (r) => r.w }
const Y: Axis = { start: (r) => r.y, size: (r) => r.h }

const anchors = (r: Rect, axis: Axis) => [
  axis.start(r),
  axis.start(r) + axis.size(r) / 2,
  axis.start(r) + axis.size(r),
]

function snapAxis(moving: Rect, others: readonly Rect[], axis: Axis, threshold: number) {
  let best: { offset: number; at: number } | null = null
  for (const other of others) {
    for (const target of anchors(other, axis)) {
      for (const source of anchors(moving, axis)) {
        const offset = target - source
        if (Math.abs(offset) <= threshold && (!best || Math.abs(offset) < Math.abs(best.offset))) {
          best = { offset, at: target }
        }
      }
    }
  }
  return best
}

/**
 * Nudges a moving rectangle so its edges or centre line up with nearby
 * rectangles, and reports guide lines for every alignment that results.
 */
export function snapMove(
  moving: Rect,
  others: readonly Rect[],
  threshold: number,
): { dx: number; dy: number; guides: Guide[] } {
  const sx = snapAxis(moving, others, X, threshold)
  const sy = snapAxis(moving, others, Y, threshold)
  const snapped = { ...moving, x: moving.x + (sx?.offset ?? 0), y: moving.y + (sy?.offset ?? 0) }

  const guides: Guide[] = []
  const collect = (axis: Axis, cross: Axis, name: Guide["axis"], at: number | undefined) => {
    if (at === undefined) return
    const aligned = others.filter((o) => anchors(o, axis).some((a) => Math.abs(a - at) < 0.01))
    const spans = [snapped, ...aligned]
    guides.push({
      axis: name,
      at,
      from: Math.min(...spans.map((r) => cross.start(r))),
      to: Math.max(...spans.map((r) => cross.start(r) + cross.size(r))),
    })
  }
  collect(X, Y, "x", sx?.at)
  collect(Y, X, "y", sy?.at)

  return { dx: sx?.offset ?? 0, dy: sy?.offset ?? 0, guides }
}
