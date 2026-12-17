import { teach } from "./teach.mjs";

const presets = [
  ["auto", "先放錯再重排", 12, 8, "", false,
    "A 有 12 GiB，兩個工作加起來需要 14 GiB。B 有 8 GiB，但只能做編碼。先試著都放 A，再看看哪個工作可以挪到 B。"],
  ["pin", "編碼綁定 A", 12, 8, "worker-a", false,
    "規定編碼一定要在 A。兩台一共有 20 GiB，為什麼還會失敗？"],
  ["feature", "讓 B 也能解碼", 12, 8, "worker-a", true,
    "保留編碼綁定 A 的限制，這次讓 B 也支援解碼所需的 FP16 運算。"],
  ["room", "A 擴充到 14 GiB", 14, 8, "", false,
    "只把 A 的顯存從 12 增加到 14 GiB，看看兩個工作能不能留在同一台。"],
  ["small", "兩台各 7 GiB", 7, 7, "", true,
    "兩台都支援 FP16，合計剛好 14 GiB。試試單一工作能否跨兩張卡借顯存。"],
];

const css = `
.dpw{display:grid;gap:13px;min-width:0;font-variant-numeric:tabular-nums}
.dpw-task,.dpw-host,.dpw-key{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.dpw-task{display:grid;grid-template-columns:1fr auto 1fr;text-align:center}
.dpw-task b{font-size:14px;padding:7px 4px;border-radius:9px;background:#94bfff1c;color:#b8d5ff}
.dpw-task b:last-child{background:#61e5c71a;color:#74f2d0}
.dpw-task span{color:#acd2db}
.dpw-host{font-size:13px;margin-bottom:6px}
.dpw-host b{font-size:15px}
.dpw-host span,.dpw-key{color:#c0d9df;font-size:12px}
.dpw-host strong{margin-left:auto}
.dpw-host .dpw-over{color:#ffb781}
.dpw-slots{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:3px}
.dpw-slots i{height:23px;border:1px dashed #62828c;border-radius:3px}
.dpw-slots .dpw-free{background:#406570;border-color:#406570}
.dpw-slots .dpw-encoder{background:#9ec5ff;border-color:#9ec5ff}
.dpw-slots .dpw-decoder{background:#60e2bf;border-color:#60e2bf}
.dpw-slots .dpw-over{background:repeating-linear-gradient(135deg,#ffb780 0 4px,#a35029 4px 7px);border-color:#ffb780}
.dpw-key{justify-content:flex-start;gap:12px}
.dpw-key b{color:#ffb780}
@media(max-width:460px){.dpw-task b{font-size:12px}.dpw-host span{font-size:11px}.dpw-key{gap:6px}}
`;

const letter = id => id === "worker-a" ? "A" : "B";
const owner = (rows, node) => letter(rows.find(r => r.nodes.includes(node)).id);
const clamp = n => Math.max(0, Math.min(1, n));

// Draw exactly the assignments provided by solve(). The first-match comparison
// may exceed capacity, whereas a final assignment is always capacity checked.
function scene(input, before, after, mode) {
  const { machines, needs } = input;
  const location = node => after ? " · " + owner(after, node) : "";
  const html = `<div class="dpw">
    <div class="dpw-task"><b>編碼 ${needs.encoder} GiB${location("encoder")}</b><span>→</span><b>解碼 ${needs.decoder} GiB${location("decoder")}</b></div>
    ${machines.map(m => `<div>
      <div class="dpw-host"><b>主機 ${letter(m.id)}</b><span>${m.labels.fp16 === "yes" ? "支援" : "缺少"} FP16</span><strong></strong></div>
      <div class="dpw-slots" aria-hidden="true">${"<i></i>".repeat(16)}</div>
    </div>`).join("")}
    <div class="dpw-key"><span>每格 1 GiB</span><span>虛線格不可用</span><b>橘色超額</b></div>
  </div>`;
  function tick(root, p) {
    // First fill each task in turn. On replanning, rewind the baseline
    // before showing the new proposal. No GPU memory is actually moved.
    const rewinding = mode === "change" && p < .33;
    const rows = rewinding ? before : after;
    const phase = rewinding ? 1 - p / .33 : mode === "change" ? (p - .33) / .52 :
      mode === "first" ? p / .78 : 1;
    const encoder = Math.round(needs.encoder * clamp(phase * 2));
    const decoder = Math.round(needs.decoder * clamp(phase * 2 - 1));
    const counters = root.querySelectorAll(".dpw-host strong");
    root.querySelectorAll(".dpw-slots").forEach((bar, i) => {
      const capacity = machines[i].gib;
      const available = mode === "scan" ? Math.round(capacity * clamp(p / .62)) : capacity;
      const nodes = rows?.[i].nodes ?? [];
      const blue = nodes.includes("encoder") ? encoder : 0;
      const used = blue + (nodes.includes("decoder") ? decoder : 0);
      const counter = counters[i];
      counter.classList.toggle("dpw-over", used > capacity);
      const text = mode === "scan" ? "可用 " + available + " GiB" :
        used + " / " + capacity + " GiB" + (used > capacity ? " · 超出 " + (used - capacity) : "");
      if (counter.textContent !== text) counter.textContent = text;
      for (let j = 0; j < bar.children.length; j++) {
        const type = j < used ?
          (j >= capacity ? "dpw-over" : j < blue ? "dpw-encoder" : "dpw-decoder") :
          j < available ? "dpw-free" : "";
        if (bar.children[j].className !== type) bar.children[j].className = type;
      }
    });
  }
  return { html, tick };
}

function failure({a,b,pin,feature}) {
  if (a + b < 14) return "兩台合計只有 " + (a+b) + " GiB，連總需求 14 GiB 都放不下。";
  if (pin && (pin === "worker-a" ? a : b) < 6)
    return "指定的 " + letter(pin) + " 連編碼需要的 6 GiB 都放不下。";
  if (Math.max(a,b) < 8) return "解碼必須在同一張卡占用 8 GiB。兩張卡各有 7 GiB，無法拼給一個工作。";
  if (!feature && a < 8) return "只有 A 支援 FP16，但它只有 " + a + " GiB，解碼至少要 8 GiB。";
  if (pin === "worker-a" && !feature) return "A 放完編碼剩 " + (a-6) + " GiB，解碼需要 8 GiB。B 又不支援 FP16，編碼也不能移到 B。";
  if (pin) return "指定位置放下編碼後，A 剩 " + (pin === "worker-a" ? a-6 : a) +
    " GiB，B 剩 " + (pin === "worker-b" ? b-6 : b) + " GiB。解碼找不到能提供 8 GiB 的單張卡。";
  return "較小的卡放不下 6 GiB 的編碼。較大的卡又不到 14 GiB，不能同時容納兩個工作。";
}

export function placementSteps(config, input, plan) {
  const first = plan.baseline, final = plan.assignment;
  const overflow = first.find(r => r.used > r.capacity);
  const initial = "先依功能和指定位置選第一台。編碼選 " + owner(first,"encoder") +
    "，解碼選 " + owner(first,"decoder") + "。";
  const limit = overflow ? letter(overflow.id) + " 要用 " + overflow.used + " GiB，超出 " +
    (overflow.used - overflow.capacity) + " GiB。" : "這個安排沒有超出任何一台的上限。";
  const changed = final && overflow;
  const why = !final ? failure(config) :
    !overflow ? "檢查兩台的剩餘顯存與解碼能力。原本的安排都符合，不必更動。" :
    plan.backtracks ? "編碼先占了 A 的 6 GiB，解碼就無處可放。退回上一步，把編碼改排到 B，讓 A 留給解碼。" :
    owner(final,"encoder") !== owner(first,"encoder") ? "A 連編碼的 6 GiB 都放不下。改用 B 做編碼，再選能放下解碼的主機。" :
    "解碼放不進 A。B 也支援 FP16，且有足夠顯存，改讓 B 做解碼。";
  const result = final ? "編碼交給 " + owner(final,"encoder") + "，解碼交給 " + owner(final,"decoder") +
    "。現在可下載 Dora 的 pinned.yml。這裡只產生配置，沒有啟動程序。" :
    "沒有同時滿足條件的安排，停止輸出部署檔。試著" +
    (config.pin === "worker-a" && !config.feature && config.b >= 8 && config.a >= 6
      ? "按「讓 B 也能解碼」看看差別。" : "按「A 擴充到 14 GiB」比較結果。");
  return [
    { title:"看需求", text:"編碼先處理輸入，解碼再產生文字。兩者都常駐顯存，共需 14 GiB。解碼還需要 FP16 半精度運算。",
      ...scene(input,null,null,"scan"), duration:3600 },
    { title:"試排", text:initial + limit, ...scene(input,null,first,"first"), duration:3400 },
    { title:changed ? "重排" : "核對", text:why, ...scene(input,first,final,changed || !final ? "change" : "hold"), duration:3900 },
    { title:final ? "可部署" : "無解", text:result, ...scene(input,null,final,"hold"), duration:3100 },
  ];
}

export function createPlacementWalk(select) {
  const player = teach({title:"兩個工作要同時留在顯卡上，哪一個該放哪裡？",css});
  const cases = presets.map(([id,label,a,b,pin,feature]) => ({
    id, label, select: () => select({a,b,pin,feature}),
  }));
  return (config,input,plan) => {
    const current = presets.find(([, ,a,b,pin,feature]) =>
      config.a === a && config.b === b && config.pin === pin && config.feature === feature);
    const active = current?.[0] ?? "custom";
    const intro = current?.[6] ?? "A 有 " + config.a + " GiB，B 有 " + config.b + " GiB。" +
      (config.pin ? "編碼綁定 " + letter(config.pin) + "。" : "編碼可自由安排。") +
      (config.feature ? "兩台皆能解碼。" : "僅 A 支援解碼所需的 FP16。");
    const options = current ? cases : [...cases,{id:active,label:"目前設定",select:()=>select(config)}];
    player.show({cases:options, active, intro, steps:placementSteps(config,input,plan)});
  };
}
