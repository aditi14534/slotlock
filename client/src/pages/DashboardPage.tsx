import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  RefreshCw,
  Timer,
  XCircle,
} from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  getClinicBookings,
  getPublicCatalog,
  updateBookingStatus,
} from '../lib/api';
import { formatBookingDate, formatInrFromPaise, formatSlotTime } from '../lib/format';
import type { Booking, BookingStatus, UpdatableBookingStatus } from '../types/api';

type StatusFilter = 'ALL' | BookingStatus;

const STATUS_TABS: StatusFilter[] = [
  'ALL',
  'CONFIRMED',
  'HELD',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
];

const STATUS_BADGE_CLASSES: Record<BookingStatus, string> = {
  CONFIRMED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  HELD: 'bg-amber-50 text-amber-700 ring-amber-200',
  COMPLETED: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  CANCELLED: 'bg-slate-100 text-slate-600 ring-slate-200',
  EXPIRED: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export function DashboardPage() {
  const { isAuthenticated, token, user, organization, logout } = useAuth();

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [staffNamesById, setStaffNamesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<StatusFilter>('ALL');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (isManualRefresh = false) => {
      if (!token) return;

      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const clinicSlug = organization?.slug ?? 'apollo-dental';
        const [bookingsRes, catalogRes] = await Promise.all([
          getClinicBookings(token),
          getPublicCatalog(clinicSlug).catch(() => null),
        ]);

        setBookings(bookingsRes.bookings);

        if (catalogRes) {
          const map: Record<string, string> = {};
          for (const member of catalogRes.staff) {
            map[member.id] = member.name;
          }
          setStaffNamesById(map);
        }
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to load clinic bookings.';
        setError(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, organization?.slug, logout],
  );

  useEffect(() => {
    if (isAuthenticated && token) {
      void loadDashboard(false);
    }
  }, [isAuthenticated, token, loadDashboard]);

  const metrics = useMemo(() => {
    let confirmedRevenuePaise = 0;
    let activeHolds = 0;
    let completedVisits = 0;

    for (const b of bookings) {
      if (b.status === 'CONFIRMED' || b.status === 'COMPLETED') {
        confirmedRevenuePaise += b.service?.priceInPaise ?? 0;
      }
      if (b.status === 'HELD') {
        activeHolds += 1;
      }
      if (b.status === 'COMPLETED') {
        completedVisits += 1;
      }
    }

    return {
      totalBookings: bookings.length,
      confirmedRevenuePaise,
      activeHolds,
      completedVisits,
    };
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    if (activeFilter === 'ALL') return bookings;
    return bookings.filter((b) => b.status === activeFilter);
  }, [bookings, activeFilter]);

  if (!isAuthenticated || !token || !user) {
    return <Navigate to="/login" replace />;
  }

  async function handleStatusAction(bookingId: string, status: UpdatableBookingStatus) {
    if (!token) return;
    setUpdatingId(bookingId);
    setError(null);

    try {
      const { booking: updated } = await updateBookingStatus(token, bookingId, status);
      setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Failed to update booking status.';
      setError(message);
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {organization?.name ?? 'Clinic'} Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-700">{user.name}</span> (
            {user.role})
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Metric Cards */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Bookings</span>
            <CalendarCheck2 className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{metrics.totalBookings}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Confirmed Revenue</span>
            <IndianRupee className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatInrFromPaise(metrics.confirmedRevenuePaise)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active Holds</span>
            <Timer className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{metrics.activeHolds}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Completed Visits</span>
            <CheckCircle2 className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{metrics.completedVisits}</p>
        </div>
      </section>

      {/* Filter Tabs */}
      <div className="mt-8 flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((status) => {
          const isActive = activeFilter === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setActiveFilter(status)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                isActive
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {status}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Bookings Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No bookings found for status <span className="font-semibold">{activeFilter}</span>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Patient</th>
                  <th className="px-5 py-3.5">Service & Fee</th>
                  <th className="px-5 py-3.5">Assigned Doctor</th>
                  <th className="px-5 py-3.5">Date & Time (UTC)</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.map((booking) => {
                  const doctorName =
                    booking.staff?.name ??
                    staffNamesById[booking.staffId] ??
                    (user.id === booking.staffId ? user.name : booking.staffId.slice(0, 8));
                  const canAct = booking.status === 'CONFIRMED' || booking.status === 'HELD';
                  const isUpdating = updatingId === booking.id;

                  return (
                    <tr key={booking.id} className="transition hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">
                          {booking.customer?.name ?? 'Patient'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {booking.customer?.email ?? '—'}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">
                          {booking.service?.name ?? 'Appointment'}
                        </p>
                        <p className="text-xs font-semibold text-slate-600">
                          {booking.service
                            ? formatInrFromPaise(booking.service.priceInPaise)
                            : '—'}
                        </p>
                      </td>

                      <td className="px-5 py-4 text-slate-700">{doctorName}</td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">
                          {formatBookingDate(booking.startTime)}
                        </p>
                        <p className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Clock className="h-3 w-3" />
                          {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                            STATUS_BADGE_CLASSES[booking.status]
                          }`}
                        >
                          {booking.status}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-right">
                        {canAct ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleStatusAction(booking.id, 'COMPLETED')}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              Mark Completed
                            </button>

                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => void handleStatusAction(booking.id, 'CANCELLED')}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5 text-rose-500" />
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
