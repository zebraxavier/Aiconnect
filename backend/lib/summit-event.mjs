// Event details from the official poster. Server settings can override the date, time, venue, contact and fee.
const poster = {
  name: 'Exploring Agentic AI',
  date: '12 December 2026, Saturday',
  time: '10:00 AM – 4:30 PM',
  venue: 'KGiSL IIM Auditorium',
  contact: 'Mrs. R. Gomathi, +91 87540 98868',
  amount: '150',
};

export function eventInfo(env) {
  const setting = (name, fallback) => String(env[name] || '').trim().slice(0, 120) || fallback;
  return {
    name: poster.name,
    date: setting('EVENT_DATE', poster.date),
    time: setting('EVENT_TIME', poster.time),
    venue: setting('EVENT_VENUE', poster.venue),
    contact: setting('EVENT_CONTACT', poster.contact),
    amount: setting('PAYMENT_AMOUNT', poster.amount),
  };
}
