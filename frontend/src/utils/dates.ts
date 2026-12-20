import { ETHIOPIAN_MONTHS, ETHIOPIAN_MONTHS_LATIN, toEthiopian } from '@blp/shared';
import { dateLocale, getCalendar, getLang, translate } from '../i18n/index';
// Dates as 'YYYY-MM-DD' in the phone's own time zone.
const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => isoOf(new Date());
export const parseISO = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDaysISO = (s: string, n: number) => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
export const startOfWeekISO = (s: string) => {
  const d = parseISO(s);
  const dow = (d.getDay() + 6) % 7; // Monday first
  d.setDate(d.getDate() - dow);
  return isoOf(d);
};

type DateOpts = { weekday?: 'short' | 'long'; month?: 'short' | 'long'; year?: boolean | 'auto' };

/** An Ethiopian month name in the person's language. */
export const ethiopianMonthName = (m: number) => (getLang() === 'am' ? ETHIOPIAN_MONTHS[m - 1] : ETHIOPIAN_MONTHS_LATIN[m - 1]);
const ecYearText = (y: number) => (getLang() === 'am' ? `${y} ዓ.ም` : `${y} E.C.`);

function gregorianText(iso: string, o: DateOpts, withWeekday = true) {
  const d = parseISO(iso);
  const year = o.year === 'auto' ? d.getFullYear() !== new Date().getFullYear() : !!o.year;
  return d.toLocaleDateString(dateLocale(), {
    ...(withWeekday && o.weekday ? { weekday: o.weekday } : {}),
    day: 'numeric',
    month: o.month ?? 'short',
    ...(year ? { year: 'numeric' } : {}),
  });
}
function ethiopianText(iso: string, o: DateOpts, withWeekday = true) {
  const e = toEthiopian(iso);
  const year = o.year === 'auto' ? e.year !== toEthiopian(todayISO()).year : !!o.year;
  const wd = withWeekday && o.weekday ? parseISO(iso).toLocaleDateString(dateLocale(), { weekday: o.weekday }) : '';
  const day = getLang() === 'am' ? `${ethiopianMonthName(e.month)} ${e.day}` : `${e.day} ${ethiopianMonthName(e.month)}`;
  const date = year ? (getLang() === 'am' ? `${day} ቀን ${ecYearText(e.year)}` : `${day} ${ecYearText(e.year)}`) : day;
  return wd ? `${wd}${getLang() === 'am' ? '፣' : ''} ${date}` : date;
}

/** A date in the person's calendar: Gregorian, Ethiopian, or Gregorian with the Ethiopian date after it. */
export function dateText(iso: string | null | undefined, o: DateOpts = {}): string {
  if (!iso) return '';
  const cal = getCalendar();
  if (cal === 'ethiopian') return ethiopianText(iso, o);
  if (cal === 'both') return `${gregorianText(iso, o)} (${ethiopianText(iso, { ...o, month: 'short' }, false)})`;
  return gregorianText(iso, o);
}

/** A moment (timestamp) as date and time, in the person's calendar. */
export function dateTimeText(at: string | Date): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  return `${dateText(isoOf(d), { month: 'short', year: 'auto' })} ${timeOf(d)}`;
}

/** "Today", "Tomorrow", "Yesterday", or "Mon 21 Dec" (in the person's calendar). */
export function friendlyDate(s: string | null | undefined): string {
  if (!s) return '';
  const today = todayISO();
  if (s === today) return translate('Today');
  if (s === addDaysISO(today, 1)) return translate('Tomorrow');
  if (s === addDaysISO(today, -1)) return translate('Yesterday');
  return dateText(s, { weekday: 'short', month: 'short', year: 'auto' });
}

export const timeOf = (iso: string | Date) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Combine a local date and 'HH:MM' into an ISO instant. */
export const combine = (date: string, time: string) => {
  const d = parseISO(date);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

export const daysBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
