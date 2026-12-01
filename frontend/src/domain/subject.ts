import type { ArchitectureDocument, EventDef, Service, Stream } from "./schema"

/** Lowercase, dash-separated token that is safe inside a NATS subject. */
export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Normalises a dotted name into subject tokens, keeping the dots as separators. */
export function normalizeSubject(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .split(".")
    .map((token) => token.trim().replace(/\s+/g, "_"))
    .join(".")
}

export function serviceSlug(service: Service): string {
  const override = service.slugOverride?.trim()
  return override ? normalizeSubject(override) : slugify(service.name)
}

/** The NATS subject an event is published on. */
export function eventSubject(doc: ArchitectureDocument, event: EventDef): string {
  const override = event.subjectOverride?.trim()
  if (override) return normalizeSubject(override)

  const publisher = doc.services.find((s) => s.id === event.publisherId)
  const prefix = publisher ? serviceSlug(publisher) : ""
  return `${prefix}.${normalizeSubject(event.name)}`
}

/** A publishable subject has no empty tokens, whitespace or wildcards. */
export function isValidSubject(subject: string): boolean {
  if (subject.length === 0) return false
  return subject.split(".").every((token) => token.length > 0 && !/[\s*>]/.test(token))
}

/** A stream subject may additionally use `*` (one token) and a final `>` (the rest). */
export function isValidSubjectPattern(pattern: string): boolean {
  const tokens = pattern.split(".")
  if (pattern.length === 0) return false
  return tokens.every((token, index) => {
    if (token === ">") return index === tokens.length - 1
    if (token === "*") return true
    return token.length > 0 && !/[\s*>]/.test(token)
  })
}

/** NATS subject matching: `*` stands for exactly one token, a final `>` for one or more. */
export function subjectMatches(pattern: string, subject: string): boolean {
  const want = pattern.split(".")
  const have = subject.split(".")
  for (let i = 0; i < want.length; i++) {
    if (want[i] === ">") return i === want.length - 1 && have.length > i
    if (i >= have.length) return false
    if (want[i] !== "*" && want[i] !== have[i]) return false
  }
  return want.length === have.length
}

/** Whether some subject would match both patterns. JetStream refuses such streams. */
export function patternsOverlap(a: string, b: string): boolean {
  const left = a.split(".")
  const right = b.split(".")
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] === ">" || right[i] === ">") return true
    if (left[i] !== "*" && right[i] !== "*" && left[i] !== right[i]) return false
  }
  return left.length === right.length
}

const normalizedSubjects = (stream: Stream) =>
  stream.subjects.map((subject) => normalizeSubject(subject)).filter(Boolean)

/** The streams whose subjects capture an event. More than one is a configuration error. */
export function streamsCapturing(doc: ArchitectureDocument, event: EventDef): Stream[] {
  const subject = eventSubject(doc, event)
  return doc.streams.filter((stream) =>
    normalizedSubjects(stream).some((pattern) => subjectMatches(pattern, subject)),
  )
}

/** The conventional stream for a service: everything under its subject prefix. */
export function suggestStream(service: Service): Pick<Stream, "name" | "subjects"> {
  const slug = serviceSlug(service)
  return {
    name: slug.replace(/[^a-z0-9]+/g, "_").toUpperCase() || "STREAM",
    subjects: slug ? [`${slug}.>`] : [],
  }
}
