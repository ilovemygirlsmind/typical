// Gives each CI build its own, always-increasing version: major.minor from tauri.conf.json,
// patch = the workflow run number. The updater only installs a version higher than the one
// running, so every build that should reach people needs a higher number.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const confPath = "src-tauri/tauri.conf.json";
const conf = JSON.parse(readFileSync(confPath, "utf8"));
const [major, minor] = conf.version.split(".");
const run = process.env.GITHUB_RUN_NUMBER;
if (!run) throw new Error("GITHUB_RUN_NUMBER is not set; this script is for CI");
const version = `${major}.${minor}.${run}`;
conf.version = version;
writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n");

const versionTs = "src/lib/version.ts";
writeFileSync(versionTs, readFileSync(versionTs, "utf8").replace(/APP_VERSION = "[^"]*"/, `APP_VERSION = "${version}"`));

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntag=v${version}\n`);
console.log(version);
