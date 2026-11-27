import { panBy } from "./camera"
import { boundsOf, contains, distance, intersects, rectFromPoints, resizeRect } from "./geometry"
import { type Guide, snapMove } from "./snapping"
import type { Camera, Point, Rect, ResizeHandle, Shape } from "./types"

/**
 * The pointer interaction state machine, kept free of DOM and React so it can
 * be tested directly. Each transition returns the next gesture plus the
 * effects the canvas should carry out.
 */

export type Target =
  | { kind: "canvas" }
  | { kind: "shape"; id: string }
  | { kind: "connector"; id: string }
  | { kind: "resize"; id: string; handle: ResizeHandle }
  | { kind: "connect"; id: string }

export type PointerInput = {
  screen: Point
  world: Point
  shift: boolean
  /** True for middle button or while the space bar is held. */
  pan: boolean
}

export type Context = {
  shapes: readonly Shape[]
  selection: readonly string[]
  camera: Camera
  canConnect: (fromId: string, toId: string) => boolean
}

export type Gesture =
  | { kind: "idle" }
  | { kind: "pan"; startScreen: Point; startCamera: Camera }
  | { kind: "press"; target: "canvas" | "shape"; id: string | null; start: PointerInput }
  | {
      kind: "move"
      ids: string[]
      startWorld: Point
      delta: Point
      guides: Guide[]
    }
  | { kind: "marquee"; startWorld: Point; rect: Rect; base: string[] }
  | { kind: "resize"; id: string; handle: ResizeHandle; startWorld: Point; rect: Rect }
  | { kind: "connect"; fromId: string; point: Point; overId: string | null; valid: boolean }

export type Effect =
  | { type: "select"; ids: string[] }
  | { type: "move"; changes: { id: string; x: number; y: number }[] }
  | { type: "resize"; id: string; rect: Rect }
  | { type: "connect"; fromId: string; toId: string }
  | { type: "connectToEmpty"; fromId: string; point: Point }
  | { type: "camera"; camera: Camera }

export type Step = { gesture: Gesture; effects: Effect[] }

export const IDLE: Gesture = { kind: "idle" }

const DRAG_THRESHOLD = 4
const SNAP_DISTANCE = 6

const step = (gesture: Gesture, ...effects: Effect[]): Step => ({ gesture, effects })
const toggle = (ids: readonly string[], id: string) =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]

export function pointerDown(ctx: Context, target: Target, input: PointerInput): Step {
  if (input.pan) return step({ kind: "pan", startScreen: input.screen, startCamera: ctx.camera })

  switch (target.kind) {
    case "resize": {
      const shape = ctx.shapes.find((s) => s.id === target.id)
      if (!shape) return step(IDLE)
      const { x, y, w, h } = shape
      return step({
        kind: "resize",
        id: shape.id,
        handle: target.handle,
        startWorld: input.world,
        rect: { x, y, w, h },
      })
    }
    case "connect":
      return step({
        kind: "connect",
        fromId: target.id,
        point: input.world,
        overId: null,
        valid: false,
      })
    case "connector":
      return step(IDLE, {
        type: "select",
        ids: input.shift ? toggle(ctx.selection, target.id) : [target.id],
      })
    case "shape": {
      const press: Gesture = { kind: "press", target: "shape", id: target.id, start: input }
      if (input.shift) return step(press, { type: "select", ids: toggle(ctx.selection, target.id) })
      if (ctx.selection.includes(target.id)) return step(press)
      return step(press, { type: "select", ids: [target.id] })
    }
    case "canvas":
      return step({ kind: "press", target: "canvas", id: null, start: input })
  }
}

function moveStep(ctx: Context, ids: string[], startWorld: Point, input: PointerInput): Step {
  const raw = { x: input.world.x - startWorld.x, y: input.world.y - startWorld.y }
  const moving = ctx.shapes.filter((s) => ids.includes(s.id))
  const bounds = boundsOf(moving)
  if (!bounds) return step(IDLE)
  const others = ctx.shapes.filter((s) => !ids.includes(s.id))
  const snap = snapMove(
    { ...bounds, x: bounds.x + raw.x, y: bounds.y + raw.y },
    others,
    SNAP_DISTANCE / ctx.camera.z,
  )
  return step({
    kind: "move",
    ids,
    startWorld,
    delta: { x: raw.x + snap.dx, y: raw.y + snap.dy },
    guides: snap.guides,
  })
}

function marqueeStep(ctx: Context, startWorld: Point, base: string[], input: PointerInput): Step {
  const rect = rectFromPoints(startWorld, input.world)
  const hits = ctx.shapes.filter((s) => intersects(s, rect)).map((s) => s.id)
  const ids = [...new Set([...base, ...hits])]
  return step({ kind: "marquee", startWorld, rect, base }, { type: "select", ids })
}

function minSize(shape: Shape) {
  return { w: shape.minW ?? 80, h: shape.minH ?? 48 }
}

export function pointerMove(gesture: Gesture, ctx: Context, input: PointerInput): Step {
  switch (gesture.kind) {
    case "idle":
      return step(gesture)
    case "pan": {
      const delta = {
        x: input.screen.x - gesture.startScreen.x,
        y: input.screen.y - gesture.startScreen.y,
      }
      return step(gesture, { type: "camera", camera: panBy(gesture.startCamera, delta) })
    }
    case "press": {
      if (distance(input.screen, gesture.start.screen) < DRAG_THRESHOLD) return step(gesture)
      if (gesture.target === "canvas") {
        const base = gesture.start.shift ? [...ctx.selection] : []
        return marqueeStep(ctx, gesture.start.world, base, input)
      }
      // A shift-click may just have deselected the pressed shape; then nothing moves.
      if (!gesture.id || !ctx.selection.includes(gesture.id)) return step(IDLE)
      const ids = ctx.shapes.filter((s) => ctx.selection.includes(s.id)).map((s) => s.id)
      return moveStep(ctx, ids, gesture.start.world, input)
    }
    case "move":
      return moveStep(ctx, gesture.ids, gesture.startWorld, input)
    case "marquee":
      return marqueeStep(ctx, gesture.startWorld, gesture.base, input)
    case "resize": {
      const shape = ctx.shapes.find((s) => s.id === gesture.id)
      if (!shape) return step(IDLE)
      const delta = {
        x: input.world.x - gesture.startWorld.x,
        y: input.world.y - gesture.startWorld.y,
      }
      return step({ ...gesture, rect: resizeRect(shape, gesture.handle, delta, minSize(shape)) })
    }
    case "connect": {
      // Later shapes are drawn on top, so the last hit is the one under the pointer.
      const over = [...ctx.shapes]
        .reverse()
        .find((s) => s.id !== gesture.fromId && s.connectable !== false && contains(s, input.world))
      return step({
        ...gesture,
        point: input.world,
        overId: over?.id ?? null,
        valid: over ? ctx.canConnect(gesture.fromId, over.id) : false,
      })
    }
  }
}

export function pointerUp(gesture: Gesture, ctx: Context, input: PointerInput): Step {
  switch (gesture.kind) {
    case "press": {
      if (gesture.target === "canvas") {
        return input.shift ? step(IDLE) : step(IDLE, { type: "select", ids: [] })
      }
      // A plain click on one of several selected shapes narrows the selection to it.
      if (gesture.id && !gesture.start.shift && ctx.selection.length > 1) {
        return step(IDLE, { type: "select", ids: [gesture.id] })
      }
      return step(IDLE)
    }
    case "move": {
      const { delta } = gesture
      if (Math.round(delta.x) === 0 && Math.round(delta.y) === 0) return step(IDLE)
      const changes = ctx.shapes
        .filter((s) => gesture.ids.includes(s.id))
        .map((s) => ({ id: s.id, x: Math.round(s.x + delta.x), y: Math.round(s.y + delta.y) }))
      return step(IDLE, { type: "move", changes })
    }
    case "resize": {
      const r = gesture.rect
      const rect = {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.w),
        h: Math.round(r.h),
      }
      return step(IDLE, { type: "resize", id: gesture.id, rect })
    }
    case "connect": {
      if (gesture.overId && gesture.valid) {
        return step(IDLE, { type: "connect", fromId: gesture.fromId, toId: gesture.overId })
      }
      if (!gesture.overId) {
        return step(IDLE, { type: "connectToEmpty", fromId: gesture.fromId, point: input.world })
      }
      return step(IDLE)
    }
    default:
      return step(IDLE)
  }
}

/** Shapes as they should be drawn while a move or resize is in progress. */
export function previewShapes<S extends Shape>(shapes: readonly S[], gesture: Gesture): S[] {
  if (gesture.kind === "move") {
    return shapes.map((s) =>
      gesture.ids.includes(s.id) ? { ...s, x: s.x + gesture.delta.x, y: s.y + gesture.delta.y } : s,
    )
  }
  if (gesture.kind === "resize") {
    return shapes.map((s) => (s.id === gesture.id ? { ...s, ...gesture.rect } : s))
  }
  return [...shapes]
}
