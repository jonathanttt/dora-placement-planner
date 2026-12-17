import { example } from "./example.mjs";
import { solve } from "./planner.mjs";
import { createPlacementWalk } from "./walk.mjs";

const lab = document.querySelector("#lab");
lab.innerHTML = `
<style>
.dp-hosts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dp-host{padding:14px;background:var(--soft);border-radius:12px;min-width:0}
.dp-host small{display:block;margin-top:6px}
.dp-meter{display:flex;height:16px;background:#dbe5e8;position:relative;border-radius:4px;margin:12px 0}
.dp-meter span{display:block}
.dp-meter i{position:absolute;height:26px;top:-5px;border-right:2px solid var(--ink)}
#dp-json{font:13px/1.5 ui-monospace,monospace;overflow:auto;background:var(--soft);padding:14px;border-radius:9px;max-height:300px}
#dp-status{font-size:26px;font-weight:700}
.dp-cap{color:var(--orange)}
#dp-output{min-width:0;grid-template-columns:minmax(0,1fr)}
#dp-output details{min-width:0}
#dp-output summary{cursor:pointer;color:var(--accent);font-weight:600}
@media(max-width:480px){.dp-hosts{grid-template-columns:1fr}.dp-host{padding:11px}}
</style>
<div class="workspace">
  <div class="stack">
    <section class="panel stack">
      <div class="row"><div><div class="eyebrow">DORA　/　GPU 部署</div><h2 id="dp-status" aria-live="polite"></h2></div>
        <div class="muted"><b style="color:var(--blue)">■</b> encoder 6 GiB　<b style="color:var(--accent)">■</b> decoder 8 GiB</div></div>
      <p class="muted">encoder 先執行，輸出 embedding 給需要 FP16 的 decoder。兩個程序都會常駐 GPU。直線是可用上限，每條色帶全長代表 16 GiB。</p>
      <div class="row"><h3>逐一選第一台符合的機器</h3><small>假設順序 A → B</small></div>
      <div class="dp-hosts" id="dp-first"></div>
      <div class="row"><h3>整張流程圖一起選</h3><small id="dp-steps"></small></div>
      <div id="dp-next" class="dp-hosts"></div>
      <p class="tip" id="dp-why"></p>
    </section>
    <section id="dp-output" class="stack panel">
      <div class="row"><h3>Dora dataflow</h3><button class="primary" id="dp-download">下載 pinned.yml</button></div>
      <div class="row">
        <button id="dp-input" type="button">下載實驗條件 input.json</button>
        <a href="https://jonathanttt.github.io/compute-lab-integration/">八項實驗整合版 ↗</a>
      </div>
      <small>無解時也能匯出輸入條件。在專案目錄執行 <code style="overflow-wrap:anywhere">node demo.mjs --input input.json --out new-pinned.yml</code> 重現結果。無解就不輸出部署檔。</small>
      <div class="muted">以 JSON 格式輸出 YAML 相容檔。兩個 dynamic 節點需自行接上外部程序。</div>
      <details open><summary>查看 deploy.machine</summary><pre id="dp-json"></pre></details>
    </section>
  </div>
  <aside class="stack panel">
    <h2>資源限制</h2>
    <label>worker-a 可用顯存　<output id="dp-a-val"></output>
      <input id="dp-a" type="range" min="0" max="16" value="12"></label>
    <label>worker-b 可用顯存　<output id="dp-b-val"></output>
      <input id="dp-b" type="range" min="0" max="16" value="8"></label>
    <label>encoder 指定機器
      <select id="dp-pin"><option value="">自動分配</option><option value="worker-a">worker-a</option><option value="worker-b">worker-b</option></select>
    </label>
    <label><input id="dp-feature" type="checkbox">worker-b 也支援 FP16</label>
    <button id="dp-break">試試無解情境</button>
    <button id="dp-reset">還原預設條件</button>
    <p class="muted">worker-a 固定支援 FP16。把 encoder 指定給 A，再切換 B 的 FP16 能力，觀察是否還能部署。</p>
    <p class="muted">此工具只產生部署設定。它不會連線、啟動 Dora 或實際預留顯存。</p>
  </aside>
</div>`;
const el = id => lab.querySelector("#dp-" + id);
function hosts(rows, needs) {
  return rows.map(({id,used,capacity,nodes}) => `
    <div class="dp-host"><div class="row"><strong>${id}</strong>
    <span class="${used > capacity ? "dp-cap" : ""}">${used} / ${capacity} GiB</span></div>
    <div class="dp-meter" aria-hidden="true">
    ${nodes.map(n=>`<span style="width:${needs[n] / 16 * 100}%;background:var(--${n==="encoder"?"blue":"accent"})"></span>`).join("")}
    <i style="left:calc(${capacity / 16 * 100}% - 1px)"></i></div>
    <small>${nodes.join(" + ") || "待命"} · ${used > capacity ? "超出 " + (used - capacity) : "剩餘 " + (capacity - used)} GiB</small></div>`).join("");
}

let yaml = "";
let request = "";
const explain = createPlacementWalk(({a,b,pin,feature}) => {
  el("a").value = a;
  el("b").value = b;
  el("pin").value = pin;
  el("feature").checked = feature;
  render();
});
function render() {
  const config = {a: el("a").valueAsNumber,b: el("b").valueAsNumber,
    pin: el("pin").value, feature: el("feature").checked};
  const input = example(config);
  request = JSON.stringify(input,null,2)+"\n";
  const p = solve(input);
  for (const id of ["a","b"]) el(id+"-val").textContent = config[id]+" GiB";
  el("status").textContent = p.assignment ? "可部署" : "沒有可行配置";
  el("status").style.color = p.assignment ? "var(--accent)" : "var(--orange)";
  el("steps").textContent = "檢查 " + p.attempts + " 次 · 回溯 " + p.backtracks + " 次";
  el("first").innerHTML = hosts(p.baseline,input.needs);
  el("next").innerHTML = p.assignment ? hosts(p.assignment,input.needs) : "";
  if (p.assignment) {
    const [e,d] = p.descriptor.nodes.map(n=>n.deploy.machine);
    el("why").textContent = (p.backtracks ? "第一次安排讓 decoder 無處可放，回溯後找到可行解。" : "") +
      "encoder 分配到 "+e+"，decoder 分配到 "+d+"。";
  } else {
    el("why").textContent = config.a+config.b < 14 ? "兩台加起來不到 14 GiB。先增加可用顯存。" :
      !config.feature && config.a < 8 ? "只有 A 支援 FP16，卻放不下 8 GiB 的 decoder。" :
      "找不到同時符合顯存、FP16 和指定機器的完整配置。試著取消指定、增加單機容量或讓 B 支援 FP16。";
  }
  yaml = p.descriptor ? JSON.stringify(p.descriptor,null,2)+"\n" : "";
  el("json").textContent = yaml || "無完整部署表，已停用下載。";
  el("download").disabled = !yaml;
  explain(config,input,p);
}
lab.addEventListener("input",render);
function preset(pin) {
  el("pin").value = pin;
  el("a").value = 12;
  el("b").value = 8;
  el("feature").checked = false;
  render();
}
el("break").onclick = () => preset("worker-a");
el("reset").onclick = () => preset("");
function download(text, filename, type) {
  if (!text) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], {type}));
  link.download = filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
el("download").onclick = () => download(yaml, "pinned.yml", "application/yaml");
el("input").onclick = () => download(request, "input.json", "application/json");
render();
