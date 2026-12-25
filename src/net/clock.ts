/** How many answers the best one is picked from. */
const KEPT = 8;

/**
 * The server's clock, as far as this browser can tell. The answer that came back quickest says the
 * most, because there was the least time for the way there and the way back to differ.
 */
export class SharedClock {
  private readonly answers: { readonly trip: number; readonly offset: number }[] = [];

  /** All three in milliseconds: sent and received on our clock, `server` on theirs. */
  answer(sent: number, server: number, received: number): void {
    const trip = received - sent;
    if (trip < 0) return;
    this.answers.push({ trip, offset: server + trip / 2 - received });
    if (this.answers.length > KEPT) this.answers.shift();
  }

  get ready(): boolean {
    return this.answers.length > 0;
  }

  /** Quickest there and back lately, ms. */
  get trip(): number {
    return Math.min(...this.answers.map((a) => a.trip));
  }

  /** What the server's clock says when ours says `now`. */
  read(now: number): number {
    const best = this.answers.reduce<{ trip: number; offset: number } | null>((b, a) => (b === null || a.trip < b.trip ? a : b), null);
    return now + (best?.offset ?? 0);
  }
}
