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
const UNPRINTABLE = "[unprintable]";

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

/**
 * Total: it runs inside `withApiErrors`' `catch`, so anything it threw would
 * reach Astro as an empty 500 with no request id, no log line and no security
 * headers. Whatever was thrown, it answers JSON and logs an unexpected error once.
 */
function renderError(
	thrown: unknown,
	requestId: string,
	context: ApiContext,
	env: object,
): Response {
	const rendered = renderAppError(thrown, requestId);
	if (rendered) return rendered;

	const record = {
		message: "unhandled_error",
		requestId,
		method: context.request.method,
		route: context.routePattern,
		error: describe(thrown, env),
	};
	// biome-ignore lint/suspicious/noConsole: the contract's one log record for an unexpected error (#32, point 6)
	console.error(JSON.stringify(record));
	return Response.json(
		{ error: "Internal server error", code: "INTERNAL", requestId },
		{ status: 500 },
	);
}

/**
 * The `AppError`'s own response, or `undefined` when `thrown` is not one or when
 * `Response` refuses it: a status outside 200–599, one that allows no body
 * (204, 205, 304), or a body that will not serialise. That is wrong code, so it
 * falls through to the logged generic 500.
 */
function renderAppError(thrown: unknown, requestId: string): Response | undefined {
	try {
		if (!(thrown instanceof AppError)) return undefined;
		// `field: undefined` is dropped by JSON serialisation, so the key appears only when set.
		return Response.json(
			{ error: thrown.message, code: thrown.code, field: thrown.field, requestId },
			{ status: thrown.status },
		);
	} catch {
		return undefined;
	}
}

/**
 * `{ name, message, stack? }`, every field a string with the secrets redacted.
 * Each field is read on its own, so one that cannot be read or printed (a
 * throwing getter, a null-prototype object) costs that field, not the record.
 */
function describe(thrown: unknown, env: object) {
	const secrets = secretsIn(env);
	if (!isError(thrown)) {
		return {
			name: "NonError",
			message: redact(
				text(() => thrown),
				secrets,
			),
		};
	}
	const stack = attempt(() => thrown.stack, undefined);
	return {
		name: redact(
			text(() => thrown.name),
			secrets,
		),
		message: redact(
			text(() => thrown.message),
			secrets,
		),
		stack: typeof stack === "string" ? redact(stack, secrets) : undefined,
	};
}

/** `instanceof Error`, which throws for a proxy whose prototype trap throws. */
function isError(value: unknown): value is Error {
	return attempt(() => value instanceof Error, false);
}

/** What `read` returns, as `String` prints it, or a placeholder when either throws. */
function text(read: () => unknown): string {
	return attempt(() => String(read()), UNPRINTABLE);
}

function attempt<T>(read: () => T, fallback: T): T {
	try {
		return read();
	} catch {
		return fallback;
	}
}

/**
 * Each secret value long enough to redact safely, as written and as
 * `encodeURIComponent` puts it into the generated connection URL (`DB_SETUP_TS`);
 * only as written when that throws (a lone surrogate). Longest first, so a form
 * inside another cannot leak its rest.
 */
function secretsIn(env: object): string[] {
	const forms = SECRET_ENV_NAMES.map((name): unknown => Reflect.get(env, name))
		.filter(
			(value): value is string => typeof value === "string" && value.length >= MIN_SECRET_LENGTH,
		)
		.flatMap((value) => [value, attempt(() => encodeURIComponent(value), value)]);
	return [...new Set(forms)].sort((a, b) => b.length - a.length);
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
