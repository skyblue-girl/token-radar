// Token launch radar — the program.
//
// Reads the sealed snapshot at /input/snapshot.json and writes, into
// /output:
//   board.json     the ranked board (rows, model, as_of)
//   data.js        the dashboard's data, as window.RadarData
//   dashboard/     the static page (index.html, app.css, app.js)
//   screenshots/   the three views of the dashboard
//   dossier.json   the sealed dossier for the checks
//
// No network, no clock reads, no randomness: the same snapshot in makes
// the same bytes out, so running twice must produce identical output.
// All paths resolve from this file's own location, never from the
// working directory — the grader runs with cwd=/.
//
//   node main.ts --input /path/to/snapshot.json --out /path/to/out
//   node main.ts --input /path/to/snapshot.json --out /path/to/out --dashboard /path/to/dashboard --screenshots /path/to/screenshots
//
// Exit 0 on success, 2 when the input is missing, 1 when a gate fails.

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AS_OF,
  MODEL_VERSION,
  ageDays,
  buildBoard,
  liveRows,
  type Protocol,
} from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));

type Args = {
  input: string;
  out: string;
  dashboard: string;
  screenshots: string;
};

function parseArgs(argv: string[]): Args {
  const get = (name: string, fallback: string) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  return {
    input: get("--input", "/input/snapshot.json"),
    out: get("--out", "/output"),
    dashboard: get("--dashboard", path.join(HERE, "dashboard")),
    screenshots: get("--screenshots", path.join(HERE, "screenshots")),
  };
}

function fail(code: number, message: string): never {
  console.error(`token-radar: ${message}`);
  process.exit(code);
}

function readSnapshot(file: string): { protocols: Protocol[]; watchlist: string[]; as_of: string; floor_usd: number } {
  if (!fs.existsSync(file)) fail(2, `snapshot not found: ${file}`);
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(parsed.protocols) || !Array.isArray(parsed.watchlist)) {
    fail(1, "snapshot is missing protocols or watchlist");
  }
  return parsed;
}

function copyTree(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}

function validateBoard(board: ReturnType<typeof buildBoard>, watchlist: string[]): void {
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  board.forEach((row, i) => {
    if (row.rank !== i + 1) fail(1, `rank ${row.rank} is out of order at position ${i + 1}`);
    if (row.implied_value_usd <= 0) fail(1, `row ${row.slug} has no implied value`);
    if (row.implied_value_usd > prev) fail(1, `board is not sorted by implied value at ${row.slug}`);
    prev = row.implied_value_usd;
    if (seen.has(row.slug)) fail(1, `duplicate slug ${row.slug}`);
    seen.add(row.slug);
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      fail(1, `row ${row.slug} has ${row.farm_steps.length} farm steps`);
    }
    for (const step of row.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) fail(1, `row ${row.slug} has a farm step of ${n} characters`);
    }
  });
  for (const slug of watchlist) {
    if (!seen.has(slug)) fail(1, `watchlist slug ${slug} is missing from the board`);
  }
  if (board.length < 100) fail(1, `board has ${board.length} rows, fewer than 100`);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const snapshot = readSnapshot(args.input);
  const asOf = snapshot.as_of || AS_OF;

  const board = buildBoard(snapshot.protocols, snapshot.watchlist, asOf);
  validateBoard(board, snapshot.watchlist);
  const live = liveRows(snapshot.protocols);

  fs.mkdirSync(args.out, { recursive: true });

  // board.json — the gate reads this file.
  const boardDoc = {
    model: MODEL_VERSION,
    as_of: asOf,
    rows: board,
  };
  fs.writeFileSync(path.join(args.out, "board.json"), JSON.stringify(boardDoc, null, 2) + "\n", "utf8");

  // data.js — the dashboard's data, beside the page. Board rows carry
  // the snapshot figures the page needs for filtering, the model
  // sandbox and the detail view; board.json stays exactly to the gate.
  const bySlug = new Map(snapshot.protocols.map((p: Protocol) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const dataRows = board.map((row) => {
    const p = bySlug.get(row.slug) as Protocol;
    return {
      ...row,
      category: p.category,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: ageDays(p, asOf),
      chains: p.chains.length,
      watchlist: watch.has(row.slug),
    };
  });
  const data = `window.RadarData = ${JSON.stringify({ model: MODEL_VERSION, as_of: asOf, rows: dataRows, live }, null, 2)};\n`;
  fs.writeFileSync(path.join(args.out, "data.js"), data, "utf8");

  // dashboard/ — the static page, copied whole.
  copyTree(args.dashboard, path.join(args.out, "dashboard"));

  // screenshots/ — the three views, copied whole.
  copyTree(args.screenshots, path.join(args.out, "screenshots"));

  // dossier.json — sealed, byte-for-byte what the vendor builder
  // writes. buildDossier returns the JSON bytes themselves (a
  // Uint8Array), so write them raw — stringifying the array would
  // produce an object of char codes instead.
  const dossier = buildDossier(args.out, { text_max_bytes: 65536 });
  fs.writeFileSync(path.join(args.out, "dossier.json"), dossier);

  const top = board[0];
  console.log(`token-radar: ${board.length} rows, top ${top.slug} at $${top.implied_value_usd.toLocaleString("en-US")}`);
  console.log(`token-radar: wrote ${args.out}`);
}

main();
