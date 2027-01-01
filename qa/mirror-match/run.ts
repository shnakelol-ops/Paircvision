// One match through every rule and surface, plus the jsPDF stand-in shared by tests.
import { evaluate, type Check, type Plant } from "./properties";
import { surfaceChecks, type Lane } from "./surfaces";
import { fixtureOf, type MatchCaseInput } from "./generator";

/** "current" (default) = today's Event Stats capture only. "all" adds the older-format lanes. */
export const scope = process.env.MM_SCOPE ?? "current";
if (scope !== "current" && scope !== "all") throw Error("Invalid MM_SCOPE");
export const lanes: Lane[] = scope === "all" ? ["current", "legacy-v2", "legacy-v2-noowner"] : ["current"];
const inScope = (id: string) => scope === "all" || !/legacy|hypothetical/.test(id);
export async function runMatch(input: MatchCaseInput, plant?: Plant): Promise<{ checks: Check[]; errors: string[] }> {
  const checks: Check[] = [], errors: string[] = [];
  try { checks.push(...evaluate(input, plant).filter(c => inScope(c.id))); } catch (error) { errors.push(`rules: ${(error as Error).message}`); }
  for (const lane of lanes) {
    try {
      const result = await surfaceChecks(fixtureOf(input), lane);
      checks.push(...result.checks.map(c => {
        if (!plant) return c;
        const actual = plant({ id: c.id, actual: c.actual });
        return { ...c, actual, pass: JSON.stringify(actual) === JSON.stringify(c.expected) };
      }));
      errors.push(...result.errors);
    } catch (error) { errors.push(`surfaces ${lane}: ${(error as Error).message}`); }
  }
  return { checks, errors };
}
