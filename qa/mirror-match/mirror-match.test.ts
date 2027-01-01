import { afterAll, beforeAll, expect, it } from "vitest";
import * as fc from "fast-check";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fixtureOf, matchArb, type MatchCaseInput } from "./generator";
import { capture } from "./capture";
import { installCanvas } from "./canvas";
import { evaluate, type Check, type Plant, type Rule } from "./properties";
import { vi } from "vitest";

const seed=Number(process.env.MM_SEED??20270101);
const runs=Number(process.env.MM_RUNS??1000);
const out=resolve(process.env.MM_OUT??"out");
const replayId=process.env.MM_REPLAY_ID;
const replayPath=process.env.MM_REPLAY_PATH;
const rules:Rule[]=["SAME_METRIC","MIRROR","BUCKETS","SCORING","UNKNOWN"];
if(!Number.isSafeInteger(seed)||!Number.isInteger(runs)||runs<1||runs>100000)throw Error("Invalid MM_SEED or MM_RUNS");
if(Boolean(replayId)!==Boolean(replayPath))throw Error("Provide both MM_REPLAY_ID and MM_REPLAY_PATH");

let plants: {rule:Rule;id:string;detected:boolean;expected:unknown;actual:unknown}[]=[];
const stamp=()=>execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const save=(name:string,data:unknown)=>writeFileSync(resolve(out,name),JSON.stringify(data,null,2)+"\n");
const withScore={retain:true,restartMethod:"Clean" as const,turnovers:["Tackle" as const],finish:"GOAL" as const,lateral:50};
const control:MatchCaseInput={attackDirection:"right",firstOwner:"FOR",secondOwner:"OPP",first:[withScore],second:[withScore]};
beforeAll(()=>installCanvas());
afterAll(()=>vi.unstubAllGlobals());

it("all five rules catch a deliberate test-copy mutation, with unmutated positive controls",()=>{
 const definitions:{rule:Rule;id:string;damage:(actual:unknown)=>unknown}[]=[
   {rule:"SAME_METRIC",id:"current.live.turnovers",damage:v=>Number(v)+1},
   {rule:"MIRROR",id:"mirror.dashboard",damage:v=>{const x=structuredClone(v) as {turnovers:{value:string}}[];x[0].turnovers.value=String(Number(x[0].turnovers.value)+1);return x;}},
   {rule:"BUCKETS",id:"current.pdf.howWon.partition",damage:v=>Number(v)+1},
   {rule:"SCORING",id:"current.ledger.score",damage:v=>{const x=structuredClone(v) as number[];x[2]+=1;return x;}},
   {rule:"UNKNOWN",id:"unknown.restartOwner",damage:()=>["0","0 retained"]}
 ];
 const normal=evaluate(control);
 plants=definitions.map(d=>{
   const base=normal.filter(c=>c.id===d.id);
   expect(base.length,d.id).toBeGreaterThan(0);
   expect(base.every(c=>c.pass),d.id+" control").toBe(true);
   const plant:Plant=({id,actual})=>id===d.id?d.damage(actual):actual;
   const bad=evaluate(control,plant).find(c=>c.id===d.id&&!c.pass);
   expect(bad,d.id+" mutation").toBeDefined();
   expect(bad!.rule).toBe(d.rule);
   return {rule:d.rule,id:d.id,detected:true,expected:bad!.expected,actual:bad!.actual};
 });
 expect(plants).toHaveLength(5);
});

it("discovers, shrinks and reports statistical contradictions without changing production",()=>{
 // Report-only for real findings; infrastructure failures and missing mutation proofs still fail the test.
 expect(plants).toHaveLength(5);
 if(replayId&&replayPath){
   const replay=fc.check(fc.property(matchArb,input=>!evaluate(input).some(c=>c.id===replayId&&!c.pass)),{seed,path:replayPath,numRuns:runs,endOnFailure:true});
   const input=replay.counterexample?.[0];
   if(!input){console.log("Replay did not reproduce a failure");return;}
   const error=evaluate(input).find(c=>c.id===replayId&&!c.pass);
   expect(error,"Replay must fail the requested rule, not throw incidentally").toBeDefined();
   console.log(JSON.stringify({seed,path:replayPath,check:error,fixture:fixtureOf(input)},null,2));
   return;
 }
 // A fresh run owns its output directory. The caller must point MM_OUT to a dedicated scratch directory.
 mkdirSync(out,{recursive:true});
 const findingsDir=resolve(out,"findings");
 rmSync(findingsDir,{recursive:true,force:true});
 mkdirSync(findingsDir,{recursive:true});
 const samples=fc.sample(matchArb,{seed,numRuns:runs});
 const failures=new Map<string,{hits:number;example:Check}>();
 const counts=Object.fromEntries(rules.map(r=>[r,{checks:0,failed:0}])) as Record<Rule,{checks:number;failed:number}>;
 const coverage={current:0,legacy:0,mirror:0,unknownTurnover:0,unknownRestart:0,bilateralTurnovers:0,goal:0,point:0,twoPointer:0,twoPoint45:0};
 for(const input of samples){
   const fixture=fixtureOf(input);
   const all=evaluate(input);
   coverage.current++;coverage.legacy++;coverage.mirror++;
   if(all.some(c=>c.id==="unknown.turnovers"))coverage.unknownTurnover++;
   if(all.some(c=>c.id==="unknown.restartOwner"))coverage.unknownRestart++;
   if(["FOR","OPP"].every(side=>fixture.steps.some(s=>s.ev.family==="TURNOVER"&&s.ev.row===side)))coverage.bilateralTurnovers++;
   if(fixture.steps.some(s=>s.ev.family==="GOAL"))coverage.goal++;
   if(fixture.steps.some(s=>s.ev.family==="POINT"))coverage.point++;
   if(fixture.steps.some(s=>s.ev.family==="TWO_POINT"&&s.ev.tile==="Play"))coverage.twoPointer++;
   if(fixture.steps.some(s=>s.ev.family==="TWO_POINT"&&s.ev.tile==="45"))coverage.twoPoint45++;
   for(const c of all){
     counts[c.rule].checks++;
     if(!c.pass){
       counts[c.rule].failed++;
       const previous=failures.get(c.id);
       if(previous)previous.hits++;else failures.set(c.id,{hits:1,example:c});
     }
   }
 }
 for(const r of rules)expect(counts[r].checks,r).toBeGreaterThan(0);
 if(runs>=100)for(const [k,v] of Object.entries(coverage))expect(v,`coverage ${k}`).toBeGreaterThan(0);
 const findings=[];
 const head=stamp();
 for(const [id,entry] of failures){
   const shrink=fc.check(fc.property(matchArb,input=>!evaluate(input).some(c=>c.id===id&&!c.pass)),{seed,numRuns:runs});
   expect(shrink.failed,`Replay ${id}`).toBe(true);
   const input=shrink.counterexample?.[0];
   expect(input,`Counterexample ${id}`).toBeDefined();
   const c=evaluate(input!).find(c=>c.id===id&&!c.pass);
   expect(c,`Counterexample ${id} must fail on the same assertion, not an exception`).toBeDefined();
   const fixture=fixtureOf(input!);
   const events=capture(fixture,c!.classification==="legacy-compatible"?"legacy-compatible":"current");
   const result={id,commit:head,seed,path:shrink.counterexamplePath,numShrinks:shrink.numShrinks,hits:entry.hits,
     eventCount:events.length,check:c!,input,fixture,events,
     ...(id==="unknown.turnovers"?{observedEvents:events.filter(e=>!fixture.steps.some(s=>s.ev.id===e.id&&s.ev.family==="TURNOVER"&&s.ev.row==="OPP"))}:{}),
     replay:`MM_SEED=${seed} MM_RUNS=${runs} MM_REPLAY_ID=${id} MM_REPLAY_PATH=${shrink.counterexamplePath} npm test`};
   save(`findings/${id}.json`,result);
   findings.push({id,classification:c!.classification,rule:c!.rule,scope:c!.scope,source:c!.source,expected:c!.expected,actual:c!.actual,eventCount:events.length,hits:entry.hits,path:shrink.counterexamplePath,numShrinks:shrink.numShrinks});
 }
 const order={ "current-capture":0,"legacy-compatible":1,"schema-limitation":2,"contract-conflict":3 };
 findings.sort((x,y)=>order[x.classification]-order[y.classification]||y.hits-x.hits||x.id.localeCompare(y.id));
 const report={commit:head,seed,runs,uniqueGeneratedInputs:new Set(samples.map(s=>JSON.stringify(s))).size,coverage,plants,counts,findings};
 save("report.json",report);
 const summary=["# Mirror Match — report only","",`Commit: ${head}`,`Seed: ${seed} · ${runs} generated matches · ${report.uniqueGeneratedInputs} distinct inputs`,
 `Mutation detection: ${plants.filter(p=>p.detected).length}/5`,"",
 "| Rule | Checks | Failing checks |","|---|---:|---:|",...rules.map(r=>`| ${r} | ${counts[r].checks} | ${counts[r].failed} |`),"",
 "## Findings (grouped by assertion, not independent root causes)","",
 ...findings.flatMap((f,i)=>[`### ${i+1}. ${f.id} — ${f.classification}`,`${f.rule} · ${f.scope} · ${f.eventCount} events · ${f.hits} failing checks`,
 `Expected: \`${JSON.stringify(f.expected)}\``,`Actual: \`${JSON.stringify(f.actual)}\``,`Source: \`${f.source}\` · seed/path: \`${seed}/${f.path}\``,""]),
 "No fixes applied. Shrunk examples are local minima within the generator, not proofs of global minimality. Report models and instrumented text only; not visual rendering. Schema and contract findings are not confirmed ordinary capture defects."].join("\n");
 writeFileSync(resolve(out,"summary.md"),summary+"\n");
 console.log(summary);
});
