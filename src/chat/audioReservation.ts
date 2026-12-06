import { DELIVERY_LIMITS, type DeliveryQueue } from './deliveryQueue';

/**
 * Explicit outcome of one admitted direct-send recording handed to its reservation.
 * - `queued`: the bytes took the reserved FIFO position; a transient restriction only holds dispatch.
 * - `cancelled`: the user discarded the reserved intent; the bytes are dropped.
 * - `rejected`: type, size or retained-byte capacity refused the bytes; the recording is recoverable.
 * - `expired`: preparation exceeded its bound and released the position; the recording is recoverable.
 * - `restricted`: counterpart access was revoked; the bytes are dropped.
 * - `retired`: the session, account or chat ended; the bytes are dropped.
 */
export type ReservationOutcome = 'queued' | 'cancelled' | 'rejected' | 'expired' | 'restricted' | 'retired';
/** Owner of one admitted direct-send recording whose bytes are still being prepared. */
export interface AudioReservation { fulfil: (file: Blob, durationMillis: number) => ReservationOutcome; abandon: () => void }
/** A preparation that never completes releases its FIFO position instead of suspending the queue. */
export const PREPARATION_LIMIT_MS = 15_000;
export const PREPARATION_EXPIRED = 'No pudimos preparar el audio a tiempo. Liberamos su lugar en los envíos pendientes.';

interface Owner {
  readonly queue: DeliveryQueue;
  revoked: () => boolean;
  maxFileSizeBytes: () => number | null;
  /** Install the queue (with an optional notice) and resume the pump. */
  changed: (notice?: string) => void;
}
/** Bounded, memory-only preparations of reserved recordings, retired with the session that owns them. */
export class AudioPreparations {
  private timers = new Set<ReturnType<typeof setTimeout>>();
  constructor(private owner: Owner) {}
  track(clientMessageId: string, live: () => boolean): AudioReservation {
    const { queue } = this.owner;
    let expired = false;
    const preparing = () => queue.find(clientMessageId)?.phase === 'preparing';
    const release = (notice?: string) => { queue.remove(clientMessageId); this.owner.changed(notice); };
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!live() || !preparing()) return;
      expired = true;
      release(PREPARATION_EXPIRED);
    }, PREPARATION_LIMIT_MS);
    this.timers.add(timer);
    const settle = () => { clearTimeout(timer); this.timers.delete(timer); };
    return {
      fulfil: (file, durationMillis) => {
        settle();
        if (!live()) return 'retired';
        if (this.owner.revoked()) { if (preparing()) release(); return 'restricted'; }
        if (!preparing()) return expired ? 'expired' : 'cancelled';
        const max = this.owner.maxFileSizeBytes();
        const retained = queue.list.reduce((sum, item) => sum + (item.file?.size ?? 0), 0);
        if (file.type !== 'audio/mp4' || (max !== null && file.size > max) || retained + file.size > DELIVERY_LIMITS.audioBytes) {
          release(); return 'rejected';
        }
        queue.fulfil(clientMessageId, file, durationMillis, 'queued');
        this.owner.changed();
        return 'queued';
      },
      abandon: () => { settle(); if (live() && preparing()) release(); },
    };
  }
  clear() { this.timers.forEach(clearTimeout); this.timers.clear(); }
}
