export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureLocalPgRuntime } = await import(
      "@/lib/aistudio-compat/local-pg"
    );
    ensureLocalPgRuntime();
  }
}
