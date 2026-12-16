/**
 * The one renderer of API errors (#32, contract points 1, 4, 6, 7).
 *
 * Astro has no `onError`, so `src/middleware.ts` calls this around `next()`.
 * It acts only on `/api` and `/api/*`; pages keep Astro's error page. Inside that
 * scope every response gets an `X-Request-Id`, a thrown `AppError` becomes its
 * JSON body, and anything else is logged once and answered with a generic 500,
 * since an error's own message can carry SQL and its parameters.
 *
 * `env` comes from the middleware rather than from `cloudflare:workers`, so this
 * module runs under Vitest without a stub.
 */

import type { APIContext } from "astro";
import { AppError } from "@/core/errors";

const REQUEST_ID_HEADER = "X-Request-Id";
const RAY_HEADER = "cf-ray";
const CALLER_REQUEST_ID = /^[A-Za-z0-9_=-]{1,255}$/;

/** The secrets `init-project --with-db` writes to `.dev.vars*`. */
const SECRET_ENV_NAMES = ["DATABASE_USERNAME", "DATABASE_PASSWORD", "DATABASE_HOST"] as const;
const MIN_SECRET_LENGTH = 8;
const REDACTED = "[redacted]";

type ApiContext = Pick<APIContext, "url" | "request" | "routePattern">;

/** Render `next()` for an `/api` request; hand any other request to `next()` untouched. */
export async function withApiErrors(
	context: ApiContext,
	next: () => Promise<Response>,
	env: object,
): Promise<Response> {
	const { pathname } = context.url;
	if (pathname !== "/api" && !pathname.startsWith("/api/")) return next();

	const requestId = requestIdFor(context.request.headers);
	let response: Response;
	try {
		response = await next();
	} catch (thrown) {
		response = renderError(thrown, requestId, context, env);
	}
	return withRequestId(response, requestId);
}

/** The caller's id when it is safe to echo, else Cloudflare's ray id, else a fresh UUID. */
function requestIdFor(headers: Headers): string {
	const sent = headers.get(REQUEST_ID_HEADER);
	if (sent !== null && CALLER_REQUEST_ID.test(sent)) return sent;
	return headers.get(RAY_HEADER) || crypto.randomUUID();
}

function renderError(
	thrown: unknown,
	requestId: string,
	context: ApiContext,
	env: object,
): Response {
	if (thrown instanceof AppError) {
		// `field: undefined` is dropped by JSON serialisation, so the key appears only when set.
		return Response.json(
			{ error: thrown.message, code: thrown.code, field: thrown.field, requestId },
			{ status: thrown.status },
		);
	}

	const record = {
		message: "unhandled_error",
		requestId,
		method: context.request.method,
		route: context.routePattern,
		error: describe(thrown, secretsIn(env)),
	};
	// biome-ignore lint/suspicious/noConsole: the contract's one log record for an unexpected error (#32, point 6)
	console.error(JSON.stringify(record));
	return Response.json(
		{ error: "Internal server error", code: "INTERNAL", requestId },
		{ status: 500 },
	);
}

function describe(thrown: unknown, secrets: readonly string[]) {
	if (!(thrown instanceof Error)) {
		return { name: "NonError", message: redact(String(thrown), secrets) };
	}
	return {
		name: thrown.name,
		message: redact(thrown.message, secrets),
		stack: thrown.stack === undefined ? undefined : redact(thrown.stack, secrets),
	};
}

/** Secret values long enough to redact safely, longest first so a value inside another cannot leak its rest. */
function secretsIn(env: object): string[] {
	return SECRET_ENV_NAMES.map((name): unknown => Reflect.get(env, name))
		.filter(
			(value): value is string => typeof value === "string" && value.length >= MIN_SECRET_LENGTH,
		)
		.sort((a, b) => b.length - a.length);
}

function redact(text: string, secrets: readonly string[]): string {
	return secrets.reduce((redacted, secret) => redacted.replaceAll(secret, REDACTED), text);
}

/**
 * Set the header in place, or rebuild the response around the same body when its
 * headers are immutable (`Response.redirect`, a forwarded `fetch`).
 */
function withRequestId(response: Response, requestId: string): Response {
	try {
		response.headers.set(REQUEST_ID_HEADER, requestId);
		return response;
	} catch {
		const headers = new Headers(response.headers);
		headers.set(REQUEST_ID_HEADER, requestId);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers,
		});
	}
}
