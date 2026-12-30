# Tailwind Master Skill

Install the `tailwind/` folder as a single skill using the host's supported skill import mechanism. `SKILL.md` is the sole discoverable entry point; `guides/*/GUIDE.md` are internal routes, not separately installed skills.

The six specialist guides retain their original resources. The former new-features guide is integrated into Patterns. The master references, assets, and agent configuration are retained. Advanced Layouts is integrated from the supplied tailwindcss-advanced-layouts source with targeted v4 and accessibility corrections. The duplicate implementation playbook is represented by its existing canonical copy.

## Optional documentation snapshot

From the skill root, after reviewing and accepting the upstream license, run:

```sh
python guides/tailwind-v4-docs/scripts/sync_tailwind_docs.py --accept-docs-license
```

The snapshot is not bundled. `--local-repo` reads a committed ref in a temporary checkout and does not reset or switch the supplied repository. Refresh the local source yourself if needed. Keep the generated snapshot local.

See [the master router](SKILL.md) for all routes and resources.
