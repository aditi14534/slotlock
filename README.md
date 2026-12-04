# SlotLock

**Multi-tenant atomic appointment booking & payment-hold engine** built with Node.js, Express, TypeScript, PostgreSQL, Prisma, Redis, Razorpay, and React.

SlotLock eliminates double-bookings under high concurrency using distributed Redis `SET ... EX 300 NX` locks backed by PostgreSQL transactions, idempotent Razorpay webhook verification, and an automated background hold-expiry sweeper.

---

## Live Demo

- **Public Booking Page:** https://slotlock-pi.vercel.app/c/apollo-dental
- **Staff Login:** https://slotlock-pi.vercel.app/login
- **Demo Staff Credentials** (seeded in [seed.ts](server/prisma/seed.ts)):
  - **Organization Slug:** `apollo-dental`
  - **Owner (`Dr. Aditi`):** `aditi@apollo.com` / `Password@123`
  - **Staff (`Dr. Rohan Sharma`):** `rohan@apollo.com` / `Password@123`

> **Note:** The backend API is hosted on Render's free tier, so the first request after inactivity may take **~30 seconds** while the server wakes from a cold start.

---

## Project Overview & Problem Solved

In high-demand service businesses (clinics, salons, consultants), two customers frequently attempt to book the exact same specialist and time slot simultaneously. Traditional "check-then-insert" database queries suffer from race conditions (TOCTOU bugs) and leave abandoned reservations stuck indefinitely when users drop off mid-checkout.

SlotLock solves this with a **two-layer concurrency & lifecycle architecture**:

1. **Fast Distributed Mutex (Redis `SET NX`)**: Acquires an exclusive, 5-minute TTL lock (`lock:slot:{orgId}:{staffId}:{startTimeISO}`) with a unique UUID ownership token before touching PostgreSQL. Concurrent requests for the same slot fail fast with `409 Conflict`.
2. **ACID Persistence (PostgreSQL + Prisma)**: Persists the `HELD` booking inside a database transaction protected by a composite unique constraint (`@@unique([organizationId, staffId, startTime])`) and releases the Redis lock via an atomic Lua check-and-delete script if the transaction fails or the user cancels.
3. **Payment Confirmation & Hold Sweeper**: Captures payment via Razorpay webhooks (using raw-body HMAC verification and an idempotent `PaymentEvent` log) to transition `HELD → CONFIRMED`. If the 5-minute window elapses without payment, a background sweeper (`holdSweeper.ts`, running every 30s) marks stale holds `EXPIRED` and deletes their Redis keys so the slot reopens automatically.

### Concurrency & Hold Lifecycle Architecture

```mermaid
sequenceDiagram
    autonumber
    participant C as Patient (React UI)
    participant API as Express API
    participant R as Redis (SET NX / Lua)
    participant DB as PostgreSQL (Prisma)
    participant RP as Razorpay Webhook
    participant SW as Hold Sweeper (30s)

    C->>API: POST /api/public/:slug/bookings/hold
    API->>R: SET lock:slot:{org}:{staff}:{time} {token} EX 300 NX
    alt Lock already held
        R-->>API: null
        API-->>C: 409 Conflict (Slot locked)
    else Lock acquired
        R-->>API: "OK"
        API->>DB: Transaction: Insert Booking (status = HELD, holdExpiresAt = +5m)
        alt DB error / conflict
            API->>R: Lua script (del if token matches)
            API-->>C: 409 / 500
        else Transaction committed
            API-->>C: 201 Created + 5:00 Checkout Timer
        end
    end

    alt Patient completes payment within 5m
        C->>API: Create Razorpay Order
        RP->>API: POST /api/webhooks/razorpay (rawBody HMAC)
        API->>DB: Transaction: Log PaymentEvent + Update Booking → CONFIRMED
    else Hold expires without payment
        SW->>DB: Find HELD bookings where holdExpiresAt <= now()
        SW->>DB: Update status → EXPIRED
        SW->>R: DEL lock:slot:{org}:{staff}:{time}
    end
```

---

## Key Features

- **Atomic Slot Locking**: Redis `SET ... EX 300 NX` distributed locks paired with Lua-guarded lock release and PostgreSQL unique constraints.
- **5-Minute Checkout Countdown**: Live `MM:SS` hold timer on the checkout page with one-click cancel/release and Razorpay test-mode payment simulation.
- **Automated Hold-Expiry Sweeper**: Background job (`holdSweeper.ts`) that expires abandoned `HELD` bookings every 30 seconds and frees Redis locks.
- **Idempotent Razorpay Webhooks**: Raw-body signature verification (`express.json({ verify })`) and deduplicated `PaymentEvent` tracking.
- **Multi-Tenant Organization Isolation**: Clinic-scoped slugs (`/c/:slug`), services, staff, availability, and JWT-authenticated staff/owner dashboards.
- **Smart Default Date UX**: Automatically skips closed days (e.g., Sunday) on load or specialist switch to display the next available working day immediately.
- **Dark Black + Bluish-Purple UI**: High-contrast dark aesthetic built with Tailwind CSS v4.

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite | SPA routing, booking flow, live countdown, staff dashboard |
| **Styling** | Tailwind CSS v4, Lucide Icons | Pure black + bluish-purple theme and responsive UI |
| **Backend** | Node.js, Express 5, TypeScript | REST API, raw-body webhook capture, graceful shutdown |
| **Database** | PostgreSQL 16, Prisma ORM 6 | Relational schema, ACID transactions, idempotent seeding |
| **Cache / Locks** | Redis 7, `ioredis` | Distributed `SET NX` slot locks and Lua atomic unlock |
| **Payments** | Razorpay SDK | Order creation and HMAC webhook payment capture |
| **Auth & Validation** | JWT, `bcryptjs`, Zod | Role-based access (`OWNER`, `STAFF`) and payload validation |
| **Infrastructure** | Docker Compose | Local PostgreSQL 16 and Redis 7 containers |

---

## Folder Structure

```text
slotlock/
├── client/                     # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── components/         # Shared UI (Navbar)
│   │   ├── context/            # AuthContext for staff JWT session
│   │   ├── lib/                # API client and date/currency formatters
│   │   ├── pages/              # ClinicBookingPage, BookingCheckoutPage, LoginPage, DashboardPage
│   │   ├── types/              # Shared API TypeScript interfaces
│   │   ├── App.tsx             # Root layout and React Router routes
│   │   └── index.css           # Tailwind v4 + dark color-scheme base
│   └── package.json
├── server/                     # Express + Prisma + Redis backend
│   ├── prisma/
│   │   ├── migrations/         # PostgreSQL migrations
│   │   ├── schema.prisma       # Multi-tenant data model
│   │   └── seed.ts             # Idempotent Mon–Sat seed for Apollo Dental
│   ├── scripts/                # Concurrency & webhook verification scripts
│   ├── src/
│   │   ├── config/             # Prisma and ioredis clients
│   │   ├── controllers/        # Auth, public catalog/slots, bookings, payments
│   │   ├── jobs/               # Background hold-expiry sweeper
│   │   ├── middleware/         # JWT authentication & role guards
│   │   ├── routes/             # Express route definitions
│   │   ├── services/           # Razorpay integration
│   │   ├── utils/              # slotLock.ts (Redis NX + Lua), slotGenerator.ts, jwt, password
│   │   └── index.ts            # App bootstrap & graceful shutdown
│   ├── prisma.config.ts
│   └── package.json
├── docs/
│   └── screenshots/            # UI screenshots for documentation
├── docker-compose.yml          # PostgreSQL 16 + Redis 7 services
└── README.md
```

---

## Installation Steps

### Prerequisites

- **Node.js** v20+ and **npm**
- **Docker** & **Docker Compose**

### 1. Clone & Start Infrastructure

```bash
git clone https://github.com/aditi14534/slotlock.git
cd slotlock
docker compose up -d
```

Verify `slotlock_postgres` (port `5432`) and `slotlock_redis` (port `6379`) are running:

```bash
docker ps
```

### 2. Configure & Seed the Backend

```bash
cd server
npm install
cp .env.example .env
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

The backend API runs on `http://localhost:5000` (health check: `GET /health`).

### 3. Start the Frontend

Open a new terminal in the project root:

```bash
cd client
npm install
npm run dev
```

The frontend dev server runs on `http://localhost:5173`.

---

## Usage

### Patient Booking Flow

1. Open the demo clinic booking page:
   - **URL**: `http://localhost:5173/c/apollo-dental`
2. Select a **Service**, **Specialist** (`Dr. Aditi` or `Dr. Rohan Sharma`), **Date**, and **Time Slot** (Mon–Sat, `09:00`–`17:00`).
3. Enter patient details and click **Hold Slot & Continue to Checkout** to acquire a 5-minute Redis + PostgreSQL lock.
4. On the checkout page, click **Proceed to Pay** and use **Simulate Successful Razorpay Payment** (when using placeholder keys) to confirm the appointment.

### Clinic Staff Dashboard

1. Navigate to `http://localhost:5173/login`.
2. Use the quick-fill buttons or enter the seeded demo credentials:
   - **Clinic Slug**: `apollo-dental`
   - **Owner**: `aditi@apollo.com` / `Password@123`
   - **Staff**: `rohan@apollo.com` / `Password@123`
3. View live metrics, filter bookings by status (`CONFIRMED`, `HELD`, `COMPLETED`, `CANCELLED`, `EXPIRED`), and mark visits completed or cancelled.

---

## Screenshots

| Clinic Booking Page | Checkout & Live Hold Timer |
| :---: | :---: |
| ![Clinic Booking Page](docs/screenshots/booking-page.png) | ![Checkout Page](docs/screenshots/checkout-page.png) |

| Staff & Owner Dashboard |
| :---: |
| ![Staff Dashboard](docs/screenshots/staff-dashboard.png) |

---

## Future Improvements

- **Live Razorpay Checkout Modal**: Integrate the frontend `checkout.js` widget alongside webhook verification for production payments.
- **Email & WhatsApp Notifications**: Send automated confirmation passes and reminder alerts when a booking transitions to `CONFIRMED`.
- **Self-Serve Clinic Onboarding**: Public signup flow for new clinics to configure custom timezones, services, and staff working hours.
- **Timezone-Aware Patient Display**: Render UTC slot times in the patient's local browser timezone alongside the clinic's configured timezone.

---

## Contributing

Contributions are welcome!

1. Fork the repository.
2. Create a feature branch (`git checkout -b feat/your-feature`).
3. Commit your changes (`git commit -m "feat: add your feature"`).
4. Push to your branch (`git push origin feat/your-feature`) and open a Pull Request.

---

## License

This project is licensed under the **MIT License**. See the [MIT License](https://opensource.org/licenses/MIT) for details.
