// Collects installers and updater files from the build artifacts in dist/ into release/, and
// writes the files the in-app updater reads: release/updates/<target>-<arch>.json, one per
// platform built (they go to the rolling "updates" release, so each platform keeps its own
// newest build even when a later release only built another), and release/latest.json (all
// platforms in this build; what versions before 0.21.53 read).
// usage: node scripts/make-latest-json.mjs <version> <owner/repo> <tag> [only]
//   only: "darwin" to collect just the macOS files (the Mac job, after the Windows release).
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [version, repo, tag, only] = process.argv.slice(2);
if (!version || !repo || !tag) throw new Error("usage: make-latest-json.mjs <version> <owner/repo> <tag>");

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

mkdirSync("release/updates", { recursive: true });
const files = walk("dist").filter((p) => !only || (only === "darwin" ? p.includes("macos") : true));
const keep = /\.(msi|exe|dmg|AppImage|deb|rpm)$|-portable\.zip$/;
// The two macOS builds produce an updater archive with the same name; tell them apart.
const releaseName = (path) => {
  const name = basename(path).replace(/ /g, ".");
  if (!name.includes(".app.tar.gz")) return name;
  const arch = path.includes("macos-intel") ? "x64" : "aarch64";
  return name.replace(".app.tar.gz", `_${arch}.app.tar.gz`);
};

const platforms = {};
const platformOf = (path) => {
  if (path.endsWith("-setup.exe")) return "windows-x86_64";
  if (path.endsWith(".AppImage")) return "linux-x86_64";
  if (path.endsWith(".app.tar.gz")) return path.includes("macos-intel") ? "darwin-x86_64" : "darwin-aarch64";
  return null;
};

for (const path of files) {
  if (path.endsWith(".sig")) continue;
  const isUpdaterArchive = path.endsWith(".app.tar.gz");
  if (!keep.test(path) && !isUpdaterArchive) continue;
  const name = releaseName(path);
  copyFileSync(path, join("release", name));
  const platform = platformOf(path);
  if (platform && files.includes(path + ".sig")) {
    platforms[platform] = {
      signature: readFileSync(path + ".sig", "utf8").trim(),
      url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)}`,
    };
  }
}

const pub_date = new Date().toISOString();
const updateFile = (p) => JSON.stringify({ version, notes: `Typical ${version}`, pub_date, platforms: p }, null, 2) + "\n";
for (const [platform, entry] of Object.entries(platforms)) {
  writeFileSync(join("release/updates", `${platform}.json`), updateFile({ [platform]: entry }));
}
if (only === "darwin") {
  if (!Object.keys(platforms).some((p) => p.startsWith("darwin"))) throw new Error("no signed macOS update archive found");
} else {
  if (!platforms["windows-x86_64"]) throw new Error("no signed Windows installer found; refusing to publish an update");
  writeFileSync("release/latest.json", updateFile(platforms));
}
console.log(Object.keys(platforms).join(", "));
