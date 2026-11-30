import { Database, Radio, Route as RouteIcon, Search, StickyNote, Table2, Zap } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { Input } from "@/components/ui/input"
import { eventSubject, NATS_HUB, SERVICE_KIND_LABELS } from "@/domain"
import { cn } from "@/lib/utils"
import { PART_ICONS, SERVICE_KIND_ICONS } from "@/scenes/shapes/shapes"
import { focusOn, openHub, openService } from "@/store/actions"
import { useDocument } from "@/store/documentStore"
import { useUiStore } from "@/store/uiStore"
import { EmptyHint } from "./fields"

type Entry = { id: string; icon: ReactNode; title: string; subtitle?: string; search: string }

function Row({
  entry,
  active,
  onClick,
  indent,
}: {
  entry: Entry
  active: boolean
  onClick: () => void
  indent?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-muted",
        indent && "pl-7",
        active && "bg-muted",
      )}
    >
      {entry.icon}
      <span className="flex min-w-0 flex-col">
        <span className={cn("truncate text-sm leading-tight", !indent && "font-semibold")}>
          {entry.title}
        </span>
        {entry.subtitle && (
          <span className="truncate font-mono text-[11px] text-muted-foreground leading-tight">
            {entry.subtitle}
          </span>
        )}
      </span>
    </button>
  )
}

/** Every service with what is defined inside it, as a searchable tree. */
export function Catalog() {
  const doc = useDocument()
  const selection = useUiStore((state) => state.selection)
  const level = useUiStore((state) => state.level)
  const [query, setQuery] = useState("")

  const tree = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matches = (entry: Entry) => !needle || entry.search.toLowerCase().includes(needle)
    const muted = "size-3.5 shrink-0 text-muted-foreground"

    return [...doc.services]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((service) => {
        const KindIcon = SERVICE_KIND_ICONS[service.kind]
        const partIds = new Set(
          doc.parts.filter((p) => p.serviceId === service.id).map((p) => p.id),
        )
        const children: Entry[] = [
          ...doc.events
            .filter((e) => e.publisherId === service.id)
            .map((event) => ({
              id: event.id,
              icon: <Zap className="size-3.5 shrink-0" style={{ color: service.color }} />,
              title: event.name || "unnamed",
              subtitle: eventSubject(doc, event),
              search: `${event.name} ${eventSubject(doc, event)} ${event.description}`,
            })),
          ...doc.parts
            .filter((p) => p.serviceId === service.id)
            .map((part) => {
              const Icon = PART_ICONS[part.kind]
              return {
                id: part.id,
                icon: <Icon className={muted} />,
                title: part.name || "Unnamed",
                search: `${part.name} ${part.description}`,
              }
            }),
          ...doc.tables
            .filter((t) => partIds.has(t.partId))
            .map((table) => ({
              id: table.id,
              icon: <Table2 className={muted} />,
              title: table.name || "unnamed",
              search: `${table.name} ${table.columns.map((c) => c.name).join(" ")}`,
            })),
          ...doc.routes
            .filter((r) => partIds.has(r.partId))
            .map((route) => ({
              id: route.id,
              icon: <RouteIcon className={muted} />,
              title: `${route.method} ${route.path}`,
              search: `${route.method} ${route.path} ${route.description}`,
            })),
          ...doc.notes
            .filter((n) => n.serviceId === service.id)
            .map((note) => ({
              id: note.id,
              icon: <StickyNote className={muted} />,
              title: note.title || "Untitled",
              search: `${note.title} ${note.markdown}`,
            })),
        ]
        const self: Entry = {
          id: service.id,
          icon: <KindIcon className="size-4 shrink-0" style={{ color: service.color }} />,
          title: service.name || "Unnamed",
          search: `${service.name} ${SERVICE_KIND_LABELS[service.kind]} ${service.summary} ${service.description}`,
        }
        const visible = matches(self) ? children : children.filter(matches)
        return { self, children: visible, shown: matches(self) || visible.length > 0 }
      })
      .filter((node) => node.shown)
  }, [doc, query])

  const needle = query.trim().toLowerCase()
  const streams = doc.streams.filter(
    (s) => !needle || `${s.name} ${s.subjects.join(" ")}`.toLowerCase().includes(needle),
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-2.5 size-3.5 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search everything"
          className="pl-8"
          aria-label="Search everything"
        />
      </div>

      {tree.length === 0 && (
        <EmptyHint>{query ? "Nothing matches." : "No services yet."}</EmptyHint>
      )}

      {doc.nats && (!query.trim() || streams.length > 0) && (
        <div className="flex flex-col">
          <Row
            entry={{
              id: NATS_HUB,
              icon: <Radio className="size-4 shrink-0" />,
              title: "NATS JetStream",
              search: "",
            }}
            active={level.type === "hub"}
            onClick={openHub}
          />
          {streams.map((stream) => (
            <Row
              key={stream.id}
              entry={{
                id: stream.id,
                icon: <Database className="size-3.5 shrink-0 text-muted-foreground" />,
                title: stream.name || "unnamed",
                subtitle: stream.subjects.join(", "),
                search: "",
              }}
              indent
              active={selection.includes(stream.id)}
              onClick={() => focusOn(stream.id)}
            />
          ))}
        </div>
      )}

      {tree.map(({ self, children }) => (
        <div key={self.id} className="flex flex-col">
          <Row
            entry={self}
            active={level.type === "service" && level.id === self.id}
            onClick={() => openService(self.id)}
          />
          {children.map((child) => (
            <Row
              key={child.id}
              entry={child}
              indent
              active={selection.includes(child.id)}
              onClick={() => focusOn(child.id)}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
