import {
  type ArchitectureDocument,
  createDocument,
  createSeedDocument,
  isOpenablePart,
} from "@/domain"
import { getLastOpenedId, repository, setLastOpenedId } from "@/persistence"
import { placeMissing } from "@/scenes/placement"
import { getDocument, openDocument, useDocumentStore } from "./documentStore"
import { resetUi, setLevel, useUiStore } from "./uiStore"

const SAVE_DELAY_MS = 400

let saveTimer: ReturnType<typeof setTimeout> | undefined
let unsaved = false

function reportSaveError(error: unknown): void {
  console.error("Could not save the document", error)
}

/** Writes pending changes now. Safe to call when nothing is pending. */
export async function flushSave(): Promise<void> {
  clearTimeout(saveTimer)
  if (!unsaved) return
  unsaved = false
  await repository.save(getDocument())
}

function scheduleSave(): void {
  unsaved = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void flushSave().catch(reportSaveError), SAVE_DELAY_MS)
}

/** Makes a document the open one, saving whatever was open before. */
export async function switchToDocument(doc: ArchitectureDocument): Promise<void> {
  await flushSave()
  // Anything without a position (first open, upgraded or hand-written file) gets one.
  const placed = placeMissing(doc)
  resetUi()
  openDocument(placed)
  setLastOpenedId(placed.id)
  await repository.save(placed)
}

export async function openStoredDocument(id: string): Promise<boolean> {
  if (id === getDocument().id) return true
  await flushSave()
  const doc = await repository.load(id)
  if (!doc) return false
  await switchToDocument(doc)
  return true
}

export const createBlankDocument = () => switchToDocument(createDocument())
export const createExampleDocument = () => switchToDocument(createSeedDocument())

/** Deletes the open document and opens the most recent remaining one. */
export async function deleteCurrentDocument(): Promise<void> {
  clearTimeout(saveTimer)
  unsaved = false
  await repository.delete(getDocument().id)
  for (const summary of await repository.list()) {
    const doc = await repository.load(summary.id)
    if (doc) return switchToDocument(doc)
  }
  await switchToDocument(createDocument())
}

async function loadInitialDocument(): Promise<ArchitectureDocument> {
  const summaries = await repository.list()
  const lastOpened = getLastOpenedId()
  const candidates = [
    ...summaries.filter((s) => s.id === lastOpened),
    ...summaries.filter((s) => s.id !== lastOpened),
  ]
  for (const summary of candidates) {
    const doc = await repository.load(summary.id)
    if (doc) return doc
  }
  return createSeedDocument()
}

/** Loads the last opened document and starts autosaving. Call once at startup. */
export async function startSession(): Promise<void> {
  // Opening a document resets the view, so a deep link is re-applied afterwards.
  const linked = useUiStore.getState().level
  await switchToDocument(await loadInitialDocument())
  const opened = getDocument()
  const exists =
    linked.type === "hub" ||
    (linked.type === "service" && opened.services.some((s) => s.id === linked.id)) ||
    (linked.type === "part" && opened.parts.some((p) => p.id === linked.id && isOpenablePart(p)))
  if (exists) setLevel(linked, { replace: true })

  useDocumentStore.subscribe((state, previous) => {
    if (state.doc !== previous.doc) scheduleSave()
  })
  window.addEventListener("pagehide", () => void flushSave().catch(reportSaveError))
}
