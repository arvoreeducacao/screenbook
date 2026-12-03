import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createMovedServer, movedAddress } from "../src/moved.js";

const server = createMovedServer({ to: "https://drive.example.com/screenbook/" });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

test("an old address points at the same product, proposal and screen in the new home", async () => {
  const answer = await fetch(`${base}/crm/?proposal=paused-cadence`, { redirect: "manual" });
  assert.equal(answer.status, 308);
  assert.equal(answer.headers.get("location"), "https://drive.example.com/screenbook/crm/?proposal=paused-cadence");
  assert.equal(movedAddress("https://drive.example.com/screenbook", "/"), "https://drive.example.com/screenbook/");
});

test("the health check still answers", async () => {
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
});

test("nothing can be written any more", async () => {
  const answer = await fetch(`${base}/crm/api/rpc`, { method: "POST", body: "{}" });
  assert.equal(answer.status, 410);
  assert.match((await answer.json()).error, /^The screens moved to https:\/\/drive\.example\.com\/screenbook\//);
});

test("a bad target is refused when the server starts", () => {
  assert.throws(() => createMovedServer({ to: "not a url" }));
  assert.throws(() => createMovedServer({ to: "mailto:team@example.com" }));
});
