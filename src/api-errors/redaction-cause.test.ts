/**
 * The logged error's `cause` (contract point 6, 2026-12-17). With `--with-db`,
 * Drizzle's `DrizzleQueryError` message holds only the SQL and its parameters;
 * the database's reason ("password authentication failed …", the SQLSTATE) is
 * in `error.cause`. The record logs it one level deep as `{ name, message,
 * code? }`, redacted as the error's own fields. Tested through `withApiErrors`,
 * as `redaction.test.ts` is, with `console.error` spied on.
 */

import { withApiErrors } from "./index";

const USERNAME = "neondb_owner";
const PASSWORD = "pa/ss#word1";
const ENV = { DATABASE_USERNAME: USERNAME, DATABASE_PASSWORD: PASSWORD };
const LEAK = /neondb_owner|pa\/ss#word1|pa%2Fss%23word1|ada@example\.com/;

/** Drizzle's wrapper keeps the inherited name "Error", so the record names its class. */
class DrizzleQueryError extends Error {}

const throwingGetter = {
	get() {
		throw new Error("getter");
	},
};

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
	consoleError.mockRestore();
});

/** The logged `error` for `thrown`, after asserting the generic 500, one record and no leak. */
async function loggedError(thrown: unknown, env: object = ENV): Promise<Record<string, unknown>> {
	const url = new URL("http://localhost/api/users/42");
	const context = { url, request: new Request(url), routePattern: "/api/users/[id]" };
	const response = await withApiErrors(context, () => Promise.reject(thrown), env);

	expect(response.status).toBe(500);
	expect(await response.json()).toMatchObject({ code: "INTERNAL" });
	expect(consoleError).toHaveBeenCalledTimes(1);
	const line = String(consoleError.mock.calls[0]?.[0]);
	expect(line).not.toMatch(LEAK);
	return JSON.parse(line).error;
}

describe("the logged cause", () => {
	it("keeps a failed query's database reason and SQLSTATE, redacted", async () => {
		const cause = Object.assign(
			new Error(`password authentication failed for user '${USERNAME}'`),
			{ name: "NeonDbError", code: "28P01" },
		);
		const error = new DrizzleQueryError(
			"Failed query: select * from users where email = $1\nparams: ada@example.com",
			{ cause },
		);

		expect(await loggedError(error)).toStrictEqual({
			name: "DrizzleQueryError",
			message: "Failed query: select * from users where email = $1\nparams: [redacted]",
			stack: expect.any(String),
			cause: {
				name: "NeonDbError",
				message: "password authentication failed for user '[redacted]'",
				code: "28P01",
			},
		});
	});

	const coded = (code: unknown) => Object.assign(new Error("duplicate key"), { code });

	it.each([
		[
			"an Error with a string code",
			coded("23505"),
			{ name: "Error", message: "duplicate key", code: "23505" },
		],
		["an Error with a numeric code", coded(23505), { name: "Error", message: "duplicate key" }],
		[
			"an Error whose code getter throws",
			Object.defineProperty(new Error("duplicate key"), "code", throwingGetter),
			{ name: "Error", message: "duplicate key" },
		],
		[
			"a subclass named Error",
			new DrizzleQueryError("inner"),
			{ name: "DrizzleQueryError", message: "inner" },
		],
		[
			"a secret in the name and message, as written and URL-encoded",
			Object.assign(new Error(`for ${USERNAME} and pa%2Fss%23word1`), { name: PASSWORD }),
			{ name: "[redacted]", message: "for [redacted] and [redacted]" },
		],
		[
			"a failed query's parameters",
			new Error("Failed query: select 1\nparams: ada@example.com"),
			{ name: "Error", message: "Failed query: select 1\nparams: [redacted]" },
		],
		[
			"an Error with its own cause and stack: one level deep, no stack",
			new Error("inner", { cause: new Error("innermost") }),
			{ name: "Error", message: "inner" },
		],
		[
			"an Error whose message getter throws",
			Object.defineProperty(new Error("x"), "message", throwingGetter),
			{ name: "Error", message: "[unprintable]" },
		],
		[
			"a string",
			`connection reset for ${USERNAME}`,
			{ name: "NonError", message: "connection reset for [redacted]" },
		],
		["an object with a code", { code: "23505" }, { name: "NonError", message: "[object Object]" }],
		["null", null, { name: "NonError", message: "null" }],
		[
			"a null-prototype object",
			Object.create(null),
			{ name: "NonError", message: "[unprintable]" },
		],
	])("logs %s", async (_case, cause, logged) => {
		expect((await loggedError(new Error("outer", { cause }))).cause).toStrictEqual(logged);
	});

	it.each([
		["an Error without a cause", new Error("outer")],
		["an Error whose cause is undefined", new Error("outer", { cause: undefined })],
		[
			"an Error whose cause getter throws",
			Object.defineProperty(new Error("outer"), "cause", throwingGetter),
		],
	])("leaves the key out for %s, and logs the rest", async (_case, error) => {
		expect(await loggedError(error)).toStrictEqual({
			name: "Error",
			message: "outer",
			stack: expect.any(String),
		});
	});

	it("reads no cause from a thrown value that is not an Error", async () => {
		expect(await loggedError({ cause: new Error("inner") })).toStrictEqual({
			name: "NonError",
			message: "[object Object]",
		});
	});
});
