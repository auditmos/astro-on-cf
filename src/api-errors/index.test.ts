/**
 * Boundary test for the API error renderer (issue #34, contract points 1, 6, 7).
 *
 * `withApiErrors` is called the way `src/middleware.ts` calls it, with a plain
 * context, a stub `next` and a plain `env`. `console.error` is the boundary
 * spied on: the log record is part of the contract.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AppError, InvariantError } from "@/core/errors";
import { withApiErrors } from "./index";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CF_RAY = "8f1e2d3c4b5a6978-WAW";
const GENERIC_500 = { error: "Internal server error", code: "INTERNAL" };

function context(path: string, headers: Record<string, string> = {}, method = "GET") {
	const url = new URL(`http://localhost${path}`);
	return {
		url,
		request: new Request(url, { method, headers }),
		routePattern: "/api/users/[id]",
	};
}

const throwing = (value: unknown) => () => Promise.reject(value);
const ok = () => Promise.resolve(Response.json({ ok: true }));

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
	consoleError.mockRestore();
});

/** The one record logged, parsed, after asserting it was one string in one call. */
function loggedRecord(): Record<string, unknown> & { error: Record<string, unknown> } {
	expect(consoleError).toHaveBeenCalledTimes(1);
	const args = consoleError.mock.calls[0] ?? [];
	expect(args).toHaveLength(1);
	expect(typeof args[0]).toBe("string");
	return JSON.parse(String(args[0]));
}

async function render(next: () => Promise<Response>, env: object = {}, path = "/api/users/42") {
	const response = await withApiErrors(context(path), next, env);
	const requestId = response.headers.get("X-Request-Id");
	expect(requestId).toEqual(expect.any(String));
	return { response, requestId, body: await response.json() };
}

describe("withApiErrors", () => {
	describe("an AppError", () => {
		it("renders one thrown by a reloaded copy of @/core/errors (Vite dev, round 2 of #34)", async () => {
			vi.resetModules();
			const copy = await import("@/core/errors");
			expect(copy.AppError).not.toBe(AppError);

			const { response, requestId, body } = await render(
				throwing(new copy.AppError("Invalid option", "VALIDATION", 400, "verbose")),
			);

			expect(response.status).toBe(400);
			expect(body).toStrictEqual({
				error: "Invalid option",
				code: "VALIDATION",
				field: "verbose",
				requestId,
			});
			expect(consoleError).not.toHaveBeenCalled();
		});

		it("renders message, code, field and requestId with its status, unlogged", async () => {
			const { response, requestId, body } = await render(
				throwing(new AppError("Email taken", "CONFLICT", 409, "email")),
			);

			expect(response.status).toBe(409);
			expect(response.headers.get("content-type")).toContain("application/json");
			expect(body).toStrictEqual({
				error: "Email taken",
				code: "CONFLICT",
				field: "email",
				requestId,
			});
			expect(consoleError).not.toHaveBeenCalled();
		});

		it("omits the field key when the error names no field", async () => {
			const { response, requestId, body } = await render(
				throwing(new AppError("Not found", "NOT_FOUND", 404)),
			);

			expect(response.status).toBe(404);
			expect(body).toStrictEqual({ error: "Not found", code: "NOT_FOUND", requestId });
			expect(body).not.toHaveProperty("field");
			expect(consoleError).not.toHaveBeenCalled();
		});

		// `field` is present whenever it is a string, `""` included (owner, 2026-12-17).
		it('keeps field: "" in the body', async () => {
			const { response, requestId, body } = await render(
				throwing(new AppError("Invalid input", "VALIDATION", 400, "")),
			);

			expect(response.status).toBe(400);
			expect(body).toStrictEqual({
				error: "Invalid input",
				code: "VALIDATION",
				field: "",
				requestId,
			});
			expect(consoleError).not.toHaveBeenCalled();
		});
	});

	describe("anything else", () => {
		it("answers the generic 500 and logs one record with the route pattern", async () => {
			const error = new Error(
				"Failed query: select * from users where email = $1\nparams: ada@example.com",
			);
			const { response, requestId, body } = await render(throwing(error));

			expect(response.status).toBe(500);
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
			const text = JSON.stringify(body);
			expect(text).not.toContain("Failed query");
			expect(text).not.toContain("ada@example.com");

			const withheld = (text: unknown) => String(text).replace("ada@example.com", "[redacted]");
			expect(loggedRecord()).toStrictEqual({
				message: "unhandled_error",
				requestId,
				method: "GET",
				route: "/api/users/[id]",
				error: { name: "Error", message: withheld(error.message), stack: withheld(error.stack) },
			});
			expect(String(consoleError.mock.calls[0])).not.toContain("ada@example.com");
		});

		it("logs the request's method", async () => {
			await withApiErrors(context("/api/users/42", {}, "PATCH"), throwing(new Error("x")), {});

			expect(loggedRecord().method).toBe("PATCH");
		});

		it("treats an InvariantError as unexpected", async () => {
			const { response, requestId, body } = await render(
				throwing(new InvariantError("Database not initialized — call initDatabase() first.")),
			);

			expect(response.status).toBe(500);
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
			expect(loggedRecord().error).toMatchObject({
				name: "InvariantError",
				message: "Database not initialized — call initDatabase() first.",
			});
		});

		it("logs a thrown non-Error as NonError", async () => {
			const { response, requestId, body } = await render(throwing("boom"));

			expect(response.status).toBe(500);
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
			expect(loggedRecord().error).toStrictEqual({ name: "NonError", message: "boom" });
		});

		/**
		 * The rule (tstack-on-cf's `errorName`): the error's own `name`; its
		 * constructor's name when that is empty, not a string, or "Error"; else "Error".
		 */
		describe("the logged name", () => {
			class Unnamed extends Error {}
			const unnamedWith = (props: PropertyDescriptorMap) =>
				Object.defineProperties(new Unnamed("x"), props);
			const throwingGetter = {
				get() {
					throw new Error("getter");
				},
			};

			it.each([
				["its own name", () => Object.assign(new Error("x"), { name: "Custom" }), "Custom"],
				["a built-in's name", () => new TypeError("x"), "TypeError"],
				[
					"the class's when the name is the inherited Error, as DrizzleQueryError's is",
					() => new Unnamed("x"),
					"Unnamed",
				],
				[
					"the class's when the name is empty",
					() => unnamedWith({ name: { value: "" } }),
					"Unnamed",
				],
				[
					"the class's when the name is a number",
					() => unnamedWith({ name: { value: 42 } }),
					"Unnamed",
				],
				[
					"the class's when reading the name throws",
					() => unnamedWith({ name: throwingGetter }),
					"Unnamed",
				],
				["Error for a plain Error", () => new Error("x"), "Error"],
				["Error when the class is nameless", () => new (class extends Error {})("x"), "Error"],
				["Error when there is no class", () => unnamedWith({ constructor: { value: 1 } }), "Error"],
				[
					"Error when reading the class throws",
					() => unnamedWith({ constructor: throwingGetter }),
					"Error",
				],
			])("is %s", async (_case, make, name) => {
				const { response } = await render(throwing(make()));

				expect(response.status).toBe(500);
				expect(loggedRecord().error.name).toBe(name);
			});
		});
	});

	describe("a success", () => {
		it("passes the response through with an X-Request-Id, unlogged", async () => {
			const { response, body } = await render(ok);

			expect(response.status).toBe(200);
			expect(body).toStrictEqual({ ok: true });
			expect(consoleError).not.toHaveBeenCalled();
		});

		it("adds the header to a response whose headers are immutable", async () => {
			const immutable = () => Promise.resolve(Response.redirect("http://localhost/elsewhere", 302));
			const response = await withApiErrors(context("/api/users/42"), immutable, {});

			expect(response.status).toBe(302);
			expect(response.headers.get("location")).toBe("http://localhost/elsewhere");
			expect(response.headers.get("X-Request-Id")).toEqual(expect.any(String));
		});
	});

	describe("the request id", () => {
		it.each([
			["abc-DEF_123=", CF_RAY, "abc-DEF_123="],
			["a".repeat(255), CF_RAY, "a".repeat(255)],
			["a".repeat(256), CF_RAY, CF_RAY],
			["a b", CF_RAY, CF_RAY],
			["", CF_RAY, CF_RAY],
		])("answers X-Request-Id %j with cf-ray %s as %s", async (sent, ray, answered) => {
			const response = await withApiErrors(
				context("/api/users/42", { "X-Request-Id": sent, "cf-ray": ray }),
				ok,
				{},
			);

			expect(response.headers.get("X-Request-Id")).toBe(answered);
		});

		it.each([
			["an invalid X-Request-Id", { "X-Request-Id": "a b" }],
			["no header", {}],
		])("answers a fresh UUID for %s and no cf-ray", async (_case, headers) => {
			const response = await withApiErrors(context("/api/users/42", headers), ok, {});

			expect(response.headers.get("X-Request-Id")).toMatch(UUID);
		});

		it("puts the same id in the header and the error body", async () => {
			const response = await withApiErrors(
				context("/api/users/42", { "X-Request-Id": "my-id-1" }),
				throwing(new Error("x")),
				{},
			);

			expect(response.headers.get("X-Request-Id")).toBe("my-id-1");
			expect(await response.json()).toMatchObject({ requestId: "my-id-1" });
			expect(loggedRecord().requestId).toBe("my-id-1");
		});
	});

	/**
	 * The rule (round 2 of #34): whatever an `/api` handler throws, `withApiErrors`
	 * resolves to a JSON error response with `X-Request-Id`, and an unexpected
	 * error is logged exactly once. An `AppError` whose status is not an integer
	 * from 400 to 599 (owner, 2026-12-17), or whose body will not serialise, is
	 * wrong code: the generic 500. Every position a thrown value reaches the
	 * renderer through, times both envs.
	 */
	describe("whatever an /api handler throws", () => {
		const SECRET = "s3cret-passw0rd";
		const ENVS: ReadonlyArray<readonly [string, object]> = [
			["no secret", {}],
			["a secret", { DATABASE_PASSWORD: SECRET }],
		];
		const appError = (status: number) => () => new AppError("x", "INTERNAL", status);
		const errorWith = (props: object) => () =>
			Object.assign(new Error(`auth failed for ${SECRET}`), props);

		const STACK = expect.any(String);
		const AUTH_FAILED = expect.stringMatching(/^auth failed for /);
		const nonError = (message: string) => ({ name: "NonError", message });

		/** [thrown, how to build it, the logged `error` record]. */
		const GENERIC: ReadonlyArray<readonly [string, () => unknown, Record<string, unknown>]> = [
			...[0, 100, 199, 200, 201, 204, 205, 302, 304, 399, 400.5, 600, 1000, Number.NaN].map(
				(status) =>
					[
						`an AppError with status ${status}`,
						appError(status),
						{ name: "AppError", message: "x", stack: STACK },
					] as const,
			),
			[
				"an AppError whose field will not serialise",
				() => new AppError("x", "CONFLICT", 409, 1n as unknown as string),
				{ name: "AppError", message: "x", stack: STACK },
			],
			["a null-prototype object", () => Object.create(null), nonError("[unprintable]")],
			[
				"an object whose toString throws",
				() => ({
					toString() {
						throw new Error("toString");
					},
				}),
				nonError("[unprintable]"),
			],
			[
				"a proxy whose prototype trap throws",
				() =>
					new Proxy(
						{},
						{
							getPrototypeOf() {
								throw new Error("trap");
							},
						},
					),
				nonError("[object Object]"),
			],
			[
				"an Error whose message is an object",
				errorWith({ message: { secret: SECRET } }),
				{ name: "Error", message: "[object Object]", stack: STACK },
			],
			[
				"an Error whose stack is null",
				errorWith({ stack: null }),
				{ name: "Error", message: AUTH_FAILED },
			],
			// `stack` is logged only when it is a non-empty string (owner, 2026-12-17).
			[
				"an Error whose stack is empty",
				errorWith({ stack: "" }),
				{ name: "Error", message: AUTH_FAILED },
			],
			[
				"an Error without a stack",
				() => {
					const error = new Error(`auth failed for ${SECRET}`);
					Reflect.deleteProperty(error, "stack");
					return error;
				},
				{ name: "Error", message: AUTH_FAILED },
			],
			[
				"an Error whose name is an object",
				errorWith({ name: { not: "a string" } }),
				{ name: "Error", message: AUTH_FAILED, stack: STACK },
			],
			[
				"an Error whose message getter throws",
				() =>
					Object.defineProperty(new Error("x"), "message", {
						get() {
							throw new Error("getter");
						},
					}),
				// V8 formats `stack` lazily from `message`, so it cannot be read either.
				{ name: "Error", message: "[unprintable]" },
			],
			[
				"an Error whose stack getter throws",
				() =>
					Object.defineProperty(new Error(`auth failed for ${SECRET}`), "stack", {
						get() {
							throw new Error("getter");
						},
					}),
				{ name: "Error", message: AUTH_FAILED },
			],
			["undefined", () => undefined, nonError("undefined")],
			["null", () => null, nonError("null")],
			["1", () => 1, nonError("1")],
			["1n", () => 1n, nonError("1")],
			['Symbol("s")', () => Symbol("s"), nonError("Symbol(s)")],
			["{ a: 1 }", () => ({ a: 1 }), nonError("[object Object]")],
		];

		it.each(
			GENERIC.flatMap(([label, make, logged]) =>
				ENVS.map(([envLabel, env]) => [label, envLabel, make, env, logged] as const),
			),
		)("answers %s with %s as the logged generic 500", async (_label, _env, make, env, logged) => {
			const { response, requestId, body } = await render(throwing(make()), env);

			expect(response.status).toBe(500);
			expect(response.headers.get("content-type")).toContain("application/json");
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
			const record = loggedRecord();
			expect(record).toMatchObject({ message: "unhandled_error", requestId });
			expect(record.error).toStrictEqual(logged);
			if (Object.keys(env).length > 0) {
				expect(String(consoleError.mock.calls[0])).not.toContain(SECRET);
			}
		});

		it.each(
			[400, 499, 500, 503, 599].flatMap((status) =>
				ENVS.map(([envLabel, env]) => [status, envLabel, env] as const),
			),
		)("renders an AppError with status %s with %s, unlogged", async (status, _env, env) => {
			const { response, requestId, body } = await render(throwing(appError(status)()), env);

			expect(response.status).toBe(status);
			expect(body).toStrictEqual({ error: "x", code: "INTERNAL", requestId });
			expect(consoleError).not.toHaveBeenCalled();
		});
	});

	describe("the scope", () => {
		it("returns the same Response object for / without a header", async () => {
			const page = new Response("<html></html>");
			const response = await withApiErrors(context("/"), () => Promise.resolve(page), {});

			expect(response).toBe(page);
			expect(response.headers.has("X-Request-Id")).toBe(false);
		});

		it("leaves /apiary alone", async () => {
			const response = await withApiErrors(context("/apiary"), ok, {});

			expect(response.headers.has("X-Request-Id")).toBe(false);
		});

		it("lets an error outside /api reject unchanged and unlogged", async () => {
			const error = new Error("x");

			await expect(withApiErrors(context("/about"), throwing(error), {})).rejects.toBe(error);
			expect(consoleError).not.toHaveBeenCalled();
		});

		it("renders the generic 500 for /api itself", async () => {
			const { response, requestId, body } = await render(throwing(new Error("x")), {}, "/api");

			expect(response.status).toBe(500);
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
		});

		it("covers /api/ with a trailing slash", async () => {
			const response = await withApiErrors(context("/api/"), ok, {});

			expect(response.headers.get("X-Request-Id")).toMatch(UUID);
		});
	});
});

/**
 * Astro's middleware cannot run under Vitest, so its wiring is read as text, as
 * `src/security-headers/index.test.ts` does for the baseline.
 */
describe("src/middleware.ts", () => {
	const MIDDLEWARE = readFileSync(resolve(import.meta.dirname, "../middleware.ts"), "utf8");

	it("renders through withApiErrors with the Worker's env, inside the security baseline", () => {
		expect(MIDDLEWARE).toContain("applySecurityHeaders(await withApiErrors(context, next, env))");
		expect(MIDDLEWARE).toContain('import { env } from "cloudflare:workers";');
		expect(MIDDLEWARE).toContain('import { withApiErrors } from "@/api-errors";');
	});

	it("names no request-id header and no /api scope — both are this module's", () => {
		expect(MIDDLEWARE.toLowerCase()).not.toContain("x-request-id");
		expect(MIDDLEWARE.toLowerCase()).not.toContain("cf-ray");
		expect(MIDDLEWARE).not.toMatch(/["']\/api/);
	});
});
