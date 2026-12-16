/**
 * GET /api/health — the exemplar endpoint (issue #21).
 *
 * Deliberately a shell: it parses request and runtime input, delegates to
 * `@/health`, and maps the `Result` with `resultToResponse`: the data as-is on
 * success, `{ error, code }` with the module's status on failure.
 * There is no logic here that would need a test of its own — `src/pages/**` is
 * outside test discovery, and the module beneath carries the assertions.
 *
 * Delete this file and `src/health/` to remove the exemplar.
 */

import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { checkHealth } from "@/health";
import type { Result } from "@/types/result";

function resultToResponse<T>(result: Result<T>, successStatus = 200): Response {
	if (!result.ok) {
		return Response.json(
			{ error: result.error.message, code: result.error.code },
			{ status: result.error.status },
		);
	}
	return Response.json(result.data, { status: successStatus });
}

export const GET: APIRoute = ({ url }) =>
	resultToResponse(
		checkHealth({
			environment: env.CLOUDFLARE_ENV,
			verbose: url.searchParams.get("verbose") ?? undefined,
		}),
	);
