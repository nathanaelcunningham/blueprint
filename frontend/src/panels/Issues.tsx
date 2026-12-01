import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react"
import type { Issue } from "@/domain"
import { focusOn } from "@/store/actions"

const severityIcon = {
  error: <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />,
  warning: <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />,
}

export function Issues({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground text-sm">
        <CircleCheck className="size-6 text-emerald-500" />
        No issues found
      </div>
    )
  }

  return (
    <ul className="flex flex-col">
      {issues.map((issue) => (
        <li key={issue.id}>
          <button
            type="button"
            onClick={() => focusOn(issue.targetId)}
            className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left text-sm leading-snug transition-colors hover:bg-muted"
          >
            {severityIcon[issue.severity]}
            <span className="min-w-0 break-words">{issue.message}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
