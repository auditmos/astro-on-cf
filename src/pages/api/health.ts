/**
 * GET /api/health — the exemplar endpoint (issue #21).
 *
 * Deliberately a shell: it parses request and runtime input, delegates to
 * `@/health`, and answers the data through `unwrap`. A failure is thrown as its
 * `AppError`, and `src/api-errors/` (called from `src/middleware.ts`) renders it.
 * There is no logic here that would need a test of its own — `src/pages/**` is
 * outside test discovery, and the module beneath carries the assertions.
 *
 * Delete this file and `src/health/` to remove the exemplar.
 */

import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { unwrap } from "@/core/errors";
import { checkHealth } from "@/health";

export const GET: APIRoute = ({ url }) =>
	Response.json(
		unwrap(
			checkHealth({
				environment: env.CLOUDFLARE_ENV,
				verbose: url.searchParams.get("verbose") ?? undefined,
			}),
		),
	);
