# Contributing to DabloonPoe

Thanks for your interest in helping out with DabloonPoe!

## Before Opening a PR

Please **open an issue first** before sending a pull request so we can make sure the change fits where the project is headed.

DabloonPoe is intentionally kept lightweight, fast, and focused on English-only Path of Exile 2 tools:
- **In scope:** In-game price checking (with optional local `POESESSID` for authenticated GGG trade searches), gear comparison and upgrade search, zero-login local Stash Value scanning, read-only Currency Flips, Regex presets, and Expedition / Well of Souls helpers.
- **Out of scope:** Game-memory reading, gameplay automation, crafting overlays, floating notes, chat commands, bulk exchange, remote mod-data pulls, or non-English locales.
- **Styling:** Keep the UI compact and use CSS variables from `src/theme.css`, `src/ashen.css`, or `src/vellum.css`. Never put hardcoded colors inside `.vue` `<style>` blocks (enforced by `src/theme.test.ts`).

## Local Checks

```bash
npm ci
npm test
npm run build
```

For Rust/Tauri changes:

```bash
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets
```

## Item Parsing Fixes

When reporting or fixing a PoE2 item parsing bug, please include the **raw `Ctrl + C` (or `Ctrl + Alt + C`) item text** and add a unit test covering that format.

## License

By contributing, you agree that your contributions will be licensed under [GPL-3.0](LICENSE).
