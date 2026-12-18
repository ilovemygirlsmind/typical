import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyCuration,
  flatten,
  inflate,
  looksLikeWipe,
  syncStep,
  type Curation,
  type DeviceDoc,
  type Flat,
} from "../src/lib/sync/core.ts";

// A tiny simulation of several computers sharing one folder.
class Device {
  id: string;
  local: Curation = emptyCuration();
  base: Flat | null = null;
  constructor(id: string) {
    this.id = id;
  }
  sync(folder: Map<string, DeviceDoc>, now: number) {
    const out = syncStep({
      device: this.id,
      name: this.id,
      local: this.local,
      base: this.base,
      docs: [...folder.values()].map((d) => structuredClone(d)),
      now,
    });
    this.local = out.curation;
    this.base = out.base;
    if (out.write) folder.set(this.id, out.doc);
    return out;
  }
}

test("tags, collections, favorites and notes travel between two computers", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.tags = { Lato: ["client-a", "sans"] };
  mac.local.collections = { Signage: ["Lato", "Inter"], Empty: [] };
  mac.local.favorites = ["Inter"];
  mac.local.notes = { Lato: "OFL" };
  mac.sync(folder, 1000);
  pc.sync(folder, 2000);
  assert.deepEqual(pc.local.tags, { Lato: ["client-a", "sans"] });
  assert.deepEqual(pc.local.collections, { Signage: ["Lato", "Inter"], Empty: [] });
  assert.deepEqual(pc.local.favorites, ["Inter"]);
  assert.deepEqual(pc.local.notes, { Lato: "OFL" });
});

test("a computer whose library comes up empty is held back instead of wiping everyone", () => {
  // What happened on the first Mac run: it joined, then relaunched and synced
  // before its library had loaded, so everything looked deleted.
  const folder = new Map<string, DeviceDoc>();
  const pc = new Device("pc");
  const mac = new Device("mac");
  pc.local.collections = { "Use & Modify": Array.from({ length: 30 }, (_, i) => `Font ${i}`) };
  pc.local.favorites = ["Font 1", "Font 2", "Font 3"];
  pc.sync(folder, 1000);
  mac.sync(folder, 2000);
  assert.equal(mac.local.favorites.length, 3);
  const out = syncStep({
    device: "mac",
    name: "mac",
    local: emptyCuration(),
    base: mac.base,
    docs: [...folder.values()].map((d) => structuredClone(d)),
    now: 3000,
  });
  assert.ok(looksLikeWipe(out));
  // An ordinary removal is not held back.
  const fewer = structuredClone(mac.local);
  fewer.favorites = ["Font 1"];
  const small = syncStep({
    device: "mac",
    name: "mac",
    local: fewer,
    base: mac.base,
    docs: [...folder.values()].map((d) => structuredClone(d)),
    now: 4000,
  });
  assert.equal(small.removed, 2);
  assert.ok(!looksLikeWipe(small));
});

test("removing a tag on one computer removes it on the other", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.tags = { Lato: ["a", "b"] };
  mac.sync(folder, 1000);
  pc.sync(folder, 2000);
  pc.local.tags = { Lato: ["a"] };
  pc.sync(folder, 3000);
  mac.sync(folder, 4000);
  assert.deepEqual(mac.local.tags, { Lato: ["a"] });
  // and it stays gone after another round
  pc.sync(folder, 5000);
  mac.sync(folder, 6000);
  assert.deepEqual(pc.local.tags, { Lato: ["a"] });
});

test("edits made on both computers at once are both kept", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.sync(folder, 1000);
  pc.sync(folder, 1000);
  mac.local.tags = { Lato: ["mac-tag"] };
  pc.local.tags = { Lato: ["pc-tag"] };
  pc.local.favorites = ["Lato"];
  mac.sync(folder, 2000);
  pc.sync(folder, 2001);
  mac.sync(folder, 2002);
  assert.deepEqual(new Set(mac.local.tags.Lato), new Set(["mac-tag", "pc-tag"]));
  assert.deepEqual(new Set(pc.local.tags.Lato), new Set(["mac-tag", "pc-tag"]));
  assert.deepEqual(mac.local.favorites, ["Lato"]);
});

test("the newer note wins, and a cleared note stays cleared", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.notes = { Lato: "first" };
  mac.sync(folder, 1000);
  pc.sync(folder, 1500);
  pc.local.notes = { Lato: "second" };
  pc.sync(folder, 2000);
  mac.sync(folder, 2500);
  assert.equal(mac.local.notes.Lato, "second");
  mac.local.notes = {};
  mac.sync(folder, 3000);
  pc.sync(folder, 3500);
  assert.deepEqual(pc.local.notes, {});
});

test("deleting a collection wins over a member added elsewhere before hearing of it", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.collections = { Old: ["Lato"] };
  mac.sync(folder, 1000);
  pc.sync(folder, 1100);
  pc.local.collections = { Old: ["Lato", "Inter"] };
  pc.sync(folder, 2000);
  mac.local.collections = {};
  mac.sync(folder, 3000);
  pc.sync(folder, 4000);
  mac.sync(folder, 5000);
  assert.deepEqual(mac.local.collections, {});
  assert.deepEqual(pc.local.collections, {});
});

test("renaming a collection carries over", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.collections = { Draft: ["Lato"] };
  mac.sync(folder, 1000);
  pc.sync(folder, 1100);
  mac.local.collections = { Final: ["Lato"] };
  mac.sync(folder, 2000);
  pc.sync(folder, 2100);
  assert.deepEqual(pc.local.collections, { Final: ["Lato"] });
});

test("a computer joining later adds its library without wiping the shared one", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.tags = { Lato: ["a"] };
  mac.local.notes = { Lato: "shared note" };
  mac.sync(folder, 1000);
  pc.local.tags = { Inter: ["b"] };
  pc.local.notes = { Lato: "pc note" };
  pc.sync(folder, 2000);
  mac.sync(folder, 3000);
  assert.deepEqual(mac.local.tags, { Lato: ["a"], Inter: ["b"] });
  assert.equal(mac.local.notes.Lato, "shared note");
  assert.equal(pc.local.notes.Lato, "shared note");
});

test("a wrong clock on one computer cannot undo newer changes", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  mac.local.favorites = ["Lato"];
  mac.sync(folder, 9_000_000);
  pc.sync(folder, 1000); // pc's clock is far behind
  pc.local.favorites = [];
  pc.sync(folder, 1001);
  mac.sync(folder, 9_000_100);
  assert.deepEqual(mac.local.favorites, []);
});

test("nothing is rewritten when nothing changed", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  mac.local.tags = { Lato: ["a"] };
  assert.equal(mac.sync(folder, 1000).write, true);
  const again = mac.sync(folder, 2000);
  assert.equal(again.write, false);
  assert.equal(again.pushed, 0);
  assert.equal(again.pulled, 0);
});

test("followed repos sync with their pin", () => {
  const folder = new Map<string, DeviceDoc>();
  const mac = new Device("mac");
  const pc = new Device("pc");
  const url = "https://github.com/rsms/inter";
  mac.local.repos = { [url]: { url, pin: "v4.0", track: "releases", build: false } };
  mac.sync(folder, 1000);
  pc.sync(folder, 2000);
  assert.deepEqual(pc.local.repos[url], { url, pin: "v4.0", track: "releases", build: false });
  pc.local.repos = { [url]: { url, pin: null, track: "releases", build: false } };
  pc.sync(folder, 3000);
  mac.sync(folder, 4000);
  assert.equal(mac.local.repos[url].pin, null);
});

test("three devices converge whatever order they sync in", () => {
  const folder = new Map<string, DeviceDoc>();
  const devs = ["a", "b", "c"].map((id) => new Device(id));
  let now = 1000;
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const families = ["Lato", "Inter", "Bodoni", "Futura"];
  for (let i = 0; i < 300; i++) {
    const d = devs[Math.floor(rnd() * 3)];
    const fam = families[Math.floor(rnd() * families.length)];
    const r = rnd();
    if (r < 0.3) {
      const cur = new Set(d.local.tags[fam] ?? []);
      const tag = "t" + Math.floor(rnd() * 3);
      if (cur.has(tag)) cur.delete(tag);
      else cur.add(tag);
      if (cur.size) d.local.tags[fam] = [...cur];
      else delete d.local.tags[fam];
    } else if (r < 0.5) {
      d.local.favorites = d.local.favorites.includes(fam)
        ? d.local.favorites.filter((f) => f !== fam)
        : [...d.local.favorites, fam];
    } else if (r < 0.7) {
      const name = "c" + Math.floor(rnd() * 2);
      if (!d.local.collections[name]) d.local.collections[name] = [fam];
      else if (rnd() < 0.2) delete d.local.collections[name];
      else if (!d.local.collections[name].includes(fam)) d.local.collections[name].push(fam);
    } else {
      d.sync(folder, (now += 10));
    }
  }
  for (let round = 0; round < 2; round++) for (const d of devs) d.sync(folder, (now += 10));
  const norm = (c: Curation) =>
    JSON.stringify({
      tags: Object.fromEntries(Object.entries(c.tags).map(([k, v]) => [k, [...v].sort()]).sort()),
      collections: Object.fromEntries(
        Object.entries(c.collections).map(([k, v]) => [k, [...v].sort()]).sort(),
      ),
      favorites: [...c.favorites].sort(),
    });
  assert.equal(norm(devs[0].local), norm(devs[1].local));
  assert.equal(norm(devs[1].local), norm(devs[2].local));
});

import { planChanges, planIsEmpty } from "../src/lib/sync/plan.ts";

test("the change plan lists only what differs", () => {
  const from: Curation = {
    tags: { Lato: ["a", "b"], Inter: ["x"] },
    collections: { Keep: ["Lato"], Gone: ["Inter"], Grow: ["Lato"] },
    favorites: ["Lato", "Inter"],
    notes: { Lato: "old", Inter: "same" },
    repos: {
      one: { url: "one", pin: null, track: "releases", build: false },
      two: { url: "two", pin: null, track: "releases", build: false },
    },
  };
  const to: Curation = {
    tags: { Lato: ["b", "a"], Bodoni: ["new"] },
    collections: { Keep: ["Lato"], Grow: ["Lato", "Inter"], Fresh: [] },
    favorites: ["Inter", "Bodoni"],
    notes: { Lato: "new", Inter: "same" },
    repos: {
      one: { url: "one", pin: "v2", track: "releases", build: false },
      three: { url: "three", pin: null, track: "branch", build: false },
    },
  };
  const plan = planChanges(from, to);
  assert.deepEqual(plan.tags.sort(), [["Bodoni", ["new"]], ["Inter", []]]);
  assert.deepEqual(plan.deletedCollections, ["Gone"]);
  assert.deepEqual(plan.collections, [["Grow", ["Lato", "Inter"]], ["Fresh", []]]);
  assert.deepEqual(plan.favorites.sort(), [["Bodoni", true], ["Lato", false]]);
  assert.deepEqual(plan.notes, [["Lato", "new"]]);
  assert.deepEqual(plan.addRepos.map((r) => r.url), ["three"]);
  assert.deepEqual(plan.changeRepos.map((r) => [r.url, r.pin]), [["one", "v2"]]);
  assert.deepEqual(plan.removeRepos, ["two"]);
  assert.ok(planIsEmpty(planChanges(to, to)));
});

import { parseRepoList } from "../src/lib/repoList.ts";

test("a repo list file gives a collection name and de-duplicated addresses", () => {
  const list = parseRepoList(
    [
      "# Fonts from somewhere",
      "# collection: Use & Modify",
      "",
      "https://github.com/rsms/inter   Inter",
      "https://github.com/rsms/inter/",
      "https://GitHub.com/rsms/Inter.git",
      "owner/font",
      "  # a comment",
      "https://gitlab.com/velvetyne/Avara",
    ].join("\r\n"),
  );
  assert.equal(list.collection, "Use & Modify");
  assert.deepEqual(list.urls, ["https://github.com/rsms/inter", "owner/font", "https://gitlab.com/velvetyne/Avara"]);
  const empty = parseRepoList("\n\n");
  assert.deepEqual([empty.collection, empty.tag, empty.urls], [null, null, []]);
});

test("a list can hold a section per collection, with folders of downloaded fonts", () => {
  const list = parseRepoList(
    [
      "# collection: Velvetyne",
      "https://gitlab.com/velvetyne/bluu",
      "folder: foundries/Velvetyne",
      "# collection: Peter Wiegel",
      "# tag: blackletter",
      "folder: foundries/Peter Wiegel",
    ].join("\n"),
  );
  assert.equal(list.collection, "Velvetyne");
  assert.deepEqual(list.urls, ["https://gitlab.com/velvetyne/bluu"]);
  assert.deepEqual(
    list.sections.map((s) => [s.collection, s.tag, s.urls.length, s.folders]),
    [
      ["Velvetyne", null, 1, ["foundries/Velvetyne"]],
      ["Peter Wiegel", "blackletter", 0, ["foundries/Peter Wiegel"]],
    ],
  );
});

test("a list can name a tag for its fonts", () => {
  const list = parseRepoList("# collection: Use & Modify\n# tag: Libre picks\nowner/font\n");
  assert.equal(list.collection, "Use & Modify");
  assert.equal(list.tag, "Libre picks");
  assert.equal(parseRepoList("owner/font\n").tag, null);
});

test("tag colours chosen by hand travel with the library", () => {
  const c = { ...emptyCuration(), tagColors: { display: "#f472b6" } };
  const back = inflate(Object.fromEntries(Object.entries(flatten(c)).map(([k, v]) => [k, { v, t: "1" }])));
  assert.deepEqual(back.tagColors, { display: "#f472b6" });
});
