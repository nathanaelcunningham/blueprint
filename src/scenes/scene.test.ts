import { describe, expect, it } from "vitest"
import { intersects } from "@/diagram"
import {
  addEvent,
  addPanel,
  createEvent,
  createSeedDocument,
  enableNats,
  NATS_HUB,
  parseDocument,
  publishesPanelId,
  ROOT_CANVAS,
  reactsPanelId,
  removeNats,
  removeStream,
  setPlacements,
} from "@/domain"
import { findFreeSpot, occupiedRects, placeMissing } from "./placement"
import {
  consumeLineId,
  parseHubLine,
  partScene,
  publishLineId,
  rootScene,
  serviceScene,
  shapeIdFor,
} from "./scene"
import { PANEL_HEADER, PUBLISH_ROW, REACT_EMITS, REACT_ROW } from "./sizes"

const seed = placeMissing(createSeedDocument())
const serviceId = (name: string) => seed.services.find((s) => s.name === name)?.id ?? ""
const eventId = (name: string) => seed.events.find((e) => e.name === name)?.id ?? ""
const partId = (name: string) => seed.parts.find((p) => p.name === name)?.id ?? ""
const quotes = serviceId("Quotes")

describe("placement", () => {
  it("places everything on every canvas without overlaps", () => {
    const canvases = [
      ROOT_CANVAS,
      ...seed.services.map((s) => s.id),
      ...seed.parts.map((p) => p.id),
    ]
    for (const canvasId of canvases) {
      const rects = occupiedRects(seed, canvasId)
      for (const [index, a] of rects.entries()) {
        for (const b of rects.slice(index + 1)) expect(intersects(a, b)).toBe(false)
      }
    }
    // overview + two event panels + 3 parts + 1 note
    expect(Object.keys(seed.canvases[quotes]?.items ?? {})).toHaveLength(7)
    expect(Object.keys(seed.canvases[partId("quotes-db")]?.items ?? {})).toHaveLength(2)
    expect(Object.keys(seed.canvases[partId("Quotes API")]?.items ?? {})).toHaveLength(5)
  })

  it("lays the system out around NATS, with services above and below it", () => {
    const root = seed.canvases[ROOT_CANVAS]?.items ?? {}
    expect(Object.keys(root)).toHaveLength(5)
    const hubY = root[NATS_HUB]?.y ?? Number.NaN
    const ys = seed.services.map((s) => root[s.id]?.y ?? Number.NaN)
    expect(ys.filter((y) => y < hubY)).toHaveLength(2)
    expect(ys.filter((y) => y > hubY)).toHaveLength(2)
  })

  it("never moves something that is already placed", () => {
    const moved = setPlacements(seed, ROOT_CANVAS, { [quotes]: { x: 999, y: 999 } })
    expect(placeMissing(moved)).toBe(moved)
    expect(placeMissing(seed)).toBe(seed)
  })

  it("stores a size for resizable shapes only", () => {
    const items = seed.canvases[quotes]?.items ?? {}
    expect(items[quotes]).toMatchObject({ w: 360, h: 260 })
    expect(items[publishesPanelId(quotes)]?.w).toBeUndefined()
  })

  it("steps past occupied space", () => {
    const occupied = [{ x: 0, y: 0, w: 100, h: 50 }]
    expect(findFreeSpot(occupied, { w: 100, h: 50 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 70 })
    expect(findFreeSpot(occupied, { w: 100, h: 50 }, { x: 500, y: 0 })).toEqual({ x: 500, y: 0 })
  })

  it("adds NATS and the panels to a document upgraded from version 1", () => {
    const v1 = {
      schemaVersion: 1,
      id: "doc_old",
      name: "Old",
      services: [{ id: "svc_a", name: "A", slugOverride: null, description: "", color: "#000" }],
      events: [
        {
          id: "evt_1",
          name: "a.done",
          publisherId: "svc_a",
          description: "",
          subjectOverride: null,
        },
      ],
      subscriptions: [],
      layout: { positions: { svc_a: { x: 10, y: 20 }, evt_1: { x: 300, y: 20 } } },
    }
    const parsed = parseDocument(v1)
    if (!parsed.ok) throw new Error(parsed.error)
    const placed = placeMissing(parsed.document)
    const root = placed.canvases[ROOT_CANVAS]?.items ?? {}
    expect(root.svc_a).toEqual({ x: 10, y: 20 })
    expect(root[NATS_HUB]).toBeDefined()
    expect(Object.keys(placed.canvases.svc_a?.items ?? {}).sort()).toEqual(
      ["svc_a", publishesPanelId("svc_a"), reactsPanelId("svc_a")].sort(),
    )
  })
})

describe("rootScene", () => {
  it("shows every service plus NATS", () => {
    const scene = rootScene(seed)
    expect(scene.shapes).toHaveLength(5)
    expect(scene.shapes.find((s) => s.id === NATS_HUB)).toMatchObject({
      connectable: false,
      data: { kind: "hub", streams: 4, events: 6, uncaptured: 0 },
    })
    expect(scene.shapes.find((s) => s.id === quotes)?.data).toMatchObject({
      kind: "service",
      slug: "quotes",
      counts: { events: 2, reactions: 1, parts: 3, tables: 2 },
    })
  })

  it("draws at most two lines per service, all through NATS", () => {
    const { connectors } = rootScene(seed)
    expect(connectors).toHaveLength(8)
    expect(connectors.every((c) => c.from === NATS_HUB || c.to === NATS_HUB)).toBe(true)
    expect(connectors.find((c) => c.id === publishLineId(quotes))).toMatchObject({
      from: quotes,
      to: NATS_HUB,
      label: "2 events",
    })
    expect(connectors.find((c) => c.id === consumeLineId(quotes))).toMatchObject({
      from: NATS_HUB,
      to: quotes,
      label: "1 reaction",
      dashed: true,
    })
  })

  it("does not add lines as more services react to the same event", () => {
    const busier = addEvent(seed, createEvent(seed, { publisherId: serviceId("Production") }))
    expect(rootScene(busier).connectors).toHaveLength(8)
  })

  it("dims services that share no events with the selected one", () => {
    const production = serviceId("Production")
    const scene = rootScene(seed, [production])
    const lit = scene.shapes.filter((s) => !s.dimmed).map((s) => s.id)
    // Production consumes from Payments and is consumed by Projects.
    expect(lit.sort()).toEqual(
      [NATS_HUB, production, serviceId("Payments"), serviceId("Projects")].sort(),
    )
    const litLines = scene.connectors.filter((c) => !c.dimmed).map((c) => c.id)
    expect(litLines.sort()).toEqual(
      [
        publishLineId(production),
        consumeLineId(production),
        publishLineId(serviceId("Payments")),
        consumeLineId(serviceId("Projects")),
      ].sort(),
    )
    expect(
      rootScene(seed, [publishLineId(production)]).shapes.filter((s) => s.dimmed),
    ).toHaveLength(1)
    expect(rootScene(seed, [NATS_HUB]).shapes.some((s) => s.dimmed)).toBe(false)
  })

  it("counts events that no stream captures", () => {
    const stream = seed.streams.find((s) => s.name === "QUOTES")
    const scene = rootScene(removeStream(seed, stream?.id ?? ""))
    expect(scene.shapes.find((s) => s.id === NATS_HUB)?.data).toMatchObject({
      streams: 3,
      uncaptured: 2,
    })
  })

  it("leaves NATS off the canvas for a system that does not use it", () => {
    const plain = placeMissing(removeNats(seed))
    const scene = rootScene(plain)
    expect(scene.shapes.map((s) => s.data.kind)).toEqual(Array(4).fill("service"))
    expect(scene.connectors).toEqual([])
    expect(plain.canvases[ROOT_CANVAS]?.items[NATS_HUB]).toBeUndefined()
    const inside = serviceScene(plain, quotes)
    expect(inside.shapes.map((s) => s.data.kind).sort()).toEqual(
      ["overview", "part", "part", "part", "note"].sort(),
    )
    // The two links that ended on event panels went with the panels.
    expect(inside.connectors).toHaveLength(2)
  })

  it("shows only the event panels a service has", () => {
    let doc = removeNats(seed)
    doc = addPanel(enableNats(doc, { x: 0, y: 0 }), quotes, "publishes")
    doc = placeMissing(doc)
    expect(serviceScene(doc, quotes).shapes.map((s) => s.data.kind)).toContain("publishes")
    expect(serviceScene(doc, quotes).shapes.map((s) => s.data.kind)).not.toContain("reacts")
    expect(serviceScene(doc, serviceId("Projects")).shapes.map((s) => s.data.kind)).not.toContain(
      "publishes",
    )
    expect(rootScene(doc).shapes).toHaveLength(5)
  })

  it("parses hub line ids", () => {
    expect(parseHubLine(publishLineId("svc_1"))).toEqual({ type: "pub", serviceId: "svc_1" })
    expect(parseHubLine(consumeLineId("svc_1"))).toEqual({ type: "sub", serviceId: "svc_1" })
    expect(parseHubLine("lnk_123")).toBeNull()
    expect(parseHubLine("fk:a:b")).toBeNull()
  })
})

describe("serviceScene", () => {
  const scene = serviceScene(seed, quotes)

  it("shows the overview, two event panels, parts and notes", () => {
    expect(scene.shapes.map((s) => s.data.kind).sort()).toEqual(
      ["overview", "reacts", "publishes", "part", "part", "part", "note"].sort(),
    )
    expect(scene.shapes.find((s) => s.data.kind === "overview")).toMatchObject({
      id: quotes,
      resizable: true,
      deletable: false,
      connectable: false,
    })
  })

  it("lists reactions with what they emit, and published events with subscribers", () => {
    const reacts = scene.shapes.find((s) => s.id === reactsPanelId(quotes))
    const publishes = scene.shapes.find((s) => s.id === publishesPanelId(quotes))
    if (reacts?.data.kind !== "reacts" || publishes?.data.kind !== "publishes") {
      throw new Error("panels missing")
    }
    // Panels are deleted like any other shape.
    expect(reacts.deletable).not.toBe(false)
    expect(reacts.data.rows.map((r) => [r.event.name, r.publisher?.name, r.emits])).toEqual([
      ["project.created", "Projects", ["quote.created"]],
    ])
    expect(publishes.data.rows.map((r) => [r.event.name, r.subject, r.subscribers])).toEqual([
      ["quote.created", "quotes.quote.created", 0],
      ["quote.accepted", "quotes.quote.accepted", 2],
    ])
  })

  it("sizes the panels by their rows", () => {
    expect(scene.shapes.find((s) => s.id === publishesPanelId(quotes))?.h).toBe(
      PANEL_HEADER + 2 * PUBLISH_ROW + 8,
    )
    expect(scene.shapes.find((s) => s.id === reactsPanelId(quotes))?.h).toBe(
      PANEL_HEADER + REACT_ROW + REACT_EMITS + 8,
    )
  })

  it("draws only stored links, including ones that end on a panel", () => {
    expect(scene.connectors).toHaveLength(4)
    expect(scene.connectors.every((c) => c.id.startsWith("lnk_"))).toBe(true)
    expect(scene.connectors.find((c) => c.label === "publishes")?.to).toBe(publishesPanelId(quotes))
    expect(scene.connectors.find((c) => c.label === "consumed by")?.from).toBe(
      reactsPanelId(quotes),
    )
  })

  it("marks databases and APIs as openable with a count of what they hold", () => {
    const parts = scene.shapes.flatMap((s) => (s.data.kind === "part" ? [s.data] : []))
    const summary = Object.fromEntries(
      parts.map((p) => [p.part.name, [p.openable, p.contents.tables, p.contents.routes]]),
    )
    expect(summary).toEqual({
      "Quotes API": [true, 0, 5],
      "Event worker": [false, 0, 0],
      "quotes-db": [true, 2, 0],
    })
  })

  it("finds the panel that shows an event or reaction", () => {
    expect(shapeIdFor(seed, eventId("quote.created"))).toBe(publishesPanelId(quotes))
    const reaction = seed.subscriptions.find((s) => s.serviceId === quotes)
    expect(shapeIdFor(seed, reaction?.id ?? "")).toBe(reactsPanelId(quotes))
    expect(shapeIdFor(seed, partId("quotes-db"))).toBe(partId("quotes-db"))
  })

  it("is empty for an unknown service", () => {
    expect(serviceScene(seed, "missing").shapes).toEqual([])
  })
})

describe("partScene", () => {
  it("shows a database's tables with foreign key lines", () => {
    const scene = partScene(seed, partId("quotes-db"))
    const tables = scene.shapes.filter((s) => s.data.kind === "table")
    expect(tables).toHaveLength(2)
    expect(tables.map((t) => t.h).sort((a, b) => a - b)).toEqual([40 + 4 * 26 + 8, 40 + 5 * 26 + 8])
    const line = tables.find((t) => t.data.kind === "table" && t.data.table.name === "quote_line")
    expect(line?.data.kind === "table" && Object.values(line.data.foreignKeys)).toEqual([
      "quote.id",
    ])
    expect(scene.connectors).toHaveLength(1)
    expect(scene.connectors[0]).toMatchObject({ label: "quote_id", selectable: false })
  })

  it("shows an API's routes as a list that cannot be connected", () => {
    const scene = partScene(seed, partId("Quotes API"))
    expect(scene.shapes.map((s) => s.data.kind)).toEqual(Array(5).fill("route"))
    expect(scene.shapes.every((s) => s.connectable === false)).toBe(true)
    const ys = scene.shapes.map((s) => s.y)
    expect(ys).toEqual([...ys].sort((a, b) => a - b))
    expect(new Set(scene.shapes.map((s) => s.x)).size).toBe(1)
    expect(scene.connectors).toEqual([])
  })

  it("is empty for other parts and unknown ids", () => {
    expect(partScene(seed, partId("Event worker")).shapes).toEqual([])
    expect(partScene(seed, "missing").shapes).toEqual([])
  })
})
