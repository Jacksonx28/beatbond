import { contracts, live as liveMode, networks, transactionUrl } from "./lib/config.js";
import {
  amountParts,
  demoMessage,
  historicalReceipts,
  initialBond,
  parseAmount,
  readDemoBond,
  sampleCustomer,
  startDemoBond,
  stopDemoHeartbeat,
} from "./lib/demo.js";
import {
  createLiveBond,
  fetchLastBeats,
  fetchLiveBonds,
  fetchLiveReceipts,
  latestBlockTime,
  liveBondView,
  pingLiveBond,
  shortAddress,
  withdrawLiveBond,
} from "./lib/live.js";
import { initMotion } from "./lib/motion.js";
import { mountTrace } from "./lib/trace.js";
import { isWalletAddress, mountWallet } from "./lib/wallet.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const monitor = $("live-bond");
const refreshTrace = mountTrace($("signal-relay"));
const walletAccount = mountWallet();
const bonds = new Map([[initialBond.id, startDemoBond(initialBond, Date.now(), 8)]]);
const demoReceipts = new Map();
let selectedBondId = initialBond.id;
let nextBondNumber = 2;

// --- Live mode (real contracts on Base Sepolia + Lasna) -----------------
// When every address in lib/config.js is set, the page reads bonds and
// receipts from chain instead of running the sample demo. The sample demo
// stays available below and is what visitors see until deployment.
// Live data is cached and refreshed on a timer; render() reads the cache,
// so the 100ms render loop never blocks on the network.
let liveBonds = [];
let liveReceiptsCache = [];
let liveBeats = new Map();
let liveNowSeconds = 0;
let liveLoaded = false;
let liveError = null;
let lastLiveReceiptSignature = "";

const ethProvider = () => window.ethereum ?? null;

async function refreshLive() {
  if (!liveMode) return;
  // Settle each read independently: one slow or throttled read (the log
  // scans are the heavy ones) must not blank the bonds that did load.
  const [bondsR, beatsR, nowR, receiptsR] = await Promise.allSettled([
    fetchLiveBonds(),
    fetchLastBeats(),
    latestBlockTime("baseSepolia"),
    fetchLiveReceipts(),
  ]);
  if (bondsR.status === "fulfilled") {
    liveBonds = bondsR.value;
    if (beatsR.status === "fulfilled") liveBeats = beatsR.value;
    if (nowR.status === "fulfilled") liveNowSeconds = nowR.value;
    if (receiptsR.status === "fulfilled") liveReceiptsCache = receiptsR.value;
    liveLoaded = true;
    liveError = null;
    syncBondPicker();
  } else if (!liveLoaded) {
    liveError = bondsR.reason;
  }
}

function liveMessage(bond, view) {
  if (view.status === "BREACHED") {
    // The vault zeroes the bond amount when it pays out, so the paid
    // amount lives on the payout receipt, not on the bond record.
    const receipt = liveReceiptsCache.find((record) => record.id === bond.id && record.verdict === "PAID OUT");
    const paid = receipt ? receipt.amount : bond.amount;
    return `Payout of ${amountParts(paid).join(" ")} sent to the customer. See the receipt below.`;
  }
  if (view.status === "COMPLETED") return "Bond period ended unbreached. The provider withdrew the bond. SLA MET receipt recorded.";
  if (view.withdrawable) return "Bond period ended. Withdraw to return the bond and record an SLA MET receipt.";
  if (!view.hasBeat) return "No heartbeat yet. The provider registers as pinger and sends the first ping.";
  if (view.remaining === 0) return "Heartbeat window expired. Waiting for the next Lasna monitor check.";
  return "Heartbeat healthy. The Reactive monitor checks about every 10 seconds.";
}

function liveBondById(id) {
  return liveBonds.find((bond) => bond.id === id) ?? null;
}
const storageKey = "beatbond-relay-demo";
const saveDemo = () => {
  try { localStorage.setItem(storageKey, JSON.stringify({bonds:[...bonds],receipts:[...demoReceipts],selectedBondId,nextBondNumber}, (_, v) => typeof v === "bigint" ? {demoWei:v.toString()} : v)); } catch {}
};
try {
  const stored = JSON.parse(localStorage.getItem(storageKey), (_, v) => v && typeof v === "object" && typeof v.demoWei === "string" ? BigInt(v.demoWei) : v);
  if (stored && Array.isArray(stored.bonds) && stored.bonds.length && stored.bonds.every(([, b]) => b && typeof b.amount === "bigint" && Number.isFinite(b.anchorTime))) {
    bonds.clear(); for (const [id,b] of stored.bonds) bonds.set(id,b);
    for (const [id,receipt] of stored.receipts || []) demoReceipts.set(id,receipt);
    selectedBondId = bonds.has(stored.selectedBondId) ? stored.selectedBondId : initialBond.id;
    nextBondNumber = Math.max(2, Number(stored.nextBondNumber) || 2);
  }
} catch {}

const amountLabel = (amount) => amountParts(amount).join(" ");
const pad = (value) => String(value).padStart(2, "0");
const formatClock = (seconds) => `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
const receiptDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
});

function setText(id, value) {
  const field = $(id);
  const text = String(value);
  if (field.textContent !== text) field.textContent = text;
}

function renderTheme() {
  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  }
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue("--page").trim();
  refreshTrace();
}

function toggleTheme() {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try {
    localStorage.setItem("beatbond-theme", root.dataset.theme);
  } catch {
    // The theme continues to work when browser storage is disabled.
  }
  renderTheme();
}

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
for (const button of document.querySelectorAll("[data-theme-toggle]")) {
  button.addEventListener("click", () => {
    if (document.startViewTransition && !reduceMotion.matches && !button.closest("dialog")) {
      document.startViewTransition(toggleTheme);
    } else {
      toggleTheme();
    }
  });
}

const drawer = $("mobile-nav");
const menuButton = $("menu-button");
menuButton.addEventListener("click", () => {
  drawer.showModal();
  menuButton.setAttribute("aria-expanded", "true");
});
drawer.addEventListener("close", () => {
  menuButton.setAttribute("aria-expanded", "false");
});
drawer.addEventListener("click", (event) => {
  // Close before the wallet button's own listener opens the wallet dialog.
  const { left, right, top, bottom } = drawer.getBoundingClientRect();
  const clickedBackdrop = event.target === drawer && (
    event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
  );
  if (clickedBackdrop || event.target.closest("nav a, [data-wallet-button]")) {
    drawer.close();
  }
}, { capture: true });
window.matchMedia("(min-width: 881px)").addEventListener("change", (event) => {
  if (event.matches && drawer.open) drawer.close();
});

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function addContractAddresses() {
  for (const [key, contract] of Object.entries(contracts)) {
    const row = element("div");
    const network = networks[contract.network];
    row.append(element("dt", "", `${contract.label} · ${network.chainName}`));
    row.append(element("dd", "", contract.address ?? `${key.toUpperCase()}_ADDRESS_PENDING`));
    $("contract-list").append(row);
  }
}

function proofStep(number, label, chainKey, hash) {
  const network = networks[chainKey];
  const step = element("li", "proof-step");
  const heading = element("div", "proof-heading");
  const index = element("span", "proof-number", number);
  index.setAttribute("aria-hidden", "true");
  heading.append(index, element("span", "", label));
  const meta = element("div", "proof-meta");
  const hashUrl = transactionUrl(chainKey, hash);

  if (hashUrl) {
    meta.append(element("span", "receipt-label", network.chainName));
    const link = element("a", "mono", hash);
    link.href = hashUrl;
    meta.append(link);
  } else if (hash === null) {
    // A null hash means the step has no transaction yet. For a payout the
    // Reactive leg is the only one that can lag: the vault paid out, but
    // the Lasna log is not indexed yet. Link the monitor contract instead.
    if (label === "Reactive transaction" && contracts.reactive.address) {
      const explorer = element("a", "", `${network.chainName} monitor contract`);
      explorer.href = `https://lasna.reactscan.net/address/${contracts.reactive.address}`;
      meta.append(explorer, element("span", "mono", "Reactive transaction not indexed yet"));
    } else if (label === "Heartbeat event") {
      meta.append(element("span", "receipt-label", "No heartbeat was sent"));
    } else {
      meta.append(element("span", "receipt-label", "No payout transaction"));
    }
  } else {
    const explorer = element("a", "", `${network.chainName} explorer`);
    explorer.href = network.blockExplorerUrls[0];
    meta.append(explorer, element("span", "mono", "Sample hash pending"));
  }

  step.append(heading, meta);
  return step;
}

function receiptParty(label, name) {
  const field = element("span", "receipt-party");
  field.append(element("span", "receipt-label", label), element("span", "", name));
  return field;
}

function receiptElement(receipt, open) {
  const paid = receipt.verdict === "PAID OUT";
  const details = element("details", "receipt");
  details.dataset.id = receipt.id;
  details.id = `receipt-${receipt.id}`;
  details.open = open;
  const summary = element("summary", "receipt-summary");
  const bond = element("span", "receipt-bond");
  const time = element("time", "receipt-time", receiptDate.format(new Date(receipt.timestamp)));
  time.dateTime = receipt.timestamp;
  bond.append(element("strong", "", receipt.id), time);
  const outcome = element("span", "receipt-outcome");
  const verdict = element("span", "verdict", receipt.verdict);
  verdict.dataset.verdict = receipt.verdict;
  const chevron = element("span", "receipt-chevron");
  const chevronIcon = element("i", "fa-solid fa-chevron-down");
  chevronIcon.setAttribute("aria-hidden", "true");
  chevron.append(chevronIcon);
  outcome.append(verdict, chevron);
  summary.append(
    bond,
    receiptParty("Provider", receipt.provider),
    receiptParty("Customer", receipt.customer),
    element("span", "receipt-amount", amountLabel(receipt.amount)),
    outcome,
  );

  const proof = element("div", "proof");
  const steps = element("ol", "proof-steps");
  steps.append(
    proofStep(1, "Heartbeat event", "baseSepolia", receipt.proof.heartbeatHash),
    proofStep(2, "Reactive transaction", "lasna", paid ? receipt.proof.reactiveHash : null),
    proofStep(3, paid ? "Payout callback" : "Provider withdrawal", "baseSepolia", receipt.proof.settlementHash),
  );
  proof.append(element("h3", "", paid ? "Payout proof" : "Completion proof"), steps);
  details.append(summary, proof);
  return details;
}

function renderReceipts(openId) {
  const list = $("receipt-list");
  const openReceipts = new Set(Array.from(list.querySelectorAll("details[open]"), (item) => item.dataset.id));
  if (openId) openReceipts.add(openId);
  // Live mode shows onchain receipts only. The sample receipts are demo
  // data and must never be presented as real transactions.
  const ordered = liveMode
    ? [...liveReceiptsCache]
    : [...Array.from(demoReceipts.values()).reverse(), ...historicalReceipts];
  const elements = new Map(Array.from(list.children, (node) => [node.dataset.id, node]));
  for (const [index, record] of ordered.entries()) {
    const existing = elements.get(record.id);
    const receipt = existing ?? receiptElement(record, openReceipts.has(record.id));
    if (receipt !== list.children[index]) list.insertBefore(receipt, list.children[index] ?? null);
    if (openReceipts.has(record.id)) receipt.open = true;
    elements.delete(record.id);
  }
  for (const obsolete of elements.values()) obsolete.remove();
}

function renderStats(activeCount, total) {
  const statsLabel = document.getElementById("stats-label");
  if (statsLabel) {
    const label = liveMode ? (liveLoaded ? "Live · Base Sepolia" : "Reading live data…") : "Sample data";
    if (statsLabel.textContent !== label) statsLabel.textContent = label;
  }
  setText("active-count", activeCount);
  const totalField = $("total-bonded");
  const [value, unit] = amountParts(total);
  if (totalField.textContent !== `${value} ${unit}`) {
    totalField.replaceChildren(`${value} `, element("span", "", unit));
  }
  const paidCount = liveMode
    ? liveReceiptsCache.filter((record) => record.verdict === "PAID OUT").length
    : [...historicalReceipts, ...demoReceipts.values()].filter((record) => record.verdict === "PAID OUT").length;
  setText("paid-count", paidCount);
}

function renderSelectedBond(bond, view) {
  monitor.dataset.state = view.state;
  const ended = view.state === "ended";
  refreshTrace(view, bond.id);

  setText("bond-id", bond.id);
  const bondStatus = $("bond-status");
  if (bondStatus.dataset.verdict !== view.status) bondStatus.dataset.verdict = view.status;
  setText("bond-status-label", view.status);
  setText("heartbeat-age", pad(view.age));
  setText("time-left", ended ? "Done" : formatClock(view.remaining));
  setText("window-label", `${bond.windowSeconds}s window`);
  setText("bond-provider", bond.provider);
  setText("bond-customer", bond.customer);
  setText("bond-amount", amountLabel(view.status === "ACTIVE" ? bond.amount : 0n));
  setText("demo-message", liveMode ? liveMessage(bond, view) : demoMessage(bond, view));

  const countdown = $("countdown");
  const remaining = ended ? 0 : view.remaining;
  countdown.setAttribute("aria-valuemax", String(bond.windowSeconds));
  countdown.setAttribute("aria-valuenow", String(remaining));
  countdown.setAttribute("aria-valuetext", ended ? "Bond period ended" : `${remaining} seconds remaining`);
  $("countdown-fill").style.transform = `scaleX(${remaining / bond.windowSeconds})`;
  // Live mode has no sample clock to stop or reset: heartbeats come from
  // the provider's pinger, not from this page. The withdraw button stays
  // and pays the real withdrawal; the ping button (added in live mode)
  // sends one real heartbeat.
  $("stop-heartbeat").hidden = liveMode || view.state !== "healthy";
  $("withdraw-bond").hidden = !view.withdrawable;
  $("reset-demo").hidden = liveMode || view.state === "healthy";
  const pingButton = $("ping-heartbeat");
  if (pingButton) pingButton.hidden = !liveMode || view.status !== "ACTIVE" || view.state === "ended";
  const receiptLink = $("view-demo-receipt");
  receiptLink.hidden = view.status === "ACTIVE";
  if (!receiptLink.hidden) receiptLink.href = `./receipts.html#receipt-${bond.id}`;
}

function render(now = Date.now()) {
  if (liveMode) {
    renderLive();
    return;
  }
  let activeCount = 0;
  let total = 0n;
  let newReceiptId;

  for (const bond of bonds.values()) {
    const view = readDemoBond(bond, now);
    if (view.status === "ACTIVE") {
      activeCount += 1;
      total += bond.amount;
    } else if (!demoReceipts.has(bond.id)) {
      demoReceipts.set(bond.id, {
        ...bond,
        verdict: view.status === "BREACHED" ? "PAID OUT" : "SLA MET",
        timestamp: new Date().toISOString(),
        proof: {},
      });
      newReceiptId = bond.id;
    }
    if (bond.id === selectedBondId) renderSelectedBond(bond, view);
  }

  renderStats(activeCount, total);
  if (newReceiptId) { renderReceipts(newReceiptId); saveDemo(); }
}

/** Live-mode render: bond state comes from chain, cached by refreshLive(). */
function renderLive() {
  if (!liveLoaded) {
    setText("demo-message", liveError
      ? "Could not read bonds from Base Sepolia. Check the connection and reload."
      : "Reading bonds from Base Sepolia…");
    return;
  }
  let activeCount = 0;
  let total = 0n;
  for (const bond of liveBonds) {
    if (bond.status === 0) {
      activeCount += 1;
      total += bond.amount;
    }
  }
  renderStats(activeCount, total);
  const selected = liveBondById(selectedBondId);
  if (selected) {
    const view = liveBondView(selected, liveBeats.get(selected.bondId), liveNowSeconds);
    const displayBond = {
      ...selected,
      provider: shortAddress(selected.provider),
      customer: shortAddress(selected.customer),
    };
    renderSelectedBond(displayBond, view);
    // The relay panel's stage copy talks about the "sample customer".
    // Override it with live wording once the stage is set.
    if (view.status === "BREACHED") setText("relay-explanation", "Lasna triggered the vault to pay the customer.");
    if (view.status === "COMPLETED") setText("relay-explanation", "The provider withdrew the bond and recorded a receipt.");
  } else {
    // Live mode, no bonds onchain yet: never show the sample bond's values.
    setText("bond-id", "No bonds yet");
    setText("bond-status-label", "Not set");
    setText("bond-provider", "Not set");
    setText("bond-customer", "Not set");
    setText("bond-amount", "0 ETH");
    setText("demo-message", "No bonds onchain yet. Create the first bond below.");
    setText("relay-explanation", "No bonds onchain yet. The relay starts with the first heartbeat.");
  }
  const receiptSignature = liveReceiptsCache.map((r) => `${r.id}:${r.verdict}:${r.proof.settlementHash}`).join("|");
  if (receiptSignature !== lastLiveReceiptSignature) {
    lastLiveReceiptSignature = receiptSignature;
    renderReceipts();
  }
}

$("stop-heartbeat").addEventListener("click", () => {
  if (liveMode) return; // Live heartbeats come from the provider's pinger, not this page.
  const now = Date.now();
  const bond = bonds.get(selectedBondId);
  if (readDemoBond(bond, now).state !== "healthy") return;
  bonds.set(bond.id, stopDemoHeartbeat(bond, now));
  render(now);
  saveDemo();
  $("reset-demo").focus();
});

$("withdraw-bond").addEventListener("click", async () => {
  if (liveMode) {
    const bond = liveBondById(selectedBondId);
    const provider = ethProvider();
    if (!bond || !provider) {
      showFormFeedback("Connect your wallet to withdraw the bond.", null);
      return;
    }
    showFormFeedback("Check your wallet to confirm the withdrawal…");
    try {
      const txHash = await withdrawLiveBond(provider, bond.bondId);
      showFormFeedback(`Withdrawal sent. ${txHash}`);
      await refreshLive();
    } catch (error) {
      showFormFeedback(error?.message ?? "The withdrawal could not be sent.", null);
    }
    return;
  }
  const now = Date.now();
  const bond = bonds.get(selectedBondId);
  if (!readDemoBond(bond, now).withdrawable) return;
  bonds.set(bond.id, { ...bond, withdrawn: true });
  render(now);
  saveDemo();
  $("reset-demo").focus();
});

$("reset-demo").addEventListener("click", () => {
  if (liveMode) return; // Nothing to reset onchain.
  const bond = bonds.get(selectedBondId);
  bonds.set(bond.id, startDemoBond(bond, Date.now(), bond.id === initialBond.id ? 8 : 0));
  if (demoReceipts.delete(bond.id)) renderReceipts();
  render();
  saveDemo();
  $("stop-heartbeat").focus();
});

function syncBondPicker() {
  const select = $("bond-select");
  const ids = liveMode ? liveBonds.map((bond) => bond.id) : [...bonds.keys()];
  const existing = new Set(Array.from(select.options, (option) => option.value));
  for (const id of ids) {
    if (!existing.has(id)) select.append(new Option(id, id));
  }
  for (const option of Array.from(select.options)) {
    if (!ids.includes(option.value)) option.remove();
  }
  if (liveMode && liveBonds.length && !liveBondById(selectedBondId)) {
    selectedBondId = liveBonds[0].id;
  }
  select.value = selectedBondId;
  $("bond-id").hidden = ids.length > 1;
  $("bond-picker").hidden = ids.length <= 1;
}

$("bond-select").addEventListener("change", (event) => {
  selectedBondId = event.target.value;
  render();
  if (!liveMode) saveDemo();
});

$("view-demo-receipt").addEventListener("click", () => {
  const receipt = $(`receipt-${selectedBondId}`);
  if (receipt) receipt.open = true;
});

const form = $("bond-form");
const submitButton = form.querySelector('button[type="submit"]');
const feedback = $("form-feedback");
const periodMultipliers = { minutes: 60, hours: 3600, days: 86_400 };

function showFormFeedback(message, invalidField) {
  for (const input of form.querySelectorAll('[aria-invalid="true"]')) input.removeAttribute("aria-invalid");
  feedback.textContent = message;
  feedback.dataset.invalid = String(Boolean(invalidField));
  if (invalidField) {
    invalidField.setAttribute("aria-invalid", "true");
    invalidField.focus();
  }
}

$("use-sample-customer").addEventListener("click", () => {
  $("customer").value = sampleCustomer;
  showFormFeedback("Sample customer selected. Sample bonds use no funds or transactions.");
});

form.addEventListener("input", () => {
  if (feedback.dataset.invalid === "true") showFormFeedback("Sample bonds use no funds or transactions.");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = new FormData(form);
  const customer = values.get("customer").trim();
  const amount = parseAmount(values.get("amount").trim());
  const windowSeconds = Number(values.get("window"));
  const periodSeconds = Number(values.get("period")) * periodMultipliers[values.get("period-unit")];

  if (customer !== sampleCustomer && !isWalletAddress(customer)) {
    showFormFeedback("Enter a valid wallet address or use the sample customer.", $("customer"));
    return;
  }
  if (amount === null || amount <= 0n) {
    showFormFeedback("Enter a positive amount with up to 18 decimal places.", $("amount"));
    return;
  }
  if (!Number.isSafeInteger(windowSeconds) || windowSeconds < 1) {
    showFormFeedback("Enter a whole number of seconds for the heartbeat window.", $("window"));
    return;
  }
  if (!Number.isSafeInteger(periodSeconds) || periodSeconds < 1) {
    showFormFeedback("Enter a valid bond period.", $("period"));
    return;
  }

  // Live mode: send a real createBond transaction from the connected
  // wallet. The bond amount is the value locked in the vault.
  if (liveMode) {
    const provider = ethProvider();
    const account = walletAccount();
    if (!provider || !account) {
      showFormFeedback("Connect your wallet to create a bond on Base Sepolia.", null);
      return;
    }
    if (customer === sampleCustomer) {
      showFormFeedback("Enter the real customer wallet address. The sample customer is demo-only.", $("customer"));
      return;
    }
    submitButton.disabled = true;
    showFormFeedback("Check your wallet to confirm the bond…");
    createLiveBond(provider, customer, amount, windowSeconds, periodSeconds)
      .then(async ({ bondId, txHash }) => {
        showFormFeedback(`Bond BB-${String(bondId).padStart(3, "0")} created. Transaction ${txHash}`);
        await refreshLive();
        selectedBondId = `BB-${String(bondId).padStart(3, "0")}`;
        syncBondPicker();
        render();
        if (document.body.dataset.route === "create") location.assign("./monitor.html");
        else monitor.scrollIntoView({ block: "start" });
      })
      .catch((error) => {
        showFormFeedback(error?.message ?? "The bond could not be created.", null);
      })
      .finally(() => {
        submitButton.disabled = false;
      });
    return;
  }

  const id = `SAMPLE-${String(nextBondNumber).padStart(3, "0")}`;
  nextBondNumber += 1;
  bonds.set(id, startDemoBond({
    id,
    provider: walletAccount() ?? initialBond.provider,
    customer,
    amount,
    windowSeconds,
    periodSeconds,
  }, Date.now()));
  selectedBondId = id;
  syncBondPicker();
  showFormFeedback(`${id} created in sample mode. View it in the live bond panel.`);
  render();
  saveDemo();
  if (document.body.dataset.route === "create") location.assign("./monitor.html");
  else {
    const heading = $("live-bond-heading");
    heading.tabIndex = -1;
    heading.focus({ preventScroll:true });
    monitor.scrollIntoView({block:"start"});
  }
});

addContractAddresses();
renderTheme();

// Live mode: swap the sample-mode copy for live copy. The sample wording
// stays in the HTML so the page is honest before deployment.
if (liveMode) {
  for (const label of document.querySelectorAll(".mode-label")) {
    label.textContent = label.classList.contains("outline-label") ? "Live receipts" : "Live · Base Sepolia";
  }
  const relayModeLabel = document.querySelector(".relay-mode-label");
  if (relayModeLabel) relayModeLabel.textContent = "Live";
  const routeIntro = document.querySelector(".route-intro p:last-child");
  if (routeIntro) {
    routeIntro.textContent = "Bonds read live from Base Sepolia. Stop the pinger and watch the Reactive monitor pay the customer.";
  }
  $("use-sample-customer").hidden = true;
  feedback.textContent = "Connect your wallet to create a bond on Base Sepolia.";
  const withdrawButton = $("withdraw-bond");
  withdrawButton.innerHTML = '<i class="fa-solid fa-wallet" aria-hidden="true"></i>Withdraw bond';
  const demoHeading = document.querySelector(".demo-copy h3");
  if (demoHeading) demoHeading.textContent = "Bond controls";
  // Live heartbeat control: one ping from the connected wallet (which
  // must be the bond's registered pinger). Hidden until a live bond is shown.
  const pingButton = document.createElement("button");
  pingButton.type = "button";
  pingButton.className = "button demo-button";
  pingButton.id = "ping-heartbeat";
  pingButton.hidden = true;
  pingButton.innerHTML = '<i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i>Send heartbeat';
  pingButton.addEventListener("click", async () => {
    const bond = liveBondById(selectedBondId);
    const provider = ethProvider();
    if (!bond || !provider) return;
    pingButton.disabled = true;
    showFormFeedback("Check your wallet to confirm the heartbeat…");
    try {
      const txHash = await pingLiveBond(provider, bond.bondId);
      showFormFeedback(`Heartbeat sent. Transaction ${txHash}`);
      await refreshLive();
    } catch (error) {
      showFormFeedback(error?.message ?? "The heartbeat could not be sent.", null);
    } finally {
      pingButton.disabled = false;
    }
  });
  document.querySelector(".demo-actions").append(pingButton);
  refreshLive();
  setInterval(refreshLive, 5000);
}

syncBondPicker();
renderReceipts(
  liveMode
    ? (location.hash.startsWith("#receipt-") ? location.hash.slice(9) : undefined)
    : (location.hash.startsWith("#receipt-") ? location.hash.slice(9) : historicalReceipts[0].id)
);
if (!liveMode) saveDemo();
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload()});
render();
initMotion();
setInterval(() => render(), 100);
