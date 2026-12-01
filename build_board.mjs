#!/usr/bin/env node
// make.fun bounty token-radar-01 — watchlist engine
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const API = "https://api.llama.fi/protocols";
const SNAPSHOT = process.argv[2];
let snapshot, snapshotSource, snapshotAt;

if (SNAPSHOT) {
  snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  snapshotSource = SNAPSHOT;
} else {
  snapshot = JSON.parse(execFileSync("curl", ["-sSL", "--max-time", "30", API], { maxBuffer: 32 * 1024 * 1024 }).toString());
  snapshotSource = API;
}
snapshotAt = new Date().toISOString();

const rows = snapshot.map((p) => ({
  slug: String(p.slug ?? "").trim(),
  name: String(p.name ?? "").trim(),
  category: String(p.category ?? "Other").trim(),
  chains: Array.isArray(p.chains) && p.chains.length ? p.chains : [p.chain ? String(p.chain) : "Unknown"],
  tvl: Number(p.tvl) || 0,
  change7d: Number(p.change_7d) || 0,
  symbol: (String(p.symbol ?? "").trim() || "").toUpperCase(),
  listedAt: p.listedAt ?? null,
}));
const hasToken = (r) => r.symbol.length > 0 && r.symbol !== "-" && !/^(NULL|NONE)$/i.test(r.symbol);

const EXCLUDED_CATEGORY = new Set([
  "Liquid Staking", "Liquid Restaking", "Restaking", "Restaked BTC", "Restaked ETH",
  "Wrapped", "Stablecoin Wrapper", "Bridge", "Canonical Bridge", "Cross Chain Bridge",
  "Bridge Aggregator", "Bridge Aggregators", "Basis Trading", "Chain", "CEX",
  "Decentralized BTC", "Anchor BTC", "CeDeFi",
]);
const WRAPPED_NAME = /\b(w|cb|st|r|os|lb|bk|ms)?(staked|wrapped|tokenized|restaked)?(btc|eth|usdt|usdc|usde|dai|lido|coin|gold)\b|^(w|s|r|c|b|m)?(steth|wbtc|cbeth|weth|oseth|lsd|lndo|uni)\b/i;
const excludedCat = (r) => EXCLUDED_CATEGORY.has(r.category) || /wrapped|staked|restaked|w[sd]?token/i.test(r.category);
const isWrappedProduct = (r) => excludedCat(r) || WRAPPED_NAME.test(r.name) || WRAPPED_NAME.test(r.slug);

// no token of its own, and not a wrapped/staked product of a protocol that already trades
const candidates = rows.filter((r) => r.slug && !hasToken(r) && !isWrappedProduct(r));

const byCategory = new Map();
for (const r of rows) {
  if (!byCategory.has(r.category)) byCategory.set(r.category, { total: 0, tokened: 0 });
  const b = byCategory.get(r.category);
  b.total++;
  if (hasToken(r)) b.tokened++;
}
const peerTokenRatio = (cat) => {
  const b = byCategory.get(cat);
  if (!b || b.total === 0) return 0.3;
  return Math.min(0.98, Math.max(0.05, b.tokened / b.total));
};

const CATEGORY_PREMIUM = {
  "Stablecoin Issuer": 2.6, CDP: 2.4, "Dual-Token Stablecoin": 2.3, "Partially Algorithmic Stablecoin": 2.1,
  Lending: 2.0, "Uncollateralized Lending": 1.8, "Collateral Markets": 1.9, "Secondary Debt Markets": 1.6,
  "Staking Pool": 1.7, "Chain Bribes": 2.2, "Governance Incentives": 2.0, "ve-Incentive Automator": 1.9,
  Dexs: 1.4, "DEX Aggregator": 1.3, "Perps Aggregator": 1.5, Derivatives: 1.6, Options: 1.5,
  Yield: 1.2, "Yield Aggregator": 1.3, "Liquidity Manager": 1.2, "Liquidity Automation": 1.1,
  "Prediction Market": 1.8, "Interest Rate Derivatives": 1.4, Synthetics: 1.5, "Options Vault": 1.3,
  "AI Agents": 1.9, "Decentralized AI": 1.8, "Developer Tools": 1.7, Domains: 1.6,
  "Identity & Reputation": 1.9, Wallets: 1.7, "Trading App": 1.5, "Portfolio Tracker": 1.4,
  MEV: 1.8, "Block Builders": 1.7, Oracle: 1.6, Insurance: 1.4, "Reserve Currency": 1.5,
  Launchpad: 1.8, "NFT Launchpad": 1.4, "Onchain Capital Allocator": 1.5, "Treasury Manager": 1.4,
  RWA: 1.6, "Physical TCG": 1.2, DePIN: 1.5, Gaming: 1.2, "Telegram Bot": 1.1,
  "Yield Lottery": 0.9, SoFi: 1.0,
};
const PREMIUM_DEFAULT = 1.25;
const momentum = (r) => {
  if (r.change7d >= 0.25) return 1.35;
  if (r.change7d >= 0.08) return 1.15;
  if (r.change7d >= -0.05) return 1.0;
  if (r.change7d >= -0.2) return 0.85;
  return 0.7;
};

function farmPlan(r, premium, peer) {
  const chain = r.chains[0] ?? "the deployed chain";
  const c = r.category;
  const open = [
    `Onboard on ${chain}: deploy a funded wallet and complete the protocol's first real action end to end (register, allow, stake or post collateral as the app requires).`,
    `Build standing activity in ${r.name}: keep ${c === "Staking Pool" || c === "Staking Rental" ? "a stake" : "a live position"} alive so the protocol records you as a holder of record from day one.`,
  ];
  const mid =
    c === "CDP" || c === "Collateral Markets" || c === "Secondary Debt Markets"
      ? [`Post collateral early and keep utilisation active: governance weight and launch allocation are cut from collateral share and loan activity, so compound by reborrowing rather than holding one position.`]
      : c === "Stablecoin Issuer" || c === "Dual-Token Stablecoin" || c === "Partially Algorithmic Stablecoin"
        ? [`Mint, hold and circulate the stable through real flows: minting volume is the metric founders price a token launch against, and a circulating holder base is what makes the launch clear.`]
        : c === "Lending" || c === "Uncollateralized Lending"
          ? [`Lend and borrow on the deepest markets, holding the protocol's underlying position (not the borrowed asset) so supply-side weight accrues to you.`]
          : c === "Chain Bribes" || c === "Governance Incentives" || c === "ve-Incentive Automator"
            ? [`Concentrate incentives: route every vote, lock and bribe through one identity so the governance-weight snapshot names you.`]
            : [`Accumulate category weight: ${c} protocols cut launches from trading volume, liquidity share and fee contribution, so hold through the whole week rather than exiting the daily high.`];
  const tail = [
    `Hold to the snapshot: founders take one address-weighted snapshot before a token, so consolidate into a single address and stop churning weeks before any announce.`,
    `Peer evidence: ${Math.round(peer * 100)}% of ${c} protocols already issue a token${premium >= 1.9 ? ", and this category pays the highest launch premium in the board" : ""}, so a launch here is expected rather than speculative.`,
    `Risk: entry costs real capital and ${r.name} may never launch; size the position so an illiquid exit loses only the fee paid.`,
  ];
  return [...open, ...mid, ...tail];
}

const scored = candidates
  .filter((r) => r.tvl >= 200_000)
  .map((r) => {
    const peer = peerTokenRatio(r.category);
    const premium = CATEGORY_PREMIUM[r.category] ?? PREMIUM_DEFAULT;
    const implied = r.tvl * peer * premium * momentum(r);
    return {
      slug: r.slug, name: r.name, category: r.category,
      chains: r.chains.slice(0, 4),
      tvlUsd: Math.round(r.tvl),
      change7d: +r.change7d.toFixed(4),
      peerTokenRatio: +peer.toFixed(3),
      categoryPremium: premium,
      momentumFactor: momentum(r),
      impliedLaunchValueUsd: Math.round(implied),
      farmPlan: farmPlan(r, premium, peer),
    };
  })
  .sort((a, b) => b.impliedLaunchValueUsd - a.impliedLaunchValueUsd);

const board = {
  meta: {
    competition: "token-radar-01",
    title: "Build the best token launch radar",
    snapshotSource, snapshotAt,
    protocolsTracked: rows.length,
    tokenedProtocols: rows.filter(hasToken).length,
    watchlistRows: scored.length,
    formula: "impliedLaunchValueUsd = tvlUsd * peerTokenRatio * categoryPremium * momentumFactor",
    exclusions: [...EXCLUDED_CATEGORY].join(", "),
    minimumTvlUsd: 200_000,
  },
  rows: scored,
};
mkdirSync("makefun-token-radar", { recursive: true });
writeFileSync("makefun-token-radar/board.json", JSON.stringify(board, null, 1));
console.log(`protocols tracked      ${rows.length}`);
console.log(`already carry a token  ${rows.filter(hasToken).length}`);
console.log(`watchlist rows emitted  ${scored.length}`);
console.log(`\nrank  impliedUSD      tvlUSD      peer  prem  name [category]`);
scored.slice(0, 15).forEach((s, i) => {
  console.log(String(i + 1).padStart(4) + "  " + s.impliedLaunchValueUsd.toLocaleString().padStart(13) + "  " + s.tvlUsd.toLocaleString().padStart(13) + "  " + String(s.peerTokenRatio).padStart(5) + "  " + String(s.categoryPremium).padStart(4) + "  " + s.name.slice(0, 34).padEnd(36) + " [" + s.category + "]");
});
