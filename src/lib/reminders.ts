import type { CampusEvent } from '../types/events.ts';

const STORAGE_KEY = 'campusconnect_24h_reminders_v1';
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export type BrowserPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface ReminderPreferences {
  autoRemindHackathonsAndMeetups: boolean;
  remindedEventIds: string[];
  dismissedAlertIds: string[];
  firedBrowserAlertIds: string[];
}

const DEFAULT_PREFS: ReminderPreferences = {
  autoRemindHackathonsAndMeetups: false,
  remindedEventIds: [],
  dismissedAlertIds: [],
  firedBrowserAlertIds: [],
};

export function loadReminderPreferences(): ReminderPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReminderPreferences>;
    return {
      autoRemindHackathonsAndMeetups: Boolean(parsed.autoRemindHackathonsAndMeetups),
      remindedEventIds: Array.isArray(parsed.remindedEventIds) ? parsed.remindedEventIds : [],
      dismissedAlertIds: Array.isArray(parsed.dismissedAlertIds) ? parsed.dismissedAlertIds : [],
      firedBrowserAlertIds: Array.isArray(parsed.firedBrowserAlertIds)
        ? parsed.firedBrowserAlertIds
        : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveReminderPreferences(prefs: ReminderPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function isHackathonOrMeetup(event: CampusEvent): boolean {
  const haystack = `${event.category} ${event.event}`.toLowerCase();
  return (
    haystack.includes('hackathon') ||
    haystack.includes('meetup') ||
    haystack.includes('workshop') ||
    haystack.includes('challenge') ||
    haystack.includes('alliance') ||
    haystack.includes('startup')
  );
}

export function getBrowserNotificationPermission(): BrowserPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return getBrowserNotificationPermission();
  }
}

export interface EventTimingStatus {
  msUntilStart: number;
  isUpcoming: boolean;
  isWithin24Hours: boolean;
  countdownLabel: string;
  triggerAtIst: string;
}

export function formatIstShort(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute} IST`;
}

export function getEventTimingStatus(event: CampusEvent, nowMs = Date.now()): EventTimingStatus {
  const startMs = new Date(event.startIso).getTime();
  const msUntilStart = startMs - nowMs;
  const triggerAtIst = formatIstShort(new Date(startMs - TWENTY_FOUR_HOURS_MS));

  if (Number.isNaN(startMs) || msUntilStart <= 0) {
    return {
      msUntilStart,
      isUpcoming: false,
      isWithin24Hours: false,
      countdownLabel: 'Started / Ongoing',
      triggerAtIst,
    };
  }

  const totalMinutes = Math.floor(msUntilStart / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  let countdownLabel = '';
  if (days > 0) {
    countdownLabel = `In ${days}d ${hours}h`;
  } else if (hours > 0) {
    countdownLabel = `In ${hours}h ${minutes}m`;
  } else {
    countdownLabel = `In ${Math.max(1, minutes)}m`;
  }

  return {
    msUntilStart,
    isUpcoming: true,
    isWithin24Hours: msUntilStart <= TWENTY_FOUR_HOURS_MS,
    countdownLabel,
    triggerAtIst,
  };
}

export function sendBrowserNotification(event: CampusEvent, countdownLabel: string): boolean {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    window.Notification.permission !== 'granted'
  ) {
    return false;
  }
  try {
    new window.Notification(`Upcoming Event (${countdownLabel}): ${event.event}`, {
      body: `${event.dateTimeDisplay} · ${event.location}`,
      tag: `campusconnect-24h-${event.id}`,
    });
    return true;
  } catch {
    return false;
  }
}
