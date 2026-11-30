import type { Point } from "@/diagram"
import {
  type ArchitectureDocument,
  addEvent,
  addForeignKey,
  addLink,
  addNote,
  addPanel,
  addPart,
  addRoute,
  addService,
  addStream,
  addTable,
  createEvent,
  createLink,
  createNote,
  createPart,
  createRoute,
  createService,
  createStream,
  createSubscription,
  createTable,
  enableNats,
  findEntity,
  homeCanvasOf,
  isOpenablePart,
  NATS_HUB,
  type PanelKind,
  type PartKind,
  panelId,
  panelKind,
  panelOwner,
  removeEvent,
  removeLink,
  removeNats,
  removeNote,
  removePanel,
  removePart,
  removeRoute,
  removeService,
  removeStream,
  removeTable,
  resolveInnerConnection,
  setPlacements,
  subscribe,
  suggestStream,
  unsubscribe,
} from "@/domain"
import { placeMissing, spotInPart } from "@/scenes/placement"
import { SIZE, sizeOnCanvas, tableHeight } from "@/scenes/sizes"
import { applyToDocument, getDocument } from "./documentStore"
import {
  type Level,
  requestFocus,
  requestRename,
  setLevel,
  setSelection,
  useUiStore,
} from "./uiStore"

/**
 * User-level commands. Each one composes domain operations into a single
 * undoable step and updates the selection where that helps the user continue.
 */

const centred = (point: Point, size: { w: number; h: number }) => ({
  x: Math.round(point.x - size.w / 2),
  y: Math.round(point.y - size.h / 2),
})

function selectNew(id: string): void {
  setSelection([id])
  requestRename(id)
}

/** The level that shows a canvas. */
export function levelForCanvas(doc: ArchitectureDocument, canvasId: string): Level {
  if (doc.services.some((s) => s.id === canvasId)) return { type: "service", id: canvasId }
  if (doc.parts.some((p) => p.id === canvasId)) return { type: "part", id: canvasId }
  return canvasId === NATS_HUB ? { type: "hub" } : { type: "root" }
}

/** The level one step out, or null at the system level. */
export function parentLevel(doc: ArchitectureDocument, level: Level): Level | null {
  if (level.type === "root") return null
  if (level.type === "service" || level.type === "hub") return { type: "root" }
  const serviceId = doc.parts.find((p) => p.id === level.id)?.serviceId
  return serviceId ? { type: "service", id: serviceId } : { type: "root" }
}

/** Shows an element: switches to the canvas it lives on, selects it and scrolls to it. */
export function focusOn(id: string): void {
  const canvasId = homeCanvasOf(getDocument(), id)
  if (!canvasId) return
  setLevel(levelForCanvas(getDocument(), canvasId))
  setSelection([id])
  requestFocus(id)
}

export function openService(id: string): void {
  if (!getDocument().services.some((s) => s.id === id)) return
  setLevel({ type: "service", id })
}

/** Opens a database or API to define its tables or routes. */
export function openPart(id: string): void {
  const part = getDocument().parts.find((p) => p.id === id)
  if (!part || !isOpenablePart(part)) return
  setLevel({ type: "part", id })
}

/** Opens NATS JetStream to see streams and who reacts to which event. */
export function openHub(): void {
  setLevel({ type: "hub" })
}

/** Whether a service can publish or react to events, which only takes NATS in the system. */
export function canPublish(doc: ArchitectureDocument, serviceId: string): boolean {
  return doc.nats && doc.services.some((s) => s.id === serviceId)
}

/**
 * Applies a change that may give a service an event panel as a side effect,
 * and lays that panel out in the same undoable step.
 */
function applyWithPanels(change: (doc: ArchitectureDocument) => ArchitectureDocument): void {
  applyToDocument((doc) => {
    const next = change(doc)
    return next === doc ? doc : placeMissing(next)
  })
}

/** Whether "the second service reacts to an event of the first" is possible. */
export function canReactAcross(doc: ArchitectureDocument, fromId: string, toId: string): boolean {
  return fromId !== toId && canPublish(doc, fromId) && canPublish(doc, toId)
}

/**
 * Makes NATS JetStream part of the system: where the user clicked, or at a
 * free spot when added from somewhere other than the system canvas.
 */
export function addNats(point?: Point): void {
  applyWithPanels((doc) => enableNats(doc, point && centred(point, SIZE.hub)))
  if (useUiStore.getState().level.type === "root") setSelection([NATS_HUB])
}

/** Adds a service's "Publishes" or "Reacts to" panel where the user clicked. */
export function addPanelAt(serviceId: string, kind: PanelKind, point: Point): void {
  const id = panelId(serviceId, kind)
  const size = sizeOnCanvas(getDocument(), serviceId, id)
  applyToDocument((doc) => addPanel(doc, serviceId, kind, centred(point, size)))
  setSelection([id])
}

export function addServiceAt(point: Point): string {
  const service = createService(getDocument())
  applyToDocument((doc) => {
    const next = addService(doc, service, centred(point, SIZE.service))
    return setPlacements(next, service.id, { [service.id]: { x: 0, y: 0, ...SIZE.overview } })
  })
  selectNew(service.id)
  return service.id
}

export function addPartAt(serviceId: string, kind: PartKind, point: Point): void {
  const part = createPart(getDocument(), { serviceId, kind })
  applyToDocument((doc) => addPart(doc, part, centred(point, SIZE.part)))
  selectNew(part.id)
}

export function addRouteAt(partId: string, point: Point): void {
  const route = createRoute(getDocument(), { partId })
  applyToDocument((doc) => addRoute(doc, route, centred(point, SIZE.route)))
  selectNew(route.id)
}

/** Adds a table or route at a free spot inside a database or API. */
export function addToPart(partId: string): void {
  const current = getDocument()
  const part = current.parts.find((p) => p.id === partId)
  if (part?.kind === "database") {
    const table = createTable(current, { partId })
    const size = { w: SIZE.table.w, h: tableHeight(table) }
    applyToDocument((doc) => addTable(doc, table, spotInPart(doc, partId, "table", size)))
  } else if (part?.kind === "api") {
    const route = createRoute(current, { partId })
    applyToDocument((doc) => addRoute(doc, route, spotInPart(doc, partId, "route", SIZE.route)))
  }
}

export function addTableAt(partId: string, point: Point): void {
  const table = createTable(getDocument(), { partId })
  const size = { w: SIZE.table.w, h: tableHeight(table) }
  applyToDocument((doc) => addTable(doc, table, centred(point, size)))
  selectNew(table.id)
}

export function addNoteAt(serviceId: string, point: Point): void {
  const note = createNote(getDocument(), { serviceId })
  applyToDocument((doc) => addNote(doc, note, { ...centred(point, SIZE.note), ...SIZE.note }))
  selectNew(note.id)
}

/** Adds a new event to a service and opens it for naming in the inspector. */
export function addEventToService(serviceId: string): void {
  const event = createEvent(getDocument(), { publisherId: serviceId })
  applyWithPanels((doc) => addEvent(doc, event))
  selectNew(event.id)
}

/**
 * Makes a service react to an event. With `newEventName` the event is created
 * on the publisher first.
 */
export function reactTo(
  subscriberId: string,
  source: { eventId: string } | { publisherId: string; newEventName: string },
): string | null {
  const current = getDocument()
  const created =
    "newEventName" in source
      ? createEvent(current, {
          publisherId: source.publisherId,
          name: source.newEventName.trim() || undefined,
        })
      : null
  const eventId = created?.id ?? ("eventId" in source ? source.eventId : "")
  const subscription = createSubscription({ eventId, serviceId: subscriberId })

  applyWithPanels((doc) => subscribe(created ? addEvent(doc, created) : doc, subscription))
  return getDocument().subscriptions.some((s) => s.id === subscription.id) ? subscription.id : null
}

/** Adds a stream: the conventional one for a service, or an empty one to fill in. */
export function addStreamFor(serviceId: string | null): void {
  const current = getDocument()
  const service = current.services.find((s) => s.id === serviceId)
  const stream = createStream(current, service ? suggestStream(service) : {})
  applyToDocument((doc) => addStream(doc, stream))
  setSelection([stream.id])
}

/** Draws a connector between two things on a service's or part's canvas. */
export function connectInner(canvasId: string, sourceId: string, targetId: string): void {
  const intent = resolveInnerConnection(getDocument(), canvasId, sourceId, targetId)
  if (!intent) return
  if (intent.kind === "foreignKey") {
    applyToDocument((doc) => addForeignKey(doc, intent.fromTableId, intent.toTableId))
    setSelection([intent.fromTableId])
    return
  }
  const link = createLink({ serviceId: canvasId, sourceId, targetId })
  applyToDocument((doc) => addLink(doc, link))
  setSelection([link.id])
}

export function moveOnCanvas(
  canvasId: string,
  changes: readonly { id: string; x: number; y: number }[],
): void {
  applyToDocument((doc) =>
    setPlacements(
      doc,
      canvasId,
      Object.fromEntries(changes.map((c) => [c.id, { x: c.x, y: c.y }])),
    ),
  )
}

export function resizeOnCanvas(
  canvasId: string,
  id: string,
  rect: { x: number; y: number; w: number; h: number },
): void {
  applyToDocument((doc) => setPlacements(doc, canvasId, { [id]: rect }))
}

function removeOne(doc: ArchitectureDocument, id: string): ArchitectureDocument {
  if (id === NATS_HUB) return removeNats(doc)
  const owner = panelOwner(id)
  const panel = panelKind(id)
  if (owner !== null && panel !== null) return removePanel(doc, owner, panel)
  const entity = findEntity(doc, id)
  switch (entity?.type) {
    case "service":
      return removeService(doc, id)
    case "event":
      return removeEvent(doc, id)
    case "subscription":
      return unsubscribe(doc, id)
    case "stream":
      return removeStream(doc, id)
    case "part":
      return removePart(doc, id)
    case "table":
      return removeTable(doc, id)
    case "route":
      return removeRoute(doc, id)
    case "note":
      return removeNote(doc, id)
    case "link":
      return removeLink(doc, id)
    default:
      return doc
  }
}

/** Removes several elements as one undoable step. */
export function removeElements(ids: readonly string[]): void {
  applyToDocument((doc) => ids.reduce(removeOne, doc))
  const remaining = useUiStore.getState().selection.filter((id) => !ids.includes(id))
  setSelection(remaining)
}

/** The size something would have on a canvas, for placing previews. */
export const defaultSize = (canvasId: string, id: string) =>
  sizeOnCanvas(getDocument(), canvasId, id)
