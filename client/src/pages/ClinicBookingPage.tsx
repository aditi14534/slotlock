import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, getPublicCatalog, getPublicSlots, holdBooking } from '../lib/api';
import { formatInrFromPaise, formatSlotTime } from '../lib/format';
import type { CatalogResponse, Service, Staff, TimeSlot } from '../types/api';

interface DateOption {
  dateStr: string;
  weekday: string;
  dayNum: string;
  month: string;
}

function buildUpcomingDates(days = 14): DateOption[] {
  const result: DateOption[] = [];
  const now = new Date();
  const baseUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  for (let i = 0; i < days; i += 1) {
    const d = new Date(baseUtc + i * 24 * 60 * 60 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    result.push({
      dateStr,
      weekday: new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(d),
      dayNum: new Intl.DateTimeFormat('en-IN', { day: '2-digit', timeZone: 'UTC' }).format(d),
      month: new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(d),
    });
  }

  return result;
}

export function ClinicBookingPage() {
  const { slug = 'apollo-dental' } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  const dateOptions = useMemo(() => buildUpcomingDates(14), []);

  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<Staff | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0]?.dateStr ?? '');

  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    setSelectedService(null);
    setSelectedStaff(null);
    setSelectedSlot(null);
    setSlots([]);

    getPublicCatalog(slug)
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        if (data.services.length > 0) {
          setSelectedService(data.services[0]);
        }
        if (data.staff.length > 0) {
          setSelectedStaff(data.staff[0]);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Unable to load clinic catalog right now.';
        setCatalogError(message);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const fetchSlots = useCallback(
    async (serviceId: string, staffId: string, date: string) => {
      setSlotsLoading(true);
      setSlotsError(null);
      try {
        const res = await getPublicSlots(slug, { serviceId, staffId, date });
        setSlots(res.slots);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Failed to load available time slots.';
        setSlotsError(message);
        setSlots([]);
      } finally {
        setSlotsLoading(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    if (!selectedService || !selectedStaff || dateOptions.length === 0) {
      return;
    }

    let active = true;

    async function ensureWorkingDateSelected() {
      const todayStr = dateOptions[0].dateStr;
      try {
        const todayRes = await getPublicSlots(slug, {
          serviceId: selectedService!.id,
          staffId: selectedStaff!.id,
          date: todayStr,
        });
        if (!active || todayRes.slots.length > 0) {
          return;
        }

        for (let i = 1; i < dateOptions.length; i += 1) {
          const candidate = dateOptions[i].dateStr;
          const res = await getPublicSlots(slug, {
            serviceId: selectedService!.id,
            staffId: selectedStaff!.id,
            date: candidate,
          });
          if (!active) return;
          if (res.slots.length > 0) {
            setSelectedDate(candidate);
            return;
          }
        }
      } catch {
        // Ignore probing errors; the main slots effect handles error display.
      }
    }

    void ensureWorkingDateSelected();

    return () => {
      active = false;
    };
  }, [slug, selectedService, selectedStaff, dateOptions]);

  useEffect(() => {
    if (!selectedService || !selectedStaff || !selectedDate) {
      setSlots([]);
      setSelectedSlot(null);
      return;
    }

    let active = true;
    setSelectedSlot(null);
    setSlotsLoading(true);
    setSlotsError(null);

    getPublicSlots(slug, {
      serviceId: selectedService.id,
      staffId: selectedStaff.id,
      date: selectedDate,
    })
      .then((res) => {
        if (!active) return;
        setSlots(res.slots);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Failed to load available time slots.';
        setSlotsError(message);
        setSlots([]);
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, selectedService, selectedStaff, selectedDate]);

  async function handleHoldSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedService || !selectedStaff || !selectedSlot) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const { booking } = await holdBooking(slug, {
        serviceId: selectedService.id,
        staffId: selectedStaff.id,
        startTime: selectedSlot.startTime,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
      });

      navigate(`/c/${slug}/checkout/${booking.id}`);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setSubmitError(
          'That slot was just reserved by another patient. Availability has been refreshed—please pick another time.',
        );
        setSelectedSlot(null);
        await fetchSlots(selectedService.id, selectedStaff.id, selectedDate);
      } else {
        const message =
          err instanceof Error ? err.message : 'Could not place a hold on this slot.';
        setSubmitError(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (catalogLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="animate-pulse space-y-6">
          <div className="h-28 rounded-2xl border border-zinc-800/90 bg-zinc-950" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="h-32 rounded-2xl border border-zinc-800/90 bg-zinc-950" />
            <div className="h-32 rounded-2xl border border-zinc-800/90 bg-zinc-950" />
          </div>
          <div className="h-44 rounded-2xl border border-zinc-800/90 bg-zinc-950" />
        </div>
      </div>
    );
  }

  if (catalogError || !catalog) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/15 p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-3 text-xl font-semibold text-zinc-100">Clinic Unavailable</h1>
          <p className="mt-1.5 text-sm text-rose-300">
            {catalogError ?? 'We could not find this clinic.'}
          </p>
        </div>
      </div>
    );
  }

  const { organization, services, staff } = catalog;
  const canSubmit =
    Boolean(selectedService && selectedStaff && selectedSlot) &&
    customerName.trim().length >= 2 &&
    customerEmail.trim().length > 0 &&
    !submitting;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {/* Clinic Hero */}
      <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-[#0A0818] via-indigo-950/70 to-black p-6 shadow-xl shadow-black/40 sm:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              5-Minute Atomic Slot Hold
            </span>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
              {organization.name}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-zinc-400">
              <MapPin className="h-4 w-4 text-indigo-400" />
              <span>Timezone: {organization.timezone}</span>
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/90 bg-black/60 px-4 py-3 text-sm text-zinc-300">
            Select a service, specialist, and time slot to lock your appointment for checkout.
          </div>
        </div>
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          {/* Step 1: Select Service */}
          <section className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-6 shadow-sm">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-xs font-bold text-white">
                1
              </span>
              <h2 className="text-lg font-semibold text-zinc-100">Select Service</h2>
            </div>

            {services.length === 0 ? (
              <p className="mt-4 text-sm text-zinc-400">No active services available.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {services.map((service) => {
                  const isSelected = selectedService?.id === service.id;
                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => setSelectedService(service)}
                      className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 ring-2 ring-indigo-500/25'
                          : 'border-zinc-800/90 bg-zinc-950 hover:border-indigo-500/40'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-zinc-100">{service.name}</h3>
                          {isSelected && (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-indigo-400" />
                          )}
                        </div>
                        {service.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                            {service.description}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3 text-sm">
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <Clock className="h-3.5 w-3.5 text-zinc-500" />
                          {service.durationMinutes} min
                        </span>
                        <span className="font-bold text-zinc-100">
                          {formatInrFromPaise(service.priceInPaise)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 2: Select Specialist */}
          <section className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-6 shadow-sm">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-xs font-bold text-white">
                2
              </span>
              <h2 className="text-lg font-semibold text-zinc-100">Select Specialist</h2>
            </div>

            {staff.length === 0 ? (
              <p className="mt-4 text-sm text-zinc-400">No specialists available.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {staff.map((member) => {
                  const isSelected = selectedStaff?.id === member.id;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => setSelectedStaff(member)}
                      className={`flex items-center gap-3.5 rounded-xl border p-4 text-left transition ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 ring-2 ring-indigo-500/25'
                          : 'border-zinc-800/90 bg-zinc-950 hover:border-indigo-500/40'
                      }`}
                    >
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                          isSelected
                            ? 'bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-white'
                            : 'border border-zinc-800 bg-black text-zinc-400'
                        }`}
                      >
                        <Stethoscope className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-zinc-100">{member.name}</p>
                        <p className="truncate text-xs text-zinc-400">{member.role}</p>
                      </div>
                      {isSelected && <CheckCircle2 className="h-5 w-5 shrink-0 text-indigo-400" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 3: Select Date & Time Slot */}
          <section className="rounded-2xl border border-zinc-800/90 bg-[#09090E] p-6 shadow-sm">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-xs font-bold text-white">
                3
              </span>
              <h2 className="text-lg font-semibold text-zinc-100">Select Date & Time</h2>
            </div>

            <div className="mt-4 flex gap-2 overflow-x-auto pb-2">
              {dateOptions.map((d) => {
                const isSelected = selectedDate === d.dateStr;
                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(d.dateStr)}
                    className={`flex min-w-[4.5rem] shrink-0 flex-col items-center rounded-xl border px-3 py-2.5 transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 shadow-sm'
                        : 'border-zinc-800/90 bg-zinc-950 text-zinc-300 hover:border-indigo-500/40'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-medium uppercase ${
                        isSelected ? 'text-indigo-300' : 'text-zinc-500'
                      }`}
                    >
                      {d.weekday}
                    </span>
                    <span className="mt-0.5 text-base font-bold">{d.dayNum}</span>
                    <span
                      className={`text-[11px] ${
                        isSelected ? 'text-indigo-300' : 'text-zinc-400'
                      }`}
                    >
                      {d.month}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-indigo-400" />
                  Available slots for {selectedDate} (UTC)
                </span>
              </div>

              {slotsLoading ? (
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="h-10 animate-pulse rounded-lg bg-zinc-900" />
                  ))}
                </div>
              ) : slotsError ? (
                <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-300">
                  {slotsError}
                </div>
              ) : slots.length === 0 ? (
                <div className="mt-3 rounded-xl border border-zinc-800/90 bg-black p-4 text-center text-sm text-zinc-400">
                  No working hours scheduled for this specialist on {selectedDate}. Try another date
                  (e.g. Monday).
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {slots.map((slot) => {
                    const isSelected = selectedSlot?.startTime === slot.startTime;
                    if (!slot.available) {
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          disabled
                          className="cursor-not-allowed rounded-lg border border-zinc-900 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-600 line-through"
                        >
                          {formatSlotTime(slot.startTime)}
                        </button>
                      );
                    }

                    return (
                      <button
                        key={slot.startTime}
                        type="button"
                        onClick={() => {
                          setSelectedSlot(slot);
                          setSubmitError(null);
                        }}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200 shadow-sm'
                            : 'border-zinc-800/90 bg-zinc-950 text-zinc-200 hover:border-indigo-500/40'
                        }`}
                      >
                        {formatSlotTime(slot.startTime)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Step 4: Patient Details & Hold Summary */}
        <aside className="lg:col-span-1">
          <form
            onSubmit={handleHoldSubmit}
            className="sticky top-24 rounded-2xl border border-zinc-800/90 bg-[#09090E] p-6 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 text-xs font-bold text-white">
                4
              </span>
              <h2 className="text-lg font-semibold text-zinc-100">Patient Details</h2>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-zinc-800/90 bg-black p-3.5 text-xs text-zinc-400">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Service</span>
                <span className="font-semibold text-zinc-100">
                  {selectedService?.name ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Specialist</span>
                <span className="font-semibold text-zinc-100">
                  {selectedStaff?.name ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Date & Time</span>
                <span className="font-semibold text-zinc-100">
                  {selectedSlot
                    ? `${selectedDate} · ${formatSlotTime(selectedSlot.startTime)}`
                    : 'Select a slot'}
                </span>
              </div>
              <div className="flex justify-between gap-2 border-t border-zinc-800/90 pt-2 text-sm">
                <span className="font-medium text-zinc-300">Consultation Fee</span>
                <span className="font-bold text-indigo-300">
                  {selectedService ? formatInrFromPaise(selectedService.priceInPaise) : '—'}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="customerName"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Full Name *
                </label>
                <div className="relative mt-1">
                  <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                  <input
                    id="customerName"
                    type="text"
                    required
                    minLength={2}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Aditi Verma"
                    className="w-full rounded-xl border border-zinc-800 bg-black py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="customerEmail"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Email Address *
                </label>
                <input
                  id="customerEmail"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="aditi@example.com"
                  className="mt-1 w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
                />
              </div>

              <div>
                <label
                  htmlFor="customerPhone"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Phone Number (Optional)
                </label>
                <input
                  id="customerPhone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="mt-1 w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25"
                />
              </div>
            </div>

            {submitError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 p-3 text-xs text-amber-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>{submitError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/60 transition hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Locking Slot...
                </>
              ) : (
                'Hold Slot & Continue to Checkout'
              )}
            </button>

            <p className="mt-3 text-center text-[11px] text-zinc-500">
              Your slot is reserved for 5 minutes while you complete payment.
            </p>
          </form>
        </aside>
      </div>
    </div>
  );
}
