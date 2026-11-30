import type { Connector, Shape } from "@/diagram"
import {
  type ArchitectureDocument,
  type EventDef,
  eventSubject,
  isOpenablePart,
  NATS_HUB,
  type Note,
  type Part,
  publishesPanelId,
  ROOT_CANVAS,
  type Route,
  reactsPanelId,
  type Service,
  type Subscription,
  serviceSlug,
  streamsCapturing,
  type Table,
} from "@/domain"
import { sizeOnCanvas } from "./sizes"

export type ReactionRow = {
  subscription: Subscription
  event: EventDef
  publisher: Service | undefined
  /** Names of the events this reaction leads the service to publish. */
  emits: string[]
}

export type PublishRow = { event: EventDef; subject: string; subscribers: number }

export type SceneData =
  | {
      kind: "service"
      service: Service
      slug: string
      counts: { events: number; reactions: number; parts: number; tables: number }
    }
  | { kind: "hub"; streams: number; events: number; uncaptured: number }
  | { kind: "overview"; service: Service }
  | { kind: "reacts"; service: Service; rows: ReactionRow[] }
  | { kind: "publishes"; service: Service; rows: PublishRow[] }
  | {
      kind: "part"
      part: Part
      color: string
      /** Databases and APIs can be opened to define what is inside them. */
      openable: boolean
      contents: { tables: number; routes: number }
    }
  | { kind: "table"; table: Table; color: string; foreignKeys: Record<string, string> }
  | { kind: "route"; route: Route }
  | { kind: "note"; note: Note }

export type SceneShape = Shape<SceneData>
export type Scene = { canvasId: string; shapes: SceneShape[]; connectors: Connector[] }

const NEUTRAL = "#94a3b8"

/** Ids of derived connectors, which stand for relationships rather than stored links. */
export const publishLineId = (serviceId: string) => `pub:${serviceId}`
export const consumeLineId = (serviceId: string) => `sub:${serviceId}`
export const foreignKeyId = (tableId: string, columnId: string) => `fk:${tableId}:${columnId}`

/** A service's line to or from NATS. */
export type HubLine = { type: "pub" | "sub"; serviceId: string }

export function parseHubLine(id: string): HubLine | null {
  const [prefix, serviceId, ...rest] = id.split(":")
  if (!serviceId || rest.length > 0) return null
  return prefix === "pub" || prefix === "sub" ? { type: prefix, serviceId } : null
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`

/**
 * The system level: every service and NATS JetStream between them. A service
 * has at most two lines, one for what it publishes and one for what it reacts
 * to, so the picture grows with the number of services rather than with the
 * number of relationships. Selecting a service (or one of its lines) dims the
 * services that share no events with it.
 */
export function rootScene(doc: ArchitectureDocument, selection: readonly string[] = []): Scene {
  const items = doc.canvases[ROOT_CANVAS]?.items ?? {}
  const publisherOf = new Map(doc.events.map((e) => [e.id, e.publisherId]))

  const selected = selection.length === 1 ? selection[0] : undefined
  const focusId =
    doc.services.find((s) => s.id === selected)?.id ??
    (selected ? parseHubLine(selected)?.serviceId : undefined)
  // Services that consume what the focused service publishes, and the reverse.
  const consumers = new Set<string>()
  const sources = new Set<string>()
  for (const sub of doc.subscriptions) {
    const publisherId = publisherOf.get(sub.eventId)
    if (!publisherId || publisherId === sub.serviceId) continue
    if (publisherId === focusId) consumers.add(sub.serviceId)
    if (sub.serviceId === focusId) sources.add(publisherId)
  }
  const related = (id: string) => !focusId || id === focusId || consumers.has(id) || sources.has(id)

  // NATS is only on the canvas when the system uses it.
  const hub: SceneShape[] = doc.nats
    ? [
        {
          id: NATS_HUB,
          type: "hub",
          x: items[NATS_HUB]?.x ?? 0,
          y: items[NATS_HUB]?.y ?? 0,
          ...sizeOnCanvas(doc, ROOT_CANVAS, NATS_HUB),
          connectable: false,
          data: {
            kind: "hub",
            streams: doc.streams.length,
            events: doc.events.length,
            uncaptured: doc.events.filter((e) => streamsCapturing(doc, e).length === 0).length,
          },
        },
      ]
    : []

  const shapes: SceneShape[] = [
    ...hub,
    ...doc.services.map(
      (service): SceneShape => ({
        id: service.id,
        type: "service",
        x: items[service.id]?.x ?? 0,
        y: items[service.id]?.y ?? 0,
        ...sizeOnCanvas(doc, ROOT_CANVAS, service.id),
        dimmed: !related(service.id),
        data: {
          kind: "service",
          service,
          slug: serviceSlug(service),
          counts: {
            events: doc.events.filter((e) => e.publisherId === service.id).length,
            reactions: doc.subscriptions.filter((s) => s.serviceId === service.id).length,
            parts: doc.parts.filter((p) => p.serviceId === service.id).length,
            tables: doc.tables.filter(
              (t) => doc.parts.find((p) => p.id === t.partId)?.serviceId === service.id,
            ).length,
          },
        },
      }),
    ),
  ]

  const connectors: Connector[] = doc.services.flatMap((service) => {
    const published = doc.events.filter((e) => e.publisherId === service.id).length
    const reactions = doc.subscriptions.filter((s) => s.serviceId === service.id).length
    const own = service.id === focusId
    const lines: Connector[] = []
    if (published > 0) {
      lines.push({
        id: publishLineId(service.id),
        from: service.id,
        to: NATS_HUB,
        label: plural(published, "event"),
        color: service.color,
        // Lit when the focused service consumes something this one publishes.
        dimmed: Boolean(focusId) && !own && !sources.has(service.id),
      })
    }
    if (reactions > 0) {
      lines.push({
        id: consumeLineId(service.id),
        from: NATS_HUB,
        to: service.id,
        label: plural(reactions, "reaction"),
        color: service.color,
        dashed: true,
        dimmed: Boolean(focusId) && !own && !consumers.has(service.id),
      })
    }
    return lines
  })

  return { canvasId: ROOT_CANVAS, shapes, connectors }
}

/**
 * The inside of one service: its overview, its architecture parts and notes,
 * and for a service that uses events a panel of the events it reacts to and a
 * panel of the events it publishes. Events
 * are rows in the panels rather than shapes, so no arrows are needed for them.
 */
export function serviceScene(doc: ArchitectureDocument, serviceId: string): Scene {
  const service = doc.services.find((s) => s.id === serviceId)
  if (!service) return { canvasId: serviceId, shapes: [], connectors: [] }

  const items = doc.canvases[serviceId]?.items ?? {}
  const base = (id: string, type: SceneData["kind"]) => ({
    id,
    type,
    x: items[id]?.x ?? 0,
    y: items[id]?.y ?? 0,
    ...sizeOnCanvas(doc, serviceId, id, items[id]),
  })

  const reactions: ReactionRow[] = doc.subscriptions
    .filter((s) => s.serviceId === serviceId)
    .flatMap((subscription) => {
      const event = doc.events.find((e) => e.id === subscription.eventId)
      if (!event) return []
      return [
        {
          subscription,
          event,
          publisher: doc.services.find((s) => s.id === event.publisherId),
          emits: subscription.emits.flatMap(
            (id) => doc.events.find((e) => e.id === id)?.name || [],
          ),
        },
      ]
    })
  const published: PublishRow[] = doc.events
    .filter((e) => e.publisherId === serviceId)
    .map((event) => ({
      event,
      subject: eventSubject(doc, event),
      subscribers: doc.subscriptions.filter((s) => s.eventId === event.id).length,
    }))

  const shapes: SceneShape[] = [
    {
      ...base(serviceId, "overview"),
      resizable: true,
      minW: 220,
      minH: 120,
      connectable: false,
      deletable: false,
      data: { kind: "overview", service },
    },
    ...(service.usesEvents
      ? [
          {
            ...base(reactsPanelId(serviceId), "reacts"),
            deletable: false,
            data: { kind: "reacts", service, rows: reactions },
          } satisfies SceneShape,
          {
            ...base(publishesPanelId(serviceId), "publishes"),
            deletable: false,
            data: { kind: "publishes", service, rows: published },
          } satisfies SceneShape,
        ]
      : []),
    ...doc.parts
      .filter((p) => p.serviceId === serviceId)
      .map(
        (part): SceneShape => ({
          ...base(part.id, "part"),
          data: {
            kind: "part",
            part,
            color: service.color,
            openable: isOpenablePart(part),
            contents: {
              tables: doc.tables.filter((t) => t.partId === part.id).length,
              routes: doc.routes.filter((r) => r.partId === part.id).length,
            },
          },
        }),
      ),
    ...doc.notes
      .filter((n) => n.serviceId === serviceId)
      .map(
        (note): SceneShape => ({
          ...base(note.id, "note"),
          resizable: true,
          minW: 160,
          minH: 90,
          data: { kind: "note", note },
        }),
      ),
  ]

  const shapeIds = new Set(shapes.map((s) => s.id))
  const connectors: Connector[] = doc.links
    .filter(
      (l) => l.serviceId === serviceId && shapeIds.has(l.sourceId) && shapeIds.has(l.targetId),
    )
    .map((link) => ({
      id: link.id,
      from: link.sourceId,
      to: link.targetId,
      label: link.label || undefined,
      color: NEUTRAL,
    }))

  return { canvasId: serviceId, shapes, connectors }
}

/** The shape that shows something on its canvas: itself, or the panel that lists it. */
export function shapeIdFor(doc: ArchitectureDocument, id: string): string {
  const event = doc.events.find((e) => e.id === id)
  if (event) return publishesPanelId(event.publisherId)
  const subscription = doc.subscriptions.find((s) => s.id === id)
  if (subscription) return reactsPanelId(subscription.serviceId)
  return id
}

/**
 * The inside of a database (its tables and the foreign keys between them) or
 * of an API (its routes). Other kinds of part have nothing inside.
 */
export function partScene(doc: ArchitectureDocument, partId: string): Scene {
  const part = doc.parts.find((p) => p.id === partId)
  if (!part) return { canvasId: partId, shapes: [], connectors: [] }

  const color = doc.services.find((s) => s.id === part.serviceId)?.color ?? NEUTRAL
  const items = doc.canvases[partId]?.items ?? {}
  const tables = doc.tables.filter((t) => t.partId === partId)
  const base = (id: string, type: SceneData["kind"]) => ({
    id,
    type,
    x: items[id]?.x ?? 0,
    y: items[id]?.y ?? 0,
    ...sizeOnCanvas(doc, partId, id, items[id]),
  })
  const columnLabel = (tableId: string, columnId: string) => {
    const table = tables.find((t) => t.id === tableId)
    const column = table?.columns.find((c) => c.id === columnId)
    return table && column ? `${table.name}.${column.name}` : "missing"
  }

  const shapes: SceneShape[] = [
    ...tables.map(
      (table): SceneShape => ({
        ...base(table.id, "table"),
        data: {
          kind: "table",
          table,
          color,
          foreignKeys: Object.fromEntries(
            table.columns.flatMap((c) =>
              c.references
                ? [[c.id, columnLabel(c.references.tableId, c.references.columnId)]]
                : [],
            ),
          ),
        },
      }),
    ),
    ...doc.routes
      .filter((r) => r.partId === partId)
      .map(
        (route): SceneShape => ({
          ...base(route.id, "route"),
          connectable: false,
          data: { kind: "route", route },
        }),
      ),
  ]

  const tableIds = new Set(tables.map((t) => t.id))
  const connectors: Connector[] = tables.flatMap((table) =>
    table.columns.flatMap((column) =>
      column.references && tableIds.has(column.references.tableId)
        ? [
            {
              id: foreignKeyId(table.id, column.id),
              from: table.id,
              to: column.references.tableId,
              label: column.name,
              color: NEUTRAL,
              selectable: false,
            },
          ]
        : [],
    ),
  )

  return { canvasId: partId, shapes, connectors }
}
