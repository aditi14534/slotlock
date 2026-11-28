import Redis from 'ioredis';

const BASE_URL = 'http://localhost:5000';
const TARGET_DATE = '2026-11-30';
const TARGET_START_TIME = '2026-11-30T09:00:00.000Z';

async function main() {
  // 1. Fetch catalog
  const catalogRes = await fetch(`${BASE_URL}/api/public/apollo-dental/catalog`);
  if (!catalogRes.ok) {
    throw new Error(`Catalog fetch failed: ${catalogRes.status} ${await catalogRes.text()}`);
  }
  const catalog = (await catalogRes.json()) as {
    organization: { id: string; slug: string; name: string };
    services: Array<{ id: string; name: string; durationMinutes: number }>;
    staff: Array<{ id: string; name: string; email: string; role: string }>;
  };

  const orgId = catalog.organization.id;
  const rohan = catalog.staff.find((s) => s.name.includes('Rohan Sharma'));
  const rootCanal = catalog.services.find((s) => s.name.includes('Root Canal Consultation'));

  if (!rohan || !rootCanal) {
    throw new Error(`Could not find Dr. Rohan Sharma or Root Canal Consultation in catalog: ${JSON.stringify(catalog)}`);
  }

  console.log('1. Catalog fetched:');
  console.log({ orgId, staffId: rohan.id, staffName: rohan.name, serviceId: rootCanal.id, serviceName: rootCanal.name });

  // 2. Concurrency Stress Test (10 simultaneous holds)
  const requests = Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    return fetch(`${BASE_URL}/api/public/apollo-dental/bookings/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serviceId: rootCanal.id,
        staffId: rohan.id,
        startTime: TARGET_START_TIME,
        customerName: `Patient ${num}`,
        customerEmail: `patient${num}@test.com`,
      }),
    }).then(async (res) => ({
      patient: `patient${num}@test.com`,
      status: res.status,
      body: await res.json(),
    }));
  });

  const holdResults = await Promise.all(requests);
  const statusCounts = holdResults.reduce<Record<number, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});

  console.log('\n2. Concurrency Stress Test (10 parallel requests):');
  console.log('Status distribution:', statusCounts);
  const winner = holdResults.find((r) => r.status === 201);
  console.log(
    'Winning 201 hold:',
    winner
      ? {
          patient: winner.patient,
          bookingId: winner.body.booking?.id,
          holdExpiresAt: winner.body.holdExpiresAt,
        }
      : null
  );

  if (statusCounts[201] !== 1 || statusCounts[409] !== 9) {
    console.error('All responses:', JSON.stringify(holdResults, null, 2));
    throw new Error(`Expected strictly 1x 201 and 9x 409, got ${JSON.stringify(statusCounts)}`);
  }

  // 3. Verify Redis TTL
  const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  const lockKey = `lock:slot:${orgId}:${rohan.id}:${TARGET_START_TIME}`;
  const ttl = await redis.ttl(lockKey);
  const lockVal = await redis.get(lockKey);
  await redis.quit();

  console.log('\n3. Redis Lock Verification:');
  console.log({ lockKey, ttlSeconds: ttl, hasLockValue: Boolean(lockVal) });
  if (ttl < 290 || ttl > 300) {
    throw new Error(`Expected TTL around 295-300s, got ${ttl}`);
  }

  // 4. Verify Slot Availability Update
  const slotsRes = await fetch(
    `${BASE_URL}/api/public/apollo-dental/slots?staffId=${rohan.id}&serviceId=${rootCanal.id}&date=${TARGET_DATE}`
  );
  if (!slotsRes.ok) {
    throw new Error(`Slots fetch failed: ${slotsRes.status} ${await slotsRes.text()}`);
  }
  const slotsData = (await slotsRes.json()) as {
    slots: Array<{ startTime: string; endTime: string; available: boolean }>;
  };
  console.log('\n4. Slot Availability After Hold:');
  console.log(slotsData.slots);

  const heldSlot = slotsData.slots.find((s) => s.startTime === TARGET_START_TIME);
  const otherSlots = slotsData.slots.filter((s) => s.startTime !== TARGET_START_TIME);
  if (!heldSlot || heldSlot.available !== false) {
    throw new Error(`Expected ${TARGET_START_TIME} to have available: false`);
  }
  if (otherSlots.length !== 3 || otherSlots.some((s) => !s.available)) {
    throw new Error(`Expected remaining 3 slots to have available: true, got ${JSON.stringify(otherSlots)}`);
  }

  // 5. Verify Protected Bookings List
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: 'apollo-dental',
      email: 'rohan@apollo.com',
      password: 'Password@123',
    }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login failed: ${loginRes.status} ${await loginRes.text()}`);
  }
  const loginData = (await loginRes.json()) as { token: string };

  const bookingsRes = await fetch(`${BASE_URL}/api/bookings`, {
    headers: { Authorization: `Bearer ${loginData.token}` },
  });
  const bookingsData = (await bookingsRes.json()) as {
    bookings: Array<{
      id: string;
      status: string;
      startTime: string;
      holdExpiresAt: string | null;
      service: { id: string; name: string };
      customer: { id: string; name: string; email: string; passwordHash?: string };
    }>;
  };

  console.log('\n5. Protected GET /api/bookings:');
  console.log('HTTP status:', bookingsRes.status);
  console.log('Bookings count:', bookingsData.bookings.length);
  console.log('Bookings:', JSON.stringify(bookingsData.bookings, null, 2));

  if (bookingsRes.status !== 200) {
    throw new Error(`Expected 200 from GET /api/bookings, got ${bookingsRes.status}`);
  }
  const matchedBooking = bookingsData.bookings.find(
    (b) => b.startTime === TARGET_START_TIME && b.status === 'HELD'
  );
  if (!matchedBooking || !matchedBooking.customer || !matchedBooking.service) {
    throw new Error('HELD booking with customer and service details not found');
  }
  if ('passwordHash' in matchedBooking.customer) {
    throw new Error('passwordHash must not be exposed on customer');
  }

  console.log('\nALL VERIFICATIONS PASSED!');
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
