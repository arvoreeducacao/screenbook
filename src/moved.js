import { createServer } from "node:http";

export function movedAddress(to, asked) {
  const target = new URL(to);
  const request = new URL(asked, "http://screenbook.invalid");
  return `${target.origin}${target.pathname.replace(/\/+$/, "")}${request.pathname}${request.search}`;
}

export function createMovedServer({ to }) {
  movedAddress(to, "/");
  return createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(410, { "content-type": "text/plain; charset=utf-8" });
      response.end(`The screens moved to ${to}\n`);
      return;
    }
    response.writeHead(308, { location: movedAddress(to, request.url ?? "/"), "cache-control": "no-store" });
    response.end();
  });
}
