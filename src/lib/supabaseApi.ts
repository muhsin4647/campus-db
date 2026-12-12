import type { AppliedHackathon, CampusEvent, ExcludedEvent } from '../types/events.ts';
import type { ReminderPreferences } from './reminders.ts';
import { getFirebaseIdToken } from './googleAuth.ts';

export interface DbEventsResponse {
  configured: boolean;
  schemaReady: boolean;
  verifiedEvents: CampusEvent[];
  excludedEvents: ExcludedEvent[];
  message?: string;
}

export interface DbSyncResult {
  configured: boolean;
  syncedCount: number;
  excludedCount: number;
}

async function authHeaders(): Promise<HeadersInit> {
  const token = await getFirebaseIdToken();
  return token
    ? {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }
    : {
        'Content-Type': 'application/json',
      };
}

export async function fetchStoredEventsFromDb(): Promise<DbEventsResponse> {
  const res = await fetch('/api/db/events');
  if (!res.ok) {
    return {
      configured: false,
      schemaReady: false,
      verifiedEvents: [],
      excludedEvents: [],
    };
  }
  return (await res.json()) as DbEventsResponse;
}

export async function syncEventsToDb(
  verifiedEvents: CampusEvent[],
  excludedEvents: ExcludedEvent[]
): Promise<DbSyncResult> {
  const headers = await authHeaders();
  const res = await fetch('/api/db/events/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ verifiedEvents, excludedEvents }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Database sync failed (${res.status}).`);
  }
  return (await res.json()) as DbSyncResult;
}

export async function fetchRemindersFromDb(): Promise<ReminderPreferences | null> {
  const token = await getFirebaseIdToken();
  if (!token) return null;
  const res = await fetch('/api/db/reminders', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    configured?: boolean;
    preferences?: ReminderPreferences | null;
  };
  return data.preferences ?? null;
}

export async function saveRemindersToDb(prefs: ReminderPreferences): Promise<void> {
  const token = await getFirebaseIdToken();
  if (!token) return;
  await fetch('/api/db/reminders', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(prefs),
  }).catch(() => {
    // Keep local reminder state resilient when offline
  });
}

export async function logSheetSyncToDb(payload: {
  spreadsheetId: string;
  spreadsheetUrl: string;
  rowCount: number;
  syncedAtIst: string;
}): Promise<void> {
  const token = await getFirebaseIdToken();
  if (!token) return;
  await fetch('/api/db/sheet-logs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Non-blocking audit log
  });
}

export async function fetchAppliedHackathonsFromDb(): Promise<AppliedHackathon[] | null> {
  const token = await getFirebaseIdToken();
  if (!token) return null;
  const res = await fetch('/api/db/applied-hackathons', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    schemaReady?: boolean;
    items?: AppliedHackathon[];
  };
  if (!data.schemaReady) return null;
  return Array.isArray(data.items) ? data.items : [];
}

export async function saveAppliedHackathonsToDb(items: AppliedHackathon[]): Promise<void> {
  const token = await getFirebaseIdToken();
  if (!token) return;
  await fetch('/api/db/applied-hackathons', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  }).catch(() => {
    // Keep local applied hackathons resilient offline
  });
}
