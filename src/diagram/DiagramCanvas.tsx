import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  easeInOut,
  fitRect,
  lerpCamera,
  panBy,
  rectToScreen,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from "./camera"
import { routeConnectors } from "./connectors"
import { boundsOf, center, exitPoint } from "./geometry"
import {
  type Context,
  type Effect,
  type Gesture,
  IDLE,
  type PointerInput,
  pointerDown,
  pointerMove,
  pointerUp,
  previewShapes,
  type Target,
} from "./gesture"
import type { Camera, Connector, Point, Rect, ResizeHandle, Shape } from "./types"

export type ShapeRenderState = {
  selected: boolean
  /** True while the shape's name is being edited in place. */
  editing: boolean
  stopEditing: () => void
}

export type DiagramHandle = {
  getCamera: () => Camera
  setCamera: (camera: Camera) => void
  /** Resolves when the animation has finished. */
  animateCamera: (camera: Camera, durationMs?: number) => Promise<void>
  viewport: () => { w: number; h: number }
  /** The camera that fits a world rectangle, without applying it. */
  cameraFor: (rect: Rect, options?: { padding?: number; maxZoom?: number }) => Camera
  /** The camera that shows everything, without applying it. */
  cameraForContent: () => Camera
  /** World position at the middle of the visible area. */
  viewCenter: () => Point
  startEditing: (id: string) => void
  focus: () => void
}

export type DiagramCanvasProps<S extends Shape> = {
  ref?: Ref<DiagramHandle>
  shapes: readonly S[]
  connectors: readonly Connector[]
  renderShape: (shape: S, state: ShapeRenderState) => ReactNode
  selection: readonly string[]
  onSelectionChange: (ids: string[]) => void
  /** Camera to start with. Without one the content is fitted into view. */
  initialCamera?: Camera
  canConnect?: (fromId: string, toId: string) => boolean
  onMove?: (changes: { id: string; x: number; y: number }[]) => void
  onResize?: (id: string, rect: Rect) => void
  onConnect?: (fromId: string, toId: string) => void
  onConnectToEmpty?: (fromId: string, point: Point) => void
  onDelete?: (ids: string[]) => void
  /** Double-click or Enter on a shape. */
  onOpen?: (id: string) => void
  /** Escape with nothing selected and nothing in progress. */
  onEscape?: () => void
  /** While set, the next click on the canvas places something of this size. */
  placing?: { w: number; h: number } | null
  onPlace?: (point: Point) => void
  onCancelPlace?: () => void
  className?: string
  children?: ReactNode
}

const GRID = 24
const HANDLE_SIDES = [
  { dx: 0.5, dy: 0 },
  { dx: 1, dy: 0.5 },
  { dx: 0.5, dy: 1 },
  { dx: 0, dy: 0.5 },
] as const
const RESIZE_CORNERS: { handle: ResizeHandle; dx: number; dy: number; cursor: string }[] = [
  { handle: "nw", dx: 0, dy: 0, cursor: "nwse-resize" },
  { handle: "ne", dx: 1, dy: 0, cursor: "nesw-resize" },
  { handle: "se", dx: 1, dy: 1, cursor: "nwse-resize" },
  { handle: "sw", dx: 0, dy: 1, cursor: "nesw-resize" },
]

/** Controls inside shapes keep their normal behaviour instead of starting a gesture. */
const isInteractive = (element: Element) =>
  element.closest("input, textarea, select, button, a, [contenteditable=true]") !== null

function resolveTarget(element: Element): Target {
  const resize = element.closest<HTMLElement>("[data-resize]")
  if (resize?.dataset.resize && resize.dataset.id) {
    return { kind: "resize", id: resize.dataset.id, handle: resize.dataset.resize as ResizeHandle }
  }
  const connect = element.closest<HTMLElement>("[data-connect]")
  if (connect?.dataset.connect) return { kind: "connect", id: connect.dataset.connect }
  const connector = element.closest<HTMLElement>("[data-connector-id]")
  if (connector?.dataset.connectorId)
    return { kind: "connector", id: connector.dataset.connectorId }
  const shape = element.closest<HTMLElement>("[data-shape-id]")
  if (shape?.dataset.shapeId) return { kind: "shape", id: shape.dataset.shapeId }
  return { kind: "canvas" }
}

/**
 * An infinite canvas of shapes and connectors. It owns the camera and all
 * pointer and keyboard interaction, but none of the data: the scene comes in
 * through props and every change is reported back as an intent.
 */
export function DiagramCanvas<S extends Shape>({
  ref,
  shapes,
  connectors,
  renderShape,
  selection,
  onSelectionChange,
  initialCamera,
  canConnect,
  onMove,
  onResize,
  onConnect,
  onConnectToEmpty,
  onDelete,
  onOpen,
  onEscape,
  placing,
  onPlace,
  onCancelPlace,
  className,
  children,
}: DiagramCanvasProps<S>) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState<{ w: number; h: number } | null>(null)
  const [camera, setCameraState] = useState<Camera>(initialCamera ?? { x: 0, y: 0, z: 1 })
  const [gesture, setGesture] = useState<Gesture>(IDLE)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [pointer, setPointer] = useState<Point | null>(null)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const animation = useRef(0)

  // Event handlers read the latest values through this ref, so they never act
  // on a stale scene between renders.
  const live = useRef({ shapes, selection, camera, gesture, viewport, canConnect })
  live.current = { shapes, selection, camera, gesture, viewport, canConnect }

  const setCamera = useCallback((next: Camera) => {
    live.current.camera = next
    setCameraState(next)
  }, [])

  const updateGesture = useCallback((next: Gesture) => {
    live.current.gesture = next
    setGesture(next)
  }, [])

  // Track the element size, and fit the content once it is known.
  const fitted = useRef(initialCamera !== undefined)
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => setViewport({ w: root.clientWidth, h: root.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  const cameraForContent = useCallback((): Camera => {
    const { shapes, viewport } = live.current
    const bounds = boundsOf(shapes)
    if (!bounds || !viewport) return { x: (viewport?.w ?? 0) / 2, y: (viewport?.h ?? 0) / 2, z: 1 }
    return fitRect(bounds, viewport, { padding: 72, maxZoom: 1 })
  }, [])

  useLayoutEffect(() => {
    if (fitted.current || !viewport) return
    fitted.current = true
    setCamera(cameraForContent())
  }, [viewport, cameraForContent, setCamera])

  const animateCamera = useCallback(
    (target: Camera, durationMs = 320) =>
      new Promise<void>((resolve) => {
        const run = ++animation.current
        const from = live.current.camera
        const size = live.current.viewport ?? { w: 1, h: 1 }
        const started = performance.now()
        const tick = (now: number) => {
          if (run !== animation.current) return resolve()
          const t = Math.min(1, (now - started) / durationMs)
          setCamera(t === 1 ? target : lerpCamera(from, target, easeInOut(t), size))
          if (t < 1) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      }),
    [setCamera],
  )

  useImperativeHandle(
    ref,
    () => ({
      getCamera: () => live.current.camera,
      setCamera: (next) => {
        animation.current++
        setCamera(next)
      },
      animateCamera,
      viewport: () => live.current.viewport ?? { w: 0, h: 0 },
      cameraFor: (rect, options) => fitRect(rect, live.current.viewport ?? { w: 1, h: 1 }, options),
      cameraForContent,
      viewCenter: () => {
        const size = live.current.viewport ?? { w: 0, h: 0 }
        return screenToWorld(live.current.camera, { x: size.w / 2, y: size.h / 2 })
      },
      startEditing: setEditingId,
      focus: () => rootRef.current?.focus({ preventScroll: true }),
    }),
    [animateCamera, cameraForContent, setCamera],
  )

  const context = (): Context => ({
    shapes: live.current.shapes,
    selection: live.current.selection,
    camera: live.current.camera,
    canConnect: live.current.canConnect ?? (() => false),
  })

  const inputFrom = (
    event: { clientX: number; clientY: number; shiftKey: boolean },
    pan = false,
  ) => {
    const bounds = rootRef.current?.getBoundingClientRect()
    const screen = { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) }
    const input: PointerInput = {
      screen,
      world: screenToWorld(live.current.camera, screen),
      shift: event.shiftKey,
      pan,
    }
    return input
  }

  const run = (effects: Effect[]) => {
    for (const effect of effects) {
      switch (effect.type) {
        case "select":
          live.current.selection = effect.ids
          onSelectionChange(effect.ids)
          break
        case "camera":
          setCamera(effect.camera)
          break
        case "move":
          onMove?.(effect.changes)
          break
        case "resize":
          onResize?.(effect.id, effect.rect)
          break
        case "connect":
          onConnect?.(effect.fromId, effect.toId)
          break
        case "connectToEmpty":
          onConnectToEmpty?.(effect.fromId, effect.point)
          break
      }
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const element = event.target as Element
    if (isInteractive(element)) return
    if (event.button !== 0 && event.button !== 1) return

    animation.current++
    setEditingId(null)
    rootRef.current?.focus({ preventScroll: true })
    const pan = event.button === 1 || spaceHeld
    const input = inputFrom(event, pan)

    if (placing && !pan) {
      onPlace?.(input.world)
      return
    }

    event.currentTarget.setPointerCapture(event.pointerId)
    const step = pointerDown(context(), resolveTarget(element), input)
    updateGesture(step.gesture)
    run(step.effects)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const input = inputFrom(event)
    if (placing) setPointer(input.world)

    const current = live.current.gesture
    if (current.kind === "idle") {
      const target = resolveTarget(event.target as Element)
      const hovered = target.kind === "shape" || target.kind === "connect" ? target.id : null
      if (hovered !== hoverId) setHoverId(hovered)
      return
    }
    const step = pointerMove(current, context(), input)
    updateGesture(step.gesture)
    run(step.effects)
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = live.current.gesture
    if (current.kind === "idle") return
    const step = pointerUp(current, context(), inputFrom(event))
    updateGesture(step.gesture)
    run(step.effects)
  }

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    // Pointer capture retargets click events to the canvas itself, so the
    // element under the pointer has to be looked up.
    const element = document.elementFromPoint(event.clientX, event.clientY)
    if (!element || !rootRef.current?.contains(element) || isInteractive(element)) return
    const target = resolveTarget(element)
    if (target.kind !== "shape") return
    if (element.closest("[data-edit-trigger]")) setEditingId(target.id)
    else onOpen?.(target.id)
  }

  // Wheel needs a non-passive listener to stop the page from scrolling or zooming.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onWheel = (event: WheelEvent) => {
      // Scrollable content inside a shape scrolls normally while it has focus.
      const scroller = (event.target as Element).closest("[data-scrollable]")
      if (scroller?.contains(document.activeElement) && !event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      animation.current++
      const bounds = root.getBoundingClientRect()
      const at = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      const current = live.current.camera
      if (event.ctrlKey || event.metaKey) {
        setCamera(zoomAt(current, at, Math.exp(-event.deltaY * 0.01)))
      } else {
        setCamera(panBy(current, { x: -event.deltaX, y: -event.deltaY }))
      }
    }
    root.addEventListener("wheel", onWheel, { passive: false })
    return () => root.removeEventListener("wheel", onWheel)
  }, [setCamera])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    const { shapes, selection, gesture } = live.current
    const selectedShapes = shapes.filter((s) => selection.includes(s.id))
    const command = event.metaKey || event.ctrlKey

    if (event.key === " ") {
      event.preventDefault()
      setSpaceHeld(true)
    } else if (event.key === "Escape") {
      if (placing) onCancelPlace?.()
      else if (gesture.kind !== "idle") updateGesture(IDLE)
      else if (selection.length > 0) onSelectionChange([])
      else onEscape?.()
    } else if (event.key === "Delete" || event.key === "Backspace") {
      const locked = new Set(shapes.filter((s) => s.deletable === false).map((s) => s.id))
      const ids = selection.filter((id) => !locked.has(id))
      if (ids.length > 0) onDelete?.(ids)
    } else if (command && event.key.toLowerCase() === "a") {
      event.preventDefault()
      onSelectionChange(shapes.map((s) => s.id))
    } else if (event.key === "F2" && selectedShapes.length === 1 && selectedShapes[0]) {
      setEditingId(selectedShapes[0].id)
    } else if (event.key === "Enter" && selectedShapes.length === 1 && selectedShapes[0]) {
      onOpen?.(selectedShapes[0].id)
    } else if (event.key.startsWith("Arrow") && selectedShapes.length > 0 && !command) {
      event.preventDefault()
      const distance = event.shiftKey ? 10 : 1
      const dx = event.key === "ArrowLeft" ? -distance : event.key === "ArrowRight" ? distance : 0
      const dy = event.key === "ArrowUp" ? -distance : event.key === "ArrowDown" ? distance : 0
      onMove?.(selectedShapes.map((s) => ({ id: s.id, x: s.x + dx, y: s.y + dy })))
    }
  }

  const stopEditing = useCallback(() => {
    setEditingId(null)
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  const visible = useMemo(() => previewShapes(shapes, gesture), [shapes, gesture])
  const rects = useMemo(() => new Map<string, Rect>(visible.map((s) => [s.id, s])), [visible])
  const routes = useMemo(() => routeConnectors(connectors, rects), [connectors, rects])
  const connectorById = useMemo(() => new Map(connectors.map((c) => [c.id, c])), [connectors])
  const selected = useMemo(() => new Set(selection), [selection])

  const idle = gesture.kind === "idle"
  const single = selection.length === 1 ? visible.find((s) => s.id === selection[0]) : undefined
  const handleOwner =
    idle && !placing && canConnect
      ? visible.find((s) => s.id === (hoverId ?? single?.id) && s.connectable !== false)
      : undefined
  const connectFrom = gesture.kind === "connect" ? rects.get(gesture.fromId) : undefined
  const connectOver =
    gesture.kind === "connect" && gesture.overId ? rects.get(gesture.overId) : undefined

  const cursor =
    gesture.kind === "pan"
      ? "grabbing"
      : spaceHeld
        ? "grab"
        : placing || gesture.kind === "connect"
          ? "crosshair"
          : gesture.kind === "move"
            ? "grabbing"
            : "default"

  const worldTransform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})`
  const svgTransform = `translate(${camera.x} ${camera.y}) scale(${camera.z})`
  const outline = (rect: Rect, extra: React.SVGProps<SVGRectElement> = {}) => {
    const s = rectToScreen(camera, rect)
    return <rect x={s.x - 3} y={s.y - 3} width={s.w + 6} height={s.h + 6} rx={10} {...extra} />
  }

  return (
    <div
      ref={rootRef}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so it can receive keyboard shortcuts
      tabIndex={0}
      role="application"
      aria-label="Diagram canvas"
      className={`diagram ${className ?? ""}`}
      style={{
        cursor,
        backgroundSize: `${GRID * camera.z}px ${GRID * camera.z}px`,
        backgroundPosition: `${camera.x}px ${camera.y}px`,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => updateGesture(IDLE)}
      onPointerLeave={() => {
        setHoverId(null)
        setPointer(null)
      }}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      onKeyUp={(event) => event.key === " " && setSpaceHeld(false)}
      onBlur={() => setSpaceHeld(false)}
    >
      <svg className="diagram__layer" aria-hidden="true">
        <g transform={svgTransform}>
          {routes.map((route) => {
            const connector = connectorById.get(route.id)
            if (!connector) return null
            const isSelected = selected.has(route.id)
            const color = connector.color ?? "var(--diagram-line)"
            const head = 9
            const tip = route.to
            const wing = (offset: number) =>
              `${tip.x - head * Math.cos(route.angle + offset)},${tip.y - head * Math.sin(route.angle + offset)}`
            return (
              <g key={route.id} opacity={connector.dimmed ? 0.15 : 1}>
                <line
                  x1={route.from.x}
                  y1={route.from.y}
                  x2={tip.x - (head - 2) * Math.cos(route.angle)}
                  y2={tip.y - (head - 2) * Math.sin(route.angle)}
                  stroke={color}
                  strokeWidth={isSelected ? 3 : 1.75}
                  strokeDasharray={connector.dashed ? "6 5" : undefined}
                  strokeLinecap="round"
                />
                <polygon points={`${tip.x},${tip.y} ${wing(0.45)} ${wing(-0.45)}`} fill={color} />
                {connector.selectable !== false && (
                  <line
                    data-connector-id={route.id}
                    x1={route.from.x}
                    y1={route.from.y}
                    x2={tip.x}
                    y2={tip.y}
                    stroke="transparent"
                    strokeWidth={16}
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                  />
                )}
              </g>
            )
          })}
        </g>
      </svg>

      <div className="diagram__world" style={{ transform: worldTransform }}>
        {routes.map((route) => {
          const connector = connectorById.get(route.id)
          if (!connector?.label) return null
          return (
            <div
              key={route.id}
              data-connector-id={connector.selectable === false ? undefined : route.id}
              className="diagram__label"
              data-selected={selected.has(route.id) || undefined}
              style={{
                left: route.mid.x,
                top: route.mid.y,
                opacity: connector.dimmed ? 0.2 : 1,
                borderColor: connector.color,
              }}
            >
              {connector.label}
            </div>
          )
        })}
        {visible.map((shape) => (
          <div
            key={shape.id}
            data-shape-id={shape.id}
            className="diagram__shape"
            style={{
              left: shape.x,
              top: shape.y,
              width: shape.w,
              height: shape.h,
              opacity: shape.dimmed ? 0.3 : 1,
            }}
          >
            {renderShape(shape, {
              selected: selected.has(shape.id),
              editing: editingId === shape.id,
              stopEditing,
            })}
          </div>
        ))}
      </div>

      <svg className="diagram__layer" aria-hidden="true">
        {visible
          .filter((s) => selected.has(s.id))
          .map((s) => (
            <g key={s.id}>
              {outline(s, { fill: "none", stroke: "var(--diagram-accent)", strokeWidth: 2 })}
            </g>
          ))}

        {gesture.kind === "move" &&
          gesture.guides.map((guide) => {
            const a = worldToScreen(
              camera,
              guide.axis === "x" ? { x: guide.at, y: guide.from } : { x: guide.from, y: guide.at },
            )
            const b = worldToScreen(
              camera,
              guide.axis === "x" ? { x: guide.at, y: guide.to } : { x: guide.to, y: guide.at },
            )
            return (
              <line
                key={`${guide.axis}${guide.at}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="var(--diagram-guide)"
                strokeWidth={1}
              />
            )
          })}

        {gesture.kind === "marquee" &&
          (() => {
            const s = rectToScreen(camera, gesture.rect)
            return (
              <rect
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.h}
                fill="var(--diagram-accent)"
                fillOpacity={0.08}
                stroke="var(--diagram-accent)"
                strokeWidth={1}
              />
            )
          })()}

        {gesture.kind === "connect" &&
          connectFrom &&
          (() => {
            const start = worldToScreen(
              camera,
              exitPoint(connectFrom, center(connectFrom), gesture.point),
            )
            const end = worldToScreen(camera, gesture.point)
            const tone = gesture.overId
              ? gesture.valid
                ? "var(--diagram-valid)"
                : "var(--diagram-invalid)"
              : "var(--diagram-accent)"
            return (
              <>
                {connectOver &&
                  outline(connectOver, { fill: "none", stroke: tone, strokeWidth: 2.5 })}
                <line
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={tone}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
                <circle cx={end.x} cy={end.y} r={4} fill={tone} />
              </>
            )
          })()}

        {placing &&
          pointer &&
          (() => {
            const s = rectToScreen(camera, {
              x: pointer.x - placing.w / 2,
              y: pointer.y - placing.h / 2,
              ...placing,
            })
            return (
              <rect
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.h}
                rx={10}
                fill="var(--diagram-accent)"
                fillOpacity={0.08}
                stroke="var(--diagram-accent)"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
            )
          })()}

        {handleOwner &&
          HANDLE_SIDES.map((side) => {
            const p = worldToScreen(camera, {
              x: handleOwner.x + handleOwner.w * side.dx,
              y: handleOwner.y + handleOwner.h * side.dy,
            })
            return (
              <circle
                key={`${side.dx}${side.dy}`}
                data-connect={handleOwner.id}
                className="diagram__connect-handle"
                cx={p.x}
                cy={p.y}
                r={6}
              />
            )
          })}

        {idle &&
          single?.resizable &&
          RESIZE_CORNERS.map((corner) => {
            const p = worldToScreen(camera, {
              x: single.x + single.w * corner.dx,
              y: single.y + single.h * corner.dy,
            })
            return (
              <rect
                key={corner.handle}
                data-resize={corner.handle}
                data-id={single.id}
                className="diagram__resize-handle"
                x={p.x + (corner.dx ? 3 : -3) - 5}
                y={p.y + (corner.dy ? 3 : -3) - 5}
                width={10}
                height={10}
                rx={2}
                style={{ cursor: corner.cursor }}
              />
            )
          })}
      </svg>

      {children}
    </div>
  )
}
