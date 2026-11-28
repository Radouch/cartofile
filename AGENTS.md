# CartoFile

Guidance for AI coding agents and contributors working in this repository.

## Purpose

CartoFile is a configuration-driven runtime for composing and presenting interactive maps. The same runtime
supports standalone pages and direct embedding in other pages and applications.

## Sources of truth

- `docs/README.md` lists the documentation.
- The JSON Schemas in `public/schemas/` and the configuration in `public/config/` are authoritative for the
  machine-readable contract. The runtime schemas in `src/runtime/configuration/` must stay identical to the
  published ones; a test enforces this.
- When implementation and documentation disagree, point out the conflict instead of silently choosing one.

## Technology and delivery constraints

- Use MapLibre GL JS, Vue 3, TypeScript, Bootstrap 5 and Vite.
- Production output must be static files suitable for conventional shared hosting. Do not require a persistent
  Node process, Docker, a database or root access at runtime.
- Keep TypeScript strict and prefer small, explicit interfaces over speculative abstractions.
- Do not add dependencies without explaining the need and getting approval.

## Architecture rules

- Preserve `createMap(container, options)` as the initialization boundary for standalone and embedded maps.
- Keep MapLibre-specific objects behind the engine integration in `src/runtime/maplibre/`. Vue owns the
  surrounding interface and application state.
- Keep map content, layer presentation, legends and popup definitions in versioned configuration files.
- Never add dataset-specific layer IDs or feature-property assumptions to the reusable runtime.
- Treat contribution, authentication, persistence and publication workflows as integrations outside the public
  map runtime.
- Validate configuration at build time and at runtime. Errors must identify the resource and the invalid
  configuration path.
- Escape feature data by default in templates. Configuration must never execute arbitrary JavaScript.

## User interface

- Design map-first: controls and panels must preserve geographic context and usable map space.
- Support desktop and mobile layouts, keyboard operation, touch targets, visible focus, reduced motion and
  screen readers.
- Handle loading, empty, partial-source failure, invalid configuration and network-error states.
- Embedded maps must not assume ownership of the page viewport.

## Engineering and verification

- Prefer the smallest correct change and follow existing patterns.
- Add tests at the boundary being changed: configuration validation, state transitions, popup safety, source
  failures, feature selection, embedding and interaction conflicts.
- Before finishing, run `npm run test:run`, `npm run typecheck` and `npm run build`.
- For UI changes, check the rendered map in a real browser at desktop and mobile widths, including the console and
  failed network requests. Do not claim browser behavior was verified unless it was.
- Never hide validation failures, weaken tests or add test-only exceptions to production code.
