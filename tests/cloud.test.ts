import { test } from "node:test";
import assert from "node:assert/strict";
import { cloudFontsDir, familyCloud, makeCloudMatcher, repoOf, repoStatus } from "../src/lib/cloud.ts";

test("the cloud fonts folder follows the sync folder, and only while sync is on", () => {
  assert.equal(cloudFontsDir({ enabled: true, dir: "C:\\Users\\S\\Dropbox\\Typical\\" }), "C:\\Users\\S\\Dropbox\\Typical\\fonts");
  assert.equal(cloudFontsDir({ enabled: true, dir: "/Users/s/Dropbox/Typical" }), "/Users/s/Dropbox/Typical/fonts");
  assert.equal(cloudFontsDir({ enabled: false, dir: "/x" }), null);
});

test("paths match ignoring case and slashes; repos count only while sync is on", () => {
  const match = makeCloudMatcher("C:\\Users\\S\\Dropbox\\Typical\\fonts", ["C:\\App\\Repos\\a"]);
  assert.equal(match("c:/users/s/dropbox/typical/fonts/use-modify/x.ttf"), "cloud");
  assert.equal(match("C:\\App\\Repos\\a\\X.otf"), "repo");
  assert.equal(match("C:\\Users\\S\\Dropbox\\Typical\\fontsy\\x.ttf"), null);
  assert.equal(makeCloudMatcher(null, ["C:\\App\\Repos\\a"])("C:\\App\\Repos\\a\\X.otf"), null);
});

test("a family is synced when its files are, partly when only some are", () => {
  const match = makeCloudMatcher("/c/fonts", ["/r"]);
  assert.deepEqual(familyCloud(["/c/fonts/a.ttf", "/c/fonts/b.ttf"], match), { kind: "cloud", partial: false });
  assert.deepEqual(familyCloud(["/r/a.ttf", "/local/b.ttf"], match), { kind: "repo", partial: true });
  assert.equal(familyCloud(["/local/a.ttf"], match), null);
});

test("a repo's status: a failed check first, then linked and pinned, then whether an update waits", () => {
  const base = { error: null, updateAvailable: false, pin: null, local: null };
  assert.equal(repoStatus(base), "current");
  assert.equal(repoStatus({ ...base, updateAvailable: true }), "update");
  assert.equal(repoStatus({ ...base, updateAvailable: true, pin: "v1.0" }), "pinned");
  assert.equal(repoStatus({ ...base, local: "C:\\work\\font" }), "local");
  assert.equal(repoStatus({ ...base, updateAvailable: true, error: "network" }), "failed");
});

test("a font's repo is the one whose folder holds its files", () => {
  const repos = [{ id: "a", fontsDir: "C:\\Repos\\a" }, { id: "ab", fontsDir: "C:\\Repos\\ab" }];
  assert.equal(repoOf(["c:/repos/ab/x.ttf"], repos)?.id, "ab");
  assert.equal(repoOf(["C:\\Other\\x.ttf"], repos), null);
});
