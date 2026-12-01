import type { ArchitectureDocument } from "@/domain"

export type DocumentSummary = {
  id: string
  name: string
  /** ISO timestamp of the last save. */
  updatedAt: string
}

/**
 * Where architecture documents live. The app only talks to this interface, so
 * browser storage can later be swapped for a shared backend without touching
 * the rest of the code. Methods are async for that reason.
 */
export interface DocumentRepository {
  list(): Promise<DocumentSummary[]>
  /** Resolves to null when the document does not exist or cannot be read. */
  load(id: string): Promise<ArchitectureDocument | null>
  save(document: ArchitectureDocument): Promise<void>
  delete(id: string): Promise<void>
}
