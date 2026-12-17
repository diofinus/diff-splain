import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateReviewMap } from "../../../../../../plugins/diff-splain/skills/diff-splain/scripts/lib.ts";

const demo = new URL("../../../../../../plugins/diff-splain/skills/diff-splain/examples/demo/", import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, demo), "utf8"));

/** Validates the demo map with `takeaways` on one node replaced. */
function validateWith(takeaways: unknown) {
  const map = read("review-map.json");
  map.nodes["export-button"].takeaways = takeaways;
  const result = validateReviewMap(map, read("hunks.json"), read("pr.json"));
  const about = (list: string[]) => list.filter((message) => message.includes("takeaway"));
  return { errors: about(result.errors), warnings: about(result.warnings), kept: result.map?.nodes["export-button"].takeaways };
}

test("takeaways are kept in order, trimmed, without empty entries", () => {
  assert.deepEqual(validateWith([" first ", "", "second"]), { errors: [], warnings: [], kept: ["first", "second"] });
});

test("takeaways are optional and left out of the file when there are none", () => {
  for (const none of [undefined, [], ["  "]]) assert.deepEqual(validateWith(none), { errors: [], warnings: [], kept: undefined });
});

test("takeaways that are not an array of strings are an error", () => {
  for (const wrong of ["one point", [1], { a: "b" }, null]) assert.equal(validateWith(wrong).errors.length, 1, JSON.stringify(wrong));
});

test("too many or too long takeaways are a warning and stay in the file", () => {
  assert.equal(validateWith(["a", "b", "c", "d"]).warnings.length, 0);
  assert.equal(validateWith(["a", "b", "c", "d", "e"]).warnings.length, 1);
  assert.equal(validateWith(["x".repeat(141)]).warnings.length, 1);
  assert.equal(validateWith(["x".repeat(141)]).kept?.length, 1);
});
