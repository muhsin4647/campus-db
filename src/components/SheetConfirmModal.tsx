import React from 'react';
import { X, FileSpreadsheet, AlertCircle } from 'lucide-react';
import type { CampusEvent } from '../types/events.ts';
import { SPREADSHEET_TITLE, WORKSHEET_TITLE, SHEET_HEADERS } from '../lib/googleSheets.ts';

interface SheetConfirmModalProps {
  isOpen: boolean;
  events: CampusEvent[];
  existingSheetId: string | null;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const SheetConfirmModal: React.FC<SheetConfirmModalProps> = ({
  isOpen,
  events,
  existingSheetId,
  isSubmitting,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-confirm-title"
    >
      <div className="w-full max-w-xl rounded-[24px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#6561F5] dark:text-indigo-300">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id="sheet-confirm-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {existingSheetId
                ? 'Confirm Google Sheet Update'
                : 'Confirm Google Sheet Creation'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm text-slate-700 dark:text-slate-300">
          <p>
            {existingSheetId
              ? 'An existing "Campus Opportunities" spreadsheet was found in your Google Drive. Confirming will replace the contents of its "Event Database" worksheet with the verified records below.'
              : 'Confirming will create a new private Google Sheets file in your Google Drive and populate it with the verified upcoming events listed below.'}
          </p>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F5FA] dark:bg-slate-800/60 p-4 space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Spreadsheet Name</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {SPREADSHEET_TITLE}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Worksheet Tab</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {WORKSHEET_TITLE}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Records to Write</span>
              <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {events.length} verified upcoming rows (ascending date order)
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Sheet Formatting</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Frozen row 1 · Filter enabled · Adjusted column widths
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400 block mb-1">
                Column Headers (7)
              </span>
              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                {SHEET_HEADERS.join(' | ')}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Events included in this write operation:
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              {events.map((ev, index) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                    {index + 1}. {ev.event}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {ev.dateTimeDisplay.replace(' (UTC+05:30)', '')}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {existingSheetId && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Any previous rows inside the existing &ldquo;{WORKSHEET_TITLE}&rdquo; tab will be
                overwritten with these {events.length} verified records.
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="rounded-full bg-[#6561F5] px-5 py-2 text-xs font-medium text-white hover:bg-[#5550E6] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isSubmitting
              ? 'Writing to Google Sheets...'
              : existingSheetId
                ? 'Confirm and Update Sheet'
                : 'Confirm and Create Sheet'}
          </button>
        </div>
      </div>
    </div>
  );
};
