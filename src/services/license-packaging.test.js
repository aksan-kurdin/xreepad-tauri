import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("GPL v3 packaging", () => {
  it("includes the source license and declares it as an application resource", () => {
    const rootLicense = resolve(root, "LICENSE");
    const appLicense = resolve(root, "public", "GPL-3.0.txt");
    const config = JSON.parse(
      readFileSync(resolve(root, "src-tauri", "tauri.conf.json"), "utf8"),
    );

    expect(existsSync(rootLicense)).toBe(true);
    expect(existsSync(appLicense)).toBe(true);
    expect(readFileSync(rootLicense, "utf8")).toContain("GNU GENERAL PUBLIC LICENSE");
    expect(readFileSync(appLicense, "utf8")).toBe(readFileSync(rootLicense, "utf8"));
    expect(config.bundle.license).toBe("GPL-3.0-only");
    expect(config.bundle.licenseFile).toBe("../LICENSE");
    expect(config.bundle.resources["../public/GPL-3.0.txt"]).toBe("GPL-3.0.txt");
  });
});
