/** What the engine only needs for some objects and commands. Whoever is about to add such an object waits for it. */
export async function loadEngineParts(): Promise<void> {
  const { loadLaterParts } = await import('@zukumi/engine');
  await loadLaterParts();
}
