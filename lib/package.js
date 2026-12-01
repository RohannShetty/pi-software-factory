import { existsSync, readFileSync } from "node:fs";

function readJson(url) {
  if (!existsSync(url)) return null;
  try {
    return JSON.parse(readFileSync(url, "utf8"));
  } catch {
    return null;
  }
}

export function packageInfo() {
  const pkg = readJson(new URL("../package.json", import.meta.url)) || {};
  return {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
  };
}

export function vendoredInfo() {
  return readJson(new URL("../skills/vendor/mattpocock/VENDORED.json", import.meta.url));
}

export function vendorReadme() {
  const url = new URL("../skills/vendor/mattpocock/README.md", import.meta.url);
  return existsSync(url) ? readFileSync(url, "utf8") : "";
}
