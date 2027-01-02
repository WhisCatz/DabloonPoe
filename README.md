# DabloonPoe

DabloonPoe is a fast, compact Path of Exile 2 price-checking overlay for Windows. It stays out of your way while you play, pulls live trade estimates without cluttering your screen, and keeps everything focused on the tools you actually use during a league.

## Download & Install

1. Head to the **[latest release](https://github.com/WhisCatz/DabloonPoe/releases/latest)**.
2. **Installer (recommended):** Download and run **`DabloonPoe_..._x64-setup.exe`** for 1-click signed in-app updates, a Start Menu shortcut, and standard Windows uninstall (**Settings → Apps → Installed apps**).
   - *Portable option:* Download and run **`DabloonPoe.exe`** directly with no installation.
3. *First-run Windows SmartScreen notice:* Because DabloonPoe is an indie open-source app without a paid Windows Authenticode certificate, Windows may show a warning the first time you run it. Click **More info → Run anyway** to continue.

## What It Does

- **In-game price checking:** Hover an item and press `Ctrl + D` to open a compact overlay with live PoE2 trade listings, tier and quality aware Estimated Value, Range, and bait-lowball flagging. Switch between Price Check, Upgrade, Comparison, Gear, Stash, and Flips in one place.
- **Smart filters and league meta weights:** Includes Pseudo Filters (resistances, life, attributes, added elemental attacks, Waystone modifiers), Fractured / Desecrated / Crafted / Twice Corrupted / Quality toggles, flexible rare mod matching (`≥ K of N`), league-meta stat weighting, and a configurable Relax (`-10%`) button.
- **Find Upgrade and Gear Comparison:** Compare gear side by side in a 2-column layout, see build-profile stat rank badges (`S+`, `S`, `A`, `B`, `C`), toggle Core or Optional stats, and launch upgrade searches in one click.
- **Zero-login Stash Value:** Scan supported specialty stash tabs on demand, price items with `poe.ninja`, browse a searchable stash overview, and view value badges right on your tab.
- **Currency Flips and Faustus Playbook:** Read-only cross-currency Divine and Chaos routes from GGG's hourly Currency Exchange digest, complete with Fast Fill mode, stock info, and fill-risk filtering.
- **Regex presets:** Save vendor and stash highlight regexes with custom in-game paste shortcuts under **Options → Regex**.
- **Expedition cheatsheet and Well of Souls OCR:** Pull up a quick-reference overlay (`Ctrl + G`) for remnants and Island Rumours, or use on-screen OCR (`Ctrl + B`) to read tiers and ranks.
- **Clean themes and settings:** Comes with Ashen Reliquary (dark) and Vellum (light) themes plus a compact 2-column Settings window.
- **Signed in-app updates:** Optional automatic update checks on launch (toggleable in **Options → About**) with release summaries and Ed25519 signature verification.
- **Local and unbloated:** English-only, rate-limit aware, and zero-login by default. Adding a local `POESESSID` in Settings → Price check is optional, but recommended for accurate multi-element and weighted PoE2 trade searches.

## Default Hotkeys

All shortcuts can be changed or cleared in **Options → Shortcuts**.

| Action | Default Shortcut |
| --- | --- |
| Price Check (Trade Search) | `Ctrl + D` |
| Open Item on Trade Site | `Ctrl + T` |
| Mod & Tier Check | `Ctrl + E` |
| Scan Stash Tab | `Ctrl + Shift + Q` |
| Expedition Cheatsheet | `Ctrl + G` |
| Screen Read (OCR) | `Ctrl + B` |
| Toggle Main Window | `Shift + Space` |
| Close Overlay | `Escape` |

## License

[GPL-3.0](LICENSE). Originally based on [LazyPoe2](https://github.com/andyanthoine/LazyPoe2).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
