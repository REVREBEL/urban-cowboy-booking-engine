# Merge and validation audit

## Reconciliation

- Sources: shadcn(1).zip and skills.zip, provided in this conversation.
- Preserve the 10 original guide families and add the Radix-to-Base UI migration family as the eleventh guide, with nine migration references.
- The newer shadcn core supersedes its historical counterpart: CLI, MCP, customization, composition, styling, forms and base differences. The three original behavioral evaluation cases are identical to cases 1–3 in the newer suite; keep the newer ten-case suite.
- Consolidate five exact cross-archive duplicate files (registry reference, icon rules, two PNG assets and original agent metadata), plus the superseded versions identified above. Root agent metadata is updated and a root SVG icon added; PNGs are retained once.
- Keep distinct specialist guides, examples, templates and references rather than combining them into one long document. Shared subject matter is intentional; the root router establishes authority when examples disagree.
- Remove nested installable skill entry points, replace platform-specific context injection with explicit CLI preflight, and fix internal guide links and icon references.
- Keep missing upstream documents explicitly identified in README.md.

## Checks

- Exactly one installable SKILL.md; name matches the shadcn folder.
- YAML metadata parses; both agent icon paths resolve relative to the skill root; SVG parses as XML.
- Local Markdown file links resolve; missing upstream license and contribution files are explicitly noted rather than linked.
- Byte-identical duplicate content scan: no duplicate file groups remain. Pairwise line-similarity scan (65% threshold, comparable-length Markdown files, excluding the generated index) found no additional near-identical files. This is a heuristic, not a semantic proof.
- JSON evaluation and component configuration files parse; tsconfig template uses valid JSON-with-comments syntax.
- Shell, Node and Python scripts checked for syntax only.
- All ten supplied behavioral evaluation cases retained, but not executed against a live frontend project.
- Structural validation is local; no assertion of successful installation in a particular agent platform or successful execution of third-party examples.
