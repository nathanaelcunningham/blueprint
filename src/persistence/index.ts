import { LocalStorageRepository } from "./localStorage"
import type { DocumentRepository } from "./repository"

export * from "./file"
export type { DocumentRepository, DocumentSummary } from "./repository"

/** The single repository instance used by the app. */
export const repository: DocumentRepository = new LocalStorageRepository()

const LAST_OPENED_KEY = "event-planner:last-opened"

export function getLastOpenedId(): string | null {
  return window.localStorage.getItem(LAST_OPENED_KEY)
}

export function setLastOpenedId(id: string): void {
  window.localStorage.setItem(LAST_OPENED_KEY, id)
}
