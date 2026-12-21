/**
 * What the one log record of an unexpected `/api` error says about the thrown
 * value (#32, point 6), with the secrets `init-project --with-db` writes and a
 * failed query's parameters redacted. The rule and its limits:
 * `docs/decisions/error-handling.md`. Internal to `src/api-errors/`: its tests
 * run through `withApiErrors`.
 */

/**
 * Every secret cloudflare.config.ts declares, which `scripts/cloudflare-config.test.ts`
 * checks. These are the ones `init-project --with-db` adds.
 */
const SECRET_ENV_NAMES = ["DATABASE_USERNAME", "DATABASE_PASSWORD", "DATABASE_HOST"] as const;
const MIN_SECRET_LENGTH = 8;
const REDACTED = "[redacted]";
const UNPRINTABLE = "[unprintable]";

/** The `error` of the log record. */
interface LoggedError {
	name: string;
	message: string;
	stack?: string;
	cause?: LoggedCause;
}

/** The error's `cause`, one level deep and without a stack. */
interface LoggedCause {
	name: string;
	message: string;
	code?: string;
}

/**
 * `{ name, message, stack?, cause? }`, every field a string without the
 * secrets and without a failed query's parameters. Each field is read on its
 * own, so one that cannot be read or printed (a throwing getter, a
 * null-prototype object) costs that field, not the record. `stack` is present
 * only when it is a non-empty string (owner, 2026-12-17), as in the three
 * siblings; `cause` only when the error has one that can be read (2026-12-17).
 */
export function describeThrown(thrown: unknown, env: object): LoggedError {
	const secrets = secretsIn(env);
	const redacted = (logged: string, withheld = paramSpans(logged)) =>
		redact(logged, secrets, withheld);
	if (!isError(thrown)) return { name: "NonError", message: redacted(text(() => thrown)) };

	const message = text(() => thrown.message);
	const stack = attempt(() => thrown.stack, undefined);
	const cause = attempt((): unknown => thrown.cause, undefined);
	return {
		name: redacted(errorName(thrown)),
		message: redacted(message),
		...(typeof stack === "string" && stack
			? { stack: redacted(stack, stackParamSpans(stack, message)) }
			: {}),
		...(cause === undefined ? {} : { cause: describeCause(cause, redacted) }),
	};
}

/**
 * A Drizzle query error's own message holds only the SQL; the database's reason
 * and its SQLSTATE (`23505`, `28P01`) are on its `cause`. `name` and `message`
 * follow the error's own rule, `code` is kept when it is a string; a cause that
 * is not an `Error` is a `NonError`. Its own `cause` and `stack` are not logged.
 */
function describeCause(cause: unknown, redacted: (logged: string) => string): LoggedCause {
	if (!isError(cause)) return { name: "NonError", message: redacted(text(() => cause)) };

	const code = attempt((): unknown => Reflect.get(cause, "code"), undefined);
	return {
		name: redacted(errorName(cause)),
		message: redacted(text(() => cause.message)),
		...(typeof code === "string" ? { code: redacted(code) } : {}),
	};
}

/**
 * The error's own `name`; its constructor's name where that says nothing
 * (empty, not a string, unreadable, or the "Error" a subclass such as Drizzle's
 * `DrizzleQueryError` inherits); else "Error". tstack-on-cf's `errorName`.
 */
function errorName(error: Error): string {
	const own = attempt((): unknown => error.name, undefined);
	if (isNonEmptyString(own) && own !== "Error") return own;
	const errorClass = attempt((): unknown => error.constructor, undefined);
	const className =
		typeof errorClass === "function"
			? attempt((): unknown => errorClass.name, undefined)
			: undefined;
	return isNonEmptyString(className) ? className : "Error";
}

function isNonEmptyString(value: unknown): value is string {
	return typeof value === "string" && value !== "";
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
 * only as written when that throws (a lone surrogate).
 */
function secretsIn(env: object): string[] {
	const forms = SECRET_ENV_NAMES.map((name): unknown => Reflect.get(env, name))
		.filter(
			(value): value is string => typeof value === "string" && value.length >= MIN_SECRET_LENGTH,
		)
		.flatMap((value) => [value, attempt(() => encodeURIComponent(value), value)]);
	return [...new Set(forms)];
}

/** A half-open range of a text's characters, `[start, end)`. */
interface Span {
	start: number;
	end: number;
}

/** Drizzle's message for a failed query: `Failed query: <SQL>\nparams: <values>`. */
const FAILED_QUERY = "Failed query: ";
const QUERY_PARAMS = "\nparams: ";

/**
 * Where the parameters start: just past the first `\nparams: ` that follows a
 * `Failed query: `, or past the first `\nparams: ` at all when the text is
 * known to come after one. -1 when there is none.
 */
function paramsStart(text: string, afterFailedQuery = false): number {
	const query = afterFailedQuery ? 0 : text.indexOf(FAILED_QUERY);
	if (query === -1) return -1;
	const params = text.indexOf(QUERY_PARAMS, afterFailedQuery ? 0 : query + FAILED_QUERY.length);
	return params === -1 ? -1 : params + QUERY_PARAMS.length;
}

/** A failed query's parameters in a logged text: everything after its `params: `. The SQL stays. */
function paramSpans(text: string): Span[] {
	const start = paramsStart(text);
	return start === -1 ? [] : [{ start, end: text.length }];
}

/**
 * A stack keeps its frames: each verbatim occurrence of the message loses only
 * its own parameters, and a `\nparams: ` elsewhere after a failed query loses
 * everything after it. Without the message verbatim, everything after
 * `params: ` goes, frames included, since the end of the parameters is unknown.
 */
function stackParamSpans(stack: string, message: string): Span[] {
	const inMessage = paramsStart(message);
	if (inMessage === -1 || !stack.includes(message)) return paramSpans(stack);

	const spans: Span[] = [];
	let from = 0;
	for (let at = stack.indexOf(message); at !== -1; at = stack.indexOf(message, from)) {
		const stray = paramsStart(stack.slice(from, at), from > 0);
		if (stray !== -1) return [...spans, { start: from + stray, end: stack.length }];
		spans.push({ start: at + inMessage, end: at + message.length });
		from = at + message.length;
	}
	const stray = paramsStart(stack.slice(from), true);
	return stray === -1 ? spans : [...spans, { start: from + stray, end: stack.length }];
}

/**
 * Every character that belongs to an occurrence of a secret is redacted, and
 * so is every character of `withheld` (a failed query's parameters).
 * Occurrences are found on the original text, overlapping ones of one value
 * included, so replacing one secret can never hide the rest of another. Spans
 * that share a character become one `[redacted]`; spans that only touch stay
 * separate.
 */
function redact(text: string, secrets: readonly string[], withheld: readonly Span[]): string {
	const spans: Span[] = [...withheld];
	for (const secret of secrets) {
		for (let at = text.indexOf(secret); at !== -1; at = text.indexOf(secret, at + 1)) {
			spans.push({ start: at, end: at + secret.length });
		}
	}
	spans.sort((a, b) => a.start - b.start);

	const merged: Span[] = [];
	for (const span of spans) {
		const last = merged.at(-1);
		if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
		else merged.push({ ...span });
	}

	let out = "";
	let from = 0;
	for (const { start, end } of merged) {
		out += `${text.slice(from, start)}${REDACTED}`;
		from = end;
	}
	return out + text.slice(from);
}
