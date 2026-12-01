# BUILD.md — the token-radar-01 entry, spec an agent implements
# Competition: make.fun token-radar-01 "Build the best token launch radar".
# The entry is a public GitHub repo. main.ts (Node 22, stdlib only) reads the sealed snapshot,
# scores every pre-token protocol, writes the ranked board, the dashboard data, and the dossier.

## What the entry must do (from token-radar-01-kit/RULES.txt)
- main.ts reads the snapshot from `--input <file|dir>` (or /input/snapshot.json), writes:
  - /output/board.json = { rows: [...] }
  - /output/data.js = window.RADAR={...};
  - copies dashboard/ and screenshots/ to /output, writes /output/dossier.json via vendor/makefun-board.ts buildDossier.
- board.json rows: 100..4000; each row slug (a snapshot protocol), name, rank (exactly 1..N once),
  implied_value_usd (positive whole, <= 1e14), farm_steps (3..12 strings, each 20..600 chars).
- implied_value_usd must NOT rise as rank ascends (rank 1 = most valuable); values not all equal.
- Every watchlist slug (snapshot.watchlist) must appear; at least 60 rows must be outside the watchlist.
- dashboard/: index.html + >=1 .css + >=1 .js, <=400 files, <=4 MiB, no http(s) in any attribute/CSS/import;
  total dashboard source < 64 KB; renders with no network.
- screenshots/: exactly 3 PNGs (board, a detail view, a filtered view), 300..350 KB each if possible.
- Node >= 22.18; the model must be data-driven, never special-casing protocol names.

## The model (lib/model.ts) — implement exactly
Snapshot protocol fields: slug,name,category,chains,tvl_usd,change_7d,mcap_usd,listed_at,gecko_id,symbol.
Pre-token = mcap_usd===null && gecko_id===null && symbol===null. change_7d is a RATIO (0.05 = 5%).
Per category (category null -> ""):
  peer   = (live protocols in category) / (protocols in category); live = NOT pre-token.
  premium = median( mcap_usd / tvl_usd ) over the category's live protocols with tvl_usd>0,
            clamped to [0.4, 4.0]; if none, 1.25.
Per protocol:
  likelihood = 0.3 + 0.7 * peer
  growth_pct = clamp( change_7d * 100, -60, 120 )          // percent, ratio->%
  growth_mult = 1 + growth_pct/100 * 0.6
  age_days = floor( (as_of - listed_at)/day ) or null
  maturity = 0.5 + min(age_days ?? 365, 1095)/1095 * 0.5
  implied = max(1, round( tvl_usd * premium * likelihood * growth_mult * maturity ))
Board: watchlist slugs first, then pre-token protocols with tvl_usd < floor (floor_usd=5e7), rankable
(not category CEX, name not ending in a version marker), by tvl desc, up to 240. Sort all by implied desc
(tie: slug asc). Then force strictly decreasing implied values (implied[i] = max(1, min(implied[i], implied[i-1]-1))).
farm_steps: 6 strings, each 20..600 chars, from the protocol's category/chains/TVL/age (see starter for the
exact six steps). Keep the exports main.ts imports: parseSnapshot, buildRadar, boardIssue, dataScript,
and the types Snapshot, SnapshotProtocol, BoardRow, RadarRow, RadarData, LiveRow, ModelConstants.
RadarRow carries farm_steps so the page can render the plan.

## The dashboard (dashboard/index.html, app.css, app.js) — implement fresh, static, no network
Reads ../data.js (window.RADAR). Dark theme, purple/green (Solana/USDC) accents. Renders:
- header: title "Token Launch Radar", subtitle "N pre-token protocols ranked · snapshot <as_of> · floor $.. · model <version>",
  and a model box showing the formula and constants.
- a category-mix bar (top categories by row count).
- controls: Category select, Minimum TVL select, Sort select (rank/implied/TVL/peer/age), a search box, a row count.
- the board table: #, protocol (name + slug), category + chains chips, TVL, 7d %, implied value (with a bar),
  peer tokenized %, launch premium x. Clicking a row opens a detail drawer.
- a detail drawer (right side): name, slug, rank, implied value, TVL, peer %, premium, likelihood, age,
  category/chains, and the farm steps as an ordered list.
- a model sandbox: three sliders (growth weight, peer floor, premium factor) that re-price the shown implied
  values client-side using the same formula (change_7d as ratio -> percent).
- hash routing: #/<slug> opens a detail, #filter=<category> applies that filter (for screenshots).
Keep the whole dashboard source (html+css+js) well under 64 KB and with no http(s) reference anywhere.

## Screenshots (headless Chrome), saved to screenshots/
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu
  --hide-scrollbars --window-size=1440,1024 --virtual-time-budget=5000
  --screenshot=<repo>/screenshots/1-board.png      <repo>/out/dashboard/index.html
  --screenshot=<repo>/screenshots/2-detail.png     <repo>/out/dashboard/index.html#/<top-slug>
  --screenshot=<repo>/screenshots/3-filtered.png   <repo>/out/dashboard/index.html#filter=<a-category>
Each 300..350 KB if possible (adjust window-size/scale if needed).

## Verify (must all pass, then commit and push)
1. rm -rf out && MAKEFUN_OUTPUT_DIR=out node main.ts --input token-radar-01-kit/input/snapshot.json
2. board.json: rows in [100,4000]; ranks exactly 1..N; implied non-increasing; all watchlist slugs present;
   >=60 rows outside watchlist; every farm_steps length in [20,600]; row count 3..12 per row.
3. grep -E 'http://|https://' dashboard/* -> nothing.
4. wc -c dashboard/* total < 65536.
5. screenshots/ has 3 files, 100 KB..500 KB each.
6. git add -A && git commit && git push.

## Do NOT touch
makefun-keypair.json, token-radar-01-kit/, out/ (regenerate), board.json at repo root (old, remove it),
build_board.mjs (remove it). gitignore must keep makefun-keypair.json and token-radar-01-kit/ out.
