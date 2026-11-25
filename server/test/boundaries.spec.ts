import { existsSync, readFileSync, readdirSync } from "fs";
import { join } from "path";
function scan(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? scan(join(dir, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(dir, entry.name)]
        : [],
  );
}
it("keeps domain, application, and ports independent of adapters and frameworks", () => {
  for (const name of ["domain", "application", "ports"]) {
    for (const file of scan(join(__dirname, "../src", name))) {
      expect(readFileSync(file, "utf8")).not.toMatch(
        /(?:from\s*|require\s*\()['"](?:@nestjs\/|typeorm|.*adapters\/)/,
      );
    }
  }
});
