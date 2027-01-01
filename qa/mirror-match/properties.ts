import { isDeepStrictEqual } from "node:util";
import { buildLedger } from "../../lab/event-stats/scripts/reference.mjs";
import { buildMatchReport } from "../../src/stats/reporting/matchReport";
import { buildTeamSummaryBlock, buildShareCardBreakdown, viewCoachingBriefStats, viewRestartShareForTeam, viewTurnoverShareForTeam } from "../../src/stats/reporting/teamStatsViews";
import { buildQuickReviewMatchOverview } from "../../src/stats/reporting/quickReviewMatchOverview";
import { buildQuickReviewSegmentBreakdown } from "../../src/stats/reporting/quickReviewSegmentBreakdown";
import { buildSnapshotDashboardModel } from "../../src/stats/reporting/snapshotDashboardModel";
import { buildHtFtDashboardView } from "../../src/pro-tagger/dashboard/htFtDashboardView";
import { buildTurnoverMapView } from "../../src/pro-tagger/dashboard/turnoverMapView";
import { buildKickoutMapView } from "../../src/pro-tagger/dashboard/kickoutMapView";
import { buildOutcomeGraphicView, outcomeFamilyCounts } from "../../src/outcome-insights/outcomeInsightsModel";
import { computeProTaggerCounts } from "../../src/pro-tagger/ProTaggerLiveScreen";
import { computeTargetResults, type MatchTargetMetric } from "../../src/stats/matchTargets";
import { computeScoreSide } from "../../src/pro-tagger/pro-tagger-score";
import { buildSummarySections, makeTurnoverTerritoryPage, makeTurnoverVisualPage, makeRestartVisualPage, makeChainSummaryPage } from "../../src/stats/reviewPdfExport";
import { toEventStatsReportEvents } from "../../src/pro-tagger/pro-tagger-review-adapter";
import { splitPercentages } from "../../src/stats/reporting/splitPercentages";
import { capture, eraFixture, isLegacyEra, source, type Representation } from "./capture";
import { fixtureOf, mirrorFixture, sides, type Fixture, type MatchCaseInput } from "./generator";
import { readTexts, valueAfter } from "./canvas";

export type Rule = "SAME_METRIC"|"MIRROR"|"BUCKETS"|"SCORING"|"UNKNOWN";
export type Classification = "current-capture"|"legacy-compatible"|"schema-limitation"|"contract-conflict"|"robustness";
export type Check = {
 id:string; rule:Rule; source:string; scope:string; classification:Classification;
 expected:unknown; actual:unknown; pass:boolean;
};
type Probe = {id:string; actual:unknown};
export type Plant = (p:Probe)=>unknown;
type Add = (id:string,rule:Rule,source:string,scope:string,expected:unknown,actual:unknown,classification?:Classification)=>void;
const sum=(values:readonly number[])=>values.reduce((a,b)=>a+b,0);
const scoreboard=(s:{goals:number;points:number;total:number})=>[s.goals,s.points,s.total];
const ratio=(f:{num:number;den:number})=>[f.num,f.den];
const scoreCountLabel=(n:number)=>`${n} score${n===1?"":"s"}`;
// Same arithmetic as the reference oracle and the app: an exact half can round down (23/40 -> 57%).
const percentText=(n:number,d:number)=>d ? `${Math.round((n/d)*100)}%` : "—";
const summaryPath="src/stats/reporting/teamStatsViews.ts";
const dashboardPath="src/pro-tagger/dashboard/htFtDashboardView.ts";
const pdfPath="src/stats/reviewPdfExport.ts";
const mapPath="src/pro-tagger/dashboard/turnoverMapView.ts";
const kickoutMapPath="src/pro-tagger/dashboard/kickoutMapView.ts";
const quickPath="src/stats/reporting/quickReviewMatchOverview.ts";
const segmentPath="src/stats/reporting/quickReviewSegmentBreakdown.ts";
const outcomesPath="src/outcome-insights/outcomeInsightsModel.ts";
const livePath="src/pro-tagger/ProTaggerLiveScreen.tsx";
const mainPath="src/stats/reporting/matchReport.ts";

type ReferenceSide={
 score:{goals:number;points:number;total:number}; scoresCount:number; pointScores:number; twoPointScores:number;
 attempts:number; wides:number; turnoversWon:number; turnoversLost:number; restartsWon:number; restartsLost:number;
 ownRestarts:{retained:number;taken:number;lost:number};
 restartShare:{num:number;den:number}; turnoverShare:{num:number;den:number};
 turnoverMethodsWon: Record<string,number>; turnoverMethodsLost:Record<string,number>;
 ownRestartMethods:{retainedClean:number;retainedBreak:number;retainedFoul:number};
};
type ReferenceScope=Record<"FOR"|"OPP",ReferenceSide>;
type RefLedger=Record<"FULL"|"H1"|"H2",ReferenceScope>&{FULL:{chains:Record<"FOR"|"OPP",{turnoverLostToScoreAgainst:{num:number;den:number;pct:number|null}}>}};
const methodLabels = ["Tackle / Press","Swarm / Intercept","Unforced error","Slack pass","Overcarried / Stripped","Opposition error","Forced error","Method not recorded"];
const mapMethods = ["Tackle","Interception","HP Error","KP Error","Overcarried"];

/** What a period's records can support. Without restartOwner, own-restart retention has no data. */
function referenceFor(f:Fixture,representation:Representation):RefLedger {
 const ref=buildLedger(eraFixture(f,representation)) as RefLedger;
 if(representation==="legacy-v2-noowner") for(const scope of ["FULL","H1","H2"] as const) for(const side of sides){
   ref[scope][side].ownRestarts={retained:0,taken:0,lost:0};
   ref[scope][side].ownRestartMethods={retainedClean:0,retainedBreak:0,retainedFoul:0};
 }
 return ref;
}

function evaluateRepresentation(f:Fixture,ref:RefLedger,representation:Representation,add:Add) {
 const events=capture(f,representation);
 const src=source(f,events);
 const adapted=toEventStatsReportEvents(events);
 const prefix=representation;
 const c:Classification=representation==="current"?"current-capture":"legacy-compatible";
 const record:Add=(id,r,file,scope,exp,act)=>add(`${prefix}.${id}`,r,file,scope,exp,act,c);
 const full=buildMatchReport({events:adapted,homeTeam:f.homeTeam,awayTeam:f.awayTeam});
 for(const scope of ["FULL","1H","2H"] as const){
  const report=scope==="FULL"?full:buildMatchReport({events:adapted,homeTeam:f.homeTeam,awayTeam:f.awayTeam,scope});
  const truth=ref[scope==="FULL"?"FULL":scope==="1H"?"H1":"H2"];
  const scoped=events.filter(e=>scope==="FULL"||e.period===scope);
  const period=scope==="1H"?"HT":"FT";
  const snap=buildSnapshotDashboardModel(report,period);
  const dash=scope==="2H"?null:buildHtFtDashboardView(src,period);
  const quick=buildQuickReviewMatchOverview(report.events,f.homeTeam,f.awayTeam);
  const share=buildShareCardBreakdown(report);
  const brief=viewCoachingBriefStats(report);
  record("brief.turnovers","SAME_METRIC",summaryPath,scope,[truth.FOR.turnoversWon,truth.FOR.turnoversLost],[brief.turnoversWon,brief.turnoversLost]);
  record("brief.restartShare","SAME_METRIC",summaryPath,scope,[truth.FOR.restartsWon,truth.FOR.restartsLost],[brief.kickoutsWon,brief.kickoutsLost]);
  record("brief.scoreCount","SCORING",summaryPath,scope,truth.FOR.scoresCount,brief.scores);
  if(scope!=="2H"){
    const metrics:MatchTargetMetric[]=["kickoutWinRate","turnoversWon","turnoversLost","scores"];
    const targets={targets:metrics.map(metric=>({metric,targetValue:1,direction:"atLeast" as const,enabled:true}))};
    const values=Object.fromEntries(computeTargetResults(targets,adapted,scope,"gaelic").map(x=>[x.metric,x.actual]));
    const t=truth.FOR;
    const den=t.restartShare.den;
    record("targets.restartShare","SAME_METRIC","src/stats/matchTargets.ts",scope,den?Math.round((t.restartsWon/den)*100):null,values.kickoutWinRate);
    // Targets intentionally gate on raw FOR-recorded rows; test populated scopes only,
    // where it claims to provide the same metric. No-data semantics are separate.
    if(scoped.some(e=>e.teamSide==="FOR")){
      record("targets.turnovers","SAME_METRIC","src/stats/matchTargets.ts",scope,[t.turnoversWon,t.turnoversLost],[values.turnoversWon,values.turnoversLost]);
      record("targets.scoreCount","SCORING","src/stats/matchTargets.ts",scope,t.scoresCount,values.scores);
    }
  }
  for(const side of sides){
    const t=truth[side], b=buildTeamSummaryBlock(report,side);
    const context=`${scope}/${side}`;
    const panel=side==="FOR"?snap.us:snap.them, d=dash?(side==="FOR"?dash.home:dash.away):null;
    const counts=computeProTaggerCounts(scoped,side);
    const rt=side==="FOR"?report.restartTeams.for:report.restartTeams.opp;
    const to=[t.turnoversWon,t.turnoversLost];
    const ko=[t.restartsWon,t.restartsLost];
    const retention=[t.ownRestarts.retained,t.ownRestarts.taken];
    const score=scoreboard(t.score);
    record("canonical.turnoverShare","SAME_METRIC","src/stats/reporting/turnoverMetrics.ts",context,ratio(t.turnoverShare),ratio(viewTurnoverShareForTeam(report,side)));
    record("canonical.restartShare","SAME_METRIC","src/stats/restarts/restartMetrics.ts",context,ratio(t.restartShare),ratio(viewRestartShareForTeam(report,side)));
    record("canonical.ownRetention","SAME_METRIC","src/stats/reporting/restartTeamMetrics.ts",context,retention,[rt.ownRestartsRetained,rt.ownRestartsTaken]);
    if(side==="FOR")record("canonical.retentionDictionary","SAME_METRIC","src/stats/restarts/restartMetrics.ts",context,retention,ratio(report.restarts.ownKickoutRetention.full));
    record("summary.turnovers","SAME_METRIC",summaryPath,context,to,[b.toWon,b.toLost]);
    const sc=side==="FOR"?share.HOME:share.AWAY;
    record("shareCard.turnovers","SAME_METRIC",summaryPath,context,to,[sc.toWon,sc.toLost]);
    record("shareCard.restartShare","SAME_METRIC",summaryPath,context,ko,[sc.kickWon,sc.kickLost]);
    record("shareCard.restartShareLabel","SAME_METRIC",summaryPath,context,percentText(t.restartsWon,t.restartShare.den),sc.kickWinPct);
    record("shareCard.scoreCount","SCORING",summaryPath,context,[t.scoresCount,t.score.goals,t.pointScores,t.twoPointScores],[sc.scores,sc.goals,sc.points,sc.twoPt]);
    record("summary.restartShare","SAME_METRIC",summaryPath,context,ko,[b.restartShareWon,b.restartShareConceded]);
    record("summary.ownRetention","SAME_METRIC",summaryPath,context,retention,[b.ownRestartsRetained,b.ownRestartsRetained+b.ownRestartsLost]);
    record("live.turnovers","SAME_METRIC",livePath,context,t.turnoversWon,counts.turnoverWon);
    record("live.restartShare","SAME_METRIC",livePath,context,t.restartsWon,counts.kickoutWon);
    record("snapshot.turnovers","SAME_METRIC","src/stats/reporting/snapshotDashboardModel.ts",context,to,[panel.turnovers.won,panel.turnovers.lost]);
    record("snapshot.ownRetention","SAME_METRIC","src/stats/reporting/snapshotDashboardModel.ts",context,retention,[panel.ownKickouts.retained,panel.ownKickouts.total]);
    record("quick.turnovers","SAME_METRIC",quickPath,context,t.turnoversWon,side==="FOR"?quick.turnovers.won.count:quick.turnovers.lost.count);
    record("quick.restartShare","SAME_METRIC",quickPath,context,t.restartsWon,side==="FOR"?quick.restarts.won.count:quick.restarts.lost.count);
    const q=side==="FOR"?quick.restarts.ours:quick.restarts.theirs;
    record("quick.ownRetention","SAME_METRIC",quickPath,context,retention,[q.retained,q.total]);
    if(d){
      record("dashboard.turnovers","SAME_METRIC",dashboardPath,context,String(t.turnoversWon),d.turnoversWon.value);
      record("dashboard.retentionLabel","SAME_METRIC",dashboardPath,context,percentText(...retention as [number,number]),d.restarts.value);
      const map=buildTurnoverMapView(src,side,period);
      record("turnoverMap.totals","SAME_METRIC",mapPath,context,to,[map.totals.won,map.totals.lost]);
      for(const win of [true,false]){
        const rows=win?map.methods.won:map.methods.lost;
        const methods=win?t.turnoverMethodsWon:t.turnoverMethodsLost;
        const expected=[...mapMethods.map(m=>methods[m]),0];
        record("turnoverMap.methods","BUCKETS",mapPath,context+(win?"/won":"/lost"),expected,rows.map(r=>r.count));
        record("turnoverMap.partition","BUCKETS",mapPath,context+(win?"/won":"/lost"),win?t.turnoversWon:t.turnoversLost,sum(rows.map(r=>r.count)));
      }
    }
    const half=scope==="1H"?"1H":scope==="2H"?"2H":null;
    if(half){
      const k=buildKickoutMapView(src,side,half);
      record("kickoutMap.ownRetention","SAME_METRIC",kickoutMapPath,context,retention,[k.totals.retained,k.totals.total]);
      if(k.thirds)record("kickoutMap.thirds","BUCKETS",kickoutMapPath,context,k.totals.total,sum(k.thirds.map(r=>r.fraction.total)));
    }
    const sections=buildSummarySections(b);
    const pdfRows=Object.fromEntries(sections.flatMap(sec=>sec.rows.map(r=>[r.label,r.value])));
    record("pdfSummary.turnovers","SAME_METRIC",pdfPath,context,to,[Number(pdfRows["T/O Won"]),Number(pdfRows["T/O Lost"])]);
    record("pdfSummary.restartShare","SAME_METRIC",pdfPath,context,ko,[Number(pdfRows["Restart Share Won"]),Number(pdfRows["Restart Share Conceded"])]);
    record("pdfSummary.restartShareLabel","SAME_METRIC",pdfPath,context,percentText(t.restartsWon,t.restartShare.den),pdfRows["Restart Share"]);
    record("ledger.score","SCORING","src/stats/ledger/scoreLedger.ts",context,score,scoreboard(side==="FOR"?report.ledger.forScore:report.ledger.oppScore));
    record("live.score","SCORING","src/pro-tagger/pro-tagger-score.ts",context,score,scoreboard(computeScoreSide(scoped,side)));
    record("live.scoreKinds","SCORING",livePath,context,[t.score.goals,t.pointScores,t.twoPointScores],[counts.goals,counts.points,counts.twoPointers]);
    record("snapshot.score","SCORING","src/stats/reporting/snapshotDashboardModel.ts",context,score,scoreboard(panel.score));
    record("quick.score","SCORING",quickPath,context,score,scoreboard(side==="FOR"?quick.score.home:quick.score.away));
    record("pdfSummary.score","SCORING",pdfPath,context,[...score,t.twoPointScores],[Number(pdfRows.Goals),Number(pdfRows.Points),Number(pdfRows["Total Score"]),Number(pdfRows["2-Pointers"])]);
    record("ledger.partition","BUCKETS","src/stats/ledger/scoreLedger.ts",context,[t.scoresCount,t.score.total],[
      sum(report.ledger.rows.map(r=>(side==="FOR"?r.us:r.them).scores)),
      sum(report.ledger.rows.map(r=>(side==="FOR"?r.us:r.them).value))
    ]);
    if(d)record("dashboard.score","SCORING",dashboardPath,context,score,scoreboard(d.score));
  }
  if(scope!=="2H"){
    const categories=outcomeFamilyCounts(src,period);
    for(const family of ["kickouts","turnovers","frees"] as const){
      const v=categories[family];
      record("outcomes.partition","BUCKETS",outcomesPath,scope+"/"+family,v.origins,sum(Object.values(v.counts)));
    }
    for(const family of ["kickouts","turnovers"] as const){
      const g=buildOutcomeGraphicView(src,family,period);
      const expected=family==="kickouts"?[truth.FOR.restartsWon,truth.OPP.restartsWon]:[truth.FOR.turnoversWon,truth.OPP.turnoversWon];
      const hero=g.panels.find(p=>p.kind==="stat");
      record("outcomes."+family,"SAME_METRIC",outcomesPath,scope,expected,hero?.kind==="stat"?[Number(hero.home.value),Number(hero.away.value)]:g.empty&&sum(expected)===0?[0,0]:null);
    }
    const scoreGraphic=buildOutcomeGraphicView(src,"scores",period);
    const headline=scoreGraphic.panels[0];
    record("scoreGraphic.points","SCORING",outcomesPath,scope,[truth.FOR.score.total,truth.OPP.score.total],headline?.kind==="stat"&&headline.title==="Scoreboard points"?[Number(headline.home.value),Number(headline.away.value)]:null);
    const scored=scoreGraphic.panels.slice(1).filter(p=>p.kind==="stat");
    // Score counts must be labelled score(s); their scoreboard value may legitimately be labelled points.
    record("scoreGraphic.countLabels","SCORING",outcomesPath,scope,true,scored.every(p=>/^\d+ scores? ·/.test(p.home.detail)&&/^\d+ scores? ·/.test(p.away.detail)));
  }
  // Instrument actual PDF page text. No private function copied into the test.
  const terr=readTexts(makeTurnoverTerritoryPage(report.events,"gaelic",f.homeTeam,f.awayTeam,1,1,f.attackDirection==="right"?"RIGHT":"LEFT"));
  const territory=terr.find(t=>/^Won \d+ · Lost \d+ \(/.test(t))?.match(/^Won (\d+) · Lost (\d+) /);
  record("territory.turnovers","SAME_METRIC",pdfPath,scope,[truth.FOR.turnoversWon,truth.FOR.turnoversLost],territory?[Number(territory[1]),Number(territory[2])]:terr.includes("No turnovers recorded")?[0,0]:null);
 }
 const direction=f.attackDirection==="right"?"RIGHT":"LEFT";
 // Actual Full Review how-won method panel and damage section.
 const tv=readTexts(makeTurnoverVisualPage(full.events,"gaelic",full,f.homeTeam,f.awayTeam,1,1,null,direction));
 const t=ref.FULL.FOR, m=t.turnoverMethodsWon;
 const expectedMethods=[m.Tackle,m.Interception,0,m["HP Error"]+m["KP Error"],m.Overcarried,0,0,0];
 const actualMethods=methodLabels.map(label=>Number(valueAfter(tv,label)));
 record("pdf.howWon.methods","BUCKETS",pdfPath,"FULL/FOR",expectedMethods,actualMethods);
 record("pdf.howWon.partition","BUCKETS",pdfPath,"FULL/FOR",t.turnoversWon,sum(actualMethods));
 const frac=ref.FULL.chains.FOR.turnoverLostToScoreAgainst;
 record("pdf.damageConceded","SAME_METRIC",pdfPath,"FULL/FOR",frac.den?`${frac.num} (${frac.pct}%)`:String(frac.num),valueAfter(tv,"Lost → Score against (origin)"));
 const ko=readTexts(makeRestartVisualPage(full.events,"gaelic",full,f.homeTeam,f.awayTeam,1,1,null,direction));
 const own=t.ownRestartMethods;
 const koMethods=["Clean Won","Break Won","Foul Won"].map(label=>Number(valueAfter(ko,label)));
 record("pdf.kickoutHowWon.methods","BUCKETS",pdfPath,"FULL/FOR",[own.retainedClean,own.retainedBreak,own.retainedFoul],koMethods);
 record("pdf.kickoutHowWon.partition","BUCKETS",pdfPath,"FULL/FOR",t.ownRestarts.retained,sum(koMethods));
 const chainText=readTexts(makeChainSummaryPage(full,f.homeTeam,f.awayTeam,1,1));
 record("pdf.runCountLabels","SCORING",pdfPath,"FULL",[
   scoreCountLabel(full.chain.scoringRuns.maxConsecutiveFor),scoreCountLabel(full.chain.scoringRuns.maxConsecutiveOpp)
 ],[valueAfter(chainText,"Longest run (For)"),valueAfter(chainText,"Longest run (Opp)")]);
 for(const half of [1,2] as const){
   const segments=buildQuickReviewSegmentBreakdown(adapted,f.homeTeam,f.awayTeam,direction,half);
   for(const side of sides){
     const rows=segments.segments.map(s=>side==="FOR"?s.home:s.away);
     const t=ref[half===1?"H1":"H2"][side];
     record("segments.turnovers","SAME_METRIC",segmentPath,`${half}H/${side}`,[t.turnoversWon,t.turnoversLost],[sum(rows.map(r=>r.turnoversWon)),sum(rows.map(r=>r.turnoversLost))]);
     record("segments.retention","SAME_METRIC",segmentPath,`${half}H/${side}`,[t.ownRestarts.retained,t.ownRestarts.taken],[sum(rows.map(r=>r.ownKORetained.retained)),sum(rows.map(r=>r.ownKORetained.taken))]);
     record("segments.score","SCORING",segmentPath,`${half}H/${side}`,scoreboard(t.score),[sum(rows.map(r=>r.score.goals)),sum(rows.map(r=>r.score.points)),sum(rows.map(r=>r.score.total))]);
     for(const [i,r] of rows.entries())record("segments.territoryBuckets","BUCKETS",segmentPath,`${half}H/${side}/${i}`,[r.turnoversWon,r.turnoversLost],[r.turnoversWonHalf.ownHalf+r.turnoversWonHalf.oppositionHalf,r.turnoversLostHalf.ownHalf+r.turnoversLostHalf.oppositionHalf]);
   }
 }
 return {full,events,src};
}

export function evaluate(input:MatchCaseInput,plant?:Plant):Check[]{
 const checks:Check[]=[];
 const add:Add=(id,rule,source,scope,expected,observed,classification="current-capture")=>{
   const actual=plant?plant({id,actual:observed}):observed;
   checks.push({id,rule,source,scope,classification,expected,actual,pass:isDeepStrictEqual(expected,actual)});
 };
 const f=fixtureOf(input);
 // Guardian's existing independent oracle consumes synthetic tap facts, never production output.
 const ref=referenceFor(f,"current");
 const a=evaluateRepresentation(f,ref,"current",add);
 for(const lane of ["legacy-v2","legacy-v2-noowner"] as const) evaluateRepresentation(f,referenceFor(f,lane),lane,add);
 // Stage 1's hypothetical shape: kept as a robustness observation, never a defect.
 const hypothetical=capture(f,"hypothetical");
 for(const side of sides) add("hypothetical.live.turnovers","SAME_METRIC",livePath,"FULL/"+side,
   ref.FULL[side].turnoversWon,computeProTaggerCounts(hypothetical,side).turnoverWon,"robustness");
 // Encoding invariance: the same facts stored the old way give the same team summary.
 const era=eraFixture(f,"legacy-v2");
 const summaries=(events:ReturnType<typeof capture>)=>{const r=buildMatchReport({events:toEventStatsReportEvents(events),homeTeam:f.homeTeam,awayTeam:f.awayTeam});return sides.map(s=>buildTeamSummaryBlock(r,s));};
 add("legacy-v2.encodingInvariance.teamSummary","SAME_METRIC",summaryPath,"FULL",summaries(capture(era)),summaries(capture(f,"legacy-v2")),"legacy-compatible");
 const mf=mirrorFixture(f);
 const me=capture(mf);
 const msrc=source(mf,me);
 const mr=buildMatchReport({events:toEventStatsReportEvents(me),homeTeam:mf.homeTeam,awayTeam:mf.awayTeam});
 for(const [p,scope] of [["HT","1H"],["FT","FULL"]] as const){
   const d=buildHtFtDashboardView(a.src,p), md=buildHtFtDashboardView(msrc,p);
   // Ignore presentation-only colour, name and layout; every numeric/display stat should mirror.
   const metrics=(t:typeof d.home)=>({score:t.score,shooting:t.shooting,restarts:t.restarts,turnovers:t.turnoversWon});
   add("mirror.dashboard","MIRROR",dashboardPath,scope,[metrics(d.home),metrics(d.away)],[metrics(md.away),metrics(md.home)]);
   for(const side of sides){
     const mirrorSide=side==="FOR"?"OPP":"FOR";
     const t=buildTurnoverMapView(a.src,side,p), mt=buildTurnoverMapView(msrc,mirrorSide,p);
     add("mirror.turnoverMap","MIRROR",mapPath,scope+"/"+side,{totals:t.totals,methods:t.methods,markers:t.markers.map(m=>[m.outcome,m.method,m.point])},{totals:mt.totals,methods:mt.methods,markers:mt.markers.map(m=>[m.outcome,m.method,m.point])});
   }
 }
 const b=buildTeamSummaryBlock(a.full,"FOR"), o=buildTeamSummaryBlock(a.full,"OPP");
 add("mirror.teamSummary","MIRROR",summaryPath,"FULL",[b,o],[buildTeamSummaryBlock(mr,"OPP"),buildTeamSummaryBlock(mr,"FOR")]);
 const count=[ref.FULL.FOR.restartsWon,ref.FULL.OPP.restartsWon];
 const original=splitPercentages(count),reversed=splitPercentages([...count].reverse());
 // Strict requested symmetry exposed separately: the approved existing rounding contract is order-dependent.
 add("mirror.roundedShare","MIRROR","src/stats/reporting/splitPercentages.ts","FULL",original,reversed?[...reversed].reverse():null,"contract-conflict");
 if(original)add("buckets.roundedShare","BUCKETS","src/stats/reporting/splitPercentages.ts","FULL",100,sum(original));
 // Missing turnover records: remove only the away-benefiting turnover facts, not all FOR stored rows.
 if(ref.FULL.OPP.turnoversWon>0){
   const lostIds=new Set(f.steps.filter(s=>s.ev.family==="TURNOVER"&&s.ev.row==="OPP").map(s=>s.ev.id));
   const incomplete=a.events.filter(e=>!lostIds.has(e.id));
   const dash=buildHtFtDashboardView(source(f,incomplete),"FT");
   add("unknown.turnovers","UNKNOWN",dashboardPath,"FULL/OPP","not recorded",/not recorded/i.test(dash.away.turnoversWon.detail)?"not recorded":dash.away.turnoversWon.value,"schema-limitation");
   const outcome=buildOutcomeGraphicView(source(f,incomplete),"turnovers","FT");
   const panel=outcome.panels.find(p=>p.kind==="stat");
   if(panel?.kind==="stat")add("unknown.turnoverOutcome","UNKNOWN",outcomesPath,"FULL/OPP","not recorded",/not recorded/i.test(panel.away.detail)?"not recorded":panel.away.value,"schema-limitation");
   const quick=buildQuickReviewMatchOverview(toEventStatsReportEvents(incomplete),f.homeTeam,f.awayTeam);
   add("unknown.quickTurnover","UNKNOWN","src/pro-tagger/QuickReviewPage1.tsx","FULL/OPP","not recorded",quick.turnovers.lost.count,"schema-limitation");
 }
 // Representable unknown (old kickout logs omitted the taker): exercise a genuine positive control.
 if(a.events.some(e=>e.kind==="KICKOUT_WON"||e.kind==="KICKOUT_CONCEDED")){
   const unknown=a.events.map(e=>e.kind==="KICKOUT_WON"||e.kind==="KICKOUT_CONCEDED"?{...e,restartOwner:undefined}:e);
   const dash=buildHtFtDashboardView(source(f,unknown),"FT");
   add("unknown.restartOwner","UNKNOWN",dashboardPath,"FULL/FOR",["—","Taker not recorded"],[dash.home.restarts.value,dash.home.restarts.detail]);
 }
 return checks;
}
