const revealSelector = "[data-reveal]";

export function initMotion() {
  if (!("IntersectionObserver" in window)) return;
  const sections = [...document.querySelectorAll(revealSelector)];
  if (!sections.length) return;

  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const seen = new WeakSet();
  const entering = new Set();
  let pendingFrame = 0;

  function finish(section) {
    section.removeAttribute("data-revealing");
    entering.delete(section);
  }

  function skip(section) {
    observer.unobserve(section);
    seen.add(section);
    finish(section);
  }

  function isDestination(section) {
    const destination = document.querySelector(":target");
    return destination && (section.contains(destination) || destination.contains(section));
  }

  const observer = new IntersectionObserver((entries) => {
    if (preference.matches) return;
    for (const entry of entries) {
      const section = entry.target;
      if (!entry.isIntersecting || seen.has(section)) continue;

      observer.unobserve(section);
      seen.add(section);
      if (entry.boundingClientRect.top <= 0 || section.contains(document.activeElement) || isDestination(section)) continue;
      entering.add(section);
      section.setAttribute("data-revealing", "");
    }
  }, { rootMargin: "0px 0px -12px 0px" });

  function suspend() {
    cancelAnimationFrame(pendingFrame);
    observer.disconnect();
    for (const section of entering) finish(section);
  }

  function schedule() {
    suspend();
    if (preference.matches) return;

    // The browser may restore its previous scroll offset after pageshow.
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = requestAnimationFrame(() => {
        for (const section of sections) {
          if (seen.has(section)) continue;
          if (section.getBoundingClientRect().top < window.innerHeight ||
              section.contains(document.activeElement) ||
              isDestination(section)) {
            skip(section);
          } else {
            observer.observe(section);
          }
        }
      });
    });
  }

  function onAnimationEnd(event) {
    if (event.animationName === "beatbond-enter" && entering.has(event.target)) {
      finish(event.target);
    }
  }

  document.addEventListener("animationend", onAnimationEnd);
  document.addEventListener("animationcancel", onAnimationEnd);
  document.addEventListener("focusin", (event) => {
    for (const section of sections) {
      if (section.contains(event.target)) skip(section);
    }
  });
  window.addEventListener("hashchange", () => {
    for (const section of sections) {
      if (isDestination(section)) skip(section);
    }
  });
  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", schedule);
  preference.addEventListener?.("change", schedule);

  if (document.readyState === "complete") schedule();
}
