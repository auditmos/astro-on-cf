/**
 * The local port, and the portless setup that depends on it (issue #43). portless assigns
 * a port in `PORT` and routes its URL there, so a `--port` in the `dev` script, or a dev
 * server that moves on from a taken port, leaves that URL answering 404 or 502.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import astroConfig from "../astro.config.mjs";
import { serverPort } from "./server-port";

const ROOT = resolve(import.meta.dirname, "..");

describe("astro.config.mjs", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it.each([
		["dev", undefined, 3000],
		["dev", "3111", 3111],
		["preview", undefined, 4321],
		["preview", "4400", 4400],
	] as const)("gives %s with PORT=%s the port %i", (command, port, expected) => {
		vi.stubEnv("PORT", port);
		const { server } = astroConfig;
		expect(typeof server === "function" ? server({ command }) : server).toEqual({
			port: expected,
		});
	});

	it("fails on a taken port instead of moving to the next", () => {
		expect(astroConfig.vite?.server?.strictPort).toBe(true);
	});
});

describe("portless", () => {
	const { scripts, devDependencies } = JSON.parse(
		readFileSync(resolve(ROOT, "package.json"), "utf8"),
	) as { scripts: Record<string, string>; devDependencies: Record<string, string> };

	it("is run by `dev:portless` and no other script", () => {
		const using = Object.entries(scripts).filter((script) => script.join(" ").includes("portless"));
		expect(using).toEqual([["dev:portless", "portless run"]]);
	});

	it("wraps a `dev` script that names no port of its own", () => {
		expect(scripts.dev).toBe("astro dev");
	});

	it("is a dev dependency", () => {
		expect(devDependencies.portless).toMatch(/^\^/);
	});

	it("takes the project's name from package.json, so there is no portless.json", () => {
		expect(existsSync(resolve(ROOT, "portless.json"))).toBe(false);
	});

	it("stays out of CI", () => {
		const { status } = spawnSync("git", ["grep", "-n", "portless", "--", ".github"], { cwd: ROOT });
		// git grep: 0 is a match, 1 none, anything above an error.
		expect(status).toBe(1);
	});
});

describe("serverPort", () => {
	it.each([
		["dev", undefined, 3000],
		["dev", "3111", 3111],
		["preview", undefined, 4321],
		["preview", "4400", 4400],
		["dev", "", 3000],
		["dev", "abc", 3000],
	] as const)("%s with PORT=%s is %i", (command, port, expected) => {
		expect(serverPort(command, port)).toBe(expected);
	});

	it.each([
		["1", 1],
		["65535", 65535],
		["0", 3000],
		["65536", 3000],
		["-1", 3000],
		["3111.5", 3000],
		["3111abc", 3000],
		["1e3", 3000],
	])("takes a PORT from 1 to 65535 and nothing else: %s is %i", (port, expected) => {
		expect(serverPort("dev", port)).toBe(expected);
	});
});

describe.each(["README.md", "AGENTS.md"])("%s", (file) => {
	const doc = readFileSync(resolve(ROOT, file), "utf8");

	it.each([
		["the command", "pnpm dev:portless"],
		["the URL", "https://<name>.localhost"],
		["the worktree URL", "https://<branch>.<name>.localhost"],
		["the first run's sudo prompt", "`sudo`"],
		["the first run's certificate", "certificate authority"],
		["the bypass", "PORTLESS=0"],
		["the undo", "pnpm exec portless clean"],
		["that an agent's server runs in the background", "in the background"],
		["how to stop that server", "pnpm exec astro dev stop"],
		["what a second `pnpm dev` does", "reports it instead of starting another"],
		["which holder ends `pnpm dev`", "`pnpm dev` exits when the port is held on `::1`"],
		["that `pnpm dev` never moves", "never moves to another port"],
		[
			"which holders `pnpm dev` shares a port with",
			"held only on `127.0.0.1`, `0.0.0.0` or `::`, `pnpm dev` shares the port number",
		],
		["who answers on a shared port", "`http://127.0.0.1:<port>` reaches the other program"],
		["that `pnpm preview` starts anyway", "`pnpm preview` does not fail on a taken port"],
		["where `pnpm preview` ends up", "shares it or starts on the next one"],
		["that `pnpm preview` can misreport", "the address it prints can be wrong"],
		["how to see who holds a port", "`lsof -nP -iTCP:<port> -sTCP:LISTEN`"],
	])("documents %s", (_label, text) => {
		expect(doc).toContain(text);
	});

	it("names no project in a .localhost URL, since a clone has a name of its own", () => {
		const hosts = [...doc.matchAll(/([^\s/`]+)\.localhost/g)].map((match) => match[1]);
		expect(new Set(hosts)).toEqual(new Set(["<name>", "<branch>.<name>"]));
	});
});
