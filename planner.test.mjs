import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {example} from "./example.mjs";
import {solve} from "./planner.mjs";

test("first match overcommits, a feasible solution needs backtracking", () => {
  const input = example(), original = structuredClone(input);
  const p = solve(input);
  assert.deepEqual(p.baseline.map(m => m.used), [14,0]);
  assert.deepEqual(p.assignment.map(m => m.used), [8,6]);
  assert.equal(p.backtracks,1);
  assert.deepEqual(p.descriptor.nodes.map(n => n.deploy.machine), ["worker-b","worker-a"]);
  assert.deepEqual(p.descriptor.nodes[1].inputs, original.dataflow.nodes[1].inputs);
  assert.equal(Object.hasOwn(p.descriptor,"needs"),false);
  assert.deepEqual(input, original);
});

test("an explicit machine wins in the baseline but the planner also enforces labels", () => {
  const input = example();
  input.dataflow.nodes[1].deploy.machine = "worker-b";
  const p = solve(input);
  assert.deepEqual(p.baseline[1].nodes,["decoder"]);
  assert.equal(p.status,"INFEASIBLE");
  assert.equal(p.descriptor,null);
});

test("missing machine never redirects to a label match", () => {
  const p = solve(example({pin:"missing"}));
  assert.deepEqual(p.unmatched,["encoder"]);
  assert.equal(p.descriptor,null);
});

test("exact fit, impossible pack and feature change", () => {
  assert.equal(solve(example({a:8,b:6})).status,"PLACED");
  assert.equal(solve(example({a:8,b:5})).status,"INFEASIBLE");
  assert.equal(solve(example({pin:"worker-a"})).status,"INFEASIBLE");
  assert.equal(solve(example({pin:"worker-a", feature:true})).status,"PLACED");
  assert.equal(solve(example({a:14,b:0})).assignment[0].used,14);
});

test("search budget is distinct from infeasibility", () => {
  const p = solve(example(),1);
  assert.equal(p.status,"LIMIT");
  assert.equal(p.descriptor,null);
});

test("prototype-like IDs are treated as data", () => {
  const input = example();
  input.needs = JSON.parse('{"__proto__":6,"constructor":8}');
  input.dataflow.nodes[0].id = "__proto__";
  input.dataflow.nodes[1].id = "constructor";
  input.dataflow.nodes[1].inputs.embedding = "__proto__/embedding";
  input.machines[0].id = "__proto__";
  const result = solve(input);
  assert.deepEqual(result.assignment.map(m=>m.used),[8,6]);
  assert.equal(result.descriptor.nodes[1].deploy.machine,"__proto__");
  assert.equal(Object.hasOwn(Object.prototype,"machine"),false);
  delete input.needs.constructor;
  input.needs.other = 1;
  assert.throws(()=>solve(input),/Invalid budget/);
});

test("invalid budgets and duplicate IDs are rejected",()=>{
  for (const a of [-1,1.5,NaN,Infinity,"10"]) assert.throws(()=>solve(example({a})));
  const input = example();
  input.machines[0].id = "worker-b";
  assert.throws(()=>solve(input),/distinct/);
});

test("CLI emits only a complete descriptor and leaves existing files intact", t=>{
  const dir = mkdtempSync(join(tmpdir(),"placement-"));
  const src = join(dir,"request.json"), out = join(dir,"pinned.yml");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli = (...args) => spawnSync(process.execPath,
    [fileURLToPath(new URL("./demo.mjs",import.meta.url)),...args],{encoding:"utf8"});
  assert.deepEqual(JSON.parse(cli().stdout),solve(example()).descriptor);
  writeFileSync(src,JSON.stringify(example({pin:"unknown"})));
  const failed = cli("--input",src,"--out",out);
  assert.equal(failed.status,1);
  assert.equal(failed.stdout,"");
  assert.equal(existsSync(out),false);
  writeFileSync(out,"original");
  assert.equal(cli("--input",src,"--out",out).status,1);
  assert.equal(cli("--out",out).status,1);
  assert.equal(readFileSync(out,"utf8"),"original");
});
