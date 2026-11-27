import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import App from "./App.tsx"
import { startSession } from "./store/session"

// Follow the system colour scheme.
const darkScheme = window.matchMedia("(prefers-color-scheme: dark)")
const applyColorScheme = () => document.documentElement.classList.toggle("dark", darkScheme.matches)
applyColorScheme()
darkScheme.addEventListener("change", applyColorScheme)

const root = document.getElementById("root")
if (!root) throw new Error("Missing #root element")

await startSession()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
