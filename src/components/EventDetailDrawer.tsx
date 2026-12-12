import React from 'react';
import {
  X,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  Bell,
  BellOff,
  Trophy,
} from 'lucide-react';
import type {
  AppliedHackathon,
  ApplicationStatus,
  CampusEvent,
  SourceVerificationResult,
} from '../types/events.ts';
import { getEventTimingStatus } from '../lib/reminders.ts';
import { APPLICATION_STATUS_OPTIONS } from '../lib/appliedHackathons.ts';
import {
  getEventTimingSlotLabel,
  resolveEventGender,
  resolveEventPrizeInfo,
} from '../lib/geolocation.ts';

interface EventDetailDrawerProps {
  event: CampusEvent | null;
  verificationResult?: SourceVerificationResult;
  isVerifying: boolean;
  isReminded: boolean;
  appliedRecord: AppliedHackathon | null;
  onToggleReminder: (event: CampusEvent) => void;
  onToggleApplied: (event: CampusEvent) => void;
  onUpdateAppliedStatus: (id: string, status: ApplicationStatus) => void;
  onVerify: (event: CampusEvent) => void;
  onClose: () => void;
}

export const EventDetailDrawer: React.FC<EventDetailDrawerProps> = ({
  event,
  verificationResult,
  isVerifying,
  isReminded,
  appliedRecord,
  onToggleReminder,
  onToggleApplied,
  onUpdateAppliedStatus,
  onVerify,
  onClose,
}) => {
  if (!event) return null;

  const timing = getEventTimingStatus(event);
  const prizeInfo = resolveEventPrizeInfo(event);
  const genderEligibility = resolveEventGender(event);
  const timingSlot = getEventTimingSlotLabel(event.startIso);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-drawer-title"
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {event.category} · {event.mode} · {event.priceDisplay}
            </div>
            <h2
              id="event-drawer-title"
              className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {event.event}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Close event details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-sm">
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#F4F5FA] dark:bg-slate-800/60 px-4 py-3.5">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                24-Hour Local Notification Reminder
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                {timing.isUpcoming
                  ? timing.isWithin24Hours
                    ? `Starting soon (${timing.countdownLabel}) · Alert active`
                    : `Triggers 24h prior (${timing.triggerAtIst})`
                  : 'Event start window already reached'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onToggleReminder(event)}
              aria-pressed={isReminded}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isReminded
                  ? 'bg-[#6561F5] text-white hover:bg-[#5550E6]'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {isReminded ? (
                <>
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reminder On</span>
                </>
              ) : (
                <>
                  <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remind 24h</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/40 px-4 py-3.5">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                My Application Tracker
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {appliedRecord
                  ? `Marked ${appliedRecord.status} · ${appliedRecord.appliedAtIst}`
                  : 'Track this opportunity in My Applied Hackathons'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {appliedRecord && (
                <select
                  aria-label="Update application status"
                  value={appliedRecord.status}
                  onChange={(e) =>
                    onUpdateAppliedStatus(appliedRecord.id, e.target.value as ApplicationStatus)
                  }
                  className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-[#6561F5] focus:outline-none cursor-pointer"
                >
                  {APPLICATION_STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => onToggleApplied(event)}
                aria-pressed={Boolean(appliedRecord)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  appliedRecord
                    ? 'border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80'
                    : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{appliedRecord ? 'Applied' : 'Mark Applied'}</span>
              </button>
            </div>
          </div>

          <dl className="space-y-4">
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Date and time
              </dt>
              <dd className="mt-1 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                {event.dateTimeDisplay}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Location</dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{event.location}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Audience</dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{event.audience}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Organizer</dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{event.organizer}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Timing Window (IST)
              </dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{timingSlot}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Prize Pool
              </dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{prizeInfo.label}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Gender Eligibility
              </dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100">{genderEligibility}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Registration status
              </dt>
              <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {event.registrationStatus}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Checked at (Asia/Kolkata)
              </dt>
              <dd className="mt-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                {event.checkedAt}
              </dd>
            </div>
          </dl>

          <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Verified Links
            </div>
            <div className="flex flex-col gap-2">
              <a
                href={event.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs font-medium text-[#5B55EC] dark:text-indigo-300 hover:bg-slate-50 dark:hover:bg-slate-800/70"
              >
                <span className="truncate">Registration: {event.registrationUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <a
                href={event.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70"
              >
                <span className="truncate">Source: {event.sourceUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Live Source Verification
              </div>
              <button
                type="button"
                onClick={() => onVerify(event)}
                disabled={isVerifying}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                {isVerifying ? 'Checking...' : 'Check Live Source'}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">{event.verificationNotes}</p>

            {verificationResult && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs space-y-1.5 text-slate-800 dark:text-slate-200">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Live Verification Completed</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums">
                  Source HTTP {verificationResult.sourceHttpStatus} · Registration HTTP{' '}
                  {verificationResult.registrationHttpStatus}
                </div>
                <div>
                  Name match: {verificationResult.nameMatch ? 'Confirmed' : 'Review'} · Venue match:{' '}
                  {verificationResult.venueMatch ? 'Confirmed' : 'Review'} · Registration open:{' '}
                  {verificationResult.registrationOpenConfirmed ? 'Confirmed' : 'Review'}
                </div>
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  Verified at {verificationResult.checkedAt}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
