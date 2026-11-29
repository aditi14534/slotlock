import 'dotenv/config';
import express from 'express';
import { Pool } from 'pg';
import prisma from './config/prisma';
import redis from './config/redis';
import { startHoldSweeper } from './jobs/holdSweeper';
import authRoutes from './routes/auth.routes';
import availabilityRoutes from './routes/availability.routes';
import bookingRoutes from './routes/booking.routes';
import publicRoutes from './routes/public.routes';
import serviceRoutes from './routes/service.routes';
import staffRoutes from './routes/staff.routes';
import webhookRoutes from './routes/webhook.routes';

const app = express();

// ---------------------------------------------------------------------------
// Capture the raw body buffer BEFORE JSON parsing.
// This is needed for webhook signature verification – Razorpay signs the raw
// request bytes, so we must compare against the exact same bytes (not a
// re-serialised JSON string).
//
// Interview note – express.json() normally discards the raw buffer after
// parsing. The `verify` callback gives us a hook to stash it on `req` before
// that happens.
// ---------------------------------------------------------------------------
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as Express.Request).rawBody = buf;
    },
  }),
);

app.use('/api/auth', authRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/webhooks', webhookRoutes);

// PostgreSQL connection (Port 5432)
const pgPool = new Pool({
  connectionString: 'postgresql://slotlock_admin:slotlock_password@localhost:5432/slotlock_db',
});

app.get('/health', async (_req, res) => {
  try {
    const pgResult = await pgPool.query('SELECT NOW()');
    const redisPing = await redis.ping();

    res.json({
      status: 'OK',
      postgresTime: pgResult.rows[0].now,
      redis: redisPing, // Should return "PONG"
    });
  } catch (error) {
    res.status(500).json({ status: 'ERROR', error });
  }
});

const server = app.listen(5000, () => {
  console.log('SlotLock Server running on http://localhost:5000');
});

const stopHoldSweeper = startHoldSweeper();

let isShuttingDown = false;

async function gracefulShutdown(signal: NodeJS.Signals): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`Received ${signal}. Shutting down gracefully...`);
  stopHoldSweeper();

  server.close(async () => {
    try {
      await Promise.all([
        pgPool.end(),
        prisma.$disconnect(),
        redis.quit(),
      ]);
      process.exit(0);
    } catch (error) {
      console.error('Error during graceful shutdown:', error);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});