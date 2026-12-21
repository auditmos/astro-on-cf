# Astro

## Pages, layouts, components

- Pages live in `src/pages/`. File path → URL route. `.astro`, `.md` and `.ts` (endpoints) are valid; `.mdx` needs `pnpm astro add mdx` first.
- Layouts in `src/layouts/`. Wrap children with `<slot />`. Re-use across pages.
- A reusable component gets its own folder under `src/` once a second page needs it; there is no `src/components/` waiting for them.
- Path alias `@/*` resolves to `src/*`.
- `src/fetch.ts` is reserved, like `src/middleware.ts`: Astro loads it as its advanced-routing entry. Name a fetch helper something else.

## Markup

- The compiler does not repair HTML: an unclosed tag fails the build, and invalid nesting (a `<div>` inside a `<p>`) is emitted as written.
- A line break between inline elements is a space, as in HTML. `astro.config.mjs` sets `compressHTML: true` for this; Astro's own default (`"jsx"`) drops it, so `<a>one</a>` and `<a>two</a>` on consecutive lines would render as `onetwo`. Examples written for the default use `{" "}`, which works here too.

## Tests under `src/`

`astro dev` pre-bundles what every file under `src/` imports. `astro.config.mjs` keeps `*.test.ts` out of that scan, since a Node-only import in a test stops the dev server from starting. A test helper under any other name is still scanned, so keep Node-only imports out of it.

## Server vs client

- Astro components run **server-side at request time** by default (this template uses `output: "server"` on Cloudflare Workers).
- Top frontmatter (`---` block) runs on the server only — DB calls, env access, secrets all fine.
- Hydrate islands with `client:load`, `client:idle`, `client:visible`, `client:media`, `client:only="<framework>"`. Default is **no JS shipped** — only add directives when you need client interactivity.
- This template has no framework integrations (React/Vue/Svelte) by default. Add them with `pnpm astro add react` (etc.) when you actually need an island.

## Loading on demand

- Use `client:visible` for heavy islands below the fold. For a tool opened on demand, load its module with `import()` when the control is activated and check that a first keyboard or touch activation works.
- When a project has likely next destinations, enable `prefetch: true` and mark those internal links with `data-astro-prefetch`. The default strategy prefetches on hover or focus. Compare cold and warm navigation before marking more links.

## Cloudflare request context

Bindings come from `env` (see "Cloudflare runtime" in `AGENTS.md`). Every `Astro.locals.runtime.*` getter throws (removed in Astro 6); per request use `Astro.request.cf` (CF metadata), the global `caches`, and `Astro.locals.cfContext` (ExecutionContext, for `waitUntil`).

## Data fetching

- Prefer fetching in the page frontmatter when the data is page-scoped — runs once on the server, ships as HTML.
- Use `Astro.props` to pass server-fetched data to components.
- Don't fetch in client islands unless the data is user-specific or live — prefer SSR.

## Content collections (when adding markdown)

- Define collections in `src/content.config.ts`, not `src/content/config.ts`: Astro rejects the legacy path with `LegacyContentConfigError`.
- Every collection needs a `loader` (`glob` / `file` from `astro/loaders`). Import `z` from `astro/zod` (`astro:schema` is deprecated).
- Markdown is processed by Sätteri, not remark/rehype. To use remark or rehype plugins, install `@astrojs/markdown-remark` and set `markdown.processor` ([guide](https://docs.astro.build/en/guides/upgrade-to/v7/)).
- Read with `getCollection()` / `getEntry()`. Types are generated into `.astro/types.d.ts`, which `tsconfig.json` already includes.

```ts
// src/content.config.ts
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const blog = defineCollection({
	loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
	schema: z.object({ title: z.string(), date: z.coerce.date() }),
});

export const collections = { blog };
```
