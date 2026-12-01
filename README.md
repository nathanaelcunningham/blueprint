# Architecture Planner

Plan a system of domain services from the top down. Start with which services exist and how events flow between them, then zoom into each service and define it: the events it publishes and reacts to, a markdown overview and its internal architecture. Zoom further into a database to define its tables, or into an API to define its routes.

Frontend only for now. Documents are stored in the browser (localStorage) and can be exported and imported as JSON.

## Run

```sh
cd frontend
pnpm install
pnpm dev
```

Other scripts (also run from `frontend/`): `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm build`.

## Using it

- **System level** - one box per service. If the system uses events, add NATS JetStream from the bottom bar; it then sits between the services. Services never point at each other: each has at most one line into NATS (what it publishes) and one out of it (what it reacts to). Select a service to dim the ones it shares no events with. Drag from a service's dots onto another service to make it react to an event.
- **Inside NATS** - double-click NATS JetStream for a grid of every event, grouped by the stream that captures it, against every service. Click a cell to make a service react to an event; click a filled cell to describe or remove the reaction. Click a stream's header to edit its subjects, retention and storage.
- **Zoom in** - double-click a service (or press Enter, or use its arrow button). Escape, the breadcrumb or browser back zooms out.
- **Inside a service** - for a service that uses events, two panels list the events it reacts to and the events it publishes; click a row to define it, and use the panel headers to add an event or react to another service's event. Pick a tool at the bottom and click the canvas to place an architecture part or note. Drag between parts, notes and the panels to link them.
- **Inside a database or API** - double-click a database part to lay out its tables (drag from one table to another to add a foreign key), or an API part to list its routes.

- **Define** - the panel on the right is the form for whatever is selected. With nothing selected inside a service, it is the service itself (name, subject prefix, markdown overview).
- Scroll to pan, pinch or Ctrl/Cmd-scroll to zoom, hold Space to drag the canvas. Double-click a name to rename. Backspace deletes. Cmd/Ctrl-Z undoes.

## Model

- **Service** - one of your applications, with a kind (API, full stack, frontend or worker) and a short description that both show on its box. Its name gives the NATS subject prefix (`quotes`), which can be overridden. Its description is a markdown overview.
- **Event** - a fact published by exactly one service, on `<service prefix>.<event name>` unless overridden.
- **Subscription** - a service reacting to an event, with the reaction described and the events it emits in response.
- **NATS JetStream** - optional per system. Inside a service, add a "Publishes" or "Reacts to" panel from the bottom bar when the service needs one; a service with neither takes no part in messaging. Publishing an event or reacting to one adds the matching panel for you. Deleting a panel removes the events or reactions in it, and removing NATS removes every event, reaction and stream.
- **Stream** - a JetStream stream: name, subject patterns (`quotes.>`), retention and storage. An event belongs to the stream whose subjects match its subject; events no stream captures, and streams that overlap, are flagged. Consumers are not modelled yet.
- **Part** - a piece of a service's architecture: API, worker, frontend, database, queue/stream, external system.
- **Table** - belongs to a database part. Columns with type, primary key, nullability and foreign keys to other tables in the same database.
- **Route** - belongs to an API part. Method, path and description.
- **Note** - a markdown card.
- **Link** - a labelled connector drawn between parts, notes and the two event panels inside a service.

## Structure

The app lives in `frontend/`; paths below are relative to it.

The document is the source of truth. What the canvas shows is derived from it and never stored, apart from positions.

- `src/domain` - schema (Zod), pure operations, subject derivation, validation, flow tracing, migrations. No React.
- `src/diagram` - the canvas engine: camera, selection, dragging with snapping, resizing, connectors, placing. It knows nothing about services or events; it renders the shapes and connectors it is given and reports intents back. The interaction logic is a pure state machine (`gesture.ts`).
- `src/scenes` - turns the document into shapes and connectors for each level, draws the shapes, and handles moving between levels.
- `src/store` - the open document with undo/redo, UI state (level, selection), user-level commands, autosave.
- `src/persistence` - `DocumentRepository` interface with a localStorage implementation, plus JSON import/export. A backend implements the same interface later.
- `src/panels` - toolbar, catalog, issues, inspector.

Planned next: JetStream consumers, payload schemas per event, synchronous API calls between services, shared storage.
