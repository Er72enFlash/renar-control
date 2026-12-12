# Renar Control: setup, step by step

Do one step at a time. Each step ends with **Check**, which tells you it worked.

Golden rules:

- **Never** paste a key, token or password into a chat. You type them only into Cloudflare.
- Secrets go in **Workers & Pages → renar-control → Settings → Variables and Secrets**. Use the **top** section and set the type to **Secret**.
- **Not** the "Build → Variables and secrets" box lower down. The running app can't read that one.

Until steps 1–3 are done, control.renarstudio.com shows "Not set up yet". That is on purpose: the app stays locked until it knows who you are.

---

## Step 1. Connect the code to Cloudflare (one time)

1. Open dash.cloudflare.com and sign in.
2. In the left menu, click **Workers & Pages**.
3. Click **Create** (blue button, top right).
4. Choose **Import a repository** (it may be labelled *Continue with GitHub*).
5. If asked, click **Connect GitHub** and allow access to the repository **renar-control**.
6. Pick **renar-control** from the list.
7. Fill in:
   - **Project name:** `renar-control` (exactly this)
   - **Build command:** `npm run build`
   - **Deploy command:** leave the default: `npx wrangler deploy`
   - **Production branch:** `claude/pensive-newton-rsptlm`
8. Click **Create and deploy**. Wait 2–3 minutes.

**Check:** the build log ends with a green "Success". Under **Settings → Domains & Routes** you see `control.renarstudio.com`.

The database is already created and filled with the empty tables. You don't need to do anything for it.

## Step 2. Lock the door (Cloudflare Access)

1. In the left menu of dash.cloudflare.com, click **Zero Trust**.
2. Go to **Access** → **Applications** → **Add an application**.
3. Choose **Self-hosted**.
4. **Application name:** `Renar Control`. **Session duration:** `24 hours`.
5. Under **Public hostname**: subdomain `control`, domain `renarstudio.com`. Leave the path empty.
6. Add a policy:
   - **Name:** `Only Eren`
   - **Action:** Allow
   - **Include → Emails:** your own email address
7. Save the application.
8. Open the application you just made. Find **Application Audience (AUD) Tag** and click **Copy**. Keep this tab open.
9. In Zero Trust, go to **Settings** → **Team name and domain** (it can also be under **Custom pages**). Note the domain. It looks like `something.cloudflareaccess.com`.

**Check:** open control.renarstudio.com in a private window. Cloudflare asks for your email and sends you a code.

## Step 3. Tell the app who you are (2 Secrets)

Go to **Workers & Pages → renar-control → Settings → Variables and Secrets** (the top section). For each line below, click **Add**, set **Type = Secret**, type the name exactly, paste the value, then click **Deploy**.

| Name | Value |
|---|---|
| `ACCESS_AUD` | the AUD tag from step 2.8 |
| `OWNER_EMAIL` | your email, the same one as in step 2.6 |

`ACCESS_TEAM_DOMAIN` (`renar-control.cloudflareaccess.com`) is already set in the code (`wrangler.jsonc`), because it is not secret. If you ever rename the team in Zero Trust, tell Claude so it can update it.

**Check:** control.renarstudio.com opens the **Bugün** (Today) page. Your email is shown at the bottom left.

## Step 4. Connect Make

1. Open make.com and sign in.
2. Click your avatar (bottom left) → **Profile** → the **API access** tab.
3. Click **Add token**. Label: `Renar Control`.
4. Tick these scopes only: `organizations:read`, `scenarios:read`, `scenarios:write`.
5. Click **Save**. Copy the token. Make shows it only once.
6. In Cloudflare → renar-control → Settings → Variables and Secrets, add a Secret named `MAKE_API_TOKEN` with that token. Click **Deploy**.

**Check:** in Renar Control, open **Otomasyonlar** (Automations) and press **R** (or click *Şimdi eşitle*). Your 11 scenarios and the credit budget appear. After that, it refreshes every 5 minutes by itself.

## Step 5. Email alerts (to renar1studio@gmail.com)

Alerts (new lead, call booked, Make run failed, site down, Make credits running low) and the 08:30 morning email come from **alerts@renarstudio.com**. Cloudflare sends them for free. Cloudflare only sends to an address you have confirmed once:

1. Open dash.cloudflare.com and click **renarstudio.com**.
2. In the left menu, click **Email** → **Email Routing**.
3. Open the **Destination addresses** tab.
4. If **renar1studio@gmail.com** is listed as **Verified**, skip to step 7.
5. Otherwise click **Add destination address**, type `renar1studio@gmail.com`, click **Save**.
6. Open Gmail. Find the email from Cloudflare ("Verify your email address") and click **Verify email address**.
7. In Renar Control, open **Ayarlar** (Settings). In the **E-posta uyarıları** box, click **Deneme e-postası gönder** (Send test email).

**Check:** within a minute Gmail gets "Test alert" from Renar Control. If it is not in the inbox, look in **Spam** and click **Not spam** once.

To send alerts somewhere else later: Settings → E-posta uyarıları → type the new address → **Kaydet**. That address must also be verified (steps 2–6).

Telegram is no longer needed. If you ever add a `TELEGRAM_BOT_TOKEN` Secret, a Telegram box appears in Settings and alerts go to both.

---

## Step 6. Let Make and Cal.com knock on a side door

New leads and bookings come in through `control.renarstudio.com/hooks/…`. That side door must skip the email login, but every message must carry a signature made with a secret only you know. Messages without a valid signature are refused.

**6a. A side-door rule in Access**

1. Zero Trust → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. **Name:** `Renar Control webhooks`.
3. **Public hostname:** subdomain `control`, domain `renarstudio.com`, **path** `hooks/`.
4. Add a policy:
   - Name: `Webhooks`
   - Action: **Bypass**
   - Include → **Everyone**
5. Save.

**Check:** control.renarstudio.com still asks for your email. control.renarstudio.com/hooks/lead shows a short "not configured" or "bad signature" message instead of the login page.

**6b. Two secret passwords**

1. Make two long random passwords. Your browser's or password manager's "generate password" works, about 40 characters, letters and numbers only.
2. In Cloudflare → renar-control → Settings → Variables and Secrets, add two Secrets:
   - `WEBHOOK_SECRET`: the first password (Make uses it).
   - `CALCOM_WEBHOOK_SECRET`: the second password (Cal.com uses it).
3. Click **Deploy**. Keep both passwords open somewhere private for the next steps. Never paste them into a chat.

## Step 7. Cal.com bookings

1. In Cal.com, go to **Settings** → **Developer** → **Webhooks** → **New**.
2. **Subscriber URL:** `https://control.renarstudio.com/hooks/calcom`
3. **Event triggers:** tick only **Booking created**, **Booking rescheduled** and **Booking cancelled**.
4. **Secret:** paste the second password (the same one as `CALCOM_WEBHOOK_SECRET`).
5. Click **Ping test**, then **Create**.

**Check:** in Renar Control → **Ayarlar**, "Cal.com bookings" shows **Connected**.

## Step 8. Live leads from Make and the 08:30 email

You approved these Make changes on 7 Dec 2026. Claude has already made them:

- **Renar Demo:** at the end of each form route (real-estate demo, dental demo, contact form) there are 3 new modules. They read your key, build the lead, and send it, signed, to `control.renarstudio.com/hooks/lead`. They run **after** the website already got its answer, so the forms stay just as fast. If Renar Control is down, the error is ignored and the form still works.
- **The 08:30 morning email** is now sent by Renar Control itself, to the same address as alerts (Step 5). It uses no Make credits. The old Make scenario "Renar Control · Günlük özet" has been turned off. Change the language or turn it off in Settings → E-posta uyarıları.

The lead modules do nothing until you add the key below.

**8a. Put the first password into Make (one time)**

1. Open make.com. In the left menu, click **Data stores**.
2. Click **Renar · site guard**.
3. Click **+ Add** (top right).
4. **Key:** `renar_control` (exactly this).
5. **Değer:** paste the first password (the same as `WEBHOOK_SECRET` in Cloudflare). Leave **Sayı** empty.
6. Click **Save**.

**Check:** fill in the contact form on renarstudio.com with your own email. Within a minute the lead shows in Renar Control → **Adaylar**, and an alert email reaches your Gmail.

**8b. Test the morning email now (optional)**

1. In Renar Control, open **Ayarlar** (Settings).
2. In the **E-posta uyarıları** box, click **Şimdi gönder** (Send it now).

**Check:** an email "Bugün: …" arrives in your Gmail.

## Step 9. Website visitors (Cloudflare Web Analytics)

1. In Cloudflare, open **Analytics & Logs → Web Analytics**. Check that **renarstudio.com** is in the list. If not, click **Add a site**, type `renarstudio.com`, and choose the automatic setup.
2. Click your profile icon (top right) → **Profile** → **API Tokens** → **Create Token**.
3. Next to **Create Custom Token**, click **Get started**.
4. **Token name:** `Renar Control analytics`.
5. **Permissions:** choose **Account** → **Account Analytics** → **Read**.
6. **Account Resources:** Include → your account.
7. Click **Continue to summary**, then **Create Token**. Copy the token. Do not paste it in the chat.
8. In **Workers & Pages → renar-control → Settings → Variables and Secrets** (top section), click **Add**: Type **Secret**, name `CF_API_TOKEN`, paste the token, click **Deploy**.

**Check:** Renar Control → **Web sitesi** shows the visitors chart within 30 minutes. Click **Şimdi kontrol et** to load it right away.

## Step 10. Deploys (GitHub, read only)

1. On github.com, click your photo (top right) → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Name:** `Renar Control`. **Expiration:** 1 year.
3. **Repository access:** **Only select repositories** → `renar-studio` and `renar-control`.
4. **Permissions → Repository permissions:** **Contents: Read-only**, **Checks: Read-only**. (Metadata is added by itself.)
5. Click **Generate token** and copy it. Do not paste it in the chat.
6. Save it in Cloudflare like Step 9.8, with the name `GITHUB_TOKEN`.

**Check:** **Web sitesi → Yayınlar** lists your latest changes with **Yayında** or **Derleme başarısız** next to each.

## Step 11. Instagram

Your Instagram account must be a **Professional** account (Business or Creator) and **public**. It does not need a Facebook Page.

**11a. Check the account type (on your phone)**

1. Open Instagram → your profile → the menu (three lines, top right) → **Settings and activity** → **Account type and tools**.
2. If you see **Switch to professional account**, tap it and choose **Business**. If you see **Switch to personal account**, you are already Professional.

**11b. Make the Meta app and the token (on a computer)**

1. Go to developers.facebook.com and log in. Click **My Apps → Create App**.
2. **App name:** `Renar Control`. Click **Next**.
3. **Use case:** choose **Manage messaging & content on Instagram**. Click **Next** until **Create app**.
4. In the app's left menu, open **Instagram → API setup with Instagram business login** (older apps call it "API setup with Instagram login").
5. Under **Generate access tokens**, click **Add account** and log in with the Renar Studio Instagram account. Allow everything it asks.
6. Click **Generate token** next to the account. Copy the token. Do not paste it in the chat.
7. Save it in Cloudflare like Step 9.8, with the name `INSTAGRAM_TOKEN`.

The token lasts 60 days, but Renar Control renews it by itself every week. You only do this once, unless you change your Instagram password or remove the app.

**Check:** Renar Control → **İçerik** shows your followers and the reach of your last posts. Click **Instagram’ı yenile** to load it right away.

## Importing what is already in your Sheets

1. Open the sheet tab in Google Sheets: **Enquiries** in "Renar Studio — Client Enquiries", or **Leads** in "Renar Demo Leads".
2. Click **File → Download → Comma-separated values (.csv)**.
3. In Renar Control → **Adaylar**, click **CSV aktar** and choose the file.
4. It shows how many rows are new and how many are already there. Click **Aktar**.

You can run the import again anytime. Rows that are already in Renar Control are skipped.

## Step 12. hello@ emails in the Inbox

Renar Control keeps a copy of every email to hello@renarstudio.com and still sends each one on to your Gmail (the alerts address from Step 5), so nothing changes in Gmail.

1. Open dash.cloudflare.com and click **renarstudio.com**.
2. In the left menu, click **Email** → **Email Routing** → the **Routing rules** tab.
3. Find the rule for **hello@renarstudio.com** and click **Edit**. (No rule yet? Click **Create address** and type `hello`.)
4. **Action:** choose **Send to a Worker**. **Destination:** choose **renar-control**.
5. Click **Save**.

**Check:** send a short email to hello@renarstudio.com from your phone. Within a minute it is in Renar Control → **Gelen kutusu**, and in Gmail as before. Ayarlar → Bağlantılar shows "hello@ e-postaları" as **Bağlı**.

To undo: edit the same rule, set **Action** back to **Send to an email** → your Gmail, and click **Save**.
