import { DurableObject } from "cloudflare:workers";
import type { OpenRoom } from "../../src/net/protocol";

/** Rooms say every two minutes that they are still there. One that has been quiet for longer is gone, ms. */
export const STALE = 5 * 60_000;
const SHOWN = 20;

/** The list of rooms anyone may join. There is one for everybody. */
export class Directory extends DurableObject {
  async put(room: OpenRoom): Promise<void> {
    await this.ctx.storage.put(room.code, { room, seen: Date.now() });
  }

  async remove(code: string): Promise<void> {
    await this.ctx.storage.delete(code);
  }

  async list(): Promise<OpenRoom[]> {
    const known = await this.ctx.storage.list<{ room: OpenRoom; seen: number }>({ limit: 500 });
    const stale = [...known].filter(([, { seen }]) => Date.now() - seen > STALE).map(([code]) => code);
    if (stale.length > 0) await this.ctx.storage.delete(stale.slice(0, 128));
    return [...known.values()]
      .filter(({ seen }) => Date.now() - seen <= STALE)
      .map(({ room }) => room)
      .toSorted((a, b) => Number(a.racing) - Number(b.racing) || b.players - a.players)
      .slice(0, SHOWN);
  }
}
