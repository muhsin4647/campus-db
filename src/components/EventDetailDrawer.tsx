import React from 'react';
import { X, ExternalLink, CheckCircle2, RefreshCw } from 'lucide-react';
import type { CampusEvent, SourceVerificationResult } from '../types/events.ts';

interface EventDetailDrawerProps {
  event: CampusEvent | null;
  verificationResult?: SourceVerificationResult;
  isVerifying: boolean;
  onVerify: (event: CampusEvent) => void;
  onClose: () => void;
}

export const EventDetailDrawer: React.FC<EventDetailDrawerProps> = ({
  event,
  verificationResult,
  isVerifying,
  onVerify,
  onClose,
}) => {
  if (!event) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-drawer-title"
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {event.category} · {event.mode} · {event.priceDisplay}
            </div>
            <h2 id="event-drawer-title" className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
              {event.event}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Close event details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-sm">
          <dl className="space-y-4">
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Date and time</dt>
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
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Registration status</dt>
              <dd className="mt-1 text-slate-900 dark:text-slate-100 font-medium">{event.registrationStatus}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Checked at (Asia/Kolkata)</dt>
              <dd className="mt-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                {event.checkedAt}
              </dd>
            </div>
          </dl>

          <div className="space-y-2.5 border-t border-slate-200 dark:border-slate-800 pt-5">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Verified Links</div>
            <div className="flex flex-col gap-2">
              <a
                href={event.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-medium text-[#6B66F6] dark:text-indigo-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="truncate">Registration: {event.registrationUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <a
                href={event.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="truncate">Source: {event.sourceUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Live Source Verification</div>
              <button
                type="button"
                onClick={() => onVerify(event)}
                disabled={isVerifying}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                {isVerifying ? 'Checking...' : 'Check Live Source'}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">{event.verificationNotes}</p>

            {verificationResult && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/40 p-3.5 text-xs space-y-1.5 text-slate-800 dark:text-slate-200">
                <div className="flex items-center gap-1.5 font-medium text-emerald-800 dark:text-emerald-300">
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
