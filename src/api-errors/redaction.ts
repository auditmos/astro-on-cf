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
