# Security Policy

## Reporting a Vulnerability

If you find a security issue in DabloonPoe, please **do not post exploit details or sensitive data in a public issue**.

Use GitHub's **Security → Report a vulnerability** (if enabled) or open a brief issue asking the maintainer for a private contact channel without sharing exploit steps, tokens, or personal details.

## Official Downloads & Updates

- Official releases and rolling dev builds are published exclusively at **[github.com/WhisCatz/DabloonPoe/releases](https://github.com/WhisCatz/DabloonPoe/releases)**.
- In-app updates are verified with an **Ed25519 signature** (`tauri-plugin-updater`).
- DabloonPoe **never** asks for your Path of Exile login or password. If you choose to enter an optional `POESESSID` for authenticated trade searches, it is stored locally on your machine and sent only to `pathofexile.com`.

## Supported Versions

Only the latest official release (`releases/latest`) and the current rolling `dev` pre-release receive fixes.
