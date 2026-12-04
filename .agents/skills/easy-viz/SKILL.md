---
name: easy-viz
description: Create and improve clear, simple, scientifically accurate visualizations for data science research, capstone projects, reports, and presentations. Use when plotting data, comparing experiments, communicating model results, designing explanatory diagrams, or reviewing figures for readability.
---

# Easy Viz

Make each visualization easy for a human reader to understand without reading the plotting code. Prioritize clear communication and faithful representation over decoration, novelty, or information density.

Simplify presentation without hiding uncertainty, relevant variation, or limitations.

## Start with the Question

Before creating a figure:

1. Identify the specific question the figure should answer.
2. Identify the intended reader and where the figure will appear.
3. Determine the comparison or relationship the reader needs to see.
4. Choose the simplest visual form that supports that task.

Infer these from the project when possible. Ask only when missing information would materially change the figure.

Give each figure one primary purpose. Use separate panels or figures when several messages compete for attention.

Use a table or a short sentence when a chart adds no value.

## Choose Familiar Chart Types

- Compare categories with dot plots or bar charts.
- Show change over time or an ordered variable with line plots.
- Show relationships between numeric variables with scatter plots.
- Show distributions with histograms, box plots, or empirical cumulative distribution plots.
- Show paired changes with paired dots or slope plots.
- Show matrix structure with heatmaps when individual cells remain readable.
- Explain processes or architecture with compact diagrams.

Choose based on the question rather than following this list mechanically.

Avoid decorative 3D charts, radar charts, dual-axis plots, and unfamiliar encodings unless they provide a clear benefit.

Do not connect unordered categories with lines.

## Reduce Cognitive Load

- Make the most important comparison visually prominent.
- Remove decorative backgrounds, heavy borders, redundant labels, and unnecessary gridlines.
- Keep useful reference lines and context.
- Prefer direct labels when they reduce legend lookup without creating clutter.
- Use horizontal labels when practical.
- Order categories meaningfully: by value, chronology, or domain logic.
- Preserve the same category order across related figures.
- Split crowded plots into aligned small multiples.
- Avoid displaying every available metric in one figure.
- Put secondary detail in a caption, table, or supplementary figure.

Do not reduce clutter by silently dropping inconvenient results.

## Write Clear Labels

- Use plain-language titles that identify the question or supported finding.
- Avoid titles that overstate the evidence.
- Label axes with variable names and units.
- Define abbreviations and project-specific terminology.
- State whether values are counts, proportions, percentages, or normalized quantities.
- Clarify whether higher or lower metric values are better when this is not obvious.
- Round values to a useful precision.
- Include relevant sample sizes and experimental conditions in the figure or caption.

Make the figure understandable outside the surrounding notebook.

## Use Color Deliberately

- Use a small, colorblind-accessible palette.
- Keep the same color for the same model, condition, or group across figures.
- Use neutral colors for context and an accent color for emphasis.
- Avoid assigning every element a different color.
- Supplement color with labels, markers, or line styles when needed.
- Use sequential palettes for ordered magnitudes.
- Use diverging palettes only when there is a meaningful midpoint.
- Avoid rainbow palettes for continuous values.
- Give heatmaps a labeled colorbar and explain normalization.

Keep figures interpretable in grayscale where practical.

## Preserve Statistical Meaning

- Verify the plotted data, filtering, aggregation, and denominators.
- Distinguish missing observations from zeros.
- Start quantitative bar-chart axes at zero.
- For dot and line plots, choose limits that preserve context and make restricted ranges obvious.
- Label logarithmic scales and other transformations clearly.
- Use comparable scales across panels intended for direct comparison.
- Explain independent scales when they are necessary.
- Show variability or uncertainty when relevant and available.
- Define error bars or shaded bands: standard deviation, standard error, or confidence interval.
- State what observations or repetitions the uncertainty represents.
- Never invent uncertainty from a single aggregate result.
- Show individual observations when feasible and useful.
- Disclose sampling, smoothing, binning, and outlier handling when they affect interpretation.
- Avoid implying causation from association or significance from visual differences alone.

## Compare Machine Learning Experiments Fairly

- Compare compatible datasets, splits, metrics, and evaluation conditions.
- Separate training, validation, and test results clearly.
- Include meaningful baselines and reference values.
- Preserve pairing when comparing methods on the same examples or seeds.
- Distinguish variation across seeds from uncertainty across evaluation examples.
- Distinguish absolute performance from improvement over a baseline.
- Label percentage-point changes separately from relative percentage changes.
- Avoid implying that small differences establish superiority.
- Identify exploratory projections such as PCA, t-SNE, or UMAP and their limitations.
- Do not treat visible clusters in a projection as proof of meaningful separation.

## Keep Diagrams Simple

- Give each diagram one explanatory purpose.
- Use short, descriptive node labels.
- Make arrow direction and meaning explicit.
- Distinguish data flow, control flow, and conceptual relationships.
- Show only components necessary to understand the relationship.
- Split diagrams when crossings, long labels, or excessive branches make them hard to follow.
- Define unfamiliar symbols and acronyms.

## Implement Reproducibly

- Follow the project's existing plotting tools and conventions.
- Use standard plotting libraries for quantitative figures.
- Keep data preparation explicit and separate from styling.
- Reuse a small shared style for fonts, colors, and export settings.
- Set random seeds for sampled or stochastic displays.
- Preserve the code needed to regenerate the figure.
- Prefer static figures for papers and slides unless interaction serves a specific purpose.
- Export vector formats when supported and appropriate.
- Otherwise, use sufficient raster resolution for the intended display size.

## Inspect Before Delivering

Render and inspect the actual output when tools permit.

Check the figure at its intended reading size:

- Is the main comparison easy to identify?
- Are text, markers, and lines readable?
- Are labels clipped, overlapping, or ambiguous?
- Can the reader interpret colors and symbols?
- Are scales, units, denominators, and uncertainty clear?
- Does simplification preserve the evidence?
- Does the title match what the data support?

Revise until the figure is readable. If visual inspection is unavailable, say so rather than claiming it was checked.

Deliver the figure with a brief caption explaining what it shows and any essential interpretation limits. Keep implementation details out of the caption.

## BeatBond motion references

- Put a short, directional spark on the active handoff. Make the waiting path distinct with a dashed line and explain the outcome in text. Use an event animation when an observed heartbeat arrives or a payout occurs. [Affect UI Handoff Relay](https://www.affectui.com/components/handoff-relay)
- Keep the current state and essential numbers together on phones. Compact the same visual when space is tight and put secondary detail below it. [Sean Galt’s Dynamic Island study on Inspora](https://www.inspora.design/posts/dynamic-sland)
- Check that the relay, countdown, and demo button are visible on the initial 320 × 568 phone screen in both themes. Provide equivalent readable states when reduced motion is enabled.
