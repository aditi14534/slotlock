/**
 * verify_razorpay_webhook.ts
 *
 * End-to-end integration test that exercises the full Razorpay checkout +
 * webhook flow against a running SlotLock server on localhost:5000.
 *
 * Steps:
 *   1. Fetch catalog  → extract staffId + serviceId
 *   2. Hold a slot     → capture bookingId
 *   3. Create order    → verify 201 + idempotent 200
 *   4. Fake signature  → verify 400 rejection
 *   5. Valid webhook   → verify 200 "processed"
 *   6. Duplicate event → verify 200 "already_processed"
 *   7. DB + Redis      → confirm CONFIRMED status + lock key cleaned up
 */

import crypto from 'node:crypto';
import Redis from 'ioredis';

const BASE = 'http://localhost:5000';
const SLUG = 'apollo-dental';
const WEBHOOK_SECRET = 'slotlock_webhook_test_secret';

// ── Helpers ──────────────────────────────────────────────────────────────────

function header(text: string) {
  console.log(`\n${'='.repeat(70)}`);
  console.log(`  ${text}`);
  console.log('='.repeat(70));
}

function pass(label: string) {
  console.log(`  PASS  ${label}`);
}

function fail(label: string, detail?: string) {
  console.log(`  FAIL  ${label}${detail ? ' -- ' + detail : ''}`);
  process.exitCode = 1;
}

async function jsonBody(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {

  // ── STEP 1 — Fetch catalog ──────────────────────────────────────────────

  header('STEP 1 - Fetch catalog');

  const catalogRes = await fetch(`${BASE}/api/public/${SLUG}/catalog`);
  const catalog = await jsonBody(catalogRes);
  console.log(`  GET /api/public/${SLUG}/catalog  ->  ${catalogRes.status}`);

  if (catalogRes.status !== 200) {
    fail('Catalog fetch failed', `status ${catalogRes.status}`);
    process.exit(1);
  }

  const staff = catalog.staff?.find(
    (s: any) => s.name === 'Dr. Rohan Sharma' || s.email === 'rohan@apollo.com',
  );
  const service = catalog.services?.find(
    (s: any) => s.name === 'Root Canal Consultation',
  );

  if (!staff) {
    fail('Dr. Rohan Sharma not found in catalog');
    process.exit(1);
  }
  if (!service) {
    fail('Root Canal Consultation not found in catalog');
    process.exit(1);
  }

  const staffId: string = staff.id;
  const serviceId: string = service.id;
  const orgId: string = catalog.organization.id;
  pass(`staffId  = ${staffId}`);
  pass(`serviceId = ${serviceId}`);
  pass(`orgId     = ${orgId}`);

  // ── STEP 2 — Hold a slot ──────────────────────────────────────────────────

  header('STEP 2 - Hold a slot');

  const holdBody = {
    serviceId,
    staffId,
    startTime: '2026-11-30T09:45:00.000Z',
    customerName: 'Test Customer',
    customerEmail: 'test.customer@example.com',
  };

  const holdRes = await fetch(`${BASE}/api/public/${SLUG}/bookings/hold`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(holdBody),
  });
  const holdData = await jsonBody(holdRes);
  console.log(`  POST /bookings/hold  ->  ${holdRes.status}`);

  if (holdRes.status !== 201) {
    fail('Hold failed', JSON.stringify(holdData));
    process.exit(1);
  }

  const bookingId: string = holdData.booking.id;
  pass(`bookingId = ${bookingId}`);
  pass(`status    = ${holdData.booking.status}  (HELD)`);
  pass(`holdExpiresAt = ${holdData.holdExpiresAt}`);

  // ── STEP 3 — Create order (+ idempotency) ─────────────────────────────────

  header('STEP 3 - Create Razorpay order (idempotent)');

  const orderUrl = `${BASE}/api/public/${SLUG}/bookings/${bookingId}/create-order`;

  // First call -> 201
  const orderRes1 = await fetch(orderUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const orderData1 = await jsonBody(orderRes1);
  console.log(`  POST create-order (1st)  ->  ${orderRes1.status}`);

  if (orderRes1.status === 201) {
    pass(`201 Created -- orderId = ${orderData1.orderId}`);
  } else {
    fail(`Expected 201, got ${orderRes1.status}`, JSON.stringify(orderData1));
  }

  const orderId: string = orderData1.orderId;

  // Second call -> 200 same orderId
  const orderRes2 = await fetch(orderUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const orderData2 = await jsonBody(orderRes2);
  console.log(`  POST create-order (2nd)  ->  ${orderRes2.status}`);

  if (orderRes2.status === 200 && orderData2.orderId === orderId) {
    pass(`200 OK -- same orderId returned (idempotent)`);
  } else {
    fail(
      `Expected 200 with same orderId`,
      `got ${orderRes2.status}, orderId=${orderData2.orderId}`,
    );
  }

  // ── STEP 4 — Fake signature → 400 ────────────────────────────────────────

  header('STEP 4 - Security -- fake webhook signature');

  const fakePayload = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_fake', order_id: orderId } } },
  });

  const fakeRes = await fetch(`${BASE}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': 'deadbeef_tampered_signature',
      'x-razorpay-event-id': 'evt_fake_001',
    },
    body: fakePayload,
  });
  const fakeData = await jsonBody(fakeRes);
  console.log(`  POST /webhooks/razorpay (fake sig)  ->  ${fakeRes.status}`);

  if (fakeRes.status === 400 && fakeData.error === 'Invalid webhook signature') {
    pass('400 Bad Request -- "Invalid webhook signature"');
  } else {
    fail(`Expected 400`, `got ${fakeRes.status}: ${JSON.stringify(fakeData)}`);
  }

  // ── STEP 5 — Valid webhook ────────────────────────────────────────────────

  header('STEP 5 - Valid payment.captured webhook');

  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    event_id: 'evt_test_001',
    payload: {
      payment: {
        entity: {
          id: 'pay_test_001',
          order_id: orderId,
          amount: service.priceInPaise,
          currency: 'INR',
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });

  const validSignature = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(webhookPayload)
    .digest('hex');

  const webhookRes = await fetch(`${BASE}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': validSignature,
      'x-razorpay-event-id': 'evt_test_001',
    },
    body: webhookPayload,
  });
  const webhookData = await jsonBody(webhookRes);
  console.log(`  POST /webhooks/razorpay (valid)  ->  ${webhookRes.status}`);

  if (webhookRes.status === 200 && webhookData.status === 'processed') {
    pass('200 OK -- { status: "processed" }');
  } else {
    fail(`Expected 200 "processed"`, `got ${webhookRes.status}: ${JSON.stringify(webhookData)}`);
  }

  // ── STEP 6 — Duplicate webhook → already_processed ────────────────────────

  header('STEP 6 - Duplicate webhook (idempotency)');

  const dupRes = await fetch(`${BASE}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': validSignature,
      'x-razorpay-event-id': 'evt_test_001',
    },
    body: webhookPayload,
  });
  const dupData = await jsonBody(dupRes);
  console.log(`  POST /webhooks/razorpay (replay)  ->  ${dupRes.status}`);

  if (dupRes.status === 200 && dupData.status === 'already_processed') {
    pass('200 OK -- { status: "already_processed" }');
  } else {
    fail(
      `Expected 200 "already_processed"`,
      `got ${dupRes.status}: ${JSON.stringify(dupData)}`,
    );
  }

  // ── STEP 7 — DB & Redis verification ──────────────────────────────────────

  header('STEP 7 - Database & Redis state verification');

  // 7a. Login as Dr. Rohan
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: SLUG,
      email: 'rohan@apollo.com',
      password: 'Password@123',
    }),
  });
  const loginData = await jsonBody(loginRes);
  console.log(`  POST /api/auth/login  ->  ${loginRes.status}`);

  if (loginRes.status !== 200) {
    fail('Login failed', JSON.stringify(loginData));
    process.exit(1);
  }
  pass(`Logged in as ${loginData.user.name} (${loginData.user.role})`);

  const token: string = loginData.token;

  // 7b. Fetch bookings
  const bookingsRes = await fetch(`${BASE}/api/bookings`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const bookingsData = await jsonBody(bookingsRes);
  console.log(`  GET /api/bookings  ->  ${bookingsRes.status}`);

  const confirmedBooking = bookingsData.bookings?.find(
    (b: any) => b.id === bookingId,
  );

  if (!confirmedBooking) {
    fail('Booking not found in GET /api/bookings');
  } else {
    console.log(`  Booking ${bookingId}:`);
    console.log(`    status          = ${confirmedBooking.status}`);
    console.log(`    holdExpiresAt   = ${confirmedBooking.holdExpiresAt}`);
    console.log(`    razorpayOrderId = ${confirmedBooking.razorpayOrderId}`);

    if (confirmedBooking.status === 'CONFIRMED') {
      pass('status is CONFIRMED');
    } else {
      fail(`Expected CONFIRMED, got ${confirmedBooking.status}`);
    }

    if (confirmedBooking.holdExpiresAt === null) {
      pass('holdExpiresAt is null');
    } else {
      fail(`Expected holdExpiresAt=null, got ${confirmedBooking.holdExpiresAt}`);
    }

    if (confirmedBooking.razorpayOrderId === orderId) {
      pass(`razorpayOrderId matches (${orderId})`);
    } else {
      fail(
        `razorpayOrderId mismatch`,
        `expected ${orderId}, got ${confirmedBooking.razorpayOrderId}`,
      );
    }
  }

  // 7c. Check Redis -- the slot lock key should be gone
  const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  const lockKey = `lock:slot:${orgId}:${staffId}:2026-11-30T09:45:00.000Z`;
  const lockValue = await redis.get(lockKey);
  console.log(`\n  Redis key: ${lockKey}`);
  console.log(`  Value:     ${lockValue ?? '(nil)'}`);

  if (lockValue === null) {
    pass('Redis lock key cleaned up (key does not exist)');
  } else {
    fail(`Redis lock key still exists`, `value = ${lockValue}`);
  }

  await redis.quit();

  // ── Summary ───────────────────────────────────────────────────────────────

  header('DONE -- All verification steps completed');
  console.log(
    process.exitCode
      ? '\n  Some checks failed -- see FAIL above.\n'
      : '\n  All checks passed!\n',
  );
}

main().catch((err) => {
  console.error('Script crashed:', err);
  process.exitCode = 1;
});
