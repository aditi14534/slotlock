import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Clock,
  CreditCard,
  Loader2,
  Receipt,
  Stethoscope,
  Timer,
  XCircle,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  cancelPublicBooking,
  createBookingOrder,
  getPublicBooking,
  getPublicCatalog,
  simulateBookingPayment,
} from '../lib/api';
import {
  formatBookingDate,
  formatCountdown,
  formatInrFromPaise,
  formatSlotTime,
} from '../lib/format';
import type { Booking, CreateOrderResponse, Organization } from '../types/api';

function computeRemainingMs(holdExpiresAt: string | null): number {
  if (!holdExpiresAt) return 0;
  return Math.max(0, Date.parse(holdExpiresAt) - Date.now());
}

export function BookingCheckoutPage() {
  const { slug = 'apollo-dental', bookingId = '' } = useParams<{
    slug: string;
    bookingId: string;
  }>();
  const navigate = useNavigate();

  const [booking, setBooking] = useState<Booking | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [remainingMs, setRemainingMs] = useState<number>(0);

  const [orderInfo, setOrderInfo] = useState<CreateOrderResponse | null>(null);
  const [paying, setPaying] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!bookingId) {
      setError('Missing booking ID.');
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      getPublicBooking(slug, bookingId),
      getPublicCatalog(slug).catch(() => null),
    ])
      .then(([bookingRes, catalogRes]) => {
        if (!active) return;
        setBooking(bookingRes.booking);
        setRemainingMs(computeRemainingMs(bookingRes.booking.holdExpiresAt));
        if (catalogRes) {
          setOrganization(catalogRes.organization);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Unable to load booking details.';
        setError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, bookingId]);

  useEffect(() => {
    if (!booking || booking.status !== 'HELD' || !booking.holdExpiresAt) {
      return;
    }

    const updateRemaining = () => {
      setRemainingMs(computeRemainingMs(booking.holdExpiresAt));
    };

    updateRemaining();
    const timerId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timerId);
  }, [booking]);

  async function handleProceedToPay() {
    if (!booking) return;
    setPaying(true);
    setActionError(null);

    try {
      const order = await createBookingOrder(slug, booking.id);
      setOrderInfo(order);
      setBooking((prev) => (prev ? { ...prev, razorpayOrderId: order.orderId } : prev));
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to initialize payment order.';
      setActionError(message);
    } finally {
      setPaying(false);
    }
  }

  async function handleCancelHold() {
    if (!booking) return;
    setCancelling(true);
    setActionError(null);

    try {
      await cancelPublicBooking(slug, booking.id);
      navigate(`/c/${slug}`, { replace: true });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to cancel and release this slot.';
      setActionError(message);
      setCancelling(false);
    }
  }

  async function handleSimulatePayment() {
    if (!booking) return;
    setSimulating(true);
    setActionError(null);

    try {
      await simulateBookingPayment(slug, booking.id);
      const refreshed = await getPublicBooking(slug, booking.id);
      setBooking(refreshed.booking);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to simulate payment capture.';
      setActionError(message);
    } finally {
      setSimulating(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="animate-pulse space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="h-8 w-48 rounded-lg bg-slate-200" />
          <div className="h-24 rounded-xl bg-slate-200" />
          <div className="h-32 rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-3 text-xl font-semibold text-slate-900">Booking Not Found</h1>
          <p className="mt-1.5 text-sm text-rose-700">
            {error ?? 'We could not find this booking.'}
          </p>
          <Link
            to={`/c/${slug}`}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Clinic
          </Link>
        </div>
      </div>
    );
  }

  const clinicName = organization?.name ?? slug;
  const serviceName = booking.service?.name ?? 'Appointment';
  const doctorName = booking.staff?.name ?? 'Assigned Specialist';
  const amountInPaise = orderInfo?.amountInPaise ?? booking.service?.priceInPaise ?? 0;

  const isExpired =
    booking.status === 'EXPIRED' || (booking.status === 'HELD' && remainingMs <= 0);

  if (isExpired) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Timer className="h-7 w-7" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            Hold Expired — Slot Released
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Your 5-minute reservation for <span className="font-semibold">{serviceName}</span>{' '}
            with <span className="font-semibold">{doctorName}</span> has timed out, and the slot
            is now open for other patients.
          </p>
          <Link
            to={`/c/${slug}`}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Choose Another Time Slot
          </Link>
        </div>
      </div>
    );
  }

  if (booking.status === 'CANCELLED') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <XCircle className="h-7 w-7" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Booking Cancelled</h1>
          <p className="mt-2 text-sm text-slate-600">
            This appointment hold has been cancelled and the slot was released.
          </p>
          <Link
            to={`/c/${slug}`}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to {clinicName}
          </Link>
        </div>
      </div>
    );
  }

  if (booking.status === 'CONFIRMED' || booking.status === 'COMPLETED') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
          <div className="bg-emerald-600 px-6 py-6 text-white">
            <div className="flex items-center gap-3">
              <BadgeCheck className="h-8 w-8 shrink-0" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
                  Confirmed Appointment Pass
                </p>
                <h1 className="text-2xl font-bold">{clinicName}</h1>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="grid gap-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">Booking ID</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                  {booking.id}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Payment Reference</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                  {booking.razorpayOrderId ?? 'Confirmed'}
                </p>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="flex justify-between py-3">
                <dt className="text-slate-500">Service</dt>
                <dd className="font-semibold text-slate-900">{serviceName}</dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-slate-500">Specialist</dt>
                <dd className="font-semibold text-slate-900">{doctorName}</dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-slate-500">Date</dt>
                <dd className="font-semibold text-slate-900">
                  {formatBookingDate(booking.startTime)}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-slate-500">Time (UTC)</dt>
                <dd className="font-semibold text-slate-900">
                  {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-slate-500">Amount Paid</dt>
                <dd className="font-bold text-emerald-700">
                  {formatInrFromPaise(amountInPaise)}
                </dd>
              </div>
            </dl>

            <Link
              to={`/c/${slug}`}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Book Another Appointment
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // HELD status — active checkout with live MM:SS countdown
  const isUrgent = remainingMs < 60_000;

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <Link
        to={`/c/${slug}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {clinicName}
      </Link>

      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Live Countdown Banner */}
        <div
          className={`flex items-center justify-between px-6 py-4 ${
            isUrgent
              ? 'border-b border-rose-200 bg-rose-50 text-rose-900'
              : 'border-b border-indigo-100 bg-indigo-50 text-indigo-950'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Timer
              className={`h-5 w-5 ${isUrgent ? 'text-rose-600' : 'text-indigo-600'}`}
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider opacity-75">
                Slot Reserved For Checkout
              </p>
              <p className="text-xs opacity-80">
                Complete payment before the hold timer expires
              </p>
            </div>
          </div>

          <span
            className={`rounded-xl px-3.5 py-1.5 font-mono text-xl font-bold tracking-tight ${
              isUrgent ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'
            }`}
          >
            {formatCountdown(remainingMs)}
          </span>
        </div>

        {/* Booking Summary */}
        <div className="p-6">
          <h1 className="text-xl font-bold text-slate-900">Appointment Summary</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Booking ID: <span className="font-mono">{booking.id}</span>
          </p>

          <div className="mt-5 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <div className="flex items-start gap-3">
              <Stethoscope className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <p className="text-xs text-slate-500">Clinic & Specialist</p>
                <p className="text-sm font-semibold text-slate-900">{doctorName}</p>
                <p className="text-xs text-slate-600">{clinicName}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <p className="text-xs text-slate-500">Date & Time (UTC)</p>
                <p className="text-sm font-semibold text-slate-900">
                  {formatBookingDate(booking.startTime)}
                </p>
                <p className="text-xs text-slate-600">
                  {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <p className="text-xs text-slate-500">Service</p>
                <p className="text-sm font-semibold text-slate-900">{serviceName}</p>
                {booking.service && (
                  <p className="text-xs text-slate-600">
                    {booking.service.durationMinutes} minutes
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <p className="text-xs text-slate-500">Total Payable</p>
                <p className="text-lg font-bold text-slate-900">
                  {formatInrFromPaise(amountInPaise)}
                </p>
              </div>
            </div>
          </div>

          {orderInfo && (
            <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                <BadgeCheck className="h-5 w-5 text-emerald-600" />
                <span>Razorpay Order Created</span>
              </div>
              <dl className="mt-3 space-y-1.5 text-xs text-emerald-900">
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Order ID</dt>
                  <dd className="font-mono font-semibold">{orderInfo.orderId}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Amount</dt>
                  <dd className="font-semibold">
                    {formatInrFromPaise(orderInfo.amountInPaise)} ({orderInfo.currency})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Status</dt>
                  <dd className="font-semibold">Awaiting Razorpay payment capture</dd>
                </div>
              </dl>

              {orderInfo.keyId?.startsWith('rzp_test_placeholder') && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3.5">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                        Sandbox Mode
                      </p>
                      <p className="mt-0.5 text-xs text-amber-700">
                        Placeholder Razorpay key detected. Simulate a captured webhook to test
                        confirmation.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSimulatePayment}
                      disabled={simulating || paying || cancelling}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {simulating ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Simulating...
                        </>
                      ) : (
                        'Simulate Successful Razorpay Payment'
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {actionError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={handleProceedToPay}
              disabled={paying || cancelling}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {paying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Payment Order...
                </>
              ) : (
                <>
                  <CreditCard className="h-4 w-4" />
                  {orderInfo ? 'Order Ready — Refresh Order' : 'Proceed to Pay'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleCancelHold}
              disabled={cancelling || paying}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {cancelling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Releasing Slot...
                </>
              ) : (
                'Cancel & Release Slot'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
