// Vitest environment for a view's test: Node's, with the components compiled as the app gets them
// (not for server rendering). There is no browser: a test brings what it needs of one.
export default { name: "view", viteEnvironment: "client", setup: () => ({ teardown() {} }) };
