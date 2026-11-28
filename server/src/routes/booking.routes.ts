import { Router } from 'express';
import { Role } from '@prisma/client';
import { listBookings } from '../controllers/booking.controller';
import { requireAuth, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.get('/', requireAuth, requireRole(Role.OWNER, Role.STAFF), listBookings);

export default router;
