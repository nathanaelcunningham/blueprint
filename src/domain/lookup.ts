import { panelOwner } from "./panels"
import { type ArchitectureDocument, NATS_HUB, ROOT_CANVAS } from "./schema"

/** Anything that can be selected and inspected. */
export type Entity =
  | { type: "service"; service: ArchitectureDocument["services"][number] }
  | { type: "event"; event: ArchitectureDocument["events"][number] }
  | { type: "subscription"; subscription: ArchitectureDocument["subscriptions"][number] }
  | { type: "stream"; stream: ArchitectureDocument["streams"][number] }
  | { type: "part"; part: ArchitectureDocument["parts"][number] }
  | { type: "table"; table: ArchitectureDocument["tables"][number] }
  | { type: "route"; route: ArchitectureDocument["routes"][number] }
  | { type: "note"; note: ArchitectureDocument["notes"][number] }
  | { type: "link"; link: ArchitectureDocument["links"][number] }

export function findEntity(doc: ArchitectureDocument, id: string): Entity | null {
  const service = doc.services.find((s) => s.id === id)
  if (service) return { type: "service", service }
  const event = doc.events.find((e) => e.id === id)
  if (event) return { type: "event", event }
  const subscription = doc.subscriptions.find((s) => s.id === id)
  if (subscription) return { type: "subscription", subscription }
  const stream = doc.streams.find((s) => s.id === id)
  if (stream) return { type: "stream", stream }
  const part = doc.parts.find((p) => p.id === id)
  if (part) return { type: "part", part }
  const table = doc.tables.find((t) => t.id === id)
  if (table) return { type: "table", table }
  const route = doc.routes.find((r) => r.id === id)
  if (route) return { type: "route", route }
  const note = doc.notes.find((n) => n.id === id)
  if (note) return { type: "note", note }
  const link = doc.links.find((l) => l.id === id)
  if (link) return { type: "link", link }
  return null
}

/**
 * The level something is shown on: the root for services, the hub for streams,
 * otherwise its service or part. Events and reactions live in their service.
 */
export function homeCanvasOf(doc: ArchitectureDocument, id: string): string | null {
  const owner = panelOwner(id)
  if (owner !== null) return doc.services.some((s) => s.id === owner) ? owner : null
  const entity = findEntity(doc, id)
  if (!entity) return null
  switch (entity.type) {
    case "service":
      return ROOT_CANVAS
    case "event":
      return entity.event.publisherId
    case "subscription":
      return entity.subscription.serviceId
    case "stream":
      return NATS_HUB
    case "part":
      return entity.part.serviceId
    case "table":
      return entity.table.partId
    case "route":
      return entity.route.partId
    case "note":
      return entity.note.serviceId
    case "link":
      return entity.link.serviceId
  }
}

/** The service a canvas belongs to, or null for the root canvas or an unknown one. */
export function serviceOfCanvas(doc: ArchitectureDocument, canvasId: string): string | null {
  if (doc.services.some((s) => s.id === canvasId)) return canvasId
  return doc.parts.find((p) => p.id === canvasId)?.serviceId ?? null
}
