import { ChevronRight, LayoutGrid, Maximize } from "lucide-react"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { type Camera, DiagramCanvas, type DiagramHandle, type Point } from "@/diagram"
import { zoomAt } from "@/diagram/camera"
import {
  type ArchitectureDocument,
  isOpenablePart,
  NATS_HUB,
  panelId,
  ROOT_CANVAS,
  resolveInnerConnection,
} from "@/domain"
import { EventMap } from "@/panels/EventMap"
import {
  addNats,
  addNoteAt,
  addPanelAt,
  addPartAt,
  addRouteAt,
  addServiceAt,
  addTableAt,
  canPublish,
  canReactAcross,
  connectInner,
  defaultSize,
  moveOnCanvas,
  openHub,
  openPart,
  openService,
  parentLevel,
  removeElements,
  resizeOnCanvas,
} from "@/store/actions"
import { getDocument, useDocument } from "@/store/documentStore"
import {
  type Level,
  promptReaction,
  sameLevel,
  setLevel,
  setSelection,
  useUiStore,
} from "@/store/uiStore"
import { Palette, type Placing } from "./Palette"
import { ReactionDialog } from "./ReactionDialog"
import {
  partScene,
  rootScene,
  type Scene,
  type SceneShape,
  serviceScene,
  shapeIdFor,
} from "./scene"
import { renderSceneShape } from "./shapes/shapes"
import { SIZE, sizeOnCanvas } from "./sizes"

const ZOOM_MS = 300

function canvasIdOf(level: Level): string {
  if (level.type === "root") return ROOT_CANVAS
  return level.type === "hub" ? NATS_HUB : level.id
}

const EMPTY_SCENE: Scene = { canvasId: NATS_HUB, shapes: [], connectors: [] }

function placingSize(placing: Placing, level: Level) {
  if (placing.kind === "table") return { w: SIZE.table.w, h: 74 }
  if (placing.kind === "publishes" || placing.kind === "reacts") {
    const serviceId = level.type === "service" ? level.id : ""
    return defaultSize(serviceId, panelId(serviceId, placing.kind))
  }
  return SIZE[placing.kind]
}

/** Whether a level still refers to something that exists and can be opened. */
function levelExists(doc: ArchitectureDocument, level: Level): boolean {
  if (level.type === "root") return true
  if (level.type === "hub") return doc.nats
  if (level.type === "service") return doc.services.some((s) => s.id === level.id)
  const part = doc.parts.find((p) => p.id === level.id)
  return part !== undefined && isOpenablePart(part)
}

/** The levels from the system down to the given one. */
function pathTo(doc: ArchitectureDocument, level: Level): Level[] {
  const path: Level[] = []
  for (let current: Level | null = level; current; current = parentLevel(doc, current)) {
    path.unshift(current)
  }
  return path
}

/** The rectangle a shape occupies on a canvas, used as the target of a zoom. */
function rectOn(doc: ArchitectureDocument, canvasId: string, id: string) {
  const item = doc.canvases[canvasId]?.items[id]
  return item ? { x: item.x, y: item.y, ...sizeOnCanvas(doc, canvasId, id, item) } : null
}

/** What to do with the camera when a level appears. */
type Entrance =
  | { type: "fit" }
  /** Start slightly zoomed out and settle, as if arriving inside something. */
  | { type: "arrive" }
  /** Start zoomed into the shape that was just left and pull back to the remembered view. */
  | { type: "leave"; fromId: string }

/**
 * Shows one level of the architecture on the canvas and moves between levels:
 * zooming into a service, database or API swaps the canvas for that thing's
 * own, zooming out returns to the outer canvas where it was left.
 */
export function Workspace() {
  const doc = useDocument()
  const level = useUiStore((state) => state.level)
  const selection = useUiStore((state) => state.selection)
  const focusRequest = useUiStore((state) => state.focusRequest)
  const renameRequest = useUiStore((state) => state.renameRequest)

  // `level` is where the user wants to be; `shown` is what is on screen. They
  // differ for the duration of a transition.
  const [shown, setShown] = useState<Level>(level)
  const [faded, setFaded] = useState(false)
  const [placing, setPlacing] = useState<Placing | null>(null)
  const canvas = useRef<DiagramHandle>(null)
  const cameras = useRef(new Map<string, Camera>())
  const entrance = useRef<Entrance>({ type: "fit" })
  const transitioning = useRef(false)
  // The camera an entrance animation is heading for, while it is running.
  const settling = useRef<Camera | null>(null)

  const canvasId = canvasIdOf(shown)

  // A level that no longer exists (deleted, undone) falls back to the nearest one that does.
  useEffect(() => {
    if (levelExists(doc, level)) return
    const fallback = pathTo(doc, level)
      .slice(0, -1)
      .reverse()
      .find((candidate) => levelExists(doc, candidate))
    setLevel(fallback ?? { type: "root" }, { replace: true })
  }, [level, doc])

  // Leave the current level, then swap. The entrance runs once the new canvas is mounted.
  useEffect(() => {
    if (sameLevel(level, shown) || transitioning.current) return
    transitioning.current = true
    setPlacing(null)
    const handle = canvas.current
    const current = getDocument()
    const fromCanvas = canvasIdOf(shown)
    const parentOfTarget = parentLevel(current, level)
    const outward = pathTo(current, shown)
    const targetIndex = outward.findIndex((candidate) => sameLevel(candidate, level))

    const leave = async () => {
      setFaded(true)
      if (parentOfTarget && sameLevel(parentOfTarget, shown)) {
        // Zooming in: fly into the shape that is being opened.
        entrance.current = { type: "arrive" }
        const rect = rectOn(current, fromCanvas, canvasIdOf(level))
        if (handle) cameras.current.set(fromCanvas, handle.getCamera())
        if (handle && rect) {
          await handle.animateCamera(handle.cameraFor(rect, { padding: 0 }), ZOOM_MS)
        }
      } else if (targetIndex >= 0 && targetIndex < outward.length - 1) {
        // Zooming out, possibly several levels: land on the shape we came out of.
        const child = outward[targetIndex + 1]
        entrance.current = child ? { type: "leave", fromId: canvasIdOf(child) } : { type: "fit" }
        if (handle) {
          const size = handle.viewport()
          await handle.animateCamera(
            zoomAt(handle.getCamera(), { x: size.w / 2, y: size.h / 2 }, 0.5),
            ZOOM_MS * 0.7,
          )
        }
      } else {
        entrance.current = { type: "arrive" }
      }
      // Levels without a canvas of their own still get a moment to fade.
      if (!handle) await new Promise((resolve) => setTimeout(resolve, 150))
      setShown(level)
    }
    void leave()
  }, [level, shown])

  const canvasKey = `${doc.id}:${canvasId}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per mounted canvas
  useEffect(() => {
    const handle = canvas.current
    const plan = entrance.current
    transitioning.current = false
    setFaded(false)
    // Keyboard shortcuts should work right after a level change, unless the
    // user is typing somewhere else.
    if (!document.activeElement || document.activeElement === document.body) handle?.focus()
    if (!handle || plan.type === "fit") return

    // Wait a frame so the canvas has measured itself and fitted its content.
    const frame = requestAnimationFrame(() => {
      entrance.current = { type: "fit" }
      const size = handle.viewport()
      const middle = { x: size.w / 2, y: size.h / 2 }
      if (plan.type === "arrive") {
        const target = handle.cameraForContent()
        handle.setCamera(zoomAt(target, middle, 0.6))
        settling.current = target
        void handle.animateCamera(target, ZOOM_MS).then(() => {
          settling.current = null
        })
        return
      }
      const rect = rectOn(getDocument(), canvasId, plan.fromId)
      const target = cameras.current.get(canvasId) ?? handle.cameraForContent()
      if (rect) handle.setCamera(handle.cameraFor(rect, { padding: 0 }))
      settling.current = target
      void handle.animateCamera(target, ZOOM_MS).then(() => {
        settling.current = null
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [canvasKey])

  const scene = useMemo(() => {
    if (shown.type === "root") return rootScene(doc, selection)
    if (shown.type === "hub") return EMPTY_SCENE
    if (shown.type === "service") return serviceScene(doc, shown.id)
    return partScene(doc, shown.id)
  }, [doc, shown, selection])

  // Bring a requested element into view once it is on the visible level.
  const handledFocus = useRef(0)
  useEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest.token) return
    if (!sameLevel(level, shown) || transitioning.current) return
    const connector = scene.connectors.find((c) => c.id === focusRequest.id)
    const shapeId = shapeIdFor(doc, connector?.from ?? focusRequest.id)
    const shape = scene.shapes.find((s) => s.id === shapeId)
    const handle = canvas.current
    if (!shape || !handle) return
    handledFocus.current = focusRequest.token
    const frame = requestAnimationFrame(() => {
      const size = handle.viewport()
      // Centre at the zoom the view is settling to, not wherever an entrance animation is.
      const z = (settling.current ?? handle.getCamera()).z
      settling.current = null
      void handle.animateCamera(
        {
          x: size.w / 2 - (shape.x + shape.w / 2) * z,
          y: size.h / 2 - (shape.y + shape.h / 2) * z,
          z,
        },
        ZOOM_MS,
      )
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest, scene, level, shown, doc])

  const handledRename = useRef(0)
  useEffect(() => {
    if (!renameRequest || handledRename.current === renameRequest.token) return
    if (!scene.shapes.some((s) => s.id === renameRequest.id)) return
    handledRename.current = renameRequest.token
    canvas.current?.startEditing(renameRequest.id)
  }, [renameRequest, scene])

  const place = useCallback(
    (point: Point) => {
      if (!placing) return
      if (shown.type === "root") {
        if (placing.kind === "service") addServiceAt(point)
        else if (placing.kind === "hub") addNats(point)
      } else if (shown.type === "service") {
        if (placing.kind === "part") addPartAt(shown.id, placing.partKind, point)
        else if (placing.kind === "note") addNoteAt(shown.id, point)
        else if (placing.kind === "publishes" || placing.kind === "reacts")
          addPanelAt(shown.id, placing.kind, point)
      } else if (shown.type === "part") {
        if (placing.kind === "table") addTableAt(shown.id, point)
        else if (placing.kind === "route") addRouteAt(shown.id, point)
      }
      setPlacing(null)
    },
    [placing, shown],
  )

  const canConnect = useCallback(
    (fromId: string, toId: string) =>
      shown.type === "root"
        ? canReactAcross(getDocument(), fromId, toId)
        : resolveInnerConnection(getDocument(), canvasId, fromId, toId) !== null,
    [shown, canvasId],
  )

  const connect = useCallback(
    (fromId: string, toId: string) => {
      if (shown.type === "root") promptReaction(fromId, toId)
      else connectInner(canvasId, fromId, toId)
    },
    [shown, canvasId],
  )

  const open = useCallback(
    (id: string) => {
      if (shown.type === "root") return id === NATS_HUB ? openHub() : openService(id)
      if (shown.type === "hub" || id === shown.id) return
      const part = getDocument().parts.find((p) => p.id === id)
      if (part && isOpenablePart(part)) openPart(id)
      else canvas.current?.startEditing(id)
    },
    [shown],
  )

  const crumbs = pathTo(doc, level)
  const crumbLabel = (crumb: Level) => {
    if (crumb.type === "root") return { name: "All services", color: undefined }
    if (crumb.type === "hub") return { name: "NATS JetStream", color: undefined }
    if (crumb.type === "service") {
      const service = doc.services.find((s) => s.id === crumb.id)
      return { name: service?.name || "Unnamed", color: service?.color }
    }
    return { name: doc.parts.find((p) => p.id === crumb.id)?.name || "Unnamed", color: undefined }
  }

  return (
    <div className="relative size-full overflow-hidden">
      {shown.type === "hub" ? (
        <div className={`diagram-swap ${faded ? "diagram--faded" : ""}`}>
          <EventMap />
        </div>
      ) : (
        <DiagramCanvas<SceneShape>
          key={canvasKey}
          ref={canvas}
          className={faded ? "diagram--faded" : undefined}
          shapes={scene.shapes}
          connectors={scene.connectors}
          renderShape={renderSceneShape}
          selection={selection}
          onSelectionChange={setSelection}
          canConnect={canConnect}
          onConnect={connect}
          onConnectToEmpty={(fromId, point) => {
            if (shown.type === "root" && canPublish(getDocument(), fromId)) {
              promptReaction(fromId, addServiceAt(point))
            }
          }}
          onMove={(changes) => moveOnCanvas(canvasId, changes)}
          onResize={(id, rect) => resizeOnCanvas(canvasId, id, rect)}
          onDelete={removeElements}
          onOpen={open}
          onEscape={() => {
            const parent = parentLevel(getDocument(), shown)
            if (parent) setLevel(parent)
          }}
          placing={placing ? placingSize(placing, shown) : null}
          onPlace={place}
          onCancelPlace={() => setPlacing(null)}
        />
      )}

      <nav
        aria-label="Breadcrumb"
        className="absolute top-3 left-3 flex items-center gap-0.5 rounded-xl border bg-background/95 p-1 shadow-sm backdrop-blur"
      >
        {crumbs.map((crumb, index) => {
          const { name, color } = crumbLabel(crumb)
          const last = index === crumbs.length - 1
          return (
            <Fragment key={canvasIdOf(crumb)}>
              {index > 0 && <ChevronRight className="size-4 text-muted-foreground" />}
              <Button
                variant="ghost"
                size="sm"
                disabled={last}
                aria-current={last ? "page" : undefined}
                onClick={() => setLevel(crumb)}
                className="disabled:opacity-100"
              >
                {crumb.type === "root" && <LayoutGrid />}
                {color && (
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
                )}
                {name}
              </Button>
            </Fragment>
          )
        })}
      </nav>

      {shown.type !== "hub" && (
        <div className="absolute top-3 right-3 rounded-xl border bg-background/95 p-1 shadow-sm backdrop-blur">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom to fit"
            title="Zoom to fit"
            onClick={() => {
              const handle = canvas.current
              if (handle) void handle.animateCamera(handle.cameraForContent(), ZOOM_MS)
            }}
          >
            <Maximize />
          </Button>
        </div>
      )}

      {scene.shapes.length === 0 && shown.type === "part" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="rounded-xl border bg-card px-5 py-3 text-muted-foreground text-sm shadow-sm">
            Nothing defined here yet. Pick the tool below and click the canvas.
          </p>
        </div>
      )}

      {shown.type !== "hub" && (
        <div className="-translate-x-1/2 absolute bottom-4 left-1/2 flex flex-col items-center gap-2">
          {placing && (
            <span className="rounded-full bg-foreground px-3 py-1 text-background text-xs shadow">
              Click on the canvas to place it. Esc cancels.
            </span>
          )}
          <Palette
            doc={doc}
            level={shown}
            placing={placing}
            onPick={(next) => {
              setPlacing(next)
              canvas.current?.focus()
            }}
          />
        </div>
      )}

      <ReactionDialog />
    </div>
  )
}
