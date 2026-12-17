import { test } from "node:test";
import assert from "node:assert/strict";
import { groupKey, groupRelated, suffixOf } from "../src/lib/related.ts";

const fam = (...names: string[]) => names.map((name) => ({ name }));
/** "Leader [stem]: what each member adds" for groups, the bare name for the rest. */
const shape = (names: string[]) =>
  groupRelated(fam(...names)).map((r) =>
    r.kind === "one"
      ? r.family.name
      : `${r.base.name} [${r.stem}]: ${r.members.map((m) => suffixOf(m.name, r.stem)).join(", ")}`,
  );

test("offshoots sit under the family they are named after", () => {
  assert.deepEqual(shape(["0xA000", "0xA000-Boxes", "0xA000-Dots", "0xA000-Dots-Mono", "Abel"]), [
    "0xA000 [0xA000]: Boxes, Dots, Dots-Mono",
    "Abel",
  ]);
});

test("families that open with the same word group without a base; the plainest name leads", () => {
  assert.deepEqual(shape(["Baskerville Cyrillic LT Std", "Baskerville Old Face"]), [
    "Baskerville Old Face [Baskerville]: Cyrillic LT Std",
  ]);
  assert.deepEqual(shape(["Cachet Bold", "Cachet Book", "Cachet Std"]), ["Cachet Std [Cachet]: Bold, Book"]);
  assert.deepEqual(shape(["IBM Plex Mono", "IBM Plex Sans"]), ["IBM Plex Mono [IBM Plex]: Sans"]);
});

test("a shared word must be whole", () => {
  assert.deepEqual(shape(["Inter", "Interstate", "Inter Tight"]), ["Inter [Inter]: Tight", "Interstate"]);
  assert.deepEqual(shape(["DIN", "DINish", "DIN Pro"]), ["DIN [DIN]: Pro", "DINish"]);
});

test("matching ignores case; the group sits where its leader is, whatever the order", () => {
  assert.deepEqual(shape(["roboto mono", "Zilla", "Roboto"]), ["Zilla", "Roboto [roboto]: mono"]);
});

test("a maker's mark, plain adjective or number takes the next word into the key", () => {
  assert.equal(groupKey("GT-Garamond Bold"), "gt garamond");
  assert.deepEqual(shape(["GT-Arial", "GT-Garamond Bold", "GT-Garamond Book"]), [
    "GT-Arial",
    "GT-Garamond Bold [GT-Garamond]: Book",
  ]);
  assert.deepEqual(shape(["Adobe Caslon Pro", "Adobe Garamond Pro"]), ["Adobe Caslon Pro", "Adobe Garamond Pro"]);
  assert.deepEqual(shape(["Old English Text MT", "Old Standard TT"]), ["Old English Text MT", "Old Standard TT"]);
  assert.deepEqual(shape(["12 Frutiger", "18 Frutiger", "Frutiger"]), ["12 Frutiger", "18 Frutiger", "Frutiger"]);
  assert.equal(groupKey("Sans"), null);
});

test("run-together names join the group their opening letters name", () => {
  assert.deepEqual(shape(["BaseNine", "BaseNineSC", "Basel"]), ["BaseNine [BaseNine]: SC", "Basel"]);
  assert.deepEqual(shape(["Futura Bk", "Futura Md BT", "FuturaBlack BT"]), ["Futura Bk [Futura]: Md BT, Black BT"]);
  // A short key only takes a type term.
  assert.deepEqual(shape(["Sean", "SeanSans", "SeanSlab"]), ["Sean [Sean]: Sans, Slab"]);
  assert.deepEqual(shape(["Inter", "InterFace Typo"]), ["Inter", "InterFace Typo"]);
  assert.deepEqual(shape(["Space Mono", "SpaceNotoriousRounded"]), ["Space Mono", "SpaceNotoriousRounded"]);
});

test("run-together names that open with the same part go together", () => {
  assert.deepEqual(shape(["ProFontIIx", "ProFontWindows"]), ["ProFontIIx [ProFont]: Windows"]);
  assert.deepEqual(
    shape(["FagoNoBold-Caps", "FagoNoBold-Roman", "FagoNoBoldLf-Caps", "FagoNoMed-Caps"]),
    ["FagoNoMed-Caps [FagoNo]: Bold-Caps, Bold-Roman, BoldLf-Caps"],
  );
});

test("families with the same name stay separate rows of one group", () => {
  assert.deepEqual(shape(["Abel", "Abel", "Abel Pro"]), ["Abel [Abel]: Abel, Pro"]);
});

test("suffix is what the member adds, or its whole name when it doesn't start with the stem", () => {
  assert.equal(suffixOf("0xA000-Dots-Mono", "0xA000"), "Dots-Mono");
  assert.equal(suffixOf("CasablancaAntique", "Casablanca Noir"), "CasablancaAntique");
});

test("an upright family leads before an italic one, and a hand-picked lead wins", () => {
  const fams = [{ name: "TGL 0-16", it: true }, { name: "TGL 0-17", it: false }, { name: "TGL 0-17 Alt", it: false }];
  const italicOnly = (f: { it: boolean }) => f.it;
  const [row] = groupRelated(fams, { italicOnly });
  assert.equal(row.kind, "group");
  assert.equal(row.kind === "group" && row.base.name, "TGL 0-17");
  const [picked] = groupRelated(fams, { italicOnly, leads: new Set(["TGL 0-17 Alt"]) });
  assert.equal(picked.kind === "group" && picked.base.name, "TGL 0-17 Alt");
});
