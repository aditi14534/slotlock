import { randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { BookingStatus, Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import prisma from '../config/prisma';
import redis from '../config/redis';
import { hashPassword } from '../utils/password';
import { generateTimeSlots } from '../utils/slotGenerator';
import { acquireSlotLock, buildSlotLockKey, releaseSlotLock } from '../utils/slotLock';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HOLD_DURATION_MINUTES = 5;

const slugParamSchema = z.object({
  slug: z.string().trim().toLowerCase().min(1, 'Organization slug is required'),
});

const publicBookingParamSchema = z.object({
  slug: z.string().trim().toLowerCase().min(1, 'Organization slug is required'),
  bookingId: z.string().uuid('Invalid bookingId'),
});

const bookingIdParamSchema = z.object({
  bookingId: z.string().uuid('Invalid bookingId'),
});

const updateBookingStatusSchema = z.object({
  status: z.enum(['COMPLETED', 'CANCELLED']),
});

const holdBookingSchema = z.object({
  serviceId: z.string().uuid('Invalid serviceId'),
  staffId: z.string().uuid('Invalid staffId'),
  startTime: z.string().datetime({ message: 'startTime must be a valid ISO datetime string' }),
  customerName: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(100),
  customerEmail: z.string().trim().toLowerCase().email('Invalid customer email address'),
});

const publicUserSelect = {
  id: true,
  organizationId: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const bookingSelect = {
  id: true,
  organizationId: true,
  serviceId: true,
  staffId: true,
  customerId: true,
  startTime: true,
  endTime: true,
  status: true,
  holdExpiresAt: true,
  razorpayOrderId: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  service: {
    select: {
      id: true,
      name: true,
      description: true,
      durationMinutes: true,
      bufferMinutes: true,
      priceInPaise: true,
      isActive: true,
    },
  },
  customer: {
    select: publicUserSelect,
  },
} satisfies Prisma.BookingSelect;

const bookingWithStaffSelect = {
  ...bookingSelect,
  staff: {
    select: publicUserSelect,
  },
} satisfies Prisma.BookingSelect;

/**
 * Place a 5-minute checkout hold on an available slot using a Redis distributed lock.
 */
export async function holdBooking(req: Request, res: Response): Promise<void> {
  const parsedSlug = slugParamSchema.safeParse(req.params);
  if (!parsedSlug.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedSlug.error.issues,
    });
    return;
  }

  const parsedBody = holdBookingSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedBody.error.issues,
    });
    return;
  }

  const { serviceId, staffId, startTime, customerName, customerEmail } = parsedBody.data;
  const startTimeDate = new Date(startTime);
  const startTimeISO = startTimeDate.toISOString();

  try {
    const organization = await prisma.organization.findUnique({
      where: { slug: parsedSlug.data.slug },
      select: { id: true, slug: true },
    });

    if (!organization) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    const [service, staffMember] = await Promise.all([
      prisma.service.findUnique({
        where: { id: serviceId },
        select: {
          id: true,
          organizationId: true,
          durationMinutes: true,
          bufferMinutes: true,
          isActive: true,
        },
      }),
      prisma.user.findUnique({
        where: { id: staffId },
        select: { id: true, organizationId: true, role: true },
      }),
    ]);

    if (!service || service.organizationId !== organization.id || !service.isActive) {
      res.status(404).json({ error: 'Active service not found in this organization' });
      return;
    }

    if (
      !staffMember ||
      staffMember.organizationId !== organization.id ||
      (staffMember.role !== Role.OWNER && staffMember.role !== Role.STAFF)
    ) {
      res.status(404).json({ error: 'Staff member not found in this organization' });
      return;
    }

    const endTimeDate = new Date(startTimeDate.getTime() + service.durationMinutes * MS_PER_MINUTE);
    const dateStr = startTimeISO.slice(0, 10);
    const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + MS_PER_DAY);
    const dayOfWeek = dayStart.getUTCDay();

    const availability = await prisma.availability.findUnique({
      where: {
        staffId_dayOfWeek: {
          staffId,
          dayOfWeek,
        },
      },
      select: {
        organizationId: true,
        startTime: true,
        endTime: true,
        isAvailable: true,
      },
    });

    if (
      !availability ||
      !availability.isAvailable ||
      availability.organizationId !== organization.id
    ) {
      res.status(400).json({ error: 'Selected time slot is not within staff availability' });
      return;
    }

    const now = new Date();
    const bookedRanges = await prisma.booking.findMany({
      where: {
        organizationId: organization.id,
        staffId,
        startTime: { lt: dayEnd },
        endTime: { gt: dayStart },
        OR: [
          { status: BookingStatus.CONFIRMED },
          {
            status: BookingStatus.HELD,
            holdExpiresAt: { gt: now },
          },
        ],
      },
      select: {
        startTime: true,
        endTime: true,
      },
    });

    const slots = generateTimeSlots({
      workStart: availability.startTime,
      workEnd: availability.endTime,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      bookedRanges,
      dateStr,
    });

    const matchingSlot = slots.find((slot) => slot.startTime === startTimeISO);
    if (!matchingSlot) {
      res.status(400).json({ error: 'Selected startTime is not a valid slot for this service and date' });
      return;
    }

    if (!matchingSlot.available) {
      res.status(409).json({ error: 'Slot is no longer available' });
      return;
    }

    const lockToken = await acquireSlotLock(organization.id, staffId, startTimeISO);
    if (!lockToken) {
      res.status(409).json({ error: 'Slot is currently held by another user' });
      return;
    }

    try {
      const holdNow = new Date();
      const holdExpiresAt = new Date(holdNow.getTime() + HOLD_DURATION_MINUTES * MS_PER_MINUTE);
      const placeholderPasswordHash = await hashPassword(randomUUID());

      const booking = await prisma.$transaction(async (tx) => {
        const customer = await tx.user.upsert({
          where: {
            organizationId_email: {
              organizationId: organization.id,
              email: customerEmail,
            },
          },
          update: {
            name: customerName,
          },
          create: {
            organizationId: organization.id,
            email: customerEmail,
            name: customerName,
            passwordHash: placeholderPasswordHash,
            role: Role.CUSTOMER,
          },
          select: { id: true },
        });

        // Clear any expired HELD, CANCELLED, or EXPIRED record for this exact slot
        // so the unique constraint allows a fresh hold.
        await tx.booking.deleteMany({
          where: {
            organizationId: organization.id,
            staffId,
            startTime: startTimeDate,
            OR: [
              {
                status: BookingStatus.HELD,
                holdExpiresAt: { lte: holdNow },
              },
              {
                status: {
                  in: [BookingStatus.CANCELLED, BookingStatus.EXPIRED],
                },
              },
            ],
          },
        });

        return tx.booking.create({
          data: {
            organizationId: organization.id,
            serviceId: service.id,
            staffId: staffMember.id,
            customerId: customer.id,
            startTime: startTimeDate,
            endTime: endTimeDate,
            status: BookingStatus.HELD,
            holdExpiresAt,
          },
          select: bookingSelect,
        });
      });

      res.status(201).json({
        booking,
        holdExpiresAt,
      });
    } catch (error) {
      try {
        await releaseSlotLock(organization.id, staffId, startTimeISO, lockToken);
      } catch (releaseError) {
        console.error('releaseSlotLock cleanup error:', releaseError);
      }

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res.status(409).json({ error: 'Slot is already booked or held' });
        return;
      }

      throw error;
    }
  } catch (error) {
    console.error('holdBooking error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * List bookings for the authenticated organization (scoped to the staff member when role is STAFF).
 */
export async function listBookings(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const where: Prisma.BookingWhereInput = {
      organizationId: req.user.organizationId,
      ...(req.user.role === Role.STAFF ? { staffId: req.user.userId } : {}),
    };

    const bookings = await prisma.booking.findMany({
      where,
      select: bookingSelect,
      orderBy: { startTime: 'asc' },
    });

    res.status(200).json({ bookings });
  } catch (error) {
    console.error('listBookings error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * Retrieve a single public booking by organization slug and booking ID.
 */
export async function getPublicBooking(req: Request, res: Response): Promise<void> {
  const parsedParams = publicBookingParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedParams.error.issues,
    });
    return;
  }

  const { slug, bookingId } = parsedParams.data;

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
      select: bookingWithStaffSelect,
    });

    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    res.status(200).json({ booking });
  } catch (error) {
    console.error('getPublicBooking error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * Cancel a HELD or CONFIRMED booking from the public booking page and release any active slot lock.
 */
export async function cancelPublicBooking(req: Request, res: Response): Promise<void> {
  const parsedParams = publicBookingParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedParams.error.issues,
    });
    return;
  }

  const { slug, bookingId } = parsedParams.data;

  try {
    const organization = await prisma.organization.findUnique({
      where: { slug },
      select: { id: true },
    });

    if (!organization) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }

    const existingBooking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        organizationId: organization.id,
      },
      select: {
        id: true,
        organizationId: true,
        staffId: true,
        startTime: true,
        status: true,
      },
    });

    if (!existingBooking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    if (
      existingBooking.status === BookingStatus.CANCELLED ||
      existingBooking.status === BookingStatus.EXPIRED
    ) {
      res.status(400).json({ error: 'Booking is already cancelled or expired' });
      return;
    }

    if (existingBooking.status === BookingStatus.COMPLETED) {
      res.status(400).json({ error: 'Completed booking cannot be cancelled' });
      return;
    }

    const isHeld = existingBooking.status === BookingStatus.HELD;

    const booking = await prisma.booking.update({
      where: { id: existingBooking.id },
      data: {
        status: BookingStatus.CANCELLED,
        ...(isHeld ? { holdExpiresAt: null } : {}),
      },
      select: bookingWithStaffSelect,
    });

    if (isHeld) {
      await redis.del(
        buildSlotLockKey(
          existingBooking.organizationId,
          existingBooking.staffId,
          existingBooking.startTime.toISOString()
        )
      );
    }

    res.status(200).json({ booking });
  } catch (error) {
    console.error('cancelPublicBooking error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * Update a booking status to COMPLETED or CANCELLED by an authorized OWNER or assigned STAFF member.
 */
export async function updateBookingStatus(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const parsedParams = bookingIdParamSchema.safeParse(req.params);
  if (!parsedParams.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedParams.error.issues,
    });
    return;
  }

  const parsedBody = updateBookingStatusSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      error: 'Validation failed',
      details: parsedBody.error.issues,
    });
    return;
  }

  const { bookingId } = parsedParams.data;
  const { status } = parsedBody.data;

  try {
    const existingBooking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        organizationId: true,
        staffId: true,
        startTime: true,
        status: true,
        holdExpiresAt: true,
      },
    });

    if (!existingBooking || existingBooking.organizationId !== req.user.organizationId) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    if (req.user.role === Role.STAFF && existingBooking.staffId !== req.user.userId) {
      res.status(403).json({ error: 'Forbidden: you can only update your own bookings' });
      return;
    }

    const isTransitionFromHeld = existingBooking.status === BookingStatus.HELD;

    const booking = await prisma.booking.update({
      where: { id: existingBooking.id },
      data: {
        status: status as BookingStatus,
        ...(isTransitionFromHeld || existingBooking.holdExpiresAt !== null
          ? { holdExpiresAt: null }
          : {}),
      },
      select: bookingWithStaffSelect,
    });

    if (isTransitionFromHeld) {
      await redis.del(
        buildSlotLockKey(
          existingBooking.organizationId,
          existingBooking.staffId,
          existingBooking.startTime.toISOString()
        )
      );
    }

    res.status(200).json({ booking });
  } catch (error) {
    console.error('updateBookingStatus error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}
