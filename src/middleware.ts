/**
 * The only middleware this template ships: it renders through the API error
 * renderer in `src/api-errors/`, then hands the response to the policy in
 * `src/security-headers/`, so every error response still carries the baseline.
 *
 * Nothing here decides anything. No header name, no header value, no exception for
 * a particular route — the `/api` scope and the request id are `src/api-errors/`'s,
 * the baseline is `src/security-headers/`'s. `src/security-headers/index.test.ts`
 * reads this file and fails if a header ever appears in it.
 */

import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";
import { withApiErrors } from "@/api-errors";
import { applySecurityHeaders } from "@/security-headers";

export const onRequest = defineMiddleware(async (context, next) =>
	applySecurityHeaders(await withApiErrors(context, next, env)),
);
