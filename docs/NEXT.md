# Where we stopped (11 Dec 2026)

## Live and working

- control.renarstudio.com is behind Cloudflare Access:
  - Team: `renar-control.cloudflareaccess.com`.
  - Policy "Only Eren".
  - Second Access app "control", path `control.renarstudio.com/hooks/`, policy "Webhooks" (Bypass, Everyone). `/hooks/*` checks its own signature.
- Workers Builds deploys every push to `claude/pensive-newton-rsptlm` (fixed on 8 Dec by giving the Cloudflare GitHub app access to renar-control).
- Worker secrets set (Production): `ACCESS_AUD`, `OWNER_EMAIL`, `MAKE_API_TOKEN`, `WEBHOOK_SECRET`, `CALCOM_WEBHOOK_SECRET`.
  - The Make token expires around Dec 2027; Eren has a reminder.
- Make:
  - "Renar Demo" (8855821) posts each lead to `/hooks/lead`, signed with the data-store record `renar_control` (store 283552). Tested: a real form arrived as a lead and the alert email went out.
  - "Renar Control · Günlük özet" (9040333) is off. The Worker sends the 08:30 email itself.
- Cal.com webhook is connected (ping OK).
- Alerts and the 08:30 morning email go to renar1studio@gmail.com (`send_email` binding `EMAIL`, from alerts@renarstudio.com). The morning email was sent on 10 and 11 Dec (D1 `digest_last`).
- Google Sheets "Enquiries" and "Leads" hold only Eren's test rows, so nothing was imported.

## Built on 11 Dec

- **One-click replies** (lead page, "Yanıt" box):
  - 8 ready-made replies (first reply, after the demo, call reminder, follow-up; TR and EN), written to D1 `templates` on first open.
  - The best one is suggested from the lead's stage; `{first_name}`, `{about}`, `{booking_link}` are filled in.
  - "Send on WhatsApp" / "Send by email" open the app with the text ready and mark the lead as replied.
  - Edited in Settings → Hazır yanıtlar.
- **Quotes** (`/quotes`, nav G Q, lead page "Teklif hazırla", client page panel):
  - Made from a lead or client in one click. The package text is copied from renarstudio.com; prices start empty (Eren sets them, nothing is made up).
  - Lines for Eren's work and, separately, tool costs the client pays the provider (estimate, not in the total). Discount, VAT, currency, valid-until.
  - White A4 document in the quote's language: Preview, and Print / PDF.
  - Sending by email or WhatsApp marks it Sent and moves the lead to Proposal. Accepted moves the lead to Won and offers "Make client".
  - Migration `0003_quotes.sql` was applied by hand to the remote D1 on 11 Dec (recorded in `d1_migrations`).

- **Follow-ups** (Today "Seni bekleyenler", morning email, alert):
  - "Ses yok": an open lead (contacted / call / proposal) with no contact for 3 days and no next step; a sent quote without a lead, unanswered for 3 days.
  - "Teklif bitiyor": a sent quote whose valid-until date is today or tomorrow (first in the list).
  - "Takip et" / "Yanıtla" open the follow-up text (quote follow-up template when a quote is out); sending marks it done. "2 gün ertele" sets a next step (lead) or `quotes.snooze_until`.
  - Alert `lead_waiting`: one email when a new (non-demo) lead has waited 4 h for a first reply, only 09:00–22:00 İstanbul; hours editable in Settings → Uyarılar. Link opens the lead at `#reply`.
  - New starting replies reach an existing database through the `reply_seed` setting (v2 added "Teklif takibi").
  - Migration `0004_followups.sql` applied by hand to the remote D1 on 11 Dec.
  - Local wrangler dev ignores a custom scheduled time, so the 09:00–22:00 alert is covered by `test/waiting.test.ts`.

- **Payments** (`/payments`, nav G P, client and project pages, accepted quotes):
  - D1 `payments`: one row per amount a client owes (label, amount, currency, due date, paid date, last reminder). Linked to a client, optionally a project and a quote.
  - An accepted quote shows "Ödeme planı yap": deposit % (50/30/all at the start/all at handover), dates default to today and the project's due date.
  - "Ödeme gecikti" / "Ödeme bugün" on Today and in the morning email. A late payment comes back 3 days after each reminder.
  - "Hatırlat" opens a polite reminder ("Ödeme hatırlatma" template, seed v3, editable in Settings → Hazır yanıtlar). Sending notes the reminder; "Ödendi" marks it paid.
  - Morning email numbers: paid this month and still owed (only once there is any payment).
  - Converting a lead to a client now also links that lead's quotes to the client.
  - Migration `0005_payments.sql` applied by hand to the remote D1 on 11 Dec.
- **Reports** (`/reports`, nav G R): one İstanbul month at a time with the month before beside it. Sales (leads, first reply, calls, quotes, new clients), work and money, lead sources, posts and systems (uptime, Make credits, failed runs), and 12-month bars for money in (TRY) and leads. Every number is counted from D1; missing sources say "veri yok".
- **Inbox** (`/inbox`, nav G I, `/inbox/<id>` opens one message):
  - D1 `inbox` (migration `0006_inbox.sql`): `kind` email | form, `status` open | done | spam, `auto` for newsletters/receipts/no-reply (isAutoMail in `src/shared/inbox.ts`).
  - hello@ emails: the Worker's `email()` handler (`src/worker/inbox.ts`) forwards each email to the alerts address first (never to @renarstudio.com, which would loop), then parses it with postal-mime and stores text (max 20k chars), attachment names (files stay in Gmail) and the Message-ID ("Gmail'de aç" searches `rfc822msgid:`). Needs SETUP Step 12 (Email Routing rule → Send to a Worker); until the first email arrives the page shows those steps.
  - Form messages: `addLead` adds one row per non-demo lead with a message; the migration backfilled existing ones (open only while the lead is still "new" with no reply).
  - Sender matched to the newest lead and the client with the same email. "Aday yap" makes a lead (source `email`) and links every email from that address.
  - Replying (mail app / WhatsApp via the Composer, subject "Re: …", template "Kısa yanıt" seed v4) marks it done; on a lead it also counts as the reply (`markContacted`), and any reply to a lead closes that lead's open messages.
  - Spam: that sender's later mail goes straight to spam; "Spam değil" releases them. Spam is deleted after 30 days, finished notifications after 60 (Gmail keeps originals).
  - Today: "E-posta" rows (one per person, oldest first; a brand-new lead's first email is left to its "Yanıt bekliyor" row). Morning email: "Email" rows. Rail count = open, non-automatic messages.
  - Keys: J/K move, R reply, E done, ! spam, / search.
  - Replies go through Eren's mail app (mailto), like the rest of the app. Sending from hello@ inside the app would need Cloudflare Email Sending for renarstudio.com; ask Eren before turning that on.
  - Instagram DMs: not built; the page says "Henüz yok".
  - 12 Dec: Eren did SETUP Step 12. His test email (subject only) reached both Gmail and the Inbox; `connections.inbox` is ok.
- Local dev note: through the Vite proxy (5173) writes fail with `bad_origin`; test writes at the Worker's own address (`npm run build`, then 127.0.0.1:8787).

## Optional for Eren later

- Instagram: on 11 Dec Eren did SETUP 11a (account is Professional and public), then paused at 11b (Meta app) until he needs it. (SETUP steps 9 to 11)

- `CF_API_TOKEN` (visitors on the Website page), `GITHUB_TOKEN` (deploys), `INSTAGRAM_TOKEN` (Content page).
- My cloud session has no Cloudflare API key; Eren declined to add one. Don't ask again unless he brings it up.

## Build next

1. After the first real quotes: check the PDF on Eren's printer/phone, and whether he wants a quote email sent from alerts@ instead of his own mail app.
2. Polish after real data arrives: chart scale, empty states, phone layouts.
3. Before launch:
   - owasp-security review.
   - DESIGN.md.
4. Ask Eren: add his IBAN to the payment reminder text (Settings → Hazır yanıtlar → Ödeme hatırlatma).

Goal (see CLAUDE.md): one workspace where Eren acts, not only looks. Every feature should save a step or a tab.
