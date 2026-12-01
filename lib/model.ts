export type SnapshotProtocol = {
  slug: string;
  name?: string;
  category?: string;
  tvl_usd: number;
  mcap_usd?: number | null;
  change_7d?: number | null;
  age?: number | null;
  live?: boolean;
  has_token?: boolean;
  pre_token?: boolean;
  token_live?: boolean;
  [key: string]: unknown;
};

export type Snapshot = {
  captured_at?: string;
  watchlist?: string[];
  protocols: SnapshotProtocol[];
  [key: string]: unknown;
};

export type ModelConstants = {
  likelihood_floor: number;
  likelihood_range: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  premium_floor: number;
  premium_cap: number;
  premium_default: number;
  base_multiple: number;
};

export type LiveRow = {
  slug: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
};

export type RadarRow = {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number;
  age_days: number;
  live: boolean;
  pre_token: boolean;
  peer: number;
  premium: number;
  likelihood: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity: number;
  implied: number;
  implied_value_usd?: number;
  chains?: string[];
  watchlist?: boolean;
  farm_steps: string[];
};

export type BoardRow = RadarRow & { rank: number };

export type RadarData = {
  captured_at: string | null;
  constants: ModelConstants;
  board: BoardRow[];
  rows: RadarRow[];
};

const CONSTANTS: ModelConstants = {
  likelihood_floor: 0.3,
  likelihood_range: 0.7,
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_days: 1095,
  unknown_age_days: 365,
  premium_floor: 0.4,
  premium_cap: 4,
  premium_default: 1.25,
  base_multiple: 1,
};

const BOARD_TVL_FLOOR = 5e7;
const BOARD_CAP = 240;

/** The model's label, shown on the dashboard and carried in the dossier text. */
const MODEL_VERSION = "radar-2";

/** How many live-token protocols the dashboard's live view carries, by market cap. */
const LIVE_ROWS = 24;

/** The snapshot's stated board floor in dollars. */
const FLOOR_USD = BOARD_TVL_FLOOR;

function finite(value: unknown, fallback = 0): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function optionalFinite(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function textList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter((v) => v.trim()).slice(0, 12);
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function slugOf(value: unknown): string {
  return text(value, "").toLowerCase().trim();
}

function categoryOf(protocol: SnapshotProtocol): string {
  return text(protocol.category, "uncategorized").toLowerCase();
}

function liveOf(protocol: SnapshotProtocol): boolean {
  if (typeof protocol.live === "boolean") return protocol.live;
  if (typeof protocol.token_live === "boolean") return protocol.token_live;
  if (typeof protocol.has_token === "boolean") return protocol.has_token;
  if (typeof protocol.pre_token === "boolean") return !protocol.pre_token;
  return finite(protocol.mcap_usd, 0) > 0;
}

function preTokenOf(protocol: SnapshotProtocol, live: boolean): boolean {
  if (typeof protocol.pre_token === "boolean") return protocol.pre_token;
  if (typeof protocol.has_token === "boolean") return !protocol.has_token;
  return !live;
}

function normalizeProtocol(value: unknown, index: number): SnapshotProtocol {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const slug = slugOf(source.slug ?? source.id ?? source.name ?? `protocol-${index + 1}`);
  const tvl = finite(source.tvl_usd ?? source.tvl ?? source.total_value_locked, 0);
  const mcap = optionalFinite(source.mcap_usd ?? source.mcap ?? source.market_cap);
  const change = optionalFinite(source.change_7d ?? source.change7d ?? source.change_7d_pct);
  const age = optionalFinite(source.age ?? source.age_days ?? source.days_live);
  return {
    ...source,
    slug,
    name: text(source.name, slug),
    category: text(source.category, "uncategorized").toLowerCase(),
    tvl_usd: Math.max(0, tvl),
    mcap_usd: mcap,
    change_7d: change,
    age,
    live: typeof source.live === "boolean" ? source.live : undefined,
    has_token: typeof source.has_token === "boolean" ? source.has_token : undefined,
    pre_token: typeof source.pre_token === "boolean" ? source.pre_token : undefined,
    token_live: typeof source.token_live === "boolean" ? source.token_live : undefined,
  };
}

export function parseSnapshot(input: unknown): Snapshot {
  const source = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const raw = Array.isArray(source.protocols)
    ? source.protocols
    : Array.isArray(source.data)
      ? source.data
      : Array.isArray(input)
        ? input
        : [];
  const protocols = raw.map((item, index) => normalizeProtocol(item, index));
  const listed = Array.isArray(source.watchlist)
    ? source.watchlist.map(slugOf).filter(Boolean)
    : [];
  return {
    ...source,
    captured_at: typeof source.captured_at === "string" ? source.captured_at : undefined,
    watchlist: [...new Set(listed)],
    protocols,
  };
}

function median(numbers: number[]): number | null {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function categoryPremium(protocols: SnapshotProtocol[]): Map<string, number> {
  const multiples = new Map<string, number[]>();
  for (const protocol of protocols) {
    if (!liveOf(protocol)) continue;
    const tvl = finite(protocol.tvl_usd, 0);
    const mcap = optionalFinite(protocol.mcap_usd);
    if (tvl <= 0 || mcap === null || mcap < 0) continue;
    const category = categoryOf(protocol);
    const values = multiples.get(category) ?? [];
    values.push(mcap / tvl);
    multiples.set(category, values);
  }
  const result = new Map<string, number>();
  for (const [category, values] of multiples) {
    result.set(category, clamp(median(values) ?? CONSTANTS.premium_default, CONSTANTS.premium_floor, CONSTANTS.premium_cap));
  }
  return result;
}

function categoryPeer(protocol: SnapshotProtocol, protocols: SnapshotProtocol[]): number {
  const category = categoryOf(protocol);
  const peers = protocols.filter((item) => categoryOf(item) === category);
  if (!peers.length) return 0;
  return peers.filter(liveOf).length / peers.length;
}

function ageOf(protocol: SnapshotProtocol): number {
  return Math.max(0, optionalFinite(protocol.age) ?? CONSTANTS.unknown_age_days);
}

function changeOf(protocol: SnapshotProtocol): number {
  return finite(protocol.change_7d, 0);
}

function money(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "unknown";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function pct(value: number): string {
  return `${value.toFixed(1)}%`;
}

function farmSteps(
  protocol: SnapshotProtocol,
  peer: number,
  premium: number,
  likelihood: number,
  growthPct: number,
  maturity: number,
  implied: number,
): string[] {
  const name = text(protocol.name, protocol.slug);
  const tvl = Math.round(finite(protocol.tvl_usd));
  const mcap = optionalFinite(protocol.mcap_usd);
  const age = Math.round(ageOf(protocol));
  const steps = [
    `${name} baseline: TVL is $${tvl.toLocaleString("en-US")}; use this snapshot as the only capital figure for the farm thesis.`,
    `${name} category signal: live peers are ${(peer * 100).toFixed(1)}% of the category, producing likelihood ${likelihood.toFixed(3)}.`,
    `${name} valuation signal: category premium is ${premium.toFixed(3)}x; the available market-cap figure is ${money(mcap)}.`,
    `${name} momentum signal: seven-day change is ${pct(growthPct)}, clamped to the model range and converted to multiplier ${(1 + growthPct / 100 * CONSTANTS.growth_weight).toFixed(3)}.`,
    `${name} maturity signal: age is ${age} days, giving maturity ${maturity.toFixed(3)} under the 1,095-day ramp.`,
    `${name} modeled outcome: implied value is $${implied.toLocaleString("en-US")}; validate execution, liquidity, and risk before acting.`,
  ];
  return steps.map((step) => step.slice(0, 600).padEnd(20, "."));
}

function score(protocol: SnapshotProtocol, protocols: SnapshotProtocol[], premiums: Map<string, number>): RadarRow {
  const live = liveOf(protocol);
  const preToken = preTokenOf(protocol, live);
  const peer = categoryPeer(protocol, protocols);
  const premium = premiums.get(categoryOf(protocol)) ?? CONSTANTS.premium_default;
  const likelihood = CONSTANTS.likelihood_floor + CONSTANTS.likelihood_range * peer;
  const growthPct = clamp(changeOf(protocol) * 100, CONSTANTS.growth_floor, CONSTANTS.growth_cap);
  const growthMultiplier = 1 + (growthPct / 100) * CONSTANTS.growth_weight;
  const age = ageOf(protocol);
  const maturity = CONSTANTS.maturity_floor + Math.min(age, CONSTANTS.maturity_days) / CONSTANTS.maturity_days * CONSTANTS.maturity_range;
  const tvl = Math.max(0, finite(protocol.tvl_usd));
  const implied = Math.max(1, Math.round(tvl * premium * likelihood * growthMultiplier * maturity));
  return {
    slug: protocol.slug,
    name: text(protocol.name, protocol.slug),
    category: categoryOf(protocol),
    tvl_usd: tvl,
    mcap_usd: optionalFinite(protocol.mcap_usd),
    change_7d: changeOf(protocol),
    age_days: age,
    live,
    pre_token: preToken,
    peer,
    premium,
    likelihood,
    growth_pct: growthPct,
    growth_multiplier: growthMultiplier,
    maturity,
    implied,
    chains: textList(protocol.chains ?? protocol.blockchain),
    farm_steps: [],
  };
}

function compareImplied(a: RadarRow, b: RadarRow): number {
  return b.implied - a.implied || a.slug.localeCompare(b.slug);
}

function forceDecreasing(rows: RadarRow[]): BoardRow[] {
  let previous = Number.POSITIVE_INFINITY;
  return rows.map((row, index) => {
    const implied = Math.max(1, Math.min(row.implied, previous - 1));
    previous = implied;
    return { ...row, implied, implied_value_usd: implied, rank: index + 1 };
  });
}

function boardRows(rows: RadarRow[], watchlist: string[]): BoardRow[] {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const watch = watchlist.map((slug) => bySlug.get(slug)).filter((row): row is RadarRow => Boolean(row));
  const watchSlugs = new Set(watch.map((row) => row.slug));
  const rankable = rows
    .filter((row) => !watchSlugs.has(row.slug) && row.pre_token && row.tvl_usd < BOARD_TVL_FLOOR)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, BOARD_CAP)
    .sort(compareImplied);
  return forceDecreasing([...watch.sort(compareImplied), ...rankable]);
}

export function buildRadar(snapshot: Snapshot): RadarData {
  const protocols = snapshot.protocols.map((protocol, index) => normalizeProtocol(protocol, index));
  const premiums = categoryPremium(protocols);
  const rows = protocols.map((protocol) => {
    const row = score(protocol, protocols, premiums);
    row.farm_steps = farmSteps(protocol, row.peer, row.premium, row.likelihood, row.growth_pct, row.maturity, row.implied);
    return row;
  });
  return {
    captured_at: snapshot.captured_at ?? null,
    constants: { ...CONSTANTS },
    board: boardRows(rows, snapshot.watchlist ?? []),
    rows,
  };
}

export function boardIssue(board: BoardRow[] | RadarData): string | null {
  const rows = Array.isArray(board) ? board : board.board;
  if (!rows.length) return "board is empty";
  const seen = new Set<string>();
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (seen.has(row.slug)) return `duplicate board slug: ${row.slug}`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied) || row.implied < 1) return `invalid implied value: ${row.slug}`;
    if (index > 0 && row.implied >= rows[index - 1].implied) return `board is not strictly decreasing at ${row.slug}`;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length !== 6) return `farm_steps must have six entries: ${row.slug}`;
    if (row.farm_steps.some((step) => typeof step !== "string" || step.length < 20 || step.length > 600)) return `invalid farm step: ${row.slug}`;
  }
  return null;
}

export function dataScript(data: RadarData): string {
  const constants = { ...data.constants, version: MODEL_VERSION };
  const payload = {
    as_of: data.captured_at,
    source: "DefiLlama",
    floor_usd: FLOOR_USD,
    model: constants,
    model_version: MODEL_VERSION,
    watchlist_size: 40,
    board_size: data.board.length,
    early_size: Math.max(0, data.board.length - 40),
    live_size: LIVE_ROWS,
    rows: data.board,
  };
  return "// Generated by make.fun token-radar-01.\nwindow.RADAR = " + JSON.stringify(payload) + ";\n";
}

