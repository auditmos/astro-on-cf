/**
 * What the one log record of an unexpected `/api` error says about the thrown
 * value (#32, point 6), with the secrets `init-project --with-db` writes
 * redacted. Internal to `src/api-errors/`: its tests run through `withApiErrors`.
 */

/** The secrets `init-project --with-db` writes to `.dev.vars*`. */
const SECRET_ENV_NAMES = ["DATABASE_USERNAME", "DATABASE_PASSWORD", "DATABASE_HOST"] as const;
const MIN_SECRET_LENGTH = 8;
const REDACTED = "[redacted]";
const UNPRINTABLE = "[unprintable]";

/** The `error` of the log record. */
interface LoggedError {
	name: string;
	message: string;
	stack?: string | undefined;
}

/**
 * `{ name, message, stack? }`, every field a string with the secrets redacted.
 * Each field is read on its own, so one that cannot be read or printed (a
 * throwing getter, a null-prototype object) costs that field, not the record.
 */
export function describeThrown(thrown: unknown, env: object): LoggedError {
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

/**
 * Every character that belongs to an occurrence of a secret is redacted.
 * Occurrences are found on the original text, overlapping ones of one value
 * included, so replacing one secret can never hide the rest of another. Spans
 * that share a character become one `[redacted]`; spans that only touch stay
 * separate.
 */
function redact(text: string, secrets: readonly string[]): string {
	const spans: Span[] = [];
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
