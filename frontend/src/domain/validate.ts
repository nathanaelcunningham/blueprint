import type { ArchitectureDocument } from "./schema"
import {
  eventSubject,
  isValidSubject,
  isValidSubjectPattern,
  normalizeSubject,
  patternsOverlap,
  serviceSlug,
  streamsCapturing,
} from "./subject"

export type IssueSeverity = "error" | "warning" | "info"

export type Issue = {
  /** Stable across runs so lists can be keyed. */
  id: string
  severity: IssueSeverity
  code:
    | "service-unnamed"
    | "service-duplicate-slug"
    | "service-isolated"
    | "event-unnamed"
    | "event-no-subscribers"
    | "event-invalid-subject"
    | "event-duplicate-subject"
    | "event-uncaptured"
    | "stream-unnamed"
    | "stream-duplicate-name"
    | "stream-no-subjects"
    | "stream-invalid-subject"
    | "stream-overlap"
    | "stream-empty"
    | "subscription-self"
    | "subscription-emits-foreign"
    | "table-unnamed"
    | "table-duplicate-name"
    | "table-no-primary-key"
    | "column-duplicate-name"
    | "column-broken-reference"
    | "route-invalid-path"
    | "route-duplicate"
  message: string
  /** Element to focus when the issue is opened. */
  targetId: string
}

const SEVERITY_ORDER: Record<IssueSeverity, number> = { error: 0, warning: 1, info: 2 }

function duplicates<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    if (k) groups.set(k, [...(groups.get(k) ?? []), item])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

export function validate(doc: ArchitectureDocument): Issue[] {
  const issues: Issue[] = []
  const add = (
    severity: IssueSeverity,
    code: Issue["code"],
    targetId: string,
    message: string,
    key = targetId,
  ) => issues.push({ id: `${code}:${key}`, severity, code, message, targetId })
  const label = (name: string, fallback: string) => (name.trim() ? `"${name.trim()}"` : fallback)
  const serviceName = (id: string) =>
    label(doc.services.find((s) => s.id === id)?.name ?? "", "an unnamed service")

  for (const service of doc.services) {
    if (!service.name.trim()) add("error", "service-unnamed", service.id, "Service has no name")
    const publishes = doc.events.some((e) => e.publisherId === service.id)
    const subscribes = doc.subscriptions.some((s) => s.serviceId === service.id)
    if (!publishes && !subscribes) {
      add(
        "info",
        "service-isolated",
        service.id,
        `${label(service.name, "Unnamed service")} neither publishes nor reacts to any event`,
      )
    }
  }
  for (const group of duplicates(doc.services, serviceSlug)) {
    for (const service of group) {
      add(
        "error",
        "service-duplicate-slug",
        service.id,
        `Subject prefix "${serviceSlug(service)}" is shared by ${group.length} services`,
      )
    }
  }

  const validSubjects: { id: string; subject: string }[] = []
  for (const event of doc.events) {
    const display = label(event.name, "Unnamed event")
    if (!event.name.trim()) add("error", "event-unnamed", event.id, "Event has no name")
    if (!doc.subscriptions.some((s) => s.eventId === event.id)) {
      add("info", "event-no-subscribers", event.id, `${display} has no subscribers`)
    }
    const subject = eventSubject(doc, event)
    if (isValidSubject(subject)) validSubjects.push({ id: event.id, subject })
    else {
      add(
        "error",
        "event-invalid-subject",
        event.id,
        `${display} has an invalid subject "${subject}"`,
      )
    }
  }
  for (const group of duplicates(validSubjects, (entry) => entry.subject)) {
    for (const entry of group) {
      add(
        "error",
        "event-duplicate-subject",
        entry.id,
        `Subject "${entry.subject}" is used by ${group.length} events`,
      )
    }
  }

  // JetStream streams: every event should land in exactly one.
  const captured = new Map(doc.streams.map((s) => [s.id, 0]))
  for (const event of doc.events) {
    const streams = streamsCapturing(doc, event)
    for (const stream of streams) captured.set(stream.id, (captured.get(stream.id) ?? 0) + 1)
    if (streams.length === 0 && isValidSubject(eventSubject(doc, event))) {
      add(
        "warning",
        "event-uncaptured",
        event.id,
        `${label(event.name, "Unnamed event")} is not captured by any stream`,
      )
    }
  }
  for (const stream of doc.streams) {
    const display = label(stream.name, "Unnamed stream")
    const subjects = stream.subjects.map(normalizeSubject).filter(Boolean)
    if (!stream.name.trim()) add("error", "stream-unnamed", stream.id, "Stream has no name")
    if (subjects.length === 0) {
      add("warning", "stream-no-subjects", stream.id, `Stream ${display} captures no subjects`)
    } else if (captured.get(stream.id) === 0) {
      add("info", "stream-empty", stream.id, `Stream ${display} does not capture any event yet`)
    }
    for (const subject of subjects) {
      if (!isValidSubjectPattern(subject)) {
        add(
          "error",
          "stream-invalid-subject",
          stream.id,
          `Stream ${display} has an invalid subject "${subject}"`,
          `${stream.id}:${subject}`,
        )
      }
    }
    const clash = doc.streams.find(
      (other) =>
        other.id !== stream.id &&
        other.subjects
          .map(normalizeSubject)
          .filter(Boolean)
          .some((theirs) => subjects.some((ours) => patternsOverlap(ours, theirs))),
    )
    if (clash) {
      add(
        "error",
        "stream-overlap",
        stream.id,
        `Stream ${display} overlaps with ${label(clash.name, "an unnamed stream")}; JetStream does not allow two streams to capture the same subject`,
      )
    }
  }
  for (const group of duplicates(doc.streams, (s) => s.name.trim().toLowerCase())) {
    for (const stream of group) {
      add(
        "error",
        "stream-duplicate-name",
        stream.id,
        `${group.length} streams are named "${stream.name.trim()}"`,
      )
    }
  }

  for (const sub of doc.subscriptions) {
    const event = doc.events.find((e) => e.id === sub.eventId)
    if (!event) continue
    if (event.publisherId === sub.serviceId) {
      add(
        "warning",
        "subscription-self",
        sub.id,
        `${serviceName(sub.serviceId)} reacts to its own event ${label(event.name, "(unnamed)")}`,
      )
    }
    for (const emittedId of sub.emits) {
      const emitted = doc.events.find((e) => e.id === emittedId)
      if (emitted && emitted.publisherId !== sub.serviceId) {
        add(
          "error",
          "subscription-emits-foreign",
          sub.id,
          `${serviceName(sub.serviceId)} reacts by emitting ${label(emitted.name, "(unnamed)")}, which it does not publish`,
          `${sub.id}:${emittedId}`,
        )
      }
    }
  }

  const columnIds = new Map(
    doc.tables.map((t) => [t.id, new Set(t.columns.map((c) => c.id))] as const),
  )
  for (const table of doc.tables) {
    const display = label(table.name, "Unnamed table")
    if (!table.name.trim()) add("error", "table-unnamed", table.id, "Table has no name")
    if (!table.columns.some((c) => c.primaryKey)) {
      add("info", "table-no-primary-key", table.id, `Table ${display} has no primary key`)
    }
    for (const group of duplicates(table.columns, (c) => c.name.trim().toLowerCase())) {
      add(
        "error",
        "column-duplicate-name",
        table.id,
        `Table ${display} has ${group.length} columns named "${group[0]?.name.trim()}"`,
        `${table.id}:${group[0]?.id}`,
      )
    }
    for (const column of table.columns) {
      const ref = column.references
      const target = ref ? doc.tables.find((t) => t.id === ref.tableId) : undefined
      if (
        ref &&
        (!columnIds.get(ref.tableId)?.has(ref.columnId) || target?.partId !== table.partId)
      ) {
        add(
          "error",
          "column-broken-reference",
          table.id,
          `${display}.${column.name} references a column that does not exist in this database`,
          column.id,
        )
      }
    }
  }
  for (const part of doc.parts) {
    const partName = label(part.name, "An unnamed part")
    const tables = doc.tables.filter((t) => t.partId === part.id)
    for (const group of duplicates(tables, (t) => t.name.trim().toLowerCase())) {
      for (const table of group) {
        add(
          "error",
          "table-duplicate-name",
          table.id,
          `${partName} has ${group.length} tables named "${table.name.trim()}"`,
        )
      }
    }

    const routes = doc.routes.filter((r) => r.partId === part.id)
    for (const route of routes) {
      const path = route.path.trim()
      if (!path.startsWith("/") || /\s/.test(path)) {
        add(
          "error",
          "route-invalid-path",
          route.id,
          `${partName} has a route with an invalid path "${path}" (paths start with "/" and contain no spaces)`,
        )
      }
    }
    for (const group of duplicates(routes, (r) => `${r.method} ${r.path.trim()}`)) {
      for (const route of group) {
        add(
          "error",
          "route-duplicate",
          route.id,
          `${partName} defines ${route.method} ${route.path.trim()} ${group.length} times`,
        )
      }
    }
  }

  return issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
}
