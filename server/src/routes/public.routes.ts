import { Router } from 'express';
import { holdBooking } from '../controllers/booking.controller';
import { createOrder } from '../controllers/payment.controller';
import { getPublicCatalog, getPublicSlots } from '../controllers/public.controller';

const router = Router();

router.get('/:slug/catalog', getPublicCatalog);
router.get('/:slug/slots', getPublicSlots);
router.post('/:slug/bookings/hold', holdBooking);
router.post('/:slug/bookings/:bookingId/create-order', createOrder);

export default router;
