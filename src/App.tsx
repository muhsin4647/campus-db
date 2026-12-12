import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Bell,
  BellOff,
  X,
  LayoutDashboard,
  CalendarDays,
  FileSearch,
  Sun,
  Moon,
  Plus,
  ChevronRight,
  LocateFixed,
  Loader2,
  RotateCcw,
  MapPin,
  Trophy,
} from 'lucide-react';
import {
  QUICK_AREA_PRESETS,
  calculateDistanceKm,
  fetchUserLocation,
  getEventCoordinates,
  getEventTimingSlotLabel,
  matchesTimingFilter,
  resolveEventGender,
  resolveEventPrizeInfo,
  searchPlaceCoordinates,
} from './lib/geolocation.ts';
import type {
  GenderFilterValue,
  LocationFilterValue,
  PrizeFilterValue,
  TimingFilterValue,
  UserCoordinates,
} from './lib/geolocation.ts';
import {
  getBrowserNotificationPermission,
  getEventTimingStatus,
  isHackathonOrMeetup,
  loadReminderPreferences,
  requestBrowserNotificationPermission,
  saveReminderPreferences,
  sendBrowserNotification,
} from './lib/reminders.ts';
import type { BrowserPermissionState, ReminderPreferences } from './lib/reminders.ts';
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
import {
  fetchAppliedHackathonsFromDb,
  fetchRemindersFromDb,
  fetchStoredEventsFromDb,
  logSheetSyncToDb,
  saveAppliedHackathonsToDb,
  saveRemindersToDb,
  syncEventsToDb,
} from './lib/supabaseApi.ts';
import {
  createAppliedFromCampusEvent,
  loadAppliedHackathons,
  mergeAppliedHackathons,
  saveAppliedHackathons,
} from './lib/appliedHackathons.ts';
import type {
  AppliedHackathon,
  ApplicationStatus,
  AttendanceMode,
  CampusEvent,
  DiscoveryReport,
  SheetSyncResult,
  SourceVerificationResult,
} from './types/events.ts';
import { GoogleSignInButton } from './components/GoogleSignInButton.tsx';
import { SheetConfirmModal } from './components/SheetConfirmModal.tsx';
import { EventDetailDrawer } from './components/EventDetailDrawer.tsx';
import { AppliedHackathonsView } from './components/AppliedHackathonsView.tsx';
import { DashboardBento } from './components/DashboardBento.tsx';
import type { WorkspaceTab } from './components/DashboardBento.tsx';

type PresetMode = 'kochi-prioritized' | 'chronological';

const THEME_STORAGE_KEY = 'campusconnect_theme_v1';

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

const TAB_TITLES: Record<WorkspaceTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Kochi & Kerala Campus Opportunities · Live Techsnap & Organizer Calendar',
  },
  database: {
    title: 'Event Database',
    subtitle: 'Verified upcoming tech events sorted ascending for Campus Opportunities',
  },
  applied: {
    title: 'My Applied Hackathons',
    subtitle: 'Hackathons and tech opportunities you applied to from your side',
  },
  audit: {
    title: 'Source Audit',
    subtitle: 'Public calendar discovery sources and excluded closed/past listings',
  },
  quality: {
    title: 'Quality Control',
    subtitle: 'Live HTTP and HTML verification against original registration pages',
  },
  sheets: {
    title: 'Google Sheets',
    subtitle: 'Private Google Sheets database sync and read-back verification',
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [presetMode, setPresetMode] = useState<PresetMode>('kochi-prioritized');
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'All' | AttendanceMode>('All');
  const [prizeFilter, setPrizeFilter] = useState<PrizeFilterValue>('all');
  const [genderFilter, setGenderFilter] = useState<GenderFilterValue>('all');
  const [timingFilter, setTimingFilter] = useState<TimingFilterValue>('all');
  const [locationFilter, setLocationFilter] = useState<LocationFilterValue>('all');
  const [userLocation, setUserLocation] = useState<UserCoordinates | null>(null);
  const [isFetchingLocation, setIsFetchingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [sortByDistance, setSortByDistance] = useState(false);
  const [appliedOnlyFilter, setAppliedOnlyFilter] = useState(false);
  const [showAreaPicker, setShowAreaPicker] = useState(false);
  const [areaQuery, setAreaQuery] = useState('');
  const [areaSearchResults, setAreaSearchResults] = useState<UserCoordinates[]>([]);
  const [isSearchingArea, setIsSearchingArea] = useState(false);
  const [areaSearchError, setAreaSearchError] = useState<string | null>(null);
  const [inspectedEvent, setInspectedEvent] = useState<CampusEvent | null>(null);

  // User's applied hackathons state (persisted locally + synced when signed in)
  const [appliedHackathons, setAppliedHackathons] = useState<AppliedHackathon[]>(() =>
    loadAppliedHackathons()
  );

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

  // Local 24-hour notification reminder state
  const [reminderPrefs, setReminderPrefs] = useState<ReminderPreferences>(() =>
    loadReminderPreferences()
  );
  const [notifPermission, setNotifPermission] = useState<BrowserPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showAlertsPanel, setShowAlertsPanel] = useState(false);
  const dbSchemaReadyRef = useRef<boolean | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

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
      if (user && dbSchemaReadyRef.current !== false) {
        void syncEventsToDb(data.verifiedEvents, data.excludedEvents).catch(() => {
          // Non-blocking sync when database env vars or schema are pending
        });
      }
    } catch (err: unknown) {
      setDiscoverError(err instanceof Error ? err.message : 'Unable to fetch live events.');
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const bootstrapEvents = async () => {
      try {
        const stored = await fetchStoredEventsFromDb();
        dbSchemaReadyRef.current = stored.configured ? stored.schemaReady : false;
        if (!cancelled && stored.configured && stored.schemaReady && stored.verifiedEvents.length > 0) {
          setReport({
            checkedAtIst: stored.verifiedEvents[0].checkedAt,
            sourcePagesChecked: [
              'https://techsnap.in/events/city/kochi',
              'https://techsnap.in/hackathons/city/kochi',
              'https://globalai.community/e/r2l6mh6q',
            ],
            verifiedEvents: stored.verifiedEvents,
            excludedEvents: stored.excludedEvents,
          });
          setSelectedIds(selectPresetIds(stored.verifiedEvents, presetMode));
          setIsLoadingEvents(false);
          return;
        }
      } catch {
        // Fallback to live discovery below
      }
      if (!cancelled) {
        await loadLiveEvents();
      }
    };
    void bootstrapEvents();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveReminderPreferences(reminderPrefs);
    if (user && dbSchemaReadyRef.current !== false) {
      void saveRemindersToDb(reminderPrefs);
    }
  }, [reminderPrefs, user]);

  useEffect(() => {
    saveAppliedHackathons(appliedHackathons);
    if (user && dbSchemaReadyRef.current !== false) {
      void saveAppliedHackathonsToDb(appliedHackathons);
    }
  }, [appliedHackathons, user]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      async (signedInUser, token) => {
        setUser(signedInUser);
        if (token) {
          setNeedsAuth(false);
          const found = await findExistingCampusSheet(token);
          setExistingSheet(found);
        }
        if (dbSchemaReadyRef.current !== false) {
          const [remoteReminders, remoteApplied] = await Promise.all([
            fetchRemindersFromDb(),
            fetchAppliedHackathonsFromDb(),
          ]);
          if (remoteReminders) {
            setReminderPrefs(remoteReminders);
          }
          if (remoteApplied && remoteApplied.length > 0) {
            setAppliedHackathons((prev) => mergeAppliedHackathons(prev, remoteApplied));
          }
        }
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
        if (report?.verifiedEvents.length && dbSchemaReadyRef.current !== false) {
          void syncEventsToDb(report.verifiedEvents, report.excludedEvents).catch(() => {
            // Non-blocking sync when database env vars or schema are pending
          });
        }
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

  const handleFetchNearMe = async (targetFilter?: LocationFilterValue) => {
    setIsFetchingLocation(true);
    setLocationError(null);
    try {
      const coords = await fetchUserLocation();
      setUserLocation(coords);
      setSortByDistance(true);
      setShowAreaPicker(false);
      if (targetFilter) {
        setLocationFilter(targetFilter);
      }
    } catch (err: unknown) {
      setLocationError(
        err instanceof Error ? err.message : 'Unable to fetch your current location.'
      );
      setShowAreaPicker(true);
      if (targetFilter === 'near-me-25' || targetFilter === 'near-me-100') {
        setLocationFilter('all');
      }
    } finally {
      setIsFetchingLocation(false);
    }
  };

  const handleSelectManualLocation = (coords: UserCoordinates) => {
    setUserLocation(coords);
    setSortByDistance(true);
    setLocationError(null);
    setAreaSearchError(null);
    setShowAreaPicker(false);
  };

  const handleSearchAreaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = areaQuery.trim();
    if (trimmed.length < 2) {
      setAreaSearchError('Type at least 2 characters (e.g., Kakkanad, Kochi, Bangalore).');
      return;
    }
    setIsSearchingArea(true);
    setAreaSearchError(null);
    try {
      const results = await searchPlaceCoordinates(trimmed);
      setAreaSearchResults(results);
      if (results.length === 0) {
        setAreaSearchError('No matching city or campus area found. Try another name.');
      }
    } catch (err: unknown) {
      setAreaSearchError(
        err instanceof Error ? err.message : 'Unable to search that area right now.'
      );
    } finally {
      setIsSearchingArea(false);
    }
  };

  const handleLocationFilterChange = (next: LocationFilterValue) => {
    setLocationFilter(next);
    if ((next === 'near-me-25' || next === 'near-me-100') && !userLocation) {
      void handleFetchNearMe(next);
    }
  };

  const handleClearLocation = () => {
    setUserLocation(null);
    setSortByDistance(false);
    setLocationError(null);
    setAreaSearchResults([]);
    if (locationFilter === 'near-me-25' || locationFilter === 'near-me-100') {
      setLocationFilter('all');
    }
  };

  const appliedEventIdSet = useMemo(
    () => new Set(appliedHackathons.map((item) => item.linkedEventId || item.id)),
    [appliedHackathons]
  );

  const handleToggleApplyEvent = (ev: CampusEvent) => {
    setAppliedHackathons((prev) => {
      const exists = prev.some((item) => item.id === ev.id || item.linkedEventId === ev.id);
      if (exists) {
        return prev.filter((item) => item.id !== ev.id && item.linkedEventId !== ev.id);
      }
      return [createAppliedFromCampusEvent(ev), ...prev];
    });
  };

  const handleAddCustomApplied = (entry: AppliedHackathon) => {
    setAppliedHackathons((prev) => [entry, ...prev]);
  };

  const handleUpdateApplied = (id: string, patch: Partial<AppliedHackathon>) => {
    setAppliedHackathons((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleUpdateAppliedStatus = (id: string, status: ApplicationStatus) => {
    handleUpdateApplied(id, { status, updatedAtIso: new Date().toISOString() });
  };

  const handleRemoveApplied = (id: string) => {
    setAppliedHackathons((prev) => prev.filter((item) => item.id !== id));
  };

  const handleResetFilters = () => {
    setModeFilter('All');
    setPrizeFilter('all');
    setGenderFilter('all');
    setTimingFilter('all');
    setLocationFilter('all');
    setSearchQuery('');
    setSortByDistance(false);
    setAppliedOnlyFilter(false);
    setLocationError(null);
  };

  const hasActiveFilters =
    modeFilter !== 'All' ||
    prizeFilter !== 'all' ||
    genderFilter !== 'all' ||
    timingFilter !== 'all' ||
    locationFilter !== 'all' ||
    searchQuery.trim().length > 0 ||
    sortByDistance ||
    appliedOnlyFilter;

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const enriched = allVerifiedEvents.map((ev) => {
      const coords = getEventCoordinates(ev);
      const distanceKm =
        userLocation && coords
          ? calculateDistanceKm(
              userLocation.latitude,
              userLocation.longitude,
              coords.latitude,
              coords.longitude
            )
          : null;
      const prizeInfo = resolveEventPrizeInfo(ev);
      const genderEligibility = resolveEventGender(ev);
      const timingSlot = getEventTimingSlotLabel(ev.startIso);
      return {
        event: ev,
        distanceKm,
        prizeInfo,
        genderEligibility,
        timingSlot,
      };
    });

    const filtered = enriched.filter(
      ({ event: ev, distanceKm, prizeInfo, genderEligibility }) => {
        if (modeFilter !== 'All' && ev.mode !== modeFilter) return false;
        if (appliedOnlyFilter && !appliedEventIdSet.has(ev.id)) return false;

        if (prizeFilter === 'has-prize' && !prizeInfo.hasPrizePool) return false;
        if (prizeFilter === 'no-prize-listed' && prizeInfo.hasPrizePool) return false;

        if (genderFilter === 'all-genders' && genderEligibility !== 'All Genders') return false;
        if (genderFilter === 'women-diversity' && genderEligibility !== 'Women & Diversity') {
          return false;
        }

        if (!matchesTimingFilter(ev.startIso, timingFilter, nowMs)) return false;

        if (locationFilter === 'kochi-local' && !ev.isLocalKochiKerala) return false;
        if (locationFilter === 'online' && ev.mode !== 'Online') return false;
        if (locationFilter === 'near-me-25') {
          if (distanceKm === null || distanceKm > 25) return false;
        }
        if (locationFilter === 'near-me-100') {
          if (distanceKm === null || distanceKm > 100) return false;
        }

        if (!q) return true;
        return (
          ev.event.toLowerCase().includes(q) ||
          ev.location.toLowerCase().includes(q) ||
          ev.audience.toLowerCase().includes(q) ||
          ev.category.toLowerCase().includes(q) ||
          ev.organizer.toLowerCase().includes(q) ||
          prizeInfo.label.toLowerCase().includes(q)
        );
      }
    );

    if (sortByDistance && userLocation) {
      return [...filtered].sort((a, b) => {
        if (a.distanceKm !== null && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm !== null) return -1;
        if (b.distanceKm !== null) return 1;
        return new Date(a.event.startIso).getTime() - new Date(b.event.startIso).getTime();
      });
    }

    return filtered;
  }, [
    allVerifiedEvents,
    modeFilter,
    prizeFilter,
    genderFilter,
    timingFilter,
    locationFilter,
    searchQuery,
    userLocation,
    sortByDistance,
    appliedOnlyFilter,
    appliedEventIdSet,
    nowMs,
  ]);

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
      if (dbSchemaReadyRef.current !== false) {
        void logSheetSyncToDb({
          spreadsheetId: result.spreadsheetId,
          spreadsheetUrl: result.spreadsheetUrl,
          rowCount: result.writtenRows.length,
          syncedAtIst: result.syncedAtIst,
        });
      }
      setIsConfirmModalOpen(false);
      setActiveTab('sheets');
    } catch (err: unknown) {
      setSyncError(err instanceof Error ? err.message : 'Failed to write to Google Sheets.');
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const isEventReminded = (ev: CampusEvent): boolean => {
    if (reminderPrefs.remindedEventIds.includes(ev.id)) return true;
    return reminderPrefs.autoRemindHackathonsAndMeetups && isHackathonOrMeetup(ev);
  };

  const active24hAlerts = useMemo(() => {
    return allVerifiedEvents
      .filter((ev) => {
        if (!isEventReminded(ev)) return false;
        if (reminderPrefs.dismissedAlertIds.includes(ev.id)) return false;
        const timing = getEventTimingStatus(ev, nowMs);
        return timing.isUpcoming && timing.isWithin24Hours;
      })
      .map((ev) => ({
        event: ev,
        timing: getEventTimingStatus(ev, nowMs),
      }));
  }, [allVerifiedEvents, reminderPrefs, nowMs]);

  const remindedUpcomingCount = useMemo(() => {
    return allVerifiedEvents.filter(
      (ev) => isEventReminded(ev) && getEventTimingStatus(ev, nowMs).isUpcoming
    ).length;
  }, [allVerifiedEvents, reminderPrefs, nowMs]);

  useEffect(() => {
    if (notifPermission !== 'granted' || active24hAlerts.length === 0) return;
    const newlyFired: string[] = [];
    for (const item of active24hAlerts) {
      if (!reminderPrefs.firedBrowserAlertIds.includes(item.event.id)) {
        const sent = sendBrowserNotification(item.event, item.timing.countdownLabel);
        if (sent) newlyFired.push(item.event.id);
      }
    }
    if (newlyFired.length > 0) {
      setReminderPrefs((prev) => ({
        ...prev,
        firedBrowserAlertIds: [...new Set([...prev.firedBrowserAlertIds, ...newlyFired])],
      }));
    }
  }, [active24hAlerts, notifPermission, reminderPrefs.firedBrowserAlertIds]);

  const handleToggleMasterReminders = async () => {
    const turningOn = !reminderPrefs.autoRemindHackathonsAndMeetups;
    if (turningOn && notifPermission === 'default') {
      const nextPerm = await requestBrowserNotificationPermission();
      setNotifPermission(nextPerm);
    }

    setReminderPrefs((prev) => {
      if (turningOn) {
        const autoIds = allVerifiedEvents
          .filter((ev) => isHackathonOrMeetup(ev) && getEventTimingStatus(ev).isUpcoming)
          .map((ev) => ev.id);
        return {
          ...prev,
          autoRemindHackathonsAndMeetups: true,
          remindedEventIds: [...new Set([...prev.remindedEventIds, ...autoIds])],
          dismissedAlertIds: [],
        };
      }
      return {
        ...prev,
        autoRemindHackathonsAndMeetups: false,
        remindedEventIds: [],
      };
    });
  };

  const handleToggleSingleReminder = async (ev: CampusEvent) => {
    const currentlyReminded = isEventReminded(ev);
    if (!currentlyReminded && notifPermission === 'default') {
      const nextPerm = await requestBrowserNotificationPermission();
      setNotifPermission(nextPerm);
    }

    setReminderPrefs((prev) => {
      const baseIds = prev.autoRemindHackathonsAndMeetups
        ? allVerifiedEvents
            .filter((item) => isHackathonOrMeetup(item) || prev.remindedEventIds.includes(item.id))
            .map((item) => item.id)
        : prev.remindedEventIds;

      const nextIds = currentlyReminded
        ? baseIds.filter((id) => id !== ev.id)
        : [...new Set([...baseIds, ev.id])];

      return {
        ...prev,
        autoRemindHackathonsAndMeetups: currentlyReminded
          ? false
          : prev.autoRemindHackathonsAndMeetups,
        remindedEventIds: nextIds,
        dismissedAlertIds: currentlyReminded
          ? prev.dismissedAlertIds
          : prev.dismissedAlertIds.filter((id) => id !== ev.id),
      };
    });
  };

  const handleDismissAlert = (eventId: string) => {
    setReminderPrefs((prev) => ({
      ...prev,
      dismissedAlertIds: [...new Set([...prev.dismissedAlertIds, eventId])],
    }));
  };

  const handleEnableBrowserAlerts = async () => {
    const nextPerm = await requestBrowserNotificationPermission();
    setNotifPermission(nextPerm);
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

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'database',
      label: 'Event Database',
      icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'applied',
      label:
        appliedHackathons.length > 0
          ? `My Applied (${appliedHackathons.length})`
          : 'My Applied',
      icon: <Trophy className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'audit',
      label: 'Source Audit',
      icon: <FileSearch className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'quality',
      label: 'Quality Control',
      icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'sheets',
      label: 'Google Sheets',
      icon: <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  const activeMeta = TAB_TITLES[activeTab];
  const userInitials = user?.displayName
    ? user.displayName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : user?.email
      ? user.email[0].toUpperCase()
      : 'CC';

  return (
    <div className="min-h-screen bg-[#F4F5FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <div className="mx-auto flex max-w-[1440px] min-h-screen gap-6 px-4 py-5 sm:px-6">
        {/* LEFT SIDEBAR (Desktop) */}
        <aside className="hidden lg:flex w-[228px] shrink-0 flex-col justify-between py-1">
          <div className="space-y-8">
            {/* Brand Wordmark */}
            <a
              href="#dashboard"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('dashboard');
              }}
              className="flex items-center gap-2.5 px-2 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#6561F5] text-white shadow-[0_6px_16px_rgba(101,97,245,0.3)]">
                <ChevronRight className="h-5 w-5 stroke-[2.75]" aria-hidden="true" />
              </span>
              <span>CampusConnect.</span>
            </a>

            {/* Vertical Pill Navigation */}
            <nav aria-label="Primary navigation" className="space-y-2.5">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex w-full items-center gap-3 rounded-full px-4 py-3 text-xs font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-[#6561F5] text-white shadow-[0_8px_20px_rgba(101,97,245,0.28)]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200/70 dark:border-slate-800 hover:border-[#6561F5]/40 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className={isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Quick Refresh Plus Button */}
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={loadLiveEvents}
                disabled={isLoadingEvents}
                title="Refresh live event sources"
                aria-label="Refresh live event sources"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-sm hover:border-[#6561F5]/50 hover:text-[#6561F5] disabled:opacity-50 transition-colors"
              >
                <Plus
                  className={`h-4 w-4 ${isLoadingEvents ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Bottom Account Action */}
          <div className="pt-6">
            {!needsAuth && user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-3 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <LogOut className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#6561F5]/40 transition-colors"
              >
                <span>{isLoggingIn ? 'Signing in...' : 'Connect Google'}</span>
              </button>
            )}
          </div>
        </aside>

        {/* MAIN WORKSPACE CANVAS */}
        <div className="flex-1 min-w-0 space-y-5">
          {/* TOP BAR */}
          <header className="flex flex-wrap items-center justify-between gap-4">
            {/* Search Pill */}
            <div className="flex flex-1 items-center gap-2.5 min-w-[240px] max-w-md">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (activeTab === 'dashboard' && e.target.value.trim().length > 0) {
                      setActiveTab('database');
                    }
                  }}
                  placeholder="Search events, Kochi venues, AI workshops..."
                  className="w-full rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-[0_2px_8px_rgba(15,23,42,0.02)] focus:border-[#6561F5] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={loadLiveEvents}
                disabled={isLoadingEvents}
                title="Refresh live sources"
                aria-label="Refresh live sources"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#6561F5]/50 hover:text-[#6561F5] disabled:opacity-60 transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isLoadingEvents ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Right Controls: Theme Toggle, 24h Alert Bell, User Account */}
            <div className="flex items-center gap-2.5">
              {/* Light / Dark Mode Switch */}
              <div
                className="flex items-center gap-1 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-[0_2px_8px_rgba(15,23,42,0.02)]"
                role="group"
                aria-label="Color theme"
              >
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  aria-label="Light mode"
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                    theme === 'light'
                      ? 'bg-[#6561F5] text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  aria-label="Dark mode"
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                    theme === 'dark'
                      ? 'bg-[#6561F5] text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* 24h Notification Bell Button */}
              <button
                type="button"
                onClick={() => setShowAlertsPanel((prev) => !prev)}
                aria-label="Toggle 24-hour event alerts"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#6561F5]/50 hover:text-[#6561F5] transition-colors"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {active24hAlerts.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#6561F5] px-1 font-mono text-[10px] font-semibold text-white">
                    {active24hAlerts.length}
                  </span>
                )}
              </button>

              {/* Google Account Chip / Sign In */}
              {needsAuth ? (
                <GoogleSignInButton
                  onClick={handleLogin}
                  disabled={isLoggingIn}
                  label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('sheets')}
                  className="flex items-center gap-2.5 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 py-1 pl-1.5 pr-3.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50 transition-colors"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EFEFFE] dark:bg-indigo-950 font-semibold text-[#6561F5] dark:text-indigo-300">
                    {userInitials}
                  </span>
                  <span className="hidden sm:inline max-w-[160px] truncate">
                    {user?.displayName || user?.email || 'Connected'}
                  </span>
                </button>
              )}
            </div>
          </header>

          {/* Mobile Navigation Bar */}
          <nav
            aria-label="Mobile navigation"
            className="flex lg:hidden items-center gap-1.5 overflow-x-auto rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#6561F5] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* SECTION TITLE + PRIMARY ACTION */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                {activeMeta.title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {activeMeta.subtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {needsAuth ? (
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={isLoggingIn}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-sm hover:border-[#6561F5]/50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 text-[#6561F5]" aria-hidden="true" />
                  <span>{isLoggingIn ? 'Connecting...' : 'Create Campus Sheet'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenSyncModal}
                  disabled={selectedEventsSorted.length === 0}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-sm hover:border-[#6561F5]/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 text-[#6561F5]" aria-hidden="true" />
                  <span>
                    {existingSheet ? 'Update Campus Sheet' : 'Create Campus Sheet'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Auth, Discovery, or Sync Errors */}
          {(authError || discoverError || syncError) && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" aria-hidden="true" />
              <span>{authError || discoverError || syncError}</span>
            </div>
          )}

          {/* 24-Hour Reminder Alerts Panel (auto-shown if <24h alerts exist or toggled by Bell) */}
          {(active24hAlerts.length > 0 || showAlertsPanel) && (
            <section
              aria-label="24-hour event reminders"
              className="rounded-[24px] border border-amber-200/90 dark:border-amber-900/50 bg-white dark:bg-slate-900 px-5 py-4 space-y-3 shadow-[0_2px_12px_rgba(15,23,42,0.03)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span>
                    {active24hAlerts.length > 0
                      ? `24-Hour Reminder Alert: ${active24hAlerts.length} upcoming ${
                          active24hAlerts.length === 1 ? 'event starts' : 'events start'
                        } within 24 hours`
                      : '24-Hour Reminder Settings'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {notifPermission === 'default' && (
                    <button
                      type="button"
                      onClick={handleEnableBrowserAlerts}
                      className="rounded-full border border-slate-200 dark:border-slate-700 bg-[#F4F5FA] dark:bg-slate-800 px-3 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 whitespace-nowrap"
                    >
                      Allow Desktop Notifications
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={reminderPrefs.autoRemindHackathonsAndMeetups}
                    onClick={handleToggleMasterReminders}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      reminderPrefs.autoRemindHackathonsAndMeetups
                        ? 'bg-[#6561F5] text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>
                      Hackathons &amp; Meetups:{' '}
                      {reminderPrefs.autoRemindHackathonsAndMeetups ? 'On' : 'Off'}
                    </span>
                  </button>
                  {showAlertsPanel && (
                    <button
                      type="button"
                      onClick={() => setShowAlertsPanel(false)}
                      className="rounded-full p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      aria-label="Close alerts panel"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {active24hAlerts.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {active24hAlerts.map(({ event, timing }) => (
                    <div
                      key={event.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs"
                    >
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setInspectedEvent(event)}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#6561F5] hover:underline text-left"
                        >
                          {event.event}
                        </button>
                        <span className="ml-2 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                          {timing.countdownLabel}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          · {event.location}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={event.registrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800 px-3 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50"
                        >
                          <span>Open Registration</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDismissAlert(event.id)}
                          className="rounded-full p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          aria-label={`Dismiss alert for ${event.event}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {remindedUpcomingCount > 0
                    ? `${remindedUpcomingCount} upcoming hackathon or meetup reminders scheduled. Alerts fire automatically 24 hours before event start.`
                    : 'Turn on reminders to automatically receive a local alert 24 hours before any upcoming hackathon or meetup starts.'}
                </p>
              )}
            </section>
          )}

          {/* TAB 0: DASHBOARD BENTO */}
          {activeTab === 'dashboard' && (
            <DashboardBento
              report={report}
              isLoading={isLoadingEvents}
              selectedEvents={selectedEventsSorted}
              syncResult={syncResult}
              presetMode={presetMode}
              autoRemindHackathonsAndMeetups={reminderPrefs.autoRemindHackathonsAndMeetups}
              remindedUpcomingCount={remindedUpcomingCount}
              active24hAlerts={active24hAlerts}
              appliedHackathons={appliedHackathons}
              onToggleMasterReminders={handleToggleMasterReminders}
              onTogglePreset={() =>
                handlePresetSwitch(
                  presetMode === 'kochi-prioritized' ? 'chronological' : 'kochi-prioritized'
                )
              }
              onNavigateTab={setActiveTab}
              onInspectEvent={setInspectedEvent}
            />
          )}

          {/* TAB 1: EVENT DATABASE */}
          {activeTab === 'database' && (
            <section className="space-y-4">
              {/* Filter & Reminder Toolbar */}
              <div className="space-y-3 rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-full bg-[#F4F5FA] dark:bg-slate-800 p-1">
                      {(['All', 'Offline', 'Online', 'Hybrid'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setModeFilter(mode)}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            modeFilter === mode
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={reminderPrefs.autoRemindHackathonsAndMeetups}
                      onClick={handleToggleMasterReminders}
                      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        reminderPrefs.autoRemindHackathonsAndMeetups
                          ? 'border-[#6561F5] bg-[#6561F5] text-white hover:bg-[#5550E6]'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#6561F5]/40'
                      }`}
                    >
                      {reminderPrefs.autoRemindHackathonsAndMeetups ? (
                        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        24h Hackathon &amp; Meetup Alerts:{' '}
                        {reminderPrefs.autoRemindHackathonsAndMeetups ? 'On' : 'Off'}
                      </span>
                      {remindedUpcomingCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums opacity-90">
                          ({remindedUpcomingCount})
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={appliedOnlyFilter}
                      onClick={() => setAppliedOnlyFilter((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        appliedOnlyFilter
                          ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#6561F5]/40'
                      }`}
                    >
                      <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Applied From My Side ({appliedHackathons.length})</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 mr-1">
                      <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Top 5 preset:</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePresetSwitch('kochi-prioritized')}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        presetMode === 'kochi-prioritized'
                          ? 'border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      Kochi-Prioritized 5
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePresetSwitch('chronological')}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        presetMode === 'chronological'
                          ? 'border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      Strict Next 5 Dates
                    </button>
                  </div>
                </div>

                {/* Multi-Criteria Attribute & Geolocation Filter Row */}
                <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/80 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Prize Pool:
                    </span>
                    <select
                      aria-label="Filter by prize pool"
                      value={prizeFilter}
                      onChange={(e) => setPrizeFilter(e.target.value as PrizeFilterValue)}
                      className="bg-transparent font-medium text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="bg-white dark:bg-slate-900">
                        All Events
                      </option>
                      <option value="has-prize" className="bg-white dark:bg-slate-900">
                        Has Prize Pool
                      </option>
                      <option value="no-prize-listed" className="bg-white dark:bg-slate-900">
                        No Prize Listed
                      </option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/80 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Gender:
                    </span>
                    <select
                      aria-label="Filter by gender eligibility"
                      value={genderFilter}
                      onChange={(e) => setGenderFilter(e.target.value as GenderFilterValue)}
                      className="bg-transparent font-medium text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="bg-white dark:bg-slate-900">
                        All
                      </option>
                      <option value="all-genders" className="bg-white dark:bg-slate-900">
                        All Genders / Open
                      </option>
                      <option value="women-diversity" className="bg-white dark:bg-slate-900">
                        Women &amp; Diversity
                      </option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/80 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Timing:
                    </span>
                    <select
                      aria-label="Filter by timing"
                      value={timingFilter}
                      onChange={(e) => setTimingFilter(e.target.value as TimingFilterValue)}
                      className="bg-transparent font-medium text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="bg-white dark:bg-slate-900">
                        Any Time
                      </option>
                      <option value="next24h" className="bg-white dark:bg-slate-900">
                        Next 24 Hours
                      </option>
                      <option value="week" className="bg-white dark:bg-slate-900">
                        This Week (7d)
                      </option>
                      <option value="month" className="bg-white dark:bg-slate-900">
                        This Month (30d)
                      </option>
                      <option value="morning" className="bg-white dark:bg-slate-900">
                        Morning (Before 12 PM IST)
                      </option>
                      <option value="afternoon" className="bg-white dark:bg-slate-900">
                        Afternoon (12–5 PM IST)
                      </option>
                      <option value="evening" className="bg-white dark:bg-slate-900">
                        Evening (5 PM+ IST)
                      </option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/80 px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      Location:
                    </span>
                    <select
                      aria-label="Filter by location"
                      value={locationFilter}
                      onChange={(e) =>
                        handleLocationFilterChange(e.target.value as LocationFilterValue)
                      }
                      className="bg-transparent font-medium text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="bg-white dark:bg-slate-900">
                        All Locations
                      </option>
                      <option value="kochi-local" className="bg-white dark:bg-slate-900">
                        Kochi &amp; Kerala Venues
                      </option>
                      <option value="online" className="bg-white dark:bg-slate-900">
                        Online / Virtual
                      </option>
                      <option value="near-me-25" className="bg-white dark:bg-slate-900">
                        Near Me (Within 25 km)
                      </option>
                      <option value="near-me-100" className="bg-white dark:bg-slate-900">
                        Near Me (Within 100 km)
                      </option>
                    </select>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                    <button
                      type="button"
                      onClick={() => void handleFetchNearMe()}
                      disabled={isFetchingLocation}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        userLocation
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80'
                          : 'border-[#6561F5]/35 bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200 hover:bg-[#6561F5] hover:text-white'
                      }`}
                    >
                      {isFetchingLocation ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isFetchingLocation
                          ? 'Locating...'
                          : userLocation
                            ? `Near Me: ${userLocation.label}${userLocation.source === 'ip' ? ' (approx)' : ''}`
                            : 'Use Near Me Location'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAreaPicker((prev) => !prev)}
                      aria-expanded={showAreaPicker}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        showAreaPicker
                          ? 'border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      <span>Set Area</span>
                    </button>

                    {userLocation && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSortByDistance((prev) => !prev)}
                          aria-pressed={sortByDistance}
                          className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            sortByDistance
                              ? 'border-[#6561F5] bg-[#6561F5] text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                          <span>Sort Nearest</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleClearLocation}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          aria-label="Clear detected user location"
                          title="Clear detected location"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {showAreaPicker && (
                  <div className="space-y-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <form
                        onSubmit={handleSearchAreaSubmit}
                        className="flex flex-1 items-center gap-2"
                      >
                        <div className="relative flex-1 max-w-sm">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={areaQuery}
                            onChange={(e) => setAreaQuery(e.target.value)}
                            placeholder="Search city or campus area (e.g. Kakkanad, CUSAT)..."
                            aria-label="Search city or area for Near Me distance"
                            className="w-full rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6561F5] focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isSearchingArea}
                          className="rounded-full bg-[#6561F5] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#5550E6] disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          {isSearchingArea ? 'Searching...' : 'Find Area'}
                        </button>
                      </form>
                      <button
                        type="button"
                        onClick={() => setShowAreaPicker(false)}
                        className="self-end sm:self-auto text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        Close
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                        Quick Kerala areas:
                      </span>
                      {QUICK_AREA_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleSelectManualLocation(preset)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            userLocation?.label === preset.label
                              ? 'border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-[#6561F5]/50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {areaSearchError && (
                      <div className="text-xs text-amber-700 dark:text-amber-300">
                        {areaSearchError}
                      </div>
                    )}

                    {areaSearchResults.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                          Select match:
                        </span>
                        {areaSearchResults.map((match, idx) => (
                          <button
                            key={`${match.label}-${idx}`}
                            type="button"
                            onClick={() => handleSelectManualLocation(match)}
                            className="rounded-full border border-[#6561F5]/40 bg-white dark:bg-slate-900 px-3 py-1 text-[11px] font-medium text-[#5B55EC] dark:text-indigo-200 hover:bg-[#EFEFFE] dark:hover:bg-indigo-950/60"
                          >
                            {match.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {locationError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200"
                  >
                    <span>{locationError}</span>
                    <button
                      type="button"
                      onClick={() => setLocationError(null)}
                      className="text-amber-700 dark:text-amber-300 hover:opacity-75"
                      aria-label="Dismiss location notice"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* 7-Column Event Database Table */}
              <div className="overflow-hidden rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Worksheet Preview: {SPREADSHEET_TITLE} / {WORKSHEET_TITLE}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Select up to 5 verified events for Google Sheets export. Click any event
                      title to inspect live source checks.
                    </p>
                  </div>
                  {!needsAuth && (
                    <button
                      type="button"
                      onClick={handleOpenSyncModal}
                      disabled={selectedEventsSorted.length === 0}
                      className="rounded-full bg-[#6561F5] px-4 py-2 text-xs font-medium text-white hover:bg-[#5550E6] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Export {selectedEventsSorted.length} Selected Rows
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                        <th className="w-12 px-4 py-3 font-medium">Row</th>
                        <th className="min-w-[220px] px-4 py-3 font-medium">Event</th>
                        <th className="min-w-[190px] px-4 py-3 font-medium">Date and time</th>
                        <th className="min-w-[200px] px-4 py-3 font-medium">Location</th>
                        <th className="min-w-[170px] px-4 py-3 font-medium">Audience</th>
                        <th className="min-w-[140px] px-4 py-3 font-medium">Registration URL</th>
                        <th className="min-w-[140px] px-4 py-3 font-medium">Source URL</th>
                        <th className="min-w-[175px] px-4 py-3 font-medium">Checked at</th>
                        <th className="min-w-[175px] px-4 py-3 font-medium">Reminder &amp; Applied</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {isLoadingEvents &&
                        Array.from({ length: 5 }).map((_, i) => (
                          <tr key={i} className="animate-pulse">
                            <td colSpan={9} className="px-4 py-4">
                              <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800" />
                            </td>
                          </tr>
                        ))}

                      {!isLoadingEvents && filteredEvents.length === 0 && (
                        <tr>
                          <td
                            colSpan={9}
                            className="px-6 py-10 text-center text-slate-500 dark:text-slate-400"
                          >
                            No verified upcoming events match your current filter. Clear the search
                            or refresh live sources.
                          </td>
                        </tr>
                      )}

                      {!isLoadingEvents &&
                        filteredEvents.map(
                          ({
                            event: ev,
                            distanceKm,
                            prizeInfo,
                            genderEligibility,
                            timingSlot,
                          }) => {
                            const isSelected = selectedIds.includes(ev.id);
                            const exportIndex = selectedEventsSorted.findIndex(
                              (s) => s.id === ev.id
                            );
                            const reminded = isEventReminded(ev);
                            const timing = getEventTimingStatus(ev, nowMs);
                            return (
                              <tr
                                key={ev.id}
                                className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                                  isSelected ? 'bg-[#EFEFFE]/45 dark:bg-indigo-950/20' : ''
                                }`}
                              >
                                <td className="px-4 py-3.5 align-top">
                                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleSelectEvent(ev.id)}
                                      className="h-4 w-4 rounded border-slate-300 text-[#6561F5] focus:ring-[#6561F5]"
                                      aria-label={`Include ${ev.event} in Google Sheet`}
                                    />
                                    {exportIndex >= 0 && (
                                      <span className="font-mono text-[11px] tabular-nums text-[#6561F5] dark:text-indigo-300 font-semibold">
                                        {exportIndex + 1}
                                      </span>
                                    )}
                                  </label>
                                </td>

                                <td className="px-4 py-3.5 align-top">
                                  <button
                                    type="button"
                                    onClick={() => setInspectedEvent(ev)}
                                    className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:text-[#6561F5] hover:underline"
                                  >
                                    {ev.event}
                                  </button>
                                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    {ev.category} · {timingSlot} IST · {prizeInfo.label} ·{' '}
                                    {genderEligibility}
                                  </div>
                                </td>

                                <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200">
                                  {ev.dateTimeDisplay}
                                </td>

                                <td className="px-4 py-3.5 align-top text-slate-700 dark:text-slate-300">
                                  <div>{ev.location}</div>
                                  {distanceKm !== null && (
                                    <div className="mt-1 font-mono text-[11px] tabular-nums text-[#5B55EC] dark:text-indigo-300">
                                      {distanceKm} km from you
                                    </div>
                                  )}
                                </td>

                                <td className="px-4 py-3.5 align-top text-slate-700 dark:text-slate-300">
                                  {ev.audience}
                                </td>

                              <td className="px-4 py-3.5 align-top">
                                <a
                                  href={ev.registrationUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5B55EC] dark:text-indigo-300 hover:underline"
                                >
                                  <span className="max-w-[155px] truncate">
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
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:underline"
                                >
                                  <span className="max-w-[155px] truncate">
                                    {ev.sourceUrl.replace(/^https?:\/\//, '')}
                                  </span>
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                              </td>

                              <td className="px-4 py-3.5 align-top font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                                {ev.checkedAt}
                              </td>

                              <td className="px-4 py-3.5 align-top">
                                <div className="space-y-1">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={reminded}
                                    onClick={() => handleToggleSingleReminder(ev)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                      reminded
                                        ? 'border-[#6561F5] bg-[#EFEFFE] dark:bg-indigo-950/70 text-[#5B55EC] dark:text-indigo-200 hover:bg-indigo-100/80'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-[#6561F5]/40'
                                    }`}
                                  >
                                    {reminded ? (
                                      <Bell className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                      <BellOff className="h-3 w-3" aria-hidden="true" />
                                    )}
                                    <span>{reminded ? 'Alert On' : 'Remind 24h'}</span>
                                  </button>
                                    {reminded && timing.isUpcoming && (
                                      <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                                        {timing.isWithin24Hours
                                          ? `Alert active · ${timing.countdownLabel}`
                                          : `24h prior (${timing.countdownLabel})`}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={appliedEventIdSet.has(ev.id)}
                                      onClick={() => handleToggleApplyEvent(ev)}
                                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                        appliedEventIdSet.has(ev.id)
                                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80'
                                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-[#6561F5]/40'
                                      }`}
                                    >
                                      <Trophy className="h-3 w-3" aria-hidden="true" />
                                      <span>
                                        {appliedEventIdSet.has(ev.id) ? 'Applied' : 'Mark Applied'}
                                      </span>
                                    </button>
                                  </div>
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

          {/* TAB 1B: MY APPLIED HACKATHONS */}
          {activeTab === 'applied' && (
            <AppliedHackathonsView
              appliedHackathons={appliedHackathons}
              liveEvents={allVerifiedEvents}
              onAddCustomApplied={handleAddCustomApplied}
              onUpdateApplied={handleUpdateApplied}
              onRemoveApplied={handleRemoveApplied}
              onToggleApplyFromEvent={handleToggleApplyEvent}
              onInspectEvent={setInspectedEvent}
            />
          )}

          {/* TAB 2: SOURCE AUDIT */}
          {activeTab === 'audit' && (
            <section className="space-y-5">
              <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Crawled Public Event Calendars
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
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
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 px-4 py-3 text-xs font-mono text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/40"
                    >
                      <span className="truncate">{srcUrl.replace(/^https?:\/\//, '')}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    </a>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="border-b border-slate-200 dark:border-slate-800 px-6 py-4">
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
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                        <th className="px-5 py-3 font-medium">Event</th>
                        <th className="px-5 py-3 font-medium">Date and time</th>
                        <th className="px-5 py-3 font-medium">Location</th>
                        <th className="px-5 py-3 font-medium">Exclusion Reason</th>
                        <th className="px-5 py-3 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(report?.excludedEvents ?? []).map((ex) => (
                        <tr key={ex.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                            {ex.event}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                            {ex.dateTimeDisplay}
                          </td>
                          <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                            {ex.location}
                          </td>
                          <td className="px-5 py-3.5 text-red-700 dark:text-red-400">
                            {ex.reason}
                          </td>
                          <td className="px-5 py-3.5">
                            <a
                              href={ex.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5B55EC] dark:text-indigo-300 hover:underline"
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
            <section className="space-y-5">
              <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5">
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
                    className="inline-flex items-center gap-2 rounded-full bg-[#6561F5] px-5 py-2 text-xs font-medium text-white hover:bg-[#5550E6] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isVerifyingAll
                        ? 'Checking All Selected Sources...'
                        : 'Run Live Source Verification'}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 dark:border-slate-800 pt-4 sm:grid-cols-4 text-xs">
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-3.5">
                    <div className="text-slate-500 dark:text-slate-400">Missing or Empty Fields</div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {qualityAudit.missingFieldCount === 0
                        ? '0 (All 7 populated)'
                        : `${qualityAudit.missingFieldCount} missing`}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-3.5">
                    <div className="text-slate-500 dark:text-slate-400">Duplicate Records</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                      {qualityAudit.hasDuplicates ? 'Duplicates detected' : 'None (0 duplicates)'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-3.5">
                    <div className="text-slate-500 dark:text-slate-400">Chronological Order</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                      {qualityAudit.isSortedAscending ? 'Ascending Verified' : 'Unsorted'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-3.5">
                    <div className="text-slate-500 dark:text-slate-400">Live URL Checks</div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {qualityAudit.verifiedCount} / {selectedEventsSorted.length}
                    </div>
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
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
                          <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-5 py-3.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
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
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-700 dark:text-red-400'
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
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-700 dark:text-red-400'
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
                                className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6561F5]/50 disabled:opacity-50"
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
            </section>
          )}

          {/* TAB 4: GOOGLE SHEETS SYNC */}
          {activeTab === 'sheets' && (
            <section className="space-y-5">
              <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-5">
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
                      className="inline-flex items-center gap-2 rounded-full bg-[#6561F5] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#5550E6] disabled:opacity-50 whitespace-nowrap shrink-0 shadow-[0_6px_16px_rgba(101,97,245,0.28)]"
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

                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 dark:border-slate-800 pt-4 sm:grid-cols-3 text-xs">
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-4">
                    <div className="text-slate-500 dark:text-slate-400">Google Account</div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-white truncate">
                      {needsAuth
                        ? 'Sign-in required to create sheet'
                        : user?.email || user?.displayName || 'Connected'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-4">
                    <div className="text-slate-500 dark:text-slate-400">
                      Target Spreadsheet Status
                    </div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                      {existingSheet ? (
                        <a
                          href={existingSheet.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#5B55EC] dark:text-indigo-300 hover:underline"
                        >
                          <span>Found &ldquo;{existingSheet.name}&rdquo;</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        'Ready to create new spreadsheet'
                      )}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#F4F5FA] dark:bg-slate-800/60 p-4">
                    <div className="text-slate-500 dark:text-slate-400">
                      Exact Column Schema (7)
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {SHEET_HEADERS.join(' · ')}
                    </div>
                  </div>
                </div>
              </div>

              {syncResult && (
                <div className="rounded-[24px] border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-6 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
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
                      className="inline-flex items-center gap-2 rounded-full bg-slate-900 dark:bg-[#6561F5] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-[#5550E6] whitespace-nowrap shrink-0"
                    >
                      <span>Open in Google Sheets</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 text-slate-700 dark:text-slate-300">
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
                                className={`px-3.5 py-2.5 align-top text-slate-800 dark:text-slate-200 ${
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
        isReminded={Boolean(inspectedEvent && isEventReminded(inspectedEvent))}
        appliedRecord={
          inspectedEvent
            ? appliedHackathons.find(
                (item) =>
                  item.id === inspectedEvent.id || item.linkedEventId === inspectedEvent.id
              ) ?? null
            : null
        }
        onToggleReminder={handleToggleSingleReminder}
        onToggleApplied={handleToggleApplyEvent}
        onUpdateAppliedStatus={handleUpdateAppliedStatus}
        onVerify={verifySingleEvent}
        onClose={() => setInspectedEvent(null)}
      />
    </div>
  );
}
