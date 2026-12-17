/**
 * What the unexpected-error log record withholds (#32, point 6): the secrets
 * `init-project --with-db` writes. Tested through `withApiErrors`, the module's
 * boundary, with `console.error` spied on: the log record is part of the contract.
 */

import { withApiErrors } from "./index";

const GENERIC_500 = { error: "Internal server error", code: "INTERNAL" };

const throwing = (value: unknown) => () => Promise.reject(value);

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

/** `withApiErrors` on `/api/users/42`, asserting the generic 500 it answers. */
async function render(next: () => Promise<Response>, env: object = {}) {
	const url = new URL("http://localhost/api/users/42");
	const context = { url, request: new Request(url), routePattern: "/api/users/[id]" };
	const response = await withApiErrors(context, next, env);
	const requestId = response.headers.get("X-Request-Id");
	expect(requestId).toEqual(expect.any(String));
	return { response, requestId, body: await response.json() };
}

describe("redaction", () => {
	it.each([
		["DATABASE_PASSWORD", "s3cret-passw0rd"],
		["DATABASE_USERNAME", "neondb_owner"],
		["DATABASE_HOST", "ep-cool-name.eu-central-1.aws.neon.tech"],
	])("replaces every occurrence of %s in the logged message and stack", async (name, secret) => {
		const { response, requestId, body } = await render(
			throwing(new Error(`auth failed for ${secret} (${secret})`)),
			{ [name]: secret },
		);

		expect(response.status).toBe(500);
		expect(body).toStrictEqual({ ...GENERIC_500, requestId });
		const { error } = loggedRecord();
		expect(error.message).toBe("auth failed for [redacted] ([redacted])");
		expect(error.stack).toContain("[redacted]");
		expect(error.stack).not.toContain(secret);
	});

	it("redacts a value of exactly 8 characters", async () => {
		await render(throwing(new Error("auth failed for short123")), {
			DATABASE_PASSWORD: "short123",
		});

		expect(loggedRecord().error.message).toBe("auth failed for [redacted]");
	});

	it("leaves a value of 7 characters alone", async () => {
		const { response, requestId, body } = await render(
			throwing(new Error("auth failed for short12")),
			{ DATABASE_PASSWORD: "short12" },
		);

		expect(response.status).toBe(500);
		expect(body).toStrictEqual({ ...GENERIC_500, requestId });
		expect(loggedRecord().error.message).toContain("short12");
	});

	it("ignores a value that is not a string, and env names it does not cover", async () => {
		await render(throwing(new Error("auth failed for 12345678 and other-secret-value")), {
			DATABASE_PASSWORD: 12345678,
			API_TOKEN: "other-secret-value",
		});

		expect(loggedRecord().error.message).toBe("auth failed for 12345678 and other-secret-value");
	});

	it("redacts a value with characters that are special in a pattern", async () => {
		await render(throwing(new Error("auth failed for pa$$.w*rd(1)")), {
			DATABASE_PASSWORD: "pa$$.w*rd(1)",
		});

		expect(loggedRecord().error.message).toBe("auth failed for [redacted]");
	});

	describe("as written and URL-encoded, in every field (#36)", () => {
		const ENV = { DATABASE_USERNAME: "user@corp.io", DATABASE_PASSWORD: "pa/ss#word1" };
		const NESTED = { DATABASE_USERNAME: "neondb_owner", DATABASE_PASSWORD: "neondb_owner/pw" };
		type Row = readonly [env: object, thrown: unknown, logged: object];
		const LEAK = /pa\/ss#word1|pa%2Fss%23word1|user@corp\.io|user%40corp\.io/;
		const V = "pa/ss#word1";
		const R = "[redacted]";
		const ALL = { name: R, message: R, stack: R };
		const error = (message: string) => new Error(message);
		const msg = (message: string) => ({ message });
		const password = (value: string) => ({ DATABASE_PASSWORD: value });
		const TWO = msg("p [redacted] u [redacted]");
		const ENCODED = error("p pa%2Fss%23word1 u user%40corp.io");

		it.each<Row>([
			[ENV, error("p pa/ss#word1 u user@corp.io"), TWO],
			[ENV, ENCODED, { ...TWO, stack: expect.stringContaining(R) }],
			[ENV, "p pa%2Fss%23word1", { name: "NonError", message: "p [redacted]" }],
			[ENV, Object.assign(error("x"), { name: V }), { name: R }],
			[ENV, Object.assign(error("x"), { name: "pa%2Fss%23word1" }), { name: R }],
			[{ DATABASE_HOST: "host/name:1" }, error("h host%2Fname%3A1"), msg("h [redacted]")],
			[password("pa/ss#12"), error("p pa%2Fss%2312"), msg("p [redacted]")],
			[password("pa/ss#1"), error("p pa%2Fss%231 pa/ss#1"), msg("p pa%2Fss%231 pa/ss#1")],
			[password("abcdefg\uD800"), error("p abcdefg\uD800"), msg("p [redacted]")],
			[NESTED, error("p neondb_owner%2Fpw"), msg("p [redacted]")],
			// The rule: both forms of V, under each covered name, in every field at once.
			...["DATABASE_USERNAME", "DATABASE_PASSWORD", "DATABASE_HOST"].flatMap((name) =>
				[V, "pa%2Fss%23word1"].flatMap((form): Row[] => [
					[{ [name]: V }, Object.assign(error(form), { name: form, stack: form }), ALL],
					[{ [name]: V }, form, { name: "NonError", message: R }],
				]),
			),
		])("with %o, logs %o as %o", async (env, thrown, expected) => {
			const { response, requestId, body } = await render(throwing(thrown), env);
			expect(response.status).toBe(500);
			expect(body).toStrictEqual({ ...GENERIC_500, requestId });
			expect(loggedRecord().error).toMatchObject(expected);
			expect(String(consoleError.mock.calls[0])).not.toMatch(LEAK);
		});
	});
});

/** The logged `error` for `thrown`, after asserting the generic 500 and one record. */
async function logAndRead(thrown: unknown, env: object = {}): Promise<Record<string, unknown>> {
	await render(throwing(thrown), env);
	return loggedRecord().error;
}

/** Every place a logged text comes from: what is thrown, and where its text lands. */
const FIELDS: [string, (input: string) => unknown, (logged: Record<string, unknown>) => unknown][] =
	[
		["error.message", (input) => new Error(input), (e) => e.message],
		["error.name", (input) => Object.assign(new Error("x"), { name: input }), (e) => e.name],
		["error.stack", (input) => Object.assign(new Error("x"), { stack: input }), (e) => e.stack],
		["a thrown string", (input) => input, (e) => (e.name === "NonError" ? e.message : e)],
	];

/**
 * Overlapping secrets (saas-on-cf #81): every character of a logged text that
 * belongs to an occurrence of a secret, in either form, is redacted. Occurrences
 * are found on the original text, overlapping occurrences of one value included;
 * those that share a character become one `[redacted]`, those that only touch
 * stay separate.
 */
describe("overlapping secrets", () => {
	/** The keys `undefined` leaves unset are left out of `env`. */
	function envOf(values: [string, string | undefined][]): Record<string, string> {
		const env: Record<string, string> = {};
		for (const [key, value] of values) if (value !== undefined) env[key] = value;
		return env;
	}

	/** Case, A, B, input, logged text; `undefined` is unset. */
	const ROWS: [string, string | undefined, string | undefined, string, string][] = [
		[
			"a tail past the first",
			"abcdefgh12345678",
			"12345678ijklmnop",
			"abcdefgh12345678ijklmnop",
			"[redacted]",
		],
		["prefix", "abcdefgh", "abcdefgh-tail", "tok abcdefgh-tail", "tok [redacted]"],
		["middle", "cdefghij", "abcdefghijkl", "tok abcdefghijkl", "tok [redacted]"],
		["suffix", "efghijkl", "abcdefghijkl", "tok abcdefghijkl", "tok [redacted]"],
		["partial overlap", "abcdefgh", "efghIJKL", "tok abcdefghIJKL", "tok [redacted]"],
		["overlaps itself", undefined, "abababab", "tok ababababab", "tok [redacted]"],
		["same value twice", "abcdefgh", "abcdefgh", "tok abcdefgh", "tok [redacted]"],
		["touching", "abcdefgh", "IJKLMNOP", "tok abcdefghIJKLMNOP", "tok [redacted][redacted]"],
		[
			"one value repeated",
			"abcdefgh",
			undefined,
			"abcdefgh abcdefghabcdefgh",
			"[redacted] [redacted][redacted]",
		],
		["no occurrence", "abcdefgh", "efghIJKL", "tok abcdefgIJKL", "tok abcdefgIJKL"],
		["the whole text", "abcdefgh", "efghIJKL", "abcdefghIJKL", "[redacted]"],
		["at the start", "abcdefgh", "efghIJKL", "abcdefghIJKL tok", "[redacted] tok"],
		[
			"contained and also alone",
			"cdefghij",
			"abcdefghijkl",
			"abcdefghijkl cdefghij",
			"[redacted] [redacted]",
		],
		[
			"an overlap, then a touching occurrence",
			"abcdefgh",
			"efghIJKL",
			"abcdefghIJKLabcdefgh",
			"[redacted][redacted]",
		],
		[
			"overlapping a value that overlaps itself",
			"babIJKLM",
			"abababab",
			"tok abababababIJKLM tok",
			"tok [redacted] tok",
		],
		["matched on the original text only", "abcdefgh", "redacted", "tok abcdefgh", "tok [redacted]"],
		[
			"an encoded form overlapping a value",
			"p@ss/word",
			"%2Fword-user",
			"u p%40ss%2Fword-user",
			"u [redacted]",
		],
		[
			"an encoded form touching a value",
			"p@ss/word",
			"IJKLMNOP",
			"u p%40ss%2FwordIJKLMNOP",
			"u [redacted][redacted]",
		],
	];

	it.each([
		["abcdefgh", "IJKLMNOP", "efghIJKL"],
		["abcdefgh", "efghIJKL", "IJKLMNOP"],
		["IJKLMNOP", "abcdefgh", "efghIJKL"],
		["IJKLMNOP", "efghIJKL", "abcdefgh"],
		["efghIJKL", "abcdefgh", "IJKLMNOP"],
		["efghIJKL", "IJKLMNOP", "abcdefgh"],
	])("joins two touching occurrences that a third overlaps: %s, %s, %s", async (a, b, c) => {
		const env = { DATABASE_USERNAME: a, DATABASE_PASSWORD: b, DATABASE_HOST: c };

		expect((await logAndRead(new Error("tok abcdefghIJKLMNOP"), env)).message).toBe(
			"tok [redacted]",
		);
	});

	/** `SECRET_ENV_NAMES` lists DATABASE_USERNAME, DATABASE_PASSWORD, DATABASE_HOST in that order. */
	describe.each([
		["A in DATABASE_USERNAME, B in DATABASE_PASSWORD", "DATABASE_USERNAME", "DATABASE_PASSWORD"],
		["A in DATABASE_HOST, B in DATABASE_USERNAME", "DATABASE_HOST", "DATABASE_USERNAME"],
	])("%s", (_order, keyA, keyB) => {
		describe.each(FIELDS)("in %s", (_field, thrown, text) => {
			it.each(ROWS)("%s", async (_case, a, b, input, expected) => {
				const env = envOf([
					[keyA, a],
					[keyB, b],
				]);

				expect(text(await logAndRead(thrown(input), env))).toBe(expected);
			});
		});
	});
});
