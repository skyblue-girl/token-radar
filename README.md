# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/skyblue-girl/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/skyblue-girl/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar reads a sealed snapshot of every protocol DefiLlama tracks, finds the ones that record no token and are not a wrapped, staked or bridged product of one that trades, ranks them by what their launch would be worth, and presents the board as a static dashboard with a model sandbox and a seven-step farm plan per protocol.

## How it works

- **Pre-token.** A protocol records no token when the snapshot carries no market cap, no Gecko id and no symbol for it. That is the only test, and it is the snapshot's own record.
- **Not a product of a token that trades.** Bridges, liquid staking and restaking, stablecoin wrappers, CEX venues, versioned names, wrapped or staked names and exchange names are out — each is a product of a token that already trades. The same rule the house used for its watchlist is applied to every row, not just the floor.
- **Implied value (model radar-2).** TVL × a size multiplier that tapers with size (small protocols launch near full value, giants are already priced by their TVL) × a growth multiplier from the seven-day change, clamped so one wild week cannot carry a protocol × a maturity multiplier that rises with age on record and saturates after about three years × a small chain multiplier, capped. No names are hardcoded; the model does the ranking.
- **The board.** 196 rows: the whole 40-protocol watchlist, plus every other rankable protocol the snapshot carries, below the watchlist floor and above it. Top of the board: Steakhouse Financial at $1.41B implied, Sentora Curator at $1.28B, Gauntlet at $902M.
- **Farm plans.** Every row carries seven steps with a cost and a time, built from the protocol's own category and chains: a fresh wallet, a capital step, a weekly repeat, a 30-day hold, a points check, a gas note, a farm log.
- **Dashboard.** A static page with no network: search, category and chain filters, watchlist-only toggle, sortable columns, a live-token tab for comparison, a detail view per protocol with the full model breakdown, and a model sandbox — move a slider and every implied value and rank recomputes live from the same snapshot figures.

Implied value is a model, not a price. Nothing here is financial advice, and no protocol on the board has announced a token.

## Run it

```sh
node main.ts --input /input/snapshot.json --out /output
```

Node 22, standard library only, no network. Reads the sealed snapshot, writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and the sealed `dossier.json` into the output directory. The same snapshot in makes the same bytes out — run it twice and the outputs are byte-identical. Exit 0 on success, 2 when the input is missing, 1 when a gate fails.

---

<sub>Entered on [make.fun](https://make.fun/?ref=p80qjqrw&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
