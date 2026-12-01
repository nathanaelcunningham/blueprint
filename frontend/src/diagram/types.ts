export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

/** World-to-screen transform: screen = world * z + (x, y). */
export type Camera = { x: number; y: number; z: number }

/** Something placed on the canvas. `data` is opaque to the engine. */
export type Shape<D = unknown> = Rect & {
  id: string
  type: string
  data: D
  resizable?: boolean
  minW?: number
  minH?: number
  /** Whether connectors can start or end here. Defaults to true. */
  connectable?: boolean
  /** Whether Delete removes it. Defaults to true. */
  deletable?: boolean
  dimmed?: boolean
}

export type Connector = {
  id: string
  from: string
  to: string
  label?: string
  color?: string
  dashed?: boolean
  dimmed?: boolean
  /** Defaults to true. */
  selectable?: boolean
}

export type ResizeHandle = "nw" | "ne" | "se" | "sw"
