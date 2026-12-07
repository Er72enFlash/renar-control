# Notes for agents working in this repo

## Goal

Renar Control is Eren's one workspace for running Renar Studio, built to save him as much time as possible. He should be able to act from here, not only look: leads, clients, automations, website, Instagram and content, all in one place. Every feature should remove a step or a tab switch. Prefer one-click actions, keyboard shortcuts and alerts over pages that only show numbers.

## Talking to Eren

Eren is the only user and is **not a developer**.

- Explain every step he must do in plain, short words, one step at a time, with exact clicks.
- **Never** ask him to paste secrets into the chat.

## Secrets

Secrets live in Cloudflare → Workers & Pages → renar-control → Settings → Variables and Secrets (the TOP section, type Secret).

- Never use the "Build → Variables and secrets" box. The running Worker can't read it.
- Never commit secrets. `.dev.vars` is local only.

## Other systems

- Do **not** change the Make scenario "Renar Demo" (8855821) or the `renar-studio` website repo without asking Eren first and explaining the change.
- `renar-studio` is read-only: copy fonts, logo and colours from it, and never push to it.

## Data

- Real data only. When a source is not connected, say so honestly. Never show fake numbers.

## Design

Operate mode. The full rules are in `.impeccable/surfaces/src-app.md`.

- Navy rail `#0B1222`, light work area and dark mode, one accent: sky `#5EC8FF`.
- Colour is used only for meaning, and always with a word next to it.
- No gradients, glow, glass, purple, emoji icons, robots or sparkles, or "AI" badges.

## Database and deploy

- D1 migrations are not applied by Workers Builds: its token has no D1 permission. Apply them by hand before pushing code that needs them (see README).

## Before saying something is done

- Run `npm run build` and `npm test`.
- Screenshot the changed pages at phone (390px) and laptop (1440px) widths.
