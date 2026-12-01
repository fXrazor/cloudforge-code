# CloudForge brand assets

Single source of truth for the CloudForge logos. To change the logo later, drop the new
SVGs in this folder (keep the names) and re-run the generator, then rebuild the product.

## Files

- `cloudforge-anvil-purple.svg` — purple tile (`#5B21FF` background, white mark). Used for the
  **launcher / app icons** (Windows `.ico` + tiles, macOS `.icns`, Linux `.png`, server/web icons).
- `cloudforge-anvil-white.svg` — white mark on transparent. Source for the **activity-bar /
  sidebar** mark and anywhere the logo is shown on a dark/blanked surface.

## Where each is used

| Asset | Source | Wired at |
| --- | --- | --- |
| Activity bar / sidebar mark | `cloudforge-anvil-white.svg` (recoloured to `currentColor`) | `extensions/cloudforge/resources/cloudforge-activity.svg` → `package.json` `viewsContainers` |
| Extension marketplace icon | (existing) | `extensions/cloudforge/resources/cloudforge-icon.png` → `package.json` `icon` |
| Windows app icon + tiles | `cloudforge-anvil-purple.svg` | `resources/win32/code.ico`, `code_70x70.png`, `code_150x150.png` |
| macOS app icon | `cloudforge-anvil-purple.svg` | `resources/darwin/code.icns` (built on macOS with `iconutil`) |
| Linux app icon | `cloudforge-anvil-purple.svg` | `resources/linux/code.png` |
| Server / web icons | `cloudforge-anvil-purple.svg` | `resources/server/favicon.ico`, `code-192.png`, `code-512.png` |

The activity-bar mark uses `fill="currentColor"` so VS Code tints it to the theme foreground
(the "blanked" look), exactly as before — it adapts to light and dark without a second file.

## Regenerating the launcher icons

`generate-icons.mjs` renders the purple SVG to the raster sizes and packs the `.ico` files.
It needs `@resvg/resvg-js` and `to-ico` (fetched on first run). Run from the repo root:

    node extensions/cloudforge/resources/brand/generate-icons.mjs

On macOS, build `code.icns` from the generated PNGs with `iconutil` (the script prints the
command). The activity-bar SVG needs no generation — edit it directly.