# CloudForge brand assets

Single source of truth for the CloudForge logos. To change the logo later, drop the new
SVGs in this folder (keep the names) and re-run the generator, then rebuild the product.

## Files

- `cloudforge-anvil-purple.svg` — purple tile (`#5B21FF` background, white mark). Used for the
  **large logo display** (the welcome/walkthrough background image).
- `cloudforge-anvil-white.svg` — white mark on transparent. Source/reference for the anvil mark.

## Where each is used

| Asset | Source | Wired at |
| --- | --- | --- |
| Activity bar / sidebar mark | **old "F" mark** (theme-adaptive `currentColor`) | `extensions/cloudforge/resources/cloudforge-activity.svg` → `package.json` `viewsContainers` |
| App tray / desktop taskbar / app icons | **old icons** (unchanged) | `resources/win32/code.ico`, `resources/darwin/code.icns`, `resources/linux/code.png` |
| Welcome / walkthrough large logo (background) | `cloudforge-anvil-purple.svg` | `extensions/cloudforge-welcome/media/cloudforge.png` (rendered 512px) |
| Extension marketplace icon | (existing) | `extensions/cloudforge/resources/cloudforge-icon.png` → `package.json` `icon` |

The sidebar keeps the old "F" mark with `fill="currentColor"` so VS Code tints it to the theme
foreground (the "blanked" look) — it adapts to light and dark. The large welcome image uses the
purple forge anvil.

## Regenerating the welcome logo

`generate-icons.mjs` renders the purple SVG to the raster icons. To regenerate just the welcome
image (512px PNG), run it and copy the 512px render to
`extensions/cloudforge-welcome/media/cloudforge.png`, or use `@resvg/resvg-js` directly:

    node -e "const{Resvg}=require('@resvg/resvg-js');const fs=require('fs');fs.writeFileSync('extensions/cloudforge-welcome/media/cloudforge.png',new Resvg(fs.readFileSync('extensions/cloudforge/resources/brand/cloudforge-anvil-purple.svg','utf8'),{fitTo:{mode:'width',value:512}}).render().asPng())"

The activity-bar SVG needs no generation — edit it directly.