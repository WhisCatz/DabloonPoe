---
name: dabloon-release
description: Prepare and verify an official DabloonPoe release (version bumps, in-app What's New notes, PR/CI, and guarded v* tagging). Use only when the user asks to bump the version or cut an official release.
---

# DabloonPoe Official Release Runbook

## 1. Confirm Release Scope
- Run `git describe --tags --abbrev=0` and `git log <last-tag>..HEAD --oneline` to gather all user-facing changes since the last official `v*` tag.
- Confirm the target semver (e.g., `0.4.1` vs `0.5.0`) if the user did not specify one.

## 2. Bump Version (Keep All 3 in Sync)
Update the version string to `X.Y.Z` in:
- `package.json`
- `src-tauri/Cargo.toml`
- `src-tauri/tauri.conf.json`

## 3. Update In-App "What's New" Notes
- Prepend a new release entry at the top of `RELEASE_NOTES` in `src/whats-new.ts` (keep `en` and `fr` strings matching English, per the English-only scope; never mention `LazyPoe2`, internal CI chores, or removed features).
- Update `src/whats-new.test.ts` to expect the new version if it asserts the latest entry.

## 4. PR, CI, and Merge
- Commit on a feature branch (e.g., `chore/release-X.Y.Z`) and open a PR into `main`.
- Wait for `.github/workflows/ci.yml` (both frontend and Windows Rust checks, since `src-tauri/Cargo.toml` and `package.json` changed) to pass.
- Merge the PR into `main`.

## 5. Tagging Guardrail
- **STOP before tagging.** Never push a `v*` tag without explicit user confirmation.
- Present the merged commit and drafted GitHub Release notes to the user and wait for explicit approval before creating and pushing `vX.Y.Z` (which triggers the official GitHub Release and updates `latest.json`).
