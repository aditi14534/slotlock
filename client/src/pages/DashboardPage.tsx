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
  CONFIRMED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  HELD: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  COMPLETED: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  CANCELLED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  EXPIRED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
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
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
            {organization?.name ?? 'Clinic'} Dashboard
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Signed in as <span className="font-medium text-zinc-200">{user.name}</span> (
            {user.role})
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-zinc-800/90 bg-zinc-950 px-4 py-2 text-sm font-semibold text-zinc-200 shadow-sm transition hover:border-indigo-500/40 hover:text-zinc-100 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary Metric Cards */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-5 shadow-sm transition hover:border-indigo-500/40">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Total Bookings</span>
            <CalendarCheck2 className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-100">{metrics.totalBookings}</p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-5 shadow-sm transition hover:border-indigo-500/40">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Confirmed Revenue</span>
            <IndianRupee className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-100">
            {formatInrFromPaise(metrics.confirmedRevenuePaise)}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-5 shadow-sm transition hover:border-indigo-500/40">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Active Holds</span>
            <Timer className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-100">{metrics.activeHolds}</p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-5 shadow-sm transition hover:border-indigo-500/40">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Completed Visits</span>
            <CheckCircle2 className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-zinc-100">{metrics.completedVisits}</p>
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
                  ? 'bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-950/60 hover:from-indigo-500 hover:to-violet-500'
                  : 'border border-zinc-800/90 bg-zinc-950 text-zinc-400 hover:border-indigo-500/40 hover:text-zinc-100'
              }`}
            >
              {status}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/15 p-3.5 text-sm text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Bookings Table */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#09090E] shadow-sm">
        {loading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-zinc-900" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="p-12 text-center text-sm text-zinc-400">
            No bookings found for status <span className="font-semibold text-zinc-200">{activeFilter}</span>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] divide-y divide-zinc-800/90 text-left text-sm">
              <thead className="bg-black text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-5 py-3.5">Patient</th>
                  <th className="px-5 py-3.5">Service & Fee</th>
                  <th className="px-5 py-3.5">Assigned Doctor</th>
                  <th className="px-5 py-3.5">Date & Time (UTC)</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredBookings.map((booking) => {
                  const doctorName =
                    booking.staff?.name ??
                    staffNamesById[booking.staffId] ??
                    (user.id === booking.staffId ? user.name : booking.staffId.slice(0, 8));
                  const canAct = booking.status === 'CONFIRMED' || booking.status === 'HELD';
                  const isUpdating = updatingId === booking.id;

                  return (
                    <tr key={booking.id} className="transition hover:bg-indigo-500/5">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-zinc-100">
                          {booking.customer?.name ?? 'Patient'}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {booking.customer?.email ?? '—'}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-zinc-100">
                          {booking.service?.name ?? 'Appointment'}
                        </p>
                        <p className="text-xs font-semibold text-zinc-400">
                          {booking.service
                            ? formatInrFromPaise(booking.service.priceInPaise)
                            : '—'}
                        </p>
                      </td>

                      <td className="px-5 py-4 text-zinc-300">{doctorName}</td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-zinc-100">
                          {formatBookingDate(booking.startTime)}
                        </p>
                        <p className="inline-flex items-center gap-1 text-xs text-zinc-400">
                          <Clock className="h-3 w-3 text-indigo-400" />
                          {formatSlotTime(booking.startTime)} – {formatSlotTime(booking.endTime)}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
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
                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-indigo-950/60 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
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
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/90 bg-zinc-950 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 transition hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5 text-rose-400" />
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-600">—</span>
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
