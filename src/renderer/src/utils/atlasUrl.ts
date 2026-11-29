import { getManifest } from './gameData';
import { BUNDLED_MANIFEST } from '../../../shared/gameData/manifest';
import { LEDGER_ATLAS_ORIGIN, isAtlasPlannerUrl, isSafeStrategyAtlasUrl } from '../../../shared/atlasReaderSafety';

export { isSafeStrategyAtlasUrl };

/** Use a tree this desktop can read even when the planner adds a newer league. */
export function newSessionAtlasUrl(league?: string | null): string {
  const version = BUNDLED_MANIFEST.leagueRules?.[league ?? '']?.atlasTreeVersion
    ?? BUNDLED_MANIFEST.atlasTreeVersion;
  return `${LEDGER_ATLAS_ORIGIN}/?v=${encodeURIComponent(version)}`;
}

/** Navigation allow-list. Requiring HTTPS is important: URL accepts strings
 * such as `ttps://pathofpathing.com` as a custom protocol with this hostname. */
export function isPathofpathingUrl(value: string): boolean {
  return isAtlasPlannerUrl(value);
}

/** An import needs an Atlas version and an allocation hash in addition to a
 * safe origin. Path of Pathing remains responsible for decoding the hash. */
export function isPathofpathingTreeUrl(value: string): boolean {
  if (!isPathofpathingUrl(value)) return false;
  const url = new URL(value);
  const version = url.searchParams.get('v') ?? '';
  const allocation = url.hash.slice(1);
  const safeVersion = /^\d+\.\d+\.\d+(?:-[a-z0-9]+)*$/i.test(version)
    && /(?:^|-)atlas(?:-|$)/i.test(version);
  return safeVersion
    && allocation.length >= 16
    && /^[a-z0-9_-]+={0,2}$/i.test(allocation);
}

// Planner v6 stores requested and avoided nodes separately, followed by its
// start node. Preserve all three: together they determine the routed allocation.
export function plannerAllocation(hash: string) {
  try {
    const bytes = Uint8Array.from(atob(hash.slice(1).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    const data = new DataView(bytes.buffer);
    if (data.getUint32(0) !== 6 || bytes[6] !== bytes[7] + bytes[8] + 1) return null;
    let offset = 9;
    const word = () => { const n = data.getUint16(offset); offset += 2; return n; };
    const ids = (count: number) => Array.from({ length: count }, word).sort((a, b) => a - b);
    const desired = ids(bytes[7]);
    const avoided = ids(bytes[8]);
    const start = word();
    const extended = ids(data.getUint8(offset++));
    const effects = Array.from({ length: data.getUint8(offset++) }, () => [word(), word()]);
    if (offset !== bytes.length || new Set(effects.map(pair => pair[1])).size !== effects.length) return null;
    return { classId: bytes[4], ascendancy: bytes[5], desired, avoided, start, extended,
      effects: effects.sort((a, b) => a[1] - b[1]) };
  } catch { return null; }
}

function plannerIdentity(raw: string) {
  if (!isPathofpathingTreeUrl(raw)) return null;
  const url = new URL(raw);
  const allocation = plannerAllocation(url.hash);
  if (!allocation || url.searchParams.getAll('v').length !== 1 || url.searchParams.getAll('choices').length > 1) return null;
  const pairs = new Map<number, number>();
  const encoded = url.searchParams.get('choices');
  for (const pair of encoded ? encoded.split('.') : []) {
    const match = /^(\d{1,5})-(\d{1,5})$/.exec(pair);
    if (!match || pairs.has(Number(match[1]))) return null;
    pairs.set(Number(match[1]), Number(match[2]));
  }
  const choices = [...pairs].sort(([a], [b]) => a - b);
  const version = url.searchParams.get('v');
  url.searchParams.delete('v');
  url.searchParams.delete('choices');
  // Other planner options can affect routing. Preserve their values.
  return JSON.stringify([url.origin, url.pathname, version, url.searchParams.toString(), allocation, choices]);
}

export function sameAtlasTree(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const identity = plannerIdentity(a);
  return identity !== null && identity === plannerIdentity(b);
}

/** A session replacement also changes atlasTreeUrl, but that change is already
 * owned by the session-reset effect. Treating it as an external import races
 * against the reset and incorrectly auto-reads stats from the empty tree. */
export function shouldAutoApplyExternalAtlasView(
  sessionIdentityChanged: boolean,
  nextViewUrl: string,
  capturedUrl: string,
  sourceUrl: string,
): boolean {
  return !sessionIdentityChanged
    && nextViewUrl !== capturedUrl
    && nextViewUrl !== sourceUrl;
}

/** The guest source is deliberately frozen while mounted so an in-page hash
 * edit cannot be fed back into the live webview. Before a remount, however,
 * the latest captured guest URL must become the new source or reopening a
 * hidden Atlas tab will restore the originally loaded allocation. */
export function atlasRemountSource(sourceUrl: string, capturedUrl: string): string {
  return isPathofpathingUrl(capturedUrl) ? capturedUrl : sourceUrl;
}

interface AtlasCounter {
  url: string;
  allocated: number;
  max: number;
}

/** Read the guest after navigation. Its initial HTML contains 0/121 before
 * the selected tree supplies the actual counters. Leave saved points alone
 * if navigation is superseded or initialization never completes. */
export async function readInitializedAtlasPoints(
  read: () => Promise<AtlasCounter | null>,
  isCurrent: () => boolean,
  trees = getManifest().atlasTrees,
): Promise<AtlasCounter | null> {
  const deadline = Date.now() + 5000;
  while (isCurrent() && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
    if (!isCurrent()) return null;
    const counter = await read();
    if (!isCurrent()) return null;
    if (!counter || !isPathofpathingUrl(counter.url)) continue;
    const { allocated, max } = counter;
    const version = new URL(counter.url).searchParams.get('v') || '';
    if (Number.isInteger(allocated) && allocated >= 0 && Number.isInteger(max)
      && max > 0 && allocated <= max && trees?.[version]?.maxPoints === max) return counter;
  }
  return null;
}
