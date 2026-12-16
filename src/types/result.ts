/**
 * The shape every domain module returns for a failure a caller should handle.
 * The module picks `status`; the endpoint copies it onto the response with
 * `{ error: message, code }` (see `resultToResponse` in `src/pages/api/health.ts`).
 */
interface AppError {
	code: string;
	message: string;
	status: number;
	field?: string;
}

export type Result<T, E = AppError> = { ok: true; data: T } | { ok: false; error: E };
