import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  ChevronUp,
  Radio,
  Route as RouteIcon,
  Server,
  StickyNote,
  Table2,
} from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { type ArchitectureDocument, PART_KIND_LABELS, PART_KINDS, type PartKind } from "@/domain"
import { cn } from "@/lib/utils"

import type { Level } from "@/store/uiStore"
import { PART_ICONS } from "./shapes/shapes"

/** Something the user has picked from the palette and is about to place. */
export type Placing =
  | { kind: "service" }
  | { kind: "hub" }
  | { kind: "part"; partKind: PartKind }
  | { kind: "table" }
  | { kind: "route" }
  | { kind: "note" }
  | { kind: "publishes" }
  | { kind: "reacts" }

function Tool({
  active,
  onClick,
  icon,
  disabled,
  children,
}: {
  active: boolean
  onClick: () => void
  disabled?: boolean
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <Button
      variant={active ? "default" : "ghost"}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(!active && "text-foreground")}
    >
      {icon}
      {children}
    </Button>
  )
}

/** The creation tools for the current level. Picking one arms it; the next canvas click places it. */
export function Palette({
  doc,
  level,
  placing,
  onPick,
}: {
  doc: ArchitectureDocument
  level: Level
  placing: Placing | null
  onPick: (placing: Placing | null) => void
}) {
  const pick = (next: Placing) => onPick(placing?.kind === next.kind ? null : next)

  if (level.type === "hub") return null

  if (level.type === "root") {
    return (
      <div className="palette">
        <Tool
          active={placing?.kind === "service"}
          onClick={() => pick({ kind: "service" })}
          icon={<Box />}
        >
          Service
        </Tool>
        {!doc.nats && (
          <Tool
            active={placing?.kind === "hub"}
            onClick={() => pick({ kind: "hub" })}
            icon={<Radio />}
          >
            NATS JetStream
          </Tool>
        )}
      </div>
    )
  }

  if (level.type === "part") {
    const part = doc.parts.find((p) => p.id === level.id)
    return (
      <div className="palette">
        {part?.kind === "database" && (
          <Tool
            active={placing?.kind === "table"}
            onClick={() => pick({ kind: "table" })}
            icon={<Table2 />}
          >
            Table
          </Tool>
        )}
        {part?.kind === "api" && (
          <Tool
            active={placing?.kind === "route"}
            onClick={() => pick({ kind: "route" })}
            icon={<RouteIcon />}
          >
            Route
          </Tool>
        )}
      </div>
    )
  }

  // A service gets its event panels from here; each can be added once.
  const service = doc.services.find((s) => s.id === level.id)

  return (
    <div className="palette">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={placing?.kind === "part" ? "default" : "ghost"}>
            <Server />
            Part
            <ChevronUp className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="center">
          {PART_KINDS.map((partKind) => {
            const Icon = PART_ICONS[partKind]
            return (
              <DropdownMenuItem key={partKind} onSelect={() => onPick({ kind: "part", partKind })}>
                <Icon />
                {PART_KIND_LABELS[partKind]}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <Tool
        active={placing?.kind === "note"}
        onClick={() => pick({ kind: "note" })}
        icon={<StickyNote />}
      >
        Note
      </Tool>
      {service && !service.publishes && (
        <Tool
          active={placing?.kind === "publishes"}
          onClick={() => pick({ kind: "publishes" })}
          icon={<ArrowUpFromLine />}
          disabled={!doc.nats}
        >
          Publishes
        </Tool>
      )}
      {service && !service.reacts && (
        <Tool
          active={placing?.kind === "reacts"}
          onClick={() => pick({ kind: "reacts" })}
          icon={<ArrowDownToLine />}
          disabled={!doc.nats}
        >
          Reacts to
        </Tool>
      )}
      {service && !doc.nats && (
        <span className="px-2 text-muted-foreground text-xs">
          Events need NATS JetStream at the top level
        </span>
      )}
    </div>
  )
}
