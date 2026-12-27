# Plain words

What every block is and whether you need it, for somebody who does not know the cloud. No model is asked, so it is instant, works offline and cannot make things up.

| Where it shows | Made by |
| --- | --- |
| "?" in the bar of a selected block on the canvas | `studio/src/WhatIsThis.tsx` |
| Tab "Explained simply" of a template | `explainTemplate` |
| Page `docs/explained/What is in <architecture>.md` (command "Explain This Design in Plain Words"; a new architecture from a template gets one at once) | `explanationPage`, `withNewBlocks` |

## How it grows

1. **A kind of block without words.** Add one line to `azureWords.ts`, `awsWords.ts` or `googleWords.ts`: `type | name | what it is | part`, and if the standard sentence is not enough, `| what is special when you take it out`. The parts are in `PARTS` in `plainWords.ts`. Every kind of block in a template must have a line.
2. **Why a block is in a template.** Write it in `notes` of the template's `learning`, by address. It shows here, in the deployment guide and on the canvas.
3. **The story of a template.** `learning.plain`: `like` is one comparison from daily life, `steps` is what happens, in order.
4. **Why a block is in your own design.** Write it on the block on the canvas. The next update of the page takes over the first paragraph.

An update rewrites only "The blocks" on the page. The rest belongs to the person who wrote it.

## How to write

- Everyday words, short sentences. If a cloud word is needed, say what it means.
- Say what it does, not how it is configured.
- Do not promise protection that a setting still has to switch on. Rules of a network security group, for example, do nothing for a private endpoint until `private_endpoint_network_policies` is set on the subnet.
- Look it up on the provider's own page. Do not write from memory.
