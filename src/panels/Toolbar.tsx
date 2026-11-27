import {
  ChevronDown,
  Download,
  FilePlus2,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Waypoints,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { newId } from "@/domain"
import { type DocumentSummary, downloadDocument, readDocumentFile, repository } from "@/persistence"
import { getDocument, redo, undo, useDocument, useHistory } from "@/store/documentStore"
import {
  createBlankDocument,
  createExampleDocument,
  deleteCurrentDocument,
  flushSave,
  openStoredDocument,
  switchToDocument,
} from "@/store/session"

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const mod = isMac ? "⌘" : "Ctrl+"

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function useUndoShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      // Text fields keep their own native undo.
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, [contenteditable=true]")) return
      const key = event.key.toLowerCase()
      if (key === "z") {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      } else if (key === "y") {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}

export function Toolbar() {
  const doc = useDocument()
  const { canUndo, canRedo } = useHistory()
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useUndoShortcuts()

  const run = (task: () => Promise<unknown>) => {
    task().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : String(cause))
    })
  }

  const refreshDocuments = async () => {
    await flushSave()
    setDocuments(await repository.list())
  }

  const importFile = async (file: File) => {
    const result = await readDocumentFile(file)
    if (!result.ok) {
      setError(`"${file.name}" could not be imported.\n\n${result.error}`)
      return
    }
    // Never overwrite a stored document: an id that is already in use gets replaced.
    const existing = await repository.list()
    const clash = existing.some((summary) => summary.id === result.document.id)
    await switchToDocument(clash ? { ...result.document, id: newId("doc") } : result.document)
  }

  return (
    <header className="relative flex h-12 shrink-0 items-center gap-2 border-b bg-background px-3">
      <Waypoints className="size-5 shrink-0" />

      <DropdownMenu onOpenChange={(open) => open && run(refreshDocuments)}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="max-w-72 font-semibold">
            <span className="truncate">{doc.name}</span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel>Documents</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={doc.id}
            onValueChange={(id) =>
              run(async () => {
                if (!(await openStoredDocument(id))) {
                  throw new Error("That document could not be read from storage.")
                }
              })
            }
          >
            {documents.map((summary) => (
              <DropdownMenuRadioItem key={summary.id} value={summary.id}>
                <span className="truncate">{summary.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => run(createBlankDocument)}>
            <FilePlus2 />
            New blank document
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run(createExampleDocument)}>
            <Sparkles />
            New from example
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
            <Upload />
            Import JSON...
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => downloadDocument(getDocument())}>
            <Download />
            Export JSON
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
            <Trash2 />
            Delete this document
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="ml-auto flex items-center gap-0.5">
        <IconButton label={`Undo (${mod}Z)`} onClick={undo} disabled={!canUndo}>
          <Undo2 />
        </IconButton>
        <IconButton label={`Redo (${isMac ? "⇧⌘Z" : "Ctrl+Y"})`} onClick={redo} disabled={!canRedo}>
          <Redo2 />
        </IconButton>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) run(() => importFile(file))
        }}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{doc.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              The document is removed from this browser and cannot be recovered. Export it first if
              you want to keep a copy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run(deleteCurrentDocument)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={error !== null} onOpenChange={(open) => !open && setError(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Something went wrong</AlertDialogTitle>
            <AlertDialogDescription className="max-h-64 overflow-auto whitespace-pre-wrap text-left">
              {error}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  )
}
