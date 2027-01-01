// One match through every rule and surface, plus the jsPDF stand-in shared by tests.
import { evaluate, type Check, type Plant } from "./properties";
import { surfaceChecks, type Lane } from "./surfaces";
import { fixtureOf, type MatchCaseInput } from "./generator";

export const lanes: Lane[] = ["current", "legacy-v2", "legacy-v2-noowner"];
export async function runMatch(input: MatchCaseInput, plant?: Plant): Promise<{ checks: Check[]; errors: string[] }> {
  const checks: Check[] = [], errors: string[] = [];
  try { checks.push(...evaluate(input, plant)); } catch (error) { errors.push(`rules: ${(error as Error).message}`); }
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
