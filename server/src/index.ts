import { CODE } from "../../src/net/protocol";
import type { Directory } from "./directory";
import type { Room } from "./room";

export { Directory } from "./directory";
export { Room } from "./room";

export interface Env {
  readonly ROOMS: DurableObjectNamespace<Room>;
  readonly DIRECTORY: DurableObjectNamespace<Directory>;
  readonly NEW_ROOMS: RateLimit;
}

/** No letters or digits that look alike. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const HOME = /^https:\/\/([a-z0-9-]+\.)?snackpile\.pages\.dev$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function newCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(4))].map((n) => LETTERS[n % LETTERS.length]).join("");
}

export default {
  async fetch(request, env): Promise<Response> {
    const origin = request.headers.get("Origin");
    // Other websites have no business here.
    if (origin !== null && !HOME.test(origin)) return new Response("Not from here", { status: 403 });
    const path = new URL(request.url).pathname.replace(/^.*\/api\//, "");
    const fresh = { headers: { "Cache-Control": "no-store" } };

    if (path === "rooms" && request.method === "GET") return Response.json(await env.DIRECTORY.getByName("all").list(), fresh);
    if (path === "rooms" && request.method === "POST") {
      const { success } = await env.NEW_ROOMS.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" });
      if (!success) return new Response("Too many rooms", { status: 429 });
      for (let tries = 0; tries < 6; tries++) {
        const code = newCode();
        if (await env.ROOMS.getByName(code).claim(code)) return Response.json({ code }, fresh);
      }
      return new Response("No free code", { status: 503 });
    }
    const code = path.match(/^rooms\/([^/]+)$/)?.[1]?.toUpperCase();
    if (code && CODE.test(code)) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
      return env.ROOMS.getByName(code).fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
