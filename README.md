# BeatBond

**Your service's heartbeat, backed by money.**

A service provider locks a bond in a vault on Base Sepolia. The service sends a heartbeat every few seconds. A Reactive contract on Lasna watches the heartbeat and a timer. If the heartbeat goes silent past the agreed window, the contract fires on its own and the vault pays the customer automatically, in seconds. No claim form, no argument, no one pressing a button.

Built for the Reactive Omni Buildathon on DoraHacks, track: Set It and Forget It.

- Live site: https://beatbond-live.vercel.app
- Full loop proof: [LOOP_PROOF.md](LOOP_PROOF.md)

## Status: live and proven

The full loop has run end to end on testnet. On 4 Dec 2026, bond BB-001 (0.005 ETH, 120 second heartbeat window) stopped pinging. Lasna detected the breach 3 seconds after the window expired, and the payout landed on Base Sepolia 4 seconds after expiry. The beneficiary received exactly +0.005 ETH. No human touched the payout path.

## The 3 proof hashes (bond BB-001)

1. Last heartbeat (Base Sepolia):
   `0x9b14cc88cd8416730dca320c1dc27a62b009d62dfa76f20824483cfc4d78e2b6`
   https://sepolia.basescan.org/tx/0x9b14cc88cd8416730dca320c1dc27a62b009d62dfa76f20824483cfc4d78e2b6
2. Reactive decision on Lasna (BreachTriggered, 3s after expiry):
   `0xb373d9861e3c5c3017f79b8347b7ff89685486454731d6c1a383dfdd8195569f`
   https://lasna.reactscan.net/tx/0xb373d9861e3c5c3017f79b8347b7ff89685486454731d6c1a383dfdd8195569f
3. Payout callback (Base Sepolia, 4s after expiry):
   `0x26b7a3174dff0015abf4250043835a25facb2b19942d13831674b14eda2e2e66`
   https://sepolia.basescan.org/tx/0x26b7a3174dff0015abf4250043835a25facb2b19942d13831674b14eda2e2e66

Full detail, setup transactions, every heartbeat, the balance check and latency table: [LOOP_PROOF.md](LOOP_PROOF.md).

## Contracts

| Contract | Chain | Address |
|---|---|---|
| Heartbeat | Base Sepolia (84532) | `0x9Ea0C192b3f97370b89cE8539A255cb25cDfeA76` |
| BeatBondReactive | Reactive Lasna (5318007) | `0x9Ea0C192b3f97370b89cE8539A255cb25cDfeA76` |
| BondVault | Base Sepolia (84532) | `0xB2949354Bbb6e09C68935CeB3709d013016a7A05` |

Sources are in `contracts/` (BondVault.sol, Heartbeat.sol, BeatBondReactive.sol), built with Foundry against the Reactive omni library in `lib/`.

## How it works

1. The provider creates a bond in BondVault: beneficiary, heartbeat window, bond period, and the ETH locked.
2. The bond is registered with BeatBondReactive on Lasna, and the service starts pinging the Heartbeat contract on Base Sepolia.
3. BeatBondReactive subscribes to the heartbeat events and to a Lasna cron timer. Each tick, it checks the last ping against the window.
4. If the window expires with no ping, it emits BreachTriggered and requests a callback. The callback proxy delivers `payBreach` to BondVault, which pays the beneficiary the full bond amount and emits a PayoutReceipt.
5. The site reads the chain directly: live bond state, heartbeat age, and a receipts page listing every finished bond with its proof hashes.

## The site

Static pages at the repo root, deployed at https://beatbond-live.vercel.app:

- `index.html` — the story plus the live bond panel
- `monitor.html` — watch one bond: heartbeat age, countdown, signal trace
- `create.html` — create a bond (wallet on Base Sepolia)
- `receipts.html` — finished bonds with their proof hashes
- `protocol.html` — how it works, contracts, addresses

## Lineage

BeatBond builds on the same watch, verify, act model as DownProof (Telegraph Season II): DownProof proves what happened, BeatBond pays when it happens. All Reactive contracts here are new work for this buildathon.

Testnet only: Base Sepolia plus Reactive Lasna. No real funds are involved.
