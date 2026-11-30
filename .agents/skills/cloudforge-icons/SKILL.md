---
name: cloudforge-icons
description: "Find and use brand logos, cloud service icons (AWS, Azure, Google Cloud) and official Kubernetes icons from the theSVG library bundled in CloudForge. Use when a diagram, Studio feature, template preview, doc or test needs an icon or logo, when adding icons to the canvas or Replace icon picker, or when updating the bundled icon library."
---

# CloudForge icons & logos (theSVG)

CloudForge bundles the [theSVG](https://github.com/GLINCKER/thesvg) icon and logo library (MIT) inside the Studio assets. Use it before drawing, downloading or inventing an icon.

## Where it lives

| What | Path (repo root `fXrazor/vscode`) |
| --- | --- |
| SVG files, one per icon | `extensions/cloudforge/studio/assets/icon-library/thesvg/<slug>.svg` |
| Searchable index | `extensions/cloudforge/studio/assets/icon-library/index.json` |
| Credits for CC-BY / Apache / MPL icons | `extensions/cloudforge/studio/assets/icon-library/ATTRIBUTION.md` |
| theSVG licence | `extensions/cloudforge/studio/assets/icon-library/LICENSE-theSVG.txt` |
| Update script | `extensions/cloudforge/studio/scripts/vendor-thesvg.mjs` |
| Studio code | `studio/src/iconLibrary.ts` (load, search, path checks), `studio/src/IconLibrary.tsx` (browser UI) |

At runtime the Studio webview serves them at `./assets/icon-library/thesvg/<slug>.svg`. Inside Studio code always build paths with `libraryIconPath(slug)` and check stored paths with `isLibraryIconPath(path)`.

## The index

`index.json` has `collections`, `categories` and `icons`. Each icon:

```json
{ "slug": "k8s-pod", "title": "Pod", "collection": "k8s", "categories": ["Kubernetes"], "license": "Apache-2.0", "url": "…", "hex": "326CE5", "aliases": ["…"], "kind": "service" }
```

Collections: `brands` (~4,400 product and company logos), `aws`, `azure`, `gcp` (cloud architecture icons; `kind` is `service`, `resource`, `category`…), `k8s` (the 38 official Kubernetes community resource icons: pod, deployment, service, ingress, namespace, configmap, secret, PV/PVC, RBAC, node and control-plane parts), `community`, `flags`. The `Kubernetes` category also covers the Kubernetes, Helm and k3s logos and AKS/EKS/GKE.

## Finding an icon

```bash
cd extensions/cloudforge/studio
# Ranked search by title, alias, slug or category
node -e "const i=require('./assets/icon-library/index.json').icons;const q=process.argv[1].toLowerCase();console.log(i.filter(x=>(x.title+' '+x.slug+' '+(x.aliases||[]).join(' ')+' '+x.categories.join(' ')).toLowerCase().includes(q)).slice(0,20).map(x=>x.slug+'  '+x.title+'  ['+x.collection+', '+x.license+']').join('\n'))" "kubernetes"
# Everything in one collection or category
node -e "console.log(require('./assets/icon-library/index.json').icons.filter(x=>x.categories.includes('Kubernetes')).map(x=>x.slug).join('\n'))"
```

In Studio code use `searchIcons(index.icons, { query, collection, category })` from `iconLibrary.ts`; it ranks exact and prefix title matches first.

## Using icons in the product

- **On the canvas:** a drawing with `kind: 'icon'`, `icon: libraryIconPath(slug)` and the caption in `text` (see `App.tsx` `addItem`). Drag data type: `application/x-cloudforge-icon` with `{ slug, title }`.
- **On a resource:** `iconOverride: { icon: libraryIconPath(slug), label: title, provider: resource.provider }`. It is saved with the view state like any Replace icon choice; Terraform is untouched.
- **Elsewhere in the extension or docs:** reference the file by path; do not copy SVGs into other folders unless a build step needs it.

## Licence rules

- Every icon keeps the licence its publisher declared (`license` field). Only redistributable licences were vendored (CC0, MIT, Apache-2.0, BSD, ISC, MPL, CC-BY, CC-BY-SA, CC-BY-ND, OFL). Icons marked trademark-only, fair use, proprietary, GPL/AGPL or non-commercial were left out, as was the `auth-badges` collection.
- **Do not edit the SVG files** (CC-BY-ND forbids changes). Recolour or resize with CSS or SVG attributes on the element that shows them.
- Logos are trademarks of their owners. Use them to identify a product in a diagram, not to imply endorsement.
- If you ship icons outside Studio, carry `ATTRIBUTION.md` and `LICENSE-theSVG.txt` with them.

## Updating the library

```bash
git clone --depth 1 https://github.com/GLINCKER/thesvg.git /tmp/thesvg
cd extensions/cloudforge/studio
node scripts/vendor-thesvg.mjs /tmp/thesvg
node --test src/iconLibrary.test.ts
```

The script rebuilds `assets/icon-library/` from scratch, prints what it skipped and why, and records the theSVG commit in `index.json` (`revision`). Review new licence strings in the skipped list before widening `allowedLicences`.
