import { test } from "node:test";
import assert from "node:assert/strict";
import { baseOf, groupRelated, suffixOf } from "../src/lib/related.ts";

const fam = (...names: string[]) => names.map((name) => ({ name }));
const shape = (names: string[]) =>
  groupRelated(fam(...names)).map((r) =>
    r.kind === "one" ? r.family.name : `${r.base.name}: ${r.members.map((m) => m.name).join(", ")}`,
  );

test("offshoots sit under the base family, in one level", () => {
  assert.deepEqual(
    shape(["0xA000", "0xA000-Boxes", "0xA000-Dots", "0xA000-Dots-Mono", "0xA000-Mono", "Abel"]),
    ["0xA000: 0xA000-Boxes, 0xA000-Dots, 0xA000-Dots-Mono, 0xA000-Mono", "Abel"],
  );
});

test("a family is only tucked under a base that is in the list", () => {
  assert.deepEqual(shape(["IBM Plex Mono", "IBM Plex Sans"]), ["IBM Plex Mono", "IBM Plex Sans"]);
  assert.deepEqual(shape(["0xA000-Dots", "0xA000-Dots-Mono"]), ["0xA000-Dots: 0xA000-Dots-Mono"]);
});

test("a name must continue after a separator, not just share letters", () => {
  assert.deepEqual(shape(["Inter", "Interstate", "Inter Tight"]), ["Inter: Inter Tight", "Interstate"]);
  assert.equal(baseOf("Open Sauce", new Set(["open sans"])), null);
});

test("matching ignores case; the group sits where the base is, whatever the order", () => {
  assert.deepEqual(shape(["roboto mono", "Zilla", "Roboto"]), ["Zilla", "Roboto: roboto mono"]);
});

test("families with the same name don't swallow each other or double up", () => {
  assert.deepEqual(shape(["Abel", "Abel", "Abel Pro"]), ["Abel: Abel Pro", "Abel"]);
});

test("suffix is what the member adds", () => {
  assert.equal(suffixOf("0xA000-Dots-Mono", "0xA000"), "Dots-Mono");
  assert.equal(suffixOf("Inter Tight", "Inter"), "Tight");
});
