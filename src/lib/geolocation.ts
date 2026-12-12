import type { CampusEvent, GenderEligibility } from '../types/events.ts';

export interface UserCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  label: string;
  source?: 'gps' | 'ip' | 'manual';
}

export const QUICK_AREA_PRESETS: UserCoordinates[] = [
  { latitude: 9.9816, longitude: 76.2999, label: 'Kochi (Ernakulam)', source: 'manual' },
  { latitude: 10.0159, longitude: 76.3419, label: 'Kakkanad / Infopark', source: 'manual' },
  { latitude: 10.0436, longitude: 76.3248, label: 'Kalamassery / CUSAT', source: 'manual' },
  { latitude: 10.0261, longitude: 76.3125, label: 'Edappally', source: 'manual' },
  { latitude: 10.1004, longitude: 76.357, label: 'Aluva', source: 'manual' },
  { latitude: 10.5276, longitude: 76.2144, label: 'Thrissur', source: 'manual' },
];

export type TimingFilterValue =
  | 'all'
  | 'next24h'
  | 'week'
  | 'month'
  | 'morning'
  | 'afternoon'
  | 'evening';

export type PrizeFilterValue = 'all' | 'has-prize' | 'no-prize-listed';

export type GenderFilterValue = 'all' | 'all-genders' | 'women-diversity';

export type LocationFilterValue =
  | 'all'
  | 'kochi-local'
  | 'online'
  | 'near-me-25'
  | 'near-me-100';

export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function getEventCoordinates(
  ev: CampusEvent
): { latitude: number; longitude: number } | null {
  if (typeof ev.latitude === 'number' && typeof ev.longitude === 'number') {
    return { latitude: ev.latitude, longitude: ev.longitude };
  }
  if (ev.mode === 'Online') return null;

  const loc = `${ev.location} ${ev.city}`.toLowerCase();
  if (loc.includes('rajagiri') || loc.includes('rset') || loc.includes('kakkanad')) {
    return { latitude: 10.0545, longitude: 76.3578 };
  }
  if (loc.includes('novotel') || loc.includes('infopark')) {
    return { latitude: 10.0088, longitude: 76.3616 };
  }
  if (loc.includes('muthoot') || loc.includes('varikoli')) {
    return { latitude: 9.9649, longitude: 76.4084 };
  }
  if (loc.includes('jain university')) {
    return { latitude: 10.0082, longitude: 76.3652 };
  }
  if (loc.includes('cusat') || loc.includes('kalamassery')) {
    return { latitude: 10.0436, longitude: 76.3248 };
  }
  if (loc.includes('kochi') || loc.includes('ernakulam')) {
    return { latitude: 9.9816, longitude: 76.2999 };
  }
  return null;
}

export function getEventIstHour(startIso: string): number {
  const d = new Date(startIso);
  if (Number.isNaN(d.getTime())) return 12;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hStr = parts.find((p) => p.type === 'hour')?.value || '12';
  const h = Number(hStr);
  return h === 24 ? 0 : h;
}

export function getEventTimingSlotLabel(startIso: string): 'Morning' | 'Afternoon' | 'Evening' {
  const hour = getEventIstHour(startIso);
  if (hour < 12) return 'Morning';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

export function matchesTimingFilter(
  startIso: string,
  filter: TimingFilterValue,
  nowMs: number
): boolean {
  if (filter === 'all') return true;
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) return false;

  const diffHours = (startMs - nowMs) / (1000 * 60 * 60);
  if (filter === 'next24h') {
    return diffHours >= 0 && diffHours <= 24;
  }
  if (filter === 'week') {
    return diffHours >= -24 && diffHours <= 24 * 7;
  }
  if (filter === 'month') {
    return diffHours >= -24 && diffHours <= 24 * 31;
  }

  const slot = getEventTimingSlotLabel(startIso);
  if (filter === 'morning') return slot === 'Morning';
  if (filter === 'afternoon') return slot === 'Afternoon';
  if (filter === 'evening') return slot === 'Evening';
  return true;
}

export function resolveEventPrizeInfo(ev: CampusEvent): {
  hasPrizePool: boolean;
  label: string;
} {
  if (typeof ev.hasPrizePool === 'boolean' && ev.prizePoolDisplay) {
    return { hasPrizePool: ev.hasPrizePool, label: ev.prizePoolDisplay };
  }
  const text = `${ev.event} ${ev.verificationNotes} ${ev.category}`.toLowerCase();
  if (
    text.includes('prize') ||
    text.includes('₹') ||
    text.includes('rs.') ||
    text.includes('inr') ||
    text.includes('hackathon')
  ) {
    return {
      hasPrizePool: true,
      label: ev.prizePoolDisplay || 'Prize pool / rewards listed on page',
    };
  }
  return {
    hasPrizePool: false,
    label: ev.prizePoolDisplay || 'Not specified',
  };
}

export function resolveEventGender(ev: CampusEvent): GenderEligibility {
  if (ev.genderEligibility) return ev.genderEligibility;
  const text = `${ev.event} ${ev.audience} ${ev.verificationNotes}`.toLowerCase();
  if (
    text.includes('women only') ||
    text.includes('women in tech') ||
    text.includes('female only') ||
    text.includes('girls only')
  ) {
    return 'Women & Diversity';
  }
  return 'All Genders';
}

async function resolveAreaLabel(latitude: number, longitude: number): Promise<string> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude.toFixed(5)
      )}&lon=${encodeURIComponent(longitude.toFixed(5))}`,
      { signal: controller.signal }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        address?: {
          suburb?: string;
          city_district?: string;
          city?: string;
          town?: string;
          state?: string;
        };
      };
      const a = data.address;
      const locality = a?.suburb || a?.city_district || a?.city || a?.town;
      if (locality && a?.state) return `${locality}, ${a.state}`;
      if (locality) return locality;
    }
  } catch {
    // Fallback to coordinate summary
  } finally {
    window.clearTimeout(timeout);
  }
  const latLabel = `${Math.abs(latitude).toFixed(2)}°${latitude >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(longitude).toFixed(2)}°${longitude >= 0 ? 'E' : 'W'}`;
  return `${latLabel}, ${lonLabel}`;
}

function tryBrowserGeolocation(): Promise<UserCoordinates> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser geolocation unavailable.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const label = await resolveAreaLabel(latitude, longitude);
        resolve({
          latitude,
          longitude,
          accuracyMeters: Math.round(accuracy),
          label,
          source: 'gps',
        });
      },
      (err) => {
        reject(new Error(err.message || 'Browser geolocation blocked.'));
      },
      {
        enableHighAccuracy: false,
        timeout: 5500,
        maximumAge: 180000,
      }
    );
  });
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4000): Promise<T | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function tryIpGeolocation(): Promise<UserCoordinates | null> {
  // 1. Server-side IP lookup using request X-Forwarded-For (works seamlessly in Cloud Run)
  const serverData = await fetchJsonWithTimeout<{
    detected?: boolean;
    latitude?: number;
    longitude?: number;
    label?: string;
  }>('/api/location/ip', 4500);
  if (
    serverData?.detected &&
    typeof serverData.latitude === 'number' &&
    typeof serverData.longitude === 'number'
  ) {
    return {
      latitude: serverData.latitude,
      longitude: serverData.longitude,
      label: serverData.label || 'Detected Area',
      source: 'ip',
    };
  }

  // 2. Direct client IP geolocation fallback (useful on localhost or proxied previews)
  const ipWho = await fetchJsonWithTimeout<{
    success?: boolean;
    latitude?: number;
    longitude?: number;
    city?: string;
    region?: string;
  }>('https://ipwho.is/', 4000);
  if (
    ipWho?.success &&
    typeof ipWho.latitude === 'number' &&
    typeof ipWho.longitude === 'number'
  ) {
    const label = [ipWho.city, ipWho.region].filter(Boolean).join(', ') || 'Detected Area';
    return {
      latitude: ipWho.latitude,
      longitude: ipWho.longitude,
      label,
      source: 'ip',
    };
  }

  const ipApi = await fetchJsonWithTimeout<{
    latitude?: number;
    longitude?: number;
    city?: string;
    region?: string;
  }>('https://ipapi.co/json/', 4000);
  if (typeof ipApi?.latitude === 'number' && typeof ipApi?.longitude === 'number') {
    const label = [ipApi.city, ipApi.region].filter(Boolean).join(', ') || 'Detected Area';
    return {
      latitude: ipApi.latitude,
      longitude: ipApi.longitude,
      label,
      source: 'ip',
    };
  }

  return null;
}

export async function fetchUserLocation(): Promise<UserCoordinates> {
  try {
    return await tryBrowserGeolocation();
  } catch {
    // Embedded preview iframes often restrict navigator.geolocation via Permissions-Policy.
    // Automatically fall back to network IP geolocation.
    const ipCoords = await tryIpGeolocation();
    if (ipCoords) {
      return ipCoords;
    }
    throw new Error(
      'Automatic location lookup was blocked here. Pick or search your city/area below to calculate distances near you.'
    );
  }
}

export async function searchPlaceCoordinates(query: string): Promise<UserCoordinates[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const res = await fetch(`/api/location/geocode?q=${encodeURIComponent(trimmed)}`);
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || 'Unable to search that place right now.');
  }
  const data = (await res.json()) as {
    results?: Array<{ latitude: number; longitude: number; label: string }>;
  };
  return (data.results ?? []).map((item) => ({
    ...item,
    source: 'manual' as const,
  }));
}
