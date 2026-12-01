import { type ArchitectureDocument, parseDocument } from "@/domain"
import type { DocumentRepository, DocumentSummary } from "./repository"

const INDEX_KEY = "event-planner:index"
const docKey = (id: string) => `event-planner:doc:${id}`

function readIndex(storage: Storage): DocumentSummary[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(INDEX_KEY) ?? "[]")
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is DocumentSummary =>
        typeof entry === "object" &&
        entry !== null &&
        typeof entry.id === "string" &&
        typeof entry.name === "string" &&
        typeof entry.updatedAt === "string",
    )
  } catch {
    return []
  }
}

export class LocalStorageRepository implements DocumentRepository {
  private readonly storage: Storage

  constructor(storage: Storage = window.localStorage) {
    this.storage = storage
  }

  async list(): Promise<DocumentSummary[]> {
    return readIndex(this.storage).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async load(id: string): Promise<ArchitectureDocument | null> {
    const raw = this.storage.getItem(docKey(id))
    if (raw === null) return null
    try {
      const result = parseDocument(JSON.parse(raw))
      if (result.ok) return result.document
      console.warn(`Stored document ${id} is invalid and was left untouched:\n${result.error}`)
    } catch (error) {
      console.warn(`Stored document ${id} is not valid JSON and was left untouched`, error)
    }
    return null
  }

  async save(document: ArchitectureDocument): Promise<void> {
    this.storage.setItem(docKey(document.id), JSON.stringify(document))
    const summary: DocumentSummary = {
      id: document.id,
      name: document.name,
      updatedAt: new Date().toISOString(),
    }
    const index = readIndex(this.storage).filter((entry) => entry.id !== document.id)
    this.storage.setItem(INDEX_KEY, JSON.stringify([...index, summary]))
  }

  async delete(id: string): Promise<void> {
    this.storage.removeItem(docKey(id))
    const index = readIndex(this.storage).filter((entry) => entry.id !== id)
    this.storage.setItem(INDEX_KEY, JSON.stringify(index))
  }
}
