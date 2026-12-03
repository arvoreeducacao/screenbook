import { test } from "node:test";
import assert from "node:assert/strict";
import * as beta from "../../viewer-beta/host-access.js";
import * as classic from "../../viewer/host-access.js";

function pageWith(content) {
  const meta = content === undefined ? null : { getAttribute: () => content };
  return { querySelector: (selector) => (selector === 'meta[name="screenbook-capabilities"]' ? meta : null) };
}

for (const [name, access] of [["current", beta], ["classic", classic]]) {
  test(`${name} viewer: a page without the capabilities tag keeps every control`, () => {
    assert.deepEqual(access.readHostAccess(pageWith(undefined)), { edit: true, comment: true });
  });

  test(`${name} viewer: a person who only comments keeps comments and loses editing`, () => {
    assert.deepEqual(access.readHostAccess(pageWith("comment")), { edit: false, comment: true });
    assert.deepEqual(access.readHostAccess(pageWith("edit comment")), { edit: true, comment: true });
    assert.deepEqual(access.readHostAccess(pageWith("edit")), { edit: true, comment: true });
    assert.deepEqual(access.readHostAccess(pageWith("")), { edit: false, comment: false });
  });

  test(`${name} viewer: without edit, a person changes only the stickies they added`, () => {
    const commenter = { access: { edit: false, comment: true }, login: "Ana" };
    assert.equal(access.mayChangeSticky({ login: "ana" }, commenter), true);
    assert.equal(access.mayChangeSticky({ login: "bia" }, commenter), false);
    assert.equal(access.mayChangeSticky({ by: "Ana" }, commenter), false);
    assert.equal(access.mayChangeSticky({ login: "ana" }, { ...commenter, login: null }), false);
    assert.equal(access.mayChangeSticky({ login: "bia" }, { access: { edit: true, comment: true }, login: "ana" }), true);
    assert.equal(access.mayChangeSticky({ login: "ana" }, { access: { edit: false, comment: false }, login: "ana" }), false);
  });
}
