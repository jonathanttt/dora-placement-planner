import {readFileSync, writeFileSync} from "node:fs";
import {solve} from "./planner.mjs";
import {example} from "./example.mjs";

try {
  const args = process.argv.slice(2);
  const option = flag => {
    const i = args.indexOf(flag);
    if (i < 0) return;
    const [, value] = args.splice(i, 2);
    if (!value || value.startsWith("--")) throw Error("Missing value for " + flag);
    return value;
  };
  const file = option("--input"), output = option("--out"), fixture = option("--example");
  if (args.length || (fixture && file) || (fixture && fixture !== "json"))
    throw Error("Usage: node demo.mjs [--input request.json | --example json] [--out new-file]");
  const input = file ? JSON.parse(readFileSync(file, "utf8")) : example();
  const result = solve(input);
  if (!result.descriptor) throw Error(result.status);
  const text = JSON.stringify(fixture ? input : result.descriptor, null, 2) + "\n";
  if (output) writeFileSync(output, text, {flag: "wx"});
  else process.stdout.write(text);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
