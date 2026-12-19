import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const errors = [];
const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    errors.push(`${path}: ${err.message}`);
    return null;
  }
};

const manifest = readJson("manifest.json");
const rules = readJson("rules.json");

if (manifest) {
  const files = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    ...Object.values(manifest.icons ?? {}),
    ...manifest.declarative_net_request.rule_resources.map((r) => r.path),
    ...manifest.content_scripts.flatMap((c) => [...(c.js ?? []), ...(c.css ?? [])]),
  ];
  for (const file of files) if (!existsSync(file)) errors.push(`manifest.json references missing file ${file}`);

  for (const file of files.filter((f) => f.endsWith(".js"))) {
    try {
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    } catch (err) {
      errors.push(`${file}: ${err.stderr.toString().trim()}`);
    }
  }
}

const RESOURCE_TYPES = new Set([
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other",
]);

if (rules) {
  const ids = new Set();
  const filters = new Set();
  for (const rule of rules) {
    if (!Number.isInteger(rule.id) || rule.id < 1) errors.push(`rule has a bad id: ${JSON.stringify(rule.id)}`);
    if (ids.has(rule.id)) errors.push(`duplicate rule id ${rule.id}`);
    ids.add(rule.id);
    if (!rule.action?.type) errors.push(`rule ${rule.id} has no action.type`);
    if (!rule.condition?.urlFilter && !rule.condition?.regexFilter) errors.push(`rule ${rule.id} has no urlFilter`);
    for (const type of rule.condition?.resourceTypes ?? []) {
      if (!RESOURCE_TYPES.has(type)) errors.push(`rule ${rule.id} has unknown resource type "${type}"`);
    }
    // Blocking main_frame would stop whole pages from loading, not just ads.
    if (rule.action?.type === "block" && rule.condition?.resourceTypes?.includes("main_frame")) {
      errors.push(`rule ${rule.id} blocks main_frame, which would block whole pages`);
    }
    const filter = rule.condition?.urlFilter ?? rule.condition?.regexFilter;
    if (filters.has(filter)) errors.push(`rule ${rule.id} repeats the filter ${filter}`);
    filters.add(filter);
  }
}

const css = existsSync("src/cosmetic.css") ? readFileSync("src/cosmetic.css", "utf8") : "";
const block = css.match(/:is\(([\s\S]*?)\n\)/);
if (block) {
  const seen = new Set();
  for (const sel of block[1].split(/,\s*\n/).map((s) => s.trim()).filter(Boolean)) {
    if (seen.has(sel)) errors.push(`src/cosmetic.css repeats the selector ${sel}`);
    seen.add(sel);
  }
} else {
  errors.push("src/cosmetic.css: could not find the :is( ... ) selector list");
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ manifest and ${rules.length} rules look good`);
