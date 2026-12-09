/** Awaits a promise and returns its result or error, so pages can render the error state outside try/catch. */
export async function attempt<T>(promise: Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, data: await promise };
  } catch (error) {
    return { ok: false, error };
  }
}
