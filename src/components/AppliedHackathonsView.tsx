import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  AppliedHackathon,
  ApplicationStatus,
  AttendanceMode,
  CampusEvent,
} from '../types/events.ts';
import {
  APPLICATION_STATUS_OPTIONS,
  formatCurrentIstTimestamp,
} from '../lib/appliedHackathons.ts';
import { resolveEventPrizeInfo } from '../lib/geolocation.ts';

interface AppliedHackathonsViewProps {
  appliedHackathons: AppliedHackathon[];
  liveEvents: CampusEvent[];
  onAddCustomApplied: (entry: AppliedHackathon) => void;
  onUpdateApplied: (id: string, patch: Partial<AppliedHackathon>) => void;
  onRemoveApplied: (id: string) => void;
  onToggleApplyFromEvent: (ev: CampusEvent) => void;
  onInspectEvent: (ev: CampusEvent) => void;
}

const STATUS_BADGE_CLASSES: Record<ApplicationStatus, string> = {
  Applied:
    'border-indigo-200 dark:border-indigo-900/70 bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#5B55EC] dark:text-indigo-200',
  Shortlisted:
    'border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200',
  Submitted:
    'border-sky-200 dark:border-sky-900/70 bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200',
  Finalist:
    'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200',
  Withdrawn:
    'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
};

function normalizeSafeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs
  }
  return '';
}

export const AppliedHackathonsView: React.FC<AppliedHackathonsViewProps> = ({
  appliedHackathons,
  liveEvents,
  onAddCustomApplied,
  onUpdateApplied,
  onRemoveApplied,
  onToggleApplyFromEvent,
  onInspectEvent,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | ApplicationStatus>('All');
  const [query, setQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Add form fields
  const [title, setTitle] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [platformOrSource, setPlatformOrSource] = useState('Devfolio');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [dateTimeDisplay, setDateTimeDisplay] = useState('');
  const [location, setLocation] = useState('');
  const [mode, setMode] = useState<AttendanceMode>('Online');
  const [prizePoolDisplay, setPrizePoolDisplay] = useState('');
  const [status, setStatus] = useState<ApplicationStatus>('Applied');
  const [teamName, setTeamName] = useState('');
  const [projectIdea, setProjectIdea] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit inline state
  const [editTeamName, setEditTeamName] = useState('');
  const [editProjectIdea, setEditProjectIdea] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const filteredApplied = useMemo(() => {
    const q = query.trim().toLowerCase();
    return appliedHackathons.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.organizer.toLowerCase().includes(q) ||
        item.platformOrSource.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.teamName.toLowerCase().includes(q) ||
        item.projectIdea.toLowerCase().includes(q)
      );
    });
  }, [appliedHackathons, statusFilter, query]);

  const appliedIds = useMemo(
    () => new Set(appliedHackathons.map((item) => item.linkedEventId || item.id)),
    [appliedHackathons]
  );

  const quickApplyCandidates = useMemo(() => {
    return liveEvents.filter((ev) => !appliedIds.has(ev.id)).slice(0, 6);
  }, [liveEvents, appliedIds]);

  const counts = useMemo(() => {
    const shortlistedOrFinalist = appliedHackathons.filter(
      (i) => i.status === 'Shortlisted' || i.status === 'Finalist'
    ).length;
    const submitted = appliedHackathons.filter((i) => i.status === 'Submitted').length;
    const active = appliedHackathons.filter((i) => i.status !== 'Withdrawn').length;
    return {
      total: appliedHackathons.length,
      active,
      shortlistedOrFinalist,
      submitted,
    };
  }, [appliedHackathons]);

  const resetAddForm = () => {
    setTitle('');
    setOrganizer('');
    setPlatformOrSource('Devfolio');
    setRegistrationUrl('');
    setDateTimeDisplay('');
    setLocation('');
    setMode('Online');
    setPrizePoolDisplay('');
    setStatus('Applied');
    setTeamName('');
    setProjectIdea('');
    setNotes('');
    setFormError(null);
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Enter the hackathon or opportunity name.');
      return;
    }
    const rawUrl = registrationUrl.trim();
    const safeUrl = rawUrl ? normalizeSafeUrl(rawUrl) : '';
    if (rawUrl && !safeUrl) {
      setFormError('Please enter a valid http:// or https:// registration URL.');
      return;
    }

    const nowIso = new Date().toISOString();
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    onAddCustomApplied({
      id,
      linkedEventId: null,
      title: trimmedTitle,
      organizer: organizer.trim() || 'External Organizer',
      platformOrSource: platformOrSource.trim() || 'Direct Portal',
      registrationUrl: safeUrl,
      dateTimeDisplay: dateTimeDisplay.trim() || 'Schedule logged by you',
      location: location.trim() || (mode === 'Online' ? 'Online' : 'Campus / Venue'),
      mode,
      prizePoolDisplay: prizePoolDisplay.trim() || 'Not specified',
      status,
      teamName: teamName.trim(),
      projectIdea: projectIdea.trim(),
      notes: notes.trim(),
      appliedAtIst: formatCurrentIstTimestamp(),
      updatedAtIso: nowIso,
    });

    resetAddForm();
    setShowAddForm(false);
  };

  const startEditing = (item: AppliedHackathon) => {
    setEditingId(item.id);
    setEditTeamName(item.teamName);
    setEditProjectIdea(item.projectIdea);
    setEditNotes(item.notes);
  };

  const saveEdit = (id: string) => {
    onUpdateApplied(id, {
      teamName: editTeamName.trim(),
      projectIdea: editProjectIdea.trim(),
      notes: editNotes.trim(),
      updatedAtIso: new Date().toISOString(),
    });
    setEditingId(null);
  };

  return (
    <section className="space-y-5">
      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-[20px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Applied</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {counts.total}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {counts.active} active applications
          </div>
        </div>

        <div className="rounded-[20px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Submitted</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-300">
            {counts.submitted}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Project / round submitted
          </div>
        </div>

        <div className="rounded-[20px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Shortlisted / Finalist
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {counts.shortlistedOrFinalist}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Advancing to next round
          </div>
        </div>

        <div className="rounded-[20px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Available to Apply</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#6561F5] dark:text-indigo-300">
            {quickApplyCandidates.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Live verified events left
          </div>
        </div>
      </div>

      {/* Filter Toolbar + Log Custom Hackathon Action */}
      <div className="space-y-3 rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...APPLICATION_STATUS_OPTIONS] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setStatusFilter(option)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === option
                    ? 'bg-[#6561F5] text-white'
                    : 'bg-[#F4F5FA] dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search my applications..."
                aria-label="Search applied hackathons"
                className="w-full rounded-full border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#6561F5] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#6561F5] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#5550E6] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAddForm ? 'Hide Form' : 'Log Applied Hackathon'}</span>
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateCustom}
            className="space-y-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/50 p-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Add Hackathon Applied From Your Side (Devfolio, Unstop, College, SIH, etc.)
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Close add hackathon form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Hackathon Name *
                </span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. HackKochi 2026 / Smart India Hackathon"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Platform / Portal
                </span>
                <select
                  value={platformOrSource}
                  onChange={(e) => setPlatformOrSource(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                >
                  <option value="Devfolio">Devfolio</option>
                  <option value="Unstop">Unstop</option>
                  <option value="Luma">Luma</option>
                  <option value="DoraHacks">DoraHacks</option>
                  <option value="MLH">MLH</option>
                  <option value="College Portal">College Portal</option>
                  <option value="Direct Website">Direct Website</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">Organizer</span>
                <input
                  type="text"
                  value={organizer}
                  onChange={(e) => setOrganizer(e.target.value)}
                  placeholder="e.g. CUSAT / TinkerHub / IEEE"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Date / Deadline
                </span>
                <input
                  type="text"
                  value={dateTimeDisplay}
                  onChange={(e) => setDateTimeDisplay(e.target.value)}
                  placeholder="e.g. Dec 20, 2026 · 09:00 AM IST"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">Location</span>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Kochi / Kakkanad / Online"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Mode</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as AttendanceMode)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                  >
                    <option value="Online">Online</option>
                    <option value="Offline">Offline</option>
                    <option value="Hybrid">Hybrid</option>
                  </select>
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Status</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                  >
                    {APPLICATION_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Prize Pool (optional)
                </span>
                <input
                  type="text"
                  value={prizePoolDisplay}
                  onChange={(e) => setPrizePoolDisplay(e.target.value)}
                  placeholder="e.g. ₹1,00,000 prize pool"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Team Name / Solo
                </span>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g. Team KochiDevs / Solo"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Application / Portal URL
                </span>
                <input
                  type="url"
                  value={registrationUrl}
                  onChange={(e) => setRegistrationUrl(e.target.value)}
                  placeholder="https://devfolio.co/..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Project Idea / Track
                </span>
                <input
                  type="text"
                  value={projectIdea}
                  onChange={(e) => setProjectIdea(e.target.value)}
                  placeholder="e.g. AI campus assistant / FinTech track"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">Notes</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. PPT submitted, awaiting Round 1 results"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                />
              </label>
            </div>

            {formError && (
              <div className="text-xs font-medium text-red-600 dark:text-red-400">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  resetAddForm();
                  setShowAddForm(false);
                }}
                className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#6561F5] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#5550E6]"
              >
                Save Applied Hackathon
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Applied Hackathons List */}
      <div className="overflow-hidden rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Hackathons &amp; Events Applied From Your Side
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Track application stage, team details, and submission notes across live and
              external portals.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {filteredApplied.length} shown
          </span>
        </div>

        {filteredApplied.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#EFEFFE] dark:bg-indigo-950/60 text-[#6561F5] dark:text-indigo-300">
              <Trophy className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {appliedHackathons.length === 0
                ? 'No applied hackathons logged yet'
                : 'No applied hackathons match this filter'}
            </div>
            <p className="mx-auto max-w-md text-xs text-slate-500 dark:text-slate-400">
              Mark any live hackathon below as Applied in one click, or click &ldquo;Log Applied
              Hackathon&rdquo; to add applications you submitted on Devfolio, Unstop, or college
              portals.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredApplied.map((item) => {
              const linkedEvent = item.linkedEventId
                ? liveEvents.find((ev) => ev.id === item.linkedEventId)
                : undefined;
              const isEditing = editingId === item.id;

              return (
                <div
                  key={item.id}
                  className="px-6 py-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30 space-y-3"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {linkedEvent ? (
                          <button
                            type="button"
                            onClick={() => onInspectEvent(linkedEvent)}
                            className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#6561F5] hover:underline"
                          >
                            {item.title}
                          </button>
                        ) : (
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASSES[item.status]}`}
                        >
                          {item.status}
                        </span>
                      </div>

                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.organizer} · {item.platformOrSource} · {item.mode} · {item.location}
                        {item.prizePoolDisplay && item.prizePoolDisplay !== 'Not specified'
                          ? ` · ${item.prizePoolDisplay}`
                          : ''}
                      </div>

                      <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                        {item.dateTimeDisplay} · Logged {item.appliedAtIst}
                      </div>

                      {(item.teamName || item.projectIdea || item.notes) && !isEditing && (
                        <div className="pt-1 text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                          {item.teamName && (
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">
                                Team:
                              </span>{' '}
                              {item.teamName}
                            </div>
                          )}
                          {item.projectIdea && (
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">
                                Track / Idea:
                              </span>{' '}
                              {item.projectIdea}
                            </div>
                          )}
                          {item.notes && (
                            <div>
                              <span className="font-medium text-slate-500 dark:text-slate-400">
                                Notes:
                              </span>{' '}
                              {item.notes}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        aria-label={`Application status for ${item.title}`}
                        value={item.status}
                        onChange={(e) =>
                          onUpdateApplied(item.id, {
                            status: e.target.value as ApplicationStatus,
                            updatedAtIso: new Date().toISOString(),
                          })
                        }
                        className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-[#6561F5] focus:outline-none cursor-pointer"
                      >
                        {APPLICATION_STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(item))}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>{isEditing ? 'Cancel' : 'Edit Notes'}</span>
                      </button>

                      {item.registrationUrl && (
                        <a
                          href={item.registrationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-[#5B55EC] dark:text-indigo-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                        >
                          <span>Portal</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemoveApplied(item.id)}
                        aria-label={`Remove ${item.title} from applied hackathons`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-red-300 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#FAFBFD] dark:bg-slate-800/60 p-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={editTeamName}
                        onChange={(e) => setEditTeamName(e.target.value)}
                        placeholder="Team name or Solo"
                        aria-label="Edit team name"
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={editProjectIdea}
                        onChange={(e) => setEditProjectIdea(e.target.value)}
                        placeholder="Project idea / track"
                        aria-label="Edit project idea"
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          placeholder="Notes / submission link status"
                          aria-label="Edit application notes"
                          className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-[#6561F5] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => saveEdit(item.id)}
                          className="rounded-full bg-[#6561F5] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#5550E6] whitespace-nowrap"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick-Mark Verified Events */}
      {quickApplyCandidates.length > 0 && (
        <div className="rounded-[24px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)] space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Quick-Mark Applied From Live Verified Events
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Already registered for any of these? Mark them applied to track them in your list.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {quickApplyCandidates.map((ev) => {
              const prize = resolveEventPrizeInfo(ev);
              return (
                <div
                  key={ev.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-800/40 p-4"
                >
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => onInspectEvent(ev)}
                      className="text-left text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-[#6561F5] hover:underline"
                    >
                      {ev.event}
                    </button>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.category} · {ev.mode} · {ev.city}
                      {prize.hasPrizePool ? ` · ${prize.label}` : ''}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                      {ev.dateTimeDisplay}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <a
                      href={ev.registrationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B55EC] dark:text-indigo-300 hover:underline"
                    >
                      <span>Register Page</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onToggleApplyFromEvent(ev)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#6561F5]/35 bg-[#EFEFFE] dark:bg-indigo-950/60 px-3 py-1 text-[11px] font-medium text-[#5B55EC] dark:text-indigo-200 hover:bg-[#6561F5] hover:text-white transition-colors"
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>Mark Applied</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
