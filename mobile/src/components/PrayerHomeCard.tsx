/**
 * Home-screen prayer card: sky hero (per prayer, live weather, real moon phase, mosque skyline,
 * countdown), prayer strip, reminder row, Sun & Fasting arcs and the "More timings" accordion.
 * Everything is drawn with plain Views so no extra native module is needed.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  LayoutAnimation,
  LayoutChangeEvent,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardLift } from '@/src/components/KeyboardLift';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { GradientFill } from '@/src/components/GradientFill';
import { Cloud, FastLine, MoonDisc, MoonOrb, Skyline, SunArc, SunOrb, moonShape, type MoonShape } from '@/src/components/SkyArt';
import type { CityPrayerConfig } from '@/src/config/cityPrayerConfig';
import type { PrayerName } from '@/src/types';
import { parseTime } from '@/src/utils/prayerSchedule';
import { useRamadanStamp } from '@/src/hooks/useEid';
import { onFastSheetAsked } from '@/src/services/fastSheet';
import { ramadanDayOf } from '@/src/utils/ramadanDates';
import {
  loadReminderKeys,
  rememberReminder,
  setReminder,
  syncReminders,
  type ReminderItem,
  type ReminderMessage,
} from '@/src/services/prayerReminders';
import {
  DEFAULT_LEADS,
  FAST_SPAN,
  MAX_LEAD,
  loadFastDays,
  loadLeads,
  saveFastChoice,
  syncFastAlerts,
} from '@/src/services/fastAlerts';
import { RAMADAN_ONLY, planFastAlerts, type FastAlert, type FastDays, type FastMoment } from '@/src/utils/fastDays';
import { explainExactAlarmsOnce, openExactAlarmSettings, useNeedsExactAlarmAccess } from '@/src/services/exactAlarms';
import { useLanguage } from '@/src/context/LanguageContext';
import type { TranslationKey } from '@/src/i18n/translations';
import { makeStyles, useTheme } from '@/src/context/ThemeContext';

/* ========================================================================== */
/*  Live sky conditions: weather (Open-Meteo) + moon phase                    */
/* ========================================================================== */
export type WeatherKey = 'clear' | 'cloudy' | 'rain' | 'haze';

/** WMO weather code (+ cloud cover %, + US AQI) -> one of the four skies */
export function weatherFromCode(code: number, cloudCover?: number | null, aqi?: number | null): WeatherKey {
  if (aqi != null && aqi >= 200 && code <= 3) return 'haze';
  if (code === 45 || code === 48) return 'haze';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'cloudy';
  if (code === 2 || code === 3) return 'cloudy';
  if (cloudCover != null && cloudCover >= 70) return 'cloudy';
  return 'clear';
}

type RawWeather = { weather: WeatherKey; tempC: number; aqi: number | null; isDay: boolean };

async function getJSON<T>(url: string, timeoutMs = 6000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchWeather(lat: number, lon: number): Promise<RawWeather> {
  // About 1 km is enough for weather, so the exact position never leaves the phone.
  const q = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}`;
  const [w, a] = await Promise.allSettled([
    getJSON<any>(
      `https://api.open-meteo.com/v1/forecast?${q}&current=temperature_2m,weather_code,cloud_cover,is_day&timezone=auto`,
    ),
    getJSON<any>(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=us_aqi`),
  ]);
  if (w.status !== 'fulfilled') throw new Error('weather unavailable');
  const c = w.value.current;
  const aqi = a.status === 'fulfilled' ? (a.value?.current?.us_aqi ?? null) : null;
  return {
    weather: weatherFromCode(c.weather_code, c.cloud_cover, aqi),
    tempC: Math.round(c.temperature_2m),
    aqi,
    isDay: c.is_day === 1,
  };
}

/** 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter */
export function moonPhase(date: Date = new Date()): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const p = ((jd - 2451550.09766) / 29.530588853) % 1;
  return p < 0 ? p + 1 : p;
}

export function moonName(p: number): string {
  if (p < 0.03 || p >= 0.97) return 'New moon';
  if (p < 0.22) return 'Waxing crescent';
  if (p < 0.28) return 'First quarter';
  if (p < 0.47) return 'Waxing gibbous';
  if (p < 0.53) return 'Full moon';
  if (p < 0.72) return 'Waning gibbous';
  if (p < 0.78) return 'Last quarter';
  return 'Waning crescent';
}

export const moonIllumination = (p: number): number => (1 - Math.cos(2 * Math.PI * p)) / 2;

export type Storage = {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
};

export type SkyConditions = {
  weather: WeatherKey;
  tempC: number | null;
  aqi: number | null;
  moon: { phase: number; name: string; illumination: number; shape: MoonShape };
  status: 'loading' | 'live' | 'cached' | 'error';
};

type Options = {
  lat: number;
  lon: number;
  refreshMs?: number;
  storage?: Storage;
};

const CACHE_KEY = 'praynow.sky.v1';
const CACHE_MAX_AGE = 3 * 60 * 60 * 1000;

export function useSkyConditions({ lat, lon, refreshMs = 15 * 60 * 1000, storage }: Options): SkyConditions {
  const [wx, setWx] = useState<{ weather: WeatherKey; tempC: number | null; aqi: number | null; status: SkyConditions['status'] }>({
    weather: 'clear',
    tempC: null,
    aqi: null,
    status: 'loading',
  });
  const [now, setNow] = useState(() => new Date());
  const last = useRef(0);

  const refresh = useCallback(async () => {
    last.current = Date.now();
    try {
      const r = await fetchWeather(lat, lon);
      setWx({ weather: r.weather, tempC: r.tempC, aqi: r.aqi, status: 'live' });
      storage?.setItem(CACHE_KEY, JSON.stringify({ ...r, at: Date.now() })).catch(() => {});
    } catch {
      setWx((cur) => (cur.status === 'loading' ? { ...cur, status: 'error' } : cur));
    }
  }, [lat, lon, storage]);

  useEffect(() => {
    let alive = true;
    storage
      ?.getItem(CACHE_KEY)
      .then((raw) => {
        if (!alive || !raw) return;
        const c = JSON.parse(raw);
        if (Date.now() - c.at < CACHE_MAX_AGE) {
          setWx((cur) => (cur.status === 'loading' ? { weather: c.weather, tempC: c.tempC, aqi: c.aqi ?? null, status: 'cached' } : cur));
        }
      })
      .catch(() => {});
    refresh();
    const id = setInterval(refresh, refreshMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [refresh, refreshMs, storage]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setNow(new Date());
        if (Date.now() - last.current > 5 * 60 * 1000) refresh();
      }
    });
    return () => sub.remove();
  }, [refresh]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const phase = moonPhase(now);
  return {
    ...wx,
    moon: { phase, name: moonName(phase), illumination: moonIllumination(phase), shape: moonShape(phase) },
  };
}

/* ========================================================================== */
/*  Tokens                                                                     */
/* ========================================================================== */
type Palette = {
  card: string
  ink: string
  muted: string
  faint: string
  line: string
  tile: string
  dark: string
  sel: string
  onDark: string
  onPillSoft: string
  onAccent: string
  accent: string
  accentSoft: string
  amber: string
  amberSoft: string
  warmInk: string
  curIcon: string
  sun: [string, string, string]
  sunrise: string
  sehri: string
}

const LIGHT: Palette = {
  card: '#FFFFFF',
  ink: '#0F1F2E',
  muted: '#5F6B7A',
  faint: '#9AA5B3',
  line: '#E7EBF1',
  tile: '#F5F7FA',
  dark: '#14232F',
  sel: '#FFFFFF',
  onDark: '#FFFFFF',
  onPillSoft: 'rgba(255,255,255,0.72)',
  onAccent: '#FFFFFF',
  accent: '#1F7A68',
  accentSoft: 'rgba(31,122,104,0.12)',
  amber: '#F59E0B',
  amberSoft: 'rgba(245,158,11,0.14)',
  warmInk: '#B34100',
  curIcon: '#FFB020',
  sun: ['#FFF7EB', '#FFFFFF', '#F2F4FF'],
  sunrise: '#E58A1F',
  sehri: '#5B65C9',
}

const DARK: Palette = {
  card: '#0B1020',
  ink: '#EEF1FA',
  muted: '#BDC7E3',
  faint: '#8F9BC0',
  line: '#27304E',
  tile: '#141B31',
  dark: '#28316A',
  sel: '#222C50',
  onDark: '#FFFFFF',
  onPillSoft: 'rgba(255,255,255,0.8)',
  onAccent: '#0B1020',
  accent: '#A9B4F5',
  accentSoft: 'rgba(169,180,245,0.16)',
  amber: '#F2C36B',
  amberSoft: 'rgba(242,195,107,0.16)',
  warmInk: '#F0B15A',
  curIcon: '#F2C36B',
  sun: ['#1B2342', '#161D36', '#141B31'],
  sunrise: '#F2C36B',
  sehri: '#B7BEF5',
}

function useColors() {
  const { mode } = useTheme()
  return mode === 'dark' ? DARK : LIGHT
}
const F = {
  body: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  heavy: 'Figtree_800ExtraBold',
  display: 'Newsreader_600SemiBold',
  displayLight: 'Newsreader_500Medium',
};

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/* ========================================================================== */
/*  Types + mapping from the city prayer config                                */
/* ========================================================================== */
export type SkyKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type PrayerWindow = {
  key: SkyKey;
  name: string;
  start: number; // minutes from midnight
  end: number; // minutes from midnight (Isha may be > 1440 = next day)
  icon: IconName;
};

export type ExtraWindow = {
  name: string;
  note: string;
  start: number;
  end: number;
  kind: 'optional' | 'avoid';
  icon: IconName;
};

export type PrayerDay = {
  hijri: string;
  prayers: PrayerWindow[];
  sun: { sunrise: number; sunset: number; sehri: number; iftar: number };
  extras: ExtraWindow[];
};

const PRAYER_META: Record<PrayerName, { key: SkyKey; icon: IconName }> = {
  Fajr: { key: 'fajr', icon: 'weather-sunset-up' },
  Dhuhr: { key: 'dhuhr', icon: 'white-balance-sunny' },
  Asr: { key: 'asr', icon: 'weather-partly-cloudy' },
  Maghrib: { key: 'maghrib', icon: 'weather-sunset-down' },
  Isha: { key: 'isha', icon: 'weather-night' },
};

function windowOf(start: string, end: string) {
  const s = parseTime(start);
  let e = parseTime(end);
  if (e <= s) e += 1440;
  return { start: s, end: e };
}

/**
 * The night runs from Maghrib to the next Fajr. Split in half it gives midnight; split in thirds, the last
 * third starts at two thirds of the way through. Minutes may pass 1440 (they roll into the next day).
 * Example: Maghrib 6:13 PM and Fajr 5:22 AM give midnight 11:48 PM and the last third from 1:39 AM.
 */
export function nightWindow(prayers: PrayerWindow[]) {
  const maghrib = prayers.find((p) => p.key === 'maghrib');
  const fajr = prayers.find((p) => p.key === 'fajr');
  const isha = prayers.find((p) => p.key === 'isha');
  if (!maghrib || !fajr) return null;
  const nextFajr = fajr.start + 1440;
  // Isha ends at tomorrow's Fajr when the calendar has that day; otherwise today's Fajr stands in.
  const end = isha && Math.abs(isha.end - nextFajr) <= 15 ? isha.end : nextFajr;
  const length = end - maghrib.start;
  if (length <= 0) return null;
  return {
    start: maghrib.start,
    end,
    midnight: Math.round(maghrib.start + length / 2),
    lastThird: Math.round(maghrib.start + (length * 2) / 3),
  };
}

/** The last third of the night, the best time for Tahajjud, when `sec` (from `locate`) is inside it; otherwise null. */
export function tahajjudAt(prayers: PrayerWindow[], cur: number, sec: number) {
  if (prayers[cur]?.key !== 'isha') return null;
  const night = nightWindow(prayers);
  // Never before Isha begins, however short the night is.
  const start = night ? Math.max(night.lastThird, prayers[cur].start) : 0;
  return night && sec >= start * 60 && sec < night.end * 60 ? { start, end: night.end } : null;
}

export function prayerDayFromConfig(config: CityPrayerConfig, hijri: string): PrayerDay {
  const prayers = config.prayerSchedule.map((p) => ({
    ...PRAYER_META[p.name],
    name: p.name,
    ...windowOf(p.start, p.end),
  }));
  const maghrib = prayers.find((p) => p.key === 'maghrib')?.start ?? parseTime(config.sunrise) + 12 * 60;
  const night = nightWindow(prayers);
  const tahajjud: ExtraWindow[] = night
    ? [
        { name: 'Tahajjud', note: 'Midnight starts', kind: 'optional', icon: 'star-four-points-outline', start: night.midnight, end: night.end },
        { name: 'Last third of night', note: 'Best time for Tahajjud', kind: 'optional', icon: 'star-shooting-outline', start: night.lastThird, end: night.end },
      ]
    : [
        { name: 'Tahajjud', note: 'Night prayer', kind: 'optional', icon: 'star-four-points-outline', ...windowOf(config.nightTimings.tahajjud.start, config.nightTimings.tahajjud.end) },
      ];
  return {
    hijri,
    prayers,
    sun: {
      sunrise: parseTime(config.sunrise),
      sunset: maghrib,
      sehri: parseTime(config.nightTimings.sehri.end),
      iftar: maghrib,
    },
    extras: [
      ...tahajjud,
      { name: 'Tulu Aftab', note: 'Sun is rising', kind: 'avoid', icon: 'weather-sunset-up', ...windowOf(config.tuluAftab.start, config.tuluAftab.end) },
      { name: 'Ishraq', note: 'After sunrise', kind: 'optional', icon: 'white-balance-sunny', ...windowOf(config.ishraq.start, config.ishraq.end) },
      { name: 'Chasht', note: 'Forenoon prayer', kind: 'optional', icon: 'weather-partly-cloudy', ...windowOf(config.chasht.start, config.chasht.end) },
      { name: 'Zawal', note: 'Sun at its peak', kind: 'avoid', icon: 'clock-outline', ...windowOf(config.zawal.start, config.zawal.end) },
      { name: 'Sunset', note: "Except today's Asr", kind: 'avoid', icon: 'weather-sunset-down', ...windowOf(config.sunset.start, config.sunset.end) },
    ],
  };
}

/* ========================================================================== */
/*  Formatting + time helpers                                                  */
/* ========================================================================== */
const mer = (min: number) => (Math.floor(min / 60) % 24 < 12 ? 'AM' : 'PM');
const hm = (min: number) =>
  `${(((Math.floor(min / 60) % 24) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')}`;
const pad = (n: number) => String(n).padStart(2, '0');
const mmss = (s: number) => {
  const v = Math.max(0, Math.floor(s));
  const h = Math.floor(v / 3600);
  const mi = Math.floor((v % 3600) / 60);
  const x = v % 60;
  return h ? `${h}:${pad(mi)}:${pad(x)}` : `${pad(mi)}:${pad(x)}`;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const MOON_KEYS: Record<string, TranslationKey> = {
  'New moon': 'moon.new',
  'Waxing crescent': 'moon.waxingCrescent',
  'First quarter': 'moon.firstQuarter',
  'Waxing gibbous': 'moon.waxingGibbous',
  'Full moon': 'moon.full',
  'Waning gibbous': 'moon.waningGibbous',
  'Last quarter': 'moon.lastQuarter',
  'Waning crescent': 'moon.waningCrescent',
};

const EXTRA_NOTES: Record<string, TranslationKey> = {
  Tahajjud: 'extra.nightPrayer',
  'Tulu Aftab': 'extra.sunRising',
  Ishraq: 'extra.afterSunrise',
  Chasht: 'extra.forenoon',
  Zawal: 'extra.sunPeak',
  Sunset: 'extra.exceptAsr',
};

/** Notes written into the schedule itself (the night split), looked up by their English text. */
const NOTE_KEYS: Record<string, TranslationKey> = {
  'Midnight starts': 'extra.midnightStarts',
  'Best time for Tahajjud': 'extra.lastThirdNote',
};

function useClock() {
  const { t, prayerName, formatDuration, language, digits, isRTL } = useLanguage();
  return useMemo(() => {
    const am = t('time.am');
    const pm = t('time.pm');
    const merL = (min: number) => (Math.floor(min / 60) % 24 < 12 ? am : pm);
    const hmL = (min: number) => digits(hm(min));
    const mmssL = (s: number) => digits(mmss(s));
    const t12L = (min: number) => `${hmL(min)} ${merL(min)}`;
    const rangeL = (a: number, b: number) =>
      mer(a) === mer(b) ? `${hmL(a)} – ${hmL(b)} ${merL(b)}` : `${t12L(a)} – ${t12L(b)}`;
    const nameOf = (name: string) =>
      name === 'Tulu Aftab' ? t('timings.tuluAftab') : name === 'Sunset' ? t('timings.sunset') : name === 'Last third of night' ? t('extra.lastThird') : prayerName(name);
    const noteOf = (name: string, fallback: string) => {
      const key = NOTE_KEYS[fallback] ?? EXTRA_NOTES[name];
      return key ? t(key) : fallback;
    };
    const moonOf = (name: string) => {
      const key = MOON_KEYS[name];
      return key ? t(key) : name;
    };
    const locale = language === 'hi' ? 'hi-IN' : language === 'ur' ? 'ur-PK' : language === 'ar' ? 'ar' : 'en-US';
    // 1 January 2023 was a Sunday.
    const weekday = (day: number) => new Date(2023, 0, 1 + day).toLocaleDateString(locale, { weekday: 'short' });
    return { t, formatDuration, locale, weekday, mer: merL, t12: t12L, range: rangeL, nameOf, noteOf, moonOf, hm: hmL, mmss: mmssL, digits, rtl: isRTL };
  }, [t, prayerName, formatDuration, language, digits, isRTL]);
}


/** seconds since local midnight, ticking every second (or a fixed value for testing) */
function useNowSeconds(override?: number): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  };
  const [sec, setSec] = useState(override ?? read());
  useEffect(() => {
    if (override != null) {
      setSec(override);
      return;
    }
    const id = setInterval(() => setSec(read()), 1000);
    return () => clearInterval(id);
  }, [override]);
  return sec;
}

/** which prayer is current; `t` is the clock in seconds, +24h when we are in Isha after midnight */
function locate(prayers: PrayerWindow[], sec: number) {
  const minute = sec / 60;
  if (minute < prayers[0].start) return { cur: prayers.length - 1, t: sec + 86400 };
  let cur = 0;
  prayers.forEach((p, i) => {
    if (minute >= p.start) cur = i;
  });
  return { cur, t: sec };
}

/* ========================================================================== */
/*  Sky + weather configuration                                                */
/* ========================================================================== */
type SkyCfg = {
  grad: [string, string, string];
  ink: string;
  ink2: string;
  sil: string;
  sun1: string;
  sun2: string;
  sunO: number;
  moonO: number;
  stars: number;
  sx: number;
  sy: number;
  glass: string;
  glassLine: string;
  track: string;
};

/** `dusk` is the darker part of Maghrib. */
type HeroSky = SkyKey | 'dusk';
/** Minutes after sunset when the sky has turned dark. */
const DUSK_AFTER_MIN = 25;

// Fajr ends at sunrise and Maghrib begins at sunset, so neither shows a sun.
const SKY: Record<HeroSky, SkyCfg> = {
  fajr: { grad: ['#D9E6FA', '#EBDDF0', '#FCD8C2'], ink: '#1F2D4D', ink2: 'rgba(31,45,77,0.72)', sil: '#6679A3', sun1: '#FFEFC9', sun2: '#FF9E66', sunO: 0, moonO: 0, stars: 0, sx: 0.2, sy: 212, glass: 'rgba(255,255,255,0.55)', glassLine: 'rgba(255,255,255,0.8)', track: 'rgba(31,45,77,0.14)' },
  dhuhr: { grad: ['#C6E4FB', '#E4F2FD', '#FFF4D2'], ink: '#17324A', ink2: 'rgba(23,50,74,0.72)', sil: '#5B87AE', sun1: '#FFFBD6', sun2: '#FFD54A', sunO: 1, moonO: 0, stars: 0, sx: 0.52, sy: 46, glass: 'rgba(255,255,255,0.6)', glassLine: 'rgba(255,255,255,0.85)', track: 'rgba(23,50,74,0.14)' },
  asr: { grad: ['#FBEBC4', '#F8D6A5', '#F3BFA0'], ink: '#3A2415', ink2: 'rgba(58,36,21,0.72)', sil: '#A0714F', sun1: '#FFEAB3', sun2: '#FFA94D', sunO: 1, moonO: 0, stars: 0, sx: 0.74, sy: 98, glass: 'rgba(255,255,255,0.55)', glassLine: 'rgba(255,255,255,0.8)', track: 'rgba(58,36,21,0.14)' },
  maghrib: { grad: ['#FFE6D2', '#FBC9B4', '#E7B2C8'], ink: '#2B2142', ink2: 'rgba(43,33,66,0.72)', sil: '#6C5A96', sun1: '#FFE3A8', sun2: '#FF9358', sunO: 0, moonO: 0, stars: 0, sx: 0.3, sy: 206, glass: 'rgba(255,255,255,0.5)', glassLine: 'rgba(255,255,255,0.75)', track: 'rgba(43,33,66,0.14)' },
  dusk: { grad: ['#2A3164', '#4B4580', '#7A4F7C'], ink: '#F4F6FF', ink2: 'rgba(244,246,255,0.78)', sil: '#1F1C45', sun1: '#FFE3A8', sun2: '#FF9358', sunO: 0, moonO: 0, stars: 0.45, sx: 0.3, sy: 300, glass: 'rgba(255,255,255,0.13)', glassLine: 'rgba(255,255,255,0.24)', track: 'rgba(244,246,255,0.2)' },
  isha: { grad: ['#232F5A', '#36438A', '#5A62A3'], ink: '#F4F6FF', ink2: 'rgba(244,246,255,0.74)', sil: '#161E40', sun1: '#FFFFFF', sun2: '#FFFFFF', sunO: 0, moonO: 1, stars: 0.95, sx: 0.5, sy: 300, glass: 'rgba(255,255,255,0.13)', glassLine: 'rgba(255,255,255,0.24)', track: 'rgba(244,246,255,0.2)' },
};
const SKY_KEYS = Object.keys(SKY) as HeroSky[];

type WxCfg = { name: string; icon: IconName; vis: number; star: number; veil: string; veilO: number; cloud: string; clouds: boolean; rain: boolean };
function weatherCfg(w: WeatherKey, night: boolean, sunUp: boolean): WxCfg {
  switch (w) {
    case 'cloudy':
      return { name: 'Cloudy', icon: 'weather-cloudy', vis: 0.55, star: 0.35, veil: night ? 'rgb(30,36,80)' : 'rgb(120,132,155)', veilO: night ? 0.28 : 0.3, cloud: night ? 'rgba(140,152,210,0.55)' : 'rgba(255,255,255,0.92)', clouds: true, rain: false };
    case 'rain':
      return { name: 'Rain', icon: 'weather-pouring', vis: 0.15, star: 0, veil: night ? 'rgb(12,16,44)' : 'rgb(55,66,92)', veilO: night ? 0.45 : 0.5, cloud: night ? 'rgba(68,78,128,0.85)' : 'rgba(108,120,146,0.9)', clouds: true, rain: true };
    case 'haze':
      return { name: 'Haze', icon: 'weather-hazy', vis: 0.55, star: 0.15, veil: night ? 'rgb(150,120,140)' : 'rgb(214,190,160)', veilO: night ? 0.35 : 0.5, cloud: 'transparent', clouds: false, rain: false };
    default:
      return { name: 'Clear', icon: sunUp ? 'white-balance-sunny' : 'star-four-points-outline', vis: 1, star: 1, veil: 'transparent', veilO: 0, cloud: 'transparent', clouds: false, rain: false };
  }
}

/* ========================================================================== */
/*  Sky pieces                                                                 */
/* ========================================================================== */
const TIMING = { duration: 900, easing: Easing.out(Easing.quad) };

const SkyLayer = memo(function SkyLayer({ colors, active }: { colors: [string, string, string]; active: boolean }) {
  const o = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    o.value = withTiming(active ? 1 : 0, TIMING);
  }, [active, o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, st]} pointerEvents="none">
      <GradientFill colors={colors} vertical />
    </Animated.View>
  );
});

const Star = memo(function Star({ x, y, opacity }: { x: number; y: number; opacity: number }) {
  const styles = useStyles();
  const o = useSharedValue(opacity);
  useEffect(() => {
    o.value = withTiming(opacity, TIMING);
  }, [opacity, o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[styles.star, { left: `${x}%`, top: y }, st]} />;
});
const STARS = [
  [12, 34], [27, 82], [40, 26], [60, 74], [90, 104], [70, 22], [84, 52],
] as const;

const Drop = memo(function Drop({ left, delay, duration, height }: { left: number; delay: number; duration: number; height: number }) {
  const styles = useStyles();
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = 0;
    p.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(p);
  }, [delay, duration, p]);
  const st = useAnimatedStyle(() => ({
    transform: [{ translateY: -20 + p.value * (height + 50) }, { translateX: -p.value * 40 }, { rotate: '8deg' }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.drop, { left: `${left}%` }, st]} />;
});

const Rain = memo(function Rain({ active, height }: { active: boolean; height: number }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    o.value = withTiming(active ? 1 : 0, { duration: 600 });
  }, [active, o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  const drops = useMemo(
    () => Array.from({ length: 26 }, () => ({ left: Math.random() * 118 - 8, delay: Math.random() * 900, duration: 650 + Math.random() * 400 })),
    [],
  );
  if (reduce) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, st]}>
      {active && drops.map((d, i) => <Drop key={i} {...d} height={height} />)}
    </Animated.View>
  );
});

/* ========================================================================== */
/*  Hero                                                                       */
/* ========================================================================== */
const HERO_H = 226;

type HeroProps = {
  sky: HeroSky;
  weather: WeatherKey;
  tempC: number | null;
  weatherLoading: boolean;
  moon: { name: string; illumination: number; shape: MoonShape };
  hijri: string;
  clockText: string;
  label: string;
  title: string;
  windowText: string;
  /** A line under the title block, such as "Isha also until 5:31 AM". */
  note?: string;
  cd: { kind: 'now' | 'later' | 'done'; text: string; sub: string; progress: number };
};

const Hero = memo(function Hero(p: HeroProps) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const [w, setW] = useState(0);
  const cfg = SKY[p.sky];
  const night = p.sky === 'isha' || p.sky === 'dusk';
  const wx = weatherCfg(p.weather, night, cfg.sunO > 0);
  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);
  const veilO = useSharedValue(wx.veilO);
  useEffect(() => {
    veilO.value = withTiming(wx.veilO, { duration: 800 });
  }, [wx.veilO, veilO]);
  const veilSt = useAnimatedStyle(() => ({ opacity: veilO.value }));
  const bar = useSharedValue(0);
  useEffect(() => {
    bar.value = withTiming(p.cd.kind === 'done' ? 1 : p.cd.progress, { duration: 900 });
  }, [p.cd.kind, p.cd.progress, bar]);
  const barSt = useAnimatedStyle(() => ({ width: `${bar.value * 100}%` }));

  const illum = p.moon.illumination;
  const showMoonChip = p.sky === 'isha';

  return (
    <View style={styles.hero} onLayout={onLayout}>
      {SKY_KEYS.map((k) => (
        <SkyLayer key={k} colors={SKY[k].grad} active={k === p.sky} />
      ))}
      {STARS.map(([x, y], i) => (
        <Star key={i} x={x} y={y} opacity={cfg.stars * wx.star} />
      ))}
      {w > 0 && (
        <>
          <SunOrb cx={cfg.sx * w} cy={cfg.sy} opacity={cfg.sunO * wx.vis} c1={cfg.sun1} c2={cfg.sun2} />
          <MoonOrb cx={0.58 * w} shape={p.moon.shape} illumination={illum} opacity={cfg.moonO * wx.vis} />
        </>
      )}

      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: wx.veil }, veilSt]} />
      {w > 0 && wx.clouds && (
        <>
          <Cloud top={44} scale={1.2} duration={50000} startFrac={0.1} width={w} color={wx.cloud} />
          <Cloud top={98} scale={0.9} duration={66000} startFrac={0.5} width={w} color={wx.cloud} />
          <Cloud top={26} scale={1.4} duration={84000} startFrac={0.8} width={w} color={wx.cloud} />
        </>
      )}

      <Skyline color={cfg.sil} />
      <Rain active={wx.rain} height={HERO_H} />

      <View style={styles.hc} pointerEvents="box-none">
        <View style={styles.hcTop}>
          <View style={[styles.glass, { backgroundColor: cfg.glass, borderColor: cfg.glassLine }]}>
            <MaterialCommunityIcons name="moon-waning-crescent" size={13} color={cfg.ink} />
            <Text style={[styles.glassText, { color: cfg.ink }]} numberOfLines={1}>{p.hijri}</Text>
          </View>
          <Text style={[styles.clock, { color: cfg.ink2 }]} numberOfLines={1}>{p.clockText}</Text>
        </View>

        <View style={styles.hcMain}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.nowLabel, { color: cfg.ink2 }]}>{p.label}</Text>
            <Text style={[styles.name, { color: cfg.ink }]} numberOfLines={1} adjustsFontSizeToFit>
              {p.title}
            </Text>
            <Text style={[styles.win, { color: cfg.ink2 }]}>{p.windowText}</Text>
          </View>

          <View style={[styles.cd, { backgroundColor: cfg.glass, borderColor: cfg.glassLine }]} accessibilityRole="timer">
            {p.cd.kind === 'done' ? (
              <MaterialCommunityIcons name="check" size={24} color={colors.accent} />
            ) : (
              <Text style={[styles.cdBig, { color: cfg.ink }, p.cd.text.length > 5 && { fontSize: 18 }]}>{p.cd.text}</Text>
            )}
            <Text style={[styles.cdLab, { color: cfg.ink2 }]}>{p.cd.sub}</Text>
            <View style={[styles.cdTrack, { backgroundColor: cfg.track }]}>
              <Animated.View style={[styles.cdFill, { backgroundColor: p.cd.kind === 'done' ? colors.accent : '#FF7A3D' }, barSt]} />
            </View>
          </View>
        </View>
        {p.note ? (
          <View style={[styles.glass, styles.chipSm, styles.heroNote, { backgroundColor: cfg.glass, borderColor: cfg.glassLine }]}>
            <MaterialCommunityIcons name="clock-outline" size={13} color={cfg.ink} />
            <Text style={[styles.glassTextSm, { color: cfg.ink }]} numberOfLines={1}>{p.note}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.foot} pointerEvents="none">
        <View style={[styles.glass, styles.chipSm, { backgroundColor: cfg.glass, borderColor: cfg.glassLine }]}>
          <MaterialCommunityIcons name={p.weatherLoading ? 'weather-cloudy' : wx.icon} size={14} color={cfg.ink} />
          <Text style={[styles.glassTextSm, { color: cfg.ink }]}>
            {p.weatherLoading || p.tempC == null ? clock.t('home.checkingWeather') : clock.digits(`${p.tempC}° ${clock.t(`weather.${p.weather}` as TranslationKey)}`)}
          </Text>
        </View>
        {showMoonChip && (
          <View style={[styles.glass, styles.chipSm, { backgroundColor: cfg.glass, borderColor: cfg.glassLine }]}>
            <MoonDisc shape={p.moon.shape} size={12} tiny />
            <Text style={[styles.glassTextSm, { color: cfg.ink }]}>
              {clock.moonOf(p.moon.name)}
              {illum > 0.03 && illum < 0.97 ? clock.digits(` · ${Math.round(illum * 100)}%`) : ''}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
});

/* ========================================================================== */
/*  Prayer strip                                                               */
/* ========================================================================== */
const Strip = memo(function Strip({
  prayers,
  cur,
  doneBefore,
  sel,
  reminders,
  onSelect,
}: {
  prayers: PrayerWindow[];
  cur: number;
  /** Indexes below this are finished. Equals `cur` except in the Chasht gap, when Fajr is passed and no prayer is current. */
  doneBefore: number;
  sel: number;
  reminders: ReadonlySet<string>;
  onSelect: (i: number) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  return (
    <View style={styles.strip} accessibilityRole="tablist">
      {prayers.map((p, i) => {
        const isCur = i === cur;
        const done = i < doneBefore;
        const isSel = i === sel;
        const mark = done ? 'check' : reminders.has(p.key) ? 'bell' : null;
        return (
          <Pressable
            key={p.key}
            onPress={() => onSelect(i)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSel }}
            accessibilityLabel={`${clock.nameOf(p.name)} ${clock.t12(p.start)}`}
            style={[styles.pc, isCur && styles.pcCur, isSel && !isCur && styles.pcSel]}
          >
            {mark && (
              <MaterialCommunityIcons name={mark} size={10} color={isCur ? colors.curIcon : colors.accent} style={styles.pcMark} />
            )}
            <MaterialCommunityIcons name={p.icon} size={19} color={isCur ? colors.curIcon : isSel ? colors.ink : colors.muted} />
            <Text style={[styles.pcName, isCur && { color: colors.onPillSoft }]}>{clock.nameOf(p.name)}</Text>
            <Text style={[styles.pcTime, done && { color: colors.muted, fontFamily: F.bold }, isCur && { color: colors.onDark }]}>
              {clock.hm(p.start)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});

/* ========================================================================== */
/*  Sun & Fasting                                                              */
/* ========================================================================== */
function SfSide({ icon, label, time, end, tint }: { icon: IconName; label: string; time: number; end?: boolean; tint: string }) {
  const styles = useStyles();
  const clock = useClock();
  return (
    <View style={[styles.sfSide, end && { alignItems: 'flex-end' }]}>
      <View style={styles.sfLabelRow}>
        {!end && <MaterialCommunityIcons name={icon} size={14} color={tint} />}
        <Text style={styles.sfLabel}>{label}</Text>
        {end && <MaterialCommunityIcons name={icon} size={14} color={tint} />}
      </View>
      <Text style={styles.sfTime}>{clock.hm(time)}</Text>
    </View>
  );
}

/** The chosen days in a few words, such as "Mon, Thu". */
function fastDaysLabel(days: FastDays, clock: ReturnType<typeof useClock>) {
  if (days.every) return clock.t('ramadan.everyDay');
  if (!days.weekdays.length) return clock.t('ramadan.only');
  return [...days.weekdays].sort((a, b) => a - b).map(clock.weekday).join(', ');
}

const SunFasting = memo(function SunFasting({
  sun,
  nowMin,
  sehriOn,
  iftarOn,
  leads,
  days,
  onOpen,
}: {
  sun: PrayerDay['sun'];
  nowMin: number;
  sehriOn: boolean;
  iftarOn: boolean;
  leads: Record<FastAlert, number[]>;
  days: FastDays;
  onOpen: (which: FastAlert) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const prog = (a: number, b: number) => clamp01((nowMin - a) / (b - a));
  const bell = (which: FastAlert, on: boolean) => {
    const names = leads[which].map((lead) =>
      lead > 0
        ? clock.t('ramadan.before', { when: clock.formatDuration(lead) })
        : clock.t(which === 'sehri' ? 'ramadan.timeOver' : 'ramadan.onTime'),
    );
    const more = names.length > 1 ? ` +${clock.digits(names.length - 1)}` : '';
    const text = on ? names[0] + more : clock.t('home.remind');
    return (
      <Pressable
        onPress={() => onOpen(which)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${clock.t(which === 'sehri' ? 'timings.sehri' : 'timings.eftari')}: ${on ? names.join(', ') : text}`}
        style={[styles.remBtn, styles.sfBell, on && styles.remBtnOn]}>
        <MaterialCommunityIcons name={on ? 'bell-ring' : 'bell-outline'} size={14} color={on ? colors.onAccent : colors.muted} />
        <Text style={[styles.remBtnText, on && { color: colors.onAccent }]} numberOfLines={1}>{text}</Text>
      </Pressable>
    );
  };
  return (
    <View style={styles.sf}>
      <GradientFill colors={colors.sun} vertical />
      <View style={styles.sfRow}>
        <SfSide icon="weather-sunset-up" label={clock.t('timings.sunrise')} time={sun.sunrise} tint={colors.sunrise} />
        <View style={styles.sfMid}>
          <SunArc progress={prog(sun.sunrise, sun.sunset)} line={colors.line} faint={colors.faint} />
          <Text style={styles.sfMidText}>{clock.t('home.daylight', { duration: clock.formatDuration(sun.sunset - sun.sunrise) })}</Text>
        </View>
        <SfSide icon="weather-sunset-down" label={clock.t('timings.sunset')} time={sun.sunset} end tint={colors.sunrise} />
      </View>
      <View style={[styles.sfRow, styles.sfRowBorder]}>
        <SfSide icon="weather-night" label={clock.t('timings.sehri')} time={sun.sehri} tint={colors.sehri} />
        <View style={styles.sfMid}>
          <FastLine progress={prog(sun.sehri, sun.iftar)} faint={colors.faint} />
          <Text style={styles.sfMidText}>{clock.t('home.fast', { duration: clock.formatDuration(sun.iftar - sun.sehri) })}</Text>
        </View>
        <SfSide icon="coffee-outline" label={clock.t('timings.eftari')} time={sun.iftar} end tint={colors.sehri} />
      </View>
      <View style={styles.sfBells}>
        {bell('sehri', sehriOn)}
        <Text style={styles.sfDays} numberOfLines={1}>
          {sehriOn || iftarOn ? fastDaysLabel(days, clock) : ''}
        </Text>
        {bell('iftar', iftarOn)}
      </View>
    </View>
  );
});

/* ========================================================================== */
/*  Ramadan                                                                    */
/* ========================================================================== */
/** Minutes before; 0 rings on time. */
const LEADS: Record<FastAlert, number[]> = { sehri: [60, 30, 15, 5, 0], iftar: [15, 5, 0] };

const FastLeadSheet = memo(function FastLeadSheet({
  which,
  visible,
  leads,
  days,
  on,
  onClose,
  onSave,
  onTurnOff,
}: {
  which: FastAlert;
  visible: boolean;
  leads: number[];
  days: FastDays;
  on: boolean;
  onClose: () => void;
  onSave: (leads: number[], days: FastDays) => void;
  onTurnOff: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const insets = useSafeAreaInsets();
  const needsExactAlarms = useNeedsExactAlarmAccess();
  const [picks, setPicks] = useState<(number | 'custom')[]>([]);
  const [custom, setCustom] = useState('');
  const [chosen, setChosen] = useState(days);

  useEffect(() => {
    if (!visible) return;
    const own = leads.find((lead) => !LEADS[which].includes(lead));
    setPicks([...leads.filter((lead) => LEADS[which].includes(lead)), ...(own === undefined ? [] : ['custom' as const])]);
    setCustom(own === undefined ? '' : String(own));
    setChosen(days);
  }, [which, visible, leads, days]);

  const dayChip = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.slChip, selected && styles.slChipOn]}>
      <Text style={[styles.slChipText, selected && styles.slChipTextOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  const customMinutes = Math.round(Number(custom.replace(/[^0-9]/g, '')));
  const valid = picks.length > 0 && (!picks.includes('custom') || (customMinutes >= 1 && customMinutes <= MAX_LEAD));
  const save = () => {
    if (!valid) return;
    const minutes = new Set(picks.map((pick) => (pick === 'custom' ? customMinutes : pick)));
    onSave([...minutes].sort((a, b) => b - a), chosen);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardLift
        style={styles.slBackdrop}
        onStartShouldSetResponder={() => true}>
        <Pressable style={styles.slDismiss} onPress={onClose} />
        <View style={[styles.slSheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.slHead}>
            <MaterialCommunityIcons name={which === 'sehri' ? 'weather-night' : 'coffee-outline'} size={18} color={colors.sehri} />
            <Text style={styles.slTitle}>{clock.t(which === 'sehri' ? 'ramadan.sehriAsk' : 'ramadan.iftarAsk')}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.slClose}>
              <MaterialCommunityIcons name="close" size={18} color={colors.ink} />
            </Pressable>
          </View>
          <Text style={styles.slLabel}>{clock.t('ramadan.whichTimes')}</Text>
          <View style={styles.slChips}>
            {[...LEADS[which], 'custom' as const].map((option) => {
              const selected = picks.includes(option);
              return (
                <Pressable
                  key={String(option)}
                  onPress={() => setPicks((prev) => (selected ? prev.filter((pick) => pick !== option) : [...prev, option]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  style={[styles.slChip, which === 'sehri' && styles.slChipThird, selected && styles.slChipOn]}>
                  <Text style={[styles.slChipText, selected && styles.slChipTextOn]} numberOfLines={1}>
                    {option === 'custom' ? clock.t('ramadan.custom') : option === 0 ? clock.t(which === 'sehri' ? 'ramadan.timeOver' : 'ramadan.onTime') : clock.formatDuration(option)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {picks.includes('custom') ? (
            <View style={styles.slCustom}>
              <TextInput
                value={custom}
                onChangeText={setCustom}
                keyboardType="number-pad"
                maxLength={3}
                placeholder="45"
                placeholderTextColor={colors.faint}
                style={styles.slInput}
                autoFocus={!custom}
                onSubmitEditing={save}
              />
              <Text style={styles.slInputHint}>{clock.t(which === 'sehri' ? 'ramadan.customHint' : 'ramadan.iftarCustomHint', { max: MAX_LEAD })}</Text>
            </View>
          ) : null}
          <View style={styles.slDays}>
            <Text style={styles.slLabel}>{clock.t('ramadan.whichDays')}</Text>
            <View style={styles.slChips}>
              {dayChip('every', clock.t('ramadan.everyDay'), chosen.every, () => setChosen((prev) => ({ ...prev, every: true })))}
              {dayChip('pick', clock.t('ramadan.pickDays'), !chosen.every, () => setChosen((prev) => ({ ...prev, every: false })))}
            </View>
            {!chosen.every ? (
              <View style={styles.slWeek}>
                {[0, 1, 2, 3, 4, 5, 6].map((day) => {
                  const selected = chosen.weekdays.includes(day);
                  return (
                    <Pressable
                      key={day}
                      onPress={() =>
                        setChosen((prev) => ({
                          ...prev,
                          weekdays: selected ? prev.weekdays.filter((other) => other !== day) : [...prev.weekdays, day],
                        }))
                      }
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      style={[styles.slWeekday, selected && styles.slChipOn]}>
                      <Text style={[styles.slWeekdayText, selected && styles.slChipTextOn]} numberOfLines={1} adjustsFontSizeToFit>
                        {clock.weekday(day)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            <Text style={styles.slNote}>
              {clock.t(chosen.every || chosen.weekdays.length ? 'ramadan.dailyInRamadan' : 'ramadan.onlyHint')}
            </Text>
          </View>
          {needsExactAlarms ? (
            <Pressable onPress={() => void openExactAlarmSettings()} accessibilityRole="link" style={styles.slExact}>
              <MaterialCommunityIcons name="alarm" size={15} color={colors.ink} />
              <Text style={styles.slExactText}>{clock.t('reminder.exactHint')}</Text>
              <MaterialCommunityIcons name="chevron-right" size={16} color={colors.muted} />
            </Pressable>
          ) : null}
          <View style={styles.slActions}>
            {on ? (
              <Pressable onPress={onTurnOff} style={[styles.slBtn, styles.slBtnGhost]} accessibilityRole="button">
                <Text style={styles.slBtnGhostText}>{clock.t('ramadan.turnOff')}</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={save}
              disabled={!valid}
              style={[styles.slBtn, styles.slBtnMain, !valid && { opacity: 0.4 }]}
              accessibilityRole="button">
              <Text style={styles.slBtnMainText}>{clock.t('reminder.save')}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardLift>
    </Modal>
  );
});

const RamadanStrip = memo(function RamadanStrip({
  sun,
  nowMin,
  day,
  onOpen,
}: {
  sun: PrayerDay['sun'];
  nowMin: number;
  day: number;
  onOpen?: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const toSehri = sun.sehri - nowMin;
  const toIftar = sun.iftar - nowMin;
  const fasting = toSehri <= 0 && toIftar > 0;
  const left = fasting ? toIftar : toSehri > 0 ? toSehri : sun.sehri + 1440 - nowMin;
  return (
    <Pressable onPress={onOpen} disabled={!onOpen} accessibilityRole="button" style={({ pressed }) => [styles.ram, pressed && { opacity: 0.8 }]}>
      <View style={styles.ramHead}>
        <MaterialCommunityIcons name="moon-waning-crescent" size={16} color={colors.sehri} />
        <Text style={styles.ramTitle}>{clock.t('ramadan.day', { day })}</Text>
        <Text style={styles.ramCount} numberOfLines={1}>
          {clock.t(fasting ? 'ramadan.iftarIn' : 'ramadan.sehriIn', { duration: clock.formatDuration(left) })}
        </Text>
        {onOpen ? <MaterialCommunityIcons name={clock.rtl ? 'chevron-left' : 'chevron-right'} size={18} color={colors.muted} /> : null}
      </View>
    </Pressable>
  );
});

/* ========================================================================== */
/*  More timings                                                               */
/* ========================================================================== */
export const extraKey = (w: ExtraWindow) => `extra:${w.name.toLowerCase().replace(/\s+/g, '-')}`;

const MoreTimings = memo(function MoreTimings({
  extras,
  nowMin,
  reminders,
  onToggle,
}: {
  extras: ExtraWindow[];
  nowMin: number;
  reminders: ReadonlySet<string>;
  onToggle: (w: ExtraWindow) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'));
    setOpen((v) => !v);
  }, []);
  return (
    <View style={styles.acc}>
      <Pressable onPress={toggle} style={styles.accHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <View>
          <Text style={styles.accTitle}>{clock.t('home.nafilTitle')}</Text>
          <Text style={styles.accSub}>{clock.t('home.optionalAvoid')}</Text>
        </View>
        <View style={styles.chev}>
          <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
        </View>
      </Pressable>
      {open && (
        <View style={styles.dl}>
          {extras.map((w, i) => {
            const avoid = w.kind === 'avoid';
            const now = (nowMin >= w.start && nowMin < w.end) || (nowMin + 1440 >= w.start && nowMin + 1440 < w.end);
            return (
              <View key={w.name} style={[styles.it, i > 0 && styles.itDivider]}>
                <View style={[styles.itIcon, avoid && { backgroundColor: colors.amberSoft }]}>
                  <MaterialCommunityIcons name={w.icon} size={15} color={avoid ? colors.warmInk : colors.accent} />
                </View>
                <View style={styles.itBody}>
                  <View style={styles.itNameRow}>
                    <Text style={styles.itName} numberOfLines={1}>
                      {clock.nameOf(w.name)}
                    </Text>
                    {now && (
                      <Text style={[styles.nowChip, avoid && { backgroundColor: colors.amber, color: '#2A1A00' }]}>{clock.t('home.now')}</Text>
                    )}
                    <Text style={[styles.itTime, avoid && { color: colors.warmInk }]} numberOfLines={1}>
                      {clock.range(w.start, w.end)}
                    </Text>
                  </View>
                  <Text style={[styles.itNote, avoid && { color: colors.warmInk }]} numberOfLines={1}>
                    {avoid ? `${clock.t('home.avoid')} · ${clock.noteOf(w.name, w.note)}` : clock.noteOf(w.name, w.note)}
                  </Text>
                </View>
                <Pressable
                  onPress={() => onToggle(w)}
                  hitSlop={6}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: reminders.has(extraKey(w)) }}
                  accessibilityLabel={clock.t(reminders.has(extraKey(w)) ? 'home.remindOffA11y' : 'home.remindOnA11y', { name: clock.nameOf(w.name) })}
                  style={[styles.itBell, reminders.has(extraKey(w)) && styles.itBellOn]}>
                  <MaterialCommunityIcons
                    name={reminders.has(extraKey(w)) ? 'bell-ring' : 'bell-outline'}
                    size={14}
                    color={reminders.has(extraKey(w)) ? colors.onAccent : colors.muted}
                  />
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
});

/* ========================================================================== */
/*  Main card                                                                  */
/* ========================================================================== */
const FAST_KEYS: Record<FastAlert, string> = { sehri: 'ramadan:sehri', iftar: 'ramadan:iftar' };
const EVERY_DAY: FastDays = { ...RAMADAN_ONLY, every: true };
const minutesOf = (at: Date) => at.getHours() * 60 + at.getMinutes();

export type PrayerHomeCardProps = {
  data: PrayerDay;
  lat: number;
  lon: number;
  storage?: Storage;
  initialReminders?: SkyKey[];
  onToggleReminder?: (prayer: SkyKey, on: boolean) => void;
  onToast?: (message: string) => void;
  /** Opens the Ramadan page from the strip. */
  onOpenRamadan?: () => void;
  nowOverride?: number; // seconds since midnight (for testing)
};

export function PrayerHomeCard({
  data,
  lat,
  lon,
  storage,
  initialReminders = [],
  onToggleReminder,
  onToast,
  onOpenRamadan,
  nowOverride,
}: PrayerHomeCardProps) {
  const styles = useStyles();
  const colors = useColors();
  const clock = useClock();
  const sec = useNowSeconds(nowOverride);
  const nowMin = Math.floor(sec / 60);
  const conditions = useSkyConditions({ lat, lon, storage });
  const { cur, t: nowSec } = locate(data.prayers, sec);
  const fajrWindow = data.prayers.find((prayer) => prayer.key === 'fajr');
  const dhuhrIndex = data.prayers.findIndex((prayer) => prayer.key === 'dhuhr');
  const dhuhrWindow = dhuhrIndex >= 0 ? data.prayers[dhuhrIndex] : undefined;
  const chasht = data.extras.find((extra) => extra.name === 'Chasht');
  // Fajr's window is over and Dhuhr has not begun: Chasht takes the card.
  const chashtNow = Boolean(
    chasht && fajrWindow && dhuhrWindow && nowMin >= fajrWindow.end && nowMin < dhuhrWindow.start,
  );

  // The last third of the night: Tahajjud takes the card, though it is still Isha time.
  const tahajjud = tahajjudAt(data.prayers, cur, nowSec);
  const tahajjudNow = tahajjud !== null;

  const [sel, setSel] = useState<number | null>(null);
  // During Tahajjud a tap on Isha shows Isha, and another tap goes back.
  const selectPrayer = useCallback(
    (i: number) => setSel((prev) => (i === cur && !chashtNow && (!tahajjudNow || prev === cur) ? null : i)),
    [cur, chashtNow, tahajjudNow],
  );
  const [reminders, setReminders] = useState<Set<string>>(() => new Set(initialReminders));
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leads, setLeads] = useState(DEFAULT_LEADS);
  /** null until days are chosen. */
  const [savedDays, setSavedDays] = useState<FastDays | null>(null);
  const [fastReady, setFastReady] = useState(false);
  const [sheet, setSheet] = useState<FastAlert | null>(null);
  useEffect(() => {
    void Promise.all([loadLeads('sehri'), loadLeads('iftar'), loadFastDays(), loadReminderKeys().catch(() => [])]).then(
      ([sehri, iftar, days, keys]) => {
        setLeads({ sehri, iftar });
        setSavedDays(days);
        if (keys.length) setReminders((prev) => new Set([...prev, ...keys]));
        setFastReady(true);
      },
    );
  }, []);
  useEffect(() => onFastSheetAsked(setSheet), []);
  const ramadanStamp = useRamadanStamp();
  const ramadanDay = useMemo(() => {
    return ramadanDayOf(new Date());
    // Re-check as the clock moves so the strip appears on 1 Ramadan without a restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowMin, ramadanStamp]);
  const reminderItems = useMemo<ReminderItem[]>(
    () => [
      ...data.prayers.map((w) => ({ key: w.key, name: w.name, start: w.start, end: w.end, kind: 'prayer' as const })),
      ...data.extras.map((w) => ({ key: extraKey(w), name: w.name, start: w.start, end: w.end, kind: w.kind })),
    ],
    [data],
  );
  const reminderMessage = useCallback<ReminderMessage>(
    (item) => {
      const name = clock.nameOf(item.name);
      if (item.name === 'Sunset') {
        return { title: clock.t('reminder.sunsetTitle'), body: clock.t('reminder.sunsetBody', { time: clock.t12(item.end) }) };
      }
      if (item.kind === 'avoid') {
        return { title: clock.t('reminder.avoidTitle', { name }), body: clock.t('reminder.avoidBody', { time: clock.t12(item.end) }) };
      }
      if (item.kind === 'optional') {
        return { title: clock.t('reminder.prayerTitle', { name }), body: clock.t('reminder.optionalBody', { name, time: clock.t12(item.end) }) };
      }
      return { title: clock.t('reminder.prayerTitle', { name }), body: clock.t('reminder.prayerBody', { name, time: clock.t12(item.start) }) };
    },
    [clock],
  );
  useEffect(() => {
    const sync = () => void syncReminders(reminderItems, reminderMessage).catch(() => {});
    sync();
    // Again on return: the phone may only now allow on-the-minute alarms.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => sub.remove();
  }, [reminderItems, reminderMessage]);

  const sehriOn = reminders.has(FAST_KEYS.sehri);
  const iftarOn = reminders.has(FAST_KEYS.iftar);
  // Anyone who had these on before days could be chosen keeps them for Ramadan only.
  const fastDays = savedDays ?? RAMADAN_ONLY;
  const planFast = useCallback(
    (on: FastAlert[], withLeads: Record<FastAlert, number[]>, days: FastDays) =>
      planFastAlerts({
        now: new Date(),
        span: FAST_SPAN,
        place: { lat, lng: lon },
        today: { sehri: data.sun.sehri, iftar: data.sun.iftar },
        leads: withLeads,
        on,
        days,
      }),
    // The stamp plans the alerts again when the dates of Ramadan change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lat, lon, data, ramadanStamp],
  );
  const fastAlert = useCallback(
    ({ which, at, time }: FastMoment) => {
      const before = Math.round((time.getTime() - at.getTime()) / 60_000);
      const values = { time: clock.t12(minutesOf(time)), when: clock.formatDuration(before), duration: clock.formatDuration(before) };
      const [title, body] =
        which === 'sehri'
          ? before > 0
            ? (['ramadan.sehriTitle', 'ramadan.sehriBody'] as const)
            : (['ramadan.sehriOver', 'ramadan.sehriOverBody'] as const)
          : before > 0
            ? (['ramadan.iftarIn', 'ramadan.iftarAt'] as const)
            : (['ramadan.iftarTitle', 'ramadan.iftarBody'] as const);
      // By day and lead, not clock time: a time that moves a minute replaces the alert instead of adding one.
      const day = `${time.getFullYear()}-${time.getMonth() + 1}-${time.getDate()}`;
      return { id: `${which}-${day}-${before}`, at, title: clock.t(title, values), body: clock.t(body, values) };
    },
    [clock],
  );
  useEffect(() => {
    if (!fastReady) return;
    const on = [sehriOn && ('sehri' as const), iftarOn && ('iftar' as const)].filter((which) => which !== false);
    const sync = () => void syncFastAlerts(planFast(on, leads, fastDays).map(fastAlert)).catch(() => {});
    sync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => sub.remove();
  }, [fastReady, sehriOn, iftarOn, leads, fastDays, planFast, fastAlert]);
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);
  const showNotice = useCallback(
    (text: string) => {
      setNotice(text);
      onToast?.(text);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setNotice(''), 3200);
    },
    [onToast],
  );
  const explainExactAlarms = useCallback(
    () =>
      void explainExactAlarmsOnce({
        title: clock.t('reminder.exactTitle'),
        body: clock.t('reminder.exactBody'),
        open: clock.t('reminder.exactOpen'),
        later: clock.t('reminder.exactLater'),
      }),
    [clock],
  );
  // Alerts turned on before this was explained would keep ringing late.
  const anyReminder = reminders.size > 0;
  useEffect(() => {
    if (anyReminder) explainExactAlarms();
    // Once per visit is enough; the text's language doesn't matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyReminder]);
  const applyItem = useCallback(
    async (item: ReminderItem, on: boolean) => {
      setReminders((prev) => {
        const next = new Set(prev);
        if (on) next.add(item.key);
        else next.delete(item.key);
        return next;
      });
      const result = await setReminder(item, on, reminderMessage);
      if (result === 'denied') {
        setReminders((prev) => {
          const next = new Set(prev);
          next.delete(item.key);
          return next;
        });
        showNotice(clock.t('home.allowNotifications'));
        return;
      }
      if (!on) showNotice(clock.t('home.reminderOff', { name: clock.nameOf(item.name) }));
      else if (result === 'unsupported') showNotice(clock.t('home.reminderPhone', { name: clock.nameOf(item.name) }));
      else showNotice(clock.t('home.reminderDaily', { name: clock.nameOf(item.name), time: clock.t12(item.start) }));
      if (on && result === 'scheduled') explainExactAlarms();
    },
    [showNotice, clock, reminderMessage, explainExactAlarms],
  );
  const toggleItem = useCallback(
    (item: ReminderItem) => applyItem(item, !reminders.has(item.key)),
    [applyItem, reminders],
  );
  const markFast = (which: FastAlert, on: boolean) => {
    setReminders((prev) => {
      const next = new Set(prev);
      if (on) next.add(FAST_KEYS[which]);
      else next.delete(FAST_KEYS[which]);
      return next;
    });
    void rememberReminder(FAST_KEYS[which], on);
  };
  const fastName = (which: FastAlert) => clock.t(which === 'sehri' ? 'timings.sehri' : 'timings.eftari');
  const saveFast = async (which: FastAlert, minutes: number[], days: FastDays) => {
    setSheet(null);
    const wasOn = { sehri: sehriOn, iftar: iftarOn };
    const nextLeads = { ...leads, [which]: minutes };
    const on = (['sehri', 'iftar'] as const).filter((key) => key === which || wasOn[key]);
    const coming = planFast(on, nextLeads, days);
    const result = await syncFastAlerts(coming.map(fastAlert), true);
    if (result === 'denied') {
      showNotice(clock.t('home.allowNotifications'));
      return;
    }
    setLeads(nextLeads);
    setSavedDays(days);
    markFast(which, true);
    void saveFastChoice(which, minutes, days);
    const name = fastName(which);
    const next = coming.find((moment) => moment.which === which);
    if (result === 'unsupported') showNotice(clock.t('home.reminderPhone', { name }));
    else if (next) showNotice(clock.t('ramadan.savedNext', { name, day: clock.weekday(next.at.getDay()), time: clock.t12(minutesOf(next.at)) }));
    else showNotice(clock.t('ramadan.savedRamadan', { name }));
    if (result !== 'unsupported') explainExactAlarms();
  };
  const turnOffFast = (which: FastAlert) => {
    setSheet(null);
    markFast(which, false);
    showNotice(clock.t('home.reminderOff', { name: fastName(which) }));
  };
  // Someone turning on their first alert outside Ramadan most likely wants it now, so it starts on every day.
  const sheetDays = savedDays ?? (sehriOn || iftarOn || ramadanDay ? RAMADAN_ONLY : EVERY_DAY);
  const toggleExtra = useCallback(
    (w: ExtraWindow) => {
      const item = reminderItems.find((entry) => entry.key === extraKey(w));
      if (item) void toggleItem(item);
    },
    [reminderItems, toggleItem],
  );
  const prevCur = useRef(cur);
  useEffect(() => {
    if (prevCur.current !== cur) {
      prevCur.current = cur;
      setSel(null);
    }
  }, [cur]);
  const selected = sel ?? cur;
  const p = data.prayers[selected];
  const showChasht = chashtNow && sel === null && chasht != null && dhuhrWindow != null;

  // Asr can still be prayed until sunset, but should not wait any longer.
  const sunset = data.extras.find((extra) => extra.name === 'Sunset');
  const lateAsr = selected === cur && p.key === 'asr' && sunset != null && nowMin >= sunset.start;

  const night = sel === null ? tahajjud : null;
  const nightStart = night?.start;
  const nightEnd = night?.end;

  const cd = useMemo(() => {
    if (nightStart !== undefined && nightEnd !== undefined) {
      return {
        kind: 'now' as const,
        text: clock.mmss(nightEnd * 60 - nowSec),
        sub: clock.t('home.left'),
        progress: clamp01((nowSec - nightStart * 60) / ((nightEnd - nightStart) * 60)),
      };
    }
    if (showChasht && chasht && dhuhrWindow) {
      const endMin = nowMin < chasht.end ? chasht.end : dhuhrWindow.start;
      const span = Math.max(60, (chasht.end - chasht.start) * 60);
      return {
        kind: 'now' as const,
        text: clock.mmss(endMin * 60 - nowSec),
        sub: clock.t('home.left'),
        progress: clamp01((nowSec - chasht.start * 60) / span),
      };
    }
    if (selected === cur) {
      const left = p.end * 60 - nowSec;
      return { kind: 'now' as const, text: clock.mmss(left), sub: clock.t('home.left'), progress: clamp01((nowSec - p.start * 60) / ((p.end - p.start) * 60)) };
    }
    if (selected < cur) return { kind: 'done' as const, text: '', sub: clock.t('home.completed'), progress: 1 };
    const secs = p.start * 60 - nowSec;
    return { kind: 'later' as const, text: clock.formatDuration(Math.max(1, Math.ceil(secs / 60))), sub: clock.t('home.toStart'), progress: 0 };
  }, [nightStart, nightEnd, showChasht, chasht, dhuhrWindow, nowMin, selected, cur, p, nowSec, clock]);

  const label = selected === cur ? clock.t('home.now') : selected < cur ? clock.t('home.earlierToday') : clock.t('home.laterToday');
  const clockText = (() => {
    const d = new Date();
    const wd = d.toLocaleDateString(clock.locale, { weekday: 'short' });
    const mo = d.toLocaleDateString(clock.locale, { month: 'short' });
    return clock.digits(`${wd}, ${mo} ${d.getDate()} · ${hm(nowMin)} ${clock.mer(nowMin)}`);
  })();

  const target = selected === cur ? (cur + 1) % data.prayers.length : selected;
  const tp = data.prayers[target];
  let untilSec = tp.start * 60 - nowSec;
  if (untilSec <= 0) untilSec += 86400;
  const remOn = reminders.has(tp.key);

  const toggleReminder = useCallback(() => {
    onToggleReminder?.(tp.key, !reminders.has(tp.key));
    void toggleItem({ key: tp.key, name: tp.name, start: tp.start, end: tp.end, kind: 'prayer' });
  }, [reminders, tp, onToggleReminder, toggleItem]);

  return (
    <View style={styles.card}>
      <Hero
        sky={showChasht ? 'dhuhr' : p.key === 'maghrib' && selected === cur && nowMin >= p.start + DUSK_AFTER_MIN ? 'dusk' : p.key}
        weather={conditions.weather}
        tempC={conditions.tempC}
        weatherLoading={conditions.status === 'loading'}
        moon={conditions.moon}
        hijri={data.hijri}
        clockText={clockText}
        label={night ? `${label} · ${clock.t('extra.lastThird')}` : label}
        title={night ? clock.nameOf('Tahajjud') : showChasht ? clock.nameOf('Chasht') : clock.nameOf(p.name)}
        note={night ? clock.t('home.alsoUntil', { name: clock.nameOf(p.name), time: clock.t12(p.end) }) : lateAsr ? clock.t('home.lateAsr') : undefined}
        windowText={night ? clock.range(night.start, night.end) : showChasht && chasht ? clock.range(chasht.start, chasht.end) : clock.range(p.start, p.end)}
        cd={cd}
      />

      <Strip
        prayers={data.prayers}
        cur={chashtNow ? -1 : cur}
        doneBefore={chashtNow ? dhuhrIndex : cur}
        sel={showChasht ? -1 : selected}
        reminders={reminders}
        onSelect={selectPrayer}
      />

      <View style={styles.rem}>
        {selected < cur ? (
          <Text style={styles.remText} numberOfLines={1}>
            <Text style={styles.remBold}>{clock.nameOf(p.name)}</Text> {clock.t('home.completed')} · {clock.t12(p.start)}
          </Text>
        ) : (
          <>
            <Text style={styles.remText} numberOfLines={1}>
              {selected === cur ? `${clock.t('home.next')} · ` : ''}
              <Text style={styles.remBold}>{clock.nameOf(tp.name)}</Text> {clock.t12(tp.start)} · {clock.t('home.inDuration', { duration: clock.formatDuration(Math.max(1, Math.ceil(untilSec / 60))) })}
            </Text>
            <Pressable
              onPress={toggleReminder}
              accessibilityRole="switch"
              accessibilityState={{ checked: remOn }}
              accessibilityLabel={clock.t(remOn ? 'home.remindOffA11y' : 'home.remindOnA11y', { name: clock.nameOf(tp.name) })}
              style={[styles.remBtn, remOn && styles.remBtnOn]}
            >
              <MaterialCommunityIcons name={remOn ? 'bell-ring' : 'bell-outline'} size={15} color={remOn ? colors.onAccent : colors.muted} />
              <Text style={[styles.remBtnText, remOn && { color: colors.onAccent }]}>{remOn ? clock.t('home.on') : clock.t('home.remind')}</Text>
            </Pressable>
          </>
        )}
      </View>

      {ramadanDay ? (
        <RamadanStrip sun={data.sun} nowMin={nowMin} day={ramadanDay} onOpen={onOpenRamadan} />
      ) : null}
      <SunFasting
        sun={data.sun}
        nowMin={nowMin}
        sehriOn={sehriOn}
        iftarOn={iftarOn}
        leads={leads}
        days={fastDays}
        onOpen={setSheet}
      />
      {(['sehri', 'iftar'] as const).map((which) => (
        <FastLeadSheet
          key={which}
          which={which}
          visible={sheet === which}
          leads={leads[which]}
          days={sheetDays}
          on={which === 'sehri' ? sehriOn : iftarOn}
          onClose={() => setSheet(null)}
          onSave={(minutes, days) => void saveFast(which, minutes, days)}
          onTurnOff={() => turnOffFast(which)}
        />
      ))}
      {notice ? (
        <View style={styles.notice}>
          <MaterialCommunityIcons name="bell-check-outline" size={14} color={colors.accent} />
          <Text style={styles.noticeText} numberOfLines={2}>
            {notice}
          </Text>
        </View>
      ) : null}
      <MoreTimings extras={data.extras} nowMin={nowMin} reminders={reminders} onToggle={toggleExtra} />
    </View>
  );
}

/* ========================================================================== */
/*  Styles                                                                     */
/* ========================================================================== */
const glassBase = { borderWidth: 1, borderRadius: 999 } as const;

const useStyles = makeStyles(({ mode }) => {
  const C = mode === 'dark' ? DARK : LIGHT
  return {
  card: {
    backgroundColor: C.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: C.line,
    overflow: 'hidden',
    paddingBottom: 2,
  },

  hero: { height: HERO_H, marginHorizontal: 8, marginTop: 8, borderRadius: 22, overflow: 'hidden' },
  orb: { position: 'absolute', left: 0, top: 0, width: 170, height: 170 },
  star: { position: 'absolute', width: 3, height: 3, borderRadius: 1.5, backgroundColor: '#fff' },
  skyline: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  drop: { position: 'absolute', top: 0, width: 1.6, height: 16, borderRadius: 2, backgroundColor: 'rgba(235,242,255,0.8)' },
  hc: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, paddingTop: 12, paddingHorizontal: 14 },
  hcTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  glass: { ...glassBase, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingLeft: 8, paddingRight: 10 },
  heroNote: { alignSelf: 'flex-start', maxWidth: '100%', marginTop: 8 },
  chipSm: { paddingVertical: 4, paddingLeft: 7, paddingRight: 9, gap: 5 },
  glassText: { fontFamily: F.bold, fontSize: 12 },
  glassTextSm: { fontFamily: F.bold, fontSize: 12 },
  clock: { fontFamily: F.semi, fontSize: 12, fontVariant: ['tabular-nums'], flexShrink: 1, marginLeft: 8, textAlign: 'right' },
  hcMain: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginTop: 12 },
  nowLabel: { fontFamily: F.semi, fontSize: 12.5 },
  name: { fontFamily: F.displayLight, fontSize: 40, lineHeight: 44, letterSpacing: -1, marginTop: 1 },
  win: { fontFamily: F.semi, fontSize: 13.5, marginTop: 5, fontVariant: ['tabular-nums'] },
  cd: { width: 104, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1 },
  cdBig: { fontFamily: F.heavy, fontSize: 24, letterSpacing: -0.7, fontVariant: ['tabular-nums'] },
  cdLab: { fontFamily: F.semi, fontSize: 12, marginTop: 4 },
  cdTrack: { height: 4, borderRadius: 4, overflow: 'hidden', marginTop: 8 },
  cdFill: { height: '100%', borderRadius: 4 },
  foot: { position: 'absolute', left: 10, bottom: 9, flexDirection: 'row', gap: 6, flexWrap: 'wrap' },

  strip: { flexDirection: 'row', gap: 3, marginHorizontal: 8, marginTop: 8, padding: 4, borderRadius: 22, backgroundColor: C.tile },
  pc: { flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 9, borderRadius: 18, borderWidth: 1.5, borderColor: 'transparent' },
  pcCur: {
    backgroundColor: C.dark,
    borderColor: mode === 'dark' ? C.curIcon : C.dark,
    shadowColor: mode === 'dark' ? '#000000' : '#0F1F2E',
    shadowOpacity: mode === 'dark' ? 0.3 : 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  pcSel: { backgroundColor: C.sel, shadowColor: '#0F1F2E', shadowOpacity: 0.14, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  pcMark: { position: 'absolute', top: 5, right: 6 },
  pcName: { fontFamily: F.semi, fontSize: 12, color: C.muted, marginTop: 5 },
  pcTime: { fontFamily: F.heavy, fontSize: 15, color: C.ink, marginTop: 1, letterSpacing: -0.3, fontVariant: ['tabular-nums'] },

  rem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginHorizontal: 14, marginTop: 8, minHeight: 34 },
  remText: { flex: 1, fontFamily: F.semi, fontSize: 13, color: C.muted },
  remBold: { fontFamily: F.bold, color: C.ink },
  remBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.tile },
  remBtnOn: { backgroundColor: C.accent },
  remBtnText: { fontFamily: F.bold, fontSize: 12.5, color: C.muted },

  ram: { marginHorizontal: 8, marginTop: 8, paddingVertical: 12, paddingHorizontal: 14, gap: 10, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  ramHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ramTitle: { fontFamily: F.bold, fontSize: 14, color: C.ink },
  ramCount: { flex: 1, textAlign: 'right', fontFamily: F.semi, fontSize: 12.5, color: C.muted },
  slBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,14,20,0.45)' },
  slDismiss: { flex: 1 },
  slSheet: { paddingTop: 18, paddingHorizontal: 18, gap: 14, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: C.card },
  slHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  slTitle: { flex: 1, fontFamily: F.display, fontSize: 21, lineHeight: 25, color: C.ink, letterSpacing: -0.3 },
  slClose: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.tile },
  slChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slChipThird: { flexBasis: '30%' },
  slChip: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 999, backgroundColor: C.tile },
  slChipOn: { backgroundColor: C.ink },
  slChipText: { fontFamily: F.bold, fontSize: 13, color: C.ink },
  slChipTextOn: { color: C.card },
  slCustom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  slInput: { width: 84, height: 44, borderRadius: 14, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.tile, fontFamily: F.bold, fontSize: 18, color: C.ink, textAlign: 'center' },
  slInputHint: { flex: 1, fontFamily: F.semi, fontSize: 12.5, color: C.muted },
  slDays: { gap: 10 },
  slLabel: { fontFamily: F.bold, fontSize: 13.5, color: C.ink },
  slWeek: { flexDirection: 'row', gap: 6 },
  slWeekday: { flex: 1, height: 38, paddingHorizontal: 2, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: C.tile },
  slWeekdayText: { fontFamily: F.bold, fontSize: 12, color: C.ink },
  slNote: { fontFamily: F.semi, fontSize: 12.5, color: C.muted },
  slExact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  slExactText: { flex: 1, fontFamily: F.semi, fontSize: 12, lineHeight: 17, color: C.ink },
  slActions: { flexDirection: 'row', gap: 10 },
  slBtn: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  slBtnGhost: { backgroundColor: C.tile },
  slBtnGhostText: { fontFamily: F.bold, fontSize: 15, color: C.ink },
  slBtnMain: { backgroundColor: C.ink },
  slBtnMainText: { fontFamily: F.bold, fontSize: 15, color: C.card },
  sf: { marginHorizontal: 8, marginTop: 8, borderRadius: 22, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  sfRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, paddingHorizontal: 14 },
  sfRowBorder: { borderTopWidth: 1, borderTopColor: C.line },
  sfBells: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  sfBell: { flexShrink: 1 },
  sfDays: { flex: 1, textAlign: 'center', fontFamily: F.semi, fontSize: 11.5, color: C.muted },
  sfSide: { flex: 1, gap: 3 },
  sfLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sfLabel: { fontFamily: F.semi, fontSize: 12, color: C.muted },
  sfTime: { fontFamily: F.display, fontSize: 26, lineHeight: 28, letterSpacing: -0.5, color: C.ink },
  sfMid: { alignItems: 'center', gap: 2, minWidth: 84 },
  sfMidText: { fontFamily: F.bold, fontSize: 11.5, color: C.muted },

  acc: { marginTop: 4, marginBottom: 8, borderTopWidth: 1, borderTopColor: C.line },
  accHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, paddingBottom: 8, paddingHorizontal: 16 },
  accTitle: { fontFamily: F.bold, fontSize: 14.5, color: C.ink },
  accSub: { fontFamily: F.medium, fontSize: 12, color: C.muted, marginTop: 1 },
  chev: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dl: { paddingHorizontal: 16 },
  it: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  itDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  itIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accentSoft },
  itBody: { flex: 1, minWidth: 0 },
  itNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itName: { flexShrink: 1, fontFamily: F.bold, fontSize: 13.5, color: C.ink },
  itNote: { fontFamily: F.medium, fontSize: 11.5, color: C.muted, marginTop: 1 },
  itTime: { flexShrink: 0, marginLeft: 'auto', fontFamily: F.bold, fontSize: 13, color: C.ink, fontVariant: ['tabular-nums'] },
  itBell: { width: 28, height: 28, borderRadius: 14, marginLeft: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.tile },
  itBellOn: { backgroundColor: C.accent },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginTop: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, backgroundColor: C.tile },
  noticeText: { flex: 1, fontFamily: F.semi, fontSize: 12.5, color: C.ink },
  nowChip: { overflow: 'hidden', fontFamily: F.heavy, fontSize: 9.5, color: C.onAccent, backgroundColor: C.accent, paddingHorizontal: 7, paddingVertical: 1.5, borderRadius: 999 },
}})
