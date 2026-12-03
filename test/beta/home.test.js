import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { scopedStore } from "../../src/store/scoped.js";
import { Book } from "../../src/book.js";
import { createViewerServer } from "../../src/server.js";
import { translate } from "../../viewer-beta/i18n.js";

const dir = await mkdtemp(join(tmpdir(), "screenbook-beta-home-"));
const store = localStore(dir);
const crm = new Book(scopedStore(store, "crm"));
await crm.init({ name: "CRM" });
await crm.writeScreen({ proposal: "deals", name: "Deal", section: "Deals", html: "<body><p data-el='row'>a</p></body>" });
await crm.savePng("deal", 1, Buffer.from("png"));
await new Book(scopedStore(store, "blank")).init({ name: "Blank" });

const server = createViewerServer({ store });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const BETA = { Cookie: "theme=dark; screenbook_viewer=beta" };
const CLASSIC = { Cookie: "theme=dark; screenbook_viewer=classic" };

async function page(path, headers = {}) {
  return (await fetch(`${base}${path}`, { headers })).text();
}

test("without the cookie the home and the canvas are the new version, with a way back", async () => {
  const home = await page("/");
  assert.match(home, /src="\/_beta\/home\.js\?v=\w+"/);
  assert.match(home, /id="home-version" data-version="classic">.*Go back to the old version/);
  const canvas = await page("/crm/");
  assert.match(canvas, /src="\/_beta\/app\.js\?v=\w+"/);
  assert.match(canvas, /<meta name="screenbook-base" content="\/crm">/);
});

test("the classic cookie opens the old version on the same links, with a way into the new one", async () => {
  const home = await page("/", CLASSIC);
  assert.match(home, /src="\/home\.js"/);
  assert.match(home, /<hr class="home-rule"><button [^>]*id="home-version" data-version="beta">.*Use the new version/);
  assert.doesNotMatch(home, /\/_beta\//);
  const canvas = await page("/crm/", CLASSIC);
  assert.match(canvas, /src="\/app\.js"/);
  assert.doesNotMatch(canvas, /\/_beta\//);
});

test("any other value of the cookie keeps the new version", async () => {
  for (const cookie of ["screenbook_viewer=beta", "screenbook_viewer=", "other_screenbook_viewer=classic", "screenbook_viewer=classic2"]) {
    assert.match(await page("/crm/", { Cookie: cookie }), /\/_beta\/app\.js/, cookie);
  }
});

test("both versions read and write the same product", async () => {
  const api = `${base}/crm/api/overview`;
  const old = await (await fetch(api, { headers: CLASSIC })).json();
  const beta = await (await fetch(api, { headers: BETA })).json();
  assert.deepEqual(beta.screens, old.screens);
});

test("the beta serves only its own files", async () => {
  assert.equal((await fetch(`${base}/_beta/app.js`)).status, 200);
  assert.equal((await fetch(`${base}/_beta/v2.css`)).status, 200);
  for (const file of ["nope.js", "..%2Fpackage.json", "index.html", "%2e%2e/src/server.js"]) {
    assert.equal((await fetch(`${base}/_beta/${file}`)).status, 404, file);
  }
  assert.equal((await fetch(`${base}/v2.css`)).status, 404);
});

test("the list shows screens, open proposals and dates in columns", async () => {
  const html = await page("/", { ...BETA, "Accept-Language": "pt-BR" });
  const head = html.match(/<div class="list-head"[^>]*>(.*?)<\/div>/)[1];
  assert.deepEqual([...head.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]), ["Nome", "Telas", "Propostas abertas", "Última edição", "Criado", "Ativo agora"]);
  const row = html.match(/<a class="card" href="\/crm\/".*?<\/a>/)[0];
  assert.match(row, /cell-screens"[^>]*>1</);
  assert.match(row, /cell-proposals"[^>]*>1</);
  assert.match(row, new RegExp(`cell-edited"[^>]*>${translate("pt-BR", "just now")}<`));
  assert.match(html.match(/<a class="card" href="\/blank\/".*?<\/a>/)[0], /cell-edited"[^>]*><\/span>/);
});

test("the old home keeps its list without columns", async () => {
  assert.doesNotMatch(await page("/", CLASSIC), /class="(list-head|cell )/);
});

test("the beta wears its own brand: pink logo, Beta chip and Geist, while the old home keeps Inter", async () => {
  const beta = await page("/", BETA);
  assert.match(beta, /<b>Screenbook<\/b><span class="beta-chip">Beta<\/span>/);
  assert.match(beta, /family=Geist:.*family=Bricolage\+Grotesque/);
  assert.doesNotMatch(beta, /family=Inter/);
  const old = await page("/", CLASSIC);
  assert.doesNotMatch(old, /beta-chip/);
  assert.match(old, /family=Inter/);
  assert.doesNotMatch(old, /family=Geist/);
  const logo = await page("/_beta/logo.svg");
  assert.match(logo, /fill="#FF5FA2"/);
  assert.doesNotMatch(await page("/logo.svg"), /#FF5FA2/);
  const canvas = await page("/crm/", BETA);
  assert.match(canvas, /family=Geist:/);
});
