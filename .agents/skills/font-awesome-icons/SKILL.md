---
name: font-awesome-icons
description: Use the existing Font Awesome Free Solid library for BeatBond interface icons. Apply it when adding or reviewing navigation, buttons, statuses, and diagram symbols.
---

# Font Awesome icons

- Reuse the self-hosted font and icon mappings in `assets/icons.css`. When a mapping is missing, verify the name and codepoint against Font Awesome Free Solid 6.7.2 and add it to that file.
- Pair icons with readable labels for actions and important states. Use `aria-hidden="true"` on the icon when the surrounding text or control already supplies the accessible name.
- Give icon-only buttons an action-specific accessible name and a tap target of at least 44 px on phones. Expose pressed or expanded states when applicable.
- Use descriptive text alongside color for status. Use a consistent icon family, size, and weight across related controls. Reserve the custom BeatBond emblem and heartbeat line for the brand and relay visualization.
- Use Font Awesome icons for UI symbols in place of emoji. Review the rendered icons in light and dark mode at the narrowest supported width.
