import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const dockerfile = readFileSync("Dockerfile", "utf8");
const ci = readFileSync(".github/workflows/ci.yml", "utf8");

// CI runs scripts inside the fashion-vision image. That stage copies scripts
// one by one, so a script CI runs there but the stage does not copy fails with
// ERR_MODULE_NOT_FOUND only once the Docker job is reached.
test("every script CI runs inside the FashionCLIP image is copied into that stage", () => {
  const stage = dockerfile.slice(dockerfile.indexOf("AS fashion-vision"), dockerfile.indexOf("AS final"));
  assert.ok(stage.length > 0, "fashion-vision stage not found");
  const block = ci.slice(
    ci.indexOf("Prove FashionCLIP offline"),
    ci.indexOf("docker build -t style-studio:ci"),
  );
  const used = [...block.matchAll(/\b(scripts\/[\w.-]+\.(?:ts|py))/g)].map((m) => m[1]);
  assert.ok(used.length >= 2, "expected the FashionCLIP proof step to run scripts");
  for (const script of new Set(used)) {
    assert.ok(existsSync(script), `${script} does not exist`);
    assert.ok(stage.includes(`/app/${script}`), `${script} is run by CI but not copied into the fashion-vision stage`);
  }
});
