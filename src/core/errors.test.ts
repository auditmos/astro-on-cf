/**
 * Boundary test for the errors module (issue #34, contract point 3 of #32).
 */

import type { ErrorCode, Result } from "./errors";
import * as errors from "./errors";

const { AppError, InvariantError, unwrap } = errors;

describe("the errors module", () => {
	it("exports AppError, InvariantError and unwrap, and nothing else at runtime", () => {
		expect(Object.keys(errors).sort()).toEqual(["AppError", "InvariantError", "unwrap"]);
	});

	it("types ErrorCode as the eight core codes of the contract", () => {
		expectTypeOf<ErrorCode>().toEqualTypeOf<
			| "VALIDATION"
			| "UNAUTHORIZED"
			| "FORBIDDEN"
			| "NOT_FOUND"
			| "CONFLICT"
			| "RATE_LIMITED"
			| "BAD_REQUEST"
			| "INTERNAL"
		>();
	});

	it("types Result as data or an AppError", () => {
		expectTypeOf<Result<number>>().toEqualTypeOf<
			{ ok: true; data: number } | { ok: false; error: InstanceType<typeof AppError> }
		>();
	});
});

describe("AppError", () => {
	it("carries message, code, status and field", () => {
		const error = new AppError("Email taken", "CONFLICT", 409, "email");

		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("AppError");
		expect(error.message).toBe("Email taken");
		expect(error.code).toBe("CONFLICT");
		expect(error.status).toBe(409);
		expect(error.field).toBe("email");
	});

	it("leaves field undefined when none is given", () => {
		expect(new AppError("Not found", "NOT_FOUND", 404).field).toBeUndefined();
	});
});

describe("InvariantError", () => {
	it("is an Error but not an AppError", () => {
		const error = new InvariantError("x");

		expect(error).toBeInstanceOf(Error);
		expect(error instanceof AppError).toBe(false);
		expect(error.name).toBe("InvariantError");
		expect(error.message).toBe("x");
	});
});

/**
 * Vite's dev server reloads the module graph when it discovers a dependency
 * mid-request, so a caller can hold one copy of this module while a handler
 * throws from another (round 2 of #34). `vi.resetModules()` makes that second copy.
 */
describe("AppError across two copies of this module", () => {
	async function secondCopy() {
		vi.resetModules();
		const copy = await import("./errors");
		expect(copy.AppError).not.toBe(AppError);
		return copy;
	}

	it("recognises an AppError from the other copy, both ways", async () => {
		const copy = await secondCopy();

		expect(new copy.AppError("x", "CONFLICT", 409) instanceof AppError).toBe(true);
		expect(new AppError("x", "CONFLICT", 409) instanceof copy.AppError).toBe(true);
	});

	it("still rejects an InvariantError from either copy", async () => {
		const copy = await secondCopy();

		expect(new copy.InvariantError("x") instanceof AppError).toBe(false);
		expect(new InvariantError("x") instanceof copy.AppError).toBe(false);
	});

	it.each([
		["an Error named AppError", () => Object.assign(new Error("x"), { name: "AppError" })],
		[
			"an object shaped like one",
			() => ({ name: "AppError", message: "x", code: "CONFLICT", status: 409 }),
		],
		["null", () => null],
		["a string", () => "AppError"],
	])("does not take %s for an AppError", (_case, make: () => unknown) => {
		expect(make() instanceof AppError).toBe(false);
	});

	it("keeps instanceof exact for a subclass", () => {
		class DomainError extends AppError {}

		expect(new DomainError("x", "CONFLICT", 409) instanceof AppError).toBe(true);
		expect(new AppError("x", "CONFLICT", 409) instanceof DomainError).toBe(false);
	});
});

describe("unwrap", () => {
	it("returns the data of a success", () => {
		expect(unwrap({ ok: true, data: 1 })).toBe(1);
	});

	it("throws the same AppError instance of a failure", () => {
		const error = new AppError("Not found", "NOT_FOUND", 404);
		let thrown: unknown;
		try {
			unwrap({ ok: false, error });
		} catch (caught) {
			thrown = caught;
		}

		expect(thrown).toBe(error);
	});
});
