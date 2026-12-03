import { createServer } from "node:http";

export function movedAddress(to, asked) {
  const target = new URL(to);
  const request = new URL(asked, "http://screenbook.invalid");
  return `${target.origin}${target.pathname.replace(/\/+$/, "")}${request.pathname}${request.search}`;
}

export function createMovedServer({ to }) {
  if (!["http:", "https:"].includes(new URL(to).protocol)) throw new Error("SCREENBOOK_MOVED_TO must be an http or https address");
  return createServer((request, response) => {
    if (request.url === "/healthz") {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      response.end("ok\n");
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(410, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: `The screens moved to ${to}. This Screenbook no longer reads or saves anything for chats: use the tools of the new home.` }));
      return;
    }
    response.writeHead(308, { location: movedAddress(to, request.url ?? "/"), "cache-control": "no-store" });
    response.end();
  });
}
