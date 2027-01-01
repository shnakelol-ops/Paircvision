import { adaptProTaggerAction } from "../../src/pro-tagger/pro-tagger-adapter";
import { getFamiliesForSport, getFamilyTiles, getTileLabel, getCaptureTagLabel, resolveTileRestartOwner } from "../../src/pro-tagger/pro-tagger-families";
import type { LoggedMatchEvent } from "../../src/core/stats/saved-match";
import type { MatchMapSource } from "../../src/pro-tagger/dashboard/matchMapPerspective";
import { validateFixture, type Fixture } from "./generator";

export type Representation = "current" | "legacy-compatible";
export function capture(f:Fixture, representation:Representation="current"): LoggedMatchEvent[] {
  validateFixture(f);
  return f.steps.map(({ev:e})=>{
    const fam=getFamiliesForSport("gaelic").find(x=>x.id===e.family);
    const tile=fam && getFamilyTiles(fam,"gaelic").find(x=>getTileLabel(x,"gaelic")===e.tile);
    if(!fam||!tile) throw Error(`Unavailable capture tile ${e.family}/${e.tile}`);
    const captured=adaptProTaggerAction({familyId:fam.id,tileLabel:getCaptureTagLabel(getTileLabel(tile,"gaelic"),"gaelic"),
      teamSide:e.row,restartOwner:resolveTileRestartOwner(fam,e.row,e.owner??e.row),half:e.half,
      matchClockSeconds:e.clock,nx:e.nx,ny:e.ny});
    const event={...captured,id:e.id,createdAt:1700000000000+e.half*1800000+e.clock*1000};
    // Alternate encoding of exactly the same physical turnover, never a duplicate.
    // These are general-report/legacy-compatible rows, NOT a current UI capture assertion.
    if(representation==="legacy-compatible"&&e.family==="TURNOVER") {
      const kind=event.kind==="TURNOVER_WON"?"TURNOVER_LOST":"TURNOVER_WON";
      return {...event,kind,type:kind,teamSide:"OPP",team:"AWAY"};
    }
    return event;
  });
}
export function source(f:Fixture,events:readonly LoggedMatchEvent[]):MatchMapSource {
  return {events,matchState:"FULL_TIME",sport:"gaelic",homeTeamName:f.homeTeam,awayTeamName:f.awayTeam,
    homeColours:{},awayColours:{},homeFirstHalfAttackingDirection:f.attackDirection};
}
