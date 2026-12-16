/**
 * Boundary test for the health module (issue #21).
 *
 * This is the exemplar the testing rules describe: `src/pages/**` is outside
 * test discovery, so the endpoint at `src/pages/api/health.ts` is a shell and
 * every assertion below targets the module's exported boundary instead —
 * `checkHealth` in, `HealthResult` out. Nothing here reaches into internals.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AppError } from "@/core/errors";
import { checkHealth, DECLARED_ENVIRONMENTS } from "./index";

describe("checkHealth", () => {
	describe("success shape", () => {
		it.each(DECLARED_ENVIRONMENTS)("reports ok for the %s environment", (environment) => {
			expect(checkHealth({ environment })).toStrictEqual({
				ok: true,
				data: { status: "ok", environment },
			});
		});

		it("omits per-check detail unless the caller asks for it", () => {
			const result = checkHealth({ environment: "dev", verbose: "false" });

			expect(result).toStrictEqual({
				ok: true,
				data: { status: "ok", environment: "dev" },
			});
		});

		it("includes per-check detail when the caller asks for it", () => {
			const result = checkHealth({ environment: "production", verbose: "true" });

			expect(result).toStrictEqual({
				ok: true,
				data: {
					status: "ok",
					environment: "production",
					checks: [{ name: "environment", status: "ok" }],
				},
			});
		});
	});

	describe("validation-failure shape", () => {
		const ENVIRONMENTS = 'Invalid option: expected one of "dev"|"staging"|"production"';

		it.each([
			[
				"a verbose flag that is not a boolean literal",
				{ environment: "dev", verbose: "maybe" },
				'Invalid option: expected one of "true"|"false"',
				"verbose",
			],
			["a missing environment", {}, ENVIRONMENTS, "environment"],
			[
				"two issues, naming only the first",
				{ environment: "qa", verbose: "yes" },
				ENVIRONMENTS,
				"environment",
			],
			["an undeclared environment", { environment: "qa" }, ENVIRONMENTS, "environment"],
			["a non-string environment", { environment: 42 }, ENVIRONMENTS, "environment"],
			["a non-object input", "dev", "Invalid input: expected object, received string", undefined],
			["null", null, "Invalid input: expected object, received null", undefined],
		])("rejects %s as a 400 VALIDATION AppError", (_case, input, message, field) => {
			const result = checkHealth(input);

			expect(result.ok).toBe(false);
			if (result.ok) throw new Error("expected a validation failure");
			expect(result.error).toBeInstanceOf(AppError);
			expect(result.error).toMatchObject({ code: "VALIDATION", status: 400, message, field });
			expect(result.error.field).toBe(field);
		});

		it("never throws — failures are returned, not raised", () => {
			expect(() => checkHealth(undefined)).not.toThrow();
		});
	});

	it("is pure — the same input yields the same report", () => {
		expect(checkHealth({ environment: "staging", verbose: "true" })).toStrictEqual(
			checkHealth({ environment: "staging", verbose: "true" }),
		);
	});
});

/** `src/pages/**` is outside test discovery, so the endpoint's one rule is read as text. */
describe("src/pages/api/health.ts", () => {
	const ENDPOINT = readFileSync(resolve(import.meta.dirname, "../pages/api/health.ts"), "utf8");

	it("answers checkHealth's data through unwrap and writes no error JSON itself", () => {
		expect(ENDPOINT).toMatch(/Response\.json\(\s*unwrap\(\s*checkHealth\(/);
		expect(ENDPOINT).not.toMatch(/result\.error|\.ok\b|status:/);
	});
});
