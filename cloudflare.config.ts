import { bindings, defineConfig } from "cf/config";

/**
 * `--mode` → the environment it selects, one Worker each.
 *
 * Production's mode is `prod`, not `production`: a build that names no mode runs as
 * `production`, so a bare `astro build` or `cf deploy` would ship to production.
 * `astro.config.mjs` refuses to build in that mode. It is listed here because Astro
 * always generates types in it (`astro check`, `astro sync`).
 */
const ENVIRONMENTS = {
	dev: "dev",
	staging: "staging",
	prod: "production",
	// The modes nobody typed: `astro dev` without `--mode`, and type generation.
	development: "dev",
	production: "dev",
} as const;

function environmentFor(mode: string | undefined) {
	// Only `cf` API commands have no mode. They read the account from this file.
	if (mode === undefined) return ENVIRONMENTS.dev;
	if (Object.hasOwn(ENVIRONMENTS, mode)) return ENVIRONMENTS[mode as keyof typeof ENVIRONMENTS];
	throw new Error(`No environment for mode "${mode}". Use --mode dev, staging or prod.`);
}

/**
 * Secrets the Worker reads, in every environment. `pnpm dev` drops one that is not
 * declared here, while `cf deploy --secrets-file` uploads it all the same.
 * `init-project --with-db` adds its own.
 */
const secrets = {
	// API_TOKEN: bindings.secret(),
};

export default defineConfig(({ mode }) => {
	const environment = environmentFor(mode);

	return {
		worker: {
			name: `astro-on-cf-${environment}`,
			entrypoint: "@astrojs/cloudflare/entrypoints/server",
			compatibilityDate: "2026-11-17",
			compatibilityFlags: ["nodejs_compat"],
			// Routing knobs, left at their defaults on purpose. They are spelled out so
			// the current behaviour reads as a decision rather than an oversight.
			assets: {
				// /about and /about/ resolve alike:
				// htmlHandling: "auto-trailing-slash",
				//
				// A miss falls through to the Worker, which is what SSR wants; a 404-page
				// value would shadow every dynamic route:
				// notFoundHandling: "none",
				//
				// Static assets are served without waking the Worker, so billed CPU tracks
				// real SSR only:
				// runWorkerFirst: false,
			},
			observability: { enabled: true, headSamplingRate: 1 },
			env: {
				...secrets,
				ASSETS: bindings.assets(),
				// A label the app reads. It selects nothing: `--mode` does.
				CLOUDFLARE_ENV: bindings.text(environment),
				// Optional bindings — uncomment what you need.
				//
				// The adapter adds SESSION to the deployed config whether or not you
				// declare it, and `cf deploy` creates the namespace when it has no id.
				// Declare it to use a namespace of your own (`cf kv namespaces create`),
				// or to have `env.SESSION` typed:
				// SESSION: bindings.kv({ id: "<kv-namespace-id>" }),
				// CACHE: bindings.kv({ id: "<kv-namespace-id>" }),
				// QUEUE: bindings.queue({ name: "my-queue" }),
			},
		},
	};
});
