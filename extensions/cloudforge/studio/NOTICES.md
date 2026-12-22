# Asset provenance

- CloudForge product icon and cloud resource icons were copied from the existing local CloudForge assets for this preview. Azure, AWS and Google Cloud service marks remain subject to their respective provider trademark and icon terms. This preview does not confer additional redistribution rights. Review those terms before shipping.
- Mona Sans variable font is bundled with `assets/MonaSans-OFL.txt` (see exact local license filename in assets).
- Inter variable font was obtained from the official rsms/inter repository at `docs/font-files/InterVariable.woff2`. Its license is included as `assets/Inter-LICENSE.txt`.
- Lucide icon components are supplied by the installed lucide-react package under its package license.
- React, React DOM, React Flow and other library licenses remain in their package distributions. The independent preview is excluded from desktop extension packaging pending distribution notice review.

No proprietary Brainboard or Miro source code was copied. Reference work used visible UI and computed-layout observations in user-authorized browser tabs.

- CloudLab Forge 3.0 source UI components and styles were adapted with the user's explicit authorization. Exact source paths and boundaries are in SOURCE-PROVENANCE.md.
- Monaco Editor 0.52.2 is bundled from the source app's local distribution under Microsoft's MIT license, retained in assets/monaco/LICENSE.txt. Upstream provenance is retained in assets/monaco/PROVENANCE.md.
- JetBrains Mono faces and bundled font license/provenance notices are in assets/fonts.
- Additional provider service icons are copied from the source catalogue's referenced local icon paths. Provider marks retain their original trademark/icon terms.

- The Icons & Logos library in `assets/icon-library/` is vendored from [theSVG](https://github.com/GLINCKER/thesvg) (MIT, `assets/icon-library/LICENSE-theSVG.txt`) by `scripts/vendor-thesvg.mjs`; the commit is recorded in `index.json`. Each icon keeps its publisher's declared licence in `index.json`; only redistributable licences were copied, files are unmodified, and icons whose licence asks for credit are listed in `assets/icon-library/ATTRIBUTION.md`. The Kubernetes resource icons are the Kubernetes community set (Apache-2.0). Brand marks remain trademarks of their owners.
- Provider identity marks (Azure, Amazon Web Services, Google Cloud) are from [Devicon](https://github.com/devicons/devicon/tree/32fe1d3b3f36ad11f90ab94f7db59738139c2bf6/icons), revision `32fe1d3b3f36ad11f90ab94f7db59738139c2bf6`. MIT copyright/permission text is retained in `assets/Devicon-LICENSE.txt`. These identify providers; their trademarks remain with the respective owners.
- `assets/catalog-icons/azure/azure-app-services.svg` and `azure-static-apps.svg` are Microsoft's Azure architecture icons (release V24, `App Services` and `Static Apps`), taken from the `@squinch/pack-azure@0.24.0` npm redistribution. Microsoft permits their use in architecture diagrams, training materials and documentation; Microsoft reserves all other rights.
- The deployment globe uses [globe.gl](https://github.com/vasturiano/globe.gl) 2.46.2 and three-globe (MIT, Vasco Asturiano), [three.js](https://github.com/mrdoob/three.js) 0.187 (MIT), [h3-js](https://github.com/uber/h3-js) (Apache-2.0), [topojson-client](https://github.com/topojson/topojson-client) (ISC) and [world-atlas](https://github.com/topojson/world-atlas) 2.0.2 country outlines (ISC; Natural Earth data, public domain). Licences remain in their package distributions. Region coordinates in `src/globe/cloudRegions.ts` are city-level locations from the providers' public region lists.
- The page editor in `src/pageEditor/` is built on [ProseMirror](https://prosemirror.net) (MIT, Marijn Haverbeke and others). Licences remain in the package distributions. Its features were modelled on [AFFiNE](https://github.com/toeverything/AFFiNE) (MIT outside its backend directories); no AFFiNE source code was copied.
