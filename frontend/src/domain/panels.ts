/**
 * Inside a service, its events are shown as two panels rather than as
 * individual shapes. The panels are not stored entities; they are addressed by
 * ids derived from the service so that they can be placed and linked to.
 */
const REACTS = "/reacts"
const PUBLISHES = "/publishes"

export const reactsPanelId = (serviceId: string) => `${serviceId}${REACTS}`
export const publishesPanelId = (serviceId: string) => `${serviceId}${PUBLISHES}`

/** The service a panel id belongs to, or null when the id is not a panel id. */
export function panelOwner(id: string): string | null {
  for (const suffix of [REACTS, PUBLISHES]) {
    if (id.endsWith(suffix) && id.length > suffix.length) return id.slice(0, -suffix.length)
  }
  return null
}

export type PanelKind = "reacts" | "publishes"

export const panelId = (serviceId: string, kind: PanelKind) =>
  kind === "publishes" ? publishesPanelId(serviceId) : reactsPanelId(serviceId)

export function panelKind(id: string): PanelKind | null {
  if (panelOwner(id) === null) return null
  return id.endsWith(REACTS) ? "reacts" : "publishes"
}
