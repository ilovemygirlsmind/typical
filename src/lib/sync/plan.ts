// Works out what has to change locally to match a merged library. Pure, so
// the desktop app and the web app share it and it can be tested on its own.

import type { Curation, RepoSpec } from "./core.ts";

export interface CurationPlan {
  tags: [family: string, tags: string[]][];
  collections: [name: string, members: string[]][];
  deletedCollections: string[];
  favorites: [family: string, on: boolean][];
  notes: [family: string, note: string][];
  makers: [family: string, maker: string][];
  addRepos: RepoSpec[];
  changeRepos: RepoSpec[];
  removeRepos: string[];
}

const sameList = (a: string[] | undefined, b: string[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);

const sameSet = (a: string[] | undefined, b: string[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && sameList([...a].sort(), [...b].sort());

export function planChanges(from: Curation, to: Curation): CurationPlan {
  const plan: CurationPlan = {
    tags: [],
    collections: [],
    deletedCollections: [],
    favorites: [],
    notes: [],
    makers: [],
    addRepos: [],
    changeRepos: [],
    removeRepos: [],
  };
  for (const family of new Set([...Object.keys(from.tags), ...Object.keys(to.tags)])) {
    if (!sameSet(from.tags[family] ?? [], to.tags[family] ?? [])) {
      plan.tags.push([family, to.tags[family] ?? []]);
    }
  }
  for (const name of Object.keys(from.collections)) {
    if (!(name in to.collections)) plan.deletedCollections.push(name);
  }
  for (const [name, members] of Object.entries(to.collections)) {
    if (!sameSet(from.collections[name], members)) plan.collections.push([name, members]);
  }
  const had = new Set(from.favorites);
  const has = new Set(to.favorites);
  for (const f of has) if (!had.has(f)) plan.favorites.push([f, true]);
  for (const f of had) if (!has.has(f)) plan.favorites.push([f, false]);
  for (const family of new Set([...Object.keys(from.notes), ...Object.keys(to.notes)])) {
    if ((from.notes[family] ?? "") !== (to.notes[family] ?? "")) {
      plan.notes.push([family, to.notes[family] ?? ""]);
    }
  }
  for (const family of new Set([...Object.keys(from.makers ?? {}), ...Object.keys(to.makers ?? {})])) {
    if ((from.makers?.[family] ?? "") !== (to.makers?.[family] ?? "")) {
      plan.makers.push([family, to.makers?.[family] ?? ""]);
    }
  }
  for (const [url, spec] of Object.entries(to.repos)) {
    const cur = from.repos[url];
    if (!cur) plan.addRepos.push(spec);
    else if (cur.pin !== spec.pin || cur.track !== spec.track || cur.build !== spec.build) {
      plan.changeRepos.push(spec);
    }
  }
  for (const url of Object.keys(from.repos)) if (!(url in to.repos)) plan.removeRepos.push(url);
  return plan;
}

export function planIsEmpty(p: CurationPlan): boolean {
  return Object.values(p).every((list) => list.length === 0);
}
