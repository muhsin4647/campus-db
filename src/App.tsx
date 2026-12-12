import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  AlertTriangle,
  ClipboardCheck,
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
import { DashboardBento } from './components/DashboardBento.tsx';

type ActiveTab = 'dashboard' | 'database' | 'audit' | 'quality' | 'sheets';
type PresetMode = 'kochi-prioritized' | 'chronological';

function selectPresetIds(events: CampusEvent[], preset: PresetMode): string[] {
  const sorted = [...events].sort(
    (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
  );
  if (preset === 'chronological') {
    return sorted.slice(0, 5).map((e) => e.id);
  }
  const localStrict = sorted.filter((e) => e.isLocalKochiKerala && e.priorityRank === 1);
  const onlineOrSeries = sorted.filter((e) => !localStrict.some((l) => l.id === e.id));
  const combined = [...localStrict, ...onlineOrSeries].slice(0, 5);
  return combined
    .sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime())
    .map((e) => e.id);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isDark, setIsDark] = useState(false);

  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [presetMode, setPresetMode] = useState<PresetMode>('kochi-prioritized');
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'All' | AttendanceMode>('All');
  const [inspectedEvent, setInspectedEvent] = useState<CampusEvent | null>(null);

  const [verifications, setVerifications] = useState<Record<string, SourceVerificationResult>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [isVerifyingAll, setIsVerifyingAll] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [existingSheet, setExistingSheet] = useState<ExistingSpreadsheetInfo | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SheetSyncResult | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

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

  const handleTogglePreset = () => {
    const next: PresetMode =
      presetMode === 'kochi-prioritized' ? 'chronological' : 'kochi-prioritized';
    handlePresetSwitch(next);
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

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'database', label: 'Events', icon: <CalendarDays className="h-4 w-4" /> },
    { id: 'audit', label: 'Source Audit', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'quality', label: 'Quality Check', icon: <ShieldCheck className="h-4 w-4" /> },
    { id: 'sheets', label: 'Google Sheets', icon: <FileSpreadsheet className="h-4 w-4" /> },
  ];

  const pageTitles: Record<ActiveTab, string> = {
    dashboard: 'Dashboard',
    database: 'Events Database',
    audit: 'Source Audit',
    quality: 'Quality Control',
    sheets: 'Google Sheets Sync',
  };

  const renderEventTable = (compactHeading: boolean) => (
    <div className="overflow-hidden rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
      <div className="flex flex-col gap-3 border-b border-slate-200/80 dark:border-slate-800 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {compactHeading
              ? `Event Database Preview (${selectedEventsSorted.length} / 5 Selected)`
              : `Worksheet: ${SPREADSHEET_TITLE} / ${WORKSHEET_TITLE}`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select up to 5 verified upcoming events sorted chronologically. Click any event name to
            inspect source verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-full bg-[#F4F5FB] dark:bg-slate-800 p-1">
            {(['All', 'Offline', 'Online', 'Hybrid'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setModeFilter(mode)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  modeFilter === mode
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-[#F8F9FD] dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
              <th className="w-12 px-5 py-3 font-medium">Row</th>
              <th className="min-w-[220px] px-4 py-3 font-medium">Event</th>
              <th className="min-w-[195px] px-4 py-3 font-medium">Date and time</th>
              <th className="min-w-[200px] px-4 py-3 font-medium">Location</th>
              <th className="min-w-[180px] px-4 py-3 font-medium">Audience</th>
              <th className="min-w-[140px] px-4 py-3 font-medium">Registration URL</th>
              <th className="min-w-[140px] px-4 py-3 font-medium">Source URL</th>
              <th className="min-w-[180px] px-4 py-3 font-medium">Checked at</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoadingEvents &&
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="animate-pulse">
                  <td colSpan={8} className="px-5 py-4">
                    <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800" />
                  </td>
                </tr>
              ))}

            {!isLoadingEvents && filteredEvents.length === 0 && (
              <tr>
                <td colSpan={8} className="px-6 py-10 text-center text-slate-500 dark:text-slate-400">
                  No verified upcoming events match your search or format filter.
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
                    className={`transition-colors hover:bg-[#F7F8FD] dark:hover:bg-slate-800/40 ${
                      isSelected ? 'bg-[#EFEFFE]/45 dark:bg-indigo-950/20' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <td className="px-5 py-3.5 align-top">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectEvent(ev.id)}
                          className="h-4 w-4 rounded border-slate-300 text-[#6B66F6] focus:ring-[#6B66F6]"
                          aria-label={`Include ${ev.event} in Google Sheet`}
                        />
                        {exportIndex >= 0 && (
                          <span className="font-mono text-[11px] tabular-nums text-[#6B66F6] dark:text-indigo-300 font-semibold">
                            {exportIndex + 1}
                          </span>
                        )}
                      </label>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <button
                        type="button"
                        onClick={() => setInspectedEvent(ev)}
                        className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:text-[#6B66F6] dark:hover:text-indigo-300 hover:underline"
                      >
                        {ev.event}
                      </button>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {ev.category} · {ev.registrationStatus} · {ev.priceDisplay}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                      {ev.dateTimeDisplay}
                    </td>

                    <td className="px-4 py-3.5 align-top text-slate-700 dark:text-slate-300">
                      {ev.location}
                    </td>

                    <td className="px-4 py-3.5 align-top text-slate-700 dark:text-slate-300">
                      {ev.audience}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <a
                        href={ev.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6B66F6] dark:text-indigo-300 hover:underline"
                      >
                        <span className="max-w-[140px] truncate">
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
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline"
                      >
                        <span className="max-w-[140px] truncate">
                          {ev.sourceUrl.replace(/^https?:\/\//, '')}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    </td>

                    <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {ev.checkedAt}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#ECEEF7] dark:bg-[#090D16] p-3 sm:p-5 lg:p-6">
      {/* Main Rounded Workspace Shell */}
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-[1440px] flex-col rounded-[28px] bg-[#F7F8FD] dark:bg-[#111827] p-4 sm:p-6 shadow-[0_12px_40px_rgba(15,23,42,0.06)]">
        {/* TOP HEADER BAR */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6">
          <div className="flex items-center gap-6 lg:gap-10">
            {/* Brand Mark */}
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#6B66F6] text-white shadow-sm">
                <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current" aria-hidden="true">
                  <path d="M5 4l14 8-14 8 4-8-4-8z" />
                </svg>
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                campusconnect.
              </span>
            </button>

            {/* Search Pill + Refresh Circle */}
            <div className="hidden sm:flex items-center gap-2.5">
              <div className="relative w-64 md:w-72">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (activeTab !== 'dashboard' && activeTab !== 'database') {
                      setActiveTab('database');
                    }
                  }}
                  placeholder="Search events, venues..."
                  className="h-10 w-full rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-[0_2px_8px_rgba(15,23,42,0.03)] focus:border-[#6B66F6] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={loadLiveEvents}
                disabled={isLoadingEvents}
                title="Refresh Live Sources"
                aria-label="Refresh Live Sources"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-[#6B66F6] transition-colors"
              >
                <RefreshCw className={`h-4 w-4 ${isLoadingEvents ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-2.5">
            {/* Light / Dark Theme Pill Switch */}
            <div className="flex items-center rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
              <button
                type="button"
                onClick={() => setIsDark(false)}
                aria-label="Light mode"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  !isDark
                    ? 'bg-[#6B66F6] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sun className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsDark(true)}
                aria-label="Dark mode"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  isDark
                    ? 'bg-[#6B66F6] text-white'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Moon className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('quality')}
              aria-label="Quality Control"
              title="Quality Control"
              className="hidden md:flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-[#6B66F6] transition-colors"
            >
              <ClipboardCheck className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sheets')}
              aria-label="Google Sheets Sync"
              title="Google Sheets Sync"
              className="hidden md:flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-[#6B66F6] transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4" />
            </button>

            {needsAuth ? (
              <GoogleSignInButton
                onClick={handleLogin}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
              />
            ) : (
              <div className="flex items-center gap-2 rounded-full border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 py-1 pl-1.5 pr-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Google user'}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#6B66F6] text-xs font-semibold text-white">
                    {(user?.displayName || user?.email || 'U').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[140px] truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                  {user?.displayName || user?.email}
                </span>
              </div>
            )}
          </div>
        </header>

        {/* BODY: LEFT PILL SIDEBAR + MAIN VIEWPORT */}
        <div className="flex flex-1 flex-col gap-6 lg:flex-row">
          {/* LEFT SIDEBAR */}
          <aside className="flex flex-row lg:flex-col justify-between gap-4 lg:w-48 shrink-0">
            <nav className="flex flex-row lg:flex-col gap-2.5 overflow-x-auto pb-1 lg:pb-0">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex h-11 items-center gap-3 rounded-full px-4 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#6B66F6] text-white shadow-[0_6px_18px_rgba(107,102,246,0.32)]'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <div className="hidden lg:flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (needsAuth) {
                      handleLogin();
                    } else {
                      handleOpenSyncModal();
                    }
                  }}
                  title={needsAuth ? 'Sign in with Google' : 'Create or Update Campus Sheet'}
                  aria-label="Create or Update Campus Sheet"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-slate-700 dark:text-slate-200 shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:text-[#6B66F6] transition-colors"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </nav>

            <div className="hidden lg:block pt-4">
              {!needsAuth ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex h-11 w-full items-center gap-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 px-4 text-xs font-medium text-slate-600 dark:text-slate-300 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={loadLiveEvents}
                  disabled={isLoadingEvents}
                  className="flex h-11 w-full items-center gap-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 px-4 text-xs font-medium text-slate-600 dark:text-slate-300 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                >
                  <RefreshCw className={`h-4 w-4 ${isLoadingEvents ? 'animate-spin' : ''}`} />
                  <span>Sync Live Data</span>
                </button>
              )}
            </div>
          </aside>

          {/* MAIN WORKSPACE VIEWPORT */}
          <main className="flex-1 min-w-0 space-y-5">
            {/* Page Heading + Action Pill */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {pageTitles[activeTab]}
                </h1>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Kochi &amp; Kerala Campus Opportunities · Checked at{' '}
                  <span className="font-mono tabular-nums">
                    {report ? report.checkedAtIst.replace(' (Asia/Kolkata)', '') : 'loading...'}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (needsAuth) {
                      handleLogin();
                    } else {
                      handleOpenSyncModal();
                    }
                  }}
                  disabled={!needsAuth && selectedEventsSorted.length === 0}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:border-[#6B66F6]/60 hover:text-[#6B66F6] transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {needsAuth
                      ? 'Connect Google Sheets'
                      : existingSheet
                        ? 'Update Campus Sheet'
                        : 'Create Campus Sheet'}
                  </span>
                </button>
              </div>
            </div>

            {(authError || discoverError || syncError) && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
                <span>{authError || discoverError || syncError}</span>
              </div>
            )}

            {/* VIEW 1: DASHBOARD BENTO + PREVIEW TABLE */}
            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                <DashboardBento
                  report={report}
                  isLoading={isLoadingEvents}
                  selectedEvents={selectedEventsSorted}
                  syncResult={syncResult}
                  presetMode={presetMode}
                  onTogglePreset={handleTogglePreset}
                  onNavigateTab={setActiveTab}
                  onInspectEvent={setInspectedEvent}
                />
                {renderEventTable(true)}
              </div>
            )}

            {/* VIEW 2: FULL EVENTS DATABASE */}
            {activeTab === 'database' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                      Selection Preset:
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePresetSwitch('kochi-prioritized')}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                        presetMode === 'kochi-prioritized'
                          ? 'bg-[#6B66F6] text-white'
                          : 'bg-[#F4F5FB] dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Kochi-Prioritized 5
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePresetSwitch('chronological')}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                        presetMode === 'chronological'
                          ? 'bg-[#6B66F6] text-white'
                          : 'bg-[#F4F5FB] dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Strict Next 5 Dates
                    </button>
                  </div>

                  {!needsAuth && (
                    <button
                      type="button"
                      onClick={handleOpenSyncModal}
                      disabled={selectedEventsSorted.length === 0}
                      className="rounded-full bg-[#6B66F6] px-4 py-2 text-xs font-medium text-white hover:bg-[#5B55EC] disabled:opacity-50 whitespace-nowrap"
                    >
                      Export {selectedEventsSorted.length} Selected Rows
                    </button>
                  )}
                </div>

                {renderEventTable(false)}
              </div>
            )}

            {/* VIEW 3: SOURCE AUDIT */}
            {activeTab === 'audit' && (
              <div className="space-y-5">
                <div className="rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Crawled Public Event Calendars
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Every discovery run inspects live JSON-LD event schedules and official
                    organizer registration pages without submitting forms or personal information.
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
                        className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F8F9FD] dark:bg-slate-800/60 px-4 py-3 text-xs font-mono text-slate-800 dark:text-slate-200 hover:border-[#6B66F6]/50"
                      >
                        <span className="truncate">{srcUrl.replace(/^https?:\/\//, '')}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      </a>
                    ))}
                  </div>
                </div>

                <div className="overflow-hidden rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <div className="border-b border-slate-200/80 dark:border-slate-800 px-6 py-4">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Excluded Listings ({report?.excludedEvents.length ?? 0})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Listings checked from the Kochi calendar that were excluded due to closed
                      registration, full capacity, past start times, or out-of-scope topics.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-[#F8F9FD] dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                          <th className="px-5 py-3 font-medium">Event</th>
                          <th className="px-5 py-3 font-medium">Date and time</th>
                          <th className="px-5 py-3 font-medium">Location</th>
                          <th className="px-5 py-3 font-medium">Exclusion Reason</th>
                          <th className="px-5 py-3 font-medium">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(report?.excludedEvents ?? []).map((ex) => (
                          <tr key={ex.id} className="hover:bg-[#F7F8FD] dark:hover:bg-slate-800/40">
                            <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                              {ex.event}
                            </td>
                            <td className="px-5 py-3.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                              {ex.dateTimeDisplay}
                            </td>
                            <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                              {ex.location}
                            </td>
                            <td className="px-5 py-3.5 text-red-600 dark:text-red-400">{ex.reason}</td>
                            <td className="px-5 py-3.5">
                              <a
                                href={ex.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6B66F6] dark:text-indigo-300 hover:underline"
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
              </div>
            )}

            {/* VIEW 4: QUALITY CONTROL */}
            {activeTab === 'quality' && (
              <div className="space-y-5">
                <div className="rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Data Quality Control &amp; Live Source Comparison
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Compare all {selectedEventsSorted.length} selected records against their live
                        original event and registration URLs before or after exporting.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={verifyAllSelected}
                      disabled={isVerifyingAll || selectedEventsSorted.length === 0}
                      className="inline-flex items-center gap-2 rounded-full bg-[#6B66F6] px-4 py-2 text-xs font-medium text-white hover:bg-[#5B55EC] disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isVerifyingAll
                          ? 'Checking All Selected Sources...'
                          : 'Run Live Source Verification'}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 border-t border-slate-200/80 dark:border-slate-800 pt-4 text-xs">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Missing or Empty Fields</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                        {qualityAudit.missingFieldCount === 0
                          ? '0 (All 7 columns populated)'
                          : `${qualityAudit.missingFieldCount} missing`}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Duplicate Records</div>
                      <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
                        {qualityAudit.hasDuplicates ? 'Duplicates detected' : 'None (0 duplicates)'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Ascending Chronological Order</div>
                      <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
                        {qualityAudit.isSortedAscending ? 'Verified' : 'Unsorted'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Live URL Checks Completed</div>
                      <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                        {qualityAudit.verifiedCount} / {selectedEventsSorted.length}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-[#F8F9FD] dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                        <th className="px-5 py-3 font-medium">Selected Event</th>
                        <th className="px-5 py-3 font-medium">Source HTTP</th>
                        <th className="px-5 py-3 font-medium">Registration HTTP</th>
                        <th className="px-5 py-3 font-medium">Field Cross-Check</th>
                        <th className="px-5 py-3 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedEventsSorted.map((ev) => {
                        const v = verifications[ev.id];
                        return (
                          <tr key={ev.id} className="hover:bg-[#F7F8FD] dark:hover:bg-slate-800/40">
                            <td className="px-5 py-3.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {ev.event}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                {ev.dateTimeDisplay}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 font-mono tabular-nums">
                              {v ? (
                                <span
                                  className={
                                    v.sourceReachable
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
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
                                    v.registrationReachable
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  HTTP {v.registrationHttpStatus}
                                </span>
                              ) : (
                                <span className="text-slate-400">Not run</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                              {v ? (
                                <span>
                                  Name {v.nameMatch ? 'match' : 'check'} · Venue{' '}
                                  {v.venueMatch ? 'match' : 'check'} · Registration{' '}
                                  {v.registrationOpenConfirmed ? 'open' : 'review'}
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400">
                                  Click Verify to compare row against live source HTML
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              <button
                                type="button"
                                onClick={() => verifySingleEvent(ev)}
                                disabled={verifyingId === ev.id}
                                className="rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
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
              </div>
            )}

            {/* VIEW 5: GOOGLE SHEETS SYNC */}
            {activeTab === 'sheets' && (
              <div className="space-y-5">
                <div className="rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Google Sheets Database: {SPREADSHEET_TITLE}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        Creates a private Google Sheets spreadsheet named{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {SPREADSHEET_TITLE}
                        </span>{' '}
                        with a single worksheet named{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {WORKSHEET_TITLE}
                        </span>
                        , frozen header row, enabled filters, adjusted column widths, and the{' '}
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
                        className="inline-flex items-center gap-2 rounded-full bg-[#6B66F6] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#5B55EC] disabled:opacity-50 whitespace-nowrap shrink-0"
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

                  <div className="grid grid-cols-1 gap-4 border-t border-slate-200/80 dark:border-slate-800 pt-4 sm:grid-cols-3 text-xs">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Google Account</div>
                      <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                        {needsAuth
                          ? 'Sign-in required to create sheet'
                          : user?.email || user?.displayName || 'Connected'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Target Spreadsheet Status</div>
                      <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                        {existingSheet ? (
                          <a
                            href={existingSheet.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#6B66F6] dark:text-indigo-300 hover:underline"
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
                      <div className="text-slate-500 dark:text-slate-400">Exact Column Schema (7)</div>
                      <div className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {SHEET_HEADERS.join(' · ')}
                      </div>
                    </div>
                  </div>
                </div>

                {syncResult && (
                  <div className="rounded-[22px] border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-6 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Spreadsheet Created &amp; Verified in Google Sheets
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            Read-back confirmed {syncResult.writtenRows.length} rows in{' '}
                            {syncResult.spreadsheetTitle} / {syncResult.worksheetTitle} · Frozen
                            header: {syncResult.frozenHeaderRow ? 'Yes' : 'No'} · Filter enabled:{' '}
                            {syncResult.filterEnabled ? 'Yes' : 'No'} · Synced at{' '}
                            <span className="font-mono">{syncResult.syncedAtIst}</span>
                          </p>
                        </div>
                      </div>
                      <a
                        href={syncResult.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-full bg-slate-900 dark:bg-[#6B66F6] px-4 py-2 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0"
                      >
                        <span>Open in Google Sheets</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8F9FD] dark:bg-slate-800/50 text-slate-700 dark:text-slate-300">
                            {syncResult.headers.map((h) => (
                              <th key={h} className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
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
              </div>
            )}
          </main>
        </div>
      </div>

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
