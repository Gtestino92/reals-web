import { readVersion, type RunningBuild, type VersionOutcome } from './versionCheck';

/** Checking cadence while the document is visible. */
export const UPDATE_CHECK_INTERVAL_MS = 5 * 60_000;
/** First check, after startup and session restoration have had time to settle. */
export const UPDATE_INITIAL_CHECK_MS = 15_000;
/** Foreground return and connectivity recovery never check more often than this. */
export const UPDATE_MIN_TRIGGER_INTERVAL_MS = 60_000;
/** A reload needs two consecutive safe evaluations this far apart, with no surface change in between. */
export const UPDATE_SAFETY_TICK_MS = 2_000;
/** Tab-scoped, non-sensitive reload-attempt record: only the target and the build it replaced. */
export const UPDATE_ATTEMPT_KEY = 'reals:update-attempt:v1';

/** A surface's positive claim that the whole document can be reloaded without losing anything. */
export type SafeClaim = () => boolean;

/**
 * Positive allowlist of reload-safe surfaces. Only the surfaces that can prove they hold nothing
 * (an empty stable login, a settled Home overview) register a claim; every other state (startup,
 * setup, chats, management, legal, admin, suspension, another tab owning the session) has none,
 * which is unsafe. Two simultaneous claims are contradictory and also unsafe.
 */
export class UpdateSafety {
  private claims = new Map<symbol, SafeClaim>();
  /** Changes whenever a surface registers or retires, so a stale safe decision never carries over. */
  version = 0;
  register(claim: SafeClaim) {
    const key = Symbol('claim');
    this.claims.set(key, claim); this.version++;
    return () => { if (this.claims.delete(key)) this.version++; };
  }
  current() { return [...this.claims.values()]; }
}

const TEXT_INPUTS = new Set(['', 'text', 'email', 'password', 'search', 'tel', 'url', 'number']);
const retired = (element: Element) => !!element.closest('[hidden], [inert]');
/** true/false when the browser can answer; null when neither autofill selector is supported. */
function autofilled(field: Element): boolean | null {
  for (const selector of [':autofill', ':-webkit-autofill']) {
    try { return field.matches(selector); } catch { /* unsupported selector syntax: try the next one */ }
  }
  return null;
}

/**
 * Defence in depth over the claims: an open dialog or any visible entered or autofilled value blocks
 * the reload, whichever surface owns it. Values are only tested for emptiness, never read out.
 * A browser that cannot report autofill on a visible text field fails closed.
 */
export function documentVeto(doc: Document): boolean {
  for (const dialog of doc.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
    if (!retired(dialog)) return true;
  }
  for (const field of doc.querySelectorAll('input, textarea, select, [contenteditable]')) {
    if (retired(field)) continue;
    if (field instanceof HTMLInputElement) {
      if (field.type === 'checkbox' || field.type === 'radio') { if (field.checked !== field.defaultChecked) return true; continue; }
      if (field.type === 'file') { if (field.files?.length) return true; continue; }
      if (!TEXT_INPUTS.has(field.type)) continue;
      if (field.value !== '' || autofilled(field) !== false) return true;
    } else if (field instanceof HTMLTextAreaElement) {
      // App Check owns this display:none field outside React. Never inspect its response.
      if (field.id === 'g-recaptcha-response' && field.name === 'g-recaptcha-response') {
        const root = doc.getElementById('root');
        if (root && !root.contains(field) && doc.defaultView?.getComputedStyle(field).display === 'none') continue;
        return true;
      }
      if (field.value !== '') return true;
    } else if (field instanceof HTMLSelectElement) {
      if ([...field.options].some(option => option.selected !== option.defaultSelected)) return true;
    } else if (field instanceof HTMLElement && field.isContentEditable && field.textContent) return true;
  }
  return false;
}

/** Evaluated synchronously at the moment of reloading; never cached. */
export function reloadSafe(safety: UpdateSafety, doc: Document): boolean {
  if (doc.visibilityState !== 'visible') return false;
  const claims = safety.current();
  if (claims.length !== 1) return false;
  try { if (claims[0]?.() !== true) return false; } catch { return false; }
  return !documentVeto(doc);
}

export type UpdateStatus = 'idle' | 'pending' | 'failed' | 'manual';
interface Attempt { target: string; from: string }
/** The only storage operations the coordinator uses (tab-scoped `sessionStorage` by default). */
export type AttemptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type AttemptRead = Attempt | null | 'unavailable';
export interface UpdateDependencies {
  running: RunningBuild | null;
  safety?: UpdateSafety;
  read?: (environment: RunningBuild['environment'], signal: AbortSignal) => Promise<VersionOutcome>;
  reload?: () => void;
  storage?: () => AttemptStorage;
  doc?: Document;
  win?: Window;
}

function parseAttempt(raw: string | null): Attempt | null {
  if (raw === null || raw.length > 256) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === 'object' && value !== null && 'target' in value && 'from' in value &&
        typeof value.target === 'string' && typeof value.from === 'string') return { target: value.target, from: value.from };
  } catch { /* malformed: discarded below */ }
  return null;
}

/**
 * Detects a different deployed build and reloads the current document once a claimed safe state has
 * held for two consecutive evaluations. It never signs out, navigates elsewhere, replays work or
 * reloads a hidden document, and a reload that did not install its target is never repeated
 * automatically for that target. Version checks are independent of the session: their failures change
 * nothing else.
 */
export class UpdateCoordinator {
  readonly safety: UpdateSafety;
  private status: UpdateStatus = 'idle';
  private listeners = new Set<() => void>();
  private target: string | null = null;
  private failedTarget: string | null = null;
  private storageAvailable = true;
  private lastCheck = Number.NEGATIVE_INFINITY;
  private inflight: AbortController | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private tick: ReturnType<typeof setInterval> | undefined;
  private safeVersion: number | null = null;
  private running = false;
  private reloading = false;
  private readonly read: NonNullable<UpdateDependencies['read']>;
  private readonly reloadDocument: () => void;
  private readonly storage: () => AttemptStorage;
  private readonly doc: Document;
  private readonly win: Window;

  constructor(private readonly deps: UpdateDependencies) {
    this.safety = deps.safety ?? new UpdateSafety();
    this.read = deps.read ?? ((environment, signal) => readVersion(environment, signal));
    this.reloadDocument = deps.reload ?? (() => window.location.reload());
    this.storage = deps.storage ?? (() => window.sessionStorage);
    this.doc = deps.doc ?? document;
    this.win = deps.win ?? window;
  }

  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  start() {
    const build = this.deps.running?.build;
    if (!build || this.running) return;
    this.running = true;
    const attempt = this.readAttempt();
    if (attempt === 'unavailable') this.storageAvailable = false;
    else if (attempt && attempt.target === build) this.clearAttempt();
    else if (attempt && attempt.from === build) this.failedTarget = attempt.target;
    else if (attempt) this.clearAttempt();
    this.timers.push(setTimeout(() => this.check(true), UPDATE_INITIAL_CHECK_MS));
    this.timers.push(setInterval(() => this.check(true), UPDATE_CHECK_INTERVAL_MS));
    this.doc.addEventListener('visibilitychange', this.foreground);
    this.win.addEventListener('online', this.foreground);
    this.publish();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.timers.forEach(timer => clearTimeout(timer)); this.timers = [];
    clearInterval(this.tick); this.tick = undefined;
    this.inflight?.abort(); this.inflight = null;
    this.doc.removeEventListener('visibilitychange', this.foreground);
    this.win.removeEventListener('online', this.foreground);
  }

  /** Explicit user request: the same safety evaluation, never a forced reload. */
  apply(): boolean {
    if (!this.running || !this.target || this.reloading || !reloadSafe(this.safety, this.doc)) return false;
    this.writeAttempt(this.target);
    this.reloading = true;
    this.reloadDocument();
    return true;
  }

  private foreground = () => { if (this.doc.visibilityState === 'visible') this.check(false); this.publish(); };

  /** Coalesced: one request at a time, only while visible, and rate-limited for event triggers. */
  check(scheduled: boolean) {
    const running = this.deps.running;
    if (!this.running || !running || this.inflight || this.reloading || this.doc.visibilityState !== 'visible') return;
    const now = Date.now();
    if (!scheduled && now - this.lastCheck < UPDATE_MIN_TRIGGER_INTERVAL_MS) return;
    this.lastCheck = now;
    const request = new AbortController();
    this.inflight = request;
    void this.read(running.environment, request.signal).then(outcome => {
      if (this.inflight !== request) return;
      this.inflight = null;
      if (!this.running || outcome.kind !== 'build') return;
      // Identity equality, not ordering: a rollback is an update too.
      this.target = outcome.build === running.build ? null : outcome.build;
      this.safeVersion = null;
      this.publish();
    });
  }

  private publish() {
    const next: UpdateStatus = !this.target ? 'idle' : this.target === this.failedTarget ? 'failed' : this.storageAvailable ? 'pending' : 'manual';
    if (next !== this.status) { this.status = next; this.listeners.forEach(listener => listener()); }
    const wantsTick = this.running && this.status === 'pending' && this.doc.visibilityState === 'visible';
    if (wantsTick && this.tick === undefined) this.tick = setInterval(this.evaluate, UPDATE_SAFETY_TICK_MS);
    if (!wantsTick && this.tick !== undefined) { clearInterval(this.tick); this.tick = undefined; this.safeVersion = null; }
  }

  /** Each tick re-evaluates from scratch; a reload happens only on the second consecutive safe tick. */
  private evaluate = () => {
    if (this.status !== 'pending' || this.reloading || !this.target) return;
    const version = this.safety.version, safe = reloadSafe(this.safety, this.doc);
    if (!safe) { this.safeVersion = null; return; }
    if (this.safeVersion !== version) { this.safeVersion = version; return; }
    // Recheck immediately before reloading; a decision is never carried across a change.
    if (!reloadSafe(this.safety, this.doc) || this.safety.version !== version) { this.safeVersion = null; return; }
    if (!this.writeAttempt(this.target)) { this.storageAvailable = false; this.publish(); return; }
    this.reloading = true;
    clearInterval(this.tick); this.tick = undefined;
    this.reloadDocument();
  };

  private readAttempt(): AttemptRead {
    try {
      const storage = this.storage(), raw = storage.getItem(UPDATE_ATTEMPT_KEY), attempt = parseAttempt(raw);
      if (raw !== null && !attempt) storage.removeItem(UPDATE_ATTEMPT_KEY);
      return attempt;
    } catch { return 'unavailable'; }
  }
  private writeAttempt(target: string): boolean {
    const from = this.deps.running?.build;
    if (!from) return false;
    try { this.storage().setItem(UPDATE_ATTEMPT_KEY, JSON.stringify({ target, from })); return true; } catch { return false; }
  }
  private clearAttempt() { try { this.storage().removeItem(UPDATE_ATTEMPT_KEY); } catch { this.storageAvailable = false; } }
}
