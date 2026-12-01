import { create } from "zustand"

/** Which canvas is on screen: every service, the inside of one, or the inside of one of its parts. */
export type Level =
  | { type: "root" }
  /** Inside NATS JetStream: streams and who reacts to which event. */
  | { type: "hub" }
  | { type: "service"; id: string }
  | { type: "part"; id: string }

type UiState = {
  level: Level
  /** Ids of selected shapes and connectors on the current level. */
  selection: string[]
  /** Asks the canvas to bring an element into view. */
  focusRequest: { id: string; token: number } | null
  /** Asks the canvas to start editing an element's name in place. */
  renameRequest: { id: string; token: number } | null
  /** Open "which event does B react to" prompt between two services. */
  reactionPrompt: { publisherId: string; subscriberId: string } | null
}

export const useUiStore = create<UiState>()(() => ({
  level: levelFromHash(),
  selection: [],
  focusRequest: null,
  renameRequest: null,
  reactionPrompt: null,
}))

let token = 0

function levelFromHash(): Level {
  const match = /^#\/(service|part)\/(.+)$/.exec(window.location.hash)
  const [, type, id] = match ?? []
  if ((type === "service" || type === "part") && id) return { type, id: decodeURIComponent(id) }
  return window.location.hash === "#/nats" ? { type: "hub" } : { type: "root" }
}

function hashFor(level: Level): string {
  if (level.type === "root") return "#/"
  if (level.type === "hub") return "#/nats"
  return `#/${level.type}/${encodeURIComponent(level.id)}`
}

const idOf = (level: Level) => ("id" in level ? level.id : null)

export const sameLevel = (a: Level, b: Level) => a.type === b.type && idOf(a) === idOf(b)

/** Moves to another level. The level is part of the URL, so browser back returns. */
export function setLevel(
  level: Level,
  options: { replace?: boolean; keepSelection?: boolean } = {},
): void {
  if (sameLevel(useUiStore.getState().level, level)) return
  const url = `${window.location.pathname}${window.location.search}${hashFor(level)}`
  if (options.replace) window.history.replaceState(null, "", url)
  else window.history.pushState(null, "", url)
  useUiStore.setState((state) => ({
    level,
    selection: options.keepSelection ? state.selection : [],
  }))
}

window.addEventListener("popstate", () => {
  const level = levelFromHash()
  if (!sameLevel(useUiStore.getState().level, level)) {
    useUiStore.setState({ level, selection: [] })
  }
})

export function setSelection(selection: string[]): void {
  const current = useUiStore.getState().selection
  const same = current.length === selection.length && current.every((id, i) => id === selection[i])
  if (!same) useUiStore.setState({ selection })
}

export function requestFocus(id: string): void {
  useUiStore.setState({ focusRequest: { id, token: ++token } })
}

export function requestRename(id: string): void {
  useUiStore.setState({ renameRequest: { id, token: ++token } })
}

export function promptReaction(publisherId: string, subscriberId: string): void {
  useUiStore.setState({ reactionPrompt: { publisherId, subscriberId } })
}

export function closeReactionPrompt(): void {
  useUiStore.setState({ reactionPrompt: null })
}

/** Back to a clean slate at the system level, for when another document opens. */
export function resetUi(): void {
  setLevel({ type: "root" }, { replace: true })
  useUiStore.setState({
    selection: [],
    focusRequest: null,
    renameRequest: null,
    reactionPrompt: null,
  })
}
