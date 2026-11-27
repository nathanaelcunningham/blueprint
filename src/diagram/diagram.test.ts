import { describe, expect, it } from "vitest"
import { fitRect, lerpCamera, screenToWorld, worldToScreen, zoomAt } from "./camera"
import { routeConnectors } from "./connectors"
import { boundsOf, exitPoint, resizeRect } from "./geometry"
import {
  type Context,
  type Gesture,
  IDLE,
  type PointerInput,
  pointerDown,
  pointerMove,
  pointerUp,
  previewShapes,
} from "./gesture"
import { snapMove } from "./snapping"
import type { Camera, Shape } from "./types"

const shape = (id: string, x: number, y: number, extra: Partial<Shape> = {}): Shape => ({
  id,
  type: "box",
  x,
  y,
  w: 100,
  h: 50,
  data: null,
  ...extra,
})

describe("camera", () => {
  const camera: Camera = { x: 40, y: -20, z: 2 }

  it("converts between screen and world", () => {
    const world = screenToWorld(camera, { x: 240, y: 180 })
    expect(world).toEqual({ x: 100, y: 100 })
    expect(worldToScreen(camera, world)).toEqual({ x: 240, y: 180 })
  })

  it("zooms around the pointer and clamps", () => {
    const pointer = { x: 300, y: 200 }
    const before = screenToWorld(camera, pointer)
    const zoomed = zoomAt(camera, pointer, 1.5)
    expect(zoomed.z).toBe(3)
    expect(screenToWorld(zoomed, pointer).x).toBeCloseTo(before.x)
    expect(screenToWorld(zoomed, pointer).y).toBeCloseTo(before.y)
    expect(zoomAt(camera, pointer, 100).z).toBe(4)
    expect(zoomAt(camera, pointer, 0.0001).z).toBe(0.1)
  })

  it("fits a rectangle centred within the padding", () => {
    const viewport = { w: 1000, h: 600 }
    const fitted = fitRect({ x: 100, y: 100, w: 400, h: 400 }, viewport, { padding: 50 })
    expect(fitted.z).toBe(1.25)
    expect(worldToScreen(fitted, { x: 300, y: 300 })).toEqual({ x: 500, y: 300 })
    expect(fitRect({ x: 0, y: 0, w: 10, h: 10 }, viewport, { maxZoom: 1 }).z).toBe(1)
  })

  it("interpolates from one camera to the other", () => {
    const viewport = { w: 800, h: 600 }
    const to: Camera = { x: -500, y: -300, z: 0.5 }
    expect(lerpCamera(camera, to, 0, viewport)).toEqual(camera)
    const end = lerpCamera(camera, to, 1, viewport)
    expect(end.x).toBeCloseTo(to.x)
    expect(end.y).toBeCloseTo(to.y)
    expect(end.z).toBeCloseTo(to.z)
    expect(lerpCamera(camera, to, 0.5, viewport).z).toBeCloseTo(1)
  })
})

describe("geometry", () => {
  const rect = { x: 0, y: 0, w: 100, h: 50 }

  it("finds where a line leaves a rectangle", () => {
    expect(exitPoint(rect, { x: 50, y: 25 }, { x: 250, y: 25 })).toEqual({ x: 100, y: 25 })
    expect(exitPoint(rect, { x: 50, y: 25 }, { x: 50, y: -100 })).toEqual({ x: 50, y: 0 })
    expect(exitPoint(rect, { x: 500, y: 25 }, { x: 0, y: 0 })).toEqual({ x: 500, y: 25 })
  })

  it("resizes from a corner and respects the minimum size", () => {
    const min = { w: 40, h: 20 }
    expect(resizeRect(rect, "se", { x: 20, y: 10 }, min)).toEqual({ x: 0, y: 0, w: 120, h: 60 })
    expect(resizeRect(rect, "nw", { x: 20, y: 10 }, min)).toEqual({ x: 20, y: 10, w: 80, h: 40 })
    expect(resizeRect(rect, "nw", { x: 500, y: 500 }, min)).toEqual({ x: 60, y: 30, w: 40, h: 20 })
  })

  it("computes bounds", () => {
    expect(boundsOf([])).toBeNull()
    expect(boundsOf([rect, { x: 200, y: -10, w: 10, h: 10 }])).toEqual({
      x: 0,
      y: -10,
      w: 210,
      h: 60,
    })
  })
})

describe("snapping", () => {
  const other = { x: 300, y: 0, w: 100, h: 50 }

  it("aligns edges within the threshold and reports guides", () => {
    const result = snapMove({ x: 0, y: 4, w: 100, h: 50 }, [other], 6)
    expect(result).toMatchObject({ dx: 0, dy: -4 })
    expect(result.guides).toEqual([{ axis: "y", at: 0, from: 0, to: 400 }])
  })

  it("aligns centres and leaves distant shapes alone", () => {
    expect(snapMove({ x: 327, y: 200, w: 40, h: 40 }, [other], 6)).toMatchObject({ dx: 3, dy: 0 })
    expect(snapMove({ x: 0, y: 200, w: 100, h: 50 }, [other], 6).guides).toEqual([])
  })
})

describe("connectors", () => {
  const rects = new Map([
    ["a", { x: 0, y: 0, w: 100, h: 50 }],
    ["b", { x: 300, y: 0, w: 100, h: 50 }],
  ])

  it("runs between the facing edges", () => {
    const [route] = routeConnectors([{ id: "c", from: "a", to: "b" }], rects)
    expect(route).toMatchObject({ from: { x: 100, y: 25 }, to: { x: 300, y: 25 }, angle: 0 })
    expect(route?.mid).toEqual({ x: 200, y: 25 })
  })

  it("fans out connectors between the same pair, including opposite directions", () => {
    const routes = routeConnectors(
      [
        { id: "c1", from: "a", to: "b" },
        { id: "c2", from: "b", to: "a" },
      ],
      rects,
    )
    const ys = routes.map((r) => r.from.y)
    expect(ys[0]).not.toBe(ys[1])
    expect(Math.abs((ys[0] ?? 0) - (ys[1] ?? 0))).toBe(22)
    // Labels are staggered along the lines so they do not sit on top of each other.
    const labelXs = routes.map((r) => r.mid.x).sort((a, b) => a - b)
    expect(labelXs).toEqual([170, 230])
  })

  it("skips connectors with a missing end", () => {
    expect(routeConnectors([{ id: "c", from: "a", to: "gone" }], rects)).toEqual([])
  })
})

describe("gestures", () => {
  const shapes = [shape("a", 0, 0), shape("b", 300, 0), shape("c", 0, 300, { connectable: false })]
  const ctx = (selection: string[] = [], extra: Partial<Context> = {}): Context => ({
    shapes,
    selection,
    camera: { x: 0, y: 0, z: 1 },
    canConnect: () => true,
    ...extra,
  })
  const at = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    screen: { x, y },
    world: { x, y },
    shift: false,
    pan: false,
    ...extra,
  })

  it("selects on press and narrows a multi-selection on click", () => {
    const down = pointerDown(ctx(), { kind: "shape", id: "a" }, at(10, 10))
    expect(down.effects).toEqual([{ type: "select", ids: ["a"] }])

    const multi = ctx(["a", "b"])
    const press = pointerDown(multi, { kind: "shape", id: "a" }, at(10, 10))
    expect(press.effects).toEqual([])
    expect(pointerUp(press.gesture, multi, at(10, 10)).effects).toEqual([
      { type: "select", ids: ["a"] },
    ])
  })

  it("toggles with shift", () => {
    const added = pointerDown(ctx(["a"]), { kind: "shape", id: "b" }, at(310, 10, { shift: true }))
    expect(added.effects).toEqual([{ type: "select", ids: ["a", "b"] }])
    const removed = pointerDown(
      ctx(["a", "b"]),
      { kind: "shape", id: "b" },
      at(310, 10, { shift: true }),
    )
    expect(removed.effects).toEqual([{ type: "select", ids: ["a"] }])
  })

  it("moves the whole selection as one change after a drag threshold", () => {
    const selected = ctx(["a", "b"])
    let gesture: Gesture = pointerDown(selected, { kind: "shape", id: "a" }, at(10, 10)).gesture
    gesture = pointerMove(gesture, selected, at(12, 11)).gesture
    expect(gesture.kind).toBe("press")
    gesture = pointerMove(gesture, selected, at(60, 130)).gesture
    expect(gesture.kind).toBe("move")
    expect(previewShapes(shapes, gesture).find((s) => s.id === "b")).toMatchObject({
      x: 350,
      y: 120,
    })
    expect(pointerUp(gesture, selected, at(60, 130)).effects).toEqual([
      {
        type: "move",
        changes: [
          { id: "a", x: 50, y: 120 },
          { id: "b", x: 350, y: 120 },
        ],
      },
    ])
  })

  it("snaps a moving shape to its neighbours", () => {
    const selected = ctx(["b"])
    let gesture: Gesture = pointerDown(selected, { kind: "shape", id: "b" }, at(310, 10)).gesture
    gesture = pointerMove(gesture, selected, at(310, 313)).gesture
    expect(gesture).toMatchObject({ kind: "move", delta: { x: 0, y: 300 } })
    expect(gesture.kind === "move" && gesture.guides).toHaveLength(1)
  })

  it("clears the selection on an empty click and marquee-selects on a drag", () => {
    const press = pointerDown(ctx(["a"]), { kind: "canvas" }, at(200, 200))
    expect(pointerUp(press.gesture, ctx(["a"]), at(200, 200)).effects).toEqual([
      { type: "select", ids: [] },
    ])
    const drag = pointerMove(press.gesture, ctx(["a"]), at(350, -20))
    expect(drag.gesture.kind).toBe("marquee")
    expect(drag.effects).toEqual([{ type: "select", ids: ["b"] }])
    const additive = pointerDown(ctx(["a"]), { kind: "canvas" }, at(200, 200, { shift: true }))
    expect(
      pointerMove(additive.gesture, ctx(["a"]), at(350, -20, { shift: true })).effects,
    ).toEqual([{ type: "select", ids: ["a", "b"] }])
  })

  it("resizes with a minimum size", () => {
    const start = pointerDown(ctx(["a"]), { kind: "resize", id: "a", handle: "se" }, at(100, 50))
    const moved = pointerMove(start.gesture, ctx(["a"]), at(60, 10))
    expect(pointerUp(moved.gesture, ctx(["a"]), at(60, 10)).effects).toEqual([
      { type: "resize", id: "a", rect: { x: 0, y: 0, w: 80, h: 48 } },
    ])
  })

  it("connects to a valid target and reports drops on empty canvas", () => {
    const start = pointerDown(ctx(), { kind: "connect", id: "a" }, at(100, 25))
    const over = pointerMove(start.gesture, ctx(), at(320, 20))
    expect(over.gesture).toMatchObject({ overId: "b", valid: true })
    expect(pointerUp(over.gesture, ctx(), at(320, 20)).effects).toEqual([
      { type: "connect", fromId: "a", toId: "b" },
    ])

    const empty = pointerMove(start.gesture, ctx(), at(200, 200))
    expect(pointerUp(empty.gesture, ctx(), at(200, 200)).effects).toEqual([
      { type: "connectToEmpty", fromId: "a", point: { x: 200, y: 200 } },
    ])
  })

  it("does not connect to refused or unconnectable targets", () => {
    const refusing = ctx([], { canConnect: () => false })
    const start = pointerDown(refusing, { kind: "connect", id: "a" }, at(100, 25))
    const over = pointerMove(start.gesture, refusing, at(320, 20))
    expect(pointerUp(over.gesture, refusing, at(320, 20)).effects).toEqual([])
    expect(pointerMove(start.gesture, ctx(), at(20, 320)).gesture).toMatchObject({ overId: null })
  })

  it("pans the camera with the pan modifier", () => {
    const start = pointerDown(ctx(), { kind: "shape", id: "a" }, at(10, 10, { pan: true }))
    expect(start.effects).toEqual([])
    expect(pointerMove(start.gesture, ctx(), at(40, -5, { pan: true })).effects).toEqual([
      { type: "camera", camera: { x: 30, y: -15, z: 1 } },
    ])
    expect(pointerUp(start.gesture, ctx(), at(40, -5)).gesture).toBe(IDLE)
  })
})
