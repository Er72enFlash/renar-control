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

## Step 3. Tell the app who you are (3 Secrets)

Go to **Workers & Pages → renar-control → Settings → Variables and Secrets** (the top section). For each line below, click **Add**, set **Type = Secret**, type the name exactly, paste the value, then click **Deploy**.

| Name | Value |
|---|---|
| `ACCESS_TEAM_DOMAIN` | the domain from step 2.9, e.g. `something.cloudflareaccess.com` |
| `ACCESS_AUD` | the AUD tag from step 2.8 |
| `OWNER_EMAIL` | your email, the same one as in step 2.6 |

**Check:** control.renarstudio.com opens the **Bugün** (Today) page. Your email is shown at the bottom left.

## Step 4. Connect Make

1. Open make.com and sign in.
2. Click your avatar (bottom left) → **Profile** → the **API access** tab.
3. Click **Add token**. Label: `Renar Control`.
4. Tick these scopes only: `organizations:read`, `scenarios:read`, `scenarios:write`.
5. Click **Save**. Copy the token. Make shows it only once.
6. In Cloudflare → renar-control → Settings → Variables and Secrets, add a Secret named `MAKE_API_TOKEN` with that token. Click **Deploy**.

**Check:** in Renar Control, open **Otomasyonlar** (Automations) and press **R** (or click *Şimdi eşitle*). Your 11 scenarios and the credit budget appear. After that, it refreshes every 5 minutes by itself.

## Step 5. Telegram alerts

1. In Telegram, search for **@BotFather** and open it.
2. Send `/newbot`.
3. Name: `Renar Control`. Username: anything that ends in `bot`, for example `renar_control_bot`.
4. BotFather replies with a token. Copy it.
5. In Cloudflare, add a Secret named `TELEGRAM_BOT_TOKEN` with that token. Click **Deploy**.
6. Back in Telegram, open your new bot and press **Start**.
7. In Renar Control, open **Ayarlar** (Settings). Click **Sohbetimi bul** (Find my chat), then **Deneme uyarısı gönder** (Send test alert).

**Check:** your phone gets a message: "Renar Control — Test alert."

---

### Coming on Wednesday

- An Access "bypass" rule for `/hooks/*`, so Make and Cal.com can send leads in.
- Two more Secrets: `WEBHOOK_SECRET` and `CALCOM_WEBHOOK_SECRET`.

You'll get exact clicks for these when they are needed.
