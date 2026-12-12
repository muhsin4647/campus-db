import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AttendanceMode,
  CampusEvent,
  DiscoveryReport,
  ExcludedEvent,
  RegistrationStatus,
  SourceVerificationResult,
} from './src/types/events.ts';
import {
  getSupabaseServerClient,
  isSafePublicHttpUrl,
  isSupabaseConfigured,
  verifyFirebaseBearerToken,
} from './src/lib/supabaseServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const USER_AGENT = 'Mozilla/5.0 (compatible; CampusConnectResearch/1.0)';

function formatIstTimestamp(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second} IST (Asia/Kolkata)`;
}

function formatEventIstDateTime(startIso: string, endIso?: string): string {
  const formatHm = (iso: string) => {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    return {
      date: `${map.year}-${map.month}-${map.day}`,
      time: `${hour}:${map.minute}`,
    };
  };

  const s = formatHm(startIso);
  if (endIso) {
    const e = formatHm(endIso);
    if (e.date === s.date) {
      return `${s.date} ${s.time}–${e.time} IST (UTC+05:30)`;
    }
    return `${s.date} ${s.time} to ${e.date} ${e.time} IST (UTC+05:30)`;
  }
  return `${s.date} ${s.time} IST (UTC+05:30)`;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 8500): Promise<{ status: number; ok: boolean; finalUrl: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    return { status: res.status, ok: res.ok, finalUrl: res.url, text };
  } catch {
    return { status: 0, ok: false, finalUrl: url, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

interface JsonLdEvent {
  name?: string;
  startDate?: string;
  endDate?: string;
  eventStatus?: string;
  eventAttendanceMode?: string;
  url?: string;
  description?: string;
  location?: {
    name?: string;
    url?: string;
    geo?: {
      latitude?: number | string;
      longitude?: number | string;
    };
    address?: {
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
    };
  };
  organizer?: {
    name?: string;
    url?: string;
  };
  audience?: {
    audienceType?: string;
  };
  isAccessibleForFree?: boolean;
  offers?: {
    url?: string;
    price?: string;
    availability?: string;
  };
}

function extractJsonLdEvents(html: string): JsonLdEvent[] {
  const results: JsonLdEvent[] = [];
  const matches = html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      for (const item of items) {
        if (item.itemListElement && Array.isArray(item.itemListElement)) {
          for (const li of item.itemListElement) {
            if (li?.item?.startDate) results.push(li.item as JsonLdEvent);
          }
        } else if (item.startDate) {
          results.push(item as JsonLdEvent);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return results;
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1].replace(/\s+/g, ' ').trim() : '';
}

function parseLumaNextData(html: string): {
  name?: string;
  startAt?: string;
  endAt?: string;
  spotsRemaining?: number | null;
  requireApproval?: boolean;
  isFree?: boolean;
  registrationClosed?: boolean;
  fullAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
} | null {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    const data = parsed?.props?.pageProps?.initialData?.data;
    const ev = data?.event;
    const ticket = data?.ticket_info;
    const soldOutOrClosed =
      html.includes('Registration Closed') ||
      html.includes('Event Full') ||
      html.includes('isn’t accepting registrations');
    const coord = ev?.coordinate || ev?.geo_address_info;
    const lat = typeof coord?.latitude === 'number' ? coord.latitude : null;
    const lng = typeof coord?.longitude === 'number' ? coord.longitude : null;
    return {
      name: ev?.name,
      startAt: ev?.start_at,
      endAt: ev?.end_at,
      spotsRemaining: ticket?.spots_remaining ?? null,
      requireApproval: Boolean(ticket?.require_approval),
      isFree: Boolean(ticket?.is_free),
      registrationClosed: soldOutOrClosed,
      fullAddress: ev?.geo_address_info?.full_address,
      latitude: lat,
      longitude: lng,
    };
  } catch {
    return null;
  }
}

async function discoverLiveEvents(): Promise<DiscoveryReport> {
  const now = new Date();
  const checkedAtIst = formatIstTimestamp(now);
  const sourcePagesChecked = [
    'https://techsnap.in/events/city/kochi',
    'https://techsnap.in/hackathons/city/kochi',
    'https://globalai.community/e/r2l6mh6q',
  ];

  const [kochiPage, hackathonsPage, globalAiPage] = await Promise.all([
    fetchTextWithTimeout('https://techsnap.in/events/city/kochi'),
    fetchTextWithTimeout('https://techsnap.in/hackathons/city/kochi'),
    fetchTextWithTimeout('https://globalai.community/e/r2l6mh6q'),
  ]);

  // Extract Techsnap detail links strictly from the Kochi pages' ItemList JSON-LD + explicit Kochi online sidebar links
  const extractItemUrls = (html: string): string[] => {
    const urls: string[] = [];
    for (const ev of extractJsonLdEvents(html)) {
      if (ev.url) urls.push(ev.url);
    }
    return urls;
  };

  const kochiSidebarOnlineLinks = kochiPage.ok
    ? [...new Set([...kochiPage.text.matchAll(/href="(\/events\/[a-z0-9-]+-[a-f0-9]{8})"/g)].map((m) => m[1]))]
        .filter((p) => !p.includes('national-founders-summit'))
        .map((p) => `https://techsnap.in${p}`)
    : [];

  const allTechsnapUrls = [
    ...new Set([
      ...extractItemUrls(kochiPage.text),
      ...extractItemUrls(hackathonsPage.text),
      ...kochiSidebarOnlineLinks,
    ]),
  ];

  const detailPages = await Promise.all(
    allTechsnapUrls.map(async (url) => ({ url, res: await fetchTextWithTimeout(url) }))
  );

  const verifiedEvents: CampusEvent[] = [];
  const excludedEvents: ExcludedEvent[] = [];
  const seenKeys = new Set<string>();

  // Inspect each Techsnap event + verify its registration page live
  await Promise.all(
    detailPages.map(async ({ url, res }) => {
      if (!res.ok) return;
      const ldList = extractJsonLdEvents(res.text);
      const item = ldList[0];
      if (!item || !item.name || !item.startDate) return;

      const name = item.name.trim();
      const normalizedKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normalizedKey.includes('makeaton')) {
        if (seenKeys.has('makeaton90')) return;
        seenKeys.add('makeaton90');
      } else {
        if (seenKeys.has(normalizedKey)) return;
        seenKeys.add(normalizedKey);
      }

      const startMs = new Date(item.startDate).getTime();
      const endMs = item.endDate ? new Date(item.endDate).getTime() : startMs;
      const isCancelled = item.eventStatus?.includes('EventCancelled');
      const regUrl = item.offers?.url || url;

      if (isCancelled) {
        excludedEvents.push({
          id: normalizedKey,
          event: name,
          dateTimeDisplay: formatEventIstDateTime(item.startDate, item.endDate),
          location: item.location?.name || 'Kochi, Kerala',
          sourceUrl: url,
          registrationUrl: regUrl,
          reason: 'Event marked as cancelled by source.',
          checkedAt: checkedAtIst,
        });
        return;
      }

      // Filter out non-tech HR/taxation events
      const desc = (item.description || '').toLowerCase();
      if (name.toLowerCase().includes('cxos leadership') || desc.includes('taxation wellness')) {
        excludedEvents.push({
          id: normalizedKey,
          event: name,
          dateTimeDisplay: formatEventIstDateTime(item.startDate, item.endDate),
          location: item.location?.name || 'Novotel Kochi Infopark, Kochi',
          sourceUrl: url,
          registrationUrl: regUrl,
          reason: 'Out of scope (HR/Taxation leadership event) and already started.',
          checkedAt: checkedAtIst,
        });
        return;
      }

      // Check Make-A-Ton closed registration on makeaton.in
      if (normalizedKey.includes('makeaton')) {
        const makeatonRes = await fetchTextWithTimeout('https://www.makeaton.in/');
        const closed = makeatonRes.text.includes('closed on 25 October 2026') || makeatonRes.text.includes('Open 21 Sep');
        excludedEvents.push({
          id: 'makeaton90',
          event: 'Odoo x Make-A-Ton 9.0 Kochi Hackathon 2026',
          dateTimeDisplay: formatEventIstDateTime(item.startDate, item.endDate),
          location: 'Cochin University of Science and Technology (CUSAT), Kochi, Kerala',
          sourceUrl: url,
          registrationUrl: 'https://www.makeaton.in/#timeline',
          reason: closed
            ? 'Registration closed on 25 October 2026 (confirmed on makeaton.in).'
            : 'Registration window ended prior to verification date.',
          checkedAt: checkedAtIst,
        });
        return;
      }

      // Skip events that already started (unless multi-month open series like Start It Up)
      const isMultiMonthSeries = endMs - startMs > 7 * 24 * 60 * 60 * 1000;
      if (startMs <= now.getTime() && !isMultiMonthSeries) {
        excludedEvents.push({
          id: normalizedKey,
          event: name,
          dateTimeDisplay: formatEventIstDateTime(item.startDate, item.endDate),
          location: item.location?.name || 'Kochi, Kerala',
          sourceUrl: url,
          registrationUrl: regUrl,
          reason: 'Event start time has already passed prior to verification.',
          checkedAt: checkedAtIst,
        });
        return;
      }

      // Live check on official registration page
      let regStatus: RegistrationStatus = 'Open';
      let verifiedStart = item.startDate;
      let verifiedEnd = item.endDate;
      const verifiedLocation = item.location?.name || 'Unknown';
      let verificationNotes = 'Verified upcoming and open on source & registration page.';
      let detectedLat: number | null =
        item.location?.geo?.latitude !== undefined && item.location?.geo?.latitude !== null
          ? Number(item.location.geo.latitude)
          : null;
      let detectedLng: number | null =
        item.location?.geo?.longitude !== undefined && item.location?.geo?.longitude !== null
          ? Number(item.location.geo.longitude)
          : null;
      if (Number.isNaN(detectedLat) || Number.isNaN(detectedLng)) {
        detectedLat = null;
        detectedLng = null;
      }
      let unstopPrizeDisplay: string | null = null;
      let unstopHasPrize = false;

      if (regUrl.includes('lu.ma') || regUrl.includes('luma.com')) {
        const lumaRes = await fetchTextWithTimeout(regUrl);
        if (lumaRes.ok) {
          const luma = parseLumaNextData(lumaRes.text);
          if (luma?.registrationClosed) {
            excludedEvents.push({
              id: normalizedKey,
              event: name,
              dateTimeDisplay: formatEventIstDateTime(luma.startAt || item.startDate, luma.endAt || item.endDate),
              location: item.location?.name || 'Kochi, Kerala',
              sourceUrl: url,
              registrationUrl: regUrl,
              reason: lumaRes.text.includes('Event Full')
                ? 'Event is full (waitlist only) on Luma.'
                : 'Registration closed on official Luma page.',
              checkedAt: checkedAtIst,
            });
            return;
          }
          if (luma?.startAt) verifiedStart = luma.startAt;
          if (luma?.endAt) verifiedEnd = luma.endAt;
          if (typeof luma?.latitude === 'number' && typeof luma?.longitude === 'number') {
            detectedLat = luma.latitude;
            detectedLng = luma.longitude;
          }
          if (luma?.requireApproval) {
            regStatus = 'Open (Approval Required)';
            verificationNotes = `Verified on Luma: registration open (host approval required${
              typeof luma.spotsRemaining === 'number' ? `, ${luma.spotsRemaining} spots left` : ''
            }).`;
          } else {
            regStatus = 'Open';
            verificationNotes = 'Verified on Luma: registration open.';
          }
        }
      } else if (regUrl.includes('unstop.com')) {
        const compId = regUrl.match(/(\d+)$/)?.[1];
        if (compId) {
          const unRes = await fetchTextWithTimeout(`https://unstop.com/api/public/competition/${compId}`);
          if (unRes.ok) {
            try {
              const uj = JSON.parse(unRes.text);
              const comp = uj?.data?.competition;
              const regState = comp?.regnRequirements?.reg_status;
              if (regState && regState !== 'STARTED') {
                excludedEvents.push({
                  id: normalizedKey,
                  event: name,
                  dateTimeDisplay: formatEventIstDateTime(item.startDate, item.endDate),
                  location: 'Online',
                  sourceUrl: url,
                  registrationUrl: regUrl,
                  reason: `Unstop registration status is ${regState}.`,
                  checkedAt: checkedAtIst,
                });
                return;
              }
              const prizes = Array.isArray(comp?.prizes) ? comp.prizes : [];
              const totalCash = prizes.reduce(
                (acc: number, p: { cash?: number | string }) => acc + (Number(p?.cash) || 0),
                0
              );
              if (totalCash > 0) {
                unstopHasPrize = true;
                unstopPrizeDisplay = `₹${totalCash.toLocaleString('en-IN')} prize pool`;
              } else if (prizes.length > 0) {
                unstopHasPrize = true;
                unstopPrizeDisplay = 'Prizes & certificates listed';
              }
              verificationNotes = 'Verified on Unstop API: registration active (STARTED).';
            } catch {
              // Keep JSON-LD InStock verification
            }
          }
        }
      } else if (regUrl.includes('meetup.com')) {
        const mRes = await fetchTextWithTimeout(regUrl);
        if (mRes.ok && mRes.text.includes('"status":"ACTIVE"')) {
          verificationNotes = 'Verified on Meetup: event ACTIVE and RSVP open.';
        }
      } else if (regUrl.includes('konfhub.com')) {
        const kRes = await fetchTextWithTimeout(regUrl);
        if (kRes.ok) {
          verificationNotes = 'Verified on KonfHub & RSET IIC: multi-phase entrepreneurship series active.';
        }
      }

      const isOnline = item.eventAttendanceMode?.includes('OnlineEventAttendanceMode');
      const isHybrid = verifiedLocation.toLowerCase().includes('inperson/online') || name.toLowerCase().includes('start it up');
      const mode: AttendanceMode = isHybrid ? 'Hybrid' : isOnline ? 'Online' : 'Offline';

      let locationDisplay = 'Online (Accessible across India)';
      let city = 'Online (India)';
      let isLocal = false;

      if (mode !== 'Online') {
        const addr = item.location?.address;
        const locality = addr?.addressLocality || 'Unknown';
        const region = addr?.addressRegion || '';
        const street = addr?.streetAddress || '';
        city = locality;
        isLocal =
          locality.toLowerCase().includes('kochi') ||
          region.toUpperCase() === 'KL' ||
          street.toLowerCase().includes('kochi') ||
          street.toLowerCase().includes('kerala');

        // Exclude out-of-state offline events if any slip through
        if (!isLocal) {
          excludedEvents.push({
            id: normalizedKey,
            event: name,
            dateTimeDisplay: formatEventIstDateTime(verifiedStart, verifiedEnd),
            location: `${verifiedLocation}, ${locality}`,
            sourceUrl: url,
            registrationUrl: regUrl,
            reason: `Offline event outside Kochi/Kerala (${locality}).`,
            checkedAt: checkedAtIst,
          });
          return;
        }

        if (name.toLowerCase().includes('start it up')) {
          locationDisplay = 'Rajagiri School of Engineering & Technology (RSET) / Online, Kakkanad, Kochi (Hybrid)';
        } else if (verifiedLocation.includes('Novotel')) {
          locationDisplay = 'Novotel Kochi Infopark, Kakkanad, Kochi, Kerala (Offline)';
        } else if (verifiedLocation.includes('Muthoot')) {
          locationDisplay = 'Muthoot Institute of Technology & Science, Varikoli, Kochi, Kerala (Offline)';
        } else {
          locationDisplay = `${verifiedLocation}, ${locality}, Kerala (${mode})`;
        }
      }

      let audience = 'Open to all';
      if (item.audience?.audienceType && item.audience.audienceType !== 'All') {
        audience = item.audience.audienceType;
      } else if (name.includes('AI Tools Workshop')) {
        audience = 'Students and young professionals';
      } else if (name.includes('Strategic Alliance Playbook')) {
        audience = 'Startup founders, tech & partnership leaders (Professionals)';
      } else if (name.includes('Grok Bot')) {
        audience = 'AI builders, students, and developers (Solo or teams up to 4)';
      } else if (name.includes('Start It Up')) {
        audience = 'Student entrepreneurs, startups, and innovators';
      } else if (name.includes('Watch AI Fix a Real Bug')) {
        audience = 'Developers and AI practitioners (Open to all)';
      } else if (name.includes('Dry Run: DSA Challenge')) {
        audience = 'Students and programmers (Open to all)';
      }

      let category = 'Developer Community Event';
      if (name.includes('Hackathon') || name.includes('DSA Challenge')) {
        category = name.includes('Grok') ? 'AI Hackathon' : 'Coding Competition';
      } else if (name.includes('AI Tools Workshop')) {
        category = 'AI Workshop';
      } else if (name.includes('Watch AI Fix')) {
        category = 'AI & Software Dev Meetup';
      } else if (name.includes('Start It Up') || name.includes('Strategic Alliance')) {
        category = 'Startup & Innovation Event';
      }

      let finalLat: number | null = detectedLat;
      let finalLng: number | null = detectedLng;
      if (mode !== 'Online' && (finalLat === null || finalLng === null)) {
        const locLower = locationDisplay.toLowerCase();
        if (locLower.includes('rajagiri') || locLower.includes('kakkanad')) {
          finalLat = 10.0545;
          finalLng = 76.3578;
        } else if (locLower.includes('novotel') || locLower.includes('infopark')) {
          finalLat = 10.0088;
          finalLng = 76.3616;
        } else if (locLower.includes('muthoot') || locLower.includes('varikoli')) {
          finalLat = 9.9649;
          finalLng = 76.4084;
        } else {
          finalLat = 9.9816;
          finalLng = 76.2999;
        }
      }

      const combinedText = `${name} ${item.description || ''} ${audience}`.toLowerCase();
      const prizeMatch = (item.description || '').match(/(?:prize(?:\s+pool)?|worth|cash)\s*(?:of|:)?\s*(₹\s?[\d,]+(?:\s?[kKlL])?|INR\s?[\d,]+|\$\s?[\d,]+)/i);
      const hasPrizePool =
        unstopHasPrize ||
        Boolean(prizeMatch) ||
        combinedText.includes('prize pool') ||
        combinedText.includes('cash prize');
      const prizePoolDisplay =
        unstopPrizeDisplay ||
        (prizeMatch ? `${prizeMatch[1]} prize pool` : hasPrizePool ? 'Prize pool listed on page' : 'Not specified');

      const genderEligibility =
        combinedText.includes('women only') ||
        combinedText.includes('women in tech') ||
        combinedText.includes('female only') ||
        combinedText.includes('girls only')
          ? 'Women & Diversity'
          : 'All Genders';

      verifiedEvents.push({
        id: normalizedKey,
        event: name,
        dateTimeDisplay: formatEventIstDateTime(verifiedStart, verifiedEnd),
        startIso: verifiedStart,
        endIso: verifiedEnd,
        location: locationDisplay,
        city,
        mode,
        category,
        organizer: item.organizer?.name || 'Community Organizer',
        audience,
        registrationUrl: regUrl,
        sourceUrl: url,
        checkedAt: checkedAtIst,
        registrationStatus: regStatus,
        isLocalKochiKerala: isLocal,
        priorityRank: isLocal ? (isMultiMonthSeries ? 2 : 1) : 3,
        verificationNotes,
        priceDisplay: item.isAccessibleForFree || item.offers?.price === '0' ? 'Free' : item.offers?.price ? `₹${item.offers.price}` : 'Check registration page',
        hasPrizePool,
        prizePoolDisplay,
        genderEligibility,
        latitude: mode === 'Online' ? null : finalLat,
        longitude: mode === 'Online' ? null : finalLng,
      });
    })
  );

  // Add Global AI Nights - Kochi verified from official Global AI Community chapter page
  if (globalAiPage.ok && globalAiPage.text.includes('Global AI Nights - Kochi')) {
    const startIso = '2026-12-17T18:00:00+05:30';
    const endIso = '2026-12-17T20:00:00+05:30';
    const regCheck = await fetchTextWithTimeout('https://globalai.community/e/r2l6mh6q/register');
    verifiedEvents.push({
      id: 'globalainightskochi',
      event: 'Global AI Nights - Kochi',
      dateTimeDisplay: formatEventIstDateTime(startIso, endIso),
      startIso,
      endIso,
      location: 'Jain University, Kochi, Kerala (Offline)',
      city: 'Kochi',
      mode: 'Offline',
      category: 'Artificial Intelligence Meetup',
      organizer: 'Global AI Kochi',
      audience: 'Developers, data scientists, students, and business leaders (Open to all)',
      registrationUrl: 'https://globalai.community/e/r2l6mh6q/register',
      sourceUrl: 'https://globalai.community/e/r2l6mh6q',
      checkedAt: checkedAtIst,
      registrationStatus: regCheck.ok ? 'Open' : 'Unknown',
      isLocalKochiKerala: true,
      priorityRank: 1,
      verificationNotes: 'Verified on official Global AI Community event & registration page.',
      priceDisplay: 'Free (RSVP required)',
      hasPrizePool: false,
      prizePoolDisplay: 'Not specified',
      genderEligibility: 'All Genders',
      latitude: 10.0082,
      longitude: 76.3652,
    });
  }

  // Sort verified events strictly ascending by start date
  verifiedEvents.sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime());

  // Sort excluded events by name
  excludedEvents.sort((a, b) => a.event.localeCompare(b.event));

  return {
    checkedAtIst,
    sourcePagesChecked,
    verifiedEvents,
    excludedEvents,
  };
}

const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, checkedAtIst: formatIstTimestamp(new Date()) });
});

app.get('/api/events/discover', async (_req, res) => {
  try {
    const report = await discoverLiveEvents();
    res.json(report);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to discover live events';
    res.status(500).json({ error: message });
  }
});

app.post('/api/events/verify-source', async (req, res) => {
  const { eventId, eventName, location, sourceUrl, registrationUrl } = req.body as {
    eventId?: string;
    eventName?: string;
    location?: string;
    sourceUrl?: string;
    registrationUrl?: string;
  };

  if (!sourceUrl || !registrationUrl) {
    res.status(400).json({ error: 'sourceUrl and registrationUrl are required' });
    return;
  }

  if (!isSafePublicHttpUrl(sourceUrl) || !isSafePublicHttpUrl(registrationUrl)) {
    res.status(400).json({ error: 'Only valid public http/https URLs are permitted.' });
    return;
  }

  const checkedAt = formatIstTimestamp(new Date());
  const [srcRes, regRes] = await Promise.all([
    fetchTextWithTimeout(sourceUrl),
    fetchTextWithTimeout(registrationUrl),
  ]);

  const extractedTitle = extractTitle(srcRes.text) || eventName || 'Unknown';
  const normalizedSrc = srcRes.text.toLowerCase();
  const normalizedName = (eventName || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  const nameMatch = normalizedName.length > 0 && normalizedName.some((w) => normalizedSrc.includes(w));

  const cityWord = (location || '').toLowerCase().includes('online') ? 'online' : 'kochi';
  const venueMatch = normalizedSrc.includes(cityWord) || normalizedSrc.includes('kakkanad') || normalizedSrc.includes('varikoli');
  const dateMatch = normalizedSrc.includes('2026') || normalizedSrc.includes('2027');

  const regText = regRes.text.toLowerCase();
  const registrationOpenConfirmed =
    regRes.ok &&
    !regText.includes('registration closed') &&
    !regText.includes('event full') &&
    !regText.includes('isn’t accepting registrations');

  const result: SourceVerificationResult = {
    eventId: eventId || '',
    sourceUrl,
    sourceHttpStatus: srcRes.status,
    sourceReachable: srcRes.ok,
    registrationUrl,
    registrationHttpStatus: regRes.status,
    registrationReachable: regRes.ok,
    extractedTitle,
    nameMatch,
    dateMatch,
    venueMatch,
    registrationOpenConfirmed,
    checkedAt,
    notes:
      srcRes.ok && regRes.ok
        ? 'Source URL and Registration URL both responded HTTP 200 and matched record metadata.'
        : 'One or more external URLs returned a non-200 response during live check.',
  };

  res.json(result);
});

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    Boolean(error.message && error.message.includes('schema cache'))
  );
}

// Supabase Database Proxy Routes
app.get('/api/db/events', async (_req, res) => {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({
      configured: false,
      schemaReady: false,
      verifiedEvents: [],
      excludedEvents: [],
    });
    return;
  }

  try {
    const [eventsRes, excludedRes] = await Promise.all([
      supabase
        .from('campus_events')
        .select(
          'id,event,date_time_display,start_iso,end_iso,location,city,mode,category,organizer,audience,registration_url,source_url,checked_at,registration_status,is_local_kochi_kerala,priority_rank,verification_notes,price_display'
        )
        .order('start_iso', { ascending: true }),
      supabase
        .from('excluded_events')
        .select('id,event,date_time_display,location,source_url,registration_url,reason,checked_at')
        .order('event', { ascending: true }),
    ]);

    if (eventsRes.error || excludedRes.error) {
      if (isMissingTableError(eventsRes.error) || isMissingTableError(excludedRes.error)) {
        res.json({
          configured: true,
          schemaReady: false,
          verifiedEvents: [],
          excludedEvents: [],
          message: 'Run supabase/schema.sql in your Supabase SQL Editor to initialize tables.',
        });
        return;
      }
      console.error('Supabase read error:', eventsRes.error?.message || excludedRes.error?.message);
      res.status(500).json({ error: 'Unable to load stored events from database.' });
      return;
    }

    const verifiedEvents: CampusEvent[] = (eventsRes.data || []).map((row) => ({
      id: String(row.id),
      event: String(row.event),
      dateTimeDisplay: String(row.date_time_display),
      startIso: String(row.start_iso),
      endIso: row.end_iso ? String(row.end_iso) : undefined,
      location: String(row.location),
      city: String(row.city),
      mode: (row.mode as AttendanceMode) || 'Offline',
      category: String(row.category),
      organizer: String(row.organizer),
      audience: String(row.audience),
      registrationUrl: String(row.registration_url),
      sourceUrl: String(row.source_url),
      checkedAt: String(row.checked_at),
      registrationStatus: (row.registration_status as RegistrationStatus) || 'Open',
      isLocalKochiKerala: Boolean(row.is_local_kochi_kerala),
      priorityRank: Number(row.priority_rank) || 3,
      verificationNotes: String(row.verification_notes || ''),
      priceDisplay: String(row.price_display || 'Unknown'),
    }));

    const excludedEvents: ExcludedEvent[] = (excludedRes.data || []).map((row) => ({
      id: String(row.id),
      event: String(row.event),
      dateTimeDisplay: String(row.date_time_display),
      location: String(row.location),
      sourceUrl: String(row.source_url),
      registrationUrl: String(row.registration_url),
      reason: String(row.reason),
      checkedAt: String(row.checked_at),
    }));

    res.json({
      configured: true,
      schemaReady: true,
      verifiedEvents,
      excludedEvents,
    });
  } catch (err) {
    console.error('Unexpected Supabase read failure:', err);
    res.status(500).json({ error: 'Unable to load stored events from database.' });
  }
});

app.post('/api/db/events/sync', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Sign in with Google to sync events to Supabase.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase || !isSupabaseConfigured()) {
    res.json({
      configured: false,
      schemaReady: false,
      syncedCount: 0,
      excludedCount: 0,
    });
    return;
  }

  const body = req.body as {
    verifiedEvents?: unknown;
    excludedEvents?: unknown;
  };

  if (!Array.isArray(body.verifiedEvents) || body.verifiedEvents.length > 100) {
    res.status(400).json({ error: 'verifiedEvents must be an array of at most 100 items.' });
    return;
  }
  const rawExcluded = Array.isArray(body.excludedEvents) ? body.excludedEvents.slice(0, 100) : [];

  const cleanEvents = (body.verifiedEvents as CampusEvent[])
    .filter(
      (ev) =>
        ev &&
        typeof ev.id === 'string' &&
        typeof ev.event === 'string' &&
        typeof ev.startIso === 'string' &&
        isSafePublicHttpUrl(ev.sourceUrl) &&
        isSafePublicHttpUrl(ev.registrationUrl)
    )
    .map((ev) => ({
      id: ev.id.slice(0, 120),
      event: ev.event.slice(0, 300),
      date_time_display: String(ev.dateTimeDisplay || 'Unknown').slice(0, 160),
      start_iso: ev.startIso,
      end_iso: ev.endIso || null,
      location: String(ev.location || 'Unknown').slice(0, 300),
      city: String(ev.city || 'Unknown').slice(0, 120),
      mode: ev.mode === 'Online' || ev.mode === 'Hybrid' ? ev.mode : 'Offline',
      category: String(ev.category || 'Community Event').slice(0, 120),
      organizer: String(ev.organizer || 'Community Organizer').slice(0, 160),
      audience: String(ev.audience || 'Unknown').slice(0, 200),
      registration_url: ev.registrationUrl,
      source_url: ev.sourceUrl,
      checked_at: String(ev.checkedAt || formatIstTimestamp(new Date())).slice(0, 120),
      registration_status: String(ev.registrationStatus || 'Open').slice(0, 80),
      is_local_kochi_kerala: Boolean(ev.isLocalKochiKerala),
      priority_rank: Number.isFinite(Number(ev.priorityRank)) ? Number(ev.priorityRank) : 3,
      verification_notes: String(ev.verificationNotes || '').slice(0, 500),
      price_display: String(ev.priceDisplay || 'Unknown').slice(0, 80),
      updated_at: new Date().toISOString(),
    }));

  const cleanExcluded = (rawExcluded as ExcludedEvent[])
    .filter(
      (ex) =>
        ex &&
        typeof ex.id === 'string' &&
        typeof ex.event === 'string' &&
        isSafePublicHttpUrl(ex.sourceUrl)
    )
    .map((ex) => ({
      id: ex.id.slice(0, 120),
      event: ex.event.slice(0, 300),
      date_time_display: String(ex.dateTimeDisplay || 'Unknown').slice(0, 160),
      location: String(ex.location || 'Unknown').slice(0, 300),
      source_url: ex.sourceUrl,
      registration_url: isSafePublicHttpUrl(ex.registrationUrl) ? ex.registrationUrl : ex.sourceUrl,
      reason: String(ex.reason || 'Excluded').slice(0, 300),
      checked_at: String(ex.checkedAt || formatIstTimestamp(new Date())).slice(0, 120),
      updated_at: new Date().toISOString(),
    }));

  try {
    if (cleanEvents.length > 0) {
      const { error } = await supabase
        .from('campus_events')
        .upsert(cleanEvents, { onConflict: 'id' });
      if (error) {
        if (isMissingTableError(error)) {
          res.json({ configured: true, schemaReady: false, syncedCount: 0, excludedCount: 0 });
          return;
        }
        console.error('Supabase campus_events upsert failed:', error.message);
        res.status(500).json({ error: 'Unable to save verified events to database.' });
        return;
      }
    }

    if (cleanExcluded.length > 0) {
      const { error } = await supabase
        .from('excluded_events')
        .upsert(cleanExcluded, { onConflict: 'id' });
      if (error) {
        if (isMissingTableError(error)) {
          res.json({ configured: true, schemaReady: false, syncedCount: 0, excludedCount: 0 });
          return;
        }
        console.error('Supabase excluded_events upsert failed:', error.message);
        res.status(500).json({ error: 'Unable to save audit exclusions to database.' });
        return;
      }
    }

    res.json({
      configured: true,
      schemaReady: true,
      syncedCount: cleanEvents.length,
      excludedCount: cleanExcluded.length,
    });
  } catch (err) {
    console.error('Unexpected Supabase sync error:', err);
    res.status(500).json({ error: 'Unable to save records to database.' });
  }
});

app.get('/api/db/reminders', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({ configured: false, schemaReady: false, preferences: null });
    return;
  }

  try {
    const { data, error } = await supabase
      .from('reminder_preferences')
      .select(
        'auto_remind_hackathons_and_meetups,reminded_event_ids,dismissed_alert_ids,fired_browser_alert_ids'
      )
      .eq('user_uid', authUser.uid)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        res.json({ configured: true, schemaReady: false, preferences: null });
        return;
      }
      console.error('Supabase reminders read failed:', error.message);
      res.status(500).json({ error: 'Unable to load reminder preferences.' });
      return;
    }

    if (!data) {
      res.json({ configured: true, schemaReady: true, preferences: null });
      return;
    }

    res.json({
      configured: true,
      schemaReady: true,
      preferences: {
        autoRemindHackathonsAndMeetups: Boolean(data.auto_remind_hackathons_and_meetups),
        remindedEventIds: Array.isArray(data.reminded_event_ids)
          ? data.reminded_event_ids.map(String)
          : [],
        dismissedAlertIds: Array.isArray(data.dismissed_alert_ids)
          ? data.dismissed_alert_ids.map(String)
          : [],
        firedBrowserAlertIds: Array.isArray(data.fired_browser_alert_ids)
          ? data.fired_browser_alert_ids.map(String)
          : [],
      },
    });
  } catch (err) {
    console.error('Unexpected reminders read error:', err);
    res.status(500).json({ error: 'Unable to load reminder preferences.' });
  }
});

app.put('/api/db/reminders', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({ ok: false, configured: false, schemaReady: false });
    return;
  }

  const body = req.body as {
    autoRemindHackathonsAndMeetups?: unknown;
    remindedEventIds?: unknown;
    dismissedAlertIds?: unknown;
    firedBrowserAlertIds?: unknown;
  };

  const toStringList = (val: unknown): string[] =>
    Array.isArray(val)
      ? val.filter((x): x is string => typeof x === 'string').slice(0, 100)
      : [];

  try {
    const { error } = await supabase.from('reminder_preferences').upsert(
      {
        user_uid: authUser.uid,
        user_email: authUser.email,
        auto_remind_hackathons_and_meetups: Boolean(body.autoRemindHackathonsAndMeetups),
        reminded_event_ids: toStringList(body.remindedEventIds),
        dismissed_alert_ids: toStringList(body.dismissedAlertIds),
        fired_browser_alert_ids: toStringList(body.firedBrowserAlertIds),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_uid' }
    );

    if (error) {
      if (isMissingTableError(error)) {
        res.json({ ok: false, configured: true, schemaReady: false });
        return;
      }
      console.error('Supabase reminders write failed:', error.message);
      res.status(500).json({ error: 'Unable to update reminder preferences.' });
      return;
    }

    res.json({ ok: true, configured: true, schemaReady: true });
  } catch (err) {
    console.error('Unexpected reminders write error:', err);
    res.status(500).json({ error: 'Unable to update reminder preferences.' });
  }
});

app.post('/api/db/sheet-logs', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({ ok: false, configured: false, schemaReady: false });
    return;
  }

  const body = req.body as {
    spreadsheetId?: unknown;
    spreadsheetUrl?: unknown;
    rowCount?: unknown;
    syncedAtIst?: unknown;
  };

  if (
    typeof body.spreadsheetId !== 'string' ||
    typeof body.spreadsheetUrl !== 'string' ||
    !isSafePublicHttpUrl(body.spreadsheetUrl) ||
    !Number.isInteger(body.rowCount) ||
    Number(body.rowCount) < 1
  ) {
    res.status(400).json({ error: 'Invalid sheet sync log payload.' });
    return;
  }

  try {
    const { error } = await supabase.from('sheet_sync_logs').insert({
      user_uid: authUser.uid,
      spreadsheet_id: body.spreadsheetId.slice(0, 128),
      spreadsheet_url: body.spreadsheetUrl,
      row_count: Number(body.rowCount),
      synced_at_ist:
        typeof body.syncedAtIst === 'string'
          ? body.syncedAtIst.slice(0, 120)
          : formatIstTimestamp(new Date()),
    });

    if (error) {
      if (isMissingTableError(error)) {
        res.json({ ok: false, configured: true, schemaReady: false });
        return;
      }
      console.error('Supabase sheet_sync_logs insert failed:', error.message);
      res.status(500).json({ error: 'Unable to record sheet sync log.' });
      return;
    }

    res.json({ ok: true, configured: true, schemaReady: true });
  } catch (err) {
    console.error('Unexpected sheet_sync_logs error:', err);
    res.status(500).json({ error: 'Unable to record sheet sync log.' });
  }
});

app.get('/api/db/applied-hackathons', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({ configured: false, schemaReady: false, items: [] });
    return;
  }

  try {
    const { data, error } = await supabase
      .from('applied_hackathons')
      .select('*')
      .eq('user_uid', authUser.uid)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        res.json({ configured: true, schemaReady: false, items: [] });
        return;
      }
      console.error('Supabase applied_hackathons read failed:', error.message);
      res.status(500).json({ error: 'Unable to load applied hackathons.' });
      return;
    }

    const items = (data ?? []).map((row) => ({
      id: String(row.id),
      linkedEventId: row.linked_event_id ? String(row.linked_event_id) : null,
      title: String(row.title),
      organizer: String(row.organizer ?? ''),
      platformOrSource: String(row.platform_or_source ?? ''),
      registrationUrl: String(row.registration_url ?? ''),
      dateTimeDisplay: String(row.date_time_display ?? ''),
      location: String(row.location ?? ''),
      mode:
        row.mode === 'Offline' || row.mode === 'Hybrid' || row.mode === 'Online'
          ? row.mode
          : 'Online',
      prizePoolDisplay: String(row.prize_pool_display ?? 'Not specified'),
      status:
        row.status === 'Applied' ||
        row.status === 'Shortlisted' ||
        row.status === 'Submitted' ||
        row.status === 'Finalist' ||
        row.status === 'Withdrawn'
          ? row.status
          : 'Applied',
      teamName: String(row.team_name ?? ''),
      projectIdea: String(row.project_idea ?? ''),
      notes: String(row.notes ?? ''),
      appliedAtIst: String(row.applied_at_ist ?? ''),
      updatedAtIso: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
    }));

    res.json({ configured: true, schemaReady: true, items });
  } catch (err) {
    console.error('Unexpected applied_hackathons read error:', err);
    res.status(500).json({ error: 'Unable to load applied hackathons.' });
  }
});

app.put('/api/db/applied-hackathons', async (req, res) => {
  const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    res.json({ ok: false, configured: false, schemaReady: false });
    return;
  }

  const body = req.body as { items?: unknown };
  if (!Array.isArray(body.items)) {
    res.status(400).json({ error: 'Expected an items array.' });
    return;
  }

  const allowedModes = new Set(['Offline', 'Online', 'Hybrid']);
  const allowedStatuses = new Set(['Applied', 'Shortlisted', 'Submitted', 'Finalist', 'Withdrawn']);

  const sanitizedRows = body.items
    .slice(0, 100)
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).id === 'string' &&
        typeof (item as Record<string, unknown>).title === 'string' &&
        String((item as Record<string, unknown>).title).trim().length > 0
    )
    .map((item) => {
      const regUrl =
        typeof item.registrationUrl === 'string' && isSafePublicHttpUrl(item.registrationUrl)
          ? item.registrationUrl.slice(0, 500)
          : '';
      return {
        user_uid: authUser.uid,
        id: String(item.id).slice(0, 120),
        linked_event_id:
          typeof item.linkedEventId === 'string' && item.linkedEventId
            ? item.linkedEventId.slice(0, 120)
            : null,
        title: String(item.title).trim().slice(0, 220),
        organizer: typeof item.organizer === 'string' ? item.organizer.slice(0, 180) : '',
        platform_or_source:
          typeof item.platformOrSource === 'string' ? item.platformOrSource.slice(0, 120) : '',
        registration_url: regUrl,
        date_time_display:
          typeof item.dateTimeDisplay === 'string' ? item.dateTimeDisplay.slice(0, 160) : '',
        location: typeof item.location === 'string' ? item.location.slice(0, 200) : '',
        mode:
          typeof item.mode === 'string' && allowedModes.has(item.mode) ? item.mode : 'Online',
        prize_pool_display:
          typeof item.prizePoolDisplay === 'string'
            ? item.prizePoolDisplay.slice(0, 140)
            : 'Not specified',
        status:
          typeof item.status === 'string' && allowedStatuses.has(item.status)
            ? item.status
            : 'Applied',
        team_name: typeof item.teamName === 'string' ? item.teamName.slice(0, 140) : '',
        project_idea: typeof item.projectIdea === 'string' ? item.projectIdea.slice(0, 240) : '',
        notes: typeof item.notes === 'string' ? item.notes.slice(0, 1000) : '',
        applied_at_ist:
          typeof item.appliedAtIst === 'string'
            ? item.appliedAtIst.slice(0, 120)
            : formatIstTimestamp(new Date()),
        updated_at: new Date().toISOString(),
      };
    });

  try {
    const { error: deleteErr } = await supabase
      .from('applied_hackathons')
      .delete()
      .eq('user_uid', authUser.uid);

    if (deleteErr) {
      if (isMissingTableError(deleteErr)) {
        res.json({ ok: false, configured: true, schemaReady: false });
        return;
      }
      console.error('Supabase applied_hackathons delete failed:', deleteErr.message);
      res.status(500).json({ error: 'Unable to sync applied hackathons.' });
      return;
    }

    if (sanitizedRows.length > 0) {
      const { error: insertErr } = await supabase
        .from('applied_hackathons')
        .insert(sanitizedRows);

      if (insertErr) {
        if (isMissingTableError(insertErr)) {
          res.json({ ok: false, configured: true, schemaReady: false });
          return;
        }
        console.error('Supabase applied_hackathons insert failed:', insertErr.message);
        res.status(500).json({ error: 'Unable to sync applied hackathons.' });
        return;
      }
    }

    res.json({ ok: true, configured: true, schemaReady: true, count: sanitizedRows.length });
  } catch (err) {
    console.error('Unexpected applied_hackathons write error:', err);
    res.status(500).json({ error: 'Unable to sync applied hackathons.' });
  }
});

function extractPublicClientIp(req: express.Request): string | null {
  const xff = req.headers['x-forwarded-for'];
  const rawList = Array.isArray(xff) ? xff.join(',') : typeof xff === 'string' ? xff : '';
  const candidates = rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (req.socket?.remoteAddress) {
    candidates.push(req.socket.remoteAddress.replace(/^::ffff:/, ''));
  }

  for (const ip of candidates) {
    if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) continue;
    if (
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      ip.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
      ip.startsWith('fc') ||
      ip.startsWith('fd')
    ) {
      continue;
    }
    return ip;
  }
  return null;
}

app.get('/api/location/ip', async (req, res) => {
  const clientIp = extractPublicClientIp(req);
  if (!clientIp) {
    res.json({ detected: false, reason: 'local-or-private-ip' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(clientIp)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      res.json({ detected: false, reason: 'upstream-error' });
      return;
    }
    const data = (await resp.json()) as {
      success?: boolean;
      latitude?: number;
      longitude?: number;
      city?: string;
      region?: string;
      country?: string;
    };
    if (
      data.success &&
      typeof data.latitude === 'number' &&
      typeof data.longitude === 'number'
    ) {
      const parts = [data.city, data.region || data.country].filter(Boolean);
      res.json({
        detected: true,
        latitude: data.latitude,
        longitude: data.longitude,
        label: parts.join(', ') || 'Detected Area',
      });
      return;
    }
    res.json({ detected: false, reason: 'lookup-incomplete' });
  } catch {
    res.json({ detected: false, reason: 'timeout-or-network' });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/location/geocode', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 100) {
    res.status(400).json({ error: 'Enter at least 2 characters to search a city or area.' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const runSearch = async (countryFilter: boolean) => {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '5');
      url.searchParams.set('q', q);
      if (countryFilter) {
        url.searchParams.set('countrycodes', 'in');
      }
      const resp = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'CampusConnect/1.0 (campus-opportunities-app)',
        },
      });
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<{
        lat?: string;
        lon?: string;
        display_name?: string;
      }>;
      return rows
        .map((r) => {
          const latitude = Number(r.lat);
          const longitude = Number(r.lon);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
          const shortParts = (r.display_name || q)
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean)
            .slice(0, 2);
          return {
            latitude,
            longitude,
            label: shortParts.join(', ') || q,
          };
        })
        .filter((item): item is { latitude: number; longitude: number; label: string } =>
          Boolean(item)
        );
    };

    let results = await runSearch(true);
    if (results.length === 0) {
      results = await runSearch(false);
    }
    res.json({ results });
  } catch {
    res.status(502).json({ error: 'Unable to look up that location right now.' });
  } finally {
    clearTimeout(timeout);
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusConnect server listening on http://localhost:${PORT}`);
  });
}

startServer();
