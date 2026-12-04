# BeatBond: Live Loop Proof

**Run date:** 2026-12-04 (UTC) · **Result: FULL LOOP SUCCESS**: heartbeat stopped, the Reactive
contract detected the stale heartbeat on its own, and the bond paid the customer automatically.
No human touched the payout path.

## The bond

| Field | Value |
|---|---|
| Bond ID | **1** |
| Provider (deployer) | `0xc185C8bea8A9deE0605190411eD9D9dD67D3c12b` |
| Beneficiary (customer) | `0x3622fC18e57d4ADea145A4d411FA94c0135435F0` (Jackson's wallet) |
| Amount | 0.005 ETH (5,000,000,000,000,000 wei) |
| Heartbeat window | 120 seconds |
| Period | 3,600 seconds (period end 1796396669 = 2026-12-04 15:04:29 UTC) |
| Final vault state | amount 0, status **1 (Breached)** |
| Final RC state | lastBeat 1796393204, triggered **true** |

## Contracts

| Contract | Chain | Address |
|---|---|---|
| Heartbeat | Base Sepolia (84532) | `0x9Ea0C192b3f97370b89cE8539A255cb25cDfeA76` |
| BeatBondReactive | Reactive Lasna (5318007) | `0x9Ea0C192b3f97370b89cE8539A255cb25cDfeA76` |
| BondVault | Base Sepolia (84532) | `0xB2949354Bbb6e09C68935CeB3709d013016a7A05` |

## Setup transactions

| Step | Chain | Tx |
|---|---|---|
| `resume()` (RC was paused) | Lasna | `0x53062f6e289cdb33c43b2c5cfb5775765827f2d970c6604873d63fdc0efb3f46` |
| `createBond(beneficiary, 120, 3600)` + 0.005 ETH | Base Sepolia | `0x1365e0e954b80bf74c403f671c3d283cd8cf3a0de909ab62db6ed03e997c92e3` |
| `registerBond(1, 120, periodEnd)` | Lasna | `0xa30a1120b189a7b59b577796bbbbbf3cdbd4d7f30d5afa47e0698039167d30c6` |
| `registerPinger(1)` | Base Sepolia | `0x2aa5cf1663890d47dffef334d479a8f1325e68c80814ef7e5c9881efdd07ac60` |

## The heartbeats (origin events, Base Sepolia)

| # | Timestamp (UTC) | Unix | Tx |
|---|---|---|---|
| 1 | 2026-12-04 14:05:09 | 1796393109 | `0x1b1c6e057d3d93db8ace7e27648f1647fc6c0052a0d848b27c0abffbe1675474` |
| 2 | 2026-12-04 14:05:40 | 1796393140 | `0x9b2277cf3f3e72a439010b19173dd1ac180fb088e6dd407070556bd35cd06d23` |
| 3 | 2026-12-04 14:06:12 | 1796393172 | `0x7615413bd6db78e5f07b2933746cbbfa566dd1fcd5aa8e20c98c0cd97985781c` |
| 4 (last) | 2026-12-04 14:06:44 | 1796393204 | `0x9b14cc88cd8416730dca320c1dc27a62b009d62dfa76f20824483cfc4d78e2b6` |

Then the pings **stopped**. Window expiry: last ping + 120 s = **2026-12-04 14:08:44 UTC** (1796393324).

## The 3 proof hashes

1. **Origin heartbeat event (Base Sepolia)**: the last `Heartbeat` ping:
   `0x9b14cc88cd8416730dca320c1dc27a62b009d62dfa76f20824483cfc4d78e2b6`
   https://sepolia.basescan.org/tx/0x9b14cc88cd8416730dca320c1dc27a62b009d62dfa76f20824483cfc4d78e2b6

2. **Reactive transaction (Lasna)**: the Cron10 reaction that emitted `BreachTriggered`
   (lastBeat 1796393204, window 120) and requested the callback, at **14:08:47 UTC**, block 9938851:
   `0xb373d9861e3c5c3017f79b8347b7ff89685486454731d6c1a383dfdd8195569f`
   https://lasna.reactscan.net/tx/0xb373d9861e3c5c3017f79b8347b7ff89685486454731d6c1a383dfdd8195569f

3. **Payout callback (Base Sepolia)**: the callback-proxy delivery of `BondVault.payBreach`,
   emitting `PayoutReceipt(bondId 1, beneficiary, 0.005 ETH, 1796393328)`, at **14:08:48 UTC**, block 67357300:
   `0x26b7a3174dff0015abf4250043835a25facb2b19942d13831674b14eda2e2e66`
   https://sepolia.basescan.org/tx/0x26b7a3174dff0015abf4250043835a25facb2b19942d13831674b14eda2e2e66

## Money check (beneficiary balance, Base Sepolia)

| | Wei | ETH |
|---|---|---|
| Before the loop | 260,605,872,244,956,508 | 0.260605872244956508 |
| After the payout | 265,605,872,244,956,508 | 0.265605872244956508 |
| **Delta** | **+5,000,000,000,000,000** | **+0.005 ETH exactly** |

The full bond amount landed with the beneficiary; nothing was skimmed.

## Latency

| Measure | Value |
|---|---|
| Last ping → payout callback | **124 s** (120 s of it is the agreed window itself) |
| Window expiry → breach detected on Lasna | **3 s** (next Cron10 tick) |
| Window expiry → payout landed on Base | **4 s** |

## Shutdown state

After the payout the Reactive contract was paused again to stop cron billing:
`pause()` tx `0x289fc1835b32dc7857fcb73e45bd8c93a943be4cc5dda69519226ab54cdd5398` (Lasna),
`paused()` verified **true**, RC lREACT balance at pause: **1.5623625 lREACT**.

## Notes from the run

- One tooling hiccup, no chain impact: the first config read of `periodEnd` picked up cast's
  `[1.796e9]` annotation, so `registerBond` was re-sent with the clean value; only one bond exists.
- The public Base Sepolia RPC limits `eth_getLogs` to a 200-block range, so the `PayoutReceipt`
  log was retrieved via the PublicNode Base Sepolia endpoint instead; the callback tx receipt
  (status 1, events from the vault and the callback proxy `0x476F44b1…3585`) confirms the delivery path.
