# Where we stopped (8 Dec 2026)

## Live and working

- control.renarstudio.com is behind Cloudflare Access:
  - Team: `renar-control.cloudflareaccess.com`.
  - Policy "Only Eren".
  - Eren logs in with his Cloudflare account.
- Worker secrets set (Production): `ACCESS_AUD`, `OWNER_EMAIL`, `MAKE_API_TOKEN`.
  - The Make token expires around Dec 2027; Eren has a reminder.
- `ACCESS_TEAM_DOMAIN` is a plain var in `wrangler.jsonc`, and is also set as Text in the dashboard.
- Make sync is OK: 12 scenarios, runs and daily usage are in D1.
- Make changes approved by Eren and already made:
  - "Renar Demo" (8855821): each form route ends with GetRecord `renar_control` → CreateJSON → POST `/hooks/lead`, signed.
  - "Renar Control · Günlük özet" (9040333): turned off on 8 Dec. The Worker sends the 08:30 email itself now.
  - Renar Demo's lead modules do nothing until the `renar_control` record exists.
- Alerts go by email (Eren asked for it on 8 Dec, instead of Telegram):
  - `send_email` binding `EMAIL`, from alerts@renarstudio.com. Email Routing is already on for renarstudio.com.
  - Address: D1 setting `alert_email` = renar1studio@gmail.com (falls back to `OWNER_EMAIL`). Changeable in Settings.
  - Cloudflare only delivers to verified destination addresses (SETUP Step 5).
  - Telegram still works if `TELEGRAM_BOT_TOKEN` is ever set; its box is hidden until then.

## Eren's manual steps left (guide one at a time, see SETUP.md)

1. Step 5: verify renar1studio@gmail.com in Email Routing → Destination addresses, then "Send test email".
2. Step 6a: Access Bypass app for path `hooks/`.
3. Step 6b: `WEBHOOK_SECRET` and `CALCOM_WEBHOOK_SECRET`.
4. Step 8a: add the `renar_control` record in the Make data store "Renar · site guard" (value = `WEBHOOK_SECRET`).
5. Step 7: Cal.com webhook.
6. CSV import of the Sheets "Enquiries" and "Leads" tabs.

After that, test end to end:

- Fill in a real contact form, then check that it shows in Adaylar and that an alert email arrives.
- Settings → "Şimdi gönder" and check that the morning email arrives (and not in Spam).

## Still to confirm

- Pushes did not start Workers Builds because the Cloudflare Workers and Pages GitHub app had no access to renar-control. Eren added it on 8 Dec; the next push should build by itself.
- Eren sometimes saw the old team name somewhere in Cloudflare. Login works, so it is harmless, but find out where it shows.
- Eren added secrets to the renar-studio project by mistake and was told to delete only those 3. Check that he did.

## Built on 8 Dec (pushed, not yet seen live)

- **Website page:**
  - Uptime check every 5 minutes, with an alert after 2 failed checks and again when the site is back.
  - Visitors from Cloudflare Web Analytics (needs `CF_API_TOKEN`, SETUP step 9).
  - Latest commits and their Workers Builds result (needs `GITHUB_TOKEN`, step 10).
  - The analytics GraphQL query is not yet tested against the live API. Errors show on the page.
- **Clients & Projects:**
  - A lead's "Make client" button moves it to Won, creates the client and starts a project with the default checklist and the promised due date.
  - Project page: status steps, checklist, dates, handover notes.
  - Late projects, and projects due within 3 days, show on Today and in the morning email.
- **Content:**
  - Post pipeline (idea → posted) with a final-check list.
  - 2-week calendar with one slot every 2 days.
  - Instagram numbers (needs `INSTAGRAM_TOKEN`, step 11). The token renews itself weekly and is stored in D1 `cache.ig_token`.
  - Today and the morning email flag a post day when nothing is ready.
- No new D1 migration is needed: all of this uses tables from 0001.

## Blocker to check first

- No renar-control commit has a Workers Builds check run, so pushes may not deploy by themselves.
- Ask Eren to open Workers & Pages → renar-control → **Deployments** and check whether the newest one is from today.
- If it is not:
  1. Open Settings → Build.
  2. Check that the branch is `claude/pensive-newton-rsptlm`.
  3. Click **Retry build** or **Deploy** on the latest commit.

## Build next

1. Check the new pages live. Then Eren adds `CF_API_TOKEN`, `GITHUB_TOKEN` and `INSTAGRAM_TOKEN` (steps 9 to 11).
2. Polish after real data arrives: chart scale, empty states, phone layouts.
3. Before launch:
   - owasp-security review.
   - DESIGN.md.
   - Inbox and Reports pages, which are still placeholders.

Goal (see CLAUDE.md): one workspace where Eren acts, not only looks. Every feature should save a step or a tab.
