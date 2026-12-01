import {
  AppWindow,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Cog,
  CornerDownRight,
  Database,
  Globe,
  KeyRound,
  Layers,
  Link2,
  type LucideIcon,
  Monitor,
  Plus,
  Radio,
  Server,
  StickyNote,
  Table2,
  Zap,
} from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ShapeRenderState } from "@/diagram"
import {
  type HttpMethod,
  PART_KIND_LABELS,
  type PartKind,
  SERVICE_KIND_LABELS,
  type ServiceKind,
  updateNote,
  updatePart,
  updateRoute,
  updateService,
  updateTable,
} from "@/domain"
import { cn } from "@/lib/utils"
import { addEventToService, openHub, openPart, openService, reactTo } from "@/store/actions"
import { applyToDocument, useDocument } from "@/store/documentStore"
import { setSelection, useUiStore } from "@/store/uiStore"
import { Markdown } from "../Markdown"
import type { SceneData, SceneShape } from "../scene"
import {
  PANEL_HEADER,
  PUBLISH_ROW,
  REACT_EMITS,
  REACT_ROW,
  TABLE_HEADER,
  TABLE_ROW,
} from "../sizes"
import { InlineName } from "./InlineName"

export const SERVICE_KIND_ICONS: Record<ServiceKind, LucideIcon> = {
  api: Server,
  fullstack: AppWindow,
  frontend: Monitor,
  worker: Cog,
}

export const PART_ICONS: Record<PartKind, LucideIcon> = {
  api: Server,
  worker: Cog,
  frontend: Monitor,
  database: Database,
  queue: Layers,
  external: Globe,
}

type Props<K extends SceneData["kind"]> = {
  data: Extract<SceneData, { kind: K }>
  state: ShapeRenderState
}

const card = "size-full rounded-xl border bg-card text-card-foreground shadow-sm"

function ServiceShape({ data, state }: Props<"service">) {
  const { service, counts } = data
  const KindIcon = SERVICE_KIND_ICONS[service.kind]
  const stats = [
    // Event counts only mean something for a service that has the matching panel.
    ...(service.publishes ? [{ icon: Zap, value: counts.events, label: "events published" }] : []),
    ...(service.reacts
      ? [{ icon: ArrowRight, value: counts.reactions, label: "events reacted to" }]
      : []),
    { icon: Server, value: counts.parts, label: "architecture parts" },
    { icon: Table2, value: counts.tables, label: "tables" },
  ]
  return (
    <div className={cn(card, "group flex overflow-hidden")}>
      <div className="w-2 shrink-0" style={{ backgroundColor: service.color }} />
      <div className="flex min-w-0 flex-1 flex-col justify-between px-3.5 py-3">
        <div className="flex items-start gap-2">
          <KindIcon className="mt-0.5 size-4 shrink-0" style={{ color: service.color }} />
          <div className="flex min-w-0 flex-1 flex-col">
            <InlineName
              value={service.name}
              placeholder="Unnamed"
              editing={state.editing}
              onDone={state.stopEditing}
              onCommit={(name) =>
                applyToDocument((doc) => updateService(doc, service.id, { name }))
              }
              className="font-semibold text-[15px] leading-tight"
            />
            <span className="truncate text-[11px] text-muted-foreground">
              {SERVICE_KIND_LABELS[service.kind]}
              <span className="font-mono"> - {data.slug || "no-prefix"}</span>
            </span>
          </div>
          <button
            type="button"
            aria-label={`Open ${service.name}`}
            title="Open (double-click)"
            onClick={() => openService(service.id)}
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100",
              state.selected && "opacity-100",
            )}
          >
            <ArrowRight className="size-4" />
          </button>
        </div>
        <p
          className={cn(
            "line-clamp-2 text-xs leading-snug",
            !service.summary.trim() && "text-muted-foreground italic",
          )}
          title={service.summary.trim() || undefined}
        >
          {service.summary.trim() || "No description yet"}
        </p>
        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          {stats.map(({ icon: Icon, value, label }) => (
            <span key={label} title={`${value} ${label}`} className="flex items-center gap-1">
              <Icon className="size-3.5" />
              {value}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function OverviewShape({ data }: Props<"overview">) {
  const { service } = data
  const KindIcon = SERVICE_KIND_ICONS[service.kind]
  return (
    <div className={cn(card, "flex flex-col overflow-hidden")}>
      <div
        className="flex shrink-0 items-center gap-2 border-b px-3.5 py-2 font-semibold text-sm"
        style={{ borderTop: `4px solid ${service.color}` }}
      >
        <KindIcon className="size-4 shrink-0" style={{ color: service.color }} />
        <span className="truncate">{service.name || "Unnamed"}</span>
        <span className="ml-auto font-normal text-muted-foreground text-xs">
          {SERVICE_KIND_LABELS[service.kind]} overview
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-3.5 py-2.5">
        {service.description.trim() ? (
          <Markdown source={service.description} />
        ) : (
          <p className="text-muted-foreground text-sm italic">
            No overview yet. Select this card and describe the service in the panel on the right.
          </p>
        )}
      </div>
    </div>
  )
}

function HubShape({ data, state }: Props<"hub">) {
  return (
    <div className="group flex size-full items-center gap-3 rounded-2xl border-2 border-foreground/80 bg-foreground px-4 text-background shadow-md">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background/15">
        <Radio className="size-5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-[15px] leading-tight">NATS JetStream</span>
        <span className="truncate text-xs opacity-75">
          {data.streams} stream{data.streams === 1 ? "" : "s"} - {data.events} event
          {data.events === 1 ? "" : "s"}
        </span>
        {data.uncaptured > 0 && (
          <span className="truncate text-[11px] text-amber-400 dark:text-amber-600">
            {data.uncaptured} not captured by a stream
          </span>
        )}
      </div>
      <button
        type="button"
        aria-label="Open NATS JetStream"
        title="Open (double-click)"
        onClick={openHub}
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-md opacity-0 transition-opacity hover:bg-background/20 group-hover:opacity-100",
          state.selected && "opacity-100",
        )}
      >
        <ArrowRight className="size-4" />
      </button>
    </div>
  )
}

function PanelHeader({
  color,
  icon,
  title,
  children,
}: {
  color: string
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <div
      className="flex shrink-0 items-center gap-2 border-b px-3 font-semibold text-sm"
      style={{ height: PANEL_HEADER, borderTop: `4px solid ${color}` }}
    >
      {icon}
      <span className="truncate">{title}</span>
      <span className="ml-auto flex items-center">{children}</span>
    </div>
  )
}

const rowClass =
  "flex w-full shrink-0 flex-col justify-center gap-0.5 border-b px-3 text-left transition-colors last:border-b-0 hover:bg-muted"

/** The events a service reacts to, as rows. Clicking a row selects that reaction. */
function ReactsPanelShape({ data }: Props<"reacts">) {
  const doc = useDocument()
  const selection = useUiStore((state) => state.selection)
  const { service, rows } = data

  const reacted = new Set(rows.map((row) => row.event.id))
  const sources = doc.services
    .filter((s) => s.id !== service.id)
    .map((source) => ({
      source,
      events: doc.events.filter((e) => e.publisherId === source.id && !reacted.has(e.id)),
    }))
    .filter((entry) => entry.events.length > 0)

  return (
    <div className={cn(card, "flex flex-col overflow-hidden")}>
      <PanelHeader
        color={service.color}
        icon={<ArrowDownToLine className="size-4 shrink-0 text-muted-foreground" />}
        title="Reacts to"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="xs" disabled={sources.length === 0}>
              <Plus />
              React to
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
            {sources.map(({ source, events }, index) => (
              <DropdownMenuGroup key={source.id}>
                {index > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel>{source.name || "Unnamed"}</DropdownMenuLabel>
                {events.map((event) => (
                  <DropdownMenuItem
                    key={event.id}
                    onSelect={() => {
                      const id = reactTo(service.id, { eventId: event.id })
                      if (id) setSelection([id])
                    }}
                  >
                    <Zap style={{ color: source.color }} />
                    <span className="truncate font-mono text-xs">{event.name || "unnamed"}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelHeader>

      {rows.length === 0 && (
        <p
          className="flex items-center px-3 text-muted-foreground text-xs italic"
          style={{ height: REACT_ROW }}
        >
          This service does not react to any event yet.
        </p>
      )}
      {rows.map(({ subscription, event, publisher, emits }) => (
        <button
          key={subscription.id}
          type="button"
          onClick={() => setSelection([subscription.id])}
          className={cn(rowClass, selection.includes(subscription.id) && "bg-muted")}
          style={{ height: REACT_ROW + (emits.length > 0 ? REACT_EMITS : 0) }}
        >
          <span className="flex w-full items-center gap-2">
            <Zap className="size-3.5 shrink-0" style={{ color: publisher?.color }} />
            <span className="truncate font-medium font-mono text-[12.5px]">
              {event.name || "unnamed"}
            </span>
            <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
              {publisher?.name || "unknown"}
            </span>
          </span>
          <span className="w-full truncate pl-5.5 text-[11px] text-muted-foreground">
            {subscription.reaction || <span className="italic">No reaction described</span>}
          </span>
          {emits.length > 0 && (
            <span className="flex w-full items-center gap-1 truncate pl-5.5 font-mono text-[11px]">
              <CornerDownRight className="size-3 shrink-0 text-muted-foreground" />
              <span className="truncate" style={{ color: service.color }}>
                {emits.join(", ")}
              </span>
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/** The events a service publishes, as rows. Clicking a row selects that event. */
function PublishesPanelShape({ data }: Props<"publishes">) {
  const selection = useUiStore((state) => state.selection)
  const { service, rows } = data
  return (
    <div className={cn(card, "flex flex-col overflow-hidden")}>
      <PanelHeader
        color={service.color}
        icon={<ArrowUpFromLine className="size-4 shrink-0 text-muted-foreground" />}
        title="Publishes"
      >
        <Button variant="ghost" size="xs" onClick={() => addEventToService(service.id)}>
          <Plus />
          Event
        </Button>
      </PanelHeader>

      {rows.length === 0 && (
        <p
          className="flex items-center px-3 text-muted-foreground text-xs italic"
          style={{ height: PUBLISH_ROW }}
        >
          This service does not publish any event yet.
        </p>
      )}
      {rows.map(({ event, subject, subscribers }) => (
        <button
          key={event.id}
          type="button"
          onClick={() => setSelection([event.id])}
          className={cn(rowClass, selection.includes(event.id) && "bg-muted")}
          style={{ height: PUBLISH_ROW }}
        >
          <span className="flex w-full items-center gap-2">
            <Zap className="size-3.5 shrink-0" style={{ color: service.color }} />
            <span className="truncate font-medium font-mono text-[12.5px]">
              {event.name || "unnamed"}
            </span>
            <span
              className="ml-auto shrink-0 text-[11px] text-muted-foreground"
              title={`${subscribers} subscriber${subscribers === 1 ? "" : "s"}`}
            >
              {subscribers === 0
                ? "no subscribers"
                : `${subscribers} sub${subscribers === 1 ? "" : "s"}`}
            </span>
          </span>
          <span className="w-full truncate pl-5.5 font-mono text-[11px] text-muted-foreground">
            {subject}
          </span>
        </button>
      ))}
    </div>
  )
}

export const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: "#059669",
  POST: "#2563eb",
  PUT: "#d97706",
  PATCH: "#7c3aed",
  DELETE: "#dc2626",
}

function PartShape({ data, state }: Props<"part">) {
  const { part } = data
  const Icon = PART_ICONS[part.kind]
  const count = part.kind === "database" ? data.contents.tables : data.contents.routes
  const noun = part.kind === "database" ? "table" : "route"
  return (
    <div
      className={cn(
        card,
        "group flex items-center gap-3 px-3",
        part.kind === "external" && "border-dashed",
        part.kind === "database" && "rounded-[1.25rem/2.25rem]",
      )}
    >
      <div
        className="flex size-9 shrink-0 items-center justify-center rounded-lg"
        style={{ color: data.color, backgroundColor: `${data.color}1f` }}
      >
        <Icon className="size-4.5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <InlineName
          value={part.name}
          placeholder="Unnamed"
          editing={state.editing}
          onDone={state.stopEditing}
          onCommit={(name) => applyToDocument((doc) => updatePart(doc, part.id, { name }))}
          className="font-medium text-sm leading-tight"
        />
        <span className="truncate text-[11px] text-muted-foreground">
          {PART_KIND_LABELS[part.kind]}
          {data.openable && ` - ${count} ${noun}${count === 1 ? "" : "s"}`}
        </span>
      </div>
      {data.openable && (
        <button
          type="button"
          aria-label={`Open ${part.name}`}
          title="Open (double-click)"
          onClick={() => openPart(part.id)}
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100",
            state.selected && "opacity-100",
          )}
        >
          <ArrowRight className="size-4" />
        </button>
      )}
    </div>
  )
}

function RouteShape({ data, state }: Props<"route">) {
  const { route } = data
  return (
    <div className={cn(card, "flex items-center gap-2.5 px-2.5")}>
      <span
        className="w-14 shrink-0 rounded-md py-1 text-center font-mono font-semibold text-[11px] text-white"
        style={{ backgroundColor: METHOD_COLORS[route.method] }}
      >
        {route.method}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <InlineName
          value={route.path}
          placeholder="/path"
          editing={state.editing}
          onDone={state.stopEditing}
          onCommit={(path) => applyToDocument((doc) => updateRoute(doc, route.id, { path }))}
          className="font-mono text-[13px] leading-tight"
        />
        {route.description && (
          <span className="truncate text-[11px] text-muted-foreground leading-tight">
            {route.description}
          </span>
        )}
      </div>
    </div>
  )
}

function TableShape({ data, state }: Props<"table">) {
  const { table } = data
  return (
    <div className={cn(card, "flex flex-col overflow-hidden")}>
      <div
        className="flex shrink-0 items-center gap-2 px-3 font-semibold text-sm text-white"
        style={{ height: TABLE_HEADER, backgroundColor: data.color }}
      >
        <Table2 className="size-4 shrink-0" />
        <InlineName
          value={table.name}
          placeholder="unnamed"
          editing={state.editing}
          onDone={state.stopEditing}
          onCommit={(name) => applyToDocument((doc) => updateTable(doc, table.id, { name }))}
          className="font-mono text-[13px]"
        />
      </div>
      {table.columns.length === 0 && (
        <div
          className="px-3 text-muted-foreground text-xs italic"
          style={{ lineHeight: `${TABLE_ROW}px` }}
        >
          No columns
        </div>
      )}
      {table.columns.map((column) => (
        <div
          key={column.id}
          className="flex shrink-0 items-center gap-2 border-t px-3 font-mono text-[11.5px] first:border-t-0"
          style={{ height: TABLE_ROW }}
          title={
            data.foreignKeys[column.id] ? `references ${data.foreignKeys[column.id]}` : undefined
          }
        >
          <span className="flex w-3.5 shrink-0 justify-center">
            {column.primaryKey ? (
              <KeyRound className="size-3 text-amber-500" />
            ) : column.references ? (
              <Link2 className="size-3 text-muted-foreground" />
            ) : null}
          </span>
          <span className={cn("min-w-0 flex-1 truncate", column.primaryKey && "font-semibold")}>
            {column.name || "unnamed"}
          </span>
          <span className="shrink-0 text-muted-foreground">
            {column.type}
            {column.nullable ? "?" : ""}
          </span>
        </div>
      ))}
    </div>
  )
}

function NoteShape({ data, state }: Props<"note">) {
  const { note } = data
  return (
    <div className="flex size-full flex-col overflow-hidden rounded-xl border border-amber-300/70 bg-amber-50 text-amber-950 shadow-sm dark:border-amber-200/20 dark:bg-[#33240f] dark:text-amber-50">
      <div className="flex shrink-0 items-center gap-2 px-3.5 pt-2.5 font-semibold text-sm">
        <StickyNote className="size-4 shrink-0 opacity-70" />
        <InlineName
          value={note.title}
          placeholder="Untitled"
          editing={state.editing}
          onDone={state.stopEditing}
          onCommit={(title) => applyToDocument((doc) => updateNote(doc, note.id, { title }))}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-3.5 py-2">
        {note.markdown.trim() ? (
          <Markdown source={note.markdown} />
        ) : (
          <p className="text-sm italic opacity-60">Empty note. Write markdown in the panel.</p>
        )}
      </div>
    </div>
  )
}

/** Draws the body of a scene shape. Position, size and selection are the canvas's job. */
export function renderSceneShape(shape: SceneShape, state: ShapeRenderState) {
  const { data } = shape
  switch (data.kind) {
    case "service":
      return <ServiceShape data={data} state={state} />
    case "overview":
      return <OverviewShape data={data} state={state} />
    case "hub":
      return <HubShape data={data} state={state} />
    case "reacts":
      return <ReactsPanelShape data={data} state={state} />
    case "publishes":
      return <PublishesPanelShape data={data} state={state} />
    case "part":
      return <PartShape data={data} state={state} />
    case "table":
      return <TableShape data={data} state={state} />
    case "route":
      return <RouteShape data={data} state={state} />
    case "note":
      return <NoteShape data={data} state={state} />
  }
}
