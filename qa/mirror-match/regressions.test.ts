// Each scenario pins today's behaviour. It fails if the app's value changes in any
// way, including a fix: then move the expected value into a normal assertion.
import { beforeAll, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { installCanvas } from "./canvas";
import { fixtureOf } from "./generator";
import { capture } from "./capture";
import { observe, type Scenario } from "./scenarios";

const dir = new URL("./regressions/", import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith(".json")).sort();
beforeAll(() => installCanvas());
it("has the scenarios", () => expect(files.length).toBeGreaterThanOrEqual(12));
for (const file of files) it(file.replace(".json", ""), async () => {
  const s = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Scenario;
  expect(capture(fixtureOf(s.input), s.representation), "stored events still match the encoder").toEqual(s.events);
  const seen = await observe(s);
  expect(seen.expected).toEqual(s.expected);
  expect(s.actual, "a scenario must record a real difference").not.toEqual(s.expected);
  expect(seen.actual, "behaviour changed: fixed, or a different fault").toEqual(s.actual);
});
