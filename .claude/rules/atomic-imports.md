# Atomic Symbol Edits

A biome hook rewrites unused symbols after every edit, so add each new symbol in the same Edit as its first use.

After every Edit/Write to a non-`.astro` file, the PostToolUse hook in `.claude/settings.json` runs `biome check --write --unsafe --no-errors-on-unmatched --skip=correctness/noUnusedImports` on that file. Whatever is unused *between* two edits gets "fixed":

- an unused function, variable or parameter is renamed with a `_` prefix (`helper` → `_helper`); the next Edit that uses the real name then points at nothing
- an unused import is kept, but `pnpm lint` fails on it (`noUnusedImports` is an error)

**Add a new function, variable or import in the same Edit call as its first use.**

If the edit is too large for one call:
1. Add the usage FIRST (even if it does not resolve yet)
2. Add the definition or import SECOND — it is used the moment it lands, so the hook leaves it alone

After a multi-edit change, grep the file for `_`-prefixed names you did not write.
