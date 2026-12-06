// Token launch radar — value model "radar-2".
//
// What this model is for: a protocol with no token on record is worth
// watching because a launch would price the value it already holds. The
// implied value below is built only from the snapshot's own figures — TVL,
// seven-day change, age on record, chain count — never from a hardcoded
// list of names. Every row on the board passes the same rule the house
// used for its watchlist, applied to the fields the snapshot carries:
// no token on record, and no wrapped, staked or bridged marker.
//
// Implied value, all four factors multiplied:
//
//   size     TVL x sizeMult — a log taper, because a launch does not
//            price every dollar of TVL the same. Small protocols launch
//            at near full value; giants are already priced by their TVL.
//            sizeMult = SIZE_BASE / (1 + SIZE_TAPER x log10(TVL / $5M)),
//            floored at SIZE_FLOOR.
//   growth   1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100 x
//            GROWTH_WEIGHT — a hot week raises the launch price, a cold
//            week cuts it. Clamped, so one wild week (the snapshot's
//            largest seven-day move is +4,448%) cannot carry a protocol.
//   maturity MATURITY_FLOOR + MATURITY_RANGE x (1 - exp(-age /
//            MATURITY_TAU)) — a protocol that has run for years with no
//            token has earned the market's patience; a protocol listed
//            last month has not. Saturating, so age stops buying rank
//            after about three years.
//   chains   1 + CHAIN_BONUS x min(chains - 1, CHAIN_CAP) — reaching
//            more chains is worth a little, capped, because the
//            snapshot's widest protocol lists 176 chains and that
//            number alone is not value.

export type Protocol = {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export type FarmStep = string;

export type Row = {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: FarmStep[];
};

export const MODEL_VERSION = "radar-2";

// The snapshot's own figures: the floor for the watchlist, the smallest
// TVL the snapshot records, and the date the snapshot was taken.
export const FLOOR_USD = 50_000_000;
export const MIN_TVL_USD = 5_000_000;
export const AS_OF = "2026-11-14";

// Model constants. The dashboard's model sandbox edits exactly these
// four, and the page recomputes every implied value from them.
export const MODEL = {
  size_base: 1.0,
  size_taper: 0.35,
  size_floor: 0.25,
  growth_weight: 0.9,
  growth_floor: -75,
  growth_cap: 200,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_tau_days: 450,
  chain_bonus: 0.04,
  chain_cap: 5,
  unknown_age_days: 365,
};

// A protocol "records no token" when the snapshot carries no market cap,
// no Gecko id and no symbol for it. Say that, never "has no token".
export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// Categories that are, by their nature, products of a token that trades:
// bridges move another chain's token, liquid staking and restaking wrap
// a staked token, a stablecoin wrapper wraps a stablecoin, a CEX is a
// trading venue. The house's watchlist rule names Bridge, Canonical
// Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX; this
// list adds Cross Chain Bridge and Stablecoin Wrapper, which are the
// same thing under a different label.
export const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Cross Chain Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "Stablecoin Wrapper",
  "CEX",
]);

// Names the house's watchlist rule excludes: a version marker at the
// end, a wrapped or staked word anywhere, or an exchange name at the
// start.
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];

export function isWrappedStakedOrBridged(p: Protocol): boolean {
  if (EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSIONED_NAME.test(p.name)) return true;
  if (WRAPPED_OR_STAKED.test(p.name)) return true;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return true;
  return false;
}

// A row on the board is a protocol that records no token and is not a
// wrapped, staked or bridged product of one that trades. The watchlist
// itself is the floor: every watchlist slug is a row, whatever its
// category, because the house already judged it in.
export function isRankable(p: Protocol): boolean {
  return isPreToken(p) && !isWrappedStakedOrBridged(p);
}

export function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const listed = new Date(p.listed_at + "T00:00:00Z").getTime();
  const at = new Date(asOf + "T00:00:00Z").getTime();
  return Math.max(0, Math.floor((at - listed) / 86_400_000));
}

export function sizeMult(tvl: number, m = MODEL): number {
  const t = m.size_base / (1 + m.size_taper * Math.log10(tvl / MIN_TVL_USD));
  return Math.max(m.size_floor, t);
}

export function growthMult(change7d: number | null, m = MODEL): number {
  const g = change7d === null ? 0 : Math.min(m.growth_cap, Math.max(m.growth_floor, change7d));
  return 1 + (g / 100) * m.growth_weight;
}

export function maturityMult(age: number | null, m = MODEL): number {
  const a = age === null ? m.unknown_age_days : age;
  return m.maturity_floor + m.maturity_range * (1 - Math.exp(-a / m.maturity_tau_days));
}

export function chainMult(chains: number, m = MODEL): number {
  return 1 + m.chain_bonus * Math.min(Math.max(chains - 1, 0), m.chain_cap);
}

// The breakdown the dashboard shows under every implied value.
export type Breakdown = {
  tvl: number;
  size: number;
  growth: number;
  maturity: number;
  chains: number;
  implied: number;
};

export function breakdown(p: Protocol, asOf: string, m = MODEL): Breakdown {
  const size = sizeMult(p.tvl_usd, m);
  const growth = growthMult(p.change_7d, m);
  const maturity = maturityMult(ageDays(p, asOf), m);
  const chains = chainMult(p.chains.length, m);
  const implied = Math.max(1, Math.round(p.tvl_usd * size * growth * maturity * chains));
  return { tvl: p.tvl_usd, size, growth, maturity, chains, implied };
}

export function impliedValue(p: Protocol, asOf: string, m = MODEL): number {
  return breakdown(p, asOf, m).implied;
}

// The board: the whole watchlist, then every other rankable protocol the
// snapshot carries — below the watchlist floor and above it. The
// watchlist is a floor, never a ceiling, and a protocol the list leaves
// out is no worse a subject. Rows are ranked by implied value, ties by
// slug, so the order is deterministic.
export function buildBoard(protocols: Protocol[], watchlist: string[], asOf: string): Row[] {
  const watch = new Set(watchlist);
  const bySlug = new Map(protocols.map((p) => [p.slug, p]));
  const rows: Row[] = [];
  for (const p of protocols) {
    if (watch.has(p.slug)) {
      rows.push({ slug: p.slug, name: p.name, rank: 0, implied_value_usd: impliedValue(p, asOf), farm_steps: farmSteps(p) });
    } else if (isRankable(p)) {
      rows.push({ slug: p.slug, name: p.name, rank: 0, implied_value_usd: impliedValue(p, asOf), farm_steps: farmSteps(p) });
    }
  }
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

// The live view: the largest protocols that already trade, by market cap.
export function liveRows(protocols: Protocol[], limit = 24): {
  slug: string;
  name: string;
  mcap_usd: number;
  category: string;
  tvl_usd: number;
  change_7d: number | null;
  chains: number;
}[] {
  return protocols
    .filter((p) => p.mcap_usd !== null && p.category !== "CEX")
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number))
    .slice(0, limit)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      mcap_usd: p.mcap_usd as number,
      category: p.category,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      chains: p.chains.length,
    }));
}

// ---------------------------------------------------------------------------
// Farm plans. Seven steps, every one with a cost and a time, because a
// plan that says "use the app" is not a plan. The steps are built from
// the protocol's own category and chains, so the same protocol always
// gets the same plan and the dashboard's copy agrees with board.json.
// ---------------------------------------------------------------------------

const STEP_WALLET =
  "Make a fresh wallet for this farm alone, write the seed on paper and keep it offline. Cost: nothing but the paper. Time: 5 minutes.";
const STEP_LOG =
  "Keep a farm log: date, wallet, chain, amount in, amount out, and a screenshot of every points page. Cost: nothing. Time: 5 minutes after each step.";
const STEP_POINTS =
  "Open the protocol's own points or rewards page from its official site or docs, never from a search ad, and confirm your address is tracked. Cost: no fee. Time: 10 minutes.";

function chainNote(p: Protocol): string {
  const first = p.chains[0] || "its home chain";
  const gas: Record<string, string> = {
    Ethereum: "ETH",
    Base: "ETH",
    Arbitrum: "ETH",
    Optimism: "ETH",
    Solana: "SOL",
    BSC: "BNB",
    Polygon: "POL",
    Avalanche: "AVAX",
  };
  const token = gas[first] || "gas tokens";
  return `Hold enough ${token} on ${first} for a month of transactions, about $10 to $20, so a gas spike never strands a step mid-farm. Cost: about $10 to $20 of gas token, kept in the wallet. Time: 5 minutes.`;
}

function capitalStep(p: Protocol): string {
  const c = p.category;
  if (c === "Lending" || c === "CDP" || c === "CDP Manager" || c === "Yield" || c === "Basis Trading" || c === "RWA")
    return `Supply $100 to $500 of a blue-chip asset, borrow no more than 40% against it, and leave the position open for at least 30 days. Cost: $100 to $500 of capital, plus about $1 to $3 of gas. Time: 15 minutes to open, 30 days to season.`;
  if (c === "Dexes" || c === "DEX Aggregator" || c === "Derivatives" || c === "Options" || c === "Perpetuals" || c === "Prediction Market")
    return `Trade $25 to $100 a week on the protocol, in at least four separate weeks, and keep the volume spread across its largest markets. Cost: $25 to $100 a week of trading capital, plus about $0.50 to $2 of gas per trade. Time: 10 minutes a week.`;
  if (c === "Bridge" || c === "Canonical Bridge" || c === "Cross Chain Bridge")
    return `Bridge $50 to $200 to a second chain the protocol serves, and bridge it back a week later, so both directions are on record. Cost: $50 to $200 of capital, plus about $1 to $5 of bridge and gas fees each way. Time: 10 minutes each way, a week apart.`;
  if (c === "Liquid Staking" || c === "Liquid Restaking" || c === "Restaked BTC" || c === "Staking")
    return `Stake $50 to $250 through the protocol and hold the receipt token for at least 30 days without unstaking. Cost: $50 to $250 of capital, plus about $1 to $3 of gas. Time: 10 minutes to stake, 30 days to season.`;
  if (c === "Yield Aggregator" || c === "Onchain Capital Allocator" || c === "Risk Curators" || c === "Farm" || c === "Leveraged Farming" || c === "Liquidity Manager" || c === "Indexes")
    return `Deposit $100 to $500 into the protocol's largest vault and leave it for at least 30 days, compounding rather than withdrawing. Cost: $100 to $500 of capital, plus about $1 to $3 of gas. Time: 15 minutes to deposit, 30 days to season.`;
  if (c === "Stablecoin" || c === "Algo-Stables" || c === "Stablecoin Wrapper")
    return `Mint or hold $50 to $200 of the protocol's stablecoin for at least 30 days, and use it in one real payment or swap. Cost: $50 to $200 of capital, plus about $1 of gas. Time: 10 minutes, 30 days to season.`;
  if (c === "Launchpad")
    return `Stake the launchpad's required amount for at least 30 days and apply to one sale, even a small one, so the account shows as an active participant. Cost: the launchpad's minimum stake, plus about $1 to $3 of gas. Time: 15 minutes, 30 days to season.`;
  if (c === "Insurance")
    return `Buy the smallest cover the protocol offers on a position you already hold, and keep it until expiry. Cost: the cover premium, usually $5 to $20, plus about $1 of gas. Time: 15 minutes.`;
  if (c === "Payments")
    return `Send $25 to $100 through the protocol to a second wallet you control, in at least four separate weeks, so the account shows repeat use. Cost: $25 to $100 a week of capital, plus about $0.50 of gas per payment. Time: 5 minutes a week.`;
  if (c === "AI Agents")
    return `Run the protocol's agent or use its AI feature with $25 to $100 of capital for at least 30 days, and complete one full task end to end. Cost: $25 to $100 of capital, plus about $1 to $3 of gas. Time: 20 minutes to set up, 30 days to season.`;
  return `Use the protocol's core feature with $50 to $250 of real capital, in at least four separate weeks, and leave the position open for at least 30 days. Cost: $50 to $250 of capital, plus about $1 to $3 of gas. Time: 15 minutes to start, 30 days to season.`;
}

function weeklyStep(p: Protocol): string {
  const c = p.category;
  if (c === "Dexes" || c === "DEX Aggregator" || c === "Derivatives" || c === "Options" || c === "Perpetuals" || c === "Prediction Market")
    return `Repeat the trade every week for at least a month, a different market each time, and never wash-trade the same pair back and forth. Cost: about $1 to $2 of gas a week. Time: 10 minutes a week.`;
  if (c === "Bridge" || c === "Canonical Bridge" || c === "Cross Chain Bridge")
    return `Make one more bridge in the opposite direction after a week, so the farm shows repeat use rather than a single hop. Cost: about $1 to $5 of bridge and gas fees. Time: 10 minutes.`;
  return `Repeat the qualifying action once a week for at least four weeks, so the farm shows steady use rather than a single day's spike. Cost: about $1 to $2 of gas a week. Time: 10 minutes a week.`;
}

function holdStep(p: Protocol): string {
  const age = ageDays(p, AS_OF);
  const season = age !== null && age < 90 ? "The protocol is young, so a long hold matters more than size" : "The protocol has run a while with no token, so patience is the signal it rewards";
  return `${season}: keep the position open for at least 30 days, and do not close it for a points snapshot you cannot see coming. Cost: the capital stays put. Time: 30 days.`;
}

function farmSteps(p: Protocol): FarmStep[] {
  return [STEP_WALLET, capitalStep(p), weeklyStep(p), holdStep(p), STEP_POINTS, chainNote(p), STEP_LOG];
}
