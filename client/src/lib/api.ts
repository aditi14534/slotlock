import type {
  ApiErrorResponse,
  BookingResponse,
  BookingsListResponse,
  CatalogResponse,
  CreateOrderResponse,
  HoldBookingRequest,
  LoginResponse,
  SimulatePaymentResponse,
  SlotsResponse,
  UpdatableBookingStatus,
} from '../types/api';

const rawApiBaseUrl = (import.meta.env.VITE_API_URL ?? '').trim();
const API_BASE_URL = rawApiBaseUrl.replace(/\/+$/, '').replace(/\/api$/, '');

function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * Error thrown when an API request fails with a non-2xx HTTP status.
 */
export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(buildApiUrl(path), {
    ...init,
    headers,
  });

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.toLowerCase().includes('application/json');
  const payload = isJson ? ((await response.json()) as unknown) : null;

  if (!response.ok) {
    const errorBody = payload as Partial<ApiErrorResponse> | null;
    const message = errorBody?.error || `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status, errorBody?.details);
  }

  if (!isJson || payload === null) {
    throw new ApiError(
      `Expected JSON response from API, received ${contentType || 'unknown content type'}`,
      response.status,
    );
  }

  return payload as T;
}

export function getPublicCatalog(slug: string): Promise<CatalogResponse> {
  return apiRequest<CatalogResponse>(`/api/public/${encodeURIComponent(slug)}/catalog`);
}

export function getPublicSlots(
  slug: string,
  params: { staffId: string; serviceId: string; date: string },
): Promise<SlotsResponse> {
  const query = new URLSearchParams({
    staffId: params.staffId,
    serviceId: params.serviceId,
    date: params.date,
  });
  return apiRequest<SlotsResponse>(
    `/api/public/${encodeURIComponent(slug)}/slots?${query.toString()}`,
  );
}

export function holdBooking(
  slug: string,
  payload: HoldBookingRequest,
): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(`/api/public/${encodeURIComponent(slug)}/bookings/hold`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getPublicBooking(slug: string, bookingId: string): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(
    `/api/public/${encodeURIComponent(slug)}/bookings/${encodeURIComponent(bookingId)}`,
  );
}

export function cancelPublicBooking(slug: string, bookingId: string): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(
    `/api/public/${encodeURIComponent(slug)}/bookings/${encodeURIComponent(bookingId)}/cancel`,
    { method: 'POST' },
  );
}

export function createBookingOrder(
  slug: string,
  bookingId: string,
): Promise<CreateOrderResponse> {
  return apiRequest<CreateOrderResponse>(
    `/api/public/${encodeURIComponent(slug)}/bookings/${encodeURIComponent(bookingId)}/create-order`,
    { method: 'POST' },
  );
}

export function simulateBookingPayment(
  slug: string,
  bookingId: string,
): Promise<SimulatePaymentResponse> {
  return apiRequest<SimulatePaymentResponse>(
    `/api/public/${encodeURIComponent(slug)}/bookings/${encodeURIComponent(bookingId)}/simulate-payment`,
    { method: 'POST' },
  );
}

export function loginUser(
  email: string,
  password: string,
  slug = 'apollo-dental',
): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ slug, email, password }),
  });
}

export function getClinicBookings(token: string): Promise<BookingsListResponse> {
  return apiRequest<BookingsListResponse>('/api/bookings', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export function updateBookingStatus(
  token: string,
  bookingId: string,
  status: UpdatableBookingStatus,
): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(
    `/api/bookings/${encodeURIComponent(bookingId)}/status`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status }),
    },
  );
}

