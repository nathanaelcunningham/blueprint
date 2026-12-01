import { Plus, Zap } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { eventSubject, subscribableEvents } from "@/domain"
import { focusOn, reactTo } from "@/store/actions"
import { useDocument } from "@/store/documentStore"
import { closeReactionPrompt, useUiStore } from "@/store/uiStore"

/**
 * Asked after connecting two services: which event of the first does the
 * second react to? An existing event can be picked or a new one named.
 */
export function ReactionDialog() {
  const doc = useDocument()
  const prompt = useUiStore((state) => state.reactionPrompt)
  const [name, setName] = useState("")

  const publisher = doc.services.find((s) => s.id === prompt?.publisherId)
  const subscriber = doc.services.find((s) => s.id === prompt?.subscriberId)
  const open = Boolean(prompt && publisher && subscriber)
  const events =
    open && publisher && subscriber ? subscribableEvents(doc, publisher.id, subscriber.id) : []

  const close = () => {
    setName("")
    closeReactionPrompt()
  }
  const finish = (subscriptionId: string | null) => {
    close()
    if (subscriptionId) focusOn(subscriptionId)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {subscriber?.name || "Unnamed"} reacts to {publisher?.name || "Unnamed"}
          </DialogTitle>
          <DialogDescription>
            Pick the event from {publisher?.name || "the publisher"} that{" "}
            {subscriber?.name || "the subscriber"} should react to, or define a new one.
          </DialogDescription>
        </DialogHeader>

        {events.length > 0 && (
          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {events.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => subscriber && finish(reactTo(subscriber.id, { eventId: event.id }))}
                className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted"
              >
                <Zap className="size-4 shrink-0" style={{ color: publisher?.color }} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sm">{event.name || "unnamed"}</span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    {eventSubject(doc, event)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        <form
          className="flex gap-2"
          onSubmit={(submit) => {
            submit.preventDefault()
            if (!publisher || !subscriber || !name.trim()) return
            finish(reactTo(subscriber.id, { publisherId: publisher.id, newEventName: name }))
          }}
        >
          <Input
            value={name}
            onChange={(change) => setName(change.target.value)}
            placeholder="new event, for example order.shipped"
            aria-label="New event name"
            className="font-mono text-xs"
            autoFocus={events.length === 0}
          />
          <Button type="submit" disabled={!name.trim()}>
            <Plus />
            Create
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
