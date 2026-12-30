# AGENTS.md — DabloonPoe

## Project Overview
- **DabloonPoe** (`WhisCatz/DabloonPoe`) is a standalone, debloated Path of Exile 2 price-checking desktop app built with **Tauri (Rust) + Vue 3 + TypeScript + Vite**.
- **Active repository:** `WhisCatz/DabloonPoe` is the only active repository.
- **Scope guardrail:** Keep the app focused on price checking (with optional local `POESESSID` for GGG's authenticated PoE2 trade searches), zero-login local Stash Value (on-demand specialty stash tab scans priced with `poe.ninja`), read-only Currency Flips (top cross-currency routes & Faustus playbooks from GGG's public hourly Currency Exchange digest), and custom Regex presets (in-game vendor/stash highlight paste shortcuts). Do **not** re-introduce removed features (crafting overlay, notepad/floating notes, map check, bulk exchange, chat commands, remote mod-data pulls, donate/Discord links, or non-English locales). Signed in-app updates via `tauri-plugin-updater` (`latest.json` for official releases, `dev-latest.json` for dev builds; no dev opt-in UI on stable) are intentionally supported.

## Git, CI & Release Workflow
- Direct pushes to `main` are blocked (`HTTP 403`). Always work on a feature branch → open a PR → wait for `.github/workflows/ci.yml` to pass → merge PR into `main`.
- When implementing changes (outside `DISCUSS ONLY`), run through commit → PR → CI wait → merge automatically without asking for confirmation at each step.
- Merging to `main` automatically runs `.github/workflows/build.yml` (with Rust caching, skipping docs-only `**.md` pushes) to build and overwrite the single rolling **`dev` pre-release** (`DabloonPoe.exe` and `DabloonPoe-dev-setup.exe`), leaving the latest official release untouched.
- **Never push a `v*` tag** (official GitHub Release) unless explicitly asked.
- **Testing note:** Remote VMs may lack `registry.npmjs.org` access; `.github/workflows/ci.yml` runs `npm ci`, `npm test`, and `npm run build` on `ubuntu-latest` for every PR, and runs `cargo test` and `cargo clippy` on `windows-latest` when `src-tauri/**`, `src/item/fixtures/**`, `package.json`, `package-lock.json`, or `.github/workflows/ci.yml` change (or on `workflow_dispatch`).

## UI & Product Preferences
- **Design philosophy:** Compact, clean, low visual bloat, readable at a glance (Sidekick-inspired density, Obsidian-style 2-column Settings). Avoid excessive bolding and unnecessary visual clutter.
- **Branding:** Never expose `LazyPoe2` in user-facing UI strings; always use `DabloonPoe`.
- **Active themes:** `ashen` (default: Ashen Reliquary dark) and `vellum` (Vellum & Silver light). Legacy/removed themes (`slate`, `midnight`, `minimal`, `glass`, `amethyst`) must normalize to `ashen`.
- **Typography:** Use bundled `Karla` (body) and `Crimson Pro` (display headings).
- **Currency display:** Always display currency **names** (e.g., `1 Regal`, `15 Chaos`), not icons, in Estimated Value / Range displays.
- **Icons:** Reuse official Lucide icons via `AppIcon` / `src/icons.ts` (license in `public/lucide-LICENSE.txt`; see https://lucide.dev/icons/categories#gaming) instead of hand-drawing inline SVGs for UI icons.

## Hard Technical Guardrails
- **Strict CSS & Theme tests (`src/theme.test.ts`):**
  - Never put hardcoded `#hex`, `rgb(...)`, `rgba(...)`, `hsl(...)`, or `hsla(...)` colors inside `.vue` `<style>` blocks — use CSS variables from `src/theme.css` or `color-mix(...)` only.
  - Every `var(--...)` referenced in `.vue` files must exist in the theme stylesheets.
  - No `blur(`, `infinite` animations, or external `url(https?:)` in CSS.
  - Keep `src/ashen.css` and `src/vellum.css` each wrapped in a single `:root[data-theme="..."] { ... }` block.
  - Use `var(--field)` or `var(--lead-solid)` when 100% solid opacity is required across all themes.
- **Cargo package name:** Keep `name = "dabloon-poe"` in `src-tauri/Cargo.toml` in sync with `.github/workflows/build.yml`, which stages `src-tauri/target/release/dabloon-poe.exe` → `dist-exe/DabloonPoe.exe`.
- **PoE2 item parsing bugs:** Ask for the raw `Ctrl+C` item text from PoE2 before guessing header formats (e.g., `{ Corruption Enhancement }`, `{ Corrupted Implicit }`, `{ Enchant Modifier }`), and add a unit test for every parsing fix.
- **Settings migrations:** When changing defaults (shortcuts, `alwaysTick`, default theme), add a one-time migration flag so existing users receive the new default without overwriting future manual choices.
