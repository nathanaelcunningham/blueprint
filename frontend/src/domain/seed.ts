import {
  addColumn,
  addEvent,
  addLink,
  addNote,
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
  createService,
  createStream,
  createSubscription,
  createTable,
  enableNats,
  setEmits,
  subscribe,
  updateColumn,
} from "./operations"
import { publishesPanelId, reactsPanelId } from "./panels"
import type { ArchitectureDocument, HttpMethod, ServiceKind } from "./schema"
import { suggestStream } from "./subject"

/**
 * An illustrative order-to-production flow used for first run and as a
 * reference. Nothing is placed: the app lays out unplaced items when a
 * document is opened.
 */
export function createSeedDocument(): ArchitectureDocument {
  let doc = enableNats(createDocument("Order to production (example)"))

  const service = (kind: ServiceKind, name: string, summary: string, description: string) => {
    const created = createService(doc, { kind, name, summary, description })
    doc = addService(doc, created)
    doc = addStream(doc, createStream(doc, suggestStream(created)))
    return created.id
  }
  const event = (publisherId: string, name: string, description: string) => {
    const created = createEvent(doc, { publisherId, name, description })
    doc = addEvent(doc, created)
    return created.id
  }
  const reaction = (eventId: string, serviceId: string, text: string, emits: string[] = []) => {
    const created = createSubscription({ eventId, serviceId, reaction: text })
    doc = subscribe(doc, created)
    for (const emitted of emits) doc = setEmits(doc, created.id, emitted, true)
    return created.id
  }

  const projects = service(
    "fullstack",
    "Projects",
    "Customer projects from first enquiry to delivery.",
    "Owns customer **projects** and their lifecycle, from first enquiry to delivery.\n\n- Source of truth for project status\n- Entry point for every order",
  )
  const quotes = service(
    "api",
    "Quotes",
    "Pricing and quotes for a project.",
    "Prices a project and tracks the quote through to acceptance.\n\n## Responsibilities\n\n- Draft and revise quotes with line items\n- Record the customer's decision\n\n## Not responsible for\n\n- Taking payment (see **Payments**)",
  )
  const payments = service(
    "api",
    "Payments",
    "Payment requests and receipts.",
    "Requests and records payments against accepted quotes.",
  )
  const production = service(
    "worker",
    "Production",
    "Releases paid orders to the shop floor.",
    "Takes over once an order is paid and releases it to production.",
  )

  const projectCreated = event(projects, "project.created", "A new project was opened.")
  const quoteCreated = event(quotes, "quote.created", "A quote was drafted for a project.")
  const quoteAccepted = event(quotes, "quote.accepted", "The customer accepted a quote.")
  const paymentRequested = event(
    payments,
    "payment.requested",
    "A payment was requested for an accepted quote.",
  )
  const paymentReceived = event(payments, "payment.received", "A payment on a quote was received.")
  const orderReleased = event(production, "order.released", "An order was released to production.")

  reaction(projectCreated, quotes, "Open a draft quote for the new project.", [quoteCreated])
  reaction(quoteAccepted, payments, "Request the deposit for the accepted quote.", [
    paymentRequested,
  ])
  reaction(quoteAccepted, projects, "Mark the project as sold.")
  reaction(paymentReceived, production, "Release the order to production.", [orderReleased])
  reaction(orderReleased, projects, "Move the project into production status.")

  // The Quotes service is filled in further to show what a defined service looks like.
  const part = (kind: Parameters<typeof createPart>[1]["kind"], name: string, text: string) => {
    const created = createPart(doc, { serviceId: quotes, kind, name, description: text })
    doc = addPart(doc, created)
    return created.id
  }
  const api = part("api", "Quotes API", "REST API for creating and revising quotes.")
  const worker = part("worker", "Event worker", "Consumes events from NATS and reacts to them.")
  const db = part("database", "quotes-db", "PostgreSQL database owned by this service.")
  const link = (sourceId: string, targetId: string, label: string) => {
    doc = addLink(doc, { ...createLink({ serviceId: quotes, sourceId, targetId }), label })
  }
  link(api, db, "reads / writes")
  link(worker, db, "writes")
  link(api, publishesPanelId(quotes), "publishes")
  link(reactsPanelId(quotes), worker, "consumed by")

  const route = (method: HttpMethod, path: string, description: string) => {
    doc = addRoute(doc, createRoute(doc, { partId: api, method, path, description }))
  }
  route("GET", "/quotes", "List quotes, filterable by project and status.")
  route("POST", "/quotes", "Draft a quote for a project.")
  route("GET", "/quotes/{id}", "Fetch one quote with its lines.")
  route("PATCH", "/quotes/{id}", "Revise a draft quote.")
  route("POST", "/quotes/{id}/accept", "Record the customer's acceptance.")

  const quoteTable = createTable(doc, { partId: db, name: "quote" })
  doc = addTable(doc, quoteTable)
  doc = addColumn(doc, quoteTable.id, createColumn({ name: "project_id", type: "uuid" }))
  doc = addColumn(doc, quoteTable.id, createColumn({ name: "status", type: "text" }))
  doc = addColumn(doc, quoteTable.id, createColumn({ name: "total", type: "numeric(12,2)" }))
  doc = addColumn(
    doc,
    quoteTable.id,
    createColumn({ name: "accepted_at", type: "timestamptz", nullable: true }),
  )

  const lineTable = createTable(doc, { partId: db, name: "quote_line" })
  const quoteRef = createColumn({ name: "quote_id", type: "uuid" })
  doc = addTable(doc, lineTable)
  doc = addColumn(doc, lineTable.id, quoteRef)
  doc = addColumn(doc, lineTable.id, createColumn({ name: "description", type: "text" }))
  doc = addColumn(doc, lineTable.id, createColumn({ name: "amount", type: "numeric(12,2)" }))
  const quotePk = quoteTable.columns[0]
  if (quotePk) {
    doc = updateColumn(doc, lineTable.id, quoteRef.id, {
      references: { tableId: quoteTable.id, columnId: quotePk.id },
    })
  }

  doc = addNote(
    doc,
    createNote(doc, {
      serviceId: quotes,
      title: "Open questions",
      markdown:
        "- Do revisions create a new quote or a new version?\n- Who can accept on behalf of a customer?",
    }),
  )

  return doc
}
