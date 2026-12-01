import { temporal } from "zundo"
import { create, useStore } from "zustand"
import { type ArchitectureDocument, createDocument } from "@/domain"

type DocumentState = {
  doc: ArchitectureDocument
}

/**
 * Holds the open document. Every change goes through `applyToDocument` with a
 * pure domain operation, which gives one undo step per user action.
 */
export const useDocumentStore = create<DocumentState>()(
  temporal(() => ({ doc: createDocument() }), {
    limit: 200,
    equality: (past, current) => past.doc === current.doc,
  }),
)

export const useDocument = () => useDocumentStore((state) => state.doc)

export function getDocument(): ArchitectureDocument {
  return useDocumentStore.getState().doc
}

type DocumentOperation = (doc: ArchitectureDocument) => ArchitectureDocument

/** Applies a domain operation as a single undoable step. */
export function applyToDocument(operation: DocumentOperation): void {
  const current = getDocument()
  const next = operation(current)
  if (next !== current) useDocumentStore.setState({ doc: next })
}

/** Applies a change that should not appear in the undo history. */
export function applyWithoutHistory(operation: DocumentOperation): void {
  const history = useDocumentStore.temporal.getState()
  history.pause()
  applyToDocument(operation)
  history.resume()
}

/** Opens another document and starts a fresh undo history for it. */
export function openDocument(doc: ArchitectureDocument): void {
  const history = useDocumentStore.temporal.getState()
  history.pause()
  useDocumentStore.setState({ doc })
  history.resume()
  history.clear()
}

export const undo = () => useDocumentStore.temporal.getState().undo()
export const redo = () => useDocumentStore.temporal.getState().redo()

export function useHistory() {
  const canUndo = useStore(useDocumentStore.temporal, (state) => state.pastStates.length > 0)
  const canRedo = useStore(useDocumentStore.temporal, (state) => state.futureStates.length > 0)
  return { canUndo, canRedo }
}
