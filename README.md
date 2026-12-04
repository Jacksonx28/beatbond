# BeatBond — site (working copy)

Working copy of the BeatBond site as delivered by Codex (deployed at
https://beatbond-live.vercel.app) plus Muse's fixes, kept in
`~/workspace/reactive-omni-buildathon/codex-site/`.

**The GitHub repo does not exist yet.** `Jacksonx28/beatbond` still returns
404 on the public API (checked 2026-12-04 00:37 and again ~01:00 WAT).
This copy was fetched from the live Vercel deployment's public pages and
assets. On Dec 4, create the real repo from this directory and push it; do
not treat the Vercel deployment as the source of truth.

**Rebased ~01:00 WAT Dec 4:** Codex pushed a second version after the
00:37 fetch (Manrope font, Font Awesome icons, mobile nav drawer, a new
Signal relay panel with staged Lasna/Base Sepolia animation, `data-route`
renamed `home` → `index`). This copy is the second version, with all fixes
below re-applied on top of it. The first version's files (Geist font,
`signal.js`/`signal.css`) are gone.

## Lineage

BeatBond builds on DownProof (Telegraph Season II, submitted 30 Nov 2026):
same watch / verify / act model, moved onchain so the payout is automatic.
All Reactive contracts here are new work for the Reactive Omni Buildathon.
This lineage note lives here and in the DoraHacks submission description
only. It is deliberately NOT on the public site: the site footer carries no
DownProof mention and no hackathon branding, per Jackson's decision
(2026-12-04 00:31 WAT).

## What Codex delivered

Five pages (Overview, Monitor, Create bond, Receipts, Protocol) with a
working sample/demo simulation: live bond panel with pulsing heartbeat,
seconds since last beat, breach countdown, stop-the-heartbeat demo control,
create-bond form, receipts with a 3-step proof (heartbeat event, Reactive
transaction, payout callback), how-it-works, full OG/Twitter tags, wallet
connect with Base Sepolia switching, a Signal relay panel that animates
the heartbeat → Lasna check → vault payout path, and a config scaffold.
The demo is honest and clearly labelled as sample data everywhere.

## What Muse fixed / added (night of Dec 3-4)

- Footer: removed the "Builds on DownProof" line and the "Reactive Omni
  Buildathon · Set It and Forget It" line from all five pages.
- `lib/config.js`: pasted the real compiled ABIs (BondVault, Heartbeat,
  BeatBondReactive from `beatbond/out/`), added the Heartbeat contract
  entry, and added the `live` flag. Addresses are still `null` until the
  Dec 4 deployment. No fake addresses anywhere.
- `lib/chain.js` (new): dependency-free JSON-RPC client for Base Sepolia
  and Lasna. Function selectors and event topics computed from the compiled
  ABIs with `cast keccak`. Reads bonds and event logs; sends transactions
  through the connected wallet only.
- `lib/live.js` (new): live-mode data layer. Reads real bonds and receipts
  from chain and shapes them into the same records the demo uses, so the
  monitor, create form and receipts list work unchanged. Receipts carry the
  real 3-hash proof where the chain has it. Includes `createLiveBond`,
  `withdrawLiveBond`, `startLiveHeartbeat` and `pingLiveBond`.
- `app.js`: live mode wiring. When all three addresses are set, the site
  reads bonds/receipts from chain (5s refresh), the create form sends a
  real `createBond` transaction, the monitor shows chain time and the last
  onchain heartbeat, and the demo controls are replaced by a real "Send
  heartbeat" ping button and a real withdraw. Sample receipts are never
  shown as real transactions. With addresses unset, the sample demo runs
  exactly as Codex shipped it.
- `styles.css`: smallest meta labels on phones lifted to 14px minimum.
- `og:url` on each subpage now matches its own canonical URL.

## Deploy order (Dec 4, Jackson signs in Rabby)

1. Heartbeat → 2. BeatBondReactive (Lasna) → 3. BondVault (Base Sepolia)
   → 4. `setCallback` on the Reactive contract → 5. fund the Reactive
   contract with lREACT (via the Sepolia ETH faucet swap, generously;
   underfunded contracts accrue debt and the loop suspends).
2. Create the GitHub repo `Jacksonx28/beatbond` from this directory and
   push. Point Vercel at it (the `beatbond-seven` deployment is Codex's
   throwaway; the real site should deploy from the repo).
3. Paste the three deployed addresses into `lib/config.js` (vault,
   heartbeat, reactive). Set `logsFromBlock` to the deployment block to
   speed up receipt reads.
4. Run the live loop: create a bond from wallet 0x3622…35F0, register the
   pinger, ping, stop the pinger, watch the Lasna cron fire and the payout
   land. Capture the three hashes (origin heartbeat tx, Lasna reactive tx,
   Base Sepolia callback tx) from Reactscan.
5. Film the demo (under 3 min), then submit on DoraHacks linking build
   52720, track Set It and Forget It, with the lineage note in the
   description.

## Test locally

```sh
cd ~/workspace/reactive-omni-buildathon/codex-site
python3 -m http.server 8137
# open http://localhost:8137/ — sample mode until addresses are set
```

## Still open

- Repo creation + push (Jackson/Codex).
- Contract deployment + addresses in config (Jackson signs).
- First live loop + demo video + DoraHacks submission (Dec 4).
- Trademark / other-TLD check for BeatBond (accepted caveat at pick time).
