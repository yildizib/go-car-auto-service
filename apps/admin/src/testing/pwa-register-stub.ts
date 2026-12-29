/** Test stand-in for the `virtual:pwa-register/react` module the PWA plugin generates. */
export function useRegisterSW() {
  return {
    needRefresh: [false, () => undefined] as const,
    updateServiceWorker: () => Promise.resolve(),
  };
}
