import crypto from 'node:crypto';
import { Request, Response } from 'express';
import { BookingStatus } from '@prisma/client';
import prisma from '../config/prisma';
import redis from '../config/redis';
import { createRazorpayOrder, verifyWebhookSignature } from '../services/razorpay.service';
import { buildSlotLockKey } from '../utils/slotLock';

// ---------------------------------------------------------------------------
// POST /api/public/:slug/bookings/:bookingId/create-order
// ---------------------------------------------------------------------------
// Called by the front-end after the customer sees the checkout summary and
// clicks "Pay". Creates a Razorpay order and links it to the booking.
//
// Interview note – This endpoint is *idempotent*: if the booking already has
// a `razorpayOrderId` (e.g. the customer's browser retried after a network
// hiccup) we return the existing order details instead of creating a
// duplicate. Idempotency avoids charging the customer twice or creating
// orphan orders on Razorpay.
// ---------------------------------------------------------------------------

export async function createOrder(req: Request, res: Response): Promise<void> {
  const slug = req.params.slug as string;
  const bookingId = req.params.bookingId as string;

  try {
    // 1. Resolve organization
    const organization = await prisma.organization.findUnique({
      where: { slug },
      select: { id: true },
    });

    if (!organization) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    // 2. Find booking scoped to org, include service for price
    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        organizationId: organization.id,
      },
      include: { service: { select: { priceInPaise: true } } },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    // 3. Guard: booking must still be in HELD status
    if (booking.status !== BookingStatus.HELD) {
      res.status(400).json({ error: `Booking status is '${booking.status}', expected 'HELD'` });
      return;
    }

    // 4. Guard: hold must not have expired
    if (booking.holdExpiresAt && booking.holdExpiresAt <= new Date()) {
      res.status(409).json({ error: 'Booking hold has expired' });
      return;
    }

    // 5. Idempotent: if order already created, return it
    if (booking.razorpayOrderId) {
      res.status(200).json({
        orderId: booking.razorpayOrderId,
        amountInPaise: booking.service.priceInPaise,
        currency: 'INR',
        keyId: process.env.RAZORPAY_KEY_ID,
        bookingId: booking.id,
      });
      return;
    }

    // 6. Create Razorpay order (or mock)
    const order = await createRazorpayOrder(
      booking.service.priceInPaise,
      booking.id, // receipt = bookingId for traceability
    );

    // 7. Persist order ID on the booking row
    await prisma.booking.update({
      where: { id: booking.id },
      data: { razorpayOrderId: order.id },
    });

    res.status(201).json({
      orderId: order.id,
      amountInPaise: order.amount,
      currency: 'INR',
      keyId: process.env.RAZORPAY_KEY_ID,
      bookingId: booking.id,
    });
  } catch (error) {
    console.error('createOrder error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------------
// POST /api/webhooks/razorpay
// ---------------------------------------------------------------------------
// Razorpay calls this endpoint whenever a payment event occurs (captured,
// failed, etc.). The flow is:
//   1. Verify HMAC-SHA256 signature (reject forged requests).
//   2. De-duplicate using the razorpayEventId (idempotency).
//   3. Inside a Prisma transaction, record the event AND transition booking
//      status when the payment is captured.
//   4. Clean up the Redis slot-hold lock after confirmation.
//
// Interview note – This is an *event-sourcing* pattern: we store every
// webhook as an immutable PaymentEvent row, giving us a full audit trail.
// The idempotency guard (unique razorpayEventId) prevents double-processing
// if Razorpay retries the webhook.
// ---------------------------------------------------------------------------

export async function handleRazorpayWebhook(req: Request, res: Response): Promise<void> {
  try {
    // ---- 1. Extract signature & event ID --------------------------------
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    const rawBody = req.rawBody;

    if (!signature || !rawBody) {
      res.status(400).json({ error: 'Missing signature or raw body' });
      return;
    }

    // ---- 2. Verify signature --------------------------------------------
    if (!verifyWebhookSignature(rawBody, signature)) {
      res.status(400).json({ error: 'Invalid webhook signature' });
      return;
    }

    // ---- 3. Parse payload -----------------------------------------------
    const payload = req.body;

    // Event ID: prefer header, fall back to payload, then deterministic hash
    const razorpayEventId: string =
      (req.headers['x-razorpay-event-id'] as string) ||
      payload?.event_id ||
      crypto.createHash('sha256').update(rawBody).digest('hex');

    const eventType: string = payload?.event ?? 'unknown';

    // Razorpay nests entity inside payload.payload.<entity>.entity
    const paymentEntity =
      payload?.payload?.payment?.entity ?? {};

    const razorpayOrderId: string | null = paymentEntity.order_id ?? null;
    const razorpayPaymentId: string | null = paymentEntity.id ?? null;
    const amountInPaise: number | null =
      typeof paymentEntity.amount === 'number' ? paymentEntity.amount : null;
    const currency: string = paymentEntity.currency ?? 'INR';

    // ---- 4. Idempotency check -------------------------------------------
    const existing = await prisma.paymentEvent.findUnique({
      where: { razorpayEventId },
    });

    if (existing) {
      res.status(200).json({ status: 'already_processed' });
      return;
    }

    // ---- 5. Transactional write -----------------------------------------
    // confirmedBookingInfo is set inside the transaction closure if the
    // booking transitions to CONFIRMED, so we can release the Redis lock
    // after the transaction commits.
    const confirmedBookingInfo: {
      organizationId: string;
      staffId: string;
      startTimeISO: string;
    }[] = [];

    await prisma.$transaction(async (tx) => {
      // 5a. Record the payment event
      await tx.paymentEvent.create({
        data: {
          razorpayEventId,
          razorpayOrderId,
          razorpayPaymentId,
          eventType,
          amountInPaise,
          currency,
          status: eventType,
          payload: payload as object,
          // bookingId linked below if we find the booking
          ...(razorpayOrderId
            ? {
                booking: {
                  connect: { razorpayOrderId },
                },
              }
            : {}),
        },
      });

      // 5b. If payment captured → confirm the booking
      if (eventType === 'payment.captured' && razorpayOrderId) {
        const booking = await tx.booking.findUnique({
          where: { razorpayOrderId },
          select: {
            id: true,
            status: true,
            organizationId: true,
            staffId: true,
            startTime: true,
          },
        });

        if (booking && booking.status === BookingStatus.HELD) {
          await tx.booking.update({
            where: { id: booking.id },
            data: {
              status: BookingStatus.CONFIRMED,
              holdExpiresAt: null, // no longer on a hold timer
            },
          });

          confirmedBookingInfo.push({
            organizationId: booking.organizationId,
            staffId: booking.staffId,
            startTimeISO: booking.startTime.toISOString(),
          });
        }
      }
    });

    // ---- 6. Post-transaction cleanup ------------------------------------
    // Release the temporary Redis slot-hold key now that the booking is
    // permanently confirmed in Postgres.  We use a direct DEL here rather
    // than the token-guarded releaseSlotLock(), because the webhook handler
    // does not hold the original lock token — the key has served its
    // purpose and can be removed unconditionally.
    if (confirmedBookingInfo.length > 0) {
      const { organizationId, staffId, startTimeISO } = confirmedBookingInfo[0];
      const lockKey = `lock:slot:${organizationId}:${staffId}:${startTimeISO}`;
      try {
        await redis.del(lockKey);
      } catch (releaseErr) {
        // Non-fatal – the Redis key will expire by TTL anyway
        console.error('Post-confirmation redis.del error:', releaseErr);
      }
    }

    res.status(200).json({ status: 'processed' });
  } catch (error) {
    console.error('handleRazorpayWebhook error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * Dev-only endpoint to simulate a successful Razorpay payment capture when using placeholder keys.
 */
export async function simulatePayment(req: Request, res: Response): Promise<void> {
  const keyId = process.env.RAZORPAY_KEY_ID ?? '';
  if (!keyId.startsWith('rzp_test_placeholder')) {
    res.status(403).json({ error: 'Payment simulation is only enabled in sandbox placeholder mode' });
    return;
  }

  const slug = req.params.slug as string;
  const bookingId = req.params.bookingId as string;

  try {
    const organization = await prisma.organization.findUnique({
      where: { slug },
      select: { id: true },
    });

    if (!organization) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        organizationId: organization.id,
      },
      include: { service: { select: { priceInPaise: true } } },
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    if (booking.status !== BookingStatus.HELD) {
      res.status(400).json({ error: `Booking status is '${booking.status}', expected 'HELD'` });
      return;
    }

    if (booking.holdExpiresAt && booking.holdExpiresAt <= new Date()) {
      res.status(409).json({ error: 'Booking hold has expired' });
      return;
    }

    const simulatedEventId = `sim_evt_${crypto.randomUUID()}`;
    const simulatedPaymentId = `sim_pay_${crypto.randomUUID().slice(0, 12)}`;

    await prisma.$transaction(async (tx) => {
      await tx.paymentEvent.create({
        data: {
          bookingId: booking.id,
          razorpayEventId: simulatedEventId,
          razorpayOrderId: booking.razorpayOrderId,
          razorpayPaymentId: simulatedPaymentId,
          eventType: 'payment.captured',
          amountInPaise: booking.service.priceInPaise,
          currency: 'INR',
          status: 'captured',
          payload: {
            simulated: true,
            bookingId: booking.id,
            razorpayOrderId: booking.razorpayOrderId,
            razorpayPaymentId: simulatedPaymentId,
          },
        },
      });

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CONFIRMED,
          holdExpiresAt: null,
        },
      });
    });

    const lockKey = buildSlotLockKey(
      booking.organizationId,
      booking.staffId,
      booking.startTime.toISOString(),
    );

    try {
      await redis.del(lockKey);
    } catch (releaseErr) {
      console.error('Post-simulation redis.del error:', releaseErr);
    }

    res.status(200).json({
      status: 'confirmed',
      bookingId: booking.id,
      paymentId: simulatedPaymentId,
    });
  } catch (error) {
    console.error('simulatePayment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}
