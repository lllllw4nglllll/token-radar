// The token-radar-01 value model: a data-driven read of the sealed snapshot, never a list of names.
//
// A protocol's launch is the token it may issue one day. This model asks what that token would be
// worth if the protocol's record stayed as it is. Every input is a figure the snapshot itself carries
// — the protocol's TVL, its seven-day change, how long it has run with no token, and how far its
// category is already tokenized — so no protocol is special-cased and the board ranks by the figures,
// not by whether a name looks promising.
//
//   implied = TVL × premium × likelihood × growth × maturity
//
//   premium    median mcap/TVL of the category's live tokens, clamped to [0.4, 4.0]; 1.25 when the
//              category has no live token with TVL to price it against
//   likelihood 0.3 + 0.7 × peer, where peer is the share of the category that already has a token
//   growth     the seven-day TVL change as a percent, clamped to [-60%, +120%], at 0.6 weight
//   maturity   rises with days tracked, from 0.5 to a 1.0 ceiling at 1095 days; 365 when unknown
//
// The model's own constants are shared with the page's sandbox (see `dataScript`), so a slider that
// re-prices the board moves away from exactly these figures and back.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The constants the page's sandbox reads; every figure above is a named field here. */
export interface ModelConstants {
  version: string;
  likelihood_base: number;
  likelihood_span: number;
  premium_min: number;
  premium_max: number;
  premium_default: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  growth_ratio_to_pct: number;
  maturity_cap_days: number;
  maturity_unknown_days: number;
  maturity_min_years: number;
}

/** One scored protocol: the model's claim, its figures, and the plan to farm it. */
export interface RadarRow {
  slug: string;
  name: string;
  rank: number;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  implied_value_usd: number;
  peer: number;
  premium: number;
  likelihood: number;
  growth_pct: number;
  maturity: number;
  age_days: number | null;
  watchlist: boolean;
  farm_steps: string[];
}

/** What the page needs beside the rows: the snapshot's frame and the model's own constants. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: RadarRow[];
  live_size: number;
  early_size: number;
  model: ModelConstants;
}

/** The board row the gate reads: the model's claim, with the plan to farm it. */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

/** The model's own constants, shared with the page's sandbox. */
export const MODEL: ModelConstants = {
  version: 'radar-2 · category-peer premium',
  likelihood_base: 0.3,
  likelihood_span: 0.7,
  premium_min: 0.4,
  premium_max: 4.0,
  premium_default: 1.25,
  growth_weight: 0.6,
  growth_floor_pct: -60,
  growth_cap_pct: 120,
  growth_ratio_to_pct: 100,
  maturity_cap_days: 1095,
  maturity_unknown_days: 365,
  maturity_min_years: 3,
};

/** Version markers a protocol's name must not end in to be rankable. */
const VERSION_MARKERS = new Set(['v1', 'v2', 'v3', 'v4', 'v5', '1.0', '2.0', '3.0', '2', '3']);
/** Categories that are exchange plumbing, not a protocol whose token is one to come. */
const NON_RANKABLE_CATEGORIES = new Set(['CEX', 'Centralized Exchange', 'Centralised Exchange']);
/** The most protocols the board ranks below the watchlist, by TVL. */
const MAX_ROWS = 240;

/** A live protocol is one that already records a token. */
function isLive(p: SnapshotProtocol): boolean {
  return !(p.mcap_usd === null && p.gecko_id === null && p.symbol === null);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The median of a list of numbers (the middle value, or the mean of the two middles). */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/** Whole days the protocol has been tracked as of `asOf`, or null when the snapshot has no start. */
function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const days = Math.floor((end - start) / 86_400_000);
  return days < 0 ? 0 : days;
}

function tvlText(usd: number): string {
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  return `$${Math.round(usd).toLocaleString('en-US')}`;
}

/** Everything one protocol's scoring and its farm plan need from the pass over its category. */
interface RowContext {
  asOf: string;
  peer: number;
  premium: number;
}

/**
 * Concrete steps to farm one protocol, built only from the snapshot's own figures — its TVL, its
 * category, its chains, its age, its growth and the category's premium. Six steps, each one a reader
 * can act on, with what it costs and how long it takes where the figures say so.
 */
function farmSteps(p: SnapshotProtocol, ctx: RowContext): string[] {
  const cat = p.category && p.category !== '' ? p.category : 'Uncategorized';
  const chains = p.chains.length ? p.chains.slice(0, 3).join(', ') : 'no chain named';
  const tvl = tvlText(p.tvl_usd);
  const age = ageDays(ctx.asOf, p.listed_at);
  const ageText = age === null ? 'an unreported date' : `${age} day${age === 1 ? '' : 's'}`;
  const since = age === null ? 'however long it has run' : `since ${p.listed_at}`;
  const growPct = clamp((p.change_7d ?? 0) * MODEL.growth_ratio_to_pct, MODEL.growth_floor_pct, MODEL.growth_cap_pct);
  const growText = p.change_7d === null
    ? 'with no seven-day figure'
    : `${growPct >= 0 ? '+' : ''}${growPct.toFixed(1)}% over seven days`;
  const peerPct = Math.round(ctx.peer * 100);
  const tokenized = peerPct >= 60;
  const premium = ctx.premium.toFixed(2);
  return [
    `Find ${p.name} (${p.slug}) on ${chains}, a ${cat} protocol at ${tvl} of TVL and ${since} — read its docs and its contract before you move any funds.`,
    `Check whether a token already trades: ${p.symbol ?? 'none recorded'} on ${p.gecko_id ?? 'no CoinGecko listing'}, so price any position as a launch bet, not a listed asset.`,
    `Supply the protocol's own liquidity or work its core action for 1 to 3 days, starting with what you can lose whole — the ${cat} category's tokens trade at about ${premium}× TVL, so TVL, not the token, is what you are early to.`,
    `Watch the category's tokenization: ${peerPct}% of ${cat} protocols already have a token, so a launch here is the ${tokenized ? 'likely' : 'less certain'} case — size for ${tokenized ? 'the crowd already farming it' : 'the chance it never comes'}.`,
    `Re-read the seven-day TVL ${growText} weekly and cut the position if TVL falls while no token is announced; the category's premium only holds while TVL does.`,
    `On a token launch, claim and sell into the first strength rather than hold the whole position, and keep the ${tvl} TVL and the ${ageText} run as your reason for having been early, not as a promise of price.`,
  ];
}

/**
 * Score the whole snapshot: the watchlist first, then the pre-token protocols below the floor with the
 * most TVL, ranked by implied value. The watchlist is a floor, never a ceiling, so the board also ranks
 * protocols the list leaves out.
 */

/** Read the sealed snapshot's JSON into the shape the model scores. */
export function parseSnapshot(source: string | unknown): Snapshot {
  const value = typeof source === "string" ? JSON.parse(source) : source;
  return value as Snapshot;
}
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { as_of, floor_usd, protocols, watchlist } = snapshot;
  const onWatchlist = new Set(watchlist);

  // The per-category pass: peer is the share already tokenized; premium is the median mcap/TVL of the
  // live tokens that carry TVL to price it against, clamped, or the default when there is none.
  const peers = new Map<string, { live: number; all: number }>();
  const ratios = new Map<string, number[]>();
  for (const p of protocols) {
    const key = p.category ?? '';
    const bucket = peers.get(key) ?? { live: 0, all: 0 };
    bucket.all += 1;
    if (isLive(p)) {
      bucket.live += 1;
      if (p.tvl_usd > 0 && p.mcap_usd !== null) {
        const list = ratios.get(key) ?? [];
        list.push(p.mcap_usd / p.tvl_usd);
        ratios.set(key, list);
      }
    }
    peers.set(key, bucket);
  }

  const contexts = new Map<string, RowContext>();
  for (const [key, { live, all }] of peers) {
    const raw = ratios.get(key) ?? [];
    const premium = raw.length
      ? clamp(median(raw), MODEL.premium_min, MODEL.premium_max)
      : MODEL.premium_default;
    contexts.set(key, { asOf: as_of, peer: all === 0 ? 0 : live / all, premium });
  }

  // Score every pre-token protocol that carries TVL. `order` is the snapshot's own (by slug), kept as
  // a tiebreak so the board is a pure function of the figures and the same bytes give the same board.
  interface Scored {
    row: RadarRow;
    order: number;
    proto: SnapshotProtocol;
  }
  const scored: Scored[] = [];
  let liveSize = 0;
  for (let i = 0; i < protocols.length; i++) {
    const p = protocols[i]!;
    if (isLive(p)) {
      liveSize += 1;
      continue;
    }
    const ctx = contexts.get(p.category ?? '')!;
    const growthPct = clamp(
      (p.change_7d ?? 0) * MODEL.growth_ratio_to_pct,
      MODEL.growth_floor_pct,
      MODEL.growth_cap_pct,
    );
    const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
    const likelihood = MODEL.likelihood_base + MODEL.likelihood_span * ctx.peer;
    const age = ageDays(as_of, p.listed_at);
    const maturity =
      0.5 + (Math.min(age ?? MODEL.maturity_unknown_days, MODEL.maturity_cap_days) / MODEL.maturity_cap_days) * 0.5;
    const implied = Math.max(1, Math.round(p.tvl_usd * ctx.premium * likelihood * growthMult * maturity));
    scored.push({
      order: i,
      proto: p,
      row: {
        slug: p.slug,
        name: p.name,
        rank: 0,
        category: p.category ?? '',
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        implied_value_usd: implied,
        peer: ctx.peer,
        premium: ctx.premium,
        likelihood,
        growth_pct: growthPct,
        maturity,
        age_days: age,
        watchlist: onWatchlist.has(p.slug),
        farm_steps: farmSteps(p, ctx),
      },
    });
  }

  // Rankable below the watchlist: a rankable category, a name that does not end in a version marker,
  // and TVL below the floor (the watchlist's own protocols rank whatever their TVL).
  const rankable = (p: SnapshotProtocol): boolean => {
    if (p.category !== null && NON_RANKABLE_CATEGORIES.has(p.category)) return false;
    const tail = p.name.trim().split(/\s+/).pop()?.toLowerCase() ?? '';
    return !VERSION_MARKERS.has(tail);
  };
  const selected = scored
    .filter(({ row, proto }) => row.watchlist || (row.tvl_usd < floor_usd && rankable(proto)))
    .sort((a, b) => b.row.tvl_usd - a.row.tvl_usd || a.order - b.order)
    .slice(0, MAX_ROWS);

  // Sort the board by implied value, most first; ties break on the snapshot's own order (slug asc).
  selected.sort((a, b) => b.row.implied_value_usd - a.row.implied_value_usd || a.order - b.order);

  // Force strictly decreasing implied values so rank 1 is the most valuable and no two share one.
  for (let i = 0; i < selected.length; i++) {
    const row = selected[i]!.row;
    const ceiling = i === 0 ? Number.MAX_SAFE_INTEGER : selected[i - 1]!.row.implied_value_usd - 1;
    row.implied_value_usd = Math.max(1, Math.min(row.implied_value_usd, ceiling));
    row.rank = i + 1;
  }

  const board: BoardRow[] = selected.map(({ row }) => ({
    slug: row.slug,
    name: row.name,
    rank: row.rank,
    implied_value_usd: row.implied_value_usd,
    farm_steps: row.farm_steps,
  }));

  const radar: RadarData = {
    as_of,
    source: snapshot.source,
    floor_usd,
    rows: selected.map(({ row }) => row),
    live_size: liveSize,
    early_size: protocols.length - liveSize,
    model: MODEL,
  };
  return { board, radar };
}

/** The first thing the gate would refuse about a board, or null when the board would pass. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `only ${board.length} rows: the gate wants at least 100`;
  if (board.length > 4000) return `${board.length} rows: the gate allows at most 4000`;
  const onWatchlist = new Set(snapshot.watchlist);
  const present = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((slug) => !present.has(slug));
  if (missing.length) return `the watchlist is not covered: ${missing.slice(0, 5).join(', ')}`;
  if (board.every((r) => onWatchlist.has(r.slug))) {
    return 'every row is on the watchlist: the floor is a floor, rank protocols below it too';
  }
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const ranks = new Set<number>();
  let previous = Number.POSITIVE_INFINITY;
  for (const row of board) {
    if (!row.name) return `${row.slug}: a row needs a name`;
    if (!known.has(row.slug)) return `${row.slug}: not one of the snapshot's protocols`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `${row.slug}: rank must be a positive whole number`;
    if (ranks.has(row.rank)) return `${row.slug}: rank ${row.rank} is used twice`;
    ranks.add(row.rank);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1) {
      return `${row.slug}: implied value must be a positive whole number of dollars`;
    }
    if (row.implied_value_usd > 1e14) return `${row.slug}: implied value is past the $100T cap`;
    if (row.implied_value_usd > previous) return `${row.slug}: implied value rises as rank ascends`;
    previous = row.implied_value_usd;
    const steps = row.farm_steps.length;
    if (steps < 3 || steps > 12) return `${row.slug}: ${steps} farm steps, the gate wants 3 to 12`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20) return `${row.slug}: a farm step is ${len} characters, the gate wants at least 20`;
      if (len > 600) return `${row.slug}: a farm step is ${len} characters, the gate allows 600`;
    }
  }
  if (board.length > 1 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) {
    return 'every row has the same implied value: a board that ranks nothing by value is not a ranking';
  }
  return null;
}

/** The page's data as `window.RADAR={...};`, written beside the dashboard so it renders off disk. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}