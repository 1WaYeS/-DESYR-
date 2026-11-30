// Optional browser hints; unsupported hints leave the full visual treatment on.
export function lightweightEffects(): boolean {
  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return !!device.connection?.saveData ||
    (device.hardwareConcurrency > 0 && device.hardwareConcurrency <= 4) ||
    (typeof device.deviceMemory === 'number' && device.deviceMemory <= 4);
}

export function configureRendering(): void {
  document.documentElement.classList.toggle('desyr-lightweight', lightweightEffects());
}
