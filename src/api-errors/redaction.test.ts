/**
 * What the unexpected-error log record withholds (#32, point 6): the secrets
 * `init-project --with-db` writes, and a failed query's parameters. Tested
 * through `withApiErrors`, the module's boundary, with `console.error` spied
 * on: the log record is part of the contract.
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

/**
 * A failed query's parameters (saas-on-cf #88). With `--with-db`, Drizzle's
 * message for a failed query is `Failed query: <SQL>\nparams: <values>`, and
 * the values are the caller's data (an email, a token). In each logged text,
 * everything after the first `\nparams: ` that follows a `Failed query: ` is
 * `[redacted]`; the SQL stays. A stack keeps its frames: each verbatim
 * occurrence of the message loses only its own parameters. A stack without the
 * message verbatim loses everything after `params: `.
 */
describe("a failed query's parameters", () => {
	const FRAME_LIKE = "Failed query: select 1 where a = $1\nparams: a,b\n    at fake (x.ts:1:1)";

	/** Case, logged text, what the log holds. */
	const ROWS: [string, string, string][] = [
		[
			"a failed query",
			"Failed query: select 1 where a = $1\nparams: ada@example.com",
			"Failed query: select 1 where a = $1\nparams: [redacted]",
		],
		[
			"parameters that look like a stack frame",
			FRAME_LIKE,
			"Failed query: select 1 where a = $1\nparams: [redacted]",
		],
		[
			"a failed query after other text",
			"wrapped: Failed query: x\nparams: y",
			"wrapped: Failed query: x\nparams: [redacted]",
		],
		["no failed query", "no params: here", "no params: here"],
		["params with no failed query", "a\nparams: y", "a\nparams: y"],
		[
			"params only before the failed query",
			"a\nparams: y Failed query: x",
			"a\nparams: y Failed query: x",
		],
		[
			"a failed query without a params line",
			"Failed query: x params: y",
			"Failed query: x params: y",
		],
		["empty parameters", "Failed query: x\nparams: ", "Failed query: x\nparams: [redacted]"],
		[
			"params before and after",
			"a\nparams: 1 Failed query: x\nparams: 2",
			"a\nparams: 1 Failed query: x\nparams: [redacted]",
		],
		[
			"two failed queries",
			"Failed query: a\nparams: 1 Failed query: b\nparams: 2",
			"Failed query: a\nparams: [redacted]",
		],
		[
			"a second params line inside the parameters",
			"Failed query: x\nparams: 1\nparams: 2",
			"Failed query: x\nparams: [redacted]",
		],
		["a CRLF line break", "Failed query: x\r\nparams: y", "Failed query: x\r\nparams: [redacted]"],
		[
			"the whole text after a prefix",
			"Error: Failed query: x\nparams: y",
			"Error: Failed query: x\nparams: [redacted]",
		],
	];

	describe.each(FIELDS)("in %s", (_field, thrown, text) => {
		it.each(ROWS)("%s", async (_case, input, expected) => {
			expect(text(await logAndRead(thrown(input)))).toBe(expected);
		});
	});

	describe("a stack keeps its frames", () => {
		const logStack = async (message: string, stack: string) =>
			(await logAndRead(Object.assign(new Error(message), { stack }))).stack;

		it.each([
			[
				"a failed query",
				"Failed query: select 1 where a = $1\nparams: ada@example.com",
				"ada@example.com",
			],
			["parameters that look like a stack frame", FRAME_LIKE, "a,b"],
		])("%s: the stack holds no parameter", async (_case, message, parameter) => {
			const error = new Error(message);
			const original = String(error.stack);
			const frames = original.slice(original.indexOf(message) + message.length);
			expect(frames, "V8 wrote real frames after the message").toMatch(/^\n {4}at /);

			const stack = String((await logAndRead(error)).stack);

			expect(stack).toBe(`Error: Failed query: select 1 where a = $1\nparams: [redacted]${frames}`);
			expect(stack).not.toContain(parameter);
			expect(stack).not.toContain("at fake (x.ts:1:1)");
		});

		it("every verbatim occurrence of the message loses its parameters", async () => {
			const message = "Failed query: x\nparams: y";
			const stack = `Error: ${message}\n    at f (a.ts:1:1)\nError: ${message}\n    at g (b.ts:2:2)`;

			expect(await logStack(message, stack)).toBe(
				"Error: Failed query: x\nparams: [redacted]\n    at f (a.ts:1:1)\nError: Failed query: x\nparams: [redacted]\n    at g (b.ts:2:2)",
			);
		});

		it("without the message verbatim, everything after params: goes", async () => {
			const stack = "Error: other text\nFailed query: x\nparams: y\n    at f (a.ts:1:1)";

			expect(await logStack("Failed query: x\nparams: z", stack)).toBe(
				"Error: other text\nFailed query: x\nparams: [redacted]",
			);
		});

		it("a failed query beside the message loses everything after its params", async () => {
			const message = "Failed query: x\nparams: y";
			const stack = `Error: ${message}\n    at f (a.ts:1:1)\nCaused by: Failed query: q\nparams: secret\n    at g (b.ts:2:2)`;

			expect(await logStack(message, stack)).toBe(
				"Error: Failed query: x\nparams: [redacted]\n    at f (a.ts:1:1)\nCaused by: Failed query: q\nparams: [redacted]",
			);
		});

		it("a params line after the message counts: the message held a failed query", async () => {
			const message = "Failed query: x\nparams: y";
			const stack = `Error: ${message}\n    at f (a.ts:1:1)\nparams: z\n    at g (b.ts:2:2)`;

			expect(await logStack(message, stack)).toBe(
				"Error: Failed query: x\nparams: [redacted]\n    at f (a.ts:1:1)\nparams: [redacted]",
			);
		});

		it("a failed query before the message loses everything after its params", async () => {
			const message = "Failed query: x\nparams: y";
			const stack = `Failed query: q\nparams: secret\nError: ${message}\n    at f (a.ts:1:1)`;

			expect(await logStack(message, stack)).toBe("Failed query: q\nparams: [redacted]");
		});

		it("a message without a failed query leaves the stack to the general rule", async () => {
			const stack = "Error: plain\n    at f (a.ts:1:1)";

			expect(await logStack("plain", stack)).toBe(stack);
		});
	});

	describe("together with secret redaction", () => {
		const PASSWORD = { DATABASE_PASSWORD: "abcdefgh" };
		const message = async (text: string, env: object = PASSWORD) =>
			(await logAndRead(new Error(text), env)).message;

		it("a secret among the parameters becomes one [redacted]", async () => {
			expect(await message("Failed query: x\nparams: abcdefgh")).toBe(
				"Failed query: x\nparams: [redacted]",
			);
		});

		it("a secret in the SQL is redacted as before; the parameters too", async () => {
			expect(await message("Failed query: abcdefgh\nparams: y")).toBe(
				"Failed query: [redacted]\nparams: [redacted]",
			);
		});

		it("a URL-encoded secret in the SQL is redacted as before; the parameters too", async () => {
			expect(
				await message("Failed query: 'pa%2Fss%23word1'\nparams: y", {
					DATABASE_PASSWORD: "pa/ss#word1",
				}),
			).toBe("Failed query: '[redacted]'\nparams: [redacted]");
		});

		it("a secret across the params line joins the parameters' [redacted]", async () => {
			expect(
				await message("Failed query: x\nparams: y,z", { DATABASE_PASSWORD: "x\nparams: y" }),
			).toBe("Failed query: [redacted]");
		});

		it("a secret that only touches the parameters stays a [redacted] of its own", async () => {
			expect(
				await message("Failed query: x\nparams: y", { DATABASE_PASSWORD: "x\nparams: " }),
			).toBe("Failed query: [redacted][redacted]");
		});

		it("in a stack, the frames stay and the secret goes", async () => {
			const text = "Failed query: x\nparams: y";
			const stack = `Error: ${text}\n    at abcdefgh (a.ts:1:1)`;

			expect((await logAndRead(Object.assign(new Error(text), { stack }), PASSWORD)).stack).toBe(
				"Error: Failed query: x\nparams: [redacted]\n    at [redacted] (a.ts:1:1)",
			);
		});
	});
});
