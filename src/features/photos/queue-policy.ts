export type QueueOwner = { userId: string };

/** Espera antes del siguiente intento: 5 s, 10 s, 20 s... hasta 5 minutos. */
export function retryDelayMs(retryCount: number): number {
  return Math.min(5_000 * 2 ** retryCount, 5 * 60_000);
}

export function belongsToUser<T extends QueueOwner>(item: T, userId?: string): boolean {
  return !userId || item.userId === userId;
}
