import { bindings } from "cf/config";
import { secretNames, secretWarnings } from "./local-secrets";

const env = {
	API_TOKEN: bindings.secret(),
	STRIPE_KEY: bindings.secret(),
	LABEL: bindings.text("dev"),
};
const complete = { API_TOKEN: "uniq-1", STRIPE_KEY: "uniq-2" };

describe("secretNames", () => {
	it("lists the secrets and no other binding, skipping one a condition turned off", () => {
		expect(secretNames({ ...env, OFF: null, ALSO_OFF: false })).toEqual([
			"API_TOKEN",
			"STRIPE_KEY",
		]);
	});
});

describe("secretWarnings", () => {
	it("says nothing when every key is declared and has a value", () => {
		expect(secretWarnings(env, ".dev.vars", complete)).toEqual([]);
	});

	it("names the keys the config does not declare, and never a value", () => {
		const warnings = secretWarnings(env, ".dev.vars", { ...complete, TYPO_KEY: "uniq-3" });
		expect(warnings).toEqual([
			expect.stringMatching(/^Not declared .*: TYPO_KEY \(\.dev\.vars\)$/),
		]);
		expect(warnings.join()).not.toContain("uniq-");
	});

	it("names the secrets left empty", () => {
		const values = { API_TOKEN: "", STRIPE_KEY: "" };
		expect(secretWarnings(env, ".dev.vars.staging", values)).toEqual([
			"Secrets left empty: API_TOKEN, STRIPE_KEY (.dev.vars.staging)",
		]);
	});

	it("leaves a missing secret to the Cloudflare plugin, which reports it", () => {
		expect(secretWarnings(env, ".dev.vars", { API_TOKEN: "uniq-1" })).toEqual([]);
	});

	it("accepts a value for a declared binding that is not a secret", () => {
		expect(secretWarnings(env, ".dev.vars", { ...complete, LABEL: "local" })).toEqual([]);
	});
});
