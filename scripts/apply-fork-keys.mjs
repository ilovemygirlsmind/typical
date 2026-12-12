// Adds the fork's own wording (scripts/fork-keys.json, English) to every
// locale. Other languages get the English text until someone translates it.
import { readFileSync, readdirSync, writeFileSync } from "fs";
const keys = JSON.parse(readFileSync("scripts/fork-keys.json", "utf8"));
for (const file of readdirSync("src/locales").filter((f) => f.endsWith(".json"))) {
  const locale = file.replace(".json", "");
  const path = `src/locales/${file}`;
  const dict = JSON.parse(readFileSync(path, "utf8"));
  const cats = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  for (const [key, text] of Object.entries(keys)) {
    const m = /^(.*)_(one|other)$/.exec(key);
    if (locale === "en") dict[key] = text;
    else if (m) {
      for (const c of cats) dict[`${m[1]}_${c}`] ??= keys[`${m[1]}_${c === "one" ? "one" : "other"}`];
    } else dict[key] ??= text;
  }
  writeFileSync(path, JSON.stringify(dict, null, 2) + "\n");
}
