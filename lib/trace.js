const stageCopy = {
  healthy: ["Receiving pings", "Lasna checks each heartbeat. The vault stays locked."],
  stopped: ["Pings stopped", "Lasna watches for the heartbeat window to expire."],
  waiting: ["Window expired", "Lasna checks again before the vault can pay."],
  breached: ["Customer paid", "Lasna triggered the vault to pay the sample customer."],
  ended: ["Ready to withdraw", "The bond period ended. The provider can withdraw."],
  completed: ["SLA met", "The provider withdrew the sample bond and recorded a receipt."],
};

const visibleSeconds = 44;
const heartbeat = [
  [-23, 0], [-16, 0], [-12, -.2], [-8, 0], [-5, .15], [0, -1],
  [5, .5], [10, -.25], [15, 0], [20, 0],
];

function getStage(view) {
  if (view.status === "COMPLETED") return "completed";
  if (view.state === "healthy" || view.state === "stopped") {
    return view.remaining === 0 ? "waiting" : view.state;
  }
  return view.state;
}

export function mountTrace(panel) {
  if (!panel) return () => {};

  const canvas = panel.querySelector("canvas");
  const context = canvas.getContext("2d");
  const packet = panel.querySelector("#relay-packet");
  const monitor = panel.querySelector(".relay-node--monitor .relay-node-icon");
  const vault = panel.querySelector(".relay-node--vault .relay-node-icon");
  const status = panel.querySelector("#relay-status");
  const explanation = panel.querySelector("#relay-explanation");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  let stage;
  let bondId;
  let age = 8;
  let ageMeasuredAt = performance.now();
  let width = 0;
  let height = 0;
  let visible = true;
  let frame = 0;
  let lastFrame = 0;
  let traceColor, gridColor;
  let progressMotion, nodeMotion;

  function draw(now = performance.now()) {
    if (!context || !width || !height) return;
    const baseline = Math.floor(height / 2) + .5;
    context.clearRect(0, 0, width, height);
    context.beginPath();
    for (let x = 12.5; x < width; x += 14) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    context.strokeStyle = gridColor;
    context.globalAlpha = .42;
    context.lineWidth = 1;
    context.stroke();
    context.globalAlpha = 1;

    context.beginPath();
    context.moveTo(-50, baseline);
    if (stage === "healthy" || stage === "stopped") {
      const elapsed = stage === "healthy" && !reducedMotion.matches
        ? Math.max(0, Math.min(1, (now - ageMeasuredAt) / 1000))
        : 0;
      const x = width * .62 * (1 - (age + elapsed) / visibleSeconds);
      for (const [offset, scale] of heartbeat) {
        context.lineTo(x + offset, baseline + height * .34 * scale);
      }
    }
    context.lineTo(width, baseline);
    context.strokeStyle = traceColor;
    context.lineWidth = 1.6;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
  }

  function tick(now) {
    if (now - lastFrame > 30) {
      draw(now);
      lastFrame = now;
    }
    frame = requestAnimationFrame(tick);
  }

  function syncDrawing() {
    cancelAnimationFrame(frame);
    const palette = getComputedStyle(panel);
    traceColor = palette.getPropertyValue("--relay-state-color").trim();
    gridColor = palette.getPropertyValue("--relay-border").trim();
    draw();
    if (context && visible && stage === "healthy" && !reducedMotion.matches) {
      frame = requestAnimationFrame(tick);
    }
  }

  function cancelMotion() {
    progressMotion?.cancel();
    nodeMotion?.cancel();
  }

  function movePacket(toVault) {
    cancelMotion();
    if (reducedMotion.matches || !visible) return;

    const first = toVault ? "50%" : "0%";
    const last = toVault ? "100%" : "50%";
    const destination = toVault ? vault : monitor;
    progressMotion = packet.animate([
      { left: first, opacity: 0 },
      { opacity: 1, offset: .14 },
      { opacity: 1, offset: .84 },
      { left: last, opacity: 0 },
    ], { duration: 1450, easing: "ease-in-out" });
    nodeMotion = destination.animate([
      { transform: "scale(1)" },
      { transform: "scale(1.09)" },
      { transform: "scale(1)" },
    ], { duration: 540, delay: 1220, easing: "ease-in-out" });
  }

  if (context) {
    new ResizeObserver(([{ contentRect }]) => {
      ({ width, height } = contentRect);
      const density = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      draw();
    }).observe(canvas);
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncDrawing();
  }).observe(panel);

  reducedMotion.addEventListener("change", () => {
    cancelMotion();
    syncDrawing();
  });

  return (view, selectedId) => {
    if (!view) {
      syncDrawing();
      return;
    }

    const nextStage = getStage(view);
    const changed = stage !== nextStage || bondId !== selectedId;
    const receivedPing = nextStage === "healthy" && (changed || view.age < age);
    const triggeredPayout = stage && stage !== "breached" && nextStage === "breached" && bondId === selectedId;
    const ageChanged = age !== view.age;

    if (changed || ageChanged) {
      age = view.age;
      ageMeasuredAt = performance.now();
    }

    if (changed) {
      cancelMotion();
      stage = nextStage;
      bondId = selectedId;
      panel.dataset.relayStage = stage;
      const [label, detail] = stageCopy[stage];
      status.textContent = label;
      explanation.textContent = detail;
      syncDrawing();
    } else if (ageChanged && (stage !== "healthy" || reducedMotion.matches)) {
      draw();
    }

    if (triggeredPayout || receivedPing) movePacket(triggeredPayout);
  };
}
