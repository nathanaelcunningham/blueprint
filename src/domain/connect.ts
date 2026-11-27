import { findEntity, homeCanvasOf } from "./lookup"
import { panelOwner } from "./panels"
import type { ArchitectureDocument, EventDef } from "./schema"

export type InnerConnection =
  | { kind: "foreignKey"; fromTableId: string; toTableId: string }
  | { kind: "link"; sourceId: string; targetId: string }

/**
 * Interprets a connector drawn between two things on the same canvas below the
 * system level:
 * - table to table inside a database: the first gets a foreign key to the second
 * - between parts, notes and the event panels of a service: a plain link
 * Returns null when the connection is not allowed or already exists.
 */
export function resolveInnerConnection(
  doc: ArchitectureDocument,
  canvasId: string,
  sourceId: string,
  targetId: string,
): InnerConnection | null {
  if (sourceId === targetId) return null
  if (homeCanvasOf(doc, sourceId) !== canvasId || homeCanvasOf(doc, targetId) !== canvasId) {
    return null
  }

  const fromTable = doc.tables.find((t) => t.id === sourceId)
  const toTable = doc.tables.find((t) => t.id === targetId)
  if (fromTable && toTable) {
    return toTable.columns.length > 0
      ? { kind: "foreignKey", fromTableId: fromTable.id, toTableId: toTable.id }
      : null
  }

  // Only a service's own canvas holds free-form links.
  if (!doc.services.some((s) => s.id === canvasId)) return null
  const linkable = (id: string) => {
    if (panelOwner(id) !== null) return true
    const type = findEntity(doc, id)?.type
    return type === "part" || type === "note"
  }
  if (!linkable(sourceId) || !linkable(targetId)) return null

  const exists = doc.links.some((l) => l.sourceId === sourceId && l.targetId === targetId)
  return exists ? null : { kind: "link", sourceId, targetId }
}

/** Events of one service that another service does not react to yet. */
export function subscribableEvents(
  doc: ArchitectureDocument,
  publisherId: string,
  subscriberId: string,
): EventDef[] {
  const taken = new Set(
    doc.subscriptions.filter((s) => s.serviceId === subscriberId).map((s) => s.eventId),
  )
  return doc.events.filter((e) => e.publisherId === publisherId && !taken.has(e.id))
}
