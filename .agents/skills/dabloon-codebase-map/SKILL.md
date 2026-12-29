---
name: dabloon-codebase-map
description: Compact subsystem-to-file map for DabloonPoe (item parsing, Trade2 search & pricing, UI/themes, settings, Tauri/Rust backend, scripts, and CI). Look up before grepping the repo when you need to locate where a feature lives.
---

# DabloonPoe Codebase Map

Quick index of where core subsystems live. Open targeted files directly instead of broad repo scans; if a file was moved, fall back to `rg`.

## Views & App Shell
- Entry & root: `src/main.ts`, `src/App.vue`, `src/events.ts`
- Windows: `src/views/MainView.vue`, `src/views/OverlayView.vue`, `src/views/LabelsView.vue`
- Overlay & window lifecycle: `src/overlay-keyboard.ts`, `src/overlay-lifetime.ts`, `src/options-window.ts`, `src/options-place.ts`, `src/window-drag.ts`, `src/frame-owner.ts`

## Item Parsing & Domain Rules (`src/item/`)
- Clipboard parser & fixtures: `parser.ts`, `fixtures/*.txt`, `fixtures/trade-filters-official.json`
- Item rules, mods & tiers: `item-rules.ts`, `possible-mods.ts`, `tiers-tooltip.ts`, `stat-key.ts`, `stat-synergy.ts`, `weapon.ts`, `quality.ts`, `exceptional.ts`, `game-terms.ts`
- Special item types: `relics.ts`, `expedition.ts`, `instilling.ts`, `gear-slots.ts`, `compare-effects.ts`
- Screen/OCR reading: `screen-read.ts`, `screen-base.ts`, `screen-families.ts`, `src/screen-message.ts`

## Trade2 Search, Listings & Pricing
- Query building & search state: `src/item/trade.ts`, `src/item/advanced-trade.ts`, `src/item/gem-trade.ts`, `src/item/latest-search.ts`
- Price estimation & meta stat ranking: `src/item/ballpark.ts`, `src/item/market.ts`, `src/item/stat-ranking.ts`, `src/prices.ts`, `src/league.ts`
- Listing parsing & filters: `src/item/listing.ts`, `src/item/trade-listing.ts`, `src/item/listing-item.ts`, `src/item/listing-currency-filter.ts`, `src/item/listing-sale-type.ts`

## UI Components (`src/components/`)
- Price check & trade UI: `ItemView.vue`, `TradePanel.vue`, `TradeListings.vue`, `MarketView.vue`, `StatPicker.vue`, `TierMarks.vue`, `ScreenReadView.vue`, `ExpeditionCheatsheet.vue`
- Settings (2-column Obsidian-style): `OptionsPanel.vue`, `PriceSettings.vue`, `TradeSettings.vue`, `StatRankingSettings.vue`, `OverlaySettings.vue`, `ShortcutSettings.vue`, `WindowSettings.vue`, `LeagueSetting.vue`, `ProfileSettings.vue`, `BuildProfileSettings.vue`, `CompareSettings.vue`, `TradeAccountSettings.vue`, `ExperimentalSettings.vue`, `AboutSettings.vue`
- Chrome, icons & dialogs: `TitleBar.vue`, `ThemePicker.vue`, `AppIcon.vue`, `AppTooltip.vue`, `ConfirmStrip.vue`, `UpdateDialog.vue`, `WhatsNew.vue`, `CrashDialog.vue`, `HelpPage.vue`, `HelpGuide.vue`

## Themes, Icons & Styling
- Theme stylesheets: `src/theme.css` (shared tokens), `src/slate.css` (default), `src/midnight.css`
- Theme logic & strict CSS guardrail tests: `src/theme.ts`, `src/theme-sync.ts`, `src/theme.test.ts`, `src/readable-color.ts`
- Fonts & Lucide icons: `src/fonts.css`, `src/icons.ts`

## Settings, Data, Updater & Copy
- Settings & migrations: `src/settings.ts`, `src/settings.test.ts`, `src/profiles.ts`
- Static game/trade data: `src/mod-data.ts`, `src/data/*.json`
- In-app updater & release notes: `src/updater.ts`, `src/whats-new.ts`, `src/i18n.ts`

## Tauri / Rust Backend (`src-tauri/src/`)
- Entry & IPC wiring: `lib.rs`, `main.rs`
- Trade2 HTTP, rate limits & prices: `trade.rs`, `prices.rs`
- Clipboard, hotkeys, overlay & OCR: `item_copy.rs`, `hotkeys.rs`, `overlay.rs`, `overlay_watch.rs`, `hot_corner.rs`, `ocr.rs`, `win.rs`, `labels.rs`, `game_exit.rs`
- Persistence, tray, updater & diagnostics: `settings.rs`, `saved.rs`, `backup.rs`, `tray.rs`, `updater.rs`, `crash.rs`, `diagnostics.rs`, `log.rs`, `debug.rs`

## Scripts & CI Workflows
- Meta-weight regression & data builders: `scripts/update-meta-weights.mjs`, `scripts/meta-weights-lib.mjs`, `scripts/benchmark-meta-weights.mjs`, `scripts/build-trade-data.mjs`, `scripts/build-mod-data.mjs`, `scripts/trade-site.mjs`
- GitHub Actions: `.github/workflows/ci.yml` (PR tests/build), `build.yml` (rolling `dev` pre-release & `v*` releases), `update-meta-weights.yml`, `update-data.yml`

## Maintenance
- Keep high-level (feature → file paths only, no line numbers). Update only when a PR adds, removes, or moves a core file.
