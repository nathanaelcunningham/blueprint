import { z } from "zod"
import { type ArchitectureDocument, documentSchema, ROOT_CANVAS, SCHEMA_VERSION } from "./schema"

export type ParseResult =
  | { ok: true; document: ArchitectureDocument }
  | { ok: false; error: string }

type Raw = Record<string, unknown>

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const records = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRecord) : [])

/**
 * Version 1 was a flat graph of services and events with one shared layout.
 * Version 2 gives every service its own canvas and adds parts, tables, notes
 * and links. Events must now belong to a service, so v1 events without a
 * publisher are gathered under an "Unassigned" service instead of being lost.
 */
function fromV1(raw: Raw): Raw {
  const services = records(raw.services)
  let events = records(raw.events)
  const positions =
    isRecord(raw.layout) && isRecord(raw.layout.positions) ? raw.layout.positions : {}

  if (events.some((event) => typeof event.publisherId !== "string")) {
    const holder = {
      id: "svc_unassigned",
      name: "Unassigned",
      slugOverride: null,
      description: "Events that had no publishing service before the upgrade.",
      color: "#64748b",
    }
    services.push(holder)
    events = events.map((event) =>
      typeof event.publisherId === "string" ? event : { ...event, publisherId: holder.id },
    )
  }

  const canvases: Record<string, { items: Raw }> = { [ROOT_CANVAS]: { items: {} } }
  for (const service of services) {
    if (typeof service.id !== "string") continue
    canvases[service.id] = { items: {} }
    const position = positions[service.id]
    if (isRecord(position) && canvases[ROOT_CANVAS]) {
      canvases[ROOT_CANVAS].items[service.id] = { x: position.x, y: position.y }
    }
  }

  const { layout: _layout, ...rest } = raw
  return { ...rest, services, events, parts: [], tables: [], notes: [], links: [], canvases }
}

/**
 * Version 2 kept tables directly on a service's canvas. Version 3 puts them
 * inside a database part and adds API routes. Each service's tables move into
 * its first database, which is created if the service has none. Links that
 * were attached to a table now attach to that database.
 */
function fromV2(raw: Raw): Raw {
  const parts = records(raw.parts)
  const canvases: Record<string, { items: Raw }> = {}
  if (isRecord(raw.canvases)) {
    for (const [id, canvas] of Object.entries(raw.canvases)) {
      canvases[id] = {
        items: isRecord(canvas) && isRecord(canvas.items) ? { ...canvas.items } : {},
      }
    }
  }

  const databaseOf = new Map<string, string>()
  const homeOf = new Map<string, string>()
  const tables = records(raw.tables).map((table) => {
    const serviceId = String(table.serviceId)
    let partId = databaseOf.get(serviceId)
    if (!partId) {
      const existing = parts.find((p) => p.serviceId === serviceId && p.kind === "database")
      if (existing) partId = String(existing.id)
      else {
        partId = `prt_db_${serviceId}`
        parts.push({ id: partId, serviceId, kind: "database", name: "Database", description: "" })
      }
      databaseOf.set(serviceId, partId)
    }

    const tableId = String(table.id)
    homeOf.set(tableId, partId)
    const placement = canvases[serviceId]?.items[tableId]
    if (canvases[serviceId]) delete canvases[serviceId].items[tableId]
    const partCanvas = canvases[partId] ?? { items: {} }
    canvases[partId] = partCanvas
    if (placement) partCanvas.items[tableId] = placement

    const { serviceId: _serviceId, ...rest } = table
    return { ...rest, partId }
  })

  const seen = new Set<string>()
  const links = records(raw.links)
    .map((link) => ({
      ...link,
      sourceId: homeOf.get(String(link.sourceId)) ?? link.sourceId,
      targetId: homeOf.get(String(link.targetId)) ?? link.targetId,
    }))
    .filter((link) => {
      const key = `${link.sourceId}|${link.targetId}`
      if (link.sourceId === link.targetId || seen.has(key)) return false
      seen.add(key)
      return true
    })

  for (const part of parts) {
    if (part.kind === "database" || part.kind === "api") canvases[String(part.id)] ??= { items: {} }
  }

  return { ...raw, parts, tables, routes: [], links, canvases }
}

/**
 * Upgrades from one schema version to the next, keyed by the version they
 * upgrade from. Add an entry here whenever SCHEMA_VERSION is bumped.
 */
/**
 * Version 3 placed every event and reaction as its own shape inside a service.
 * Version 4 shows them as two panels and routes everything through NATS
 * JetStream, so their placements go, links that ended on them move to the
 * matching panel, and each publishing service gets a conventional stream.
 */
function fromV3(raw: Raw): Raw {
  const services = records(raw.services)
  const events = records(raw.events)
  const subscriptions = records(raw.subscriptions)

  const panelOf = new Map<string, string>()
  for (const event of events) panelOf.set(String(event.id), `${event.publisherId}/publishes`)
  for (const sub of subscriptions) panelOf.set(String(sub.id), `${sub.serviceId}/reacts`)

  const canvases: Record<string, unknown> = {}
  if (isRecord(raw.canvases)) {
    for (const [id, canvas] of Object.entries(raw.canvases)) {
      const items = isRecord(canvas) && isRecord(canvas.items) ? canvas.items : {}
      canvases[id] = {
        items: Object.fromEntries(Object.entries(items).filter(([key]) => !panelOf.has(key))),
      }
    }
  }

  const seen = new Set<string>()
  const links = records(raw.links)
    .map((link) => ({
      ...link,
      sourceId: panelOf.get(String(link.sourceId)) ?? link.sourceId,
      targetId: panelOf.get(String(link.targetId)) ?? link.targetId,
    }))
    .filter((link) => {
      const key = `${link.sourceId}|${link.targetId}`
      if (link.sourceId === link.targetId || seen.has(key)) return false
      seen.add(key)
      return true
    })

  const publishers = new Set(events.map((event) => event.publisherId))
  const slug = (service: Raw) => {
    const override = typeof service.slugOverride === "string" ? service.slugOverride.trim() : ""
    const source = override || String(service.name ?? "")
    return source
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9.]+/g, "-")
      .replace(/^-+|-+$/g, "")
  }
  const streams = services
    .filter((service) => publishers.has(service.id) && slug(service))
    .map((service) => ({
      id: `str_${service.id}`,
      name: slug(service)
        .replace(/[^a-z0-9]+/g, "_")
        .toUpperCase(),
      subjects: [`${slug(service)}.>`],
      retention: "limits",
      storage: "file",
      description: "",
    }))

  return { ...raw, streams, links, canvases }
}

/** Version 5 gives services a short summary for their box at the system level. */
function fromV4(raw: Raw): Raw {
  return {
    ...raw,
    services: records(raw.services).map((service) => ({ summary: "", ...service })),
  }
}

/** Version 6 records what kind of application each service is. Most are APIs. */
function fromV5(raw: Raw): Raw {
  return {
    ...raw,
    services: records(raw.services).map((service) => ({ kind: "api", ...service })),
  }
}

/**
 * Until version 7 NATS was a fixed part of every system and every service had
 * event panels. Both are now optional, so existing documents keep what they
 * had: NATS present and every service taking part.
 */
function fromV6(raw: Raw): Raw {
  return {
    ...raw,
    nats: true,
    services: records(raw.services).map((service) => ({ usesEvents: true, ...service })),
  }
}

/**
 * Until version 8 a service had one "uses events" setting that gave it both
 * event panels. The panels are now added separately, so a service that used
 * events keeps both.
 */
function fromV7(raw: Raw): Raw {
  return {
    ...raw,
    services: records(raw.services).map(({ usesEvents, ...service }) => ({
      publishes: usesEvents === true,
      reacts: usesEvents === true,
      ...service,
    })),
  }
}

const migrations: Record<number, (raw: Raw) => Raw> = {
  1: fromV1,
  2: fromV2,
  3: fromV3,
  4: fromV4,
  5: fromV5,
  6: fromV6,
  7: fromV7,
}

/** Validates untrusted data (storage, imported files) into a current document. */
export function parseDocument(raw: unknown): ParseResult {
  if (!isRecord(raw)) return { ok: false, error: "Not an architecture document" }

  let data = raw
  const version = data.schemaVersion
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: "Missing or invalid schemaVersion" }
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Document uses schema version ${version}, but this app supports up to ${SCHEMA_VERSION}`,
    }
  }

  for (let v = version; v < SCHEMA_VERSION; v++) {
    const migrate = migrations[v]
    if (!migrate) return { ok: false, error: `No migration from schema version ${v}` }
    data = { ...migrate(data), schemaVersion: v + 1 }
  }

  const result = documentSchema.safeParse(data)
  if (!result.success) return { ok: false, error: z.prettifyError(result.error) }
  return { ok: true, document: result.data }
}
