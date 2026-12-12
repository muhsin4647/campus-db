export type AttendanceMode = 'Offline' | 'Online' | 'Hybrid';

export type RegistrationStatus =
  | 'Open'
  | 'Open (Approval Required)'
  | 'Closed'
  | 'Event Full'
  | 'Unknown';

export interface CampusEvent {
  id: string;
  event: string;
  dateTimeDisplay: string;
  startIso: string;
  endIso?: string;
  location: string;
  city: string;
  mode: AttendanceMode;
  category: string;
  organizer: string;
  audience: string;
  registrationUrl: string;
  sourceUrl: string;
  checkedAt: string;
  registrationStatus: RegistrationStatus;
  isLocalKochiKerala: boolean;
  priorityRank: number;
  verificationNotes: string;
  priceDisplay: string;
}

export interface ExcludedEvent {
  id: string;
  event: string;
  dateTimeDisplay: string;
  location: string;
  sourceUrl: string;
  registrationUrl: string;
  reason: string;
  checkedAt: string;
}

export interface DiscoveryReport {
  checkedAtIst: string;
  sourcePagesChecked: string[];
  verifiedEvents: CampusEvent[];
  excludedEvents: ExcludedEvent[];
}

export interface SourceVerificationResult {
  eventId: string;
  sourceUrl: string;
  sourceHttpStatus: number;
  sourceReachable: boolean;
  registrationUrl: string;
  registrationHttpStatus: number;
  registrationReachable: boolean;
  extractedTitle: string;
  nameMatch: boolean;
  dateMatch: boolean;
  venueMatch: boolean;
  registrationOpenConfirmed: boolean;
  checkedAt: string;
  notes: string;
}

export interface SheetSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  worksheetTitle: string;
  headers: string[];
  writtenRows: string[][];
  frozenHeaderRow: boolean;
  filterEnabled: boolean;
  columnWidthsConfigured: boolean;
  syncedAtIst: string;
}
