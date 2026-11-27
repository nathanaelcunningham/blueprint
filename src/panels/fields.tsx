import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

/**
 * Edits a value as a local draft and commits it on blur, Enter or unmount, so
 * one edit is one undo step. Escape discards the draft. External changes to
 * the value (for example undo) replace the draft.
 */
function useDraft(value: string, onCommit: (value: string) => void) {
  const [draft, setDraft] = useState(value)
  const latest = useRef({ draft, value, onCommit })
  latest.current = { draft, value, onCommit }

  useEffect(() => setDraft(value), [value])

  const commit = () => {
    const { draft, value, onCommit } = latest.current
    if (draft !== value) onCommit(draft)
  }
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => () => commitRef.current(), [])

  return {
    draft,
    setDraft,
    commit,
    revert: () => {
      latest.current.draft = value
      setDraft(value)
    },
  }
}

type FieldProps = {
  label: string
  value: string
  onCommit: (value: string) => void
  placeholder?: string
  hint?: ReactNode
  mono?: boolean
}

export function TextField({
  label,
  value,
  onCommit,
  placeholder,
  hint,
  mono,
  autoSelect,
}: FieldProps & { autoSelect?: boolean }) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  const { draft, setDraft, commit, revert } = useDraft(value, onCommit)

  useEffect(() => {
    if (!autoSelect) return
    ref.current?.focus()
    ref.current?.select()
  }, [autoSelect])

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        ref={ref}
        value={draft}
        placeholder={placeholder}
        className={mono ? "font-mono text-xs" : undefined}
        spellCheck={!mono}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
          if (event.key === "Escape") {
            revert()
            event.currentTarget.blur()
          }
        }}
      />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  )
}

/** A label-less, compact text input with the same draft-and-commit behaviour. */
export function CellInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string
  onCommit: (value: string) => void
  placeholder?: string
  ariaLabel: string
  className?: string
}) {
  const { draft, setDraft, commit, revert } = useDraft(value, onCommit)
  return (
    <input
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      spellCheck={false}
      className={`h-7 min-w-0 rounded-md border bg-transparent px-1.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 ${className ?? ""}`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur()
        if (event.key === "Escape") {
          revert()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

export function TextAreaField({
  label,
  value,
  onCommit,
  placeholder,
  hint,
  rows = 3,
  mono,
}: FieldProps & { rows?: number }) {
  const id = useId()
  const { draft, setDraft, commit, revert } = useDraft(value, onCommit)

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={draft}
        placeholder={placeholder}
        rows={rows}
        className={mono ? "font-mono text-xs leading-relaxed" : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.blur()
          if (event.key === "Escape") {
            revert()
            event.currentTarget.blur()
          }
        }}
      />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  )
}

export function Section({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between">
        <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed px-3 py-2.5 text-muted-foreground text-xs">
      {children}
    </p>
  )
}
