import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Box,
  Database as DatabaseIcon,
  MousePointerClick,
  Plus,
  Radio,
  StickyNote,
  Table2,
  Trash2,
  X,
  Zap,
} from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  type ArchitectureDocument,
  addColumn,
  createColumn,
  type EventDef,
  eventSubject,
  findEntity,
  HTTP_METHODS,
  type HttpMethod,
  hasEventActivity,
  isOpenablePart,
  type Link,
  moveColumn,
  NATS_HUB,
  type Note,
  PART_KIND_LABELS,
  PART_KINDS,
  type Part,
  type PartKind,
  panelKind,
  partHasContents,
  type Route,
  removeColumn,
  renameDocument,
  SERVICE_COLORS,
  SERVICE_KIND_LABELS,
  SERVICE_KINDS,
  type Service,
  type ServiceKind,
  STREAM_RETENTIONS,
  STREAM_STORAGES,
  type Stream,
  type Subscription,
  serviceSlug,
  setEmits,
  setUsesEvents,
  slugify,
  streamsCapturing,
  type Table,
  updateColumn,
  updateEvent,
  updateLink,
  updateNote,
  updatePart,
  updateRoute,
  updateService,
  updateStream,
  updateSubscription,
  updateTable,
} from "@/domain"
import { cn } from "@/lib/utils"
import { type HubLine, parseHubLine } from "@/scenes/scene"
import { METHOD_COLORS, PART_ICONS, SERVICE_KIND_ICONS } from "@/scenes/shapes/shapes"
import {
  addEventToService,
  addStreamFor,
  addToPart,
  focusOn,
  openHub,
  openPart,
  openService,
  reactTo,
  removeElements,
} from "@/store/actions"
import { applyToDocument, useDocument } from "@/store/documentStore"
import { type Level, useUiStore } from "@/store/uiStore"
import { CellInput, EmptyHint, Section, TextAreaField, TextField } from "./fields"

const NONE = "none"
type Doc = ArchitectureDocument

function Header({ icon, kind, title }: { icon: ReactNode; kind: string; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      {icon}
      <div className="flex min-w-0 flex-col">
        <span className="text-muted-foreground text-xs">{kind}</span>
        <span className="truncate font-semibold leading-tight">{title}</span>
      </div>
    </div>
  )
}

function LinkRow({
  id,
  icon,
  title,
  subtitle,
}: {
  id: string
  icon: ReactNode
  title: string
  subtitle?: string
}) {
  return (
    <button
      type="button"
      onClick={() => focusOn(id)}
      className="flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:bg-muted"
    >
      {icon}
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm leading-tight">{title}</span>
        {subtitle && (
          <span className="truncate text-muted-foreground text-xs leading-tight">{subtitle}</span>
        )}
      </span>
    </button>
  )
}

function DeleteButton({ ids, label }: { ids: string[]; label: string }) {
  return (
    <Button variant="destructive" className="self-start" onClick={() => removeElements(ids)}>
      <Trash2 />
      {label}
    </Button>
  )
}

const eventIcon = (color?: string) => (
  <Zap className="size-4 shrink-0" style={{ color: color ?? "#94a3b8" }} />
)
function serviceIcon(service: Service | undefined, className = "size-4 shrink-0") {
  const Icon = service ? SERVICE_KIND_ICONS[service.kind] : Box
  return <Icon className={className} style={{ color: service?.color }} />
}
const serviceOf = (doc: Doc, id: string | undefined) => doc.services.find((s) => s.id === id)

function ServiceInspector({ doc, service }: { doc: Doc; service: Service }) {
  const inside = useUiStore((state) => state.level.type === "service")
  const published = doc.events.filter((e) => e.publisherId === service.id)
  const reactions = doc.subscriptions.filter((s) => s.serviceId === service.id)
  const eventsLocked = !doc.nats || (service.usesEvents && hasEventActivity(doc, service.id))
  const update = (patch: Partial<Omit<Service, "id" | "usesEvents">>) =>
    applyToDocument((current) => updateService(current, service.id, patch))

  return (
    <>
      <Header
        icon={serviceIcon(service, "size-5 shrink-0")}
        kind={`${SERVICE_KIND_LABELS[service.kind]} service`}
        title={service.name.trim() || "Unnamed"}
      />
      {!inside && (
        <Button variant="outline" className="self-start" onClick={() => openService(service.id)}>
          Open service
          <ArrowRight />
        </Button>
      )}
      <TextField
        label="Name"
        value={service.name}
        onCommit={(name) => update({ name: name.trim() })}
      />
      <div className="flex flex-col gap-1.5">
        <Label>Kind</Label>
        <Select
          value={service.kind}
          onValueChange={(kind) => update({ kind: kind as ServiceKind })}
        >
          <SelectTrigger className="w-full" aria-label="Service kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SERVICE_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {SERVICE_KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <TextAreaField
        label="Short description"
        rows={2}
        value={service.summary}
        placeholder="What this service is, in a sentence"
        hint="Shown on the service's box at the system level. Up to two lines fit."
        onCommit={(summary) => update({ summary: summary.replace(/\s+/g, " ").trim() })}
      />
      <TextField
        label="Subject prefix"
        mono
        value={service.slugOverride ?? ""}
        placeholder={slugify(service.name) || "derived from name"}
        hint="First token of every subject this service publishes. Leave empty to derive it from the name."
        onCommit={(value) => update({ slugOverride: value.trim() || null })}
      />
      <div className="flex flex-col gap-1.5">
        <Label>Color</Label>
        <div className="flex flex-wrap gap-1.5">
          {SERVICE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Use color ${color}`}
              aria-pressed={service.color === color}
              onClick={() => update({ color })}
              className={cn(
                "size-6 rounded-full transition-transform hover:scale-110",
                service.color === color && "ring-2 ring-ring ring-offset-2 ring-offset-background",
              )}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
      <TextAreaField
        label="Overview"
        mono
        rows={10}
        value={service.description}
        placeholder={"What this service owns and is responsible for.\n\nMarkdown is supported."}
        hint="Markdown. Shown on the overview card inside the service."
        onCommit={(description) => update({ description })}
      />

      <div className="flex flex-col gap-1.5">
        <label
          className={cn(
            "flex items-center gap-2.5 text-sm",
            eventsLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer",
          )}
        >
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={service.usesEvents}
            disabled={eventsLocked}
            onChange={(change) =>
              applyToDocument((current) =>
                setUsesEvents(current, service.id, change.target.checked),
              )
            }
          />
          Publishes or reacts to events through NATS
        </label>
        <p className="text-muted-foreground text-xs">
          {!doc.nats
            ? "Add NATS JetStream at the top level first."
            : service.usesEvents && eventsLocked
              ? "Remove this service's events and reactions before turning this off."
              : "Turn off for a service that does not use messaging, such as a plain frontend."}
        </p>
      </div>

      {service.usesEvents && (
        <>
          <Section
            title={`Publishes (${published.length})`}
            action={
              <Button variant="ghost" size="xs" onClick={() => addEventToService(service.id)}>
                <Plus />
                New event
              </Button>
            }
          >
            {published.length === 0 && (
              <EmptyHint>This service does not publish any events.</EmptyHint>
            )}
            {published.map((event) => (
              <LinkRow
                key={event.id}
                id={event.id}
                icon={eventIcon(service.color)}
                title={event.name || "unnamed"}
                subtitle={eventSubject(doc, event)}
              />
            ))}
          </Section>

          <Section title={`Reacts to (${reactions.length})`}>
            {reactions.length === 0 && (
              <EmptyHint>
                Nothing yet. At the system level, drag from another service onto this one.
              </EmptyHint>
            )}
            {reactions.map((sub) => {
              const event = doc.events.find((e) => e.id === sub.eventId)
              return (
                <LinkRow
                  key={sub.id}
                  id={sub.id}
                  icon={eventIcon(serviceOf(doc, event?.publisherId)?.color)}
                  title={event?.name || "unnamed"}
                  subtitle={sub.reaction || "No reaction described"}
                />
              )
            })}
          </Section>
        </>
      )}

      <DeleteButton ids={[service.id]} label="Delete service" />
    </>
  )
}

function EventInspector({ doc, event }: { doc: Doc; event: EventDef }) {
  // A freshly created event is named here, so its name field takes focus.
  const naming = useUiStore((state) => state.renameRequest?.id === event.id)
  const streams = streamsCapturing(doc, event)
  const publisher = serviceOf(doc, event.publisherId)
  const subscriptions = doc.subscriptions.filter((s) => s.eventId === event.id)
  const triggers = doc.subscriptions.filter((s) => s.emits.includes(event.id))
  const candidates = doc.services.filter(
    (s) =>
      s.usesEvents &&
      s.id !== event.publisherId &&
      !subscriptions.some((sub) => sub.serviceId === s.id),
  )
  const update = (patch: Partial<Omit<EventDef, "id" | "publisherId">>) =>
    applyToDocument((current) => updateEvent(current, event.id, patch))

  return (
    <>
      <Header
        icon={<Zap className="size-5 shrink-0" style={{ color: publisher?.color }} />}
        kind={`Event published by ${publisher?.name || "Unnamed"}`}
        title={event.name.trim() || "unnamed"}
      />
      <TextField
        label="Name"
        mono
        autoSelect={naming}
        value={event.name}
        placeholder="entity.happened"
        hint="Dotted, past tense: quote.created, payment.received."
        onCommit={(name) => update({ name: name.trim() })}
      />
      <TextField
        label="NATS subject"
        mono
        value={event.subjectOverride ?? ""}
        placeholder={publisher ? `${serviceSlug(publisher)}.${event.name}` : undefined}
        hint={
          <>
            Published on{" "}
            <code className="font-mono text-foreground">{eventSubject(doc, event)}</code>. Leave
            empty to derive it from the service and name.
          </>
        }
        onCommit={(value) => update({ subjectOverride: value.trim() || null })}
      />
      <TextAreaField
        label="Description"
        value={event.description}
        placeholder="What happened, in business terms"
        onCommit={(description) => update({ description })}
      />

      <Section title="Captured by stream">
        {streams.map((stream) => (
          <LinkRow
            key={stream.id}
            id={stream.id}
            icon={<DatabaseIcon className="size-4 shrink-0 text-muted-foreground" />}
            title={stream.name || "unnamed"}
            subtitle={stream.subjects.join(", ")}
          />
        ))}
        {streams.length === 0 && (
          <>
            <EmptyHint>
              No stream captures this subject, so the event would not be stored.
            </EmptyHint>
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => addStreamFor(event.publisherId)}
            >
              <Plus />
              Create stream for {publisher?.name || "this service"}
            </Button>
          </>
        )}
      </Section>

      <Section title={`Subscribers (${subscriptions.length})`}>
        {subscriptions.length === 0 && <EmptyHint>Nothing reacts to this event yet.</EmptyHint>}
        {subscriptions.map((sub) => {
          const service = serviceOf(doc, sub.serviceId)
          return (
            <LinkRow
              key={sub.id}
              id={sub.id}
              icon={serviceIcon(service)}
              title={service?.name || "Unnamed"}
              subtitle={sub.reaction || "No reaction described"}
            />
          )
        })}
        {candidates.length > 0 && (
          <Select value="" onValueChange={(serviceId) => reactTo(serviceId, { eventId: event.id })}>
            <SelectTrigger className="w-full" aria-label="Add subscriber">
              <SelectValue placeholder="Add subscriber..." />
            </SelectTrigger>
            <SelectContent>
              {candidates.map((service) => (
                <SelectItem key={service.id} value={service.id}>
                  {service.name || "Unnamed"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Section>

      {triggers.length > 0 && (
        <Section title={`Emitted in reaction to (${triggers.length})`}>
          {triggers.map((sub) => {
            const cause = doc.events.find((e) => e.id === sub.eventId)
            return (
              <LinkRow
                key={sub.id}
                id={sub.id}
                icon={eventIcon(serviceOf(doc, cause?.publisherId)?.color)}
                title={cause?.name || "unnamed"}
                subtitle={sub.reaction || undefined}
              />
            )
          })}
        </Section>
      )}

      <DeleteButton ids={[event.id]} label="Delete event" />
    </>
  )
}

function SubscriptionInspector({ doc, subscription }: { doc: Doc; subscription: Subscription }) {
  const event = doc.events.find((e) => e.id === subscription.eventId)
  const service = serviceOf(doc, subscription.serviceId)
  const publisher = serviceOf(doc, event?.publisherId)
  const emittable = doc.events.filter((e) => e.publisherId === subscription.serviceId)

  return (
    <>
      <Header
        icon={<Zap className="size-5 shrink-0" style={{ color: publisher?.color }} />}
        kind={`Reaction in ${service?.name || "Unnamed"}`}
        title={`On ${event?.name || "unnamed"}`}
      />
      {event && (
        <LinkRow
          id={event.id}
          icon={eventIcon(publisher?.color)}
          title={event.name || "unnamed"}
          subtitle={`Published by ${publisher?.name || "Unnamed"} - open definition`}
        />
      )}
      <TextAreaField
        label="Reaction"
        value={subscription.reaction}
        placeholder="What the service does when this event arrives"
        onCommit={(reaction) =>
          applyToDocument((current) => updateSubscription(current, subscription.id, { reaction }))
        }
      />

      <Section title="Emits in response">
        {emittable.length === 0 ? (
          <EmptyHint>
            {service?.name || "This service"} publishes no events yet. Add one to describe what this
            reaction leads to.
          </EmptyHint>
        ) : (
          <div className="flex flex-col gap-1">
            {emittable.map((candidate) => (
              <label
                key={candidate.id}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={subscription.emits.includes(candidate.id)}
                  onChange={(change) =>
                    applyToDocument((current) =>
                      setEmits(current, subscription.id, candidate.id, change.target.checked),
                    )
                  }
                />
                <span className="truncate font-mono text-xs">{candidate.name || "unnamed"}</span>
              </label>
            ))}
          </div>
        )}
      </Section>

      <DeleteButton ids={[subscription.id]} label="Remove reaction" />
    </>
  )
}

function PartInspector({ doc, part }: { doc: Doc; part: Part }) {
  const Icon = PART_ICONS[part.kind]
  const inside = useUiStore((state) => state.level.type === "part" && state.level.id === part.id)
  const tables = doc.tables.filter((t) => t.partId === part.id)
  const routes = doc.routes.filter((r) => r.partId === part.id)
  const locked = partHasContents(doc, part.id)
  const update = (patch: Partial<Omit<Part, "id" | "serviceId">>) =>
    applyToDocument((current) => updatePart(current, part.id, patch))

  return (
    <>
      <Header
        icon={<Icon className="size-5 shrink-0 text-muted-foreground" />}
        kind={PART_KIND_LABELS[part.kind]}
        title={part.name.trim() || "Unnamed"}
      />
      {isOpenablePart(part) && !inside && (
        <Button variant="outline" className="self-start" onClick={() => openPart(part.id)}>
          {part.kind === "database" ? "Open to define tables" : "Open to define routes"}
          <ArrowRight />
        </Button>
      )}
      <TextField
        label="Name"
        value={part.name}
        onCommit={(name) => update({ name: name.trim() })}
      />
      <div className="flex flex-col gap-1.5">
        <Label>Kind</Label>
        <Select
          value={part.kind}
          disabled={locked}
          onValueChange={(kind) => update({ kind: kind as PartKind })}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PART_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {PART_KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {locked && (
          <p className="text-muted-foreground text-xs">
            The kind is fixed while this part has {part.kind === "database" ? "tables" : "routes"}.
          </p>
        )}
      </div>
      <TextAreaField
        label="Description"
        value={part.description}
        placeholder="What it does, technology, hosting"
        onCommit={(description) => update({ description })}
      />

      {part.kind === "database" && (
        <Section
          title={`Tables (${tables.length})`}
          action={
            <Button variant="ghost" size="xs" onClick={() => addToPart(part.id)}>
              <Plus />
              New table
            </Button>
          }
        >
          {tables.length === 0 && <EmptyHint>No tables defined yet.</EmptyHint>}
          {tables.map((table) => (
            <LinkRow
              key={table.id}
              id={table.id}
              icon={<Table2 className="size-4 shrink-0 text-muted-foreground" />}
              title={table.name || "unnamed"}
              subtitle={`${table.columns.length} column${table.columns.length === 1 ? "" : "s"}`}
            />
          ))}
        </Section>
      )}

      {part.kind === "api" && (
        <Section
          title={`Routes (${routes.length})`}
          action={
            <Button variant="ghost" size="xs" onClick={() => addToPart(part.id)}>
              <Plus />
              New route
            </Button>
          }
        >
          {routes.length === 0 && <EmptyHint>No routes defined yet.</EmptyHint>}
          {routes.map((route) => (
            <LinkRow
              key={route.id}
              id={route.id}
              icon={<MethodBadge method={route.method} />}
              title={route.path || "/"}
              subtitle={route.description || undefined}
            />
          ))}
        </Section>
      )}

      <DeleteButton ids={[part.id]} label="Delete part" />
    </>
  )
}

function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span
      className="w-12 shrink-0 rounded py-0.5 text-center font-mono font-semibold text-[10px] text-white"
      style={{ backgroundColor: METHOD_COLORS[method] }}
    >
      {method}
    </span>
  )
}

function RouteInspector({ doc, route }: { doc: Doc; route: Route }) {
  const api = doc.parts.find((p) => p.id === route.partId)
  const update = (patch: Partial<Omit<Route, "id" | "partId">>) =>
    applyToDocument((current) => updateRoute(current, route.id, patch))
  return (
    <>
      <Header
        icon={<MethodBadge method={route.method} />}
        kind={`Route of ${api?.name || "Unnamed"}`}
        title={route.path || "/"}
      />
      <div className="flex flex-col gap-1.5">
        <Label>Method</Label>
        <Select
          value={route.method}
          onValueChange={(method) => update({ method: method as HttpMethod })}
        >
          <SelectTrigger className="w-full font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HTTP_METHODS.map((method) => (
              <SelectItem key={method} value={method} className="font-mono">
                {method}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <TextField
        label="Path"
        mono
        value={route.path}
        placeholder="/quotes/{id}"
        hint="Use {name} for path parameters."
        onCommit={(path) => update({ path: path.trim() })}
      />
      <TextAreaField
        label="Description"
        rows={5}
        value={route.description}
        placeholder="What it does, request and response in brief"
        onCommit={(description) => update({ description })}
      />
      <DeleteButton ids={[route.id]} label="Delete route" />
    </>
  )
}

function TableInspector({ doc, table }: { doc: Doc; table: Table }) {
  const targets = doc.tables
    .filter((t) => t.partId === table.partId)
    .flatMap((t) => t.columns.map((c) => ({ table: t, column: c })))

  return (
    <>
      <Header
        icon={<Table2 className="size-5 shrink-0 text-muted-foreground" />}
        kind="Table"
        title={table.name.trim() || "unnamed"}
      />
      <TextField
        label="Name"
        mono
        value={table.name}
        onCommit={(name) => applyToDocument((d) => updateTable(d, table.id, { name: name.trim() }))}
      />
      <TextAreaField
        label="Description"
        value={table.description}
        placeholder="What a row represents"
        onCommit={(description) =>
          applyToDocument((d) => updateTable(d, table.id, { description }))
        }
      />

      <Section
        title={`Columns (${table.columns.length})`}
        action={
          <Button
            variant="ghost"
            size="xs"
            onClick={() => applyToDocument((d) => addColumn(d, table.id, createColumn()))}
          >
            <Plus />
            Add column
          </Button>
        }
      >
        {table.columns.length === 0 && <EmptyHint>No columns yet.</EmptyHint>}
        {table.columns.map((column, index) => {
          const update = (patch: Parameters<typeof updateColumn>[3]) =>
            applyToDocument((d) => updateColumn(d, table.id, column.id, patch))
          const reference = column.references
            ? `${column.references.tableId}:${column.references.columnId}`
            : NONE
          return (
            <div key={column.id} className="flex flex-col gap-1.5 rounded-lg border p-2">
              <div className="flex items-center gap-1">
                <CellInput
                  ariaLabel="Column name"
                  value={column.name}
                  placeholder="name"
                  className="flex-1"
                  onCommit={(name) => update({ name: name.trim() })}
                />
                <CellInput
                  ariaLabel="Column type"
                  value={column.type}
                  placeholder="type"
                  className="w-24"
                  onCommit={(type) => update({ type: type.trim() })}
                />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    checked={column.primaryKey}
                    onChange={(change) =>
                      update({
                        primaryKey: change.target.checked,
                        nullable: change.target.checked ? false : column.nullable,
                      })
                    }
                  />
                  PK
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    checked={column.nullable}
                    disabled={column.primaryKey}
                    onChange={(change) => update({ nullable: change.target.checked })}
                  />
                  Null
                </label>
                <div className="ml-auto flex items-center">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Move column up"
                    disabled={index === 0}
                    onClick={() => applyToDocument((d) => moveColumn(d, table.id, column.id, -1))}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Move column down"
                    disabled={index === table.columns.length - 1}
                    onClick={() => applyToDocument((d) => moveColumn(d, table.id, column.id, 1))}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Remove column"
                    onClick={() => applyToDocument((d) => removeColumn(d, table.id, column.id))}
                  >
                    <X />
                  </Button>
                </div>
              </div>
              <Select
                value={reference}
                onValueChange={(value) => {
                  const [tableId, columnId] = value.split(":")
                  update({
                    references:
                      value === NONE || !tableId || !columnId ? null : { tableId, columnId },
                  })
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full font-mono text-xs"
                  aria-label="References"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No foreign key</SelectItem>
                  {targets
                    .filter((t) => t.column.id !== column.id)
                    .map((t) => (
                      <SelectItem key={t.column.id} value={`${t.table.id}:${t.column.id}`}>
                        {"-> "}
                        {t.table.name}.{t.column.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )
        })}
      </Section>

      <DeleteButton ids={[table.id]} label="Delete table" />
    </>
  )
}

function NoteInspector({ note }: { note: Note }) {
  const update = (patch: Partial<Pick<Note, "title" | "markdown">>) =>
    applyToDocument((current) => updateNote(current, note.id, patch))
  return (
    <>
      <Header
        icon={<StickyNote className="size-5 shrink-0 text-amber-500" />}
        kind="Note"
        title={note.title.trim() || "Untitled"}
      />
      <TextField
        label="Title"
        value={note.title}
        onCommit={(title) => update({ title: title.trim() })}
      />
      <TextAreaField
        label="Content"
        mono
        rows={14}
        value={note.markdown}
        placeholder="Markdown: headings, lists, tables, code..."
        hint="Markdown. Resize the note on the canvas to show more of it."
        onCommit={(markdown) => update({ markdown })}
      />
      <DeleteButton ids={[note.id]} label="Delete note" />
    </>
  )
}

/** A short name for whatever an id refers to, for describing the ends of a link. */
function describe(doc: Doc, id: string): { title: string; kind: string } {
  const panel = panelKind(id)
  if (panel) return { title: panel === "reacts" ? "Reacts to" : "Publishes", kind: "Event panel" }
  const entity = findEntity(doc, id)
  switch (entity?.type) {
    case "event":
      return { title: entity.event.name || "unnamed", kind: "Event" }
    case "subscription": {
      const event = doc.events.find((e) => e.id === entity.subscription.eventId)
      return { title: event?.name || "unnamed", kind: "Reaction" }
    }
    case "part":
      return { title: entity.part.name || "Unnamed", kind: PART_KIND_LABELS[entity.part.kind] }
    case "table":
      return { title: entity.table.name || "unnamed", kind: "Table" }
    case "route":
      return { title: `${entity.route.method} ${entity.route.path}`, kind: "Route" }
    case "note":
      return { title: entity.note.title || "Untitled", kind: "Note" }
    default:
      return { title: "Missing", kind: "" }
  }
}

function LinkInspector({ doc, link }: { doc: Doc; link: Link }) {
  const from = describe(doc, link.sourceId)
  const to = describe(doc, link.targetId)
  return (
    <>
      <Header
        icon={<ArrowRight className="size-5 shrink-0 text-muted-foreground" />}
        kind="Link"
        title={`${from.title} to ${to.title}`}
      />
      <TextField
        label="Label"
        value={link.label}
        placeholder="reads, writes, calls..."
        onCommit={(label) =>
          applyToDocument((d) => updateLink(d, link.id, { label: label.trim() }))
        }
      />
      <div className="flex flex-col gap-1.5">
        <LinkRow
          id={link.sourceId}
          icon={<ArrowRight className="size-4 rotate-180 text-muted-foreground" />}
          title={from.title}
          subtitle={`From - ${from.kind}`}
        />
        <LinkRow
          id={link.targetId}
          icon={<ArrowRight className="size-4 text-muted-foreground" />}
          title={to.title}
          subtitle={`To - ${to.kind}`}
        />
      </div>
      <DeleteButton ids={[link.id]} label="Remove link" />
    </>
  )
}

/** One of a service's two lines to NATS: what it publishes, or what it reacts to. */
function HubLineInspector({ doc, line }: { doc: Doc; line: HubLine }) {
  const service = serviceOf(doc, line.serviceId)
  if (!service) return null
  const published = doc.events.filter((e) => e.publisherId === service.id)
  const reactions = doc.subscriptions.filter((s) => s.serviceId === service.id)
  const name = service.name || "Unnamed"

  return (
    <>
      <Header
        icon={<ArrowRight className="size-5 shrink-0" style={{ color: service.color }} />}
        kind={line.type === "pub" ? "Publishes to NATS" : "Consumes from NATS"}
        title={name}
      />
      {line.type === "pub" ? (
        <Section title={`${name} publishes (${published.length})`}>
          {published.map((event) => (
            <LinkRow
              key={event.id}
              id={event.id}
              icon={eventIcon(service.color)}
              title={event.name || "unnamed"}
              subtitle={eventSubject(doc, event)}
            />
          ))}
        </Section>
      ) : (
        <Section title={`${name} reacts to (${reactions.length})`}>
          {reactions.map((sub) => {
            const event = doc.events.find((e) => e.id === sub.eventId)
            return (
              <LinkRow
                key={sub.id}
                id={sub.id}
                icon={eventIcon(serviceOf(doc, event?.publisherId)?.color)}
                title={event?.name || "unnamed"}
                subtitle={sub.reaction || "No reaction described"}
              />
            )
          })}
        </Section>
      )}
      <LinkRow
        id={service.id}
        icon={serviceIcon(service)}
        title={name}
        subtitle="Open the service to change its events"
      />
    </>
  )
}

function StreamInspector({ doc, stream }: { doc: Doc; stream: Stream }) {
  const captured = doc.events.filter((e) =>
    streamsCapturing(doc, e).some((s) => s.id === stream.id),
  )
  const update = (patch: Partial<Omit<Stream, "id">>) =>
    applyToDocument((current) => updateStream(current, stream.id, patch))

  return (
    <>
      <Header
        icon={<DatabaseIcon className="size-5 shrink-0 text-muted-foreground" />}
        kind="JetStream stream"
        title={stream.name.trim() || "unnamed"}
      />
      <TextField
        label="Name"
        mono
        value={stream.name}
        placeholder="QUOTES"
        onCommit={(name) => update({ name: name.trim() })}
      />
      <TextAreaField
        label="Subjects"
        mono
        rows={3}
        value={stream.subjects.join("\n")}
        placeholder="quotes.>"
        hint="One per line. * matches one token, > matches everything after."
        onCommit={(value) =>
          update({
            subjects: value
              .split(/[\n,]/)
              .map((subject) => subject.trim())
              .filter(Boolean),
          })
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <Label>Retention</Label>
          <Select
            value={stream.retention}
            onValueChange={(retention) => update({ retention: retention as Stream["retention"] })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STREAM_RETENTIONS.map((retention) => (
                <SelectItem key={retention} value={retention}>
                  {retention}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Storage</Label>
          <Select
            value={stream.storage}
            onValueChange={(storage) => update({ storage: storage as Stream["storage"] })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STREAM_STORAGES.map((storage) => (
                <SelectItem key={storage} value={storage}>
                  {storage}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <TextAreaField
        label="Description"
        value={stream.description}
        placeholder="What this stream is for, limits, who owns it"
        onCommit={(description) => update({ description })}
      />

      <Section title={`Captures (${captured.length})`}>
        {captured.length === 0 && <EmptyHint>No event matches these subjects.</EmptyHint>}
        {captured.map((event) => (
          <LinkRow
            key={event.id}
            id={event.id}
            icon={eventIcon(serviceOf(doc, event.publisherId)?.color)}
            title={event.name || "unnamed"}
            subtitle={eventSubject(doc, event)}
          />
        ))}
      </Section>

      <DeleteButton ids={[stream.id]} label="Delete stream" />
    </>
  )
}

function HubInspector({ doc }: { doc: Doc }) {
  const inside = useUiStore((state) => state.level.type === "hub")
  const uncaptured = doc.events.filter((e) => streamsCapturing(doc, e).length === 0)
  return (
    <>
      <Header
        icon={<Radio className="size-5 shrink-0 text-muted-foreground" />}
        kind="Messaging"
        title="NATS JetStream"
      />
      <p className="text-muted-foreground text-sm">
        Every event is published to NATS and captured by a JetStream stream. Services react by
        consuming from those streams; they never call each other for this.
      </p>
      {!inside && (
        <Button variant="outline" className="self-start" onClick={openHub}>
          Open streams and subscriptions
          <ArrowRight />
        </Button>
      )}
      <Section
        title={`Streams (${doc.streams.length})`}
        action={
          <Button variant="ghost" size="xs" onClick={() => addStreamFor(null)}>
            <Plus />
            New stream
          </Button>
        }
      >
        {doc.streams.length === 0 && <EmptyHint>No streams defined yet.</EmptyHint>}
        {doc.streams.map((stream) => (
          <LinkRow
            key={stream.id}
            id={stream.id}
            icon={<DatabaseIcon className="size-4 shrink-0 text-muted-foreground" />}
            title={stream.name || "unnamed"}
            subtitle={stream.subjects.join(", ") || "no subjects"}
          />
        ))}
      </Section>
      {uncaptured.length > 0 && (
        <Section title={`Not captured (${uncaptured.length})`}>
          {uncaptured.map((event) => (
            <LinkRow
              key={event.id}
              id={event.id}
              icon={eventIcon(serviceOf(doc, event.publisherId)?.color)}
              title={event.name || "unnamed"}
              subtitle={eventSubject(doc, event)}
            />
          ))}
        </Section>
      )}
      <div className="flex flex-col gap-1.5">
        <DeleteButton ids={[NATS_HUB]} label="Remove NATS JetStream" />
        <p className="text-muted-foreground text-xs">
          Removes every event, reaction and stream along with it. Undo brings them back.
        </p>
      </div>
    </>
  )
}

function DocumentInspector({ doc }: { doc: Doc }) {
  return (
    <>
      <TextField
        label="Document name"
        value={doc.name}
        onCommit={(name) =>
          applyToDocument((current) => renameDocument(current, name.trim() || current.name))
        }
      />
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Services", doc.services.length],
          ["Events", doc.events.length],
          ["Tables", doc.tables.length],
        ].map(([label, count]) => (
          <div key={label} className="rounded-lg border px-2 py-2.5">
            <dd className="font-semibold text-lg leading-none">{count}</dd>
            <dt className="mt-1 text-muted-foreground text-xs">{label}</dt>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2 text-muted-foreground text-sm">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <MousePointerClick className="size-4" />
          Working on the canvas
        </p>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-xs leading-relaxed">
          <li>Double-click a service to zoom into it and define what is inside.</li>
          <li>
            Add NATS JetStream from the bottom bar if the system uses events, then double-click it
            to see streams and who reacts to which event.
          </li>
          <li>Select a service to see which other services it shares events with.</li>
          <li>Inside a service, double-click a database or API to define its tables or routes.</li>
          <li>Drag from the dots on a service to another service to make it react to an event.</li>
          <li>Pick a tool at the bottom, then click the canvas to place it.</li>
          <li>Scroll to pan, pinch or Ctrl/Cmd-scroll to zoom, hold Space to drag the canvas.</li>
          <li>Double-click a name to rename it. Backspace removes the selection.</li>
        </ul>
      </div>
    </>
  )
}

/** Resolves the current selection to the form that defines it. */
function inspect(doc: Doc, selection: string[], level: Level): ReactNode {
  if (selection.length > 1) {
    return (
      <>
        <Header
          icon={<MousePointerClick className="size-5 shrink-0 text-muted-foreground" />}
          kind="Selection"
          title={`${selection.length} items selected`}
        />
        <DeleteButton ids={selection} label="Delete selection" />
      </>
    )
  }

  const id = selection[0]
  if (id) {
    if (id === NATS_HUB) return <HubInspector doc={doc} />
    const line = parseHubLine(id)
    if (line) return <HubLineInspector doc={doc} line={line} />
    const entity = findEntity(doc, id)
    switch (entity?.type) {
      case "service":
        return <ServiceInspector doc={doc} service={entity.service} />
      case "event":
        return <EventInspector doc={doc} event={entity.event} />
      case "subscription":
        return <SubscriptionInspector doc={doc} subscription={entity.subscription} />
      case "stream":
        return <StreamInspector doc={doc} stream={entity.stream} />
      case "part":
        return <PartInspector doc={doc} part={entity.part} />
      case "route":
        return <RouteInspector doc={doc} route={entity.route} />
      case "table":
        return <TableInspector doc={doc} table={entity.table} />
      case "note":
        return <NoteInspector note={entity.note} />
      case "link":
        return <LinkInspector doc={doc} link={entity.link} />
    }
  }

  // With nothing selected, whatever has been zoomed into is what is being defined.
  if (level.type === "hub") return <HubInspector doc={doc} />
  if (level.type === "part") {
    const part = doc.parts.find((p) => p.id === level.id)
    if (part) return <PartInspector doc={doc} part={part} />
  }
  const current = level.type === "service" ? serviceOf(doc, level.id) : undefined
  return current ? (
    <ServiceInspector doc={doc} service={current} />
  ) : (
    <DocumentInspector doc={doc} />
  )
}

export function Inspector() {
  const doc = useDocument()
  const selection = useUiStore((state) => state.selection)
  const level = useUiStore((state) => state.level)

  // Remount per subject so field drafts never leak from one thing to the next.
  const where = "id" in level ? level.id : level.type
  const key = selection.length === 1 ? selection[0] : `${doc.id}:${where}:${selection.length}`
  return (
    <div key={key} className="flex flex-col gap-5 p-4">
      {inspect(doc, selection, level)}
    </div>
  )
}
