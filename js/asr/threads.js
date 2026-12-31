/* WASM threading & cross-origin isolation detection. */

export function supportsThreads() {
  return Boolean(self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined');
}

export function recommendedThreadCount() {
  if (!supportsThreads()) return 1;
  const cores = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(4, cores - 1));
}
