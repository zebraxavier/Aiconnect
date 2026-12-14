const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const workshopDates = [
  '2026-12-19',
  '2027-01-09',
  '2027-01-23',
  '2027-01-30',
  '2027-02-06',
  '2027-02-13',
  '2027-02-20',
  '2027-02-27',
  '2027-03-06',
].map(value => ({ value, label: dateFormat.format(new Date(value)) }));

export const workshopDateSummary = `${workshopDates.length} Saturdays, ${workshopDates[0].label} – ${workshopDates.at(-1).label}`;
export const workshopCapacity = 150;

export function workshopDateLabel(value) {
  return workshopDates.find(date => date.value === value)?.label || value || '';
}

export function registrationDates(event) {
  return event.dates || [{ value: event.date, label: event.date }];
}

// Booking for a workshop closes at midnight IST as its day begins.
export function bookingOpen(value, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return Boolean(value);
  return now < Date.parse(`${value}T00:00:00+05:30`);
}

// Tests outside production can pin the booking clock with SUMMIT_TEST_NOW.
export const bookingClock = env => (typeof env.NOW === 'function' ? env.NOW() : Date.now());

// Server settings can override the schedule, time, venue, contact and fee.
const poster = {
  name: 'Exploring Agentic AI',
  time: '10:00 AM – 4:30 PM',
  venue: 'KGiSL IIM Auditorium',
  contact: 'Mrs. R. Gomathi, +91 87540 98868',
  amount: '150',
};

export function eventInfo(env) {
  const setting = (name, fallback) => String(env[name] || '').trim().slice(0, 120) || fallback;
  const dateOverride = setting('EVENT_DATE', '');
  return {
    name: poster.name,
    date: dateOverride || workshopDateSummary,
    dates: dateOverride ? undefined : workshopDates,
    time: setting('EVENT_TIME', poster.time),
    venue: setting('EVENT_VENUE', poster.venue),
    contact: setting('EVENT_CONTACT', poster.contact),
    amount: setting('PAYMENT_AMOUNT', poster.amount),
  };
}
