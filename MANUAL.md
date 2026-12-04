# Pixel Art POS — Complete Manual

This manual covers everything:

- Part A — Running the project from source (developer)
- Part B — License system (Vercel + TiDB) and admin key management
- Part C — Installing the Server app (end user)
- Part D — Accessing the Client app and browser
- Part E — Building / releasing installers (developer)
- Part F — Troubleshooting and reference

---

## System overview

```
                    Internet
                       |
        +-------------------------------+
        |  License API (Vercel)         |
        |  https://poscl-ser-license-   |
        |  api-vercel.vercel.app/api    |
        |  Database: TiDB Cloud         |
        |  (licenses / activations /    |
        |   blacklist)                  |
        +---------------+---------------+
                        | HTTPS (validate / register)
                        |
        +---------------v---------------+
        |  SERVER PC (Windows + WAMP)    |
        |  - MySQL database pos_system   |
        |    (products, orders, users)   |
        |  - POS Server app :3000        |
        +---------------+---------------+
                        | LAN (WiFi / Ethernet)
        +---------------+----------------+
        |                                |
   Browser clients                 Electron client
   (phone/tablet/laptop)           (Pixel Art POS Client)
   http://SERVER_IP:3000
```

- The **license API** only answers "is this product key valid for this PC?".
- Your **shop data** (products, orders, users) stays in the **local MySQL** on the Server PC.
- These are two separate databases that can both be named `pos_system`.

Default URLs:

| Item | Value |
|------|-------|
| License API base | `https://poscl-ser-license-api-vercel.vercel.app/api` |
| POS server (local) | `http://localhost:3000` |
| POS server (network) | `http://SERVER_PC_IP:3000` |

Default logins (created automatically on first run):

| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `admin123` |
| Cashier | `cashier` | `cashier123` |

> Change the default passwords after first login in production.

---

# Part A — Running from source (developer)

## A1. Prerequisites

- Windows 10/11
- Node.js 18 or newer (`node -v`)
- WAMP (or any MySQL 8 server) running on the Server PC

## A2. Install dependencies

```powershell
cd F:\Dev\posapp
npm install
cd frontend
npm install
cd ..
```

## A3. Configure the backend

Edit `F:\Dev\posapp\backend\.env`:

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=pos_system

PRODUCT_KEY=
LICENSE_API_URL=https://poscl-ser-license-api-vercel.vercel.app/api

JWT_SECRET=dev-secret-key-pixel-art-pos-2024
JWT_EXPIRES_IN=24h
PORT=3000
SKIP_LICENSE=false
```

- `DB_*` must match your local MySQL.
- `LICENSE_API_URL` points to the Vercel license API.
- `SKIP_LICENSE=true` disables the license check (development only).

## A4. Database and default users

You normally do **not** need to create the database manually. On first start
the backend auto-creates `pos_system`, runs `backend\schema.sql`, and inserts
the default users `admin/admin123` and `cashier/cashier123`.

MySQL must be running and `DB_USER` must have permission to create databases.

To create/seed manually instead:

```powershell
cd F:\Dev\posapp
npm run seed
```

## A5. Run the server

```powershell
cd F:\Dev\posapp
npm run server
```

You will see:

```
  Local:    http://localhost:3000
  Network:  http://192.168.x.x:3000
```

Open `http://localhost:3000` in a browser.

Development mode without a license (skip validation):

```powershell
npm run dev:server
```

## A6. Run the frontend in dev mode (hot reload)

```powershell
cd F:\Dev\posapp\frontend
npm run dev
```

Vite runs on http://localhost:5173 and proxies `/api` to `http://localhost:3000`.

---

# Part B — License system and admin key management

## B0. Key management — where keys live, local vs web

Product keys are stored **online** in the license database (TiDB Cloud) behind
the Vercel API. They are **not** stored in the POS app and **not** in the shop's
local MySQL. So creating/listing/deactivating keys needs an Internet
connection, but it does **not** need the POS app or local MySQL to be running.

There are two ways to manage keys. Both do the same thing and use the same
`ADMIN_SECRET`:

| | Local (command line) | Web (browser) |
|---|---|---|
| Where | Developer PC with the project + Node.js | Any device with a browser |
| Open | `node admin.js ...` in `F:\Dev\posapp` | `https://poscl-ser-license-api-vercel.vercel.app/admin` |
| Needs project files | Yes | No |
| Needs Node.js | Yes | No |
| Needs admin secret | Built in (`posadmin2024`) | Type it on the page |
| Best for | Developer, bulk work, scripting | Quick checks from any PC or phone |

> The **installed POS app on the customer PC cannot create or manage keys.**
> It only stores its own key and asks the online API to validate it. Key
> creation is always done by the developer through one of the two methods above.

Default admin secret: `posadmin2024` (set `ADMIN_SECRET` in Vercel to change it).

## B1. How the license flow works

1. The app is shipped with no product key.
2. On first run it shows an **activation window** and asks for a product key.
3. The key is validated/registered against the Vercel API and saved to:
   ```
   C:\Users\<user>\AppData\Roaming\Pixel Art POS Server\license.key
   ```
4. On every later start, the app calls `onlineValidate()` against the Vercel API.
5. If the key is **invalid** or the API is **unreachable**, the app exits
   before opening a window (this is why "nothing opens" happens). A
   **deactivated** key starts in limited mode with a warning.

A product key is bound to the **MAC address** of the Server PC on first use.
One key = one Server PC.

## B2. License API project (Vercel + TiDB)

Source: `F:\Dev\posapp\license-api-vercel`

Environment variables set in Vercel (Project -> Settings -> Environment Variables):

| Name | Example |
|------|---------|
| `TIDB_HOST` | `gateway01.ap-northeast-1.prod.aws.tidbcloud.com` |
| `TIDB_PORT` | `4000` |
| `TIDB_USER` | `xxxxxxxx.root` |
| `TIDB_PASSWORD` | your TiDB password |
| `TIDB_DB` | `pos_system` |
| `ADMIN_SECRET` | `posadmin2024` (change in production) |

TiDB setup (only needed when creating a new license backend):

1. Create a free Serverless cluster at https://tidbcloud.com.
2. SQL Editor: `CREATE DATABASE IF NOT EXISTS pos_system;`
3. Network Access / IP Access List: allow `0.0.0.0/0` (Vercel uses dynamic IPs).
4. Copy Host / Port / User / Password.
5. Deploy `license-api-vercel` to Vercel with the env vars above.
6. Open `https://YOUR-APP.vercel.app/api/setup.php` once to create the tables.

## B3. Web admin dashboard (browser)

You can manage keys without the command line by opening the admin page in a browser:

```
https://poscl-ser-license-api-vercel.vercel.app/admin
```

1. Enter the admin secret (`posadmin2024`, or your changed `ADMIN_SECRET`).
2. From the dashboard you can:
   - Generate a new product key (enter a company name, click Generate key)
   - View tabs: Licenses, Activations, Blacklist
   - Deactivate, Reactivate, Cleanup, or Delete a key with the row buttons
3. The secret is stored only in the current browser tab (session storage) and
   sent over HTTPS. The page is public, but nothing works without the secret.

## B4. Admin commands (CLI — recommended)

All admin work is done with `admin.js` from the project root.
The default API URL and secret are built in:

- API: `https://poscl-ser-license-api-vercel.vercel.app/api`
- Secret: `posadmin2024`

> You can override them with environment variables before running:
> ```powershell
> $env:LICENSE_API_URL="https://YOUR-APP.vercel.app/api"
> $env:ADMIN_SECRET="posadmin2024"
> ```

### Generate a new product key

```powershell
cd F:\Dev\posapp
node admin.js create "Company Name"
```

Output:

```
  Product Key: POS-XXXX-XXXX
  Company:     Company Name
```

Give this key to the customer. The app binds it to their PC on first activation.

### View the key list (licenses + activations + blacklist)

```powershell
node admin.js list
```

Shows every key, status (`active` / `used` / `deactivated`), which MAC it is
bound to, and any blacklisted MACs.

### Deactivate a key

Stops the app on the customer's PC at next start (their MAC is blacklisted).

```powershell
node admin.js deactivate POS-XXXX-XXXX
```

### Reactivate a deactivated key

```powershell
node admin.js reactivate POS-XXXX-XXXX
```

### Clean up duplicate activations (keep the first, remove the rest)

Useful when a key got bound to several MACs by mistake.

```powershell
node admin.js cleanup POS-XXXX-XXXX
```

### Permanently delete a key and all its data

```powershell
node admin.js delete POS-XXXX-XXXX
```

This removes the key from `licenses`, its `activations`, and `blacklist` entries.

### Show command help

```powershell
node admin.js
```

## B5. Admin commands using raw HTTP (curl)

If you prefer calling the API directly (PowerShell uses `curl.exe`):

Create key:
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/admin/create-key.php" `
  -H "Content-Type: application/json" `
  -d '{\"company\":\"Shop Name\",\"secret\":\"posadmin2024\"}'
```

List keys:
```powershell
curl.exe "https://poscl-ser-license-api-vercel.vercel.app/api/admin/list.php?secret=posadmin2024"
```

Deactivate key:
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/admin/deactivate.php" `
  -H "Content-Type: application/json" `
  -d '{\"key\":\"POS-XXXX-XXXX\",\"secret\":\"posadmin2024\"}'
```

Reactivate key:
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/admin/reactivate.php" `
  -H "Content-Type: application/json" `
  -d '{\"key\":\"POS-XXXX-XXXX\",\"secret\":\"posadmin2024\"}'
```

Cleanup duplicates:
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/admin/cleanup.php" `
  -H "Content-Type: application/json" `
  -d '{\"key\":\"POS-XXXX-XXXX\",\"secret\":\"posadmin2024\"}'
```

Delete key:
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/admin/delete.php" `
  -H "Content-Type: application/json" `
  -d '{\"key\":\"POS-XXXX-XXXX\",\"secret\":\"posadmin2024\"}'
```

Test a key (validate):
```powershell
curl.exe -X POST "https://poscl-ser-license-api-vercel.vercel.app/api/validate.php" `
  -H "Content-Type: application/json" `
  -d '{\"key\":\"POS-XXXX-XXXX\",\"mac\":\"11:22:33:44:55:66\"}'
```

> Warning: `validate.php` auto-binds the key to the supplied MAC when the key
> status is `active`. Do not test a real customer key with a fake MAC.

## B6. All license API endpoints

Base URL: `https://poscl-ser-license-api-vercel.vercel.app/api`

| Method | Endpoint | Purpose | Secret |
|--------|----------|---------|--------|
| POST | `/validate.php` | Validate key + MAC (app startup) | no |
| POST | `/register.php` | Register key + MAC (activation) | no |
| POST | `/deactivate.php` | Deactivate by key or MAC | yes |
| GET | `/setup.php` | Create tables (one time) | no |
| POST | `/admin/create-key.php` | Create a product key | yes |
| GET | `/admin/list.php` | List keys/activations/blacklist | yes |
| POST | `/admin/deactivate.php` | Deactivate a key | yes |
| POST | `/admin/reactivate.php` | Reactivate a key | yes |
| POST | `/admin/delete.php` | Delete a key + data | yes |
| POST | `/admin/cleanup.php` | Remove duplicate activations | yes |

## B7. Legacy scripts (kept for reference)

- `license-api\admin\generate-key.js` and `deactivate-key.js` — early admin
  tools. They now default to the Vercel URL but `admin.js` (Part B4) is the
  recommended replacement.
- `generate-license.js <MAC>` — offline key generator based on MAC only.
  This is **not** used by the online validation flow; the real keys come from
  the server (`admin.js create`).
- `deactivate-license.js` — operates on the **local** MySQL `license_blacklist`
  table (legacy local mode), not the Vercel API.

---

# Part C — Installing the Server app (end user)

## C0. What you need on the target PC (quick answer)

To install the POS **Server** on another Windows PC you need:

| Requirement | Needed? | Notes |
|---|---|---|
| `Pixel Art POS Server Setup 2.0.0.exe` | Yes | The only file needed to install the app |
| Windows 10/11 PC | Yes | 64-bit recommended |
| MySQL server running on that PC | Yes | **Not included** in the installer. Install WAMP or MySQL 8 as a Windows service. The app auto-creates the `pos_system` database on first start |
| Internet connection | Yes | Needed for license validation on first activation and on each start |
| A valid product key | Yes | One key per PC. Create it with `admin.js` (local) or the `/admin` web page, then give it to the customer |
| Node.js | No | Not needed on the customer PC; the installer bundles what the app needs |
| License API / TiDB | No install | Already hosted on Vercel; the app just calls the URL in its config |
| Firewall port 3000 open | Only if clients connect | Needed when phones/other PCs use this server |

**Short answer:** the app itself installs from the single `.exe`, but the PC
must already have a **MySQL server running**, an **Internet connection**, and a
**valid product key**. Node.js is **not** required.

> The installer does **not** bundle MySQL. If MySQL/WAMP is not running, the
> app exits with "MySQL Connection Failed".

## C1. Prerequisites on the Server PC

1. Install **WAMP** (or any MySQL 8): https://www.wampserver.com
2. Start WAMP until the tray icon is green (MySQL running).
3. No manual database needed — on first start the app auto-creates the
   `pos_system` database, tables, and default users. (You may create it
   manually in phpMyAdmin: http://localhost/phpmyadmin)

> The POS server app connects to MySQL at `localhost:3306`, user `root`,
> empty password, database `pos_system` by default.

## C2. Install the app

Run the installer:

```
F:\Dev\posapp\dist\Pixel Art POS Server Setup 2.0.0.exe
```

(or copy it to the Server PC first). Choose the install folder and finish.

## C3. First run and activation

Start the app from the Start Menu: **Pixel Art POS Server**.

- If no license is saved, an **activation window** appears.
- Enter the product key your developer gave you (e.g. `POS-XXXX-XXXX`).
- The key is validated online and saved, then the server starts.
- The window then opens at `http://localhost:3000`.

The saved key is stored at:

```
C:\Users\<user>\AppData\Roaming\Pixel Art POS Server\license.key
```

## C4. App configuration (writable config)

The installed app reads its config from:

```
C:\Users\<user>\AppData\Roaming\Pixel Art POS Server\config.env
```

Example:

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=pos_system

PRODUCT_KEY=
LICENSE_API_URL=https://poscl-ser-license-api-vercel.vercel.app/api

JWT_SECRET=dev-secret-key-pixel-art-pos-2024
JWT_EXPIRES_IN=24h
PORT=3000
SKIP_LICENSE=false
```

Change `DB_PASSWORD` or `PORT` here if needed, then restart the app.

## C5. Every-day use

1. Start WAMP (MySQL must be running).
2. Start **Pixel Art POS Server** from the Start Menu.
3. Access locally: http://localhost:3000
4. Leave it running so client devices can connect.

## C6. Allow other devices (firewall)

Windows may block port 3000. Allow it:

1. Windows Defender Firewall -> Advanced settings
2. Inbound Rules -> New Rule -> Port -> TCP
3. Specific local ports: `3000` -> Allow -> all profiles
4. Name: `Pixel Art POS`

---

# Part D — Accessing the Client

## D1. From a web browser (simplest, no install)

On any phone, tablet, or laptop on the same network:

1. Find the Server PC IP:
   ```powershell
   ipconfig
   ```
   Look for `IPv4 Address` under WiFi/Ethernet, e.g. `192.168.1.100`.

2. Open in a browser:
   ```
   http://192.168.1.100:3000
   ```
3. Log in:
   - Admin: `admin` / `admin123`
   - Cashier: `cashier` / `cashier123`

## D2. From the Electron Client app (installed PC)

Install the client:

```
F:\Dev\posapp\dist-client\Pixel Art POS Client Setup 2.0.0.exe
```

(The same installer is also copied to `F:\Dev\posapp\client dist\`.)

The client needs the server address. There are three ways to give it:

### Option 1 — `--server` flag

```powershell
"C:\Program Files\Pixel Art POS Client\Pixel Art POS Client.exe" --server http://192.168.1.100:3000
```

### Option 2 — shortcut

1. Right-click the client shortcut -> Properties -> Target.
2. Append the flag:
   ```
   "C:\Program Files\Pixel Art POS Client\Pixel Art POS Client.exe" --server http://192.168.1.100:3000
   ```

### Option 3 — launch-client.bat

Edit `launch-client.bat` and set the server URL, then double-click it:

```bat
set SERVER_URL=http://192.168.1.100:3000
start "" "%~dp0Pixel Art POS Client.exe" --server %SERVER_URL%
```

The client remembers the last server URL, so you only set it once.

> If no URL is provided, the client shows a message box:
> "Launch with the --server flag: ... --server http://SERVER_IP:3000"

---

# Part E — Building and releasing (developer)

## E1. Build the Server installer

```powershell
cd F:\Dev\posapp
npm run build
```

This builds the frontend (`frontend\dist`) and the Windows installer.
Output:

```
F:\Dev\posapp\dist\Pixel Art POS Server Setup 2.0.0.exe
```

## E2. Build the Client installer

```powershell
cd F:\Dev\posapp\client-app
npm install
npm run build
```

Output:

```
F:\Dev\posapp\dist-client\Pixel Art POS Client Setup 2.0.0.exe
```

Copy the new client installer into the tracked folder if you keep one there:

```powershell
Copy-Item "F:\Dev\posapp\dist-client\Pixel Art POS Client Setup 2.0.0.exe" `
  "F:\Dev\posapp\client dist\Pixel Art POS Client Setup 2.0.0.exe" -Force
```

## E3. Change the license API URL in the build

The URL is baked into the app from `backend\.env`. Before building:

1. Edit `F:\Dev\posapp\backend\.env` -> `LICENSE_API_URL=...`
2. Optionally update defaults in `backend\services\license.js`.
3. Run `npm run build` again.

> For existing installations, changing the URL only needs editing
> `%APPDATA%\Pixel Art POS Server\config.env`, no reinstall required.

## E4. Deploy the license API (Vercel)

See `license-api-vercel\README.md`. Quick version:

```powershell
cd F:\Dev\posapp\license-api-vercel
vercel --prod
```

Or push to GitHub and import the repo in Vercel (Root Directory =
`license-api-vercel`, Framework = Other, add the `TIDB_*` + `ADMIN_SECRET`
env vars).

---

# Part F — Troubleshooting and reference

## F1. The server app "does not open"

The app exits silently when **license validation fails** or **MySQL is down**.
Check in this order:

1. **License API reachable?**
   ```powershell
   curl.exe "https://poscl-ser-license-api-vercel.vercel.app/api/admin/list.php?secret=posadmin2024"
   ```
   - If this errors, the Vercel deployment/env vars are broken.
2. **Key exists and is not deactivated?**
   ```powershell
   node admin.js list
   ```
3. **MySQL running?** WAMP tray icon green; port 3306 listening.
4. **Config correct?** Check `%APPDATA%\Pixel Art POS Server\config.env`
   (`LICENSE_API_URL`, `DB_*`).
5. **Temporary bypass (dev only):** set `SKIP_LICENSE=true` in `config.env`.

## F2. License API errors

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Invalid product key` | key not in TiDB | create it with `admin.js create` |
| `Not authorized` | key bound to another MAC | `admin.js cleanup KEY` or `reactivate` |
| `License has been deactivated` | MAC is blacklisted | `admin.js reactivate KEY` |
| `Database connection failed` | wrong `TIDB_*` or DB missing | fix env vars, run `/api/setup.php` |
| timeout / refused | TiDB IP allowlist | add `0.0.0.0/0` in Network Access |
| `404` on `/api/setup.php` | Vercel Root Directory wrong | set Root Directory = `license-api-vercel`, redeploy |

## F3. Blank page in browser

- Use `http://` not `https://`.
- Ensure the frontend is built (`frontend\dist\index.html` exists), then rebuild.

## F4. Database / seed errors

- MySQL not running, or `backend\.env` DB settings are wrong.
- The app normally auto-creates `pos_system` on first start. If it cannot
  (for example the DB user has no CREATE permission), create the database
  manually and run `npm run seed`.

## F5. Environment variable reference

Backend (`backend\.env` / installed `config.env`):

| Variable | Default | Meaning |
|----------|---------|---------|
| `DB_HOST` | `localhost` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` | `root` | MySQL user |
| `DB_PASSWORD` | empty | MySQL password |
| `DB_NAME` | `pos_system` | MySQL database |
| `PRODUCT_KEY` | empty | Pre-baked key (optional) |
| `LICENSE_API_URL` | Vercel URL | License API base |
| `JWT_SECRET` | dev string | Change in production |
| `JWT_EXPIRES_IN` | `24h` | Token lifetime |
| `PORT` | `3000` | Server port |
| `SKIP_LICENSE` | `false` | `true` = skip license (dev only) |

License API (Vercel):

| Variable | Meaning |
|----------|---------|
| `TIDB_HOST` | TiDB Cloud host |
| `TIDB_PORT` | `4000` |
| `TIDB_USER` | `xxxx.root` |
| `TIDB_PASSWORD` | TiDB password |
| `TIDB_DB` | `pos_system` |
| `ADMIN_SECRET` | admin API secret (default `posadmin2024`) |

## F6. Important files

| Path | Purpose |
|------|---------|
| `F:\Dev\posapp\backend\server.js` | POS backend + static frontend |
| `F:\Dev\posapp\electron-main.js` | Server desktop app entry |
| `F:\Dev\posapp\admin.js` | License admin CLI |
| `F:\Dev\posapp\backend\.env` | Backend config (baked into builds) |
| `%APPDATA%\Pixel Art POS Server\config.env` | Installed app config |
| `%APPDATA%\Pixel Art POS Server\license.key` | Saved product key |
| `F:\Dev\posapp\dist\` | Built Server installer |
| `F:\Dev\posapp\dist-client\` | Built Client installer |
| `F:\Dev\posapp\license-api-vercel\` | Vercel license API source |

---

## Security notes

- Change the default `ADMIN_SECRET` (`posadmin2024`) before going live.
- Change default app logins (`admin123` / `cashier123`) after first login.
- Do not share `TIDB_PASSWORD`; rotate it if exposed.
- Use HTTPS for `LICENSE_API_URL` (Vercel provides it automatically).
