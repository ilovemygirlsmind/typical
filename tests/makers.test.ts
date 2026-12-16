import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMaker, formatManual, foundryFolderMaker, knownMaker, makerKey, makerOf, parseManual, repoOwner, siteUrl } from "../src/lib/makers.ts";

test("makers from font files are tidied so one maker reads one way", () => {
  assert.equal(cleanMaker("VTF"), "Velvetyne");
  assert.equal(cleanMaker("Peter Wioegel"), "Peter Wiegel");
  assert.equal(cleanMaker("studio muchogusto"), "Studio Mucho Gusto");
  assert.equal(cleanMaker("Daytona Mess (Anne-Dauphine Borione)"), "Daytona Mess");
  assert.equal(cleanMaker("Pablo Impallari, Brenda Gallo"), "Pablo Impallari");
  assert.equal(
    cleanMaker("j. 'mach' wust, based on a font by Peter Wiegel, original typeface by Carl Albert Fahrenwaldt 1901"),
    "j. 'mach' wust",
  );
  assert.equal(cleanMaker("ParaType Ltd"), "ParaType");
  assert.equal(cleanMaker("Hanken Design Co."), "Hanken Design");
  assert.equal(cleanMaker("  K-Type "), "K-Type");
  assert.equal(cleanMaker("Tiro Typeworks for Adobe Systems Incorporated."), "Tiro Typeworks");
  assert.equal(cleanMaker("Reproduced by Mario Arturo . Taken from the Dover book: Brushstroke"), "Mario Arturo");
  assert.equal(cleanMaker("Designed by Rosalie Wagner"), "Rosalie Wagner");
  assert.equal(cleanMaker("This font was made with love in a small studio by the sea at night"), null);
  assert.equal(cleanMaker("Microsoft Corporation"), "Microsoft");
  assert.equal(cleanMaker(""), null);
  assert.equal(cleanMaker(null), null);
});

test("families whose files name nobody can still be known", () => {
  assert.equal(knownMaker("0xA000-Dots-Mono"), "Øyvind Kolås");
  assert.equal(knownMaker("CMU Serif"), "Andrey V. Panov");
  assert.equal(knownMaker("Kikuta Thin"), "Erwan Le Rétif");
  assert.equal(knownMaker("Arial"), null);
});

test("repo owners stand in last, by name where known", () => {
  assert.equal(repoOwner("https://gitlab.com/velvetyne/bluu"), "Velvetyne");
  assert.equal(repoOwner("https://github.com/someone/font"), "someone");
  assert.equal(repoOwner("C:\\work\\font"), null);
});

test("set by hand, then the file, then known, then the repo", () => {
  const fam = { name: "Bluu Next", foundry: null };
  assert.deepEqual(makerOf(fam, undefined, "https://gitlab.com/velvetyne/bluu"), { name: "Velvetyne", url: "https://velvetyne.fr", from: "repo" });
  assert.deepEqual(makerOf({ ...fam, foundry: "Jean-Baptiste Morizot", makerUrl: "www.jbmorizot.fr" }, undefined, "https://gitlab.com/velvetyne/bluu"), {
    name: "Jean-Baptiste Morizot",
    url: "https://www.jbmorizot.fr",
    from: "file",
  });
  assert.deepEqual(makerOf(fam, "Someone\nhttps://someone.example", null), { name: "Someone", url: "https://someone.example", from: "hand" });
  assert.equal(makerOf({ name: "Nobody", foundry: null }, undefined, null), null);
  // a repo owner with no known site links to their page on GitHub
  assert.deepEqual(makerOf({ name: "X", foundry: null }, undefined, "https://github.com/someone/x"), { name: "someone", url: "https://github.com/someone", from: "repo" });
});

test("web addresses are only taken when they are ones", () => {
  assert.equal(siteUrl("http://velvetyne.fr"), "http://velvetyne.fr");
  assert.equal(siteUrl("www.k-type.com"), "https://www.k-type.com");
  assert.equal(siteUrl("Copyright 2020"), null);
  assert.equal(siteUrl("mailto:a@b.c"), null);
});

test("a hand-set maker keeps its site on a second line", () => {
  assert.equal(formatManual(" Le 75 ", ""), "Le 75");
  assert.deepEqual(parseManual(formatManual("Le 75", "https://typotheque.le75.be")), { name: "Le 75", url: "https://typotheque.le75.be" });
  assert.equal(parseManual(""), null);
});

test("filter keys ignore case and accents", () => {
  assert.equal(makerKey("Erwan Le Rétif"), makerKey("erwan le retif"));
});

test("a font filed under fonts/foundries/<Maker>/ is made by that maker", () => {
  const cloud = "C:\\Users\\S\\Dropbox\\Typical\\fonts";
  const path = "C:\\Users\\S\\Dropbox\\Typical\\fonts\\foundries\\Peter Wiegel\\Fibel\\Fibel.ttf";
  assert.equal(foundryFolderMaker([path], cloud), "Peter Wiegel");
  assert.equal(foundryFolderMaker(["C:\\Other\\x.ttf"], cloud), null);
  assert.equal(foundryFolderMaker([path], null), null);
  const m = makerOf({ name: "Fibel Nord", foundry: "Peter Wioegel", makerUrl: null }, undefined, null, "Peter Wiegel");
  assert.deepEqual(m, { name: "Peter Wiegel", url: "https://www.peter-wiegel.de", from: "folder" });
});

test("repo owners on self-hosted GitLab and the new foundries", () => {
  assert.equal(repoOwner("https://gitlab.constantvzw.org/osp/foundry.alfphabet"), "OSP");
  assert.equal(repoOwner("https://gitlab.com/velvetyne/basteleur"), "Velvetyne");
  assert.equal(cleanMaker("Fonderiz"), "Fond de riz");
  assert.equal(siteUrl(null), null);
});
