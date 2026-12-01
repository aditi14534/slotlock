import 'dotenv/config';
import Redis from 'ioredis';
import prisma from '../src/config/prisma';
import appRedis from '../src/config/redis';
import { runHoldExpirySweep } from '../src/jobs/holdSweeper';
import { buildSlotLockKey } from '../src/utils/slotLock';

const BASE_URL = 'http://localhost:5000';
const SLUG = 'apollo-dental';
const TARGET_DATE = '2026-12-07';
const TARGET_START_TIME = '2026-12-07T10:30:00.000Z';

interface CatalogResponse {
  organization: { id: string; slug: string; name: string };
  services: Array<{ id: string; name: string; durationMinutes: number }>;
  staff: Array<{ id: string; name: string; email: string; role: string }>;
}

interface BookingResponse {
  booking: {
    id: string;
    status: string;
    startTime: string;
    holdExpiresAt: string | null;
    staff?: Record<string, unknown>;
    customer?: Record<string, unknown>;
  };
}

interface SlotsResponse {
  slots: Array<{ startTime: string; endTime: string; available: boolean }>;
}

function assertNoPasswordHash(value: unknown, path = 'root'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoPasswordHash(item, `${path}[${index}]`));
    return;
  }

  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'passwordHash') {
        throw new Error(`Sensitive field "passwordHash" leaked at ${path}.${key}`);
      }
      assertNoPasswordHash(nested, `${path}.${key}`);
    }
  }
}

async function holdSlot(
  staffId: string,
  serviceId: string,
  customerSuffix: string
): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/public/${SLUG}/bookings/hold`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      serviceId,
      staffId,
      startTime: TARGET_START_TIME,
      customerName: `Lifecycle Test ${customerSuffix}`,
      customerEmail: `lifecycle-${customerSuffix}@test.com`,
    }),
  });

  if (res.status !== 201) {
    throw new Error(`Expected 201 from POST /bookings/hold, got ${res.status}: ${await res.text()}`);
  }

  const data = (await res.json()) as BookingResponse;
  if (!data.booking?.id) {
    throw new Error(`Missing booking.id in hold response: ${JSON.stringify(data)}`);
  }

  return data.booking.id;
}

async function main(): Promise<void> {
  const redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

  try {
    // 1. Fetch catalog
    const catalogRes = await fetch(`${BASE_URL}/api/public/${SLUG}/catalog`);
    if (!catalogRes.ok) {
      throw new Error(`Catalog fetch failed: ${catalogRes.status} ${await catalogRes.text()}`);
    }
    const catalog = (await catalogRes.json()) as CatalogResponse;

    const orgId = catalog.organization.id;
    const rohan = catalog.staff.find((s) => s.name.includes('Rohan Sharma'));
    const rootCanal = catalog.services.find((s) => s.name.includes('Root Canal Consultation'));

    if (!rohan || !rootCanal) {
      throw new Error(
        `Could not find Dr. Rohan Sharma or Root Canal Consultation in catalog: ${JSON.stringify(catalog)}`
      );
    }

    console.log('1. Catalog fetched:', {
      orgId,
      staffId: rohan.id,
      serviceId: rootCanal.id,
    });

    const lockKey = buildSlotLockKey(orgId, rohan.id, TARGET_START_TIME);

    // 2. Hold available slot
    const firstBookingId = await holdSlot(rohan.id, rootCanal.id, 'cancel');
    console.log('2. Held slot:', { bookingId: firstBookingId, startTime: TARGET_START_TIME });

    // 3. Verify GET /api/public/apollo-dental/bookings/:bookingId
    const getRes = await fetch(`${BASE_URL}/api/public/${SLUG}/bookings/${firstBookingId}`);
    if (getRes.status !== 200) {
      throw new Error(`Expected 200 from GET /bookings/:bookingId, got ${getRes.status}`);
    }
    const getData = (await getRes.json()) as BookingResponse;
    if (getData.booking.status !== 'HELD') {
      throw new Error(`Expected booking status HELD, got ${getData.booking.status}`);
    }
    assertNoPasswordHash(getData);
    console.log('3. Verified GET booking:', {
      id: getData.booking.id,
      status: getData.booking.status,
      noPasswordHashLeaked: true,
    });

    // 4. Cancel the hold early
    const cancelRes = await fetch(
      `${BASE_URL}/api/public/${SLUG}/bookings/${firstBookingId}/cancel`,
      { method: 'POST' }
    );
    if (cancelRes.status !== 200) {
      throw new Error(`Expected 200 from POST /cancel, got ${cancelRes.status}: ${await cancelRes.text()}`);
    }
    const cancelData = (await cancelRes.json()) as BookingResponse;
    if (cancelData.booking.status !== 'CANCELLED') {
      throw new Error(`Expected status CANCELLED after cancel, got ${cancelData.booking.status}`);
    }

    const lockExistsAfterCancel = await redisClient.exists(lockKey);
    if (lockExistsAfterCancel !== 0) {
      throw new Error(`Expected Redis lock key ${lockKey} to be deleted after cancel`);
    }

    const slotsRes = await fetch(
      `${BASE_URL}/api/public/${SLUG}/slots?staffId=${rohan.id}&serviceId=${rootCanal.id}&date=${TARGET_DATE}`
    );
    if (!slotsRes.ok) {
      throw new Error(`Slots fetch failed: ${slotsRes.status} ${await slotsRes.text()}`);
    }
    const slotsData = (await slotsRes.json()) as SlotsResponse;
    const reopenedSlot = slotsData.slots.find((s) => s.startTime === TARGET_START_TIME);
    if (!reopenedSlot || reopenedSlot.available !== true) {
      throw new Error(
        `Expected ${TARGET_START_TIME} to have available: true after cancel, got ${JSON.stringify(reopenedSlot)}`
      );
    }

    console.log('4. Verified early cancellation:', {
      status: cancelData.booking.status,
      redisLockDeleted: lockExistsAfterCancel === 0,
      slotAvailableAgain: reopenedSlot.available,
    });

    // 5. Hold the same slot again, simulate expiry in Prisma, and run hold sweeper
    const secondBookingId = await holdSlot(rohan.id, rootCanal.id, 'expiry');
    const pastExpiry = new Date(Date.now() - 60_000);

    await prisma.booking.update({
      where: { id: secondBookingId },
      data: { holdExpiresAt: pastExpiry },
    });

    const sweptCount = await runHoldExpirySweep();
    if (sweptCount !== 1) {
      throw new Error(`Expected runHoldExpirySweep() to return 1, got ${sweptCount}`);
    }

    const expiredBooking = await prisma.booking.findUnique({
      where: { id: secondBookingId },
      select: { id: true, status: true },
    });
    if (!expiredBooking || expiredBooking.status !== 'EXPIRED') {
      throw new Error(`Expected booking ${secondBookingId} to be EXPIRED, got ${JSON.stringify(expiredBooking)}`);
    }

    const lockExistsAfterSweep = await redisClient.exists(lockKey);
    if (lockExistsAfterSweep !== 0) {
      throw new Error(`Expected Redis lock key ${lockKey} to be deleted after expiry sweep`);
    }

    console.log('5. Verified hold expiry sweep:', {
      bookingId: secondBookingId,
      sweptCount,
      status: expiredBooking.status,
      redisLockDeleted: lockExistsAfterSweep === 0,
    });

    console.log('\nALL DAY 7 LIFECYCLE VERIFICATIONS PASSED!');
  } finally {
    await redisClient.quit();
    await appRedis.quit();
    await prisma.$disconnect();
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('Verification failed:', error);
    process.exit(1);
  });
