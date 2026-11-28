import {
  type ArchitectureDocument,
  findEntity,
  NATS_HUB,
  type Placement,
  panelKind,
  panelOwner,
  type Table,
} from "@/domain"

/** Default sizes of shapes, in canvas units. Only notes and overviews are resizable. */
export const SIZE = {
  service: { w: 250, h: 140 },
  hub: { w: 340, h: 92 },
  overview: { w: 360, h: 260 },
  part: { w: 200, h: 72 },
  note: { w: 300, h: 200 },
  table: { w: 280 },
  route: { w: 360, h: 52 },
  panel: { w: 340 },
} as const

export const TABLE_HEADER = 40
export const TABLE_ROW = 26

export const PANEL_HEADER = 44
export const PUBLISH_ROW = 46
export const REACT_ROW = 54
/** Extra height of a reaction row that lists the events it emits. */
export const REACT_EMITS = 18
const PANEL_PADDING = 8

export function tableHeight(table: Table): number {
  return TABLE_HEADER + Math.max(1, table.columns.length) * TABLE_ROW + 8
}

export function publishesPanelHeight(doc: ArchitectureDocument, serviceId: string): number {
  const rows = doc.events.filter((e) => e.publisherId === serviceId).length
  return PANEL_HEADER + Math.max(1, rows) * PUBLISH_ROW + PANEL_PADDING
}

export function reactsPanelHeight(doc: ArchitectureDocument, serviceId: string): number {
  const reactions = doc.subscriptions.filter((s) => s.serviceId === serviceId)
  const rows = reactions.reduce(
    (sum, sub) => sum + REACT_ROW + (sub.emits.length > 0 ? REACT_EMITS : 0),
    0,
  )
  return PANEL_HEADER + Math.max(REACT_ROW, rows) + PANEL_PADDING
}

/**
 * The size of whatever a canvas item represents. Inside a service's canvas the
 * service's own id stands for its overview card.
 */
export function sizeOnCanvas(
  doc: ArchitectureDocument,
  canvasId: string,
  id: string,
  placement?: Placement,
): { w: number; h: number } {
  const stored = (fallback: { w: number; h: number }) => ({
    w: placement?.w ?? fallback.w,
    h: placement?.h ?? fallback.h,
  })
  if (id === NATS_HUB) return SIZE.hub
  const owner = panelOwner(id)
  if (owner !== null) {
    const h =
      panelKind(id) === "reacts" ? reactsPanelHeight(doc, owner) : publishesPanelHeight(doc, owner)
    return { w: SIZE.panel.w, h }
  }
  const entity = findEntity(doc, id)
  switch (entity?.type) {
    case "service":
      return canvasId === id ? stored(SIZE.overview) : SIZE.service
    case "part":
      return SIZE.part
    case "table":
      return { w: SIZE.table.w, h: tableHeight(entity.table) }
    case "route":
      return SIZE.route
    case "note":
      return stored(SIZE.note)
    default:
      return SIZE.part
  }
}
