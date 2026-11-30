import { z } from "zod"
import { panelOwner } from "./panels"

export const SCHEMA_VERSION = 8

/** Key of the top-level canvas that shows every service. */
export const ROOT_CANVAS = "root"

/**
 * NATS JetStream, which event-driven services publish to and consume from. A
 * system either has it or not (`nats` on the document); it is not an entity
 * of its own. This id places it on the root canvas and names the level that
 * shows what is inside.
 */
export const NATS_HUB = "nats"

const idSchema = z.string().min(1)

export const SERVICE_KINDS = ["api", "fullstack", "frontend", "worker"] as const
export const serviceKindSchema = z.enum(SERVICE_KINDS)

export const serviceSchema = z.object({
  id: idSchema,
  name: z.string(),
  /** What sort of application the service is. */
  kind: serviceKindSchema,
  /** Whether the service publishes or reacts to events through NATS. */
  /** Whether the service has a "Publishes" panel, and so can own events. */
  publishes: z.boolean(),
  /** Whether the service has a "Reacts to" panel, and so can subscribe to events. */
  reacts: z.boolean(),
  /** Replaces the subject prefix derived from the name when set. */
  slugOverride: z.string().nullable(),
  /** One or two plain-text lines shown on the service's box at the system level. */
  summary: z.string(),
  /** Markdown overview of the service, shown inside it. */
  description: z.string(),
  color: z.string(),
})

export const eventSchema = z.object({
  id: idSchema,
  /** Dotted event name, for example "quote.created". */
  name: z.string(),
  /** The service that owns and publishes this event. */
  publisherId: idSchema,
  description: z.string(),
  /** Replaces the subject derived from publisher and name when set. */
  subjectOverride: z.string().nullable(),
})

export const subscriptionSchema = z.object({
  id: idSchema,
  eventId: idSchema,
  serviceId: idSchema,
  /** What the subscribing service does when the event arrives. */
  reaction: z.string(),
  /** Events the subscribing service publishes as a consequence. */
  emits: z.array(idSchema),
})

export const STREAM_RETENTIONS = ["limits", "interest", "workqueue"] as const
export const STREAM_STORAGES = ["file", "memory"] as const

/** A JetStream stream: the durable log that captures a set of subjects. */
export const streamSchema = z.object({
  id: idSchema,
  name: z.string(),
  /** Subject patterns the stream captures, for example "quotes.>". */
  subjects: z.array(z.string()),
  retention: z.enum(STREAM_RETENTIONS),
  storage: z.enum(STREAM_STORAGES),
  description: z.string(),
})

export const PART_KINDS = ["api", "worker", "frontend", "database", "queue", "external"] as const
export const partKindSchema = z.enum(PART_KINDS)

/** A building block of a service's internal architecture. */
export const partSchema = z.object({
  id: idSchema,
  serviceId: idSchema,
  kind: partKindSchema,
  name: z.string(),
  description: z.string(),
})

export const columnSchema = z.object({
  id: idSchema,
  name: z.string(),
  type: z.string(),
  primaryKey: z.boolean(),
  nullable: z.boolean(),
  /** Foreign key target, always a column of a table in the same database. */
  references: z.object({ tableId: idSchema, columnId: idSchema }).nullable(),
})

/** A table lives inside a database part. */
export const tableSchema = z.object({
  id: idSchema,
  partId: idSchema,
  name: z.string(),
  description: z.string(),
  columns: z.array(columnSchema),
})

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const
export const httpMethodSchema = z.enum(HTTP_METHODS)

/** An endpoint of an API part. */
export const routeSchema = z.object({
  id: idSchema,
  partId: idSchema,
  method: httpMethodSchema,
  /** Path below the API's base, for example "/quotes/{id}". */
  path: z.string(),
  description: z.string(),
})

export const noteSchema = z.object({
  id: idSchema,
  serviceId: idSchema,
  title: z.string(),
  markdown: z.string(),
})

/**
 * A hand-drawn connector between two things inside one service: parts, notes
 * and the service's event panels.
 */
export const linkSchema = z.object({
  id: idSchema,
  serviceId: idSchema,
  sourceId: idSchema,
  targetId: idSchema,
  label: z.string(),
})

/** Where something sits on a canvas. Size is only stored for resizable shapes. */
export const placementSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive().optional(),
  h: z.number().positive().optional(),
})

export const canvasSchema = z.object({
  items: z.record(idSchema, placementSchema),
})

export const documentSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: idSchema,
    name: z.string(),
    /** Whether NATS JetStream is part of this system. Events need it. */
    nats: z.boolean(),
    services: z.array(serviceSchema),
    events: z.array(eventSchema),
    subscriptions: z.array(subscriptionSchema),
    streams: z.array(streamSchema),
    parts: z.array(partSchema),
    tables: z.array(tableSchema),
    routes: z.array(routeSchema),
    notes: z.array(noteSchema),
    links: z.array(linkSchema),
    /**
     * One canvas for the system level (ROOT_CANVAS), one per service and one
     * per database or API part, keyed by their ids. Inside a service's canvas
     * the service's own id places its overview card and its panel ids place
     * the two event panels.
     */
    canvases: z.record(idSchema, canvasSchema),
  })
  .superRefine((doc, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message })

    const columns = doc.tables.flatMap((t) => t.columns)
    const seen = new Set<string>()
    for (const entity of [
      ...doc.services,
      ...doc.events,
      ...doc.subscriptions,
      ...doc.streams,
      ...doc.parts,
      ...doc.tables,
      ...columns,
      ...doc.routes,
      ...doc.notes,
      ...doc.links,
    ]) {
      if (seen.has(entity.id)) fail(`Duplicate id "${entity.id}"`)
      seen.add(entity.id)
    }

    const serviceIds = new Set(doc.services.map((s) => s.id))
    const eventIds = new Set(doc.events.map((e) => e.id))

    const publishers = new Set(doc.services.filter((s) => s.publishes).map((s) => s.id))
    const reactors = new Set(doc.services.filter((s) => s.reacts).map((s) => s.id))
    if (!doc.nats && (publishers.size > 0 || reactors.size > 0 || doc.streams.length > 0)) {
      fail("Events and streams need NATS JetStream to be part of the system")
    }
    for (const event of doc.events) {
      if (!serviceIds.has(event.publisherId)) {
        fail(`Event "${event.name}" references a missing publisher`)
      } else if (!publishers.has(event.publisherId)) {
        fail(`Event "${event.name}" is published by a service without a Publishes panel`)
      }
    }

    const pairs = new Set<string>()
    for (const sub of doc.subscriptions) {
      if (!eventIds.has(sub.eventId)) fail(`Subscription "${sub.id}" references a missing event`)
      if (!serviceIds.has(sub.serviceId)) {
        fail(`Subscription "${sub.id}" references a missing service`)
      } else if (!reactors.has(sub.serviceId)) {
        fail(`Subscription "${sub.id}" belongs to a service without a Reacts to panel`)
      }
      const pair = `${sub.eventId}|${sub.serviceId}`
      if (pairs.has(pair)) fail(`Subscription "${sub.id}" duplicates another subscription`)
      pairs.add(pair)
      for (const emitted of sub.emits) {
        if (!eventIds.has(emitted)) fail(`Subscription "${sub.id}" emits a missing event`)
      }
    }

    for (const owned of [...doc.parts, ...doc.notes, ...doc.links]) {
      if (!serviceIds.has(owned.serviceId)) fail(`"${owned.id}" belongs to a missing service`)
    }

    const kindOf = new Map(doc.parts.map((p) => [p.id, p.kind]))
    for (const table of doc.tables) {
      if (kindOf.get(table.partId) !== "database") {
        fail(`Table "${table.name}" does not belong to a database`)
      }
    }
    for (const route of doc.routes) {
      if (kindOf.get(route.partId) !== "api")
        fail(`Route "${route.path}" does not belong to an API`)
    }

    // A link may also end on one of its service's two event panels.
    const isEnd = (id: string, serviceId: string) => seen.has(id) || panelOwner(id) === serviceId
    for (const link of doc.links) {
      if (!isEnd(link.sourceId, link.serviceId) || !isEnd(link.targetId, link.serviceId)) {
        fail(`Link "${link.id}" has a missing end`)
      }
    }
  })

export type ServiceKind = z.infer<typeof serviceKindSchema>
export type Service = z.infer<typeof serviceSchema>
export type EventDef = z.infer<typeof eventSchema>
export type Subscription = z.infer<typeof subscriptionSchema>
export type Stream = z.infer<typeof streamSchema>
export type PartKind = z.infer<typeof partKindSchema>
export type Part = z.infer<typeof partSchema>
export type Column = z.infer<typeof columnSchema>
export type Table = z.infer<typeof tableSchema>
export type HttpMethod = z.infer<typeof httpMethodSchema>
export type Route = z.infer<typeof routeSchema>
export type Note = z.infer<typeof noteSchema>
export type Link = z.infer<typeof linkSchema>
export type Placement = z.infer<typeof placementSchema>
export type Canvas = z.infer<typeof canvasSchema>
export type ArchitectureDocument = z.infer<typeof documentSchema>
