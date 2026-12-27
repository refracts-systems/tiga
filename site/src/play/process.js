// Babel and the TypeGPU compiler ask for these while they load.
globalThis.global ??= globalThis
globalThis.process ??= { env: {}, cwd: () => "/", platform: "browser" }
