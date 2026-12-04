// Live mode: read real bonds and receipts from chain and shape them into
// the same records the sample demo uses, so the monitor, the create form
// and the receipts list work unchanged. Only used when config.live is true
// (all three contract addresses set). Everything here is read-only except
// createLiveBond / withdrawLiveBond / pingLiveBond, which send a wallet tx.
import { contracts, live } from "./config.js";
import {
  TOPICS,
  createBondCall,
  decodeBreachLog,
  decodeHeartbeatLog,
  decodeVaultLog,
  getLogs,
  latestBlockTime,
  pingCall,
  readBond,
  readBondCount,
  registerPingerCall,
  sendTransaction,
  waitForReceipt,
  withdrawBondCall,
} from "./chain.js";

export { live };

const STATUS_LABEL = ["ACTIVE", "BREACHED", "COMPLETED"];
const shortAddress = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** All bonds ever created, newest first. Empty until contracts deploy. */
export async function fetchLiveBonds() {
  const count = await readBondCount();
  const bonds = [];
  for (let id = count; id >= 1; id--) {
    try {
      bonds.push(await readBond(id));
    } catch {
      // A bond id that reverts (should not happen for 1..count) is skipped.
    }
  }
  return bonds;
}

/** Latest Heartbeat log per bond id, from the Heartbeat contract. */
export async function fetchLastBeats() {
  const logs = await getLogs("baseSepolia", contracts.heartbeat.address, [TOPICS.heartbeat]);
  const last = new Map();
  for (const log of logs) {
    const beat = decodeHeartbeatLog(log);
    const prev = last.get(beat.bondId);
    if (!prev || beat.blockNumber > prev.blockNumber) last.set(beat.bondId, beat);
  }
  return last;
}

/**
 * Live view of one bond for the monitor panel: same shape as the demo's
 * readDemoBond() view ({status, age, remaining, withdrawable, state}).
 * `nowSeconds` is the chain's latest block time, so the age counts from
 * the last onchain heartbeat, not from the visitor's clock.
 */
export function liveBondView(bond, lastBeat, nowSeconds) {
  const ended = nowSeconds >= bond.periodEnd;
  const age = lastBeat ? Math.max(0, nowSeconds - lastBeat.timestamp) : null;
  const remaining = age === null ? bond.windowSeconds : Math.max(0, bond.windowSeconds - age);
  const status = STATUS_LABEL[bond.status] ?? "ACTIVE";
  const state = bond.status === 1 ? "breached" : ended ? "ended" : age === null ? "healthy" : "healthy";
  return {
    status,
    age: age ?? 0,
    remaining,
    withdrawable: ended && bond.status === 0,
    state,
    hasBeat: age !== null,
  };
}

/**
 * Live receipts, newest first, built from vault logs. Each receipt carries
 * the full 3-step proof where the chain has it:
 *  1. Heartbeat event tx (Base Sepolia, the last ping before the outcome)
 *  2. Reactive transaction (Lasna BreachTriggered log; null until it lands)
 *  3. Payout callback / withdrawal tx (Base Sepolia PayoutReceipt / BondWithdrawn)
 * A receipt with no payout yet (bond still Active) is not listed: the
 * receipts page shows outcomes only, never a promise.
 */
export async function fetchLiveReceipts() {
  const [created, payouts, withdrawals, beats, breaches] = await Promise.all([
    getLogs("baseSepolia", contracts.vault.address, [TOPICS.bondCreated]),
    getLogs("baseSepolia", contracts.vault.address, [TOPICS.payoutReceipt]),
    getLogs("baseSepolia", contracts.vault.address, [TOPICS.bondWithdrawn]),
    getLogs("baseSepolia", contracts.heartbeat.address, [TOPICS.heartbeat]),
    getLogs("lasna", contracts.reactive.address, [TOPICS.breachTriggered]),
  ]);

  const createdById = new Map(created.map((log) => {
    const c = decodeVaultLog(log, "created");
    return [c.bondId, c];
  }));
  const lastBeatById = new Map();
  for (const log of beats) {
    const beat = decodeHeartbeatLog(log);
    const prev = lastBeatById.get(beat.bondId);
    if (!prev || beat.blockNumber > prev.blockNumber) lastBeatById.set(beat.bondId, beat);
  }
  const breachById = new Map(breaches.map((log) => {
    const b = decodeBreachLog(log);
    return [b.bondId, b];
  }));

  const receipts = [];
  for (const log of payouts) {
    const payout = decodeVaultLog(log, "payout");
    const bond = createdById.get(payout.bondId);
    if (!bond) continue;
    const breach = breachById.get(payout.bondId);
    receipts.push({
      id: `BB-${String(payout.bondId).padStart(3, "0")}`,
      provider: bond.provider,
      customer: payout.customer,
      amount: payout.amount,
      verdict: "PAID OUT",
      timestamp: new Date(payout.timestamp * 1000).toISOString(),
      proof: {
        heartbeatHash: lastBeatById.get(payout.bondId)?.txHash ?? null,
        reactiveHash: breach?.txHash ?? null,
        settlementHash: payout.txHash,
      },
    });
  }
  for (const log of withdrawals) {
    const w = decodeVaultLog(log, "withdrawn");
    const bond = createdById.get(w.bondId);
    if (!bond) continue;
    receipts.push({
      id: `BB-${String(w.bondId).padStart(3, "0")}`,
      provider: bond.provider,
      customer: bond.customer,
      amount: w.amount,
      verdict: "SLA MET",
      timestamp: new Date(w.timestamp * 1000).toISOString(),
      proof: {
        heartbeatHash: lastBeatById.get(w.bondId)?.txHash ?? null,
        reactiveHash: null,
        settlementHash: w.txHash,
      },
    });
  }
  receipts.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  return receipts;
}

// --- Writes ---

/** Create a real bond. Returns { bondId, txHash }. The caller shows the tx link. */
export async function createLiveBond(provider, customer, amountWei, windowSeconds, periodSeconds) {
  const tx = createBondCall(customer, windowSeconds, periodSeconds, amountWei);
  const txHash = await sendTransaction(provider, tx);
  const receipt = await waitForReceipt(txHash);
  if (!receipt) throw new Error("Transaction sent but no receipt yet. Check the hash on Basescan.");
  if (receipt.status !== "0x1") throw new Error("Bond creation transaction reverted.");
  const created = receipt.logs
    .filter((log) => log.address.toLowerCase() === contracts.vault.address.toLowerCase() && log.topics[0] === TOPICS.bondCreated)
    .map((log) => decodeVaultLog(log, "created"));
  if (!created.length) throw new Error("Bond created but the BondCreated event was not found in the receipt.");
  return { bondId: created[0].bondId, txHash };
}

/** Withdraw a bond whose period ended unbreached. Returns the tx hash. */
export async function withdrawLiveBond(provider, bondId) {
  const txHash = await sendTransaction(provider, withdrawBondCall(bondId));
  const receipt = await waitForReceipt(txHash);
  if (!receipt) throw new Error("Transaction sent but no receipt yet. Check the hash on Basescan.");
  if (receipt.status !== "0x1") throw new Error("Withdrawal transaction reverted.");
  return txHash;
}

/** Register the connected wallet as the bond's pinger, then send one ping. Returns { registerHash, pingHash }. */
export async function startLiveHeartbeat(provider, bondId) {
  const registerHash = await sendTransaction(provider, registerPingerCall(bondId));
  const registerReceipt = await waitForReceipt(registerHash);
  if (!registerReceipt) throw new Error("Pinger registration sent but no receipt yet. Check the hash on Basescan.");
  if (registerReceipt.status !== "0x1") throw new Error("Pinger registration reverted. The bond may already have a pinger.");
  const pingHash = await sendTransaction(provider, pingCall(bondId));
  return { registerHash, pingHash };
}

/** Send one heartbeat ping for a bond. Returns the tx hash. */
export async function pingLiveBond(provider, bondId) {
  return sendTransaction(provider, pingCall(bondId));
}

export { latestBlockTime, shortAddress };
