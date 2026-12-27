/**
 * Whether `message` is TIGA_E015: <Canvas> remembers a GPU reset for an hour
 * and refuses to start. Then a page offers "Try anyway", with clearGpuResets().
 */
export const refused = (message) => String(message).includes("TIGA_E015")
