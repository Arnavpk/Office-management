# Office Management System

A small internal tool for managing **office inventory**, **company assets** and **boardroom bookings** in one place.

- **Stack:** Next.js 16 (App Router, JavaScript) · Tailwind CSS 4 · shadcn/ui · Lucide · Prisma 7 · PostgreSQL
- **Roles:** Super Admin (Avinash) and Employee. Every permission is enforced on the server, not just hidden in the UI.

---

## 1. Requirements

- Node.js **20.19+** (22 LTS recommended)
- PostgreSQL **13+** (hosted: AWS RDS, Supabase, Neon, Aiven, DigitalOcean, Azure …)

## 2. Setup

```bash
# 1. Install
npm install

# 2. Configure environment
cp .env.example .env
#    DATABASE_URL = postgresql://USERNAME:PASSWORD@ENDPOINT:5432/DATABASE?sslmode=require
#    (URL-encode special characters in the password: @ → %40, # → %23, / → %2F, : → %3A)
#    Generate SESSION_SECRET and SETUP_TOKEN with:
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 3. Check the connection (prints the exact reason if it fails)
npm run db:check

# 4. Create the tables and seed categories + the boardroom
npx prisma migrate dev --name init     # creates prisma/migrations — commit it
# production / CI:  npx prisma migrate deploy
# no shadow-database rights? use:  npx prisma db push
npm run db:seed

# 5. Run
npm run dev            # http://localhost:3000
```

**Connection poolers (Supabase pooler, Neon pooled endpoint, PgBouncer):** use the pooled URL as `DATABASE_URL` for the app and set `DIRECT_URL` to the direct (non-pooled) URL — migrations use `DIRECT_URL`.

## 3. First-time setup (Super Admin)

1. Open **`/setup`**.
2. Enter Avinash's email and a strong password, plus the **`SETUP_TOKEN`** from `.env`.
3. Optionally tick **Load sample inventory and assets** to get realistic example data.

There is no hardcoded password. The setup page only works while no Super Admin exists, requires the server-side token, and switches itself off once the account is created. After that, remove or change `SETUP_TOKEN`.

**Locked out?** On the server run `npm run admin:reset-password`. It asks for a new password (input hidden) and signs the admin out everywhere.

## 4. Day-to-day workflow

| Who | Where | What |
|---|---|---|
| Admin | Employees | Add employees (name, email, password), reset passwords, deactivate leavers |
| Admin | Inventory | Add items, Stock In / Stock Out (with reason), archive items, view per-item history |
| Employee | Inventory | Pick category → item → quantity → **Submit Usage** (stock deducts automatically) |
| Admin | Assets | Register assets, assign / return them, update condition, track full history |
| Employee | My Assets | See assets currently and previously assigned to them |
| Employee | Boardroom Booking | Pick a date and a free slot, enter title and attendees → request |
| Admin | Boardroom | Approve / reject requests, calendar view, block time, cancel or reschedule, set opening hours |
| Admin | Reports | 10 reports with date filters, search and CSV export |

## 5. Business rules (all enforced on the server)

**Inventory**
- Stock is changed only through Stock In, Stock Out or Usage, never edited directly. Each change writes a transaction row with the resulting balance.
- Deductions run in a database transaction with a conditional update (`quantity >= requested`), so stock can't go negative even when several people submit at the same moment.
- Whole numbers only for Pieces, Packets, Boxes and similar units. Kg and Litres allow up to 2 decimals.
- **Low Stock** when quantity ≤ minimum level; **Out of Stock** at zero. Admins get a notification only when an item *crosses* into either state, so they aren't spammed.
- Deleting an item archives it. Usage history is never deleted.

**Assets**
- Fixed Furniture and Lights are tracked by **location** and can't be assigned to people.
- Assigning is atomic: an asset can only be assigned while Available.
- A return in Good condition makes the asset Available. A return as Damaged or Under Maintenance moves it to Under Maintenance.
- Every change is recorded in the asset's history; condition and status changes feed the maintenance report.

**Boardroom**
- Employees can only request free slots within opening hours, on working days, in the future, up to 90 days ahead, and within room capacity.
- Several pending requests may compete for the same time. When one is approved, the overlapping ones are rejected automatically and the employees are notified.
- Approvals, blocks and reschedules lock the boardroom row (`SELECT … FOR UPDATE`) and run at READ COMMITTED, so two admins approving overlapping requests at the same instant can never both succeed.
- Only the admin can cancel or change approved bookings. Employees can withdraw their own *pending* requests.

## 6. Security

- Passwords are hashed with bcrypt (cost 12). Sessions are signed JWTs in an httpOnly, SameSite=Lax cookie.
- Each request re-checks the user in the database, so deactivation, password resets and role changes take effect immediately.
- Every server action goes through `protectedAction()` (`src/lib/action.js`), which checks the session and role before running. Admin pages call `requireAdmin()`. API routes return 401/403.
- Employees can only ever read their own usage, assets, requests and notifications (queries are scoped to the session user).
- All forms are validated with Zod on the server. Login attempts are rate-limited per email and IP.
- CSV exports neutralise spreadsheet formula injection.

**HTTPS note:** in production, session cookies are marked `Secure` and need HTTPS. If you run it on a plain-HTTP office LAN, set `INSECURE_COOKIES="true"` in `.env`, but HTTPS is strongly recommended.

## 7. Project structure

```
prisma/
  schema.prisma          # 10 core entities + AssetEvent (asset history) + Boardroom (availability)
  seed.mjs               # categories + boardroom (no users)
scripts/
  reset-admin-password.mjs
src/
  proxy.js               # redirects signed-out users to /login
  actions/               # server actions: auth, inventory, assets, boardroom, employees, notifications
  lib/                   # prisma, session/auth, validation, dates (time zone), reports, boardroom rules
  app/
    login/, setup/
    (app)/               # signed-in area with role-based sidebar
      dashboard/ inventory/ assets/ my-assets/ boardroom/ boardroom/book/
      my-requests/ employees/ reports/ settings/ account/ notifications/
    api/notifications, api/reports/export
  components/
    ui/                  # shadcn/ui components
    common/ layout/ inventory/ assets/ boardroom/ employees/ settings/
```

## 8. Deploying to Vercel

1. The database must be reachable from the internet. If your provider has an IP allow-list, allow `0.0.0.0/0` (Vercel's IPs change) — rely on a strong password + TLS — or use Vercel Static IPs on paid plans.
2. In Vercel → Project → Settings → Environment Variables set `DATABASE_URL` (with `?sslmode=require`), `SESSION_SECRET`, `SETUP_TOKEN`, `NEXT_PUBLIC_APP_TIMEZONE`, and `DIRECT_URL` if you use a pooler. Redeploy after changing variables.
3. Test the exact production URL from your machine first:
   ```bash
   DATABASE_URL="postgresql://user:pass@endpoint:5432/db?sslmode=require" npm run db:check
   ```
4. Create tables on the production DB from your machine: `npx prisma migrate deploy` (or `npx prisma db push`), then `npm run db:seed`.
5. Set the Vercel function region close to the database (Project → Settings → Functions).

## 9. Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (`?sslmode=require` for hosted databases; `?schema=name` for a non-public schema) |
| `DIRECT_URL` | Optional direct (non-pooled) URL used by Prisma migrations |
| `SESSION_SECRET` | ≥ 32 random characters, used to sign sessions |
| `SETUP_TOKEN` | One-time token for `/setup` (≥ 12 characters) |
| `NEXT_PUBLIC_APP_TIMEZONE` | Office time zone for slots and dates (default `Asia/Kolkata`) |
| `INSECURE_COOKIES` | `true` only for plain-HTTP deployments |
| `DB_SSL` | Force TLS on (`true`) or off (`false`); by default TLS is on for any non-local host |
| `DB_SSL_CA` | Optional CA certificate (PEM text) for providers that use their own CA |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true` to verify the server certificate (use with `DB_SSL_CA` or `sslmode=verify-full`) |
| `DB_POOL_LIMIT` | Connections per server instance (default 5; keep small on Vercel) |

Boardroom name, capacity, opening hours, working days and an "accepting requests" switch are set in the app under **Boardroom → Availability**.
