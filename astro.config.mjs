// @ts-check
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { localSecretWarnings } from "./scripts/local-secrets.ts";
import { serverPort } from "./scripts/server-port.ts";

// https://astro.build/config
export default defineConfig({
	output: "server",
	server: ({ command }) => ({ port: serverPort(command, process.env.PORT) }),
	// The origin canonical URLs, the sitemap and robots.txt resolve against. Read
	// from the environment because the value is per-clone and per-environment, and
	// baked at build time — `SITE_URL=https://staging.example.com pnpm deploy:staging`
	// carries it through, since `cf deploy` builds first.
	//
	// The fallback is a placeholder on purpose: it is visibly wrong in a sitemap,
	// where a plausible-looking guess would not be. Unset, the endpoints and the
	// layout fall back to the origin the request arrived on rather than to this.
	site: process.env.SITE_URL ?? "https://example.com",
	adapter: cloudflare({
		// Left unset, the adapter picks `cloudflare-binding` and writes an
		// `images: { binding: "IMAGES" }` into its generated config that nobody
		// chose — a runtime dependency on a paid product, plus a dashboard step
		// every clone has to discover for itself. Compiling at build time and
		// passing through at runtime is the right default for a mostly-static
		// template: transforms happen once, on our machine, and the deployed
		// Worker needs no image binding at all.
		//
		// Need remote or on-demand transforms? Set `runtime: "cloudflare-binding"`,
		// enable Cloudflare Images on the zone, and add a `bindings.images()` to
		// cloudflare.config.ts — the adapter will use yours rather than inventing one.
		// https://developers.cloudflare.com/images/transform-images/bindings/
		imageService: { build: "compile", runtime: "passthrough" },
	}),
	// Astro 7 defaults to "jsx", which drops whitespace containing a line break: two
	// links on consecutive lines render as one word. This keeps HTML's rule, where a
	// line break is a space, so reflowing a paragraph never changes its text. An
	// explicit `{" "}` renders the same under both.
	compressHTML: true,
	vite: {
		// `pnpm dev` exits when its port is held on `::1`, the address it listens on. On
		// the next free port, the documented URL and portless's would both lead to
		// whatever holds the port that was asked for. A holder on another address only
		// shares the number (AGENTS.md, "Local URLs"). This setting does not reach
		// `pnpm preview`: the adapter starts its Vite without this file.
		server: { strictPort: true },
		plugins: [
			tailwindcss(),
			{
				// Every deploy builds first, and a build that names no mode runs as
				// `production`. Only the command line tells that from `--mode production`
				// (`cf` passes the flag on, and only when it was given one), so nothing
				// deploys to production unless someone typed it.
				name: "require-mode",
				apply: "build",
				config(_config, { mode }) {
					const named = /--mode[= ]production(?: |$)/.test(process.argv.join(" "));
					if (mode === "production" && !named) {
						throw new Error(
							"Name the environment to build for: --mode dev, staging or production.",
						);
					}
				},
			},
			{
				name: "local-secrets",
				async configureServer({ config: { envDir, mode, logger, server } }) {
					// `astro check` and `astro sync` start a server too, in middleware mode.
					if (envDir === false || server.middlewareMode) return;
					for (const warning of await localSecretWarnings(envDir, mode)) logger.warn(warning);
				},
			},
		],
		// Astro 7 pre-bundles whatever any file under src/ imports, tests included. A
		// test's Node-only dependency (execa) then stops `astro dev` from starting. Set
		// per environment: the adapter does not forward a top-level `entries`.
		environments: { ssr: { optimizeDeps: { entries: ["!src/**/*.test.ts"] } } },
		// Emits .mjs.map alongside the Worker bundle, and `cf deploy` uploads every map.
		// Workers Logs and `cf observability tail` still print bundled positions (tried on
		// a live Worker, 2026-12-21): look one up in the .mjs.map of the same build, under
		// .cloudflare/output.
		build: { sourcemap: true },
	},
});
