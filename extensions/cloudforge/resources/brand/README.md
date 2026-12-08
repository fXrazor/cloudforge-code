# CloudForge brand assets

Single source of truth for the CloudForge logos. To change the logo later, drop the new
SVGs in this folder and re-run the generator, then rebuild the product.

## Files

- `cloudforge-fire4-purple.svg` — purple tile (`#5B21FF` background, white mark). Used for the
  **large logo display** (the welcome/walkthrough background image).
- `cloudforge-fire4-white.svg` — white mark, transparent. Source for the **empty-window watermark**
  (the faded `.letterpress` logo), recoloured per theme.
- `cloudforge-anvil-*.svg` — the previous anvil marks (superseded by fire4; kept for reference).

## Where each is used

| Asset | Source | Wired at |
| --- | --- | --- |
| Empty-window watermark (large faded logo) | `cloudforge-fire4-white.svg` (recoloured per theme) | `src/vs/workbench/browser/parts/editor/media/letterpress-{light,dark,hcLight,hcDark}.svg` (**core — needs full rebuild**) |
| Welcome / walkthrough large logo | `cloudforge-fire4-purple.svg` | `extensions/cloudforge-welcome/media/cloudforge.png` (rendered 512px) |
| Activity bar / sidebar mark | **old "F" mark** (theme `currentColor`) | `extensions/cloudforge/resources/cloudforge-activity.svg` |
| Restore activity bar | Gauge silhouette. The workbench masks it, so idle follows the theme. Checked uses brand purple: `#5B21FF` light, `#b29aff` dark | `extensions/cloudforge/resources/history/restore-mark.svg`, `restore-mark-open.svg`, `restore-mark-open-dark.svg` |
| App tray / desktop taskbar / app icons | **old icons** (unchanged) | `resources/win32/code.ico`, `resources/darwin/code.icns`, `resources/linux/code.png` |
| Extension marketplace icon | (existing) | `extensions/cloudforge/resources/cloudforge-icon.png` |

Small logos and icons keep the original **F**; the fire4 mark is used only for the large
watermark and the welcome image.

## Regenerating

- **Welcome image (512px PNG):** render `cloudforge-fire4-purple.svg` to PNG and write it to
  `extensions/cloudforge-welcome/media/cloudforge.png` (see `generate-icons.mjs` / `@resvg/resvg-js`).
- **Watermark (core):** the `letterpress-*.svg` files are generated from `cloudforge-fire4-white.svg`
  recoloured per theme (light `#000000`@0.1, dark `#FFFFFF`@0.22, hcLight `#D9D9D9`, hcDark `#3C3C3C`).
  These are workbench-core and only take effect after a full product rebuild.

The activity-bar SVG needs no generation — edit it directly.