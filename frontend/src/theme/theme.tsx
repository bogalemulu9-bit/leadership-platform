import React, { createContext, useContext, useMemo } from 'react';
import { PixelRatio, useColorScheme, useWindowDimensions } from 'react-native';

export const PLATFORM_COLORS = { primary: '#0B2F5B', accent: '#F7941D' };

function mix(hex: string, other: string, amount: number) {
  const a = hex.replace('#', '');
  const b = other.replace('#', '');
  const ch = (i: number) => {
    const x = parseInt(a.slice(i, i + 2), 16);
    const y = parseInt(b.slice(i, i + 2), 16);
    return Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${ch(0)}${ch(2)}${ch(4)}`;
}

export interface Theme {
  dark: boolean;
  c: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    text: string;
    muted: string;
    border: string;
    primary: string; // buttons, headers (bank colour)
    onPrimary: string;
    link: string; // bank colour adjusted to stay readable as text
    accent: string;
    accentSoft: string;
    primarySoft: string;
    danger: string;
    dangerSoft: string;
    success: string;
    successSoft: string;
    warning: string;
  };
  /** Font sizes after the user's small / medium / large choice. */
  f: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  r: { sm: number; md: number; lg: number };
  s: (n: number) => number;
}

export function buildTheme(opts: { dark: boolean; primary: string; accent: string; fontSize: 'small' | 'medium' | 'large'; osFontScale?: number }): Theme {
  const userK = opts.fontSize === 'small' ? 0.92 : opts.fontSize === 'large' ? 1.14 : 1;
  const osK = Math.min(opts.osFontScale ?? 1, 1.5);
  const k = userK * osK;
  const f = (n: number) => Math.round(n * k);
  const { dark, primary, accent } = opts;
  return {
    dark,
    c: dark
      ? {
          bg: '#0B1220',
          surface: '#141D2E',
          surfaceAlt: '#1B2639',
          text: '#EEF2F7',
          muted: '#A3B0C2',
          border: '#28344B',
          primary: mix(primary, '#FFFFFF', 0.12),
          onPrimary: '#FFFFFF',
          link: mix(primary, '#FFFFFF', 0.62),
          accent,
          accentSoft: mix(accent, '#0B1220', 0.78),
          primarySoft: mix(primary, '#0B1220', 0.55),
          danger: '#FF7A6E',
          dangerSoft: '#3A1D1D',
          success: '#5FD08A',
          successSoft: '#163323',
          warning: '#F5B041',
        }
      : {
          bg: '#F4F6FA',
          surface: '#FFFFFF',
          surfaceAlt: '#EEF1F6',
          text: '#0E1B2C',
          muted: '#56657A',
          border: '#DCE3EC',
          primary,
          onPrimary: '#FFFFFF',
          link: primary,
          accent,
          accentSoft: mix(accent, '#FFFFFF', 0.85),
          primarySoft: mix(primary, '#FFFFFF', 0.9),
          danger: '#C0392B',
          dangerSoft: '#FBE9E7',
          success: '#1E8449',
          successSoft: '#E6F4EA',
          warning: '#B9770E',
        },
    f: { xs: f(12), sm: f(14), md: f(16), lg: f(18), xl: f(22), xxl: f(28) },
    r: { sm: 8, md: 12, lg: 18 },
    s: (n: number) => n * 4,
  };
}

const ThemeCtx = createContext<Theme>(buildTheme({ dark: false, ...PLATFORM_COLORS, fontSize: 'medium' }));

export function ThemeProvider(props: {
  mode: 'light' | 'dark' | 'system';
  primary?: string;
  accent?: string;
  fontSize: 'small' | 'medium' | 'large';
  children: React.ReactNode;
}) {
  const system = useColorScheme();
  const { fontScale } = useWindowDimensions(); // re-renders when the OS font scale changes
  const dark = props.mode === 'dark' || (props.mode === 'system' && system === 'dark');
  const theme = useMemo(
    () =>
      buildTheme({
        dark,
        primary: props.primary ?? PLATFORM_COLORS.primary,
        accent: props.accent ?? PLATFORM_COLORS.accent,
        fontSize: props.fontSize,
        osFontScale: fontScale,
      }),
    [dark, props.primary, props.accent, props.fontSize, fontScale],
  );
  return <ThemeCtx.Provider value={theme}>{props.children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
