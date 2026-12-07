# Where we stopped (7 Dec 2026, evening)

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
  - "Renar Control · Günlük özet" (9040333): runs daily at 08:30 İstanbul and sends the summary to renar1studio@gmail.com.
  - Both do nothing until the `renar_control` record exists.

## Eren's manual steps left (guide one at a time, see SETUP.md)

1. Step 5: Telegram bot.
2. Step 6a: Access Bypass app for path `hooks/`.
3. Step 6b: `WEBHOOK_SECRET` and `CALCOM_WEBHOOK_SECRET`.
4. Step 8a: add the `renar_control` record in the Make data store "Renar · site guard" (value = `WEBHOOK_SECRET`).
5. Step 7: Cal.com webhook.
6. CSV import of the Sheets "Enquiries" and "Leads" tabs.

After that, test end to end:

- Fill in a real contact form, then check that it shows in Adaylar and that Telegram pings.
- In Make, use "Run once" on Günlük özet and check that the email arrives.

## Still to confirm

- Does a push start a Workers Build by itself? Earlier, Eren had to click "Retry build".
- Eren sometimes saw the old team name somewhere in Cloudflare. Login works, so it is harmless, but find out where it shows.
- Eren added secrets to the renar-studio project by mistake and was told to delete only those 3. Check that he did.

## Build next (Thursday)

1. **Website page:**
   - Uptime check every 5 minutes with an alert when the site is down.
   - Cloudflare Web Analytics: visitors, top pages, referrers. Needs `CF_API_TOKEN`.
   - Last renar-studio deploy, read only. Needs `GITHUB_TOKEN`.
2. **Content page with Instagram:**
   - Use the "Instagram API with Instagram Login". It needs a Professional account but no Facebook Page.
   - Eren's account is not linked to Facebook. Find out first whether it is Professional.
   - Eren makes a Meta developer app (guide him).
   - The Worker refreshes the long-lived token itself (60-day tokens).
   - Show followers, reach, profile visits and best posts.
   - Add a content plan with reminders.
3. **Clients & Projects:** won lead → client in one click; track deadlines and payments.
4. **Today page:** fill the Site and Visitors stats with real data.
5. **Before launch:**
   - Phone testing at 390px.
   - owasp-security review.
   - DESIGN.md.
   - Launch.

Goal (see CLAUDE.md): one workspace where Eren acts, not only looks. Every feature should save a step or a tab.
