# Terraform and OpenTofu sidebar brand research

**Checked:** 2026-12-02<br>
**Scope:** First-party logo/asset sources and usage terms for a small, accessible sidebar link to each registry. References only: no logo artwork was downloaded, rendered, changed, or embedded.

## Findings

| Project | Official source and candidate | Usage/licensing status |
|---|---|---|
| OpenTofu | The [OpenTofu `brand-artifacts` repository](https://github.com/opentofu/brand-artifacts) is in the project's official GitHub organization. Its [symbol-only, transparent SVG directory](https://github.com/opentofu/brand-artifacts/tree/main/symbol-only/transparent/SVG) lists `on-light.svg`, `on-dark.svg`, and monochrome variants. These are first-party candidates suited by format and variant naming to a compact sidebar mark; actual dimensions/appearance were not inspected. The [specific light-background candidate](https://github.com/opentofu/brand-artifacts/blob/main/symbol-only/transparent/SVG/on-light.svg) is linked for reference only. The official registry is [search.opentofu.org](https://search.opentofu.org/). | The repository's [LICENSE](https://github.com/opentofu/brand-artifacts/blob/main/LICENSE) contains MPL-2.0 text and directs trademark use to the [Linux Foundation Trademark Usage Policy](https://www.linuxfoundation.org/legal/trademark-usage). That policy says copyright licenses do not imply trademark/logo rights; use official logo versions, do not alter marks, and it allows a logo to link to a relevant project page subject to the policy. It also restricts logo use to promote products/services without written permission. GitHub's repository license metadata is `NOASSERTION`, and the MPL text itself excludes trademark/logo rights. No specific OpenTofu brand guide was found in the inspected materials; `/brand/` returned 404. The LF trademark list page checked did not explicitly list “OpenTofu”; that absence does not establish ownership or permission. Confirm the distributed-app sidebar use with OpenTofu/LF before release. |
| Terraform | The official [HashiCorp Terraform repository](https://github.com/hashicorp/terraform) is a first-party software source, but this research did not verify a suitable official standalone sidebar SVG there. Its [`LICENSE`](https://github.com/hashicorp/terraform/blob/main/LICENSE) explicitly says it grants no rights in the licensor's or affiliates' trademarks or logos. | HashiCorp brand/trademark page attempts (`/brand`, `/brand-guidelines`, and `/trademark-policy`) returned HTTP 429, so current official asset instructions or approval terms could not be verified. Treat the Terraform logo as not cleared for this use until an accessible official HashiCorp/IBM brand source or written approval confirms the asset and terms. Do not substitute an unofficial third-party SVG. |

## Sidebar accessibility notes

- Keep the clickable target at least **24 × 24 CSS px**, or meet WCAG 2.2's spacing exception; the mark itself may be visually smaller within the target ([W3C SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)).
- Give an icon-only control a programmatic name such as “OpenTofu Registry” or “Terraform Registry,” expose its link role and current/selected state, and retain visible focus ([W3C SC 4.1.2](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html)).
- Ensure meaningful icon/control and state indicators meet **3:1 non-text contrast** against adjacent colors ([W3C SC 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)). Prefer the project's supplied light/dark variant over recoloring a mark.
- Treat provider/module package logos as separate third-party assets; the registry/project mark does not grant rights to package authors' marks.

## Gaps and next decision

OpenTofu has a discoverable official SVG source, but the applicable permission for a branded navigation item in a distributed app remains unclear without project/LF confirmation. A suitable, authorized Terraform SVG and accessible current usage guidance were not verified because HashiCorp pages were rate-limited and the Terraform source license disclaims logo rights. Keep both sidebar links text-labeled; do not ship either mark until the relevant rights/usage check is resolved.
