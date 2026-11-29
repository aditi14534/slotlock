import prisma from '../src/config/prisma';
import redis from '../src/config/redis';

async function cleanup() {
  await prisma.paymentEvent.deleteMany({ where: { razorpayEventId: 'evt_test_001' } });
  await prisma.booking.deleteMany({ where: { startTime: new Date('2026-11-30T09:45:00.000Z') } });
  const keys = await redis.keys('lock:slot:*:2026-11-30T09:45:00.000Z');
  if (keys.length > 0) await redis.del(...keys);
  console.log('Cleanup done');
  await prisma.$disconnect();
  await redis.quit();
}

cleanup();
