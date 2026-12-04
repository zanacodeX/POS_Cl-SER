# Pixel Art POS — License API on Vercel + TiDB Cloud

This is a serverless (Node.js) port of the PHP `license-api` folder.
It keeps the **exact endpoints** the POS app already calls:

| Method | Path | Used by |
|--------|------|---------|
| POST | `/api/validate.php` | App startup (license check) |
| POST | `/api/register.php` | App activation |
| POST | `/api/deactivate.php` | Admin (secret) |
| GET  | `/api/setup.php` | One-time table creation |
| POST | `/api/admin/create-key.php` | Create a product key |
| GET  | `/api/admin/list.php?secret=...` | List keys |
| POST | `/api/admin/deactivate.php` | Admin deactivate |
| POST | `/api/admin/reactivate.php` | Admin reactivate |
| POST | `/api/admin/delete.php` | Admin delete |
| POST | `/api/admin/cleanup.php` | Admin cleanup |

The admin secret defaults to `posadmin2024` (override with `ADMIN_SECRET`).

---

## Web admin dashboard (no command line)

After deploying, open:

```
https://YOUR-APP.vercel.app/admin
```

Enter the admin secret (`posadmin2024`). From the browser you can:

- Generate a new product key
- View licenses, activations, and blacklist
- Deactivate / reactivate / cleanup / delete a key

The secret is kept only in the browser tab's session storage and sent over HTTPS.
The page itself is public, but no action works without the correct secret.

---

## 1. Create the TiDB Cloud database

1. Go to https://tidbcloud.com and sign up / log in.
2. **Create Cluster** → choose **Serverless** (free) → pick the region closest to you → Create.
3. Wait until the cluster status is **Active**.
4. Open the cluster → **SQL Editor** and run:

   ```sql
   CREATE DATABASE IF NOT EXISTS pos_system;
   ```

5. Click **Connect** (top right) → choose **Node.js** (or "General") and copy these values:
   - **Host** e.g. `gateway01.us-east-1.prod.aws.tidbcloud.com`
   - **Port** `4000`
   - **User** e.g. `3AbC123.root`
   - **Password** (click *Create password* if needed)
   - **Database** `pos_system`

6. **Allow Vercel's IPs.** Vercel functions use dynamic IP addresses, so you
   must allow all IPs:
   - Open the cluster → **Network Access** (a.k.a. *IP Access List* / *Firewall*).
   - Add an entry `0.0.0.0/0` (allow all), or use the **Allow all** option.
   - Without this, Vercel gets `connection refused` / timeout.

> Keep these 5 values — they become Vercel environment variables.
> TiDB Cloud Serverless requires TLS; this project enables it automatically.

---

## 2. Deploy to Vercel

### Option A — Vercel CLI (fastest)

```cmd
cd F:\Dev\posapp\license-api-vercel
npm install -g vercel
vercel login
vercel
```

When asked:
- Set up and deploy? **Y**
- Which scope? your account
- Link to existing project? **N**
- Project name? `pos-license-api` (or any)
- In which directory is your code? **./** (press Enter)
- Want to modify settings? **N**

Then add the environment variables (replace with your TiDB values):

```cmd
vercel env add TIDB_HOST production
vercel env add TIDB_PORT production
vercel env add TIDB_USER production
vercel env add TIDB_PASSWORD production
vercel env add TIDB_DB production
vercel env add ADMIN_SECRET production
```

Deploy to production:

```cmd
vercel --prod
```

Vercel prints your URL, e.g. `https://pos-license-api.vercel.app`.

> If you also want them for Preview/Development, repeat without `production`.
> `TIDB_PORT` = `4000`, `TIDB_DB` = `pos_system`, `ADMIN_SECRET` = `posadmin2024`.

### Option B — GitHub + Vercel Dashboard

1. Push this `license-api-vercel` folder to a GitHub repo.
2. In Vercel → **Add New → Project** → import the repo.
3. **Root Directory** = the folder containing `vercel.json` (if it's a subfolder, select it).
4. Framework Preset = **Other**. Build/Output settings: leave empty.
5. Add Environment Variables (same 6 as above).
6. **Deploy**.

---

## 3. Create the tables

Open in a browser (replace with your URL):

```
https://YOUR-APP.vercel.app/api/setup.php
```

You should see:

```json
{"ok":true,"message":"License tables are ready","database":"pos_system"}
```

If you get a DB error, re-check the 5 `TIDB_*` env vars and redeploy.

---

## 4. Add product keys

### Your existing key
Your installed app already has license `POS-ABA5-BB51`. Register it in TiDB
(SQL Editor) as **active** so the first startup auto-binds this PC's MAC:

```sql
INSERT INTO licenses (product_key, company_name, status)
VALUES ('POS-ABA5-BB51', 'My Shop', 'active');
```

### Or create a fresh key via the admin API

```cmd
curl -X POST https://YOUR-APP.vercel.app/api/admin/create-key.php ^
  -H "Content-Type: application/json" ^
  -d "{\"company\":\"My Shop\",\"secret\":\"posadmin2024\"}"
```

Response contains `"product_key": "POS-XXXX-XXXX"`.

You can also reuse the repo's helper:

```cmd
set LICENSE_API_URL=https://YOUR-APP.vercel.app/api
set ADMIN_SECRET=posadmin2024
node F:\Dev\posapp\license-api\admin\generate-key.js "My Shop"
```

---

## 5. Point the installed POS app at Vercel

The installed app reads config from a **writable** file (no rebuild needed):

```
C:\Users\<you>\AppData\Roaming\Pixel Art POS Server\config.env
```

Change this line:

```env
LICENSE_API_URL=https://YOUR-APP.vercel.app/api
```

Keep everything else. Then fully close the POS app and start it again.
(If it doesn't open at all yet, also see the note below.)

---

## 6. Verify

```cmd
curl -X POST https://YOUR-APP.vercel.app/api/validate.php ^
  -H "Content-Type: application/json" ^
  -d "{\"key\":\"POS-ABA5-BB51\",\"mac\":\"11:22:33:44:55:66\"}"
```

Expected first run: `{"valid":true,"message":"Activated on first use"}`,
later runs: `{"valid":true,"message":"OK"}`.

---

## Environment variables reference

| Name | Required | Example | Notes |
|------|----------|---------|-------|
| `TIDB_HOST` | yes | `gateway01.us-east-1.prod.aws.tidbcloud.com` | from TiDB Connect |
| `TIDB_PORT` | yes | `4000` | TiDB default |
| `TIDB_USER` | yes | `3AbC123.root` | from TiDB Connect |
| `TIDB_PASSWORD` | yes | `********` | TiDB password |
| `TIDB_DB` | yes | `pos_system` | DB you created |
| `ADMIN_SECRET` | no | `posadmin2024` | admin API secret |
| `TIDB_TLS` | no | `true` | set `false` only for local testing |
| `TIDB_CONNECTION_LIMIT` | no | `2` | keep low on serverless |

---

## Troubleshooting

- **`Database connection failed` / 500 on setup** → wrong `TIDB_*` vars, or the
  database `pos_system` was not created, or cluster still initializing.
- **`Invalid product key`** → the key is not in the `licenses` table.
- **`Not authorized`** → key exists but status is `used` for a different MAC.
  Use `admin/cleanup.php` or set status back to `active`.
- **App still won't open** → the license server is now reachable, but the POS
  app also needs MySQL (`pos_system`) running locally; that part is separate
  from this license API.

> Security: change `ADMIN_SECRET` from the default before going live.
