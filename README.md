# Office Management System

A small internal tool for managing **office inventory**, **company assets** and **boardroom bookings** in one place.

- **Stack:** Next.js 16 (App Router, JavaScript) · Tailwind CSS 4 · shadcn/ui · Lucide · Prisma 7 · MySQL 8
- **Roles:** Super Admin (Avinash) and Employee. Every permission is enforced on the server, not just hidden in the UI.

---

## 1. Requirements

- Node.js **20.19+** (22 LTS recommended)
- MySQL **8.0+** (MariaDB 10.6+ also works)

## 2. Setup

```bash
# 1. Install
npm install

# 2. Create a database and user (MySQL shell)
#    CREATE DATABASE office_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
#    CREATE USER 'oms_user'@'localhost' IDENTIFIED BY 'a-strong-password';
#    GRANT ALL ON office_management.* TO 'oms_user'@'localhost';

# 3. Configure environment
cp .env.example .env
#    Fill in DATABASE_URL, SESSION_SECRET and SETUP_TOKEN.
#    Generate secrets with:
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 4. Create the tables and seed categories + the boardroom
npx prisma migrate dev --name init     # development
# or, on a server:  npx prisma migrate deploy  (after committing the generated migration)
npm run db:seed

# 5. Run
npm run dev            # http://localhost:3000
# production:
npm run build && npm start
```

> `migrate dev` needs permission to create a temporary "shadow" database. If your MySQL user can't do that, use `npx prisma db push` instead.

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
- Approvals, blocks and reschedules lock the boardroom row and run at READ COMMITTED, so two admins approving overlapping requests at the same instant can never both succeed.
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

## 8. Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | MySQL connection. For MySQL 8 keep `?allowPublicKeyRetrieval=true` (or connect over TLS) |
| `SESSION_SECRET` | ≥ 32 random characters, used to sign sessions |
| `SETUP_TOKEN` | One-time token for `/setup` (≥ 12 characters) |
| `NEXT_PUBLIC_APP_TIMEZONE` | Office time zone for slots and dates (default `Asia/Kolkata`) |
| `INSECURE_COOKIES` | `true` only for plain-HTTP deployments |

Boardroom name, capacity, opening hours, working days and an "accepting requests" switch are set in the app under **Boardroom → Availability**.
