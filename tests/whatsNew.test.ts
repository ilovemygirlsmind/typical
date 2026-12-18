import { test } from "node:test";
import assert from "node:assert/strict";
import { WHATS_NEW, unseenEntries } from "../src/lib/whatsNew.ts";

const entries = [
  { id: "2026-12-18a", date: "2026-12-18", items: ["c"] },
  { id: "2026-12-17b", date: "2026-12-17", items: ["b"] },
  { id: "2026-12-17a", date: "2026-12-17", items: ["a"] },
];

test("only entries newer than the last one seen are shown", () => {
  assert.deepEqual(unseenEntries("2026-12-17a", entries).map((e) => e.id), ["2026-12-18a", "2026-12-17b"]);
  assert.deepEqual(unseenEntries("2026-12-18a", entries), []);
  assert.deepEqual(unseenEntries(null, entries).map((e) => e.id), ["2026-12-18a"], "a first look shows only the latest");
});

test("the real list is newest first, with unique ids and something in each entry", () => {
  const ids = WHATS_NEW.map((e) => e.id);
  assert.deepEqual([...ids].sort().reverse(), ids);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(WHATS_NEW.every((e) => e.items.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(e.date)));
});
