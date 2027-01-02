'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { airing, isFullyWatched, progressLimit } from '../lib/watch.mjs';
import { fanserviceLevel } from '../lib/fanservice.mjs';
import { scheduleDays as groupScheduleDays } from '../lib/schedule-days.mjs';
import AppSplash from './splash';
import styles from './watchlist.module.css';

type Status = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'PAUSED' | 'DROPPED' | 'REPEATING';
type Media = {
  id: number; title: { english?: string; romaji?: string; native?: string };
  episodes: number | null; status: string; format?: string; seasonYear?: number;
  genres?: string[]; tags?: { name: string; isAdult?: boolean }[];
  coverImage?: { large?: string }; nextAiringEpisode?: { episode: number; airingAt: number } | null;
};
type Progress = { progress: number; status: Status; updatedAt: number; score?: number };
type Entry = Progress & { media: Media };
type ScheduledEpisode = { id: number; media: Media; airingAt: number; episode: number };
type Details = Media & { mediaListEntry?: Progress | null };
type MediaPreview = {
  coverImage?: { extraLarge?: string | null } | null;
  genres?: string[] | null;
  averageScore?: number | null;
  description?: string | null;
};
type AiringFilter = 'all' | 'RELEASING' | 'FINISHED';
const airingFilters: { value: AiringFilter; label: string; icon: keyof typeof icons }[] = [
  { value: 'all', label: 'Any status', icon: 'status' },
  { value: 'RELEASING', label: 'Airing now', icon: 'watching' },
  { value: 'FINISHED', label: 'Finished airing', icon: 'completed' },
];
type Fanservice = 'unknown' | 'flagged' | 'low';
type Recommendation = { media: Media & { genres?: string[] }; because: Media['title'] | null; fanservice: Fanservice };
type RecommendationResult = { hasSeeds: boolean; items: Recommendation[] };
const fanserviceLabels: Record<Fanservice, string> = {
  unknown: 'Fanservice unknown', flagged: 'AniList flags sexual content', low: 'Low fanservice',
};
type Session = { demo: boolean; configured: boolean; signedIn: boolean; privateMode: boolean;
  syncPreferences: boolean; name?: string; viewerId?: number };
type Preferences = { skipped: number[]; lowFanservice: number[] };
type PreferenceChange = { action: 'restoreAll' } |
  { action: 'set'; kind: keyof Preferences; id: number; enabled: boolean };
const preferencesPath = '/api/recommendation-preferences';
const lowFanserviceKey = 'watchlist-low-fanservice';
const skippedKey = (viewerId?: number) => 'watchlist-skipped-' + viewerId;
const icons = {
  compact: 'M4 5h5v5H4zM12 6h8M12 9h6M4 14h5v5H4zM12 15h8M12 18h6',
  scheduleList: 'M4 5h4v4H4zM11 7h9M4 15h4v4H4zM11 17h9',
  grid: 'M4 4h7v7H4zM14 4h6v7h-6zM4 14h7v6H4zM14 14h6v6h-6z',
  all: 'M4 6h16M4 12h16M4 18h16',
  status: 'M4 7h16M7 12h10m-7 5h4',
  sparkle: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z',
  shield: 'M12 3l7 3v5c0 4-3 7-7 10-4-3-7-6-7-10V6l7-3Zm-3 9 2 2 4-4',
  add: 'M12 5v14M5 12h14',
  calendar: 'M7 3v4m10-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z',
  arrowUp: 'M12 20V4m-7 7 7-7 7 7',
  restore: 'M5 4v6h6M5 10a8 8 0 1 1 0 6',
  watching: 'm8 5 12 7-12 7V5Z',
  planning: 'M6 4h12v17l-6-4-6 4V4Z',
  completed: 'm5 12 4 4L19 6',
  paused: 'M9 5v14M15 5v14',
  dropped: 'm6 6 12 12M18 6 6 18',
  refresh: 'M20 4v6h-6M20 10a8 8 0 1 0-.4 5',
  signOut: 'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M10 12h10m-4-4 4 4-4 4',
  disconnect: 'm15 10 3-3a2.8 2.8 0 0 0-4-4l-3 3m-2 8-3 3a2.8 2.8 0 0 0 4 4l3-3M3 3l18 18',
};
const groups: { label: string; values: Status[]; icon: keyof typeof icons }[] = [
  { label: 'Watching', values: ['CURRENT', 'REPEATING'], icon: 'watching' },
  { label: 'Plan to Watch', values: ['PLANNING'], icon: 'planning' },
  { label: 'Completed', values: ['COMPLETED'], icon: 'completed' },
  { label: 'On Hold', values: ['PAUSED'], icon: 'paused' },
  { label: 'Dropped', values: ['DROPPED'], icon: 'dropped' },
];

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>;
}

function ControlLabel({ icon, children }: { icon: keyof typeof icons; children: string }) {
  return <><Icon name={icon} /><span className={styles.compactLabel}>{children}</span></>;
}

function displayStatus(entry: Entry): Status {
  return isFullyWatched(entry.media, entry.progress) ? 'COMPLETED' : entry.status;
}

const titleName = (title: Media['title']) => title.english ?? title.romaji ?? title.native ?? 'Untitled';
const displayName = (media: Media) => titleName(media.title);

const episodeCount = (media: Media) => media.episodes != null && media.episodes > 0
  ? media.episodes + (media.episodes === 1 ? ' episode' : ' episodes')
  : 'Episode count unknown';

async function api<T>(path: string, input?: object): Promise<T> {
  const response = await fetch(path, input ? { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input) } : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'The request failed.');
  return data as T;
}
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';

function storedPreferenceIds(key: string): number[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(value)) return value.filter(id => Number.isInteger(id) && id > 0 && id <= 2147483647);
  } catch {}
  return [];
}

function Cover({ media }: { media: Media }) {
  const cover = media.coverImage?.large;
  return cover ? <img className={styles.cover} src={cover} alt="" loading="lazy" />
    : <span className={styles.cover} aria-hidden="true">{displayName(media).slice(0, 1)}</span>;
}

function PosterButton({ media, onPreview }: { media: Media; onPreview: (media: Media) => void }) {
  return <button type="button" className={styles.posterButton} aria-haspopup="dialog"
    aria-label={'Preview ' + displayName(media)} onClick={() => onPreview(media)}>
    <Cover media={media} />
  </button>;
}

function FanserviceInfo({ media, markedLow, disabled, onChange }: {
  media: Media; markedLow: boolean; disabled: boolean; onChange: () => void;
}) {
  const level = fanserviceLevel(media, markedLow) as Fanservice;
  return <div className={styles.fanserviceRow}>
    <span className={level === 'flagged' ? styles.fanserviceFlag : styles.muted}>{fanserviceLabels[level]}</span>
    {level !== 'flagged' && <button type="button" className={styles.markLow} disabled={disabled}
      aria-pressed={markedLow} title={markedLow ? 'Unmark low fanservice' : 'Mark low fanservice'}
      aria-label={(markedLow ? 'Unmark low fanservice for ' : 'Mark low fanservice for ') + displayName(media)}
      onClick={onChange}><Icon name="shield" />{markedLow ? 'Unmark low' : 'Mark low'}</button>}
  </div>;
}

function descriptionText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html.replace(/<br\s*\/?>|<\/p>/gi, '\n');
  return (template.content.textContent ?? '').trim().replace(/\n\s*\n/g, '\n\n');
}

function PosterPreview({ media, onClose }: { media: Media; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const progressInput = useRef<HTMLInputElement>(null);
  const [details, setDetails] = useState<MediaPreview | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    let active = true;
    api<MediaPreview>('/api/media?id=' + media.id).then(result => {
      if (active) setDetails({ ...result, description: descriptionText(result.description ?? '') });
    }).catch(failure => {
      if (active) setError(errorText(failure));
    });
    return () => { active = false; };
  }, [media]);

  const synopsis = details?.description ?? '';
  const isLong = synopsis.length > 320;
  const preview = isLong ? synopsis.slice(0, 320).replace(/\s+\S*$/, '') + '…' : synopsis;
  const poster = details?.coverImage?.extraLarge ?? media.coverImage?.large;
  return <dialog ref={dialog} className={`${styles.dialog} ${styles.previewDialog}`}
    aria-labelledby="poster-preview-title" onClose={onClose}>
      <div className={styles.dialogHeading}>
        <h2 id="poster-preview-title">{displayName(media)}</h2>
        <button type="button" className={styles.secondary} aria-label="Close preview" autoFocus
          onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <div className={styles.previewLayout}>
        {poster && <img className={styles.enlargedPoster} src={poster} alt={'Poster for ' + displayName(media)} />}
        <div className={styles.previewInfo}>
          {error ? <p role="alert">{error}</p> : !details ? <p role="status">Loading anime details…</p> : <>
            {details.averageScore != null && <p><strong>AniList score</strong> {details.averageScore}/100</p>}
            {!!details.genres?.length && <p><strong>Genres</strong> {details.genres.join(', ')}</p>}
            <h3>Synopsis</h3>
            <p id="poster-synopsis" className={styles.synopsis}>{(expanded ? synopsis : preview) || 'No synopsis on AniList yet.'}</p>
            {isLong && <button type="button" className={styles.secondary} aria-expanded={expanded}
              aria-controls="poster-synopsis" onClick={() => setExpanded(value => !value)}>
              {expanded ? 'Read less' : 'Read more'}
            </button>}
          </>}
        </div>
      </div>
  </dialog>;
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === 'dark'); }, []);

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.themeMotion = 'on';
    document.documentElement.dataset.theme = next;
    setDark(next === 'dark');
    try { localStorage.setItem('watchlist-theme', next); } catch {}
  }

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" className={styles.themeToggle} aria-label={label} title={label} onClick={toggleTheme}>
      <span key={label} aria-hidden="true">{dark ? '\u2600\uFE0E' : '\u263D\uFE0E'}</span>
    </button>
  );
}

export default function Watchlist() {
  const [session, setSession] = useState<Session | null>(null);
  const [emailConfirmation, setEmailConfirmation] = useState(false);
  const [useEmailLink, setUseEmailLink] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [booting, setBooting] = useState(true);
  const [filter, setFilter] = useState('All');
  const [listSearch, setListSearch] = useState('');
  const [listSort, setListSort] = useState('recent');
  const [compact, setCompact] = useState(false);
  useEffect(() => { try { setCompact(localStorage.getItem("watchlist-compact") === "true"); } catch {} }, []);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [recommendationFiltersOpen, setRecommendationFiltersOpen] = useState(false);
  const [listGenre, setListGenre] = useState('');
  const [listFanservice, setListFanservice] = useState('all');
  const [recommendationFanservice, setRecommendationFanservice] = useState('all');
  const navigationAnchor = useRef<HTMLDivElement>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [view, setView] = useState<'watchlist' | 'recommendations' | 'schedule'>('watchlist');
  const [scheduled, setScheduled] = useState<ScheduledEpisode[] | null>(null);
  const [scheduleStart, setScheduleStart] = useState(() => Date.now());
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [trackedOnly, setTrackedOnly] = useState(false);
  const [scheduleGrid, setScheduleGrid] = useState(false);
  useEffect(() => {
    try { setScheduleGrid(localStorage.getItem("watchlist-schedule-grid") === "true"); } catch {}
  }, []);
  function toggleScheduleGrid() {
    const next = !scheduleGrid;
    setScheduleGrid(next);
    try { localStorage.setItem("watchlist-schedule-grid", String(next)); } catch {}
  }
  const [scheduleFanservice, setScheduleFanservice] = useState('all');
  const [recommendations, setRecommendations] = useState<RecommendationResult | null>(null);
  const recommendationRequest = useRef(0);
  const skippedRequest = useRef(0);
  const [skippedRecommendations, setSkippedRecommendations] = useState<RecommendationResult | null>(null);
  const [loadingSkipped, setLoadingSkipped] = useState(false);
  const [skippedError, setSkippedError] = useState('');
  const [recommendationVersion, setRecommendationVersion] = useState(0);
  const [recommendationLimit, setRecommendationLimit] = useState(12);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const [recommendationError, setRecommendationError] = useState('');
  const [loadingRecommendations, setLoadingRecommendations] = useState(false);
  const [airingFilter, setAiringFilter] = useState<AiringFilter>('all');
  const [genreFilter, setGenreFilter] = useState('');
  const [lowTitles, setLowTitles] = useState<number[]>([]);
  const [skippedTitles, setSkippedTitles] = useState<number[]>([]);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [syncingPreferences, setSyncingPreferences] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const preferenceRequest = useRef(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [notice, setNotice] = useState('');
  const [editError, setEditError] = useState('');
  const [error, setError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [matches, setMatches] = useState<Media[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Details | null>(null);
  const [preview, setPreview] = useState<Media | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [draft, setDraft] = useState('0');
  const [rating, setRating] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const dialog = useRef<HTMLDialogElement>(null);
  const progressInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const panelId = view === 'watchlist' && filtersOpen ? 'watchlist-filters'
      : view === 'recommendations' && recommendationFiltersOpen ? 'recommendation-filters' : null;
    if (!panelId) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(panelId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, filtersOpen, recommendationFiltersOpen]);

  useEffect(() => {
    if (!session?.name) { setShowBackToTop(false); return; }
    const update = () => setShowBackToTop(window.scrollY > 480);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [view, session?.name]);

  function backToTop() {
    navigationAnchor.current?.nextElementSibling?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'instant' : 'smooth' });
  }

  function navigateView(next: 'watchlist' | 'recommendations' | 'schedule') {
    if (navigationAnchor.current && navigationAnchor.current.getBoundingClientRect().top < 0) {
      navigationAnchor.current.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
    setView(next);
  }

  async function loadList() {
    setLoading(true);
    setError('');
    try {
      setEntries(await api<Entry[]>('/api/watchlist'));
      setRecommendations(null);
    }
    catch (failure) { setError(errorText(failure)); }
    finally { setLoading(false); }
  }

  async function loadRecommendations(skippedOnly = false) {
    const counter = skippedOnly ? skippedRequest : recommendationRequest;
    const request = ++counter.current;
    setRecommendationLimit(12);
    if (skippedOnly) { setLoadingSkipped(true); setSkippedError(''); }
    else { setLoadingRecommendations(true); setRecommendationError(''); }
    try {
      const result = await api<RecommendationResult>('/api/recommendations', { skipped: skippedTitles, showSkipped: skippedOnly });
      if (request === counter.current) {
        if (skippedOnly) setSkippedRecommendations(result);
        else setRecommendations(result);
      }
    } catch (failure) {
      if (request === counter.current) {
        if (skippedOnly) setSkippedError(errorText(failure));
        else setRecommendationError(errorText(failure));
      }
    } finally {
      if (request === counter.current) {
        if (skippedOnly) setLoadingSkipped(false);
        else setLoadingRecommendations(false);
      }
    }
  }

  async function loadSchedule() {
    setScheduleStart(Date.now());
    setLoadingSchedule(true);
    setScheduleError('');
    try { setScheduled(await api<ScheduledEpisode[]>('/api/schedule')); }
    catch (failure) { setScheduleError(errorText(failure)); }
    finally { setLoadingSchedule(false); }
  }

  function applyPreferences(prefs: Preferences) {
    setSkippedTitles(prefs.skipped);
    setLowTitles(prefs.lowFanservice);
  }

  async function syncPreferences(change?: PreferenceChange) {
    if (!session?.syncPreferences || preferenceRequest.current) return false;
    preferenceRequest.current = true;
    setSyncingPreferences(true);
    setPreferencesError('');
    try {
      const migrationKey = 'watchlist-preferences-imported-' + session.viewerId;
      let imported = false;
      try { imported = localStorage.getItem(migrationKey) === '1'; } catch {}
      if (!change && !imported) {
        const skipped = storedPreferenceIds(skippedKey(session.viewerId));
        const lowFanservice = storedPreferenceIds(lowFanserviceKey);
        const legacy = skipped.length || lowFanservice.length
          ? { action: 'import', skipped, lowFanservice } : undefined;
        applyPreferences(await api<Preferences>(preferencesPath, legacy));
        try { localStorage.setItem(migrationKey, '1'); } catch {}
      } else {
        applyPreferences(await api<Preferences>(preferencesPath, change));
      }
      setPreferencesLoaded(true);
      return true;
    } catch (failure) {
      setPreferencesError(errorText(failure));
      return false;
    } finally {
      preferenceRequest.current = false;
      setSyncingPreferences(false);
    }
  }

  async function changePreferences(change: PreferenceChange) {
    if (session?.syncPreferences) return syncPreferences(change);
    const kind = change.action === 'restoreAll' ? 'skipped' : change.kind;
    const current = kind === 'skipped' ? skippedTitles : lowTitles;
    const next = change.action === 'restoreAll' ? [] :
      change.enabled ? [...current, change.id] : current.filter(id => id !== change.id);
    if (kind === 'skipped') setSkippedTitles(next); else setLowTitles(next);
    try {
      localStorage.setItem(kind === 'skipped' ? skippedKey(session?.viewerId) : lowFanserviceKey, JSON.stringify(next));
    } catch {}
    return true;
  }

  useEffect(() => {
    if (session?.syncPreferences) void syncPreferences();
  }, [session]);

  // Skipping changes visible cards without fetching a new set of picks.
  useEffect(() => {
    if (view === 'recommendations' && preferencesLoaded) void loadRecommendations();
    return () => { recommendationRequest.current++; };
  }, [view, preferencesLoaded, recommendationVersion]);

  // The skipped-picks view has its own request and does not replace the current picks.
  useEffect(() => {
    if (view === 'recommendations' && preferencesLoaded && showSkipped) void loadRecommendations(true);
    return () => { skippedRequest.current++; };
  }, [view, preferencesLoaded, showSkipped, recommendationVersion]);

  async function toggleSkip(media: Media) {
    const enabled = !skippedTitles.includes(media.id);
    if (await changePreferences({ action: 'set', kind: 'skipped', id: media.id, enabled })) {
      if (!enabled) restoreCachedPicks([media.id]);
      setNotice((enabled ? 'Skipped ' : 'Restored ') + displayName(media) + '.');
    }
  }

  function toggleLow(media: Media) {
    void changePreferences({ action: 'set', kind: 'lowFanservice', id: media.id, enabled: !lowTitles.includes(media.id) });
  }

  function restoreCachedPicks(ids: number[]) {
    const restored = skippedRecommendations?.items.filter(item => ids.includes(item.media.id)) ?? [];
    if (!restored.length) return;
    setRecommendations(previous => {
      if (!previous) return previous;
      const existing = new Set(previous.items.map(item => item.media.id));
      return { ...previous, items: [...previous.items, ...restored.filter(item => !existing.has(item.media.id))] };
    });
  }

  async function restoreSkipped() {
    if (await changePreferences({ action: 'restoreAll' })) {
      restoreCachedPicks(skippedTitles);
      setShowSkipped(false);
      setNotice('Restored all skipped picks.');
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get('auth');
    setEmailConfirmation(params.get('email') === 'confirm');
    if (params.get('email') === 'failed') setNotice('This link could not be used. Request a new sign-in link.');
    if (auth) {
      setNotice(auth === 'cancelled' ? 'AniList authorization was cancelled.' : 'Could not connect to AniList. Check the callback URL and try again.');
    }
    if (auth || params.get('email') === 'failed') window.history.replaceState(null, '', '/');
    api<Session>('/api/session').then(async account => {
      setSession(account);
      if (!account.syncPreferences && account.viewerId != null) {
        applyPreferences({
          skipped: storedPreferenceIds(skippedKey(account.viewerId)),
          lowFanservice: storedPreferenceIds(lowFanserviceKey),
        });
        setPreferencesLoaded(true);
      }
      if (account.name) await loadList(); else setLoading(false);
    }).catch(failure => { setError(errorText(failure)); setLoading(false); })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (selected && !dialog.current?.open) {
      dialog.current?.showModal();
      progressInput.current?.focus();
      progressInput.current?.select();
    }
    if (!selected && dialog.current?.open) dialog.current.close();
  }, [selected]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = fields.get('email');
    setSigningIn(true);
    setNotice('');
    try {
      if (useEmailLink) {
        await api('/oauth/email/start', { email });
        setNotice('If this email can access the tracker, a sign-in link will arrive shortly.');
      } else {
        await api('/oauth/password', { email, password: fields.get('password') });
        window.location.assign('/');
      }
    } catch (failure) { setNotice(errorText(failure)); }
    finally { setSigningIn(false); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = String(new FormData(event.currentTarget).get('title')).trim();
    setSearching(true);
    setMatches(null);
    setNotice('');
    try { setMatches(await api<Media[]>('/api/search?q=' + encodeURIComponent(term))); }
    catch (failure) { setNotice(errorText(failure)); }
    finally { setSearching(false); }
  }

  async function openEntry(media: Media) {
    setEditing(true);
    setEditError('');
    setNotice('');
    try {
      const item: Details = session?.name ? await api<Details>('/api/entry?id=' + media.id) : media;
      const aired = item.status === 'FINISHED' ? item.episodes : progressLimit(item);
      const defaultProgress = aired != null && Number.isFinite(aired) ? aired : 0;
      setDraft(String(item.mediaListEntry?.progress ?? defaultProgress));
      setRating(item.mediaListEntry?.score ? String(item.mediaListEntry.score) : '');
      setStatus(item.mediaListEntry?.status ?? '');
      setSelected(item);
    } catch (failure) { setNotice(errorText(failure)); }
    finally { setEditing(false); }
  }

  async function save(id: number, input: { action: 'save' | 'increment' } & Record<string, unknown>) {
    setSaving(id);
    setNotice('');
    setEditError('');
    try {
      const entry = await api<Entry>('/api/entry', { id, ...input });
      setEntries(previous => [entry, ...previous.filter(item => item.media.id !== entry.media.id)]);
      setSelected(null);
      setNotice(entry.status === 'COMPLETED' && isFullyWatched(entry.media, entry.progress)
        ? displayName(entry.media) + ' is in Completed.'
        : 'Saved ' + displayName(entry.media) + (session?.demo ? ' in this demo.' : ' to AniList.'));
    } catch (failure) {
      if (input.action === 'save') setEditError(errorText(failure));
      else setNotice(errorText(failure));
    } finally { setSaving(null); }
  }

  function editProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const entry = selected.mediaListEntry;
    const score = Number(rating);
    const previousScore = entry?.score ?? 0;
    void save(selected.id, { action: 'save', progress: Number(draft),
      expectedProgress: entry?.progress ?? null, expectedStatus: entry?.status ?? null,
      ...(score !== previousScore ? { score, expectedScore: previousScore } : {}),
      ...(status && status !== entry?.status ? { status } : {}) });
  }

  const selectedLimit = selected ? progressLimit(selected) : null;
  const selectedProgress = selected?.mediaListEntry?.progress ?? 0;
  const selectedMaximum = Math.max(selectedProgress, selectedLimit ?? 0);
  const listGenres = [...new Set(entries.flatMap(entry => entry.media.genres ?? []))].sort((a, b) => a.localeCompare(b));
  const matchesList = (entry: Entry) => {
    const query = listSearch.trim().toLocaleLowerCase();
    const level = fanserviceLevel(entry.media, lowTitles.includes(entry.media.id));
    return (!query || Object.values(entry.media.title).some(title => title?.toLocaleLowerCase().includes(query))) &&
      (!listGenre || entry.media.genres?.includes(listGenre)) && (listFanservice === 'all' || listFanservice === level);
  };
  const filteredEntries = entries.filter(matchesList);
  const activeFilters = Number(!!listSearch.trim()) + Number(!!listGenre) + Number(listFanservice !== 'all');
  const tracked = new Set(entries.map(entry => entry.media.id));
  const skipped = new Set(skippedTitles);
  const displayedRecommendations = showSkipped ? skippedRecommendations : recommendations;
  const newRecommendations = displayedRecommendations?.items.filter(({ media }) => !tracked.has(media.id)) ?? [];
  const genreOptions = [...new Set([
    ...newRecommendations.filter(({ media }) => !skipped.has(media.id)).flatMap(({ media }) => media.genres ?? []),
    ...(genreFilter ? [genreFilter] : []),
  ])].sort((a, b) => a.localeCompare(b));
  const visibleRecommendations = newRecommendations.filter(({ media, fanservice }) =>
    showSkipped ? skipped.has(media.id) :
      !skipped.has(media.id) && (airingFilter === 'all' || media.status === airingFilter) &&
      (!genreFilter || media.genres?.includes(genreFilter)) &&
      (recommendationFanservice === 'all' || recommendationFanservice ===
        (fanservice === 'flagged' ? 'flagged' : lowTitles.includes(media.id) ? 'low' : 'unknown')));
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || view !== 'recommendations' || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(records => {
      if (records.some(record => record.isIntersecting)) setRecommendationLimit(n => n + 12);
    }, { rootMargin: '500px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [view, recommendationLimit, visibleRecommendations.length, loadingRecommendations]);
  const filteredSchedule = (scheduled ?? []).filter(item =>
    (!trackedOnly || tracked.has(item.media.id)) &&
    (scheduleFanservice === 'all' || scheduleFanservice === fanserviceLevel(item.media, lowTitles.includes(item.media.id))));
  const scheduleDays = groupScheduleDays(filteredSchedule, scheduleStart) as {
    key: string; date: number; episodes: ScheduledEpisode[];
  }[];
  const selectedDay = scheduleDays.find(day => day.key === scheduleDate) ?? scheduleDays[0];

  if (booting) return <AppSplash />;

  return <>
    <header className={styles.header}><div className={styles.wrap}>
      <a href="/" className={styles.brand}><span className={styles.brandMark} aria-hidden="true" /> Anime Tracker</a>
      <div className={styles.account}>
        <ThemeToggle />
        {session?.name && <span className={styles.accountName}>{session.name}</span>}
        {session?.privateMode && session.signedIn && <form method="post" action="/oauth/sign-out">
          <button className={`${styles.secondary} ${styles.accountAction}`} title="Sign out of Anime Tracker" aria-label="Sign out of Anime Tracker">
            <Icon name="signOut" /><span className={styles.compactLabel}>Sign out</span>
          </button>
        </form>}
        {session?.signedIn && !session.demo && (session.name
          ? <form method="post" action="/oauth/disconnect">
            <button className={`${styles.secondary} ${styles.accountAction}`} title="Disconnect AniList" aria-label="Disconnect AniList">
              <Icon name="disconnect" /><span className={styles.compactLabel}>Disconnect</span>
            </button>
          </form>
          : session.configured && <form method="post" action="/oauth/start"><button className={styles.primary}>Connect AniList</button></form>)}
      </div>
    </div></header>
    <main className={styles.wrap}>
      <div className={styles.heading}><div><h1>My Watchlist</h1>
        {session?.demo && <p>Demo data resets when the server restarts.</p>}</div>
        {session?.signedIn && !searchOpen && <button className={styles.primary} aria-expanded={searchOpen} onClick={() => setSearchOpen(true)}>
          + Add anime
        </button>}
      </div>
      {session?.name && <><div ref={navigationAnchor} className={styles.navigationAnchor} /><nav className={styles.views} aria-label="Anime Tracker views">
        <button className={styles.secondary} title="Watchlist" aria-pressed={view === 'watchlist'}
          onClick={() => navigateView('watchlist')}><ControlLabel icon="all">Watchlist</ControlLabel></button>
        <button className={styles.secondary} title="For You" aria-pressed={view === 'recommendations'} onClick={() => {
          navigateView('recommendations');
        }}><ControlLabel icon="sparkle">For You</ControlLabel></button>
        <button className={styles.secondary} title="Schedule" aria-pressed={view === 'schedule'} onClick={() => {
          navigateView('schedule');
          if (view !== 'schedule' && !loadingSchedule) void loadSchedule();
        }}><ControlLabel icon="calendar">Schedule</ControlLabel></button>
        {view === "watchlist" && <button type="button" className={styles.compactToggle + " " + styles.secondary} aria-pressed={compact} title="Compact view" onClick={() => { const next = !compact; setCompact(next); try { localStorage.setItem("watchlist-compact", String(next)); } catch {} }}><ControlLabel icon="compact">Compact view</ControlLabel></button>}
        {view !== "schedule" && <button type="button" className={styles.navFilter + " " + styles.secondary} aria-expanded={view === "watchlist" ? filtersOpen : recommendationFiltersOpen} aria-controls={view === "watchlist" ? "watchlist-filters" : "recommendation-filters"} onClick={() => view === "watchlist" ? setFiltersOpen(v => !v) : setRecommendationFiltersOpen(v => !v)}><ControlLabel icon="status">Filters</ControlLabel></button>}
      </nav></>}
      {searchOpen && <section className={styles.search} aria-label="Add anime">
        <form onSubmit={search}><label htmlFor="title">Anime title</label><div className={styles.row}>
          <input id="title" name="title" type="search" minLength={2} maxLength={120} required autoFocus placeholder="Search AniList" />
          <button className={styles.primary} disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
          <button type="button" className={styles.secondary} aria-expanded={searchOpen}
            onClick={() => { setSearchOpen(false); setMatches(null); }}>Close search</button>
        </div></form>
        {matches?.length === 0 && <p className={styles.muted}>No matching titles found.</p>}
        {matches?.map(media => <div key={media.id} className={styles.result}>
          <PosterButton media={media} onPreview={setPreview} />
          <button type="button" className={styles.resultTitle} onClick={() => void openEntry(media)} disabled={editing}>
            <strong>{displayName(media)}</strong>
            <small>{[media.seasonYear, media.format, episodeCount(media)].filter(Boolean).join(' · ')}</small>
          </button>
        </div>)}
      </section>}
      <p className={styles.notice} role="status">{notice}</p>
      {preferencesError && <div role="alert" className={styles.preferenceError}>
        <p>{preferencesError}</p>
        <button type="button" className={styles.secondary} disabled={syncingPreferences}
          onClick={() => void syncPreferences()}>Retry preferences</button>
      </div>}
      {loading ? <p className={styles.muted} role="status">Loading your watchlist…</p> : error
        ? <div className={styles.empty}><p role="alert">{error}</p><button className={styles.secondary} onClick={() => session ? void loadList() : window.location.reload()}>Try again</button></div>
        : emailConfirmation && session?.privateMode ? <div className={styles.empty}>
          <h2>Confirm your sign-in</h2>
          <form method="post" action="/oauth/email/confirm"><button className={styles.primary}>Continue</button></form>
        </div>
        : session?.privateMode && !session.signedIn ? <div className={styles.empty}>
          <h2>Sign in to Anime Tracker</h2>
          <form method="post" onSubmit={signIn} className={styles.edit}>
            <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
            {!useEmailLink && <label>Password<input name="password" type="password"
              autoComplete="current-password" required maxLength={4096} /></label>}
            <button className={styles.primary} disabled={signingIn}>
              {useEmailLink ? (signingIn ? 'Sending…' : 'Send sign-in link') : (signingIn ? 'Signing in…' : 'Sign in')}
            </button>
            <button type="button" className={styles.secondary} disabled={signingIn}
              onClick={() => { setUseEmailLink(value => !value); setNotice(''); }}>
              {useEmailLink ? 'Use password instead' : 'Use an email link instead'}
            </button>
          </form>
        </div>
        : !session?.name ? <div className={styles.empty}><h2>Connect your AniList account</h2>
          <p>{session?.configured ? 'Sign in to see your saved titles and episode progress.' : 'Set your AniList client credentials to enable sign-in.'}</p></div>
        : view === 'schedule' ? <section className={styles.section} aria-labelledby="schedule-title">
          <h2 id="schedule-title">Airing schedule</h2>
          <p className={styles.muted}>Next 7 days · Your local time</p>
          <div className={styles.scheduleControls}>
            <button type="button" className={styles.filterChip} aria-label="My watchlist" aria-pressed={trackedOnly}
              onClick={() => setTrackedOnly(value => !value)}>
              <Icon name="all" /> My watchlist
            </button>
            <button type="button" className={styles.filterChip} disabled={loadingSchedule}
              onClick={() => void loadSchedule()}><Icon name="refresh" /> Refresh</button>
            <button type="button" className={styles.filterChip + " " + styles.layoutToggle} aria-label={scheduleGrid ? 'Switch to list view' : 'Switch to grid view'}
              onClick={toggleScheduleGrid}>
              <Icon name={scheduleGrid ? 'scheduleList' : 'grid'} /> {scheduleGrid ? 'List view' : 'Grid view'}
            </button>
          </div>
          <div className={styles.pillGroup} role="group" aria-label="Schedule fanservice">
            <span>Fanservice</span><div className={styles.pills}>
              {[['all','Any'],['low','Low'],['flagged','Flagged'],['unknown','Unknown']].map(([value,label]) =>
                <button type="button" key={value} className={styles.filterChip} aria-pressed={scheduleFanservice === value}
                  onClick={() => setScheduleFanservice(value)}>{label}</button>)}
            </div>
          </div>
          {loadingSchedule ? <p role="status">Loading the airing schedule.</p>
            : scheduleError ? <p role="alert">{scheduleError}</p>
            : !selectedDay ? <p>{scheduleFanservice !== 'all' ? 'No episodes match these filters.' : trackedOnly
              ? 'No episodes from your watchlist are scheduled in the next 7 days.'
              : 'No upcoming episodes listed for the next 7 days.'}</p>
            : <>
              <div className={styles.scheduleDates} role="group" aria-label="Schedule dates">
                {scheduleDays.map(day => <button type="button" key={day.key}
                  className={styles.scheduleDate} aria-pressed={selectedDay.key === day.key}
                  onClick={() => setScheduleDate(day.key)}>
                  <strong>{new Date(day.date).toLocaleDateString(undefined, { weekday: 'short' })}</strong>
                  <span>{new Date(day.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                </button>)}
              </div>
              <section className={styles.scheduleDay} aria-label={new Date(selectedDay.date).toLocaleDateString(undefined, { dateStyle: 'full' })}>
                <p className={styles.scheduleDayHeading}>
                  {new Date(selectedDay.date).toLocaleDateString(undefined, { dateStyle: 'full' })}
                  <span className={styles.count}>{selectedDay.episodes.length} {selectedDay.episodes.length === 1 ? 'episode' : 'episodes'}</span>
                </p>
                {!selectedDay.episodes.length && <p className={styles.muted}>No episodes scheduled for this day.</p>}
              <ul className={scheduleGrid ? styles.scheduleGrid : styles.cards}>{selectedDay.episodes.map(({ id, media, episode, airingAt }) => <li key={id} className={scheduleGrid ? styles.scheduleTile : styles.card}>
                <PosterButton media={media} onPreview={setPreview} />
                <div className={styles.cardInfo}>
                  <h4>{displayName(media)}</h4>
                  <p className={styles.scheduleMeta}>Episode {episode} · <time dateTime={new Date(airingAt * 1000).toISOString()}>
                    {new Date(airingAt * 1000).toLocaleTimeString(undefined, { timeStyle: 'short' })}
                  </time>{tracked.has(media.id) && ' · On your watchlist'}</p>
                  <FanserviceInfo media={media} markedLow={lowTitles.includes(media.id)} disabled={syncingPreferences}
                    onChange={() => toggleLow(media)} />
                </div>
                {!tracked.has(media.id) && <div className={styles.actions}>
                  <button type="button" className={styles.secondary} title="Add to list"
                    aria-label={'Add ' + displayName(media)} disabled={editing || saving !== null}
                    onClick={() => void openEntry(media)}><ControlLabel icon="add">Add to list</ControlLabel></button>
                </div>}
              </li>)}</ul>
              </section>
            </>}
        </section>
        : view === 'recommendations' ? <section className={styles.section} aria-labelledby="for-you-title">
          <div id="recommendation-filters" className={styles.recommendationFilters + " " + styles.filterPanel} hidden={!recommendationFiltersOpen}>
            {!showSkipped && <div className={styles.pillGroup} role="group" aria-label="Airing status"><span>Airing status</span><div className={styles.pills}>
              {airingFilters.map(({ value, label, icon }) => <button key={value} type="button" className={styles.filterChip}
                title={label} aria-pressed={airingFilter === value} onClick={() => setAiringFilter(value)}>
                <ControlLabel icon={icon}>{label}</ControlLabel>
              </button>)}
            </div></div>}
{!showSkipped && <><div className={styles.pillGroup} role="group" aria-label="Fanservice"><span>Fanservice</span><div className={styles.pills}>{[['all','Any'],['low','Low'],['flagged','Flagged'],['unknown','Unknown']].map(([value,label]) => <button type="button" key={value} className={styles.filterChip} aria-pressed={recommendationFanservice === value} onClick={() => setRecommendationFanservice(value)}>{label}</button>)}</div></div>
<div className={styles.pillGroup} role="group" aria-label="Genre"><span>Genre</span><div className={styles.pills}>{[['','All genres'], ...genreOptions.map(g => [g,g])].map(([value,label]) => <button type="button" key={value} className={styles.filterChip} aria-pressed={genreFilter === value} onClick={() => setGenreFilter(value)}>{label}</button>)}</div></div>
</>}
          </div>
          <h2 id="for-you-title">For You</h2>
          <div className={styles.pickActions}>
            {(skippedTitles.length > 0 || showSkipped) && <button type="button" className={styles.filterChip}
              aria-pressed={showSkipped} onClick={() => setShowSkipped(value => !value)}>
              <ControlLabel icon="restore">Skipped picks</ControlLabel>
            </button>}
            {showSkipped && skippedTitles.length > 0 && <button type="button" className={styles.filterChip}
              disabled={syncingPreferences} onClick={() => void restoreSkipped()}>Restore all</button>}
            <button type="button" className={styles.secondary} disabled={loadingRecommendations || (showSkipped && loadingSkipped) || syncingPreferences}
              onClick={async () => { await syncPreferences(); setRecommendationVersion(value => value + 1); }}>
              <ControlLabel icon="refresh">Refresh picks</ControlLabel>
            </button>
          </div>
          {(showSkipped ? loadingSkipped : loadingRecommendations) ? <p role="status">Finding recommendations…</p>
            : (showSkipped ? skippedError : recommendationError) ? <p role="alert">{showSkipped ? skippedError : recommendationError}</p>
            : !preferencesLoaded ? syncingPreferences && <p role="status">Loading recommendation preferences.</p>
            : !visibleRecommendations.length ? <p>{showSkipped ? 'No skipped picks to display.' : airingFilter !== 'all' || genreFilter || recommendationFanservice !== 'all'
              ? 'No picks match these filters.' : 'No new picks yet. Try again after updating your watchlist.'}</p>
            : <>
              <ul className={styles.recommendationGrid}>{visibleRecommendations.slice(0, recommendationLimit).map(({ media, because, fanservice }) => {
                const markedLow = lowTitles.includes(media.id);
                return <li className={styles.recommendationTile} key={media.id}>
                  <div className={styles.tilePoster}><PosterButton media={media} onPreview={setPreview} /></div>
                  <div className={styles.tileInfo}>
                    <h3 className={styles.clampedTitle}><button type="button" onClick={() => setPreview(media)}
                      title={displayName(media)}>{displayName(media)}</button></h3>
                    <p>{episodeCount(media)} · {media.status === 'RELEASING' ? 'Airing now' : 'Finished airing'}</p>
                    {!!media.genres?.length && <p className={styles.tileGenres}>{media.genres.join(' · ')}</p>}
                    {because ? <p className={styles.clampedReason} title={titleName(because)}>Because you watched <strong>{titleName(because)}</strong></p>
                      : !showSkipped && <p>Popular on AniList</p>}
                    <p>{fanserviceLabels[markedLow && fanservice !== 'flagged' ? 'low' : fanservice]}</p>
                  </div>
                  <div className={styles.tileActions}>
                    {!showSkipped && <button type="button" className={styles.primary} disabled={editing || saving !== null}
                      onClick={() => void openEntry(media)}>+ Add to list</button>}
                    <button type="button" className={styles.secondary} disabled={syncingPreferences}
                      title={showSkipped ? 'Restore' : 'Skip'} aria-label={(showSkipped ? 'Restore ' : 'Skip ') + displayName(media)}
                      onClick={() => void toggleSkip(media)}><ControlLabel icon={showSkipped ? 'restore' : 'dropped'}>{showSkipped ? 'Restore' : 'Skip'}</ControlLabel></button>
                    {!showSkipped && fanservice !== 'flagged' && <button type="button" className={styles.secondary}
                      aria-pressed={markedLow} disabled={syncingPreferences} title={markedLow ? 'Unmark low fanservice' : 'Low fanservice'}
                      aria-label={(markedLow ? 'Unmark low fanservice for ' : 'Low fanservice for ') + displayName(media)}
                      onClick={() => void changePreferences({ action: 'set', kind: 'lowFanservice', id: media.id, enabled: !markedLow })}>
                      <ControlLabel icon="shield">{markedLow ? 'Unmark low' : 'Low fanservice'}</ControlLabel></button>}
                  </div>
                </li>;
              })}</ul>
              {visibleRecommendations.length > recommendationLimit && <div ref={loadMoreRef} className={styles.loadPicks}>
                <button type="button" className={styles.secondary} onClick={() => setRecommendationLimit(n => n + 12)}>Load more</button>
                <span className={styles.muted}>Showing {recommendationLimit} of {visibleRecommendations.length}</span>
              </div>}
            </>}
        </section>
        : <>
          <div className={styles.watchControls}>
          <p className={styles.resultCount + " " + styles.muted}>{filteredEntries.length} of {entries.length} titles</p>
          <div id="watchlist-filters" className={styles.listTools + " " + styles.filterPanel} hidden={!filtersOpen}>
            <label>Search watchlist
              <span className={styles.searchField}>
                <input type="search" value={listSearch} onChange={event => setListSearch(event.target.value)}
                  placeholder="Find a title" />
                {listSearch && <button type="button" className={styles.clearSearch} aria-label="Clear watchlist search"
                  onClick={() => setListSearch('')}>&times;</button>}
              </span>
            </label>
            <label>Sort by
              <select value={listSort} onChange={event => setListSort(event.target.value)}>
                <option value="recent">Recently updated</option>
                <option value="title">Title A–Z</option>
                <option value="score">Your rating</option>
                <option value="airing">Next airing</option>
              </select>
            </label>
<div className={styles.pillGroup} role="group" aria-label="Genre"><span>Genre</span><div className={styles.pills}>{[['','All genres'], ...listGenres.map(g => [g,g])].map(([value,label]) => <button type="button" key={value} className={styles.filterChip} aria-pressed={listGenre === value} onClick={() => setListGenre(value)}>{label}</button>)}</div></div>
<div className={styles.pillGroup} role="group" aria-label="Fanservice"><span>Fanservice</span><div className={styles.pills}>{[['all','Any'],['low','Low'],['flagged','Flagged'],['unknown','Unknown']].map(([value,label]) => <button type="button" key={value} className={styles.filterChip} aria-pressed={listFanservice === value} onClick={() => setListFanservice(value)}>{label}</button>)}</div></div>
            {(listSearch || listGenre || listFanservice !== 'all') &&
              <button className={styles.secondary} onClick={() => { setListSearch(''); setListGenre(''); setListFanservice('all'); }}>Clear filters</button>}
          </div>
          </div>
          <div className={styles.layout + (compact ? " " + styles.compactList : "")}>
          <nav aria-label="Watchlist status" className={styles.filters}>
            <button aria-pressed={filter === 'All'} onClick={() => setFilter('All')}>
              <Icon name="all" /><span className={styles.compactLabel}>All titles</span>
              <span className={styles.count} title={entries.length + " total titles"}>{filteredEntries.length}</span>
            </button>
            {groups.map(group => <button key={group.label} aria-pressed={filter === group.label}
              onClick={() => setFilter(group.label)}>
              <Icon name={group.icon} /><span className={styles.compactLabel}>{group.label}</span>
              <span className={styles.count}>{filteredEntries.filter(entry => group.values.includes(displayStatus(entry))).length}</span>
            </button>)}
            <button className={styles.refresh} onClick={() => void loadList()} disabled={saving !== null}>
              <Icon name="refresh" /><span className={styles.compactLabel}>Refresh</span>
            </button>
          </nav>
          <div key={filter} className={styles.list}>
          {groups.filter(group => filter === 'All' || filter === group.label).map(group => {
            const query = listSearch.trim().toLocaleLowerCase();
            const visible = entries.filter(entry => group.values.includes(displayStatus(entry)) &&
              matchesList(entry))
              .sort((a, b) => {
                if (listSort === 'title') return displayName(a.media).localeCompare(displayName(b.media));
                if (listSort === 'score') return (b.score ?? 0) - (a.score ?? 0) || b.updatedAt - a.updatedAt;
                if (listSort === 'airing') return (a.media.nextAiringEpisode?.airingAt ?? Infinity) -
                  (b.media.nextAiringEpisode?.airingAt ?? Infinity) || b.updatedAt - a.updatedAt;
                return b.updatedAt - a.updatedAt;
              });
            const limit = group.label === 'Plan to Watch' || group.label === 'Completed' ? 5 : 3;
            const limited = filter === 'All' && group.label !== 'Watching';
            const displayed = limited ? visible.slice(0, limit) : visible;
            if (!visible.length && filter === 'All') return null;
            return <section className={styles.section} key={group.label}>
              <h2>{group.label === 'Watching' ? 'Continue Watching' : group.label}</h2>
              {visible.length === 0 && <p className={styles.muted}>No titles here yet.</p>}
              <ul className={styles.cards}>{displayed.map(entry => {
                const { media, progress } = entry;
                const now = Date.now();
                const release = airing(media, progress, now);
                const limit = progressLimit(media, now);
                const unwatched = group.label === 'Watching' && media.status === 'RELEASING' && limit !== null
                  ? Math.max(0, limit - progress) : 0;
                const next = media.nextAiringEpisode;
                const counts = [progress + ' watched', limit !== null && limit + ' aired', media.episodes && media.episodes + ' total'];
                return <li key={media.id} className={styles.card}>
                  <PosterButton media={media} onPreview={setPreview} />
                  <div className={styles.cardInfo}><h3>{displayName(media)}</h3>
                    <FanserviceInfo media={media} markedLow={lowTitles.includes(media.id)} disabled={syncingPreferences}
                      onChange={() => toggleLow(media)} />
                    <p>{media.format === 'MOVIE' && media.episodes === 1 ? (progress ? 'Watched' : 'Ready to watch')
                      : media.status === 'RELEASING' ? counts.filter(Boolean).join(' · ')
                      : progress + (media.episodes ? ' / ' + media.episodes : '') + ' episodes watched'}</p>
                    {media.episodes !== null && media.episodes > 1 && group.label === 'Watching' &&
                      <progress className={styles.progress} value={progress} max={media.episodes}
                        aria-label={'Series progress for ' + displayName(media)} />}
                    {!!entry.score && <p>Your rating {entry.score}/100</p>}
                    {unwatched > 0 ? <span className={styles.episodeBadge}>
                      {unwatched === 1 ? 'New episode' : unwatched + ' unwatched episodes'}
                    </span> : release && !(media.format === 'MOVIE' && release === 'All episodes watched') &&
                      <p className={styles.release}>{release}</p>}
                    {media.status === 'RELEASING' && next && next.airingAt * 1000 > now &&
                      <p className={styles.schedule}>Episode {next.episode} airs <time dateTime={new Date(next.airingAt * 1000).toISOString()}>
                        {new Date(next.airingAt * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                      </time></p>}
                  </div>
                  <div className={styles.actions}>
                      {group.label === 'Watching' && <button className={styles.primary}
                        aria-label={'+1 episode for ' + displayName(media)} disabled={saving !== null || limit === null || progress >= limit}
                        onClick={() => void save(media.id, { action: 'increment' })}>+1</button>}
                      <button className={styles.secondary} aria-label={'Edit ' + displayName(media)}
                        disabled={editing || saving !== null} onClick={() => void openEntry(media)}>Edit</button>
                  </div>
                </li>;
              })}</ul>
              {limited && visible.length > limit && <button type="button" className={`${styles.secondary} ${styles.viewAll}`}
                onClick={() => setFilter(group.label)}>View all {visible.length} {group.label} titles</button>}
            </section>;
          })}
          {(listSearch.trim() || listGenre || listFanservice !== 'all') && !entries.some(entry =>
            (filter === 'All' || groups.some(group => group.label === filter && group.values.includes(displayStatus(entry)))) && matchesList(entry)) &&
            <p role="status">No titles match your filters.</p>}
          {entries.length === 0 && filter === 'All' && <div className={styles.empty}><p>Your watchlist is empty.</p>
            <button className={styles.secondary} onClick={() => setSearchOpen(true)}>Add your first anime</button></div>}
          </div>
        </div></>}
    {showBackToTop && session?.name && <button type="button" className={styles.backToTop + " " + styles.secondary}
      onClick={backToTop} aria-label="Back to top"><Icon name="arrowUp" /><span>Back to top</span></button>}
    </main>
    {preview && <PosterPreview key={preview.id} media={preview} onClose={() => setPreview(null)} />}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="entry-title" onClose={() => setSelected(null)}
      onCancel={event => { if (saving !== null) event.preventDefault(); }}>
      {selected && <><div className={styles.dialogHeading}><h2 id="entry-title">{displayName(selected)}</h2>
        <button aria-label="Close details" className={styles.secondary} disabled={saving !== null} onClick={() => setSelected(null)}>×</button></div>
        {selected.nextAiringEpisode && selected.nextAiringEpisode.airingAt * 1000 > Date.now() &&
          <p className={styles.muted}>Episode {selected.nextAiringEpisode.episode} scheduled for {new Date(selected.nextAiringEpisode.airingAt * 1000).toLocaleString()}</p>}
        {session?.name ? <form onSubmit={editProgress} className={styles.edit}>
          <label>Episodes watched<input ref={progressInput} type="number" min={0} max={selectedMaximum}
            aria-describedby={selected.status !== 'FINISHED' ? 'progress-limit' : undefined}
            value={draft} onChange={event => { setDraft(event.target.value); setEditError(''); }} required /></label>
          {selected.status !== 'FINISHED' && <p id="progress-limit" className={styles.muted}>
            {selectedLimit === null ? 'Airing schedule unavailable. You can keep or lower your saved count.'
              : selectedLimit === 0 ? 'No episodes have aired yet.' : 'Episodes aired: ' + selectedLimit}
          </p>}
          <label>Watch status<select value={status} onChange={event => {
            const next = event.target.value as Status | '';
            setStatus(next);
            if (next === 'PLANNING' && !selected.mediaListEntry) setDraft('0');
          }}>
            <option value="">Automatic</option>
            {groups.map(group => <option key={group.label} value={group.values[0]}>{group.label}</option>)}
            {selected.mediaListEntry?.status === 'REPEATING' && <option value="REPEATING">Rewatching</option>}
          </select></label>
          <label>Your rating (out of 100)<input type="number" min={1} max={100} step={1}
            placeholder="Unrated" value={rating} onChange={event => { setRating(event.target.value); setEditError(''); }} /></label>
          <button className={styles.primary} disabled={saving !== null}>{saving !== null ? 'Saving…' : 'Save to watchlist'}</button>
          {editError && <p role="alert" className={styles.editError}>{editError}</p>}
        </form> : <p className={styles.muted}>Connect AniList to log your progress.</p>}
      </>}
    </dialog>
  </>;
}
