import { Router } from 'express';
import { holdBooking } from '../controllers/booking.controller';
import { getPublicCatalog, getPublicSlots } from '../controllers/public.controller';

const router = Router();

router.get('/:slug/catalog', getPublicCatalog);
router.get('/:slug/slots', getPublicSlots);
router.post('/:slug/bookings/hold', holdBooking);

export default router;
