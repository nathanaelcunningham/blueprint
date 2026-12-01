import type { ArchitectureDocument } from "./schema"

/** A connected slice of the architecture, expressed as entity ids. */
export type FlowSlice = {
  serviceIds: Set<string>
  eventIds: Set<string>
  subscriptionIds: Set<string>
}

function emptySlice(): FlowSlice {
  return { serviceIds: new Set(), eventIds: new Set(), subscriptionIds: new Set() }
}

/**
 * Follows causality through an event: upstream to the reactions that emit it
 * (and what triggered those), and downstream through every subscriber and the
 * events they emit in response. Cycles are visited once.
 */
export function traceEventFlow(doc: ArchitectureDocument, eventId: string): FlowSlice {
  const slice = emptySlice()
  if (!doc.events.some((e) => e.id === eventId)) return slice

  const includeEvent = (id: string) => {
    slice.eventIds.add(id)
    const publisherId = doc.events.find((e) => e.id === id)?.publisherId
    if (publisherId) slice.serviceIds.add(publisherId)
  }

  const downstreamSeen = new Set<string>()
  const walkDown = (id: string) => {
    if (downstreamSeen.has(id)) return
    downstreamSeen.add(id)
    includeEvent(id)
    for (const sub of doc.subscriptions) {
      if (sub.eventId !== id) continue
      slice.subscriptionIds.add(sub.id)
      slice.serviceIds.add(sub.serviceId)
      for (const emitted of sub.emits) walkDown(emitted)
    }
  }

  const upstreamSeen = new Set<string>()
  const walkUp = (id: string) => {
    if (upstreamSeen.has(id)) return
    upstreamSeen.add(id)
    includeEvent(id)
    for (const sub of doc.subscriptions) {
      if (!sub.emits.includes(id)) continue
      slice.subscriptionIds.add(sub.id)
      slice.serviceIds.add(sub.serviceId)
      walkUp(sub.eventId)
    }
  }

  walkDown(eventId)
  walkUp(eventId)
  return slice
}

/** A service with the events it publishes and the events it subscribes to. */
export function serviceNeighborhood(doc: ArchitectureDocument, serviceId: string): FlowSlice {
  const slice = emptySlice()
  if (!doc.services.some((s) => s.id === serviceId)) return slice

  slice.serviceIds.add(serviceId)
  for (const event of doc.events) {
    if (event.publisherId === serviceId) slice.eventIds.add(event.id)
  }
  for (const sub of doc.subscriptions) {
    if (sub.serviceId !== serviceId) continue
    slice.subscriptionIds.add(sub.id)
    slice.eventIds.add(sub.eventId)
  }
  return slice
}
