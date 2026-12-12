import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  MapPin,
  ArrowUpDown,
  Plus,
  ExternalLink,
  Bell,
  BellOff,
  Trophy,
} from 'lucide-react';
import type {
  AppliedHackathon,
  CampusEvent,
  DiscoveryReport,
  SheetSyncResult,
} from '../types/events.ts';
import type { EventTimingStatus } from '../lib/reminders.ts';

export type WorkspaceTab =
  | 'dashboard'
  | 'database'
  | 'applied'
  | 'audit'
  | 'quality'
  | 'sheets';

interface ActiveAlertItem {
  event: CampusEvent;
  timing: EventTimingStatus;
}

interface DashboardBentoProps {
  report: DiscoveryReport | null;
  isLoading: boolean;
  selectedEvents: CampusEvent[];
  syncResult: SheetSyncResult | null;
  presetMode: 'kochi-prioritized' | 'chronological';
  autoRemindHackathonsAndMeetups: boolean;
  remindedUpcomingCount: number;
  active24hAlerts: ActiveAlertItem[];
  appliedHackathons: AppliedHackathon[];
  onToggleMasterReminders: () => void;
  onTogglePreset: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onInspectEvent: (ev: CampusEvent) => void;
}

export const DashboardBento: React.FC<DashboardBentoProps> = ({
  report,
  isLoading,
  selectedEvents,
  syncResult,
  presetMode,
  autoRemindHackathonsAndMeetups,
  remindedUpcomingCount,
  active24hAlerts,
  appliedHackathons,
  onToggleMasterReminders,
  onTogglePreset,
  onNavigateTab,
  onInspectEvent,
}) => {
  const verified = report?.verifiedEvents ?? [];
  const excluded = report?.excludedEvents ?? [];

  const localEvents = verified.filter((e) => e.isLocalKochiKerala);
  const onlineEvents = verified.filter((e) => !e.isLocalKochiKerala);

  const nextUpcoming = verified.find((e) => e.priorityRank === 1) || verified[0];
  const nextKochiHighlight =
    localEvents.find((e) => e.event.includes('Global AI')) || localEvents[1] || localEvents[0];

  const totalCount = verified.length || 1;
  const offlineCount = verified.filter((e) => e.mode === 'Offline').length;
  const onlineCount = verified.filter((e) => e.mode === 'Online').length;
  const hybridCount = verified.filter((e) => e.mode === 'Hybrid').length;

  const offlinePct = Math.round((offlineCount / totalCount) * 100);
  const onlinePct = Math.round((onlineCount / totalCount) * 100);
  const hybridPct = Math.max(0, 100 - offlinePct - onlinePct);

  const localPct = Math.round((localEvents.length / totalCount) * 100);
  const remotePct = Math.max(0, 100 - localPct);

  const dateBuckets = useMemo(() => {
    return [
      {
        label: 'Dec 12',
        localCount: verified.filter(
          (e) => e.startIso.startsWith('2026-12-12') && e.isLocalKochiKerala
        ).length,
        onlineCount: verified.filter(
          (e) => e.startIso.startsWith('2026-12-12') && !e.isLocalKochiKerala
        ).length,
      },
      {
        label: 'Dec 17',
        localCount: verified.filter(
          (e) => e.startIso.startsWith('2026-12-17') && e.isLocalKochiKerala
        ).length,
        onlineCount: verified.filter(
          (e) => e.startIso.startsWith('2026-12-17') && !e.isLocalKochiKerala
        ).length,
      },
      {
        label: 'Jan 06',
        localCount: verified.filter(
          (e) => e.startIso.startsWith('2027-01-06') && e.isLocalKochiKerala
        ).length,
        onlineCount: verified.filter(
          (e) => e.startIso.startsWith('2027-01-06') && !e.isLocalKochiKerala
        ).length,
      },
      {
        label: 'Mar 06',
        localCount:
          verified.filter((e) => e.endIso?.startsWith('2027-03') && e.isLocalKochiKerala).length ||
          1,
        onlineCount: 0,
      },
    ];
  }, [verified]);

  const [activeBucketIndex, setActiveBucketIndex] = useState(0);
  const activeBucket = dateBuckets[activeBucketIndex] || dateBuckets[0];

  const readinessPct = Math.min(100, Math.round((selectedEvents.length / 5) * 100));

  const formatShortDate = (iso: string) => {
    const d = new Date(iso);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: '2-digit',
    }).format(d);
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
      {/* LEFT BENTO COLUMN (8 cols) */}
      <div className="xl:col-span-8 space-y-5">
        {/* TOP ROW: 2 SUMMARY CARDS */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Card 1: Upcoming Events */}
          <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#6561F5] dark:text-indigo-300">
                  <Calendar className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Upcoming Events
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                aria-label="Open Event Database"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => nextUpcoming && onInspectEvent(nextUpcoming)}
              disabled={!nextUpcoming}
              className="mt-4 w-full rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 px-4 py-3 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50 transition-colors truncate"
            >
              {isLoading
                ? 'Fetching live Techsnap calendar...'
                : nextUpcoming
                  ? `${nextUpcoming.event} — ${formatShortDate(nextUpcoming.startIso)}`
                  : 'No upcoming events found'}
            </button>

            <div className="mt-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3 py-1.5 text-slate-600 dark:text-slate-300">
                <span>Verified Open</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {verified.length} events
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3 py-1.5 text-slate-600 dark:text-slate-300">
                <span>Selected for Sheet</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedEvents.length} / 5 rows
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Kochi & Kerala Local */}
          <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FCEBF5] dark:bg-pink-950/60 text-[#D946EF] dark:text-pink-300">
                  <MapPin className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Kochi &amp; Kerala
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('audit')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                aria-label="Open Source Audit"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => nextKochiHighlight && onInspectEvent(nextKochiHighlight)}
              disabled={!nextKochiHighlight}
              className="mt-4 w-full rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 px-4 py-3 text-left text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50 transition-colors truncate"
            >
              {isLoading
                ? 'Verifying Kochi organizer pages...'
                : nextKochiHighlight
                  ? `${nextKochiHighlight.event} · ${nextKochiHighlight.city}`
                  : 'Checking local venues'}
            </button>

            <div className="mt-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3 py-1.5 text-slate-600 dark:text-slate-300">
                <span>In-Person / Hybrid Kochi</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {localEvents.length} verified
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3 py-1.5 text-slate-600 dark:text-slate-300">
                <span>Online (India Accessible)</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {onlineEvents.length} verified
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* MIDDLE WIDE CARD: UPCOMING OPPORTUNITY CADENCE */}
        <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Upcoming Opportunity Cadence
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTogglePreset}
                title="Switch Top-5 Selection Preset"
                className="flex h-9 items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{presetMode === 'kochi-prioritized' ? 'Kochi-5' : 'Chronological-5'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                aria-label="Inspect full schedule"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-12 items-center">
            <div className="md:col-span-4 space-y-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Live Calendar Window
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {verified.length}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">/verified</span>
                </div>
                <div className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {excluded.length} closed or past filtered out
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                    {localPct}%
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">Kochi Local</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#F4F5FA] dark:bg-slate-800/70 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                    {remotePct}%
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">Online India</span>
                </div>
              </div>
            </div>

            <div className="md:col-span-8 flex items-center gap-4">
              <div className="flex flex-col items-center gap-1.5 text-xs">
                {dateBuckets.map((bucket, idx) => {
                  const isActive = idx === activeBucketIndex;
                  return (
                    <button
                      key={bucket.label}
                      type="button"
                      onClick={() => setActiveBucketIndex(idx)}
                      className={`rounded-full px-3 py-1 font-mono text-[11px] tabular-nums transition-colors whitespace-nowrap ${
                        isActive
                          ? 'border border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/70 text-[#5C56F0] dark:text-indigo-200 font-semibold'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {bucket.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative flex-1">
                <div className="mb-2 flex items-center justify-center">
                  <span className="rounded-full bg-[#6561F5] px-3 py-1 font-mono text-[11px] font-semibold tabular-nums text-white shadow-sm">
                    {activeBucket.label}: {activeBucket.localCount} Kochi ·{' '}
                    {activeBucket.onlineCount} Online
                  </span>
                </div>

                <svg
                  viewBox="0 0 360 130"
                  className="h-32 w-full overflow-visible"
                  role="img"
                  aria-label="Kochi Local vs Online India event distribution across upcoming dates"
                >
                  <line
                    x1="0"
                    y1="30"
                    x2="360"
                    y2="30"
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="1"
                  />
                  <line
                    x1="0"
                    y1="65"
                    x2="360"
                    y2="65"
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="1"
                  />
                  <line
                    x1="0"
                    y1="100"
                    x2="360"
                    y2="100"
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="1"
                  />

                  <line
                    x1={55 + activeBucketIndex * 85}
                    y1="10"
                    x2={55 + activeBucketIndex * 85}
                    y2="112"
                    stroke="#6561F5"
                    strokeDasharray="4 4"
                    strokeWidth="1.25"
                    opacity="0.7"
                  />

                  <path
                    d="M 10 85 C 45 20, 90 105, 140 75 C 190 45, 235 95, 285 88 C 315 84, 340 60, 355 70"
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />

                  <path
                    d="M 10 68 C 45 35, 95 62, 140 42 C 185 22, 235 52, 285 28 C 315 16, 340 40, 355 34"
                    fill="none"
                    stroke="#6561F5"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                  />

                  <circle
                    cx={55 + activeBucketIndex * 85}
                    cy={[48, 42, 34, 32][activeBucketIndex]}
                    r="4.5"
                    fill="#6561F5"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                </svg>

                <div className="mt-1 flex items-center justify-center gap-5 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>Kochi Local</span>
                  <span aria-hidden="true">·</span>
                  <span>Online (India)</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM ROW: 2 ANALYTICS CARDS */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Card 3: Event Format Mix */}
          <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Event Format Mix
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                aria-label="Filter by format"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <div className="my-5 flex items-center justify-center">
              <div className="relative flex h-28 w-56 items-center justify-center">
                <div className="absolute left-3 bottom-3 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#D5F0EC] to-[#BCE7E1] font-mono text-xs font-semibold tabular-nums text-slate-800">
                  {hybridPct}%
                </div>
                <div className="z-10 flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-[#96DDD4] to-[#74CFC4] font-mono text-lg font-bold tabular-nums text-slate-900 shadow-sm">
                  {offlinePct}%
                </div>
                <div className="absolute right-2 top-2 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#C4ECE7] to-[#A6E2DA] font-mono text-xs font-semibold tabular-nums text-slate-800">
                  {onlinePct}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/70 p-3.5">
                <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {offlinePct}%
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Offline ({offlineCount})
                </div>
              </div>
              <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/70 p-3.5">
                <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                  {onlinePct}%
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Online ({onlineCount})
                </div>
              </div>
            </div>
          </div>

          {/* Card 4: Database Readiness */}
          <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Database Readiness
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('sheets')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                aria-label="Open Google Sheets sync"
              >
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="flex flex-col items-center">
                <div className="flex h-40 w-full items-end overflow-hidden rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/70">
                  <div
                    className="flex w-full flex-col items-center justify-center rounded-2xl bg-[#B8C2ED] dark:bg-indigo-400/80 transition-all"
                    style={{ height: `${Math.max(45, readinessPct)}%` }}
                  >
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      {selectedEvents.length} / 5
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-700">Selected Rows</span>
                  </div>
                </div>
                <div className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Event Records
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="flex h-40 w-full items-end overflow-hidden rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/70">
                  <div
                    className="flex w-full flex-col items-center justify-center rounded-2xl bg-[#BCE5DF] dark:bg-teal-400/80 transition-all"
                    style={{ height: '78%' }}
                  >
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      7 / 7
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-700">Columns Mapped</span>
                  </div>
                </div>
                <div className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Schema Compliance
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT RAIL (4 cols): ALERTS & NOTIFICATIONS */}
      <aside className="xl:col-span-4 rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Alerts &amp; Notifications
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('quality')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            aria-label="Open Quality Control"
          >
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>

        {/* Signature Gradient Banner */}
        <div className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-[#6E67F8] via-[#6561F5] to-[#5248E5] p-5 text-white shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-mono text-3xl font-bold tabular-nums">{readinessPct}%</div>
              <div className="mt-1 text-xs text-indigo-100">
                {syncResult ? 'Synced to Google Sheets' : 'Ready for Event Database'}
              </div>
            </div>
            <span className="rounded-full bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-600">
              ↗ IST
            </span>
          </div>

          <div className="mt-5 flex items-center justify-between text-[11px] text-indigo-100">
            <span>Campus Opportunities</span>
            <span>{selectedEvents.length} of 5 rows</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/25">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all"
              style={{ width: `${readinessPct}%` }}
            />
          </div>
        </div>

        {/* 24-Hour Hackathon & Meetup Reminder Toggle */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/60 px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              24h Hackathon &amp; Meetup Alerts
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {remindedUpcomingCount > 0
                ? `${remindedUpcomingCount} active · ${active24hAlerts.length} within 24h`
                : 'Local reminder 24h before start'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoRemindHackathonsAndMeetups}
            onClick={onToggleMasterReminders}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              autoRemindHackathonsAndMeetups
                ? 'bg-[#6561F5] text-white hover:bg-[#5550E6]'
                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {autoRemindHackathonsAndMeetups ? (
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{autoRemindHackathonsAndMeetups ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Upcoming Deadlines / Queue Timeline */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upcoming Deadlines
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('database')}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#6561F5]"
            >
              View all
            </button>
          </div>

          <div className="relative space-y-2.5 pl-4">
            <div
              className="pointer-events-none absolute left-1.5 top-4 bottom-4 border-l border-dashed border-slate-300 dark:border-slate-700"
              aria-hidden="true"
            />
            {selectedEvents.slice(0, 3).map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => onInspectEvent(ev)}
                className="relative flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/75 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/60 px-3.5 py-3 text-left hover:border-[#6561F5]/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {ev.event}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {ev.city} · {ev.mode}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[10px] text-slate-400">Scheduled</div>
                  <span className="mt-0.5 inline-flex items-center rounded-full bg-[#EFEFFE] dark:bg-indigo-950/70 px-2.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#5B55EC] dark:text-indigo-200">
                    {formatShortDate(ev.startIso)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Applied Hackathons From Your Side */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Trophy className="h-3.5 w-3.5 text-[#6561F5]" aria-hidden="true" />
              <span>My Applied Hackathons</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('applied')}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#6561F5]"
            >
              {appliedHackathons.length > 0 ? `View all (${appliedHackathons.length})` : 'Open'}
            </button>
          </div>

          {appliedHackathons.length === 0 ? (
            <button
              type="button"
              onClick={() => onNavigateTab('applied')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/40 px-3.5 py-3 text-left text-xs text-slate-600 dark:text-slate-300 hover:border-[#6561F5]/60 transition-colors"
            >
              <span>Track hackathons you applied to from your side</span>
              <Plus className="h-3.5 w-3.5 shrink-0 text-[#6561F5]" aria-hidden="true" />
            </button>
          ) : (
            <div className="space-y-2">
              {appliedHackathons.slice(0, 3).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    const linked = item.linkedEventId
                      ? verified.find((ev) => ev.id === item.linkedEventId)
                      : undefined;
                    if (linked) {
                      onInspectEvent(linked);
                    } else {
                      onNavigateTab('applied');
                    }
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/75 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/60 px-3.5 py-2.5 text-left hover:border-[#6561F5]/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {item.platformOrSource} · {item.teamName || item.location}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#EFEFFE] dark:bg-indigo-950/70 px-2.5 py-0.5 text-[10px] font-medium text-[#5B55EC] dark:text-indigo-200">
                    {item.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Audit & Exclusions */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Audit &amp; Exclusions
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('audit')}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#6561F5]"
            >
              View all
            </button>
          </div>

          <div className="relative space-y-2.5 pl-4">
            <div
              className="pointer-events-none absolute left-1.5 top-4 bottom-4 border-l border-dashed border-slate-300 dark:border-slate-700"
              aria-hidden="true"
            />
            {excluded.slice(0, 3).map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/75 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {ex.event}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {ex.reason}
                  </div>
                </div>
                <a
                  href={ex.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#6561F5]/40 text-[#6561F5] dark:text-indigo-300 hover:bg-[#EFEFFE] dark:hover:bg-indigo-950/60 transition-colors"
                  aria-label={`Inspect ${ex.event}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </a>
              </div>
            ))}
          </div>

          {syncResult && (
            <a
              href={syncResult.spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex items-center justify-between rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 transition-colors"
            >
              <span>Open Campus Opportunities Sheet</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          )}
        </div>
      </aside>
    </div>
  );
};
