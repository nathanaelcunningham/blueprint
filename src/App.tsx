import { Sparkles } from "lucide-react"
import { useMemo } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TooltipProvider } from "@/components/ui/tooltip"
import { validate } from "@/domain"
import { Catalog } from "@/panels/Catalog"

import { Inspector } from "@/panels/Inspector"
import { Issues } from "@/panels/Issues"
import { Toolbar } from "@/panels/Toolbar"
import { Workspace } from "@/scenes/Workspace"
import { useDocument } from "@/store/documentStore"
import { createExampleDocument } from "@/store/session"
import { useUiStore } from "@/store/uiStore"

function Sidebar() {
  const doc = useDocument()
  const issues = useMemo(() => validate(doc), [doc])
  const problems = issues.filter((issue) => issue.severity !== "info").length

  return (
    <Tabs defaultValue="catalog" className="flex h-full min-h-0 flex-col gap-0">
      <div className="border-b p-2">
        <TabsList className="w-full">
          <TabsTrigger value="catalog">Catalog</TabsTrigger>
          <TabsTrigger value="issues">
            Issues
            {issues.length > 0 && (
              <Badge variant={problems > 0 ? "destructive" : "secondary"}>
                {problems > 0 ? problems : issues.length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="catalog" className="min-h-0 flex-1 overflow-y-auto p-3">
        <Catalog />
      </TabsContent>
      <TabsContent value="issues" className="min-h-0 flex-1 overflow-y-auto p-2">
        <Issues issues={issues} />
      </TabsContent>
    </Tabs>
  )
}

function EmptyState() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border bg-card p-8 text-center shadow-sm">
        <h2 className="font-semibold text-lg">Start with your services</h2>
        <p className="text-muted-foreground text-sm">
          Pick <strong>Service</strong> below and click the canvas to place your first app. Then
          double-click it to define what is inside.
        </p>
        <Button variant="outline" onClick={() => void createExampleDocument()}>
          <Sparkles />
          Load example
        </Button>
      </div>
    </div>
  )
}

export default function App() {
  const doc = useDocument()
  const atRoot = useUiStore((state) => state.level.type === "root")

  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col">
        <Toolbar />
        <div className="flex min-h-0 flex-1">
          <aside className="w-72 shrink-0 border-r">
            <Sidebar />
          </aside>
          <main className="relative min-w-0 flex-1">
            <Workspace />
            {atRoot && doc.services.length === 0 && <EmptyState />}
          </main>
          <aside className="w-80 shrink-0 overflow-y-auto border-l">
            <Inspector />
          </aside>
        </div>
      </div>
    </TooltipProvider>
  )
}
