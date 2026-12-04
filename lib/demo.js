import { networks } from "./config.js";

export const PING_SECONDS = 30;
const CHECK_SECONDS = 10;
const STOPPED_SPEED = 10;
const SECOND = 1000;
const { decimals, symbol } = networks.baseSepolia.nativeCurrency;
const weiPerEth = 10n ** BigInt(decimals);
export const sampleCustomer = "Sample customer";
export const initialBond = {
  id: "SAMPLE-001",
  provider: "Sample provider",
  customer: sampleCustomer,
  amount: parseAmount("0.25"),
  windowSeconds: 120,
  periodSeconds: 86_400,
};

export const historicalReceipts = [
  {
    ...initialBond,
    id: "SAMPLE-H01",
    verdict: "PAID OUT",
    timestamp: "2025-04-18T14:32:00Z",
    proof: {},
  },
  {
    ...initialBond,
    id: "SAMPLE-H02",
    amount: parseAmount("0.10"),
    verdict: "SLA MET",
    timestamp: "2025-04-17T09:15:00Z",
    proof: {},
  },
];

export function parseAmount(value) {
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) return null;
  return BigInt(whole || "0") * weiPerEth + BigInt(fraction.padEnd(decimals, "0"));
}

export function amountParts(wei) {
  const whole = (wei / weiPerEth).toString();
  const fraction = (wei % weiPerEth).toString().padStart(decimals, "0").replace(/0+$/, "");
  return [fraction ? `${whole}.${fraction}` : whole, symbol];
}

export function startDemoBond(details, now, elapsedSeconds = 0) {
  return { ...details, anchorTime: now, anchorSeconds: elapsedSeconds, stoppedAt: null, withdrawn: false };
}

function elapsedAt(bond, now) {
  const speed = bond.stoppedAt === null ? 1 : STOPPED_SPEED;
  return bond.anchorSeconds + Math.max(0, now - bond.anchorTime) * speed / SECOND;
}

export function stopDemoHeartbeat(bond, now) {
  const stoppedAt = elapsedAt(bond, now);
  return { ...bond, anchorTime: now, anchorSeconds: stoppedAt, stoppedAt };
}

export function readDemoBond(bond, now) {
  const elapsed = Math.min(elapsedAt(bond, now), bond.periodSeconds);
  const finalPing = bond.stoppedAt === null ? Infinity : Math.floor(bond.stoppedAt / PING_SECONDS) * PING_SECONDS;
  const firstMissedCheck = (Math.floor(bond.windowSeconds / CHECK_SECONDS) + 1) * CHECK_SECONDS;
  const breachCheck = firstMissedCheck < PING_SECONDS ? firstMissedCheck : finalPing + firstMissedCheck;
  const breached = elapsed >= breachCheck;
  const observation = breached ? breachCheck : elapsed;
  const lastPing = Math.min(Math.floor(observation / PING_SECONDS) * PING_SECONDS, finalPing);
  const age = Math.floor(observation - lastPing);
  const remaining = Math.max(0, bond.windowSeconds - age);
  const ended = elapsed >= bond.periodSeconds;
  const status = breached ? "BREACHED" : bond.withdrawn ? "COMPLETED" : "ACTIVE";
  return {
    status,
    age,
    remaining,
    withdrawable: ended && status === "ACTIVE",
    state: breached ? "breached" : ended ? "ended" : bond.stoppedAt === null ? "healthy" : "stopped",
  };
}

export function demoMessage(bond, view) {
  if (view.status === "BREACHED") return `Sample payout of ${amountParts(bond.amount).join(" ")} recorded.`;
  if (view.status === "COMPLETED") return "Sample funds returned. SLA MET receipt recorded.";
  if (view.withdrawable) return "Bond period ended. Withdraw to record a sample SLA MET receipt.";
  if (view.remaining === 0) return "Heartbeat window expired. Waiting for the next monitor check.";
  if (view.state === "stopped") return `Sample pings stopped. The demo clock is running ${STOPPED_SPEED}× faster.`;
  return "Stop sample pings to simulate a payout.";
}
