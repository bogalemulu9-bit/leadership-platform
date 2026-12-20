import { ethiopianMonthDays, fromEthiopian, toEthiopian } from '@blp/shared';
import { getCalendar, useLang } from '../i18n/index';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDaysISO, dateText, ethiopianMonthName, friendlyDate, isoOf, parseISO, todayISO } from '../utils/dates';
import { useTheme } from '../theme/theme';
import { Button, Icon, IconButton, Sheet, Txt } from './index';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** A date picker built for thumbs: quick choices plus a month calendar in a bottom sheet. */
export function DateField({
  label,
  value,
  onChange,
  error,
  optional,
  quick = true,
}: {
  label: string;
  value: string | null;
  onChange: (v: string) => void;
  error?: string;
  optional?: boolean;
  quick?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const choices = [
    { label: 'Today', value: today },
    { label: 'Tomorrow', value: addDaysISO(today, 1) },
    { label: 'In a week', value: addDaysISO(today, 7) },
  ];
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label">
        {label}
        {optional ? <Txt v="small"> (optional)</Txt> : null}
      </Txt>
      {quick ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {choices.map((c) => {
            const on = value === c.value;
            return (
              <Pressable
                key={c.label}
                onPress={() => onChange(c.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 14,
                  borderRadius: 20,
                  justifyContent: 'center',
                  backgroundColor: on ? t.c.primary : t.c.surface,
                  borderWidth: 1,
                  borderColor: on ? t.c.primary : t.c.border,
                }}
              >
                <Txt v="label" color={on ? t.c.onPrimary : t.c.text}>
                  {c.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? friendlyDate(value) : 'not chosen'}`}
        style={{
          minHeight: 50,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: t.c.surface,
          borderRadius: t.r.md,
          borderWidth: 1,
          borderColor: error ? t.c.danger : t.c.border,
          paddingHorizontal: 14,
        }}
      >
        <Icon name="calendar-outline" size={20} color={t.c.link} />
        <Txt style={{ flex: 1 }} color={value ? t.c.text : t.c.muted}>
          {value
            ? Math.abs(daysApart(todayISO(), value)) <= 1
              ? `${friendlyDate(value)} · ${dateText(value, { month: 'short' })}`
              : friendlyDate(value)
            : 'Pick a date'}
        </Txt>
        <Icon name="chevron-down" size={18} color={t.c.muted} />
      </Pressable>
      {error ? (
        <Txt v="small" color={t.c.danger}>
          {error}
        </Txt>
      ) : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <MonthGrid
          value={value}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
      </Sheet>
    </View>
  );
}

const daysApart = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);

/** A month to show: Gregorian (month 1–12) or Ethiopian (month 1–13, Pagume last). */
type Shown = { ec: boolean; year: number; month: number };
function shownFor(iso: string, ec: boolean): Shown {
  if (ec) {
    const e = toEthiopian(iso);
    return { ec, year: e.year, month: e.month };
  }
  const d = parseISO(iso);
  return { ec, year: d.getFullYear(), month: d.getMonth() + 1 };
}
function daysOf(m: Shown): string[] {
  if (m.ec) return Array.from({ length: ethiopianMonthDays(m.year, m.month) }, (_, i) => fromEthiopian(m.year, m.month, i + 1));
  const n = new Date(m.year, m.month, 0).getDate();
  return Array.from({ length: n }, (_, i) => isoOf(new Date(m.year, m.month - 1, i + 1)));
}
function step(m: Shown, n: number): Shown {
  const per = m.ec ? 13 : 12;
  const idx = m.year * per + (m.month - 1) + n;
  return { ...m, year: Math.floor(idx / per), month: (idx % per) + 1 };
}
function MonthGrid({ value, onPick }: { value: string | null; onPick: (v: string) => void }) {
  const t = useTheme();
  const lang = useLang();
  const cal = getCalendar();
  const ec = cal === 'ethiopian';
  const [shown, setShown] = useState<Shown>(shownFor(value ?? todayISO(), ec));
  const m = shown.ec === ec ? shown : shownFor(value ?? todayISO(), ec);
  const days = daysOf(m);
  const lead = (parseISO(days[0]).getDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const today = todayISO();
  // Small number under each day: the other calendar, when the person reads both.
  const second = (iso: string) => (cal === 'ethiopian' ? String(Number(iso.slice(8))) : cal === 'both' ? String(toEthiopian(iso).day) : null);
  const main = (iso: string) => (ec ? toEthiopian(iso).day : Number(iso.slice(8)));
  const title = ec
    ? `${ethiopianMonthName(m.month)} ${m.year}${lang === 'am' ? ' ዓ.ም' : ' E.C.'}`
    : `${new Date(m.year, m.month - 1, 1).toLocaleDateString(lang === 'am' ? 'am-ET' : undefined, { month: 'long', year: 'numeric' })}${
        cal === 'both' ? ` · ${[...new Set([days[0], days[days.length - 1]].map((d) => ethiopianMonthName(toEthiopian(d).month)))].join('–')}` : ''
      }`;
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton name="chevron-back" label="Previous month" onPress={() => setShown(step(m, -1))} />
        <Txt v="h3" center style={{ flex: 1 }}>
          {title}
        </Txt>
        <IconButton name="chevron-forward" label="Next month" onPress={() => setShown(step(m, 1))} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((w) => (
          <Txt key={w} v="small" center style={{ flex: 1 }}>
            {w}
          </Txt>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }).map((_, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {cells.slice(r * 7, r * 7 + 7).map((c, i) => {
            const on = c === value;
            const isToday = c === today;
            const sub = c ? second(c) : null;
            return (
              <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                {c ? (
                  <Pressable
                    onPress={() => onPick(c)}
                    accessibilityLabel={dateText(c, { weekday: 'long', month: 'long', year: true })}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: on ? t.c.primary : 'transparent',
                      borderWidth: isToday && !on ? 1.5 : 0,
                      borderColor: t.c.link,
                    }}
                  >
                    <Txt color={on ? t.c.onPrimary : t.c.text} style={{ fontWeight: isToday || on ? '700' : '400', lineHeight: sub ? 18 : undefined }}>
                      {main(c)}
                    </Txt>
                    {sub ? (
                      <Txt color={on ? t.c.onPrimary : t.c.muted} style={{ fontSize: 10, lineHeight: 12 }}>
                        {sub}
                      </Txt>
                    ) : null}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      <Button title="Today" variant="ghost" small onPress={() => onPick(today)} />
    </View>
  );
}

/** Time picker: tap an hour, then the minutes. */
export function TimeField({
  label,
  value,
  onChange,
  error,
  optional,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  error?: string;
  optional?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState<number | null>(value ? Number(value.slice(0, 2)) : null);
  const [all, setAll] = useState(false);
  const hours = all ? Array.from({ length: 24 }, (_, i) => i) : Array.from({ length: 15 }, (_, i) => i + 7);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label">
        {label}
        {optional ? <Txt v="small"> (optional)</Txt> : null}
      </Txt>
      <Pressable
        onPress={() => {
          setHour(null);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? 'not chosen'}`}
        style={{
          minHeight: 50,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: t.c.surface,
          borderRadius: t.r.md,
          borderWidth: 1,
          borderColor: error ? t.c.danger : t.c.border,
          paddingHorizontal: 14,
        }}
      >
        <Icon name="time-outline" size={20} color={t.c.link} />
        <Txt style={{ flex: 1 }} color={value ? t.c.text : t.c.muted}>
          {value ?? 'Pick a time'}
        </Txt>
        <Icon name="chevron-down" size={18} color={t.c.muted} />
      </Pressable>
      {error ? (
        <Txt v="small" color={t.c.danger}>
          {error}
        </Txt>
      ) : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={hour === null ? 'Hour' : `${pad(hour)}: minutes`}>
        <View style={{ padding: 16, gap: 12 }}>
          {hour === null ? (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {hours.map((h) => (
                  <Pressable
                    key={h}
                    onPress={() => setHour(h)}
                    style={{
                      width: '22.5%',
                      minHeight: 52,
                      borderRadius: t.r.md,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: t.c.surfaceAlt,
                    }}
                  >
                    <Txt v="h3">{pad(h)}</Txt>
                  </Pressable>
                ))}
              </View>
              <Button title={all ? 'Show working hours' : 'Show all 24 hours'} variant="ghost" small onPress={() => setAll(!all)} />
              {optional && value ? (
                <Button
                  title="Clear time"
                  variant="ghost"
                  small
                  onPress={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                />
              ) : null}
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[0, 15, 30, 45].map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => {
                      onChange(`${pad(hour)}:${pad(m)}`);
                      setOpen(false);
                    }}
                    style={{ flex: 1, minHeight: 64, borderRadius: t.r.md, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.primarySoft }}
                  >
                    <Txt v="h3" color={t.c.link}>
                      {pad(hour)}:{pad(m)}
                    </Txt>
                  </Pressable>
                ))}
              </View>
              <Button title="Choose another hour" variant="ghost" small onPress={() => setHour(null)} />
            </>
          )}
        </View>
      </Sheet>
    </View>
  );
}
