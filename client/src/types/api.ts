export type Role = 'OWNER' | 'STAFF' | 'CUSTOMER' | 'ADMIN';

export type BookingStatus =
  | 'HELD'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'COMPLETED';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface Service {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  priceInPaise: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Staff {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Staff;

export interface TimeSlot {
  startTime: string;
  endTime: string;
  available: boolean;
}

export interface BookingServiceSummary {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  priceInPaise: number;
  isActive: boolean;
}

export interface Booking {
  id: string;
  organizationId: string;
  serviceId: string;
  staffId: string;
  customerId: string;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  holdExpiresAt: string | null;
  razorpayOrderId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  service?: BookingServiceSummary;
  customer?: PublicUser;
  staff?: Staff;
}

export interface CatalogResponse {
  organization: Organization;
  services: Service[];
  staff: Staff[];
}

export interface SlotsResponse {
  date: string;
  dayOfWeek: number;
  serviceId: string;
  staffId: string;
  slots: TimeSlot[];
}

export interface HoldBookingRequest {
  serviceId: string;
  staffId: string;
  startTime: string;
  customerName: string;
  customerEmail: string;
}

export interface BookingResponse {
  booking: Booking;
}

export interface CreateOrderResponse {
  orderId: string;
  amountInPaise: number;
  currency: string;
  keyId?: string;
  bookingId: string;
}

export interface ApiErrorResponse {
  error: string;
  details?: unknown;
}

export interface LoginRequest {
  slug: string;
  email: string;
  password: string;
}

export interface LoginResponse {
  user: Staff;
  organization: Organization;
  token: string;
}

export interface BookingsListResponse {
  bookings: Booking[];
}

export type UpdatableBookingStatus = 'COMPLETED' | 'CANCELLED';

export interface SimulatePaymentResponse {
  status: string;
  bookingId: string;
  paymentId: string;
}

