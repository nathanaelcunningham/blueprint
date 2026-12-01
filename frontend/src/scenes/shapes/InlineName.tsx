import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

/**
 * A shape's name. Double-clicking it (or F2 on the canvas) turns it into a
 * text field; Enter or leaving the field commits, Escape discards.
 */
export function InlineName({
  value,
  placeholder,
  editing,
  onCommit,
  onDone,
  className,
}: {
  value: string
  placeholder: string
  editing: boolean
  onCommit: (value: string) => void
  onDone: () => void
  className?: string
}) {
  const [draft, setDraft] = useState(value)
  const input = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)

  useEffect(() => {
    if (!editing) return
    cancelled.current = false
    setDraft(value)
    // Focus after the canvas has finished handling the event that started editing.
    const frame = requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [editing, value])

  if (!editing) {
    return (
      <span data-edit-trigger className={cn("truncate", className)}>
        {value.trim() || <span className="text-muted-foreground italic">{placeholder}</span>}
      </span>
    )
  }

  const finish = () => {
    if (!cancelled.current && draft.trim() !== value) onCommit(draft.trim())
    onDone()
  }

  return (
    <input
      ref={input}
      value={draft}
      spellCheck={false}
      aria-label="Name"
      className={cn(
        "-mx-1 min-w-0 flex-1 rounded-sm bg-background px-1 text-foreground outline-2 outline-ring",
        className,
      )}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Enter") event.currentTarget.blur()
        if (event.key === "Escape") {
          cancelled.current = true
          event.currentTarget.blur()
        }
      }}
    />
  )
}
