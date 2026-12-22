const DEFAULT_PORTS = { dev: 3000, preview: 4321 } as const;

/**
 * The port `astro dev` or `astro preview` listens on: `PORT` when it is a whole number
 * from 1 to 65535, else the command's own default. portless hands out the port in `PORT`.
 */
export function serverPort(
	command: keyof typeof DEFAULT_PORTS,
	portVariable: string | undefined,
): number {
	const port = /^\d+$/.test(portVariable ?? "") ? Number(portVariable) : 0;
	return port >= 1 && port <= 65535 ? port : DEFAULT_PORTS[command];
}
