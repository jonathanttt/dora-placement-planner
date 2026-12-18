# Dora Placement Planner

**Compute Lab 07 / 09** · [Open demo](https://jonathanttt.github.io/dora-placement-planner/) · [All labs](https://github.com/jonathanttt/compute-lab-integration#lab-directory) · [← 06 Migration](https://github.com/jonathanttt/adaptive-workload-migration) · [08 Mesh-LLM →](https://github.com/jonathanttt/mesh-llm-bridge)

Where can the operators run without exceeding capacity?

### Guided replay

The first scenario tries both jobs on A, exceeds its memory limit, then places the encoder on B. Pinning the encoder to A can make that same problem infeasible. Every final allocation comes from the existing solver.

Choose a scenario above the animation. Pause, jump to a numbered step, or replay the sequence. Detailed controls remain below. With reduced motion enabled, the lesson opens on its result and plays only on request.

[Open the combined Compute Lab](https://jonathanttt.github.io/compute-lab-integration/)

The browser can also export **input.json** for any scenario, including infeasible ones. This is a local download of the simulation settings. Copy it into the project and run `node demo.mjs --input input.json --out new-pinned.yml`. With the default settings, the output matches the browser's `pinned.yml` and can be checked with `dora validate --offline new-pinned.yml`. For a negative test, choose **試試無解情境** before downloading. The planner should exit nonzero with `INFEASIBLE` and leave the output file absent. Dora validates the emitted descriptor, while the planner checks the GPU budgets.

**[Open the interactive demo ↗](https://jonathanttt.github.io/dora-placement-planner/)** · Pick memory limits, pin the encoder, and download a resolved dataflow.

An external placement pass for small Dora graphs. It writes explicit `deploy.machine` values into a copy of the dataflow. It does not modify Dora, start workers or allocate GPU memory. Node.js 22 with no dependencies.

## Reproduce the conflict

Two resident processes share a workflow. The encoder needs 6 GiB on any GPU. The decoder needs 8 GiB and the FP16 label. Worker A has 12 GiB with FP16. B has 8 GiB without that label.

| Approach | Worker A | Worker B | Outcome |
|---|---|---|---|
| First match in A, B order | Encoder + decoder, 14 GiB | Idle | 2 GiB over budget |
| Capacity check with no backtracking | Encoder, 6 GiB | Idle | Decoder has no eligible host |
| Search with rollback | Decoder, 8 GiB | Encoder, 6 GiB | Both fit |

Pinning the encoder to A makes this example infeasible. Giving B the FP16 label restores a solution. Increasing A to 14 GiB also works.

## CLI

```sh
node --test
node demo.mjs
node demo.mjs --example json --out request.json
node demo.mjs --input request.json --out pinned.yml
dora validate --offline pinned.yml
```

The last command requires the [Dora 1.2.0 CLI](https://github.com/dora-rs/dora/releases/tag/v1.2.0). It checks the descriptor and wiring. The demo uses two `path: dynamic` nodes. They require external processes to supply the actual behavior. The example performs no inference.

Both browser exports passed `dora validate --offline` with Dora 1.2.0 on Windows. The default places the encoder on B and decoder on A. Pinning the encoder to A and enabling FP16 on B reverses those placements. The CLI export also passed the same validation.

Without `--out`, stdout contains only the output document. File output uses exclusive creation. Invalid input, exhausted search, no feasible placement and attempts to overwrite a file exit nonzero. Always check the exit code before using output. Use `--out` to protect an existing file from shell redirection.

## Input and search

Use JSON for the request, including its `dataflow` field. The CLI emits a JSON-form YAML descriptor. General YAML parsing, aliases, templates and implicit placement are outside this demo.

* `machines` is an ordered array of unique string IDs, whole nonnegative GiB budgets named `gib`, and string-valued `labels`. One GPU budget per named machine. Subtract other allocations and headroom before planning.
* `needs` maps every unique node ID to its resident memory in whole, nonnegative GiB. The example assumes all nodes are concurrent.
* `dataflow.nodes` contains a flat list of Dora nodes. Each must declare a nonempty `deploy.machine` or nonempty `deploy.labels`. Only the dataflow is exported. Other Dora descriptor fields are preserved and should be checked with the Dora CLI.

Depth-first search in node and inventory order returns the first feasible solution. It rolls back tentative placements before trying another machine. The worst case is exponential. The small-fleet bounds are 64 nodes, 32 machines and 100,000 candidate attempts. A search cutoff reports `LIMIT`, independently of `INFEASIBLE`.

## What the comparison means

Dora v1.2.0 resolves [machine before labels, then unnamed daemon](https://github.com/dora-rs/dora/blob/v1.2.0/binaries/coordinator/src/run/mod.rs#L144-L167). Label matching takes the [first daemon satisfying every required label](https://github.com/dora-rs/dora/blob/v1.2.0/binaries/coordinator/src/state.rs#L218-L227). The baseline simulates that named-machine subset in the example's assumed iteration order. Actual coordinator order can differ. When both a machine and labels are supplied, this planner enforces both as a stricter admission policy.

Reuse the same resolved file for build and start. Recheck budgets immediately before launch. A stale snapshot, a competing job or a machine failure can invalidate a plan. Network cost, leases, warm-up checks, failover and live rescheduling are outside scope.
