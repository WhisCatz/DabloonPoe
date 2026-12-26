# Contributing to DabloonPoe

Thanks for your interest in DabloonPoe!

## Before Opening a PR

Please **open an issue first** before sending a pull request so we can confirm the change fits the project's scope.

DabloonPoe is intentionally kept small, fast, and focused on **English-only Path of Exile 2 price checking**:
- No game-memory reading, automation, or account login (`POESESSID`).
- No unrelated bloat (crafting simulators, floating notes, chat commands, wealth tabs, bulk exchange, or extra locales).
- Keep the UI compact and follow existing theme variables (see `src/theme.css` / `src/slate.css` — no hardcoded colors in `.vue` styles).

## Local Checks

```bash
npm ci
npm test
npm run build
```

For Rust/Tauri changes:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

## Item Parsing Fixes

When reporting or fixing a PoE2 item parsing bug, include the **raw `Ctrl + C` (or `Ctrl + Alt + C`) item text** and add a unit test covering that format.

## License

By contributing, you agree that your contributions will be licensed under [GPL-3.0](LICENSE).
