import { describe, expect, it } from "vitest"
import {
  type ArchitectureDocument,
  addColumn,
  addEvent,
  addForeignKey,
  addLink,
  addNote,
  addPanel,
  addPart,
  addRoute,
  addService,
  addStream,
  addTable,
  createColumn,
  createDocument,
  createEvent,
  createLink,
  createNote,
  createPart,
  createRoute,
  createSeedDocument,
  createService,
  createStream,
  createSubscription,
  createTable,
  documentSchema,
  enableNats,
  eventSubject,
  findEntity,
  hasPanel,
  homeCanvasOf,
  isValidSubject,
  moveColumn,
  NATS_HUB,
  parseDocument,
  patternsOverlap,
  publishesPanelId,
  ROOT_CANVAS,
  reactsPanelId,
  removeColumn,
  removeEvent,
  removeNats,
  removePanel,
  removePart,
  removeRoute,
  removeService,
  removeTable,
  resolveInnerConnection,
  serviceNeighborhood,
  serviceOfCanvas,
  setEmits,
  setPlacements,
  slugify,
  streamsCapturing,
  subjectMatches,
  subscribableEvents,
  subscribe,
  suggestStream,
  traceEventFlow,
  uniqueName,
  unsubscribe,
  updateColumn,
  updateEvent,
  updatePart,
  updateService,
  updateStream,
  validate,
} from "./index"

/** Quotes publishes quote.accepted; Payments reacts and emits payment.requested. */
function fixture() {
  let doc = enableNats(createDocument("Test"))
  const quotes = createService(doc, { name: "Quotes" })
  doc = addService(doc, quotes, { x: 0, y: 0 })
  const payments = createService(doc, { name: "Payments" })
  doc = addService(doc, payments, { x: 400, y: 0 })
  const quotesStream = createStream(doc, suggestStream(quotes))
  doc = addStream(doc, quotesStream)
  doc = addStream(doc, createStream(doc, suggestStream(payments)))
  const accepted = createEvent(doc, { name: "quote.accepted", publisherId: quotes.id })
  doc = addEvent(doc, accepted)
  const requested = createEvent(doc, { name: "payment.requested", publisherId: payments.id })
  doc = addEvent(doc, requested)
  const sub = createSubscription({ eventId: accepted.id, serviceId: payments.id })
  doc = subscribe(doc, sub)
  doc = setEmits(doc, sub.id, requested.id, true)
  return { doc, quotes, payments, accepted, requested, sub, quotesStream }
}

/** The fixture plus an API with a route, a database with two related tables, a note and a link. */
function richFixture() {
  const base = fixture()
  let { doc } = base
  const serviceId = base.payments.id
  const api = createPart(doc, { serviceId, kind: "api" })
  doc = addPart(doc, api, { x: 0, y: 200 })
  const route = createRoute(doc, { partId: api.id, method: "POST", path: "/payments" })
  doc = addRoute(doc, route, { x: 0, y: 0 })
  const db = createPart(doc, { serviceId, kind: "database" })
  doc = addPart(doc, db, { x: 300, y: 200 })
  const payment = createTable(doc, { partId: db.id, name: "payment" })
  doc = addTable(doc, payment, { x: 0, y: 400 })
  const refund = createTable(doc, { partId: db.id, name: "refund" })
  doc = addTable(doc, refund, { x: 300, y: 400 })
  const paymentId = createColumn({ name: "payment_id", type: "uuid" })
  doc = addColumn(doc, refund.id, paymentId)
  const pk = payment.columns[0]
  if (!pk) throw new Error("tables start with a primary key")
  doc = updateColumn(doc, refund.id, paymentId.id, {
    references: { tableId: payment.id, columnId: pk.id },
  })
  const note = createNote(doc, { serviceId })
  doc = addNote(doc, note, { x: 600, y: 0, w: 280, h: 180 })
  const link = createLink({ serviceId, sourceId: api.id, targetId: db.id })
  doc = addLink(doc, link)
  return { ...base, doc, api, route, db, payment, refund, paymentId, pk, note, link }
}

const codes = (doc: ArchitectureDocument) => validate(doc).map((i) => i.code)
const valid = (doc: ArchitectureDocument) => documentSchema.safeParse(doc).success

describe("subjects", () => {
  it("slugifies service names", () => {
    expect(slugify("  Order Management! ")).toBe("order-management")
  })

  it("derives the subject from publisher and event name", () => {
    const { doc, accepted } = fixture()
    expect(eventSubject(doc, accepted)).toBe("quotes.quote.accepted")
  })

  it("follows service renames and slug overrides", () => {
    const { doc, quotes, accepted } = fixture()
    const renamed = updateService(doc, quotes.id, { name: "Sales Quotes" })
    expect(eventSubject(renamed, accepted)).toBe("sales-quotes.quote.accepted")
    const overridden = updateService(doc, quotes.id, { slugOverride: "sales" })
    expect(eventSubject(overridden, accepted)).toBe("sales.quote.accepted")
  })

  it("prefers an explicit subject override", () => {
    const { doc, accepted } = fixture()
    const next = updateEvent(doc, accepted.id, { subjectOverride: "Legacy.Quote Accepted" })
    const event = next.events.find((e) => e.id === accepted.id)
    expect(event && eventSubject(next, event)).toBe("legacy.quote_accepted")
  })

  it("rejects empty tokens and wildcards", () => {
    expect(isValidSubject("quotes.quote.created")).toBe(true)
    expect(isValidSubject("quotes..created")).toBe(false)
    expect(isValidSubject("quotes.*")).toBe(false)
    expect(isValidSubject("quotes.>")).toBe(false)
    expect(isValidSubject("")).toBe(false)
  })
})

describe("streams", () => {
  it("matches subjects with NATS wildcards", () => {
    expect(subjectMatches("quotes.>", "quotes.quote.created")).toBe(true)
    expect(subjectMatches("quotes.>", "quotes")).toBe(false)
    expect(subjectMatches("quotes.*.created", "quotes.quote.created")).toBe(true)
    expect(subjectMatches("quotes.*", "quotes.quote.created")).toBe(false)
    expect(subjectMatches("quotes.quote.created", "quotes.quote.created")).toBe(true)
    expect(subjectMatches("payments.>", "quotes.quote.created")).toBe(false)
  })

  it("detects patterns that could capture the same subject", () => {
    expect(patternsOverlap("quotes.>", "quotes.quote.*")).toBe(true)
    expect(patternsOverlap("*.quote.created", "quotes.>")).toBe(true)
    expect(patternsOverlap("quotes.>", "payments.>")).toBe(false)
    expect(patternsOverlap("quotes.quote", "quotes.quote.created")).toBe(false)
  })

  it("suggests a stream named after the service prefix", () => {
    const { quotes } = fixture()
    expect(suggestStream({ ...quotes, name: "Order Management" })).toEqual({
      name: "ORDER_MANAGEMENT",
      subjects: ["order-management.>"],
    })
  })

  it("finds the stream that captures an event and follows renames", () => {
    const { doc, quotes, accepted, quotesStream } = fixture()
    expect(streamsCapturing(doc, accepted).map((s) => s.id)).toEqual([quotesStream.id])
    const renamed = updateService(doc, quotes.id, { name: "Sales" })
    expect(streamsCapturing(renamed, accepted)).toEqual([])
    expect(codes(renamed)).toContain("event-uncaptured")
    expect(codes(renamed)).toContain("stream-empty")
  })

  it("flags overlapping, invalid, empty and duplicate streams", () => {
    const { doc, quotesStream } = fixture()
    const overlapping = addStream(
      doc,
      createStream(doc, { name: "ALL", subjects: ["quotes.quote.*"] }),
    )
    expect(codes(overlapping).filter((c) => c === "stream-overlap")).toHaveLength(2)
    expect(codes(updateStream(doc, quotesStream.id, { subjects: ["quotes.>.x"] }))).toContain(
      "stream-invalid-subject",
    )
    expect(codes(updateStream(doc, quotesStream.id, { subjects: [] }))).toContain(
      "stream-no-subjects",
    )
    const twin = addStream(doc, createStream(doc, { name: "quotes", subjects: ["other.>"] }))
    expect(codes(twin).filter((c) => c === "stream-duplicate-name")).toHaveLength(2)
    expect(updateStream(doc, quotesStream.id, { subjects: ["quotes.>"] })).toBe(doc)
  })
})

describe("optional NATS", () => {
  it("starts without NATS, and services then cannot have events", () => {
    let doc = createDocument("Plain")
    const portal = createService(doc, { name: "Portal", kind: "frontend" })
    doc = addService(doc, portal)
    expect([doc.nats, portal.publishes, portal.reacts]).toEqual([false, false, false])
    expect(addEvent(doc, createEvent(doc, { publisherId: portal.id }))).toBe(doc)
    expect(addPanel(doc, portal.id, "publishes")).toBe(doc)
    expect(addStream(doc, createStream(doc))).toBe(doc)
    expect(valid(doc)).toBe(true)
  })

  it("adding NATS places it and leaves services without event panels", () => {
    let doc = createDocument("Plain")
    const portal = createService(doc, { name: "Portal" })
    doc = enableNats(addService(doc, portal), { x: 5, y: 6 })
    expect(doc.canvases[ROOT_CANVAS]?.items[NATS_HUB]).toEqual({ x: 5, y: 6 })
    expect(enableNats(doc)).toBe(doc)
    expect([doc.services[0]?.publishes, doc.services[0]?.reacts]).toEqual([false, false])
    expect([createService(doc).publishes, createService(doc).reacts]).toEqual([false, false])
  })

  it("adds the two event panels separately", () => {
    let doc = enableNats(createDocument("Plain"))
    const portal = createService(doc, { name: "Portal" })
    doc = addPanel(addService(doc, portal), portal.id, "publishes", { x: 1, y: 2 })
    expect([hasPanel(doc, portal.id, "publishes"), hasPanel(doc, portal.id, "reacts")]).toEqual([
      true,
      false,
    ])
    expect(doc.canvases[portal.id]?.items[publishesPanelId(portal.id)]).toEqual({ x: 1, y: 2 })
    expect(addPanel(doc, portal.id, "publishes")).toBe(doc)
    expect(addPanel(doc, "missing", "reacts")).toBe(doc)
    expect(valid(doc)).toBe(true)
  })

  it("publishing or reacting gives a service the matching panel", () => {
    const { doc, quotes, payments } = fixture()
    const panels = (id: string) => [hasPanel(doc, id, "publishes"), hasPanel(doc, id, "reacts")]
    expect(panels(quotes.id)).toEqual([true, false])
    expect(panels(payments.id)).toEqual([true, true])
    expect(valid(doc)).toBe(true)
  })

  it("removing a panel removes what it holds", () => {
    const { doc, quotes, payments, accepted, requested } = richFixture()
    const panel = publishesPanelId(payments.id)
    const next = setPlacements(doc, payments.id, { [panel]: { x: 1, y: 2 } })

    const noReactions = removePanel(next, payments.id, "reacts")
    expect(noReactions.subscriptions).toEqual([])
    expect(noReactions.events).toHaveLength(2)
    expect(hasPanel(noReactions, payments.id, "publishes")).toBe(true)

    const noEvents = removePanel(next, payments.id, "publishes")
    expect(noEvents.events.map((e) => e.id)).toEqual([accepted.id])
    expect(noEvents.events.some((e) => e.id === requested.id)).toBe(false)
    expect(noEvents.subscriptions[0]?.emits).toEqual([])
    expect(noEvents.canvases[payments.id]?.items[panel]).toBeUndefined()
    expect(valid(noEvents)).toBe(true)

    // Removing the publisher's panel takes the reactions to its events with it.
    const noSource = removePanel(next, quotes.id, "publishes")
    expect(noSource.subscriptions).toEqual([])
    expect(valid(noSource)).toBe(true)
    expect(removePanel(noSource, quotes.id, "publishes")).toBe(noSource)
  })

  it("removing a panel removes links that ended on it", () => {
    const { doc, payments, api } = richFixture()
    const panel = publishesPanelId(payments.id)
    const linked = addLink(
      doc,
      createLink({ serviceId: payments.id, sourceId: api.id, targetId: panel }),
    )
    const off = removePanel(linked, payments.id, "publishes")
    expect(off.links.some((l) => l.targetId === panel)).toBe(false)
    expect(off.links).toHaveLength(doc.links.length)
  })

  it("removing NATS removes every event, reaction and stream", () => {
    const { doc, quotes } = richFixture()
    const placed = enableNats(doc)
    const next = removeNats(setPlacements(placed, ROOT_CANVAS, { [NATS_HUB]: { x: 0, y: 0 } }))
    expect([next.nats, next.events, next.subscriptions, next.streams]).toEqual([false, [], [], []])
    expect(next.services.some((s) => s.publishes || s.reacts)).toBe(false)
    expect(next.canvases[ROOT_CANVAS]?.items[NATS_HUB]).toBeUndefined()
    expect(next.services.map((s) => s.id)).toContain(quotes.id)
    expect(next.tables).toHaveLength(2)
    expect(valid(next)).toBe(true)
    expect(removeNats(next)).toBe(next)
  })

  it("rejects stored documents with events but no NATS", () => {
    const { doc } = fixture()
    expect(parseDocument({ ...doc, nats: false }).ok).toBe(false)
  })
})

describe("operations", () => {
  it("returns the same reference for no-ops", () => {
    const { doc, quotes, sub, api, db, payment, pk } = richFixture()
    expect(updateService(doc, quotes.id, { name: "Quotes" })).toBe(doc)
    expect(updateService(doc, "missing", { name: "x" })).toBe(doc)
    expect(
      subscribe(doc, createSubscription({ eventId: sub.eventId, serviceId: sub.serviceId })),
    ).toBe(doc)
    expect(removeEvent(doc, "missing")).toBe(doc)
    expect(removePart(doc, "missing")).toBe(doc)
    expect(setPlacements(doc, ROOT_CANVAS, { [quotes.id]: { x: 0, y: 0 } })).toBe(doc)
    expect(updateColumn(doc, payment.id, pk.id, { name: "id" })).toBe(doc)
    expect(
      addLink(doc, createLink({ serviceId: api.serviceId, sourceId: api.id, targetId: db.id })),
    ).toBe(doc)
  })

  it("places new things on the right canvas", () => {
    const { doc, quotes, payments, accepted, sub, api, db, payment, route, quotesStream } =
      richFixture()
    expect(doc.canvases[ROOT_CANVAS]?.items[quotes.id]).toEqual({ x: 0, y: 0 })
    // Events and reactions are listed in panels, so they have no placement of their own.
    expect(doc.canvases[quotes.id]?.items[accepted.id]).toBeUndefined()
    expect(homeCanvasOf(doc, accepted.id)).toBe(quotes.id)
    expect(homeCanvasOf(doc, publishesPanelId(quotes.id))).toBe(quotes.id)
    expect(homeCanvasOf(doc, reactsPanelId("svc_missing"))).toBeNull()
    expect(homeCanvasOf(doc, quotesStream.id)).toBe(NATS_HUB)
    expect(doc.canvases[payments.id]?.items[api.id]).toEqual({ x: 0, y: 200 })
    expect(homeCanvasOf(doc, quotes.id)).toBe(ROOT_CANVAS)
    expect(doc.canvases[db.id]?.items[payment.id]).toEqual({ x: 0, y: 400 })
    expect(doc.canvases[api.id]?.items[route.id]).toEqual({ x: 0, y: 0 })
    expect(homeCanvasOf(doc, sub.id)).toBe(payments.id)
    expect(homeCanvasOf(doc, payment.id)).toBe(db.id)
    expect(homeCanvasOf(doc, route.id)).toBe(api.id)
    expect(serviceOfCanvas(doc, db.id)).toBe(payments.id)
    expect(serviceOfCanvas(doc, ROOT_CANVAS)).toBeNull()
    expect(findEntity(doc, api.id)?.type).toBe("part")
    expect(findEntity(doc, "missing")).toBeNull()
  })

  it("keeps every result schema-valid", () => {
    const { doc, quotes, payments, accepted, payment, api, db, route } = richFixture()
    for (const next of [
      doc,
      removePart(doc, db.id),
      removeRoute(doc, route.id),
      removeService(doc, quotes.id),
      removeService(doc, payments.id),
      removeEvent(doc, accepted.id),
      removeTable(doc, payment.id),
      removePart(doc, api.id),
    ]) {
      expect(valid(next)).toBe(true)
    }
  })

  it("removing a service removes everything defined inside it", () => {
    const { doc, quotes, payments, accepted } = richFixture()
    const next = removeService(doc, payments.id)
    expect(next.services.map((s) => s.id)).toEqual([quotes.id])
    expect(next.events.map((e) => e.id)).toEqual([accepted.id])
    expect([
      next.subscriptions,
      next.parts,
      next.tables,
      next.routes,
      next.notes,
      next.links,
    ]).toEqual([[], [], [], [], [], []])
    expect(Object.keys(next.canvases).sort()).toEqual([quotes.id, ROOT_CANVAS].sort())
    expect(next.canvases[ROOT_CANVAS]?.items[payments.id]).toBeUndefined()
  })

  it("removing a publisher removes other services' reactions to its events", () => {
    const { doc, quotes, payments, sub } = fixture()
    const next = removeService(doc, quotes.id)
    expect(next.subscriptions).toHaveLength(0)
    expect(next.events.map((e) => e.publisherId)).toEqual([payments.id])
    expect(sub.serviceId).toBe(payments.id)
  })

  it("removing an event drops its subscriptions and emits references", () => {
    const { doc, accepted, requested, sub } = fixture()
    const withoutRequested = removeEvent(doc, requested.id)
    expect(withoutRequested.subscriptions.find((s) => s.id === sub.id)?.emits).toEqual([])
    const withoutAccepted = removeEvent(doc, accepted.id)
    expect(withoutAccepted.subscriptions).toHaveLength(0)
  })

  it("only lets a reaction emit events its own service publishes", () => {
    const { doc, sub, accepted, requested } = fixture()
    expect(setEmits(doc, sub.id, accepted.id, true)).toBe(doc)
    expect(doc.subscriptions[0]?.emits).toEqual([requested.id])
  })

  it("removing a part removes its links, contents and canvas", () => {
    const { doc, api, db } = richFixture()
    const withoutApi = removePart(doc, api.id)
    expect(withoutApi.links).toHaveLength(0)
    expect(withoutApi.routes).toHaveLength(0)
    expect(withoutApi.canvases[api.id]).toBeUndefined()
    const withoutDb = removePart(doc, db.id)
    expect(withoutDb.tables).toHaveLength(0)
    expect(withoutDb.links).toHaveLength(0)
  })

  it("only databases hold tables and only APIs hold routes", () => {
    const { doc, api, db } = richFixture()
    expect(addTable(doc, createTable(doc, { partId: api.id }))).toBe(doc)
    expect(addRoute(doc, createRoute(doc, { partId: db.id }))).toBe(doc)
    expect(doc.canvases[db.id]).toBeDefined()
  })

  it("keeps a part's kind while it holds tables or routes", () => {
    const { doc, payments, api, db } = richFixture()
    expect(updatePart(doc, db.id, { kind: "queue" })).toBe(doc)
    expect(updatePart(doc, api.id, { kind: "worker" })).toBe(doc)
    const worker = createPart(doc, { serviceId: payments.id, kind: "worker" })
    const promoted = updatePart(addPart(doc, worker), worker.id, { kind: "database" })
    expect(promoted.canvases[worker.id]).toEqual({ items: {} })
  })

  it("adds a foreign key column pointing at the other table's primary key", () => {
    const { doc, payment, refund } = richFixture()
    const next = addForeignKey(doc, payment.id, refund.id)
    const added = next.tables.find((t) => t.id === payment.id)?.columns.at(-1)
    expect(added).toMatchObject({
      name: "refund_id",
      type: "uuid",
      references: { tableId: refund.id, columnId: refund.columns[0]?.id },
    })
    expect(addForeignKey(doc, payment.id, payment.id)).toBe(doc)
  })

  it("clears foreign keys when their target goes away", () => {
    const { doc, payment, refund, paymentId, pk } = richFixture()
    const ref = (d: ArchitectureDocument) =>
      d.tables.find((t) => t.id === refund.id)?.columns.find((c) => c.id === paymentId.id)
        ?.references
    expect(ref(doc)).toEqual({ tableId: payment.id, columnId: pk.id })
    expect(ref(removeTable(doc, payment.id))).toBeNull()
    expect(ref(removeColumn(doc, payment.id, pk.id))).toBeNull()
  })

  it("refuses foreign keys to other databases or to itself", () => {
    const { doc, quotes, refund, paymentId } = richFixture()
    const otherDb = createPart(doc, { serviceId: quotes.id, kind: "database" })
    const foreign = createTable(doc, { partId: otherDb.id })
    const withForeign = addTable(addPart(doc, otherDb), foreign)
    const target = foreign.columns[0]?.id ?? ""
    expect(
      updateColumn(withForeign, refund.id, paymentId.id, {
        references: { tableId: foreign.id, columnId: target },
      }),
    ).toBe(withForeign)
    expect(
      updateColumn(doc, refund.id, paymentId.id, {
        references: { tableId: refund.id, columnId: paymentId.id },
      }),
    ).toBe(doc)
  })

  it("reorders columns within bounds", () => {
    const { doc, refund, paymentId } = richFixture()
    const names = (d: ArchitectureDocument) =>
      d.tables.find((t) => t.id === refund.id)?.columns.map((c) => c.name)
    expect(names(moveColumn(doc, refund.id, paymentId.id, -1))).toEqual(["payment_id", "id"])
    expect(moveColumn(doc, refund.id, paymentId.id, 1)).toBe(doc)
  })

  it("merges partial placements and keeps sizes", () => {
    const { doc, payments, note } = richFixture()
    const moved = setPlacements(doc, payments.id, { [note.id]: { x: 5, y: 6 } })
    expect(moved.canvases[payments.id]?.items[note.id]).toEqual({ x: 5, y: 6, w: 280, h: 180 })
  })

  it("generates unique default names", () => {
    expect(uniqueName("New service", [])).toBe("New service")
    expect(uniqueName("New service", ["new service", "New service 2"])).toBe("New service 3")
    expect(uniqueName("new.event", ["new.event"], "-")).toBe("new.event-2")
  })
})

describe("connections", () => {
  it("parts, notes and event panels can be linked, once per direction", () => {
    const { doc, payments, api, db, note } = richFixture()
    const publishes = publishesPanelId(payments.id)
    expect(resolveInnerConnection(doc, payments.id, api.id, publishes)).toEqual({
      kind: "link",
      sourceId: api.id,
      targetId: publishes,
    })
    expect(
      resolveInnerConnection(doc, payments.id, reactsPanelId(payments.id), note.id)?.kind,
    ).toBe("link")
    expect(resolveInnerConnection(doc, payments.id, api.id, db.id)).toBeNull()
    expect(resolveInnerConnection(doc, payments.id, db.id, api.id)?.kind).toBe("link")
  })

  it("individual events and other services' panels cannot be linked", () => {
    const { doc, quotes, payments, api, requested, sub } = richFixture()
    expect(resolveInnerConnection(doc, payments.id, api.id, requested.id)).toBeNull()
    expect(resolveInnerConnection(doc, payments.id, sub.id, requested.id)).toBeNull()
    expect(resolveInnerConnection(doc, payments.id, api.id, publishesPanelId(quotes.id))).toBeNull()
  })

  it("table to table inside a database means a foreign key", () => {
    const { doc, db, api, payment, refund, route } = richFixture()
    expect(resolveInnerConnection(doc, db.id, payment.id, refund.id)).toEqual({
      kind: "foreignKey",
      fromTableId: payment.id,
      toTableId: refund.id,
    })
    expect(resolveInnerConnection(doc, api.id, route.id, route.id)).toBeNull()
  })

  it("refuses self links and things from another service", () => {
    const { doc, payments, api, accepted } = richFixture()
    expect(resolveInnerConnection(doc, payments.id, api.id, api.id)).toBeNull()
    expect(resolveInnerConnection(doc, payments.id, api.id, accepted.id)).toBeNull()
  })

  it("lists events a service does not react to yet", () => {
    const { doc, quotes, payments } = fixture()
    expect(subscribableEvents(doc, quotes.id, payments.id)).toEqual([])
    expect(subscribableEvents(doc, payments.id, quotes.id)).toHaveLength(1)
  })
})

describe("validation", () => {
  it("reports only the unconsumed event in the fixture", () => {
    expect(codes(fixture().doc)).toEqual(["event-no-subscribers"])
  })

  it("flags isolated services", () => {
    const { doc } = fixture()
    expect(codes(addService(doc, createService(doc)))).toContain("service-isolated")
  })

  it("flags duplicate subjects and prefixes", () => {
    const { doc, quotes, payments } = fixture()
    const twin = createEvent(doc, { name: "Quote.Accepted", publisherId: quotes.id })
    expect(codes(addEvent(doc, twin)).filter((c) => c === "event-duplicate-subject")).toHaveLength(
      2,
    )
    const clash = updateService(doc, payments.id, { slugOverride: "quotes" })
    expect(codes(clash).filter((c) => c === "service-duplicate-slug")).toHaveLength(2)
  })

  it("flags invalid subjects and self subscriptions", () => {
    const { doc, quotes, accepted } = fixture()
    expect(codes(updateEvent(doc, accepted.id, { name: "quote..accepted" }))).toContain(
      "event-invalid-subject",
    )
    const self = subscribe(doc, createSubscription({ eventId: accepted.id, serviceId: quotes.id }))
    expect(codes(self)).toContain("subscription-self")
  })

  it("flags table problems", () => {
    const { doc, db, payment, pk, refund } = richFixture()
    expect(codes(doc).filter((c) => c.startsWith("table") || c.startsWith("column"))).toEqual([])
    expect(codes(removeColumn(doc, payment.id, pk.id))).toContain("table-no-primary-key")
    const twin = addTable(doc, createTable(doc, { partId: db.id, name: "Payment" }))
    expect(codes(twin).filter((c) => c === "table-duplicate-name")).toHaveLength(2)
    const sameColumn = addColumn(doc, refund.id, createColumn({ name: "ID" }))
    expect(codes(sameColumn)).toContain("column-duplicate-name")
  })

  it("flags route problems", () => {
    const { doc, api } = richFixture()
    expect(codes(doc).filter((c) => c.startsWith("route"))).toEqual([])
    const twin = addRoute(
      doc,
      createRoute(doc, { partId: api.id, method: "POST", path: "/payments" }),
    )
    expect(codes(twin).filter((c) => c === "route-duplicate")).toHaveLength(2)
    const bad = addRoute(doc, createRoute(doc, { partId: api.id, path: "payments list" }))
    expect(codes(bad)).toContain("route-invalid-path")
  })

  it("orders errors before warnings before info", () => {
    const { doc, quotes, accepted } = fixture()
    const messy = subscribe(
      updateEvent(doc, accepted.id, { name: "" }),
      createSubscription({ eventId: accepted.id, serviceId: quotes.id }),
    )
    const severities = validate(messy).map((i) => i.severity)
    const rank = { error: 0, warning: 1, info: 2 }
    expect(severities).toEqual([...severities].sort((a, b) => rank[a] - rank[b]))
    expect(new Set(severities).size).toBe(3)
  })
})

describe("flow", () => {
  it("traces downstream through reactions and upstream to triggers", () => {
    const seed = createSeedDocument()
    const byName = (name: string) => seed.events.find((e) => e.name === name)?.id ?? ""
    const names = (ids: Set<string>) =>
      [...ids].map((id) => seed.events.find((e) => e.id === id)?.name).sort()

    const fromReceived = traceEventFlow(seed, byName("payment.received"))
    expect(names(fromReceived.eventIds)).toEqual(["order.released", "payment.received"])
    expect(fromReceived.serviceIds.size).toBe(3)
    expect(fromReceived.subscriptionIds.size).toBe(2)

    const fromRequested = traceEventFlow(seed, byName("payment.requested"))
    expect(names(fromRequested.eventIds)).toEqual(["payment.requested", "quote.accepted"])
    expect(fromRequested.subscriptionIds.size).toBe(1)
  })

  it("terminates on cycles", () => {
    const { doc, quotes, accepted, requested } = fixture()
    const back = createSubscription({ eventId: requested.id, serviceId: quotes.id })
    const cyclic = setEmits(subscribe(doc, back), back.id, accepted.id, true)
    const slice = traceEventFlow(cyclic, accepted.id)
    expect(slice.eventIds.size).toBe(2)
    expect(slice.subscriptionIds.size).toBe(2)
  })

  it("returns an empty slice for unknown ids", () => {
    const { doc } = fixture()
    expect(traceEventFlow(doc, "missing").eventIds.size).toBe(0)
    expect(serviceNeighborhood(doc, "missing").serviceIds.size).toBe(0)
  })

  it("collects a service's published and subscribed events", () => {
    const { doc, payments, accepted, requested, sub } = fixture()
    const slice = serviceNeighborhood(doc, payments.id)
    expect([...slice.eventIds].sort()).toEqual([accepted.id, requested.id].sort())
    expect([...slice.subscriptionIds]).toEqual([sub.id])
    expect(unsubscribe(doc, sub.id).subscriptions).toHaveLength(0)
  })
})

describe("parseDocument", () => {
  it("round-trips the seed through JSON", () => {
    const seed = createSeedDocument()
    expect(parseDocument(JSON.parse(JSON.stringify(seed)))).toEqual({ ok: true, document: seed })
    expect(validate(seed).filter((i) => i.severity !== "info")).toEqual([])
    expect(seed.services.map((s) => s.kind)).toEqual(["fullstack", "api", "api", "worker"])
    expect(createService(seed).kind).toBe("api")
    expect(seed.tables).toHaveLength(2)
    expect(seed.routes).toHaveLength(5)
    expect(seed.links).toHaveLength(4)
    expect(seed.streams.map((s) => s.name)).toEqual([
      "PROJECTS",
      "QUOTES",
      "PAYMENTS",
      "PRODUCTION",
    ])
  })

  it("rejects non-documents and newer versions", () => {
    expect(parseDocument(null).ok).toBe(false)
    expect(parseDocument([]).ok).toBe(false)
    expect(parseDocument({ name: "x" }).ok).toBe(false)
    const newer = parseDocument({ ...createSeedDocument(), schemaVersion: 99 })
    expect(newer.ok === false && newer.error).toMatch(/schema version 99/)
  })

  it("rejects dangling references and duplicate subscriptions", () => {
    const { doc, sub } = fixture()
    const dangling = { ...doc, events: doc.events.map((e) => ({ ...e, publisherId: "svc_gone" })) }
    expect(parseDocument(dangling).ok).toBe(false)
    const duplicated = {
      ...doc,
      subscriptions: [...doc.subscriptions, { ...sub, id: "sub_other" }],
    }
    expect(parseDocument(duplicated).ok).toBe(false)
  })

  it("upgrades a version 1 document", () => {
    const v1 = {
      schemaVersion: 1,
      id: "doc_old",
      name: "Old",
      services: [
        { id: "svc_a", name: "Quotes", slugOverride: null, description: "", color: "#2563eb" },
        { id: "svc_b", name: "Payments", slugOverride: null, description: "", color: "#059669" },
      ],
      events: [
        {
          id: "evt_1",
          name: "quote.accepted",
          publisherId: "svc_a",
          description: "",
          subjectOverride: null,
        },
        {
          id: "evt_2",
          name: "lost.event",
          publisherId: null,
          description: "",
          subjectOverride: null,
        },
      ],
      subscriptions: [
        { id: "sub_1", eventId: "evt_1", serviceId: "svc_b", reaction: "Pay", emits: [] },
      ],
      layout: {
        positions: { svc_a: { x: 10, y: 20 }, evt_1: { x: 300, y: 20 }, svc_b: { x: 600, y: 20 } },
      },
    }
    const result = parseDocument(v1)
    if (!result.ok) throw new Error(result.error)
    const doc = result.document
    expect(doc.schemaVersion).toBe(8)
    expect(doc.nats).toBe(true)
    expect(doc.services.every((s) => s.publishes && s.reacts)).toBe(true)
    expect(doc.services.map((s) => [s.summary, s.kind])).toEqual([
      ["", "api"],
      ["", "api"],
      ["", "api"],
    ])
    expect(doc.streams.map((s) => [s.name, s.subjects])).toEqual([
      ["QUOTES", ["quotes.>"]],
      ["UNASSIGNED", ["unassigned.>"]],
    ])
    expect(doc.canvases[ROOT_CANVAS]?.items).toEqual({
      svc_a: { x: 10, y: 20 },
      svc_b: { x: 600, y: 20 },
    })
    expect(Object.keys(doc.canvases).sort()).toEqual(["root", "svc_a", "svc_b", "svc_unassigned"])
    expect(doc.events.find((e) => e.id === "evt_2")?.publisherId).toBe("svc_unassigned")
    expect(doc.subscriptions).toHaveLength(1)
    expect([doc.parts, doc.tables, doc.routes, doc.notes, doc.links]).toEqual([[], [], [], [], []])
    expect("layout" in doc).toBe(false)
  })

  it("upgrades a version 2 document by moving tables into a database", () => {
    const service = (id: string, name: string) => ({
      id,
      name,
      slugOverride: null,
      description: "",
      color: "#2563eb",
    })
    const table = (id: string, serviceId: string) => ({
      id,
      serviceId,
      name: id,
      description: "",
      columns: [
        {
          id: `${id}_pk`,
          name: "id",
          type: "uuid",
          primaryKey: true,
          nullable: false,
          references: null,
        },
      ],
    })
    const v2 = {
      schemaVersion: 2,
      id: "doc_v2",
      name: "Two",
      services: [service("svc_a", "Quotes"), service("svc_b", "Payments")],
      events: [],
      subscriptions: [],
      parts: [
        { id: "prt_api", serviceId: "svc_a", kind: "api", name: "API", description: "" },
        { id: "prt_db", serviceId: "svc_a", kind: "database", name: "quotes-db", description: "" },
      ],
      tables: [table("tbl_1", "svc_a"), table("tbl_2", "svc_a"), table("tbl_3", "svc_b")],
      notes: [],
      links: [
        { id: "lnk_1", serviceId: "svc_a", sourceId: "prt_api", targetId: "tbl_1", label: "reads" },
        {
          id: "lnk_2",
          serviceId: "svc_a",
          sourceId: "prt_api",
          targetId: "tbl_2",
          label: "writes",
        },
        { id: "lnk_3", serviceId: "svc_a", sourceId: "prt_db", targetId: "tbl_1", label: "holds" },
      ],
      canvases: {
        root: { items: { svc_a: { x: 0, y: 0 }, svc_b: { x: 400, y: 0 } } },
        svc_a: {
          items: { prt_api: { x: 0, y: 0 }, prt_db: { x: 0, y: 200 }, tbl_1: { x: 50, y: 60 } },
        },
        svc_b: { items: {} },
      },
    }
    const result = parseDocument(v2)
    if (!result.ok) throw new Error(result.error)
    const doc = result.document
    expect(doc.tables.map((t) => t.partId)).toEqual(["prt_db", "prt_db", "prt_db_svc_b"])
    expect(doc.parts.find((p) => p.id === "prt_db_svc_b")).toMatchObject({
      serviceId: "svc_b",
      kind: "database",
    })
    expect(doc.canvases.prt_db?.items).toEqual({ tbl_1: { x: 50, y: 60 } })
    expect(doc.canvases.svc_a?.items.tbl_1).toBeUndefined()
    expect(Object.keys(doc.canvases).sort()).toEqual(
      ["prt_api", "prt_db", "prt_db_svc_b", "root", "svc_a", "svc_b"].sort(),
    )
    // Two links to tables collapse into one link to the database; the self link goes.
    expect(doc.links.map((l) => [l.sourceId, l.targetId])).toEqual([["prt_api", "prt_db"]])
    expect(doc.routes).toEqual([])
  })
})

describe("upgrade from version 3", () => {
  it("replaces event shapes with panels, retargets links and adds streams", () => {
    const service = (id: string, name: string) => ({
      id,
      name,
      slugOverride: null,
      description: "",
      color: "#2563eb",
    })
    const v3 = {
      schemaVersion: 3,
      id: "doc_v3",
      name: "Three",
      services: [service("svc_a", "Quotes"), service("svc_b", "Payments")],
      events: [
        {
          id: "evt_1",
          name: "quote.accepted",
          publisherId: "svc_a",
          description: "",
          subjectOverride: null,
        },
      ],
      subscriptions: [
        { id: "sub_1", eventId: "evt_1", serviceId: "svc_b", reaction: "Pay", emits: [] },
      ],
      parts: [{ id: "prt_api", serviceId: "svc_a", kind: "api", name: "API", description: "" }],
      tables: [],
      routes: [],
      notes: [],
      links: [
        {
          id: "lnk_1",
          serviceId: "svc_a",
          sourceId: "prt_api",
          targetId: "evt_1",
          label: "publishes",
        },
      ],
      canvases: {
        root: { items: { svc_a: { x: 0, y: 0 }, svc_b: { x: 400, y: 0 } } },
        svc_a: {
          items: { svc_a: { x: 0, y: 0 }, prt_api: { x: 0, y: 300 }, evt_1: { x: 700, y: 0 } },
        },
        svc_b: { items: { sub_1: { x: 400, y: 0 } } },
        prt_api: { items: {} },
      },
    }
    const result = parseDocument(v3)
    if (!result.ok) throw new Error(result.error)
    const doc = result.document
    expect(doc.canvases.svc_a?.items).toEqual({ svc_a: { x: 0, y: 0 }, prt_api: { x: 0, y: 300 } })
    expect(doc.canvases.svc_b?.items).toEqual({})
    expect(doc.links.map((l) => [l.sourceId, l.targetId, l.label])).toEqual([
      ["prt_api", publishesPanelId("svc_a"), "publishes"],
    ])
    expect(doc.streams).toEqual([
      {
        id: "str_svc_a",
        name: "QUOTES",
        subjects: ["quotes.>"],
        retention: "limits",
        storage: "file",
        description: "",
      },
    ])
    expect(codes(doc)).not.toContain("event-uncaptured")
  })
})
