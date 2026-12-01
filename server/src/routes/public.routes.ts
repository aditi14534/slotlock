import { Router } from 'express';
import {
  cancelPublicBooking,
  getPublicBooking,
  holdBooking,
} from '../controllers/booking.controller';
import { createOrder, simulatePayment } from '../controllers/payment.controller';
import { getPublicCatalog, getPublicSlots } from '../controllers/public.controller';

const router = Router();

router.get('/:slug/catalog', getPublicCatalog);
router.get('/:slug/slots', getPublicSlots);
router.post('/:slug/bookings/hold', holdBooking);
router.get('/:slug/bookings/:bookingId', getPublicBooking);
router.post('/:slug/bookings/:bookingId/cancel', cancelPublicBooking);
router.post('/:slug/bookings/:bookingId/create-order', createOrder);
router.post('/:slug/bookings/:bookingId/simulate-payment', simulatePayment);

export default router;
