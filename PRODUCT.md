# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Given in the brief: one Cloudflare Worker (Hono API) serving a React + Vite + TypeScript app as static assets, D1 with SQL migrations, uPlot for time charts, plain SVG elsewhere, self-hosted fonts. Cloudflare free tier. Deployed by Workers Builds from GitHub.

## Users

One user: Eren, who runs Renar Studio (AI automation + websites, İstanbul) alone. Uses it on a laptop at his desk through the day and on his phone in between (Today, Leads, Inbox). Not a developer.

## Product Purpose

Renar Control is the private operations desk for the studio: leads, clients and projects, Make automations, the website and Instagram content in one place. Success = nothing slips: every lead answered fast, every failed run noticed, every post out on time.

## Positioning

Built around Renar's own pipes: the Make scenarios that capture leads, the Cal.com bookings, the renarstudio.com site and the studio's content rhythm (one post every 2 days). Real data only.

## Operating Context

- Leads arrive from the contact form, 2 demo forms, Instagram START DMs, Cal.com, or are typed in. Pipeline: New, Contacted, Call booked, Proposal sent, Won, Lost.
- Packages: Website (1–1.5 weeks), Automation (1 week), Both (2 weeks).
- Make Core plan, 10,000 credits per cycle (cycle resets on the 2nd). Scenario "Renar Demo" (8855821) is the lead source.
- Alerts go to Telegram; a daily 08:30 email goes out through Make's Gmail module.
- Interface in Turkish (default) and English. Theme follows the device.

## Capabilities and Constraints

- No prices or money fields yet: the business is not registered.
- Access is only through Cloudflare Access for Eren's email, re-verified by the Worker.
- Never change the Make scenarios or the renar-studio repo without asking first.
- Inbox and Reports come later.

## Brand Commitments

Renar Studio identity from the renar-studio repo: navy #0B1222, sky #5EC8FF (the one accent), signal blue #2E6BFF, Renar Text / Renar Display (Inter cuts, self-hosted), the square → line → circle → arcs mark. Quality bar: Linear, Stripe dashboard, Vercel.
Never: gradients, glow, glass, purple, emoji icons, robots/sparkles, giant hero numbers with fake sparklines, "AI-powered" badges.

## Evidence on Hand

Real Make data (scenarios, runs, usage) through the Make API. Leads from Google Sheets "Leads" and "Enquiries" (CSV export). No sample or invented numbers anywhere.

## Product Principles

1. Show what needs Eren now before anything else.
2. Colour only means something, and always comes with a word.
3. Keyboard first, phone friendly where it counts.
4. Every empty state says what is missing and offers the button to fix it.
5. Real data or nothing.
