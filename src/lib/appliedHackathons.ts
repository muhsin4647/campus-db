import type { AppliedHackathon, ApplicationStatus, CampusEvent } from '../types/events.ts';
import { resolveEventPrizeInfo } from './geolocation.ts';

const APPLIED_STORAGE_KEY = 'campusconnect_applied_hackathons_v1';

export const APPLICATION_STATUS_OPTIONS: ApplicationStatus[] = [
  'Applied',
  'Shortlisted',
  'Submitted',
  'Finalist',
  'Withdrawn',
];

export function formatCurrentIstTimestamp(date = new Date()): string {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted.replace(',', '')} IST`;
}

export function loadAppliedHackathons(): AppliedHackathon[] {
  try {
    const raw = window.localStorage.getItem(APPLIED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AppliedHackathon =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as AppliedHackathon).id === 'string' &&
        typeof (item as AppliedHackathon).title === 'string'
    );
  } catch {
    return [];
  }
}

export function saveAppliedHackathons(items: AppliedHackathon[]): void {
  try {
    window.localStorage.setItem(APPLIED_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function createAppliedFromCampusEvent(
  ev: CampusEvent,
  overrides?: Partial<AppliedHackathon>
): AppliedHackathon {
  const prizeInfo = resolveEventPrizeInfo(ev);
  let hostname = 'CampusConnect';
  try {
    hostname = new URL(ev.registrationUrl).hostname.replace(/^www\./, '');
  } catch {
    // Keep fallback source label
  }
  const nowIso = new Date().toISOString();

  return {
    id: ev.id,
    linkedEventId: ev.id,
    title: ev.event,
    organizer: ev.organizer,
    platformOrSource: hostname,
    registrationUrl: ev.registrationUrl,
    dateTimeDisplay: ev.dateTimeDisplay,
    location: ev.location,
    mode: ev.mode,
    prizePoolDisplay: prizeInfo.label,
    status: 'Applied',
    teamName: '',
    projectIdea: '',
    notes: '',
    appliedAtIst: formatCurrentIstTimestamp(),
    updatedAtIso: nowIso,
    ...overrides,
  };
}

export function mergeAppliedHackathons(
  localItems: AppliedHackathon[],
  remoteItems: AppliedHackathon[]
): AppliedHackathon[] {
  const byId = new Map<string, AppliedHackathon>();
  for (const item of remoteItems) {
    byId.set(item.id, item);
  }
  for (const item of localItems) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    const localTs = Date.parse(item.updatedAtIso || '') || 0;
    const remoteTs = Date.parse(existing.updatedAtIso || '') || 0;
    if (localTs >= remoteTs) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => (Date.parse(b.updatedAtIso || '') || 0) - (Date.parse(a.updatedAtIso || '') || 0)
  );
}
