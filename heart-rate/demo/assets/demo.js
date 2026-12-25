"use strict";

const samples = window.publicSessions;
const storageKey = "wearable-portfolio-physionet-review-v1";
const reviewObjects = {};
const els = Object.fromEntries([
  "samples","summary","raw-link","chart","overlay","plot","box-toggle","sample-mark","undo",
  "decisions","memo","advisory","marks","no-marks","feedback","export","save-state"
].map(id => [id, document.getElementById(id)]));
const labels = { acc:"ACC 时频", ppg:"PPG 原始波形", raw:"Raw PPG 时频", clean:"滤波后 PPG 时频", pace:"配速" };
const statusValues = ["pending","accepted","flagged"];
const context = els.overlay.getContext("2d");
let current = samples[0];
let boxing = false;
let drag = null;

function getReview() {
  return reviewObjects[current.id];
}

let storageReady = false;
try {
  localStorage.setItem(storageKey + "-probe", "1");
  localStorage.removeItem(storageKey + "-probe");
  storageReady = true;
} catch {
  storageReady = false;
}

let savedRecords = {};
if (storageReady) {
  try {
    savedRecords = JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
  } catch {
    savedRecords = {};
  }
}
for (const row of samples) {
  const saved = savedRecords[row.id];
  reviewObjects[row.id] = {
    status: statusValues.includes(saved?.status) ? saved.status : "pending",
    memo: typeof saved?.memo === "string" ? saved.memo.slice(0,1000) : "",
    marks: Array.isArray(saved?.marks)
      ? saved.marks.filter(mark =>
        mark && labels[mark.panel] && Array.isArray(mark.rect)
        && mark.rect.length === 4 && mark.rect.every(value => typeof value === "number" && value >= 0 && value <= 1)
      ).slice(0,100)
      : []
  };
}

function updateStorage() {
  if (storageReady) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(reviewObjects));
    } catch {
      storageReady = false;
    }
  }
  els["save-state"].textContent = storageReady ? "浏览器本地保存" : "当前会话暂存";
}

function say(message) {
  els.feedback.textContent = message;
}

function makeButton(text) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  return button;
}

for (const row of samples) {
  const button = makeButton(row.label + " · " + row.id);
  button.dataset.id = row.id;
  button.addEventListener("click", () => showRecord(row));
  els.samples.append(button);
}

function showRecord(row) {
  current = row;
  setBoxing(false);
  say("");
  for (const button of els.samples.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.id === row.id));
  }
  const image = "assets/" + row.id + ".png";
  els.chart.src = image;
  els.chart.alt = row.label + "公开样例五联诊断图，含原始 PPG、ACC、滤波后 PPG 与 ECG 参考轨迹。";
  els["raw-link"].href = image;
  const covered = new Intl.NumberFormat("zh-CN", {style:"percent", maximumFractionDigits:1}).format(row.coverage);
  els.summary.textContent = row.id + " · " + row.duration + " s · " + row.windows + " 个窗 · 参考覆盖 " + covered;
  els["sample-mark"].hidden = row.id !== "s3_run";
  els.advisory.hidden = row.warningCount === 0;
  if (row.warningCount) {
    els.advisory.textContent = "参考心率相邻窗出现跳变。建议查看相应位置的原始波形和参考轨迹。";
  }
  els.memo.value = getReview().memo;
  renderDecision();
  renderMarks();
  draw();
}

function renderDecision() {
  for (const button of els.decisions.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.status === getReview().status));
  }
}

function markSpan(mark) {
  const panel = current.panels[mark.panel];
  const [left,,width] = panel.box;
  return [mark.rect[0], mark.rect[0] + mark.rect[2]].map(value => {
    return panel.xlim[0] + (value - left) / width * (panel.xlim[1] - panel.xlim[0]);
  });
}

function renderMarks() {
  const marks = getReview().marks;
  els["no-marks"].hidden = marks.length !== 0;
  els.undo.disabled = marks.length === 0;
  els.marks.replaceChildren();
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const [start,end] = markSpan(mark);
    const item = document.createElement("li");
    item.append(document.createTextNode(labels[mark.panel] + " · " + start.toFixed(1) + "–" + end.toFixed(1) + " s"));
    const remove = makeButton("移除");
    remove.setAttribute("aria-label", "移除标记 " + (i + 1));
    remove.addEventListener("click", () => {
      marks.splice(i,1);
      finishEdit("已移除标记。");
    });
    item.append(remove);
    els.marks.append(item);
  }
}

function finishEdit(message) {
  updateStorage();
  renderMarks();
  draw();
  say(message);
}

function setBoxing(value) {
  boxing = value;
  drag = null;
  els["box-toggle"].setAttribute("aria-pressed", String(value));
  els["box-toggle"].textContent = value ? "退出框选" : "框选片段";
  els.overlay.classList.toggle("active", value);
  els.overlay.hidden = false;
  draw();
}

function resizeOverlay() {
  const bounds = els.plot.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const width = Math.round(els.chart.clientWidth * scale);
  const height = Math.round(els.chart.clientHeight * scale);
  if (bounds.width && width && height) {
    els.overlay.width = width;
    els.overlay.height = height;
    draw();
  }
}

function drawRect(rect, color, dashed) {
  const width = els.overlay.width;
  const height = els.overlay.height;
  const [x,y,w,h] = rect;
  const scale = window.devicePixelRatio || 1;
  context.lineWidth = Math.max(2,2 * scale);
  context.setLineDash(dashed ? [5 * scale, 4 * scale] : []);
  context.strokeStyle = color;
  context.fillStyle = "rgba(239,133,56,.22)";
  context.fillRect(x * width, y * height, w * width, h * height);
  context.strokeRect(x * width, y * height, w * width, h * height);
}

function draw() {
  context.clearRect(0,0,els.overlay.width,els.overlay.height);
  for (const mark of getReview().marks) drawRect(mark.rect, "#f08a36", false);
  if (drag?.rect) drawRect(drag.rect, "#ffbe6a", true);
}

function figurePoint(event) {
  const bounds = els.overlay.getBoundingClientRect();
  return [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height];
}

function panelAt(x,y) {
  for (const [name,panel] of Object.entries(current.panels)) {
    const [left,top,width,height] = panel.box;
    if (name !== "pace" && x >= left && x <= left+width && y >= top && y <= top+height) return name;
  }
}

function dragTo(event) {
  if (!drag || drag.pointer !== event.pointerId) return;
  const [x,y] = figurePoint(event);
  const [left,top,width,height] = current.panels[drag.panel].box;
  const endX = Math.min(left + width, Math.max(left, x));
  const endY = Math.min(top + height, Math.max(top, y));
  drag.rect = [
    Math.min(drag.x,endX),
    Math.min(drag.y,endY),
    Math.abs(drag.x-endX),
    Math.abs(drag.y-endY)
  ];
}

els.overlay.addEventListener("pointerdown", event => {
  if (!boxing || event.button !== 0 || drag) return;
  const [x,y] = figurePoint(event);
  const panel = panelAt(x,y);
  if (!panel) {
    say("请在 ACC 或 PPG 子图内开始拖动。");
    return;
  }
  drag = { pointer:event.pointerId, panel, x, y, rect:null };
  els.overlay.setPointerCapture(event.pointerId);
  event.preventDefault();
});

els.overlay.addEventListener("pointermove", event => {
  dragTo(event);
  if (drag) draw();
});

els.overlay.addEventListener("pointerup", event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  dragTo(event);
  const { panel, rect } = drag;
  drag = null;
  if (rect[2] < 0.004 || rect[3] < 0.004) {
    draw();
    say("请拖动一段距离来框选片段。");
    return;
  }
  if (getReview().marks.length >= 100) {
    draw();
    say("当前样例标记已满，请先移除部分标记。");
    return;
  }
  getReview().marks.push({ panel, rect });
  finishEdit("已记录框选片段。");
});

els.overlay.addEventListener("pointercancel", () => {
  drag = null;
  draw();
});

els["box-toggle"].addEventListener("click", () => {
  setBoxing(!boxing);
  if (boxing) say("框选已启用。");
});

document.addEventListener("keydown", event => {
  if (boxing && event.key === "Escape") {
    setBoxing(false);
    say("已退出框选。");
  }
});

els["sample-mark"].addEventListener("click", () => {
  if (current.id !== "s3_run") return;
  if (getReview().marks.length >= 100) {
    say("当前样例标记已满，请先移除部分标记。");
    return;
  }
  const panel = current.panels.raw;
  const [left,top,width,height] = panel.box;
  const xFor = t => left + (t - panel.xlim[0]) / (panel.xlim[1] - panel.xlim[0]) * width;
  const yFor = bpm => top + (panel.ylim[1] - bpm) / (panel.ylim[1] - panel.ylim[0]) * height;
  getReview().marks.push({panel:"raw",rect:[xFor(150),yFor(136),xFor(158)-xFor(150),yFor(98)-yFor(136)]});
  finishEdit("已标记 150–158 s。观察 154 s 附近运动谱峰与参考心率之间的差异。");
});

els.undo.addEventListener("click", () => {
  getReview().marks.pop();
  finishEdit("已撤销上个标记。");
});

for (const button of els.decisions.querySelectorAll("button")) {
  button.addEventListener("click", () => {
    getReview().status = button.dataset.status;
    renderDecision();
    updateStorage();
    say("已记录筛查判定。");
  });
}

els.memo.addEventListener("input", () => {
  getReview().memo = els.memo.value;
  updateStorage();
});

els.export.addEventListener("click", () => {
  const previous = current;
  const records = samples.map(row => {
    current = row;
    const review = reviewObjects[row.id];
    return {
      id:row.id,
      activity:row.label,
      status:review.status,
      note:review.memo,
      marks:review.marks.map(mark => {
        const [start,end] = markSpan(mark);
        return {panel:mark.panel, start_seconds:Number(start.toFixed(2)), end_seconds:Number(end.toFixed(2)),
          figure_normalized_rect:mark.rect.map(value => Number(value.toFixed(6)))};
      })
    };
  });
  current = previous;
  const payload = JSON.stringify({
    dataset:"PhysioNet Wrist PPG During Exercise v1.0.0",
    source:"https://physionet.org/content/wrist/1.0.0/",
    format_version:1,
    reviews:records
  }, null, 2);
  const url = URL.createObjectURL(new Blob([payload], { type:"application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "physionet-hr-review.json";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  say("已导出三条公开样例的筛查记录。");
});

els.chart.addEventListener("load", resizeOverlay);
if ("ResizeObserver" in window) {
  new ResizeObserver(resizeOverlay).observe(els.plot);
} else {
  window.addEventListener("resize", resizeOverlay);
}
showRecord(current);
updateStorage();
