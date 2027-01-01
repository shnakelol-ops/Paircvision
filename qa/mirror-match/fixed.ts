// Fixed synthetic matches with empty denominators: there is nothing to divide by, so no percentage exists.
import type { MatchCaseInput } from "./generator";

const a = (kind: string, extra: object = {}) => ({ kind, pick: 0, flag: true, x: 400, y: 400, gap: 10, restartMethod: "Clean", retain: true, restartTapped: false, player: 3, ...extra });
const match = (first: object[]) => ({ attackDirection: "right", firstOwner: "FOR", secondOwner: "OPP", restartsRecorded: false, first, second: [] }) as unknown as MatchCaseInput;

export const zeroDenominator = {
  scoresOnly: match([a("point"), a("goal")]),
  turnoversOnly: match([a("turnover"), a("turnover")]),
  cardOnly: match([a("card")]),
};
export const fixedCases: MatchCaseInput[] = Object.values(zeroDenominator);
