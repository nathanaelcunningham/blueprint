import { newId } from "./ids"
import { type PanelKind, panelId, publishesPanelId, reactsPanelId } from "./panels"
import {
  type ArchitectureDocument,
  type Canvas,
  type Column,
  type EventDef,
  type Link,
  NATS_HUB,
  type Note,
  type Part,
  type PartKind,
  type Placement,
  ROOT_CANVAS,
  type Route,
  SCHEMA_VERSION,
  type Service,
  type ServiceKind,
  type Stream,
  type Subscription,
  type Table,
} from "./schema"

/**
 * Pure document operations. Each returns a new document, or the very same
 * reference when nothing changed so callers can detect no-ops cheaply.
 */

export const SERVICE_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
] as const

export const SERVICE_KIND_LABELS: Record<ServiceKind, string> = {
  api: "API",
  fullstack: "Full stack",
  frontend: "Frontend",
  worker: "Worker",
}

export const PART_KIND_LABELS: Record<PartKind, string> = {
  api: "API",
  worker: "Worker",
  frontend: "Frontend",
  database: "Database",
  queue: "Queue / stream",
  external: "External system",
}

type Doc = ArchitectureDocument

export function createDocument(name = "Untitled architecture"): Doc {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId("doc"),
    name,
    nats: false,
    services: [],
    events: [],
    subscriptions: [],
    streams: [],
    parts: [],
    tables: [],
    routes: [],
    notes: [],
    links: [],
    canvases: { [ROOT_CANVAS]: { items: {} } },
  }
}

export function renameDocument(doc: Doc, name: string): Doc {
  return name === doc.name ? doc : { ...doc, name }
}

// ---------------------------------------------------------------------------
// Helpers

/** The least used palette colour, so new services stay visually distinct. */
export function nextServiceColor(doc: Doc): string {
  let best: string = SERVICE_COLORS[0]
  let bestCount = Number.POSITIVE_INFINITY
  for (const color of SERVICE_COLORS) {
    const count = doc.services.filter((s) => s.color === color).length
    if (count < bestCount) {
      best = color
      bestCount = count
    }
  }
  return best
}

export function uniqueName(base: string, existing: readonly string[], separator = " "): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}${separator}${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

function patchById<T extends { id: string }>(
  items: T[],
  id: string,
  patch: Partial<Omit<T, "id">>,
): T[] {
  const current = items.find((item) => item.id === id)
  if (!current) return items
  const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
    (key) => patch[key] !== undefined && patch[key] !== current[key as keyof T],
  )
  if (!changed) return items
  return items.map((item) => (item.id === id ? { ...item, ...patch } : item))
}

const hasService = (doc: Doc, id: string) => doc.services.some((s) => s.id === id)

function place(
  canvases: Doc["canvases"],
  canvasId: string,
  id: string,
  placement: Placement | undefined,
): Doc["canvases"] {
  if (!placement) return canvases
  const canvas: Canvas = canvases[canvasId] ?? { items: {} }
  return { ...canvases, [canvasId]: { items: { ...canvas.items, [id]: placement } } }
}

/** Removes ids from every canvas they appear on. */
function unplace(canvases: Doc["canvases"], ids: ReadonlySet<string>): Doc["canvases"] {
  let result = canvases
  for (const [canvasId, canvas] of Object.entries(canvases)) {
    if (!Object.keys(canvas.items).some((id) => ids.has(id))) continue
    const items = Object.fromEntries(Object.entries(canvas.items).filter(([id]) => !ids.has(id)))
    result = { ...result, [canvasId]: { items } }
  }
  return result
}

/**
 * Removes things from a service's canvas along with everything that only makes
 * sense while they exist: links attached to them and their placements.
 */
function detach(doc: Doc, ids: ReadonlySet<string>): Doc {
  const links = doc.links.filter((l) => !ids.has(l.sourceId) && !ids.has(l.targetId))
  const removedLinks = doc.links.filter((l) => !links.includes(l)).map((l) => l.id)
  return {
    ...doc,
    links: links.length === doc.links.length ? doc.links : links,
    canvases: unplace(doc.canvases, new Set([...ids, ...removedLinks])),
  }
}

// ---------------------------------------------------------------------------
// Services

export function createService(doc: Doc, input: Partial<Service> = {}): Service {
  return {
    id: newId("svc"),
    name: uniqueName(
      "New service",
      doc.services.map((s) => s.name),
    ),
    kind: "api",
    // Event panels are added to a service when it needs them.
    publishes: false,
    reacts: false,
    slugOverride: null,
    summary: "",
    description: "",
    color: nextServiceColor(doc),
    ...input,
  }
}

export function addService(doc: Doc, service: Service, placement?: Placement): Doc {
  if (doc.services.some((s) => s.id === service.id)) return doc
  const canvases = place(doc.canvases, ROOT_CANVAS, service.id, placement)
  return {
    ...doc,
    services: [...doc.services, service],
    canvases: { ...canvases, [service.id]: canvases[service.id] ?? { items: {} } },
  }
}

export function updateService(
  doc: Doc,
  id: string,
  patch: Partial<Omit<Service, "id" | "publishes" | "reacts">>,
): Doc {
  const services = patchById(doc.services, id, patch)
  return services === doc.services ? doc : { ...doc, services }
}

/** Removes a service together with everything defined inside it. */
export function removeService(doc: Doc, id: string): Doc {
  if (!hasService(doc, id)) return doc
  const ownEvents = new Set(doc.events.filter((e) => e.publisherId === id).map((e) => e.id))
  const subscriptions = doc.subscriptions
    .filter((s) => s.serviceId !== id && !ownEvents.has(s.eventId))
    .map((s) =>
      s.emits.some((e) => ownEvents.has(e))
        ? { ...s, emits: s.emits.filter((e) => !ownEvents.has(e)) }
        : s,
    )
  const removedSubs = doc.subscriptions.filter((s) => !subscriptions.some((k) => k.id === s.id))

  const ownParts = new Set(doc.parts.filter((p) => p.serviceId === id).map((p) => p.id))
  const canvases = Object.fromEntries(
    Object.entries(doc.canvases).filter(([key]) => key !== id && !ownParts.has(key)),
  )
  const next: Doc = {
    ...doc,
    services: doc.services.filter((s) => s.id !== id),
    events: doc.events.filter((e) => !ownEvents.has(e.id)),
    subscriptions,
    parts: doc.parts.filter((p) => p.serviceId !== id),
    tables: doc.tables.filter((t) => !ownParts.has(t.partId)),
    routes: doc.routes.filter((r) => !ownParts.has(r.partId)),
    notes: doc.notes.filter((n) => n.serviceId !== id),
    links: doc.links.filter((l) => l.serviceId !== id),
    canvases,
  }
  // Subscriptions of other services to the removed events lived on their canvases.
  return detach(next, new Set([id, ...ownEvents, ...removedSubs.map((s) => s.id)]))
}

// ---------------------------------------------------------------------------
// Events and subscriptions

export function createEvent(
  doc: Doc,
  input: Pick<EventDef, "publisherId"> & Partial<EventDef>,
): EventDef {
  return {
    id: newId("evt"),
    name: uniqueName(
      "new.event",
      doc.events.filter((e) => e.publisherId === input.publisherId).map((e) => e.name),
      "-",
    ),
    description: "",
    subjectOverride: null,
    ...input,
  }
}

export function addEvent(doc: Doc, event: EventDef): Doc {
  if (doc.events.some((e) => e.id === event.id)) return doc
  // Publishing something gives the service its "Publishes" panel if it had none.
  const withPanel = addPanel(doc, event.publisherId, "publishes")
  if (!hasPanel(withPanel, event.publisherId, "publishes")) return doc
  return { ...withPanel, events: [...withPanel.events, event] }
}

export function updateEvent(
  doc: Doc,
  id: string,
  patch: Partial<Omit<EventDef, "id" | "publisherId">>,
): Doc {
  const events = patchById(doc.events, id, patch)
  return events === doc.events ? doc : { ...doc, events }
}

/** Removes an event along with its subscriptions and any references to it in `emits`. */
export function removeEvent(doc: Doc, id: string): Doc {
  if (!doc.events.some((e) => e.id === id)) return doc
  const removedSubs = doc.subscriptions.filter((s) => s.eventId === id).map((s) => s.id)
  return detach(
    {
      ...doc,
      events: doc.events.filter((e) => e.id !== id),
      subscriptions: doc.subscriptions
        .filter((s) => s.eventId !== id)
        .map((s) => (s.emits.includes(id) ? { ...s, emits: s.emits.filter((e) => e !== id) } : s)),
    },
    new Set([id, ...removedSubs]),
  )
}

export function createSubscription(
  input: Pick<Subscription, "eventId" | "serviceId"> & Partial<Subscription>,
): Subscription {
  return { id: newId("sub"), reaction: "", emits: [], ...input }
}

export function subscribe(doc: Doc, subscription: Subscription): Doc {
  const { eventId, serviceId } = subscription
  if (!doc.events.some((e) => e.id === eventId)) return doc
  if (doc.subscriptions.some((s) => s.id === subscription.id)) return doc
  if (doc.subscriptions.some((s) => s.eventId === eventId && s.serviceId === serviceId)) return doc
  // Reacting to something gives the service its "Reacts to" panel if it had none.
  const withPanel = addPanel(doc, serviceId, "reacts")
  if (!hasPanel(withPanel, serviceId, "reacts")) return doc
  return { ...withPanel, subscriptions: [...withPanel.subscriptions, subscription] }
}

export function updateSubscription(
  doc: Doc,
  id: string,
  patch: Partial<Pick<Subscription, "reaction">>,
): Doc {
  const subscriptions = patchById(doc.subscriptions, id, patch)
  return subscriptions === doc.subscriptions ? doc : { ...doc, subscriptions }
}

/**
 * Records whether a reaction emits an event. Only events published by the
 * subscribing service can be emitted, since a service cannot publish another
 * service's events.
 */
export function setEmits(doc: Doc, subscriptionId: string, eventId: string, emits: boolean): Doc {
  const sub = doc.subscriptions.find((s) => s.id === subscriptionId)
  if (!sub || sub.emits.includes(eventId) === emits) return doc
  if (emits) {
    const event = doc.events.find((e) => e.id === eventId)
    if (!event || event.publisherId !== sub.serviceId) return doc
  }
  const next = emits ? [...sub.emits, eventId] : sub.emits.filter((e) => e !== eventId)
  return {
    ...doc,
    subscriptions: doc.subscriptions.map((s) =>
      s.id === subscriptionId ? { ...s, emits: next } : s,
    ),
  }
}

export function unsubscribe(doc: Doc, id: string): Doc {
  if (!doc.subscriptions.some((s) => s.id === id)) return doc
  return detach(
    { ...doc, subscriptions: doc.subscriptions.filter((s) => s.id !== id) },
    new Set([id]),
  )
}

// ---------------------------------------------------------------------------
// NATS JetStream

/** Makes NATS JetStream part of the system. Services get event panels as they need them. */
export function enableNats(doc: Doc, placement?: Placement): Doc {
  if (doc.nats) return doc
  return { ...doc, nats: true, canvases: place(doc.canvases, ROOT_CANVAS, NATS_HUB, placement) }
}

/**
 * Takes NATS JetStream out of the system together with everything that only
 * exists because of it: all events, reactions and streams, and each service's
 * event panels.
 */
export function removeNats(doc: Doc): Doc {
  if (!doc.nats) return doc
  const panels = new Set(doc.services.flatMap((s) => [reactsPanelId(s.id), publishesPanelId(s.id)]))
  return detach(
    {
      ...doc,
      nats: false,
      services: doc.services.map((s) =>
        s.publishes || s.reacts ? { ...s, publishes: false, reacts: false } : s,
      ),
      events: [],
      subscriptions: [],
      streams: [],
    },
    new Set([NATS_HUB, ...panels]),
  )
}

/** Whether a service has its "Publishes" or "Reacts to" panel. */
export function hasPanel(doc: Doc, serviceId: string, kind: PanelKind): boolean {
  return doc.services.some((s) => s.id === serviceId && s[kind])
}

/**
 * Gives a service its "Publishes" or "Reacts to" panel, which is what lets it
 * own events or react to them. Needs NATS JetStream in the system.
 */
export function addPanel(doc: Doc, serviceId: string, kind: PanelKind, placement?: Placement): Doc {
  if (!doc.nats || !doc.services.some((s) => s.id === serviceId && !s[kind])) return doc
  return {
    ...doc,
    services: doc.services.map((s) => (s.id === serviceId ? { ...s, [kind]: true } : s)),
    canvases: place(doc.canvases, serviceId, panelId(serviceId, kind), placement),
  }
}

/**
 * Removes a service's "Publishes" or "Reacts to" panel together with what it
 * holds: every event the service publishes, or every reaction it has.
 */
export function removePanel(doc: Doc, serviceId: string, kind: PanelKind): Doc {
  if (!hasPanel(doc, serviceId, kind)) return doc
  const emptied =
    kind === "publishes"
      ? doc.events
          .filter((e) => e.publisherId === serviceId)
          .reduce((next, event) => removeEvent(next, event.id), doc)
      : doc.subscriptions
          .filter((s) => s.serviceId === serviceId)
          .reduce((next, subscription) => unsubscribe(next, subscription.id), doc)
  return detach(
    {
      ...emptied,
      services: emptied.services.map((s) => (s.id === serviceId ? { ...s, [kind]: false } : s)),
    },
    new Set([panelId(serviceId, kind)]),
  )
}

// ---------------------------------------------------------------------------
// JetStream streams

export function createStream(doc: Doc, input: Partial<Stream> = {}): Stream {
  return {
    id: newId("str"),
    name: uniqueName(
      "STREAM",
      doc.streams.map((s) => s.name),
      "_",
    ),
    subjects: [],
    retention: "limits",
    storage: "file",
    description: "",
    ...input,
  }
}

export function addStream(doc: Doc, stream: Stream): Doc {
  if (!doc.nats || doc.streams.some((s) => s.id === stream.id)) return doc
  return { ...doc, streams: [...doc.streams, stream] }
}

export function updateStream(doc: Doc, id: string, patch: Partial<Omit<Stream, "id">>): Doc {
  const current = doc.streams.find((s) => s.id === id)
  if (!current) return doc
  const { subjects, ...rest } = patch
  let streams = patchById(doc.streams, id, rest)
  const subjectsChanged =
    subjects !== undefined &&
    (subjects.length !== current.subjects.length ||
      subjects.some((subject, index) => subject !== current.subjects[index]))
  if (subjectsChanged) streams = streams.map((s) => (s.id === id ? { ...s, subjects } : s))
  return streams === doc.streams ? doc : { ...doc, streams }
}

export function removeStream(doc: Doc, id: string): Doc {
  if (!doc.streams.some((s) => s.id === id)) return doc
  return { ...doc, streams: doc.streams.filter((s) => s.id !== id) }
}

// ---------------------------------------------------------------------------
// Architecture parts

export function createPart(
  doc: Doc,
  input: Pick<Part, "serviceId" | "kind"> & Partial<Part>,
): Part {
  return {
    id: newId("prt"),
    name: uniqueName(
      PART_KIND_LABELS[input.kind],
      doc.parts.filter((p) => p.serviceId === input.serviceId).map((p) => p.name),
    ),
    description: "",
    ...input,
  }
}

/** Databases hold tables and APIs hold routes, so both can be opened like a service. */
export function isOpenablePart(part: Pick<Part, "kind">): boolean {
  return part.kind === "database" || part.kind === "api"
}

export function addPart(doc: Doc, part: Part, placement?: Placement): Doc {
  if (doc.parts.some((p) => p.id === part.id) || !hasService(doc, part.serviceId)) return doc
  const canvases = place(doc.canvases, part.serviceId, part.id, placement)
  return {
    ...doc,
    parts: [...doc.parts, part],
    canvases: isOpenablePart(part)
      ? { ...canvases, [part.id]: canvases[part.id] ?? { items: {} } }
      : canvases,
  }
}

/**
 * Updates a part. Its kind cannot change while it still holds tables or
 * routes, because those only make sense inside a database or an API.
 */
export function updatePart(
  doc: Doc,
  id: string,
  patch: Partial<Omit<Part, "id" | "serviceId">>,
): Doc {
  const current = doc.parts.find((p) => p.id === id)
  if (!current) return doc
  if (patch.kind !== undefined && patch.kind !== current.kind && partHasContents(doc, id)) {
    return doc
  }
  const parts = patchById(doc.parts, id, patch)
  if (parts === doc.parts) return doc
  const next = { ...doc, parts }
  const updated = parts.find((p) => p.id === id)
  if (updated && isOpenablePart(updated) && !next.canvases[id]) {
    return { ...next, canvases: { ...next.canvases, [id]: { items: {} } } }
  }
  return next
}

export function partHasContents(doc: Doc, partId: string): boolean {
  return doc.tables.some((t) => t.partId === partId) || doc.routes.some((r) => r.partId === partId)
}

/** Removes a part together with the tables or routes defined inside it. */
export function removePart(doc: Doc, id: string): Doc {
  if (!doc.parts.some((p) => p.id === id)) return doc
  const { [id]: _ownCanvas, ...canvases } = doc.canvases
  return detach(
    {
      ...doc,
      parts: doc.parts.filter((p) => p.id !== id),
      tables: doc.tables.filter((t) => t.partId !== id),
      routes: doc.routes.filter((r) => r.partId !== id),
      canvases,
    },
    new Set([id]),
  )
}

// ---------------------------------------------------------------------------
// Database tables

export function createColumn(input: Partial<Column> = {}): Column {
  return {
    id: newId("col"),
    name: "column",
    type: "text",
    primaryKey: false,
    nullable: false,
    references: null,
    ...input,
  }
}

export function createTable(doc: Doc, input: Pick<Table, "partId"> & Partial<Table>): Table {
  return {
    id: newId("tbl"),
    name: uniqueName(
      "new_table",
      doc.tables.filter((t) => t.partId === input.partId).map((t) => t.name),
      "_",
    ),
    description: "",
    columns: [createColumn({ name: "id", type: "uuid", primaryKey: true })],
    ...input,
  }
}

const partKind = (doc: Doc, partId: string) => doc.parts.find((p) => p.id === partId)?.kind

export function addTable(doc: Doc, table: Table, placement?: Placement): Doc {
  if (doc.tables.some((t) => t.id === table.id)) return doc
  if (partKind(doc, table.partId) !== "database") return doc
  return {
    ...doc,
    tables: [...doc.tables, table],
    canvases: place(doc.canvases, table.partId, table.id, placement),
  }
}

export function updateTable(
  doc: Doc,
  id: string,
  patch: Partial<Pick<Table, "name" | "description">>,
): Doc {
  const tables = patchById(doc.tables, id, patch)
  return tables === doc.tables ? doc : { ...doc, tables }
}

/** Drops foreign keys that point at a removed table or column. */
function clearReferences(
  tables: Table[],
  matches: (ref: NonNullable<Column["references"]>) => boolean,
) {
  return tables.map((table) =>
    table.columns.some((c) => c.references && matches(c.references))
      ? {
          ...table,
          columns: table.columns.map((c) =>
            c.references && matches(c.references) ? { ...c, references: null } : c,
          ),
        }
      : table,
  )
}

export function removeTable(doc: Doc, id: string): Doc {
  if (!doc.tables.some((t) => t.id === id)) return doc
  const tables = clearReferences(
    doc.tables.filter((t) => t.id !== id),
    (ref) => ref.tableId === id,
  )
  return detach({ ...doc, tables }, new Set([id]))
}

function mapColumns(doc: Doc, tableId: string, map: (columns: Column[]) => Column[]): Doc {
  const table = doc.tables.find((t) => t.id === tableId)
  if (!table) return doc
  const columns = map(table.columns)
  if (columns === table.columns) return doc
  return { ...doc, tables: doc.tables.map((t) => (t.id === tableId ? { ...t, columns } : t)) }
}

export function addColumn(doc: Doc, tableId: string, column: Column): Doc {
  return mapColumns(doc, tableId, (columns) =>
    columns.some((c) => c.id === column.id) ? columns : [...columns, column],
  )
}

/**
 * Updates a column. A foreign key is only accepted when it points at an
 * existing column of a table in the same database.
 */
export function updateColumn(
  doc: Doc,
  tableId: string,
  columnId: string,
  patch: Partial<Omit<Column, "id">>,
): Doc {
  const table = doc.tables.find((t) => t.id === tableId)
  if (!table) return doc
  const ref = patch.references
  if (ref) {
    const target = doc.tables.find((t) => t.id === ref.tableId)
    const valid =
      target?.partId === table.partId &&
      target.columns.some((c) => c.id === ref.columnId) &&
      !(ref.tableId === tableId && ref.columnId === columnId)
    if (!valid) return doc
  }
  return mapColumns(doc, tableId, (columns) => {
    const current = columns.find((c) => c.id === columnId)
    if (!current) return columns
    const sameRef =
      patch.references === undefined ||
      (patch.references?.tableId === current.references?.tableId &&
        patch.references?.columnId === current.references?.columnId)
    const { references: _ref, ...rest } = patch
    const next = patchById(columns, columnId, rest)
    if (sameRef) return next
    return next.map((c) => (c.id === columnId ? { ...c, references: patch.references ?? null } : c))
  })
}

export function removeColumn(doc: Doc, tableId: string, columnId: string): Doc {
  const next = mapColumns(doc, tableId, (columns) =>
    columns.some((c) => c.id === columnId) ? columns.filter((c) => c.id !== columnId) : columns,
  )
  if (next === doc) return doc
  return { ...next, tables: clearReferences(next.tables, (ref) => ref.columnId === columnId) }
}

/** Moves a column up (-1) or down (+1) within its table. */
export function moveColumn(doc: Doc, tableId: string, columnId: string, offset: -1 | 1): Doc {
  return mapColumns(doc, tableId, (columns) => {
    const index = columns.findIndex((c) => c.id === columnId)
    const target = index + offset
    const moving = columns[index]
    const other = columns[target]
    if (!moving || !other) return columns
    const next = [...columns]
    next[index] = other
    next[target] = moving
    return next
  })
}

/**
 * Adds a foreign key column to `fromTableId` that references the primary key
 * (or failing that the first column) of `toTableId`.
 */
export function addForeignKey(doc: Doc, fromTableId: string, toTableId: string): Doc {
  const from = doc.tables.find((t) => t.id === fromTableId)
  const to = doc.tables.find((t) => t.id === toTableId)
  if (!from || !to || from.id === to.id || from.partId !== to.partId) return doc
  const target = to.columns.find((c) => c.primaryKey) ?? to.columns[0]
  if (!target) return doc
  const column = createColumn({
    name: uniqueName(
      `${to.name}_${target.name}`,
      from.columns.map((c) => c.name),
      "_",
    ),
    type: target.type,
    references: { tableId: to.id, columnId: target.id },
  })
  return addColumn(doc, from.id, column)
}

// ---------------------------------------------------------------------------
// API routes

export function createRoute(doc: Doc, input: Pick<Route, "partId"> & Partial<Route>): Route {
  const taken = doc.routes.filter((r) => r.partId === input.partId).map((r) => r.path)
  return {
    id: newId("rte"),
    method: "GET",
    path: uniqueName("/resource", taken, "-"),
    description: "",
    ...input,
  }
}

export function addRoute(doc: Doc, route: Route, placement?: Placement): Doc {
  if (doc.routes.some((r) => r.id === route.id)) return doc
  if (partKind(doc, route.partId) !== "api") return doc
  return {
    ...doc,
    routes: [...doc.routes, route],
    canvases: place(doc.canvases, route.partId, route.id, placement),
  }
}

export function updateRoute(
  doc: Doc,
  id: string,
  patch: Partial<Omit<Route, "id" | "partId">>,
): Doc {
  const routes = patchById(doc.routes, id, patch)
  return routes === doc.routes ? doc : { ...doc, routes }
}

export function removeRoute(doc: Doc, id: string): Doc {
  if (!doc.routes.some((r) => r.id === id)) return doc
  return detach({ ...doc, routes: doc.routes.filter((r) => r.id !== id) }, new Set([id]))
}

// ---------------------------------------------------------------------------
// Notes

export function createNote(doc: Doc, input: Pick<Note, "serviceId"> & Partial<Note>): Note {
  return {
    id: newId("nte"),
    title: uniqueName(
      "Note",
      doc.notes.filter((n) => n.serviceId === input.serviceId).map((n) => n.title),
    ),
    markdown: "",
    ...input,
  }
}

export function addNote(doc: Doc, note: Note, placement?: Placement): Doc {
  if (doc.notes.some((n) => n.id === note.id) || !hasService(doc, note.serviceId)) return doc
  return {
    ...doc,
    notes: [...doc.notes, note],
    canvases: place(doc.canvases, note.serviceId, note.id, placement),
  }
}

export function updateNote(
  doc: Doc,
  id: string,
  patch: Partial<Pick<Note, "title" | "markdown">>,
): Doc {
  const notes = patchById(doc.notes, id, patch)
  return notes === doc.notes ? doc : { ...doc, notes }
}

export function removeNote(doc: Doc, id: string): Doc {
  if (!doc.notes.some((n) => n.id === id)) return doc
  return detach({ ...doc, notes: doc.notes.filter((n) => n.id !== id) }, new Set([id]))
}

// ---------------------------------------------------------------------------
// Links

export function createLink(input: Pick<Link, "serviceId" | "sourceId" | "targetId">): Link {
  return { id: newId("lnk"), label: "", ...input }
}

export function addLink(doc: Doc, link: Link): Doc {
  if (doc.links.some((l) => l.id === link.id)) return doc
  if (link.sourceId === link.targetId) return doc
  const duplicate = doc.links.some(
    (l) => l.sourceId === link.sourceId && l.targetId === link.targetId,
  )
  return duplicate ? doc : { ...doc, links: [...doc.links, link] }
}

export function updateLink(doc: Doc, id: string, patch: Partial<Pick<Link, "label">>): Doc {
  const links = patchById(doc.links, id, patch)
  return links === doc.links ? doc : { ...doc, links }
}

export function removeLink(doc: Doc, id: string): Doc {
  if (!doc.links.some((l) => l.id === id)) return doc
  return { ...doc, links: doc.links.filter((l) => l.id !== id) }
}

// ---------------------------------------------------------------------------
// Placement

/** Moves or resizes items on one canvas. Missing fields keep their current value. */
export function setPlacements(
  doc: Doc,
  canvasId: string,
  placements: Record<string, Partial<Placement>>,
): Doc {
  const canvas = doc.canvases[canvasId] ?? { items: {} }
  let changed = false
  const items = { ...canvas.items }
  for (const [id, patch] of Object.entries(placements)) {
    const current = items[id]
    const next = { x: 0, y: 0, ...current, ...patch }
    if (
      current &&
      current.x === next.x &&
      current.y === next.y &&
      current.w === next.w &&
      current.h === next.h
    ) {
      continue
    }
    items[id] = next
    changed = true
  }
  return changed ? { ...doc, canvases: { ...doc.canvases, [canvasId]: { items } } } : doc
}
