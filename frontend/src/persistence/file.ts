import { type ArchitectureDocument, type ParseResult, parseDocument, slugify } from "@/domain"

export function exportFileName(document: ArchitectureDocument): string {
  return `${slugify(document.name) || "architecture"}.events.json`
}

/** Downloads the document as a formatted JSON file. */
export function downloadDocument(document: ArchitectureDocument): void {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement("a")
  link.href = url
  link.download = exportFileName(document)
  link.click()
  URL.revokeObjectURL(url)
}

export async function readDocumentFile(file: File): Promise<ParseResult> {
  try {
    return parseDocument(JSON.parse(await file.text()))
  } catch {
    return { ok: false, error: "The file is not valid JSON" }
  }
}
