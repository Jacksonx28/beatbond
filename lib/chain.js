// Minimal no-dependency JSON-RPC client for the BeatBond contracts.
//
// No ethers/web3 import: the site ships zero external JS, so every call
// below is a plain fetch to the public RPC plus hand-rolled ABI encoding
// for the handful of functions the page needs. Selectors and event topics
// were computed from the compiled ABIs with `cast keccak` (see
// lib/config.js, which carries the full ABIs).
import { contracts, logsFromBlock, networks } from "./config.js";

// --- Function selectors (first 4 bytes of keccak256 of the signature) ---
export const SELECTORS = {
  createBond: "0xf98a718d", // createBond(address,uint256,uint256) payable
  withdrawBond: "0xc3daab96", // withdrawBond(uint256)
  bondCount: "0x8edd4d24", // bondCount()
  bondStatus: "0x3a5f8beb", // bondStatus(uint256) -> uint8: 0 Active, 1 Breached, 2 Withdrawn
  bondProvider: "0xffa2dfed", // bondProvider(uint256) -> address
  bondBeneficiary: "0x8f0aec48", // bondBeneficiary(uint256) -> address
  bondAmount: "0x7ff1996c", // bondAmount(uint256) -> uint256
  bondWindow: "0x8aeacf05", // bondWindow(uint256) -> uint256
  bondPeriodEnd: "0x0e69b45e", // bondPeriodEnd(uint256) -> uint256
  registerPinger: "0x12cbdd09", // registerPinger(uint256)
  ping: "0x773acdef", // ping(uint256)
  providerOf: "0xa71dd46e", // providerOf(uint256) -> address
};

// --- Event topics (keccak256 of the event signature) ---
export const TOPICS = {
  bondCreated: "0x07d7bde8e6be86426b1c83ab7788b3db69ce5bf80572e594e6364ab777728c1c", // BondCreated(uint256,address,address,uint256,uint256,uint256)
  payoutReceipt: "0x0738720d6914c75d48b49b90a5dc45cb81dbfc042047b196fca91e752a23022e", // PayoutReceipt(uint256,address,uint256,uint256)
  bondWithdrawn: "0x31fd8dda05893f91dc26692dea83b33d656d23a4f8eec4405b1bb65044dc82d5", // BondWithdrawn(uint256,address,uint256,uint256)
  heartbeat: "0x6941f6f57b822a3d508e7a95fc075f8ee16007b0b104ea7bcf983249723eb3cf", // Heartbeat(uint256,address,uint256)
  breachTriggered: "0xefe90592640f522e62af0876329380928ccdf4ae05c40518ec9ee547b7ed3c03", // BreachTriggered(uint256,uint256,uint256,uint256)
};

let rpcId = 0;

async function rpc(networkKey, method, params) {
  const network = networks[networkKey];
  if (!network) throw new Error(`Unknown network: ${networkKey}`);
  // Try each configured endpoint in turn, retrying transient failures
  // (public RPCs rate-limit bursts, and shared IPs get throttled first)
  // with backoff before failing the read.
  let lastError;
  for (const url of network.rpcUrls) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        // A stalled connection must fail over, not hang the page on
        // "Reading…" forever: cap each attempt at 12 seconds.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        let res;
        try {
          res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        if (!res.ok) throw new Error(`RPC ${networkKey} ${method} failed: HTTP ${res.status}`);
        const json = await res.json();
        if (json.error) throw new Error(`RPC ${networkKey} ${method} failed: ${json.error.message}`);
        return json.result;
      } catch (error) {
        lastError = error;
        const transient = /HTTP (429|5\d\d)|fetch|network|abort/i.test(error.message) || error.name === "AbortError";
        if (!transient) break;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

// --- ABI encoding helpers (single-value functions only) ---
const pad32 = (hex) => hex.replace(/^0x/, "").padStart(64, "0");
export const encodeUint = (value) => pad32(BigInt(value).toString(16));
export const encodeAddress = (address) => pad32(address.toLowerCase());
const encodeCall = (selector, ...words) => selector + words.join("");

const decodeUint = (hex) => BigInt(hex);
const decodeAddress = (hex) => `0x${hex.slice(-40)}`;

/** Read-only eth_call against a deployed contract. Returns the raw 32-byte word. */
async function callWord(networkKey, address, data) {
  const result = await rpc(networkKey, "eth_call", [{ to: address, data }, "latest"]);
  if (typeof result !== "string" || result.length < 66) throw new Error(`Bad eth_call result: ${result}`);
  return result;
}

export async function readUint(contractKey, selector, bondId) {
  const c = contracts[contractKey];
  const word = await callWord(c.network, c.address, encodeCall(selector, encodeUint(bondId)));
  return decodeUint(word);
}

export async function readAddress(contractKey, selector, bondId) {
  const c = contracts[contractKey];
  const word = await callWord(c.network, c.address, encodeCall(selector, encodeUint(bondId)));
  return decodeAddress(word);
}

export async function readBondCount() {
  const c = contracts.vault;
  const word = await callWord(c.network, c.address, SELECTORS.bondCount);
  return Number(decodeUint(word));
}

/** One read of a whole bond: status (0 Active / 1 Breached / 2 Withdrawn), parties, amount, window, period end. */
export async function readBond(bondId) {
  const [status, provider, beneficiary, amount, windowSeconds, periodEnd] = await Promise.all([
    readUint("vault", SELECTORS.bondStatus, bondId),
    readAddress("vault", SELECTORS.bondProvider, bondId),
    readAddress("vault", SELECTORS.bondBeneficiary, bondId),
    readUint("vault", SELECTORS.bondAmount, bondId),
    readUint("vault", SELECTORS.bondWindow, bondId),
    readUint("vault", SELECTORS.bondPeriodEnd, bondId),
  ]);
  return {
    id: `BB-${String(bondId).padStart(3, "0")}`,
    bondId,
    status: Number(status),
    provider,
    customer: beneficiary,
    amount,
    windowSeconds: Number(windowSeconds),
    periodEnd: Number(periodEnd),
  };
}

/** Latest block timestamp on a network (seconds). Used to age heartbeats. */
export async function latestBlockTime(networkKey) {
  const block = await rpc(networkKey, "eth_getBlockByNumber", ["latest", false]);
  return Number(BigInt(block.timestamp));
}

/** Raw logs for one event topic on one contract. */
export async function getLogs(networkKey, address, topics, fromBlock) {
  // Each network scans from its own deployment block: block numbers are
  // per-chain, so a Base Sepolia block number is a future block on Lasna
  // and the Lasna RPC rejects the request (which used to fail every live
  // read on the page). Clamp to the chain head as a second guard.
  const start = BigInt(fromBlock ?? networks[networkKey].logsFromBlock ?? logsFromBlock);
  const head = BigInt(await rpc(networkKey, "eth_blockNumber", []));
  if (start > head) return [];
  return getLogsRange(networkKey, address, topics, start, head);
}

// Adaptive range scan: ask for the whole history at once (some endpoints
// serve thousands of blocks per call), and split the range in half
// whenever an endpoint refuses it (others cap eth_getLogs near 200
// blocks). The old fixed-chunk scan needed ~150 requests for the
// receipts history and drowned in rate limits before it ever finished.
async function getLogsRange(networkKey, address, topics, from, to) {
  try {
    return await rpc(networkKey, "eth_getLogs", [{
      address, topics,
      fromBlock: `0x${from.toString(16)}`,
      toBlock: `0x${to.toString(16)}`,
    }]);
  } catch (error) {
    if (to - from < 180n) throw error;
    const mid = (from + to) / 2n;
    const [left, right] = await Promise.all([
      getLogsRange(networkKey, address, topics, from, mid),
      getLogsRange(networkKey, address, topics, mid + 1n, to),
    ]);
    return [...left, ...right];
  }
}

const topicUint = (topic) => Number(BigInt(topic));
const topicAddress = (topic) => `0x${topic.slice(-40)}`;
const dataUint = (data, index) => BigInt(`0x${data.slice(2 + index * 64, 2 + (index + 1) * 64)}`);

/** Decode the vault's BondCreated / PayoutReceipt / BondWithdrawn logs into receipt-shaped records. */
export function decodeVaultLog(log, kind) {
  const bondId = topicUint(log.topics[1]);
  if (kind === "created") {
    return {
      bondId,
      provider: topicAddress(log.topics[2]),
      customer: topicAddress(log.topics[3]),
      amount: dataUint(log.data, 0),
      windowSeconds: Number(dataUint(log.data, 1)),
      periodEnd: Number(dataUint(log.data, 2)),
      txHash: log.transactionHash,
      blockNumber: Number(BigInt(log.blockNumber)),
    };
  }
  if (kind === "payout") {
    return {
      bondId,
      customer: topicAddress(log.topics[2]),
      amount: dataUint(log.data, 0),
      timestamp: Number(dataUint(log.data, 1)),
      txHash: log.transactionHash,
      blockNumber: Number(BigInt(log.blockNumber)),
    };
  }
  // withdrawn
  return {
    bondId,
    provider: topicAddress(log.topics[2]),
    amount: dataUint(log.data, 0),
    timestamp: Number(dataUint(log.data, 1)),
    txHash: log.transactionHash,
    blockNumber: Number(BigInt(log.blockNumber)),
  };
}

/** Decode a Heartbeat log: bondId, provider, block timestamp. */
export function decodeHeartbeatLog(log) {
  return {
    bondId: topicUint(log.topics[1]),
    provider: topicAddress(log.topics[2]),
    timestamp: Number(dataUint(log.data, 0)),
    txHash: log.transactionHash,
    blockNumber: Number(BigInt(log.blockNumber)),
  };
}

/** Decode a Lasna BreachTriggered log (the Reactive transaction of the loop). */
export function decodeBreachLog(log) {
  return {
    bondId: topicUint(log.topics[1]),
    lastBeat: Number(dataUint(log.data, 0)),
    windowSeconds: Number(dataUint(log.data, 1)),
    timestamp: Number(dataUint(log.data, 2)),
    txHash: log.transactionHash,
    blockNumber: Number(BigInt(log.blockNumber)),
  };
}

// --- Writes (through the connected wallet; the user signs in Rabby) ---

/** Send a transaction from the connected wallet. Returns the tx hash. */
export async function sendTransaction(provider, { to, data, value = "0x0" }) {
  const [from] = await provider.request({ method: "eth_requestAccounts" });
  return provider.request({
    method: "eth_sendTransaction",
    params: [{ from, to, data, value }],
  });
}

/** Poll for a receipt (Base Sepolia, ~2s blocks; give up after ~60s). */
export async function waitForReceipt(txHash, tries = 30) {
  for (let i = 0; i < tries; i++) {
    const receipt = await rpc("baseSepolia", "eth_getTransactionReceipt", [txHash]);
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return null;
}

/** Build createBond calldata: createBond(beneficiary, windowSeconds, periodSeconds). Value = amount (wei, hex). */
export function createBondCall(customer, windowSeconds, periodSeconds, amountWei) {
  return {
    to: contracts.vault.address,
    data: encodeCall(
      SELECTORS.createBond,
      encodeAddress(customer),
      encodeUint(windowSeconds),
      encodeUint(periodSeconds)
    ),
    value: `0x${amountWei.toString(16)}`,
  };
}

export function withdrawBondCall(bondId) {
  return { to: contracts.vault.address, data: encodeCall(SELECTORS.withdrawBond, encodeUint(bondId)) };
}

export function pingCall(bondId) {
  return { to: contracts.heartbeat.address, data: encodeCall(SELECTORS.ping, encodeUint(bondId)) };
}

export function registerPingerCall(bondId) {
  return { to: contracts.heartbeat.address, data: encodeCall(SELECTORS.registerPinger, encodeUint(bondId)) };
}
