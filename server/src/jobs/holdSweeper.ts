import { BookingStatus } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import { buildSlotLockKey } from '../utils/slotLock';

const DEFAULT_SWEEP_INTERVAL_MS = 30_000;

/**
 * Find all HELD bookings whose hold window has elapsed, mark them EXPIRED in PostgreSQL,
 * and delete their corresponding Redis slot lock keys so the slots reopen immediately.
 */
export async function runHoldExpirySweep(): Promise<number> {
  const now = new Date();

  const expiredBookings = await prisma.booking.findMany({
    where: {
      status: BookingStatus.HELD,
      holdExpiresAt: { lte: now },
    },
    select: {
      id: true,
      organizationId: true,
      staffId: true,
      startTime: true,
    },
  });

  if (expiredBookings.length === 0) {
    return 0;
  }

  const bookingIds = expiredBookings.map((booking) => booking.id);

  const updateResult = await prisma.booking.updateMany({
    where: {
      id: { in: bookingIds },
      status: BookingStatus.HELD,
      holdExpiresAt: { lte: now },
    },
    data: {
      status: BookingStatus.EXPIRED,
    },
  });

  const lockKeys = expiredBookings.map((booking) =>
    buildSlotLockKey(booking.organizationId, booking.staffId, booking.startTime.toISOString())
  );

  if (lockKeys.length > 0) {
    await redis.del(...lockKeys);
  }

  return updateResult.count;
}

/**
 * Start a background interval that periodically sweeps expired HELD bookings.
 * Returns a cleanup function that stops the interval during graceful shutdown.
 */
export function startHoldSweeper(intervalMs = DEFAULT_SWEEP_INTERVAL_MS): () => void {
  let isRunning = false;

  const executeSweep = async (): Promise<void> => {
    if (isRunning) {
      return;
    }

    isRunning = true;
    try {
      const expiredCount = await runHoldExpirySweep();
      if (expiredCount > 0) {
        console.log(`[holdSweeper] Expired ${expiredCount} held booking(s)`);
      }
    } catch (error) {
      console.error('[holdSweeper] Error during hold expiry sweep:', error);
    } finally {
      isRunning = false;
    }
  };

  void executeSweep();

  const timer = setInterval(() => {
    void executeSweep();
  }, intervalMs);

  timer.unref();

  return () => {
    clearInterval(timer);
  };
}
