/** Today's date as YYYY-MM-DD in a time zone (default: Addis Ababa). */
export function todayIn(timeZone = 'Africa/Addis_Ababa', date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** UTC instants for the start and end of a local day in a time zone. */
export function dayBounds(iso: string, timeZone = 'Africa/Addis_Ababa'): { start: Date; end: Date } {
  // Offset of the zone at noon that day (no daylight saving issue for Ethiopia; correct for most zones).
  const noon = new Date(iso + 'T12:00:00Z');
  const local = new Date(noon.toLocaleString('en-US', { timeZone }));
  const utc = new Date(noon.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offsetMs = local.getTime() - utc.getTime();
  const start = new Date(new Date(iso + 'T00:00:00Z').getTime() - offsetMs);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}
