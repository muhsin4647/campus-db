import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  AlertTriangle,
  LogOut,
} from 'lucide-react';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/googleAuth.ts';
import {
  createOrPopulateCampusSheet,
  findExistingCampusSheet,
  SHEET_HEADERS,
  SPREADSHEET_TITLE,
  WORKSHEET_TITLE,
} from './lib/googleSheets.ts';
import type { ExistingSpreadsheetInfo } from './lib/googleSheets.ts';
import type {
  AttendanceMode,
  CampusEvent,
  DiscoveryReport,
  SheetSyncResult,
  SourceVerificationResult,
} from './types/events.ts';
import { GoogleSignInButton } from './components/GoogleSignInButton.tsx';
import { SheetConfirmModal } from './components/SheetConfirmModal.tsx';
import { EventDetailDrawer } from './components/EventDetailDrawer.tsx';

type ActiveTab = 'database' | 'audit' | 'quality' | 'sheets';
type PresetMode = 'kochi-prioritized' | 'chronological';

function selectPresetIds(events: CampusEvent[], preset: PresetMode): string[] {
  const sorted = [...events].sort(
    (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
  );
  if (preset === 'chronological') {
    return sorted.slice(0, 5).map((e) => e.id);
  }
  // Prioritize Kochi / Kerala single-event sessions first, then fill with nearest India-accessible online AI/tech events
  const localStrict = sorted.filter((e) => e.isLocalKochiKerala && e.priorityRank === 1);
  const onlineOrSeries = sorted.filter((e) => !localStrict.some((l) => l.id === e.id));
  const combined = [...localStrict, ...onlineOrSeries].slice(0, 5);
  return combined
    .sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime())
    .map((e) => e.id);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('database');
  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [presetMode, setPresetMode] = useState<PresetMode>('kochi-prioritized');
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'All' | AttendanceMode>('All');
  const [inspectedEvent, setInspectedEvent] = useState<CampusEvent | null>(null);

  // Source verification state (Quality Control)
  const [verifications, setVerifications] = useState<Record<string, SourceVerificationResult>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [isVerifyingAll, setIsVerifyingAll] = useState(false);

  // Google Auth & Sheets state
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [existingSheet, setExistingSheet] = useState<ExistingSpreadsheetInfo | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SheetSyncResult | null>(null);

  const loadLiveEvents = async () => {
    setIsLoadingEvents(true);
    setDiscoverError(null);
    try {
      const res = await fetch('/api/events/discover');
      if (!res.ok) {
        throw new Error(`Discovery endpoint returned ${res.status}`);
      }
      const data = (await res.json()) as DiscoveryReport;
      setReport(data);
      setSelectedIds(selectPresetIds(data.verifiedEvents, presetMode));
    } catch (err: unknown) {
      setDiscoverError(err instanceof Error ? err.message : 'Unable to fetch live events.');
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    loadLiveEvents();
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      async (signedInUser, token) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        const found = await findExistingCampusSheet(token);
        setExistingSheet(found);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setExistingSheet(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setNeedsAuth(false);
        const found = await findExistingCampusSheet(result.accessToken);
        setExistingSheet(found);
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
    setExistingSheet(null);
  };

  const allVerifiedEvents = report?.verifiedEvents ?? [];

  const selectedEventsSorted = useMemo(() => {
    return allVerifiedEvents
      .filter((e) => selectedIds.includes(e.id))
      .sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime());
  }, [allVerifiedEvents, selectedIds]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allVerifiedEvents.filter((ev) => {
      if (modeFilter !== 'All' && ev.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        ev.event.toLowerCase().includes(q) ||
        ev.location.toLowerCase().includes(q) ||
        ev.audience.toLowerCase().includes(q) ||
        ev.category.toLowerCase().includes(q) ||
        ev.organizer.toLowerCase().includes(q)
      );
    });
  }, [allVerifiedEvents, modeFilter, searchQuery]);

  const handlePresetSwitch = (preset: PresetMode) => {
    setPresetMode(preset);
    if (report) {
      setSelectedIds(selectPresetIds(report.verifiedEvents, preset));
    }
  };

  const toggleSelectEvent = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 5) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const verifySingleEvent = async (ev: CampusEvent) => {
    setVerifyingId(ev.id);
    try {
      const res = await fetch('/api/events/verify-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: ev.id,
          eventName: ev.event,
          location: ev.location,
          sourceUrl: ev.sourceUrl,
          registrationUrl: ev.registrationUrl,
        }),
      });
      if (res.ok) {
        const result = (await res.json()) as SourceVerificationResult;
        setVerifications((prev) => ({ ...prev, [ev.id]: result }));
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const verifyAllSelected = async () => {
    setIsVerifyingAll(true);
    try {
      await Promise.all(selectedEventsSorted.map((ev) => verifySingleEvent(ev)));
    } finally {
      setIsVerifyingAll(false);
    }
  };

  const handleOpenSyncModal = async () => {
    setSyncError(null);
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      setActiveTab('sheets');
      setSyncError('Please sign in with Google first to authorize Google Sheets access.');
      return;
    }
    const found = await findExistingCampusSheet(token);
    setExistingSheet(found);
    setIsConfirmModalOpen(true);
  };

  const handleConfirmSheetSync = async () => {
    setIsSyncingSheet(true);
    setSyncError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setNeedsAuth(true);
        throw new Error('Your Google session expired. Please sign in again.');
      }
      const result = await createOrPopulateCampusSheet(
        token,
        selectedEventsSorted,
        existingSheet?.id || syncResult?.spreadsheetId || null
      );
      setSyncResult(result);
      setExistingSheet({
        id: result.spreadsheetId,
        name: result.spreadsheetTitle,
        webViewLink: result.spreadsheetUrl,
      });
      setIsConfirmModalOpen(false);
      setActiveTab('sheets');
    } catch (err: unknown) {
      setSyncError(err instanceof Error ? err.message : 'Failed to write to Google Sheets.');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const localKochiCount = allVerifiedEvents.filter((e) => e.isLocalKochiKerala).length;

  const qualityAudit = useMemo(() => {
    const names = selectedEventsSorted.map((e) => e.event.trim().toLowerCase());
    const hasDuplicates = new Set(names).size !== names.length;
    const missingFieldCount = selectedEventsSorted.reduce((acc, ev) => {
      const fields = [
        ev.event,
        ev.dateTimeDisplay,
        ev.location,
        ev.audience,
        ev.registrationUrl,
        ev.sourceUrl,
        ev.checkedAt,
      ];
      return acc + fields.filter((f) => !f || !f.trim()).length;
    }, 0);
    const isSortedAscending = selectedEventsSorted.every((ev, idx) => {
      if (idx === 0) return true;
      return (
        new Date(ev.startIso).getTime() >=
        new Date(selectedEventsSorted[idx - 1].startIso).getTime()
      );
    });
    const verifiedCount = selectedEventsSorted.filter((e) => verifications[e.id]).length;
    return {
      hasDuplicates,
      missingFieldCount,
      isSortedAscending,
      verifiedCount,
    };
  }, [selectedEventsSorted, verifications]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('database');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            CampusConnect
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                ['database', 'Event Database'],
                ['audit', 'Source Audit'],
                ['quality', 'Quality Control'],
                ['sheets', 'Google Sheets'],
              ] as Array<[ActiveTab, string]>
            ).map(([tabId, label]) => {
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {needsAuth ? (
              <GoogleSignInButton
                onClick={handleLogin}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
              />
            ) : (
              <button
                type="button"
                onClick={handleOpenSyncModal}
                disabled={selectedEventsSorted.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>
                  {existingSheet ? 'Update Campus Sheet' : 'Create Campus Sheet'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1380px] px-6 py-8 space-y-6">
        {/* Page Heading + Account Context */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Kochi &amp; Kerala Campus Opportunities · Primary Source: techsnap.in/events/city/kochi
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              Upcoming Tech Events &amp; Google Sheets Database
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!needsAuth && user && (
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-700">
                <span className="truncate max-w-[200px] font-medium">
                  {user.email || user.displayName}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={loadLiveEvents}
              disabled={isLoadingEvents}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingEvents ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isLoadingEvents ? 'Verifying Live Sources...' : 'Refresh Live Sources'}</span>
            </button>
          </div>
        </div>

        {/* Auth or Discovery Errors */}
        {(authError || discoverError || syncError) && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
            <span>{authError || discoverError || syncError}</span>
          </div>
        )}

        {/* Mobile Tab Navigation */}
        <div className="flex md:hidden items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1">
          {(
            [
              ['database', 'Database'],
              ['audit', 'Audit'],
              ['quality', 'Quality'],
              ['sheets', 'Sheets'],
            ] as Array<[ActiveTab, string]>
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                activeTab === tabId
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Four-Metric Summary Strip */}
        <section
          aria-label="Database summary"
          className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="bg-white px-5 py-4">
            <div className="text-xs text-slate-500">Verified Upcoming Events</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
              {isLoadingEvents ? '—' : allVerifiedEvents.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {report ? `${report.excludedEvents.length} closed or past excluded` : 'Checking calendar'}
            </div>
          </div>

          <div className="bg-white px-5 py-4">
            <div className="text-xs text-slate-500">Kochi In-Person / Hybrid</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
              {isLoadingEvents ? '—' : localKochiCount}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Prioritized in Kochi, Kerala
            </div>
          </div>

          <div className="bg-white px-5 py-4">
            <div className="text-xs text-slate-500">Selected for Event Database</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
              {selectedEventsSorted.length} / 5
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Sorted ascending by event date
            </div>
          </div>

          <div className="bg-white px-5 py-4">
            <div className="text-xs text-slate-500">Checked At (Asia/Kolkata)</div>
            <div className="mt-1.5 font-mono text-sm font-medium tabular-nums text-slate-900">
              {report ? report.checkedAtIst.replace(' (Asia/Kolkata)', '') : 'Checking...'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Live HTTP &amp; registration check
            </div>
          </div>
        </section>

        {/* TAB 1: EVENT DATABASE */}
        {activeTab === 'database' && (
          <section className="space-y-4">
            {/* Toolbar: Search, Mode Filters, Selection Presets */}
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1 max-w-md">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by event, venue, organizer, or audience..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(['All', 'Offline', 'Online', 'Hybrid'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setModeFilter(mode)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        modeFilter === mode
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 mr-1">
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Top 5 preset:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handlePresetSwitch('kochi-prioritized')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    presetMode === 'kochi-prioritized'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Kochi-Prioritized 5
                </button>
                <button
                  type="button"
                  onClick={() => handlePresetSwitch('chronological')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    presetMode === 'chronological'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Strict Next 5 Dates
                </button>
              </div>
            </div>

            {/* 7-Column Event Database Table */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Worksheet Preview: {SPREADSHEET_TITLE} / {WORKSHEET_TITLE}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Check up to 5 verified events to include in the Google Sheets export. Click any
                    event title to inspect source verification details.
                  </p>
                </div>
                {!needsAuth && (
                  <button
                    type="button"
                    onClick={handleOpenSyncModal}
                    disabled={selectedEventsSorted.length === 0}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Export {selectedEventsSorted.length} Selected Rows
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="w-10 px-4 py-3 font-medium">Row</th>
                      <th className="min-w-[220px] px-4 py-3 font-medium">Event</th>
                      <th className="min-w-[195px] px-4 py-3 font-medium">Date and time</th>
                      <th className="min-w-[210px] px-4 py-3 font-medium">Location</th>
                      <th className="min-w-[180px] px-4 py-3 font-medium">Audience</th>
                      <th className="min-w-[140px] px-4 py-3 font-medium">Registration URL</th>
                      <th className="min-w-[140px] px-4 py-3 font-medium">Source URL</th>
                      <th className="min-w-[185px] px-4 py-3 font-medium">Checked at</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {isLoadingEvents &&
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i} className="animate-pulse">
                          <td colSpan={8} className="px-4 py-4">
                            <div className="h-4 w-full rounded bg-slate-100" />
                          </td>
                        </tr>
                      ))}

                    {!isLoadingEvents && filteredEvents.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                          No verified upcoming events match your current filter. Clear the search or
                          refresh live sources.
                        </td>
                      </tr>
                    )}

                    {!isLoadingEvents &&
                      filteredEvents.map((ev) => {
                        const isSelected = selectedIds.includes(ev.id);
                        const exportIndex = selectedEventsSorted.findIndex((s) => s.id === ev.id);
                        return (
                          <tr
                            key={ev.id}
                            className={`transition-colors hover:bg-slate-50/80 ${
                              isSelected ? 'bg-blue-50/35' : 'bg-white'
                            }`}
                          >
                            <td className="px-4 py-3.5 align-top">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelectEvent(ev.id)}
                                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                  aria-label={`Include ${ev.event} in Google Sheet`}
                                />
                                {exportIndex >= 0 && (
                                  <span className="font-mono text-[11px] tabular-nums text-blue-700 font-medium">
                                    {exportIndex + 1}
                                  </span>
                                )}
                              </label>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <button
                                type="button"
                                onClick={() => setInspectedEvent(ev)}
                                className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline"
                              >
                                {ev.event}
                              </button>
                              <div className="mt-1 text-[11px] text-slate-500">
                                {ev.category} · {ev.registrationStatus} · {ev.priceDisplay}
                              </div>
                            </td>

                            <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-800">
                              {ev.dateTimeDisplay}
                            </td>

                            <td className="px-4 py-3.5 align-top text-slate-700">
                              {ev.location}
                            </td>

                            <td className="px-4 py-3.5 align-top text-slate-700">
                              {ev.audience}
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <a
                                href={ev.registrationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 hover:underline"
                              >
                                <span className="max-w-[160px] truncate">
                                  {ev.registrationUrl.replace(/^https?:\/\//, '')}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </a>
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <a
                                href={ev.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 hover:text-slate-900 hover:underline"
                              >
                                <span className="max-w-[160px] truncate">
                                  {ev.sourceUrl.replace(/^https?:\/\//, '')}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </a>
                            </td>

                            <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-600">
                              {ev.checkedAt}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 2: SOURCE AUDIT */}
        {activeTab === 'audit' && (
          <section className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">
                Crawled Public Event Calendars
              </h2>
              <p className="text-xs text-slate-600">
                Every discovery run inspects live JSON-LD event schedules and official organizer
                registration pages without submitting forms or personal information.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(report?.sourcePagesChecked || [
                  'https://techsnap.in/events/city/kochi',
                  'https://techsnap.in/hackathons/city/kochi',
                  'https://globalai.community/e/r2l6mh6q',
                ]).map((srcUrl) => (
                  <a
                    key={srcUrl}
                    href={srcUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3 text-xs font-mono text-slate-800 hover:bg-slate-50"
                  >
                    <span className="truncate">{srcUrl.replace(/^https?:\/\//, '')}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </a>
                ))}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-6 py-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Excluded Listings ({report?.excludedEvents.length ?? 0})
                </h2>
                <p className="text-xs text-slate-500">
                  Listings checked from the Kochi calendar that were excluded due to closed
                  registration, full capacity, past start times, or out-of-scope topics.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-5 py-3 font-medium">Event</th>
                      <th className="px-5 py-3 font-medium">Date and time</th>
                      <th className="px-5 py-3 font-medium">Location</th>
                      <th className="px-5 py-3 font-medium">Exclusion Reason</th>
                      <th className="px-5 py-3 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(report?.excludedEvents ?? []).map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3.5 font-medium text-slate-900">{ex.event}</td>
                        <td className="px-5 py-3.5 font-mono text-[11px] tabular-nums text-slate-600">
                          {ex.dateTimeDisplay}
                        </td>
                        <td className="px-5 py-3.5 text-slate-700">{ex.location}</td>
                        <td className="px-5 py-3.5 text-red-700">{ex.reason}</td>
                        <td className="px-5 py-3.5">
                          <a
                            href={ex.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 hover:underline"
                          >
                            <span>Inspect</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: QUALITY CONTROL */}
        {activeTab === 'quality' && (
          <section className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Data Quality Control &amp; Live Source Comparison
                  </h2>
                  <p className="text-xs text-slate-500">
                    Compare all {selectedEventsSorted.length} selected records against their live
                    original event and registration URLs before or after exporting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={verifyAllSelected}
                  disabled={isVerifyingAll || selectedEventsSorted.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isVerifyingAll
                      ? 'Checking All Selected Sources...'
                      : 'Run Live Source Verification'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <div className="text-slate-500">Missing or Empty Fields</div>
                  <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                    {qualityAudit.missingFieldCount === 0
                      ? '0 (All 7 columns populated)'
                      : `${qualityAudit.missingFieldCount} missing`}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Duplicate Records</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900">
                    {qualityAudit.hasDuplicates ? 'Duplicates detected' : 'None (0 duplicates)'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Ascending Chronological Order</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900">
                    {qualityAudit.isSortedAscending ? 'Verified' : 'Unsorted'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Live URL Checks Completed</div>
                  <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                    {qualityAudit.verifiedCount} / {selectedEventsSorted.length}
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-5 py-3 font-medium">Selected Event</th>
                    <th className="px-5 py-3 font-medium">Source HTTP</th>
                    <th className="px-5 py-3 font-medium">Registration HTTP</th>
                    <th className="px-5 py-3 font-medium">Field Cross-Check</th>
                    <th className="px-5 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {selectedEventsSorted.map((ev) => {
                    const v = verifications[ev.id];
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900">{ev.event}</div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                            {ev.dateTimeDisplay}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-mono tabular-nums">
                          {v ? (
                            <span className={v.sourceReachable ? 'text-emerald-700' : 'text-red-700'}>
                              HTTP {v.sourceHttpStatus}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not run</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-mono tabular-nums">
                          {v ? (
                            <span
                              className={
                                v.registrationReachable ? 'text-emerald-700' : 'text-red-700'
                              }
                            >
                              HTTP {v.registrationHttpStatus}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not run</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-slate-700">
                          {v ? (
                            <span>
                              Name {v.nameMatch ? 'match' : 'check'} · Venue{' '}
                              {v.venueMatch ? 'match' : 'check'} · Registration{' '}
                              {v.registrationOpenConfirmed ? 'open' : 'review'}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Click Verify to compare row against live source HTML
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => verifySingleEvent(ev)}
                            disabled={verifyingId === ev.id}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {verifyingId === ev.id ? 'Checking...' : 'Verify'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 4: GOOGLE SHEETS SYNC */}
        {activeTab === 'sheets' && (
          <section className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Google Sheets Database: {SPREADSHEET_TITLE}
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Creates a private Google Sheets spreadsheet named{' '}
                    <span className="font-medium text-slate-900">{SPREADSHEET_TITLE}</span> with a
                    single worksheet named{' '}
                    <span className="font-medium text-slate-900">{WORKSHEET_TITLE}</span>, frozen
                    header row, enabled filters, adjusted column widths, and the{' '}
                    {selectedEventsSorted.length} sorted verified events.
                  </p>
                </div>

                {needsAuth ? (
                  <GoogleSignInButton
                    onClick={handleLogin}
                    disabled={isLoggingIn}
                    label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenSyncModal}
                    disabled={selectedEventsSorted.length === 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {existingSheet
                        ? 'Update Campus Opportunities Sheet'
                        : 'Create & Populate Campus Opportunities'}
                    </span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-3 text-xs">
                <div>
                  <div className="text-slate-500">Google Account</div>
                  <div className="mt-1 font-medium text-slate-900">
                    {needsAuth
                      ? 'Sign-in required to create sheet'
                      : user?.email || user?.displayName || 'Connected'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Target Spreadsheet Status</div>
                  <div className="mt-1 font-medium text-slate-900">
                    {existingSheet ? (
                      <a
                        href={existingSheet.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        <span>Found &ldquo;{existingSheet.name}&rdquo;</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      'Ready to create new spreadsheet'
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Exact Column Schema (7)</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-700">
                    {SHEET_HEADERS.join(' · ')}
                  </div>
                </div>
              </div>
            </div>

            {syncResult && (
              <div className="rounded-xl border border-emerald-200 bg-white p-6 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Spreadsheet Created &amp; Verified in Google Sheets
                      </h3>
                      <p className="text-xs text-slate-600">
                        Read-back confirmed {syncResult.writtenRows.length} rows in{' '}
                        {syncResult.spreadsheetTitle} / {syncResult.worksheetTitle} · Frozen header:{' '}
                        {syncResult.frozenHeaderRow ? 'Yes' : 'No'} · Filter enabled:{' '}
                        {syncResult.filterEnabled ? 'Yes' : 'No'} · Synced at{' '}
                        <span className="font-mono">{syncResult.syncedAtIst}</span>
                      </p>
                    </div>
                  </div>
                  <a
                    href={syncResult.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <span>Open in Google Sheets</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        {syncResult.headers.map((h) => (
                          <th key={h} className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {syncResult.writtenRows.map((row, idx) => (
                        <tr key={idx}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`px-3.5 py-2.5 align-top ${
                                cIdx === 1 || cIdx === 6
                                  ? 'font-mono text-[11px] tabular-nums whitespace-nowrap'
                                  : ''
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <SheetConfirmModal
        isOpen={isConfirmModalOpen}
        events={selectedEventsSorted}
        existingSheetId={existingSheet?.id ?? null}
        isSubmitting={isSyncingSheet}
        onCancel={() => setIsConfirmModalOpen(false)}
        onConfirm={handleConfirmSheetSync}
      />

      <EventDetailDrawer
        event={inspectedEvent}
        verificationResult={inspectedEvent ? verifications[inspectedEvent.id] : undefined}
        isVerifying={Boolean(inspectedEvent && verifyingId === inspectedEvent.id)}
        onVerify={verifySingleEvent}
        onClose={() => setInspectedEvent(null)}
      />
    </div>
  );
}
