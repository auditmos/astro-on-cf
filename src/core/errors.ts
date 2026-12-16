/**
 * The errors module of the cross-template contract (#32, point 3), modelled on
 * tstack-on-cf's `src/core/errors.ts`. No `ApiError` or `toApiError`: no
 * frontend calls this API. `isUniqueViolation` is scaffolded into
 * `src/db/errors.ts` by `init-project --with-db`, since only a database needs it.
 *
 * Domain modules return `Result<T>` for failures their caller should expect;
 * endpoints `unwrap` it, and `src/api-errors/` is the one place that turns a
 * thrown error into a response.
 */

/** The core codes of the contract: clients branch on these, never on the message. */
export type ErrorCode =
	| "VALIDATION"
	| "UNAUTHORIZED"
	| "FORBIDDEN"
	| "NOT_FOUND"
	| "CONFLICT"
	| "RATE_LIMITED"
	| "BAD_REQUEST"
	| "INTERNAL";

/** An expected failure: its message, code and field reach the client. */
export class AppError extends Error {
	constructor(
		message: string,
		public code: ErrorCode,
		public status: number,
		public field?: string,
	) {
		super(message);
		this.name = "AppError";
	}
}

/**
 * A state that only occurs when the code itself is wrong — a wiring mistake or
 * a broken contract, never something a caller could fix. Deliberately not an
 * `AppError`: it becomes a logged, generic 500.
 */
export class InvariantError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvariantError";
	}
}

/** What a domain module returns: its data, or the `AppError` a caller should expect. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

/** The data of a successful `Result`, or its `AppError` thrown for `src/api-errors/` to render. */
export function unwrap<T>(result: Result<T>): T {
	if (!result.ok) throw result.error;
	return result.data;
}
