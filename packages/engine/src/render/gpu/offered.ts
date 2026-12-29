/** Whether this browser can draw with WebGPU on a real graphics card. */
export async function offersWebGpu(): Promise<boolean> {
  // Pages without encryption do not have it, whatever the types say.
  if (!('gpu' in navigator)) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return adapter !== null && !adapter.info.isFallbackAdapter;
  } catch {
    return false;
  }
}
