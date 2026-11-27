import type { Camera, Point, Rect } from "./types"

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 4

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

export function screenToWorld(camera: Camera, p: Point): Point {
  return { x: (p.x - camera.x) / camera.z, y: (p.y - camera.y) / camera.z }
}

export function worldToScreen(camera: Camera, p: Point): Point {
  return { x: p.x * camera.z + camera.x, y: p.y * camera.z + camera.y }
}

export function rectToScreen(camera: Camera, r: Rect): Rect {
  const origin = worldToScreen(camera, r)
  return { x: origin.x, y: origin.y, w: r.w * camera.z, h: r.h * camera.z }
}

export function panBy(camera: Camera, delta: Point): Camera {
  return { ...camera, x: camera.x + delta.x, y: camera.y + delta.y }
}

/** Zooms by a factor while keeping the world point under `screenPoint` fixed. */
export function zoomAt(camera: Camera, screenPoint: Point, factor: number): Camera {
  const z = clampZoom(camera.z * factor)
  const world = screenToWorld(camera, screenPoint)
  return { x: screenPoint.x - world.x * z, y: screenPoint.y - world.y * z, z }
}

/** The camera that centres a world rectangle in the viewport with some padding. */
export function fitRect(
  rect: Rect,
  viewport: { w: number; h: number },
  options: { padding?: number; maxZoom?: number } = {},
): Camera {
  const padding = options.padding ?? 48
  const availableW = Math.max(1, viewport.w - padding * 2)
  const availableH = Math.max(1, viewport.h - padding * 2)
  const z = clampZoom(
    Math.min(
      options.maxZoom ?? MAX_ZOOM,
      availableW / Math.max(1, rect.w),
      availableH / Math.max(1, rect.h),
    ),
  )
  return {
    x: viewport.w / 2 - (rect.x + rect.w / 2) * z,
    y: viewport.h / 2 - (rect.y + rect.h / 2) * z,
    z,
  }
}

/**
 * Interpolates between two cameras. Zoom moves on a logarithmic scale and the
 * viewport centre moves in world space, which is what makes a zoom feel like
 * travelling towards a point rather than sliding.
 */
export function lerpCamera(
  from: Camera,
  to: Camera,
  t: number,
  viewport: { w: number; h: number },
): Camera {
  const z = from.z * (to.z / from.z) ** t
  const mid = { x: viewport.w / 2, y: viewport.h / 2 }
  const a = screenToWorld(from, mid)
  const b = screenToWorld(to, mid)
  const focus = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  return { x: mid.x - focus.x * z, y: mid.y - focus.y * z, z }
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
