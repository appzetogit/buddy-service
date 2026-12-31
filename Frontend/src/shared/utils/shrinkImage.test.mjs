import test from "node:test";
import assert from "node:assert/strict";
import { shrinkImage } from "./shrinkImage.js";

const file = (type, kb) => new File([new Uint8Array(kb * 1024)], "a.x", { type });

test("small pictures, GIFs, SVGs and PDFs are sent as they are", async () => {
  for (const f of [file("image/png", 100), file("image/gif", 900), file("image/svg+xml", 900), file("application/pdf", 900)]) {
    assert.equal(await shrinkImage(f), f);
  }
  assert.equal(await shrinkImage(undefined), undefined);
});

test("a picture the browser cannot read is still uploaded", async () => {
  const f = file("image/png", 900); // node has no createImageBitmap, same path as a broken file
  assert.equal(await shrinkImage(f), f);
});
