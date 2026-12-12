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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-confirm-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h2 id="sheet-confirm-title" className="text-base font-semibold text-slate-900">
              {existingSheetId
                ? 'Confirm Google Sheet Update'
                : 'Confirm Google Sheet Creation'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm text-slate-700">
          <p>
            {existingSheetId
              ? 'An existing "Campus Opportunities" spreadsheet was found in your Google Drive. Confirming will replace the contents of its "Event Database" worksheet with the verified records below.'
              : 'Confirming will create a new private Google Sheets file in your Google Drive and populate it with the verified upcoming events listed below.'}
          </p>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Spreadsheet Name</span>
              <span className="font-medium text-slate-900">{SPREADSHEET_TITLE}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Worksheet Tab</span>
              <span className="font-medium text-slate-900">{WORKSHEET_TITLE}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Records to Write</span>
              <span className="font-mono font-medium tabular-nums text-slate-900">
                {events.length} verified upcoming rows (ascending date order)
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Sheet Formatting</span>
              <span className="font-medium text-slate-900">
                Frozen row 1 · Filter enabled · Adjusted column widths
              </span>
            </div>
            <div className="pt-1 border-t border-slate-200">
              <span className="text-slate-500 block mb-1">Column Headers (7)</span>
              <span className="font-mono text-[11px] text-slate-800">
                {SHEET_HEADERS.join(' | ')}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-600">
              Events included in this write operation:
            </div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {events.map((ev, index) => (
                <li
                  key={ev.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                >
                  <span className="truncate font-medium text-slate-900">
                    {index + 1}. {ev.event}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-slate-500">
                    {ev.dateTimeDisplay.replace(' (UTC+05:30)', '')}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {existingSheetId && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
              <span>
                Any previous rows inside the existing &ldquo;{WORKSHEET_TITLE}&rdquo; tab will be
                overwritten with these {events.length} verified records.
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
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
