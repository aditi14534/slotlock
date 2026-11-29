import { Router } from 'express';
import { Role } from '@prisma/client';
import { listBookings, updateBookingStatus } from '../controllers/booking.controller';
import { requireAuth, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.get('/', requireAuth, requireRole(Role.OWNER, Role.STAFF), listBookings);
router.patch(
  '/:bookingId/status',
  requireAuth,
  requireRole(Role.OWNER, Role.STAFF),
  updateBookingStatus
);

export default router;
