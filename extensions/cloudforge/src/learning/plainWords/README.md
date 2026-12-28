# Plain words

What every block is and whether you need it, for somebody who does not know the cloud. First the provider's own sentence with a link to its page, then our short version, then what the design itself says. No model is asked, so it is instant, works offline and cannot make things up.

| Where it shows | Made by |
| --- | --- |
| "?" in the bar of a selected block on the canvas | `studio/src/WhatIsThis.tsx` |
| Tab "Explained simply" of a template | `explainTemplate` |
| Page `docs/explained/What is in <architecture>.md` (command "Explain This Design in Plain Words"; a new architecture from a template gets one at once) | `explanationPage`, `withNewBlocks` |

## How it grows

1. **A kind of block without words.** Add one line to `azureWords.ts`, `awsWords.ts` or `googleWords.ts`: `type | name | what it is | part`, and if the standard sentence is not enough, `| what is special when you take it out`. The parts are in `PARTS` in `plainWords.ts`. Every kind of block in a template must have a line.
2. **Its official page.** Add the page to `officialPages.ts` with one sentence copied word for word, in the same change. The link to the Terraform provider is made from the type.
3. **Why a block is in a template.** Write it in `notes` of the template's `learning`, by address. It shows here, in the deployment guide and on the canvas.
4. **The story of a template.** `learning.plain`: `like` is one comparison from daily life, `steps` is what happens, in order.
5. **Why a block is in your own design.** Write it on the block on the canvas. The next update of the page takes over the first paragraph.

Pages move and sentences change. `node src/learning/plainWords/checkOfficialPages.ts` opens every page and compares (Node 24, needs the internet). Microsoft and AWS were compared by a script on 27 December 2026. The Google and Kubernetes sentences were copied through a page reader, because the build environment could not open those sites; run the check for them once.

"Do I need it here?" on the canvas is worked out from the design (`studio/src/doINeedIt.ts`): what refers to the block and what is inside it. General advice only shows for links, permissions, protection, logs and extras.

An update rewrites only "The blocks" on the page. The rest belongs to the person who wrote it.

The engine uses the same words to find blocks by what they do. After a change here, run `python service/scripts/meaning.py words <this checkout>` in cloudforge-backend, and then the command it names.

## How to write

- Everyday words, short sentences. If a cloud word is needed, say what it means.
- Say what it does, not how it is configured.
- Do not promise protection that a setting still has to switch on. Rules of a network security group, for example, do nothing for a private endpoint until `private_endpoint_network_policies` is set on the subnet.
- Look it up on the provider's own page. Do not write from memory.
