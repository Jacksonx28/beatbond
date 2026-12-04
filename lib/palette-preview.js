(() => {
  const root = document.documentElement;
  const palettes = new Set(["original", "cool-slate", "warm-paper"]);
  const preferenceKey = "beatbond-preview-palette";

  function applyPalette(palette) {
    root.dataset.previewPalette = palette;
    try {
      localStorage.setItem(preferenceKey, palette);
    } catch {
      // The selected palette still applies for the current page.
    }
  }

  const requested = new URLSearchParams(location.search).get("palette");
  let saved;
  try {
    saved = localStorage.getItem(preferenceKey);
  } catch {
    // The URL is enough to preview a palette without browser storage.
  }

  applyPalette(palettes.has(requested) ? requested : palettes.has(saved) ? saved : "original");

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.getElementById("preview-palette");
    if (!picker) return;

    picker.value = root.dataset.previewPalette;
    picker.addEventListener("change", () => {
      const palette = picker.value;
      if (!palettes.has(palette)) return;

      applyPalette(palette);
      const url = new URL(location.href);
      url.searchParams.set("palette", palette);
      history.replaceState(history.state, "", url);
      document.dispatchEvent(new Event("palettechange"));
    });
  });
})();
