import { Check, Database, Plus, TriangleAlert, Zap } from "lucide-react"
import { Fragment, useMemo } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  type EventDef,
  eventSubject,
  type Service,
  type Stream,
  type Subscription,
  streamsCapturing,
} from "@/domain"
import { cn } from "@/lib/utils"
import { addEventToService, addStreamFor, reactTo } from "@/store/actions"
import { useDocument } from "@/store/documentStore"
import { setSelection, useUiStore } from "@/store/uiStore"

type Row = {
  event: EventDef
  subject: string
  publisher: Service | undefined
  reactions: Map<string, Subscription>
}

/**
 * What is inside NATS JetStream: every event, grouped by the stream that
 * captures it, against every service. Clicking an empty cell subscribes that
 * service; clicking a filled one selects the reaction so it can be described
 * or removed in the inspector.
 */
export function EventMap() {
  const doc = useDocument()
  const selection = useUiStore((state) => state.selection)
  const selected = selection.length === 1 ? selection[0] : undefined

  const { groups, uncaptured } = useMemo(() => {
    const rows = new Map<string, Row[]>(doc.streams.map((s) => [s.id, []]))
    const uncaptured: Row[] = []
    for (const event of doc.events) {
      const row: Row = {
        event,
        subject: eventSubject(doc, event),
        publisher: doc.services.find((s) => s.id === event.publisherId),
        reactions: new Map(
          doc.subscriptions.filter((s) => s.eventId === event.id).map((s) => [s.serviceId, s]),
        ),
      }
      const streams = streamsCapturing(doc, event)
      if (streams.length === 0) uncaptured.push(row)
      for (const stream of streams) rows.get(stream.id)?.push(row)
    }
    return {
      groups: doc.streams.map((stream) => ({ stream, rows: rows.get(stream.id) ?? [] })),
      uncaptured,
    }
  }, [doc])

  // Services that publish something no stream captures, and have no stream to their name.
  const streamless = [...new Set(uncaptured.map((row) => row.publisher))].filter(
    (service): service is Service => service !== undefined,
  )
  const columns = doc.services
  const span = columns.length + 1

  const eventRow = ({ event, subject, publisher, reactions }: Row, key: string) => (
    <tr key={key} className="group/row">
      <th
        className={cn(
          "sticky left-0 z-10 border-r border-b bg-card p-0 text-left font-normal group-hover/row:bg-muted",
          selected === event.id && "bg-muted",
        )}
      >
        <button
          type="button"
          onClick={() => setSelection([event.id])}
          className="flex w-full items-center gap-2.5 px-4 py-2 text-left"
        >
          <Zap className="size-4 shrink-0" style={{ color: publisher?.color }} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium leading-tight">{event.name || "unnamed"}</span>
            <span className="truncate font-mono text-[11px] text-muted-foreground leading-tight">
              {subject}
            </span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {reactions.size === 0 && (
              <span className="rounded-full border px-2 py-0.5 text-[10px] text-muted-foreground">
                no subscribers
              </span>
            )}
            <span
              className="rounded-full px-2 py-0.5 text-[10px] text-white"
              style={{ backgroundColor: publisher?.color ?? "#94a3b8" }}
            >
              {publisher?.name || "Unnamed"}
            </span>
          </span>
        </button>
      </th>
      {columns.map((column) => {
        const reaction = reactions.get(column.id)
        const own = column.id === event.publisherId
        const label = reaction
          ? `${column.name} reacts to ${event.name}${reaction.reaction ? `: ${reaction.reaction}` : ""}`
          : `Make ${column.name} react to ${event.name}`
        return (
          <td key={column.id} className="border-b p-1 text-center group-hover/row:bg-muted/50">
            <button
              type="button"
              title={own && !reaction ? `${label} (its own event)` : label}
              aria-label={label}
              aria-pressed={Boolean(reaction)}
              onClick={() => {
                const id = reaction?.id ?? reactTo(column.id, { eventId: event.id })
                if (id) setSelection([id])
              }}
              className={cn(
                "mx-auto flex size-8 items-center justify-center rounded-lg border border-transparent transition-colors",
                reaction
                  ? "text-white"
                  : "text-transparent hover:border-border hover:text-muted-foreground",
                own && !reaction && "bg-muted/70",
                reaction &&
                  selected === reaction.id &&
                  "ring-2 ring-ring ring-offset-2 ring-offset-card",
              )}
              style={reaction ? { backgroundColor: column.color } : undefined}
            >
              {reaction ? <Check className="size-4" /> : <Plus className="size-4" />}
            </button>
          </td>
        )
      })}
    </tr>
  )

  const streamHeader = (stream: Stream, count: number) => (
    <tr>
      <th colSpan={span} className="border-b bg-muted/60 p-0 text-left">
        <button
          type="button"
          data-stream={stream.name}
          onClick={() => setSelection([stream.id])}
          className={cn(
            "sticky left-0 flex items-center gap-2.5 px-4 py-2 text-left hover:bg-muted",
            selected === stream.id && "bg-muted",
          )}
        >
          <Database className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-mono font-semibold text-sm">{stream.name || "unnamed"}</span>
          <span className="font-mono font-normal text-muted-foreground text-xs">
            {stream.subjects.join(", ") || "no subjects"}
          </span>
          <span className="font-normal text-muted-foreground text-xs">
            {stream.retention} - {stream.storage} - {count} event{count === 1 ? "" : "s"}
          </span>
        </button>
      </th>
    </tr>
  )

  return (
    <div className="size-full overflow-auto px-6 pb-6">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex flex-col">
          <h2 className="font-semibold">Streams and subscriptions</h2>
          <p className="text-muted-foreground text-xs">
            Events are published to NATS and captured by a stream. Click a cell to make a service
            react to an event.
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="ml-auto" disabled={doc.services.length === 0}>
              <Plus />
              Event
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Published by</DropdownMenuLabel>
            {doc.services.map((service) => (
              <DropdownMenuItem key={service.id} onSelect={() => addEventToService(service.id)}>
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: service.color }}
                />
                {service.name || "Unnamed"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="outline" onClick={() => addStreamFor(null)}>
          <Plus />
          Stream
        </Button>
      </div>

      <table className="border-separate border-spacing-0 rounded-xl border bg-card text-sm shadow-sm">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 min-w-[26rem] rounded-tl-xl border-r border-b bg-card px-4 py-3 text-left align-bottom font-semibold">
              Event
            </th>
            {columns.map((service) => (
              <th
                key={service.id}
                className="sticky top-0 z-10 w-28 min-w-28 border-b bg-card px-2 py-3 align-bottom font-medium"
              >
                <div className="flex flex-col items-center gap-1.5">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: service.color }}
                  />
                  <span className="line-clamp-2 text-center text-xs leading-tight">
                    {service.name || "Unnamed"}
                  </span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(({ stream, rows }) => (
            <Fragment key={stream.id}>
              {streamHeader(stream, rows.length)}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={span}
                    className="border-b px-4 py-2 text-muted-foreground text-xs italic"
                  >
                    No event matches this stream's subjects.
                  </td>
                </tr>
              )}
              {rows.map((row) => eventRow(row, `${stream.id}:${row.event.id}`))}
            </Fragment>
          ))}

          {uncaptured.length > 0 && (
            <>
              <tr>
                <th colSpan={span} className="border-b bg-amber-500/10 px-4 py-2 text-left">
                  <div className="sticky left-4 inline-flex flex-wrap items-center gap-2">
                    <TriangleAlert className="size-4 shrink-0 text-amber-500" />
                    <span className="font-semibold text-sm">Not captured by any stream</span>
                    {streamless.map((service) => (
                      <Button
                        key={service.id}
                        variant="outline"
                        size="xs"
                        onClick={() => addStreamFor(service.id)}
                      >
                        <Plus />
                        Stream for {service.name || "Unnamed"}
                      </Button>
                    ))}
                  </div>
                </th>
              </tr>
              {uncaptured.map((row) => eventRow(row, `none:${row.event.id}`))}
            </>
          )}

          {doc.events.length === 0 && (
            <tr>
              <td colSpan={span} className="px-4 py-6 text-center text-muted-foreground text-sm">
                No events yet. Use "Event" above, or add one inside a service.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
