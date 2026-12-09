import {browserDraft, fixtureReady, runBrowserTask} from "./workflow.mjs";

const $ = (id) => document.getElementById(id);
const modeEl = $("mode"), status = $("app-status"), input = $("user-input"), run = $("run");
const output = $("output"), save = $("download"), erp = $("erp-content");
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
const useAPI = new URLSearchParams(location.search).get("mode") === "api" && loopback.has(location.hostname);
const names = {inventory:"库存分析",lead_time:"运输交期",qa:"资料问答",faq:"资料问答",quote:"报价预览",order_draft:"订单草稿",unknown:"等待补充"};
const fields = {
  sku:"商品编号",warehouse_id:"仓库",on_hand:"在库",reserved:"预留",frozen:"冻结",available:"可用",
  avg_daily_sales:"样例日销量",days_of_supply:"库存覆盖天数",destination:"目的地",minimum_days:"最少天数",
  maximum_days:"最多天数",quantity:"数量",unit_price_usd:"单价（USD）",total_usd:"总额（USD）",currency:"币种",
  draft_id:"草稿编号",id:"资料编号"
};
const missingLabels = {...fields, supported_faq:"资料库可回答的问题"};
const INTL = new Intl.NumberFormat("zh-CN", {maximumFractionDigits: 2});
const money = (v) => new Intl.NumberFormat("zh-CN", {style:"currency", currency:"USD"}).format(v);
let fixtures = null, last = null, drafts = [], ready = false, working = false;

function tag(name, label, cls) {
  const e = document.createElement(name);
  if (label !== undefined && label !== null) e.textContent = String(label);
  if (cls) e.className = cls;
  return e;
}

function notice(msg, isError = false) {
  status.textContent = msg;
  status.parentElement.classList.toggle("error", isError);
}

function setMode(label, isError = false) {
  modeEl.replaceChildren(tag("i"), document.createTextNode(label));
  modeEl.firstElementChild.setAttribute("aria-hidden","true");
  modeEl.classList.toggle("unavailable", isError);
}

function count() {
  $("input-count").textContent = input.value.length + " / 500";
  input.removeAttribute("aria-invalid");
  run.disabled = !ready || working;
}

async function requestJSON(url, init = {}) {
  const res = await fetch(url, {
    cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000),...init
  });
  if (!res.ok) throw new Error("请求失败（" + res.status + "）");
  if (!(res.headers.get("Content-Type") ?? "").includes("json")) throw new Error("服务未返回 JSON");
  return res.json();
}

const api = (path, payload) => requestJSON(new URL("/api/" + path, location.origin),payload === undefined ? {} : {
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)
});

function choose(route, pressed) {
  const sample = fixtures?.examples.find((ex) => ex.route === route);
  if (!sample) return;
  input.value = sample.message;
  for (const b of document.querySelectorAll("[data-sample]")) b.setAttribute("aria-pressed", String(b === pressed));
  count();
  notice("已填入「" + sample.label + "」示例，可编辑后运行。");
  input.focus({preventScroll:true});
}

function renderChoices() {
  const extra = $("quick-links");
  for (const ex of fixtures.examples.filter((x) => ["lead_time","quote"].includes(x.route))) {
    const b = tag("button",ex.label,"quick-task");
    b.type = "button"; b.dataset.sample = ex.route; b.setAttribute("aria-pressed","false");
    extra.append(b);
  }
  for (const button of document.querySelectorAll("[data-sample]")) {
    button.disabled = !ready || !fixtures.examples.some((ex) => ex.route === button.dataset.sample);
    button.addEventListener("click",()=>choose(button.dataset.sample,button));
  }
}

function statePanel(title,text) {
  const box = tag("div",null,"empty");
  box.append(tag("p",title),tag("small",text));
  output.replaceChildren(box);
}

function pretty(v) {
  if (v === null) return "—";
  if (typeof v === "number") return INTL.format(v);
  return typeof v === "string" ? v : "—";
}

function infoList(data) {
  const card = tag("dl",null,"definitions");
  for (const [key,label] of Object.entries(fields)) {
    if (Object.hasOwn(data,key)) card.append(tag("dt",label),tag("dd",pretty(data[key])));
  }
  return card;
}

function displayERP() {
  if (!fixtures) return;
  if (erp.querySelector("select")) return;
  $("erp-summary").textContent = fixtures.products.length + " 种商品 · " + fixtures.warehouses.length + " 个仓库 · 本次草稿";
  erp.replaceChildren();
  const toolbar = tag("div",null,"erp-controls");
  const picker = tag("select");
  picker.id = "erp-warehouse";
  for (const w of fixtures.warehouses) {
    const option = tag("option",w.name); option.value = w.id; picker.append(option);
  }
  const label = tag("label","选择样例仓库");
  label.htmlFor = picker.id;
  toolbar.append(label,picker);
  const grid = tag("div",null,"erp-table-wrap");
  const table = tag("table",null,"erp-table");
  grid.append(table);
  const draftList = tag("ul",null,"evidence");
  draftList.id = "erp-draft-list";
  erp.append(tag("p",useAPI
    ? "合成样例的只读目录。下方只列本页收到的草稿回执，后端演示数据会随服务重启清空。"
    : "合成样例的只读目录。浏览器保存的草稿只留在当前页内，刷新会清空。"),toolbar,grid,tag("h3","本次草稿"),draftList);
  function warehouseTable() {
    const idx = new Map(fixtures.products.map((p) => [p.sku,p]));
    const head = tag("thead"), row = tag("tr");
    for (const col of ["商品","在库","预留","冻结","可用","样例单价（USD）"]) {
      const th = tag("th",col); th.scope = "col"; row.append(th);
    }
    head.append(row);
    const body = tag("tbody");
    for (const inv of fixtures.inventory.filter((x) => x.warehouse_id === picker.value)) {
      const tr = tag("tr");
      const th = tag("th",inv.sku); th.scope = "row"; tr.append(th);
      for (const value of [inv.on_hand,inv.reserved,inv.frozen,Math.max(0,inv.on_hand-inv.reserved-inv.frozen),idx.get(inv.sku)?.unit_price_usd]) {
        tr.append(tag("td",pretty(value)));
      }
      body.append(tr);
    }
    table.replaceChildren(head,body);
  }
  picker.addEventListener("change", warehouseTable);
  warehouseTable();
  renderDraftList();
}

function renderDraftList() {
  const list = $("erp-draft-list");
  if (!list) return;
  list.replaceChildren(...drafts.map((d) => tag("li", d.draft_id + " · " + d.sku + " × " + d.quantity + " · " + money(d.total_usd))));
  if (!drafts.length) list.append(tag("li","尚无草稿。"));
}

async function saveDraft(data, button, result, receipt) {
  button.disabled = true;
  const baseText = button.textContent;
  button.textContent = "正在保存…";
  try {
    const record = useAPI
      ? await api("erp/drafts",{sku:data.sku,quantity:data.quantity})
      : browserDraft(data,fixtures,drafts);
    if (record.status !== "saved_demo_draft" || typeof record.draft_id !== "string" || !Number.isFinite(record.total_usd)
      || record.sku !== data.sku || record.quantity !== data.quantity) throw new Error("草稿回执不完整");
    if (!drafts.some((d) => d.draft_id === record.draft_id)) drafts.push(record);
    if (last === result) last = {...last,draft_receipt:record};
    renderDraftList();
    receipt.textContent = (record.already_exists ? "已有相同草稿：" : "已保存演示草稿：") + record.draft_id
      + (useAPI ? "（本地演示 ERP）" : "（当前浏览器页面）") + "。没有下单。";
    button.textContent = record.already_exists ? "已有草稿" : "草稿已保存";
  } catch (error) {
    receipt.textContent = "未保存草稿：" + error.message + "。可以重试，没有下单。";
    button.disabled = false;
    button.textContent = baseText;
  }
}

function renderResult(result) {
  const {route,answer,evidence,trace,data = {}} = result;
  if (typeof answer !== "string" || !Array.isArray(evidence) || !Array.isArray(trace) || typeof route !== "string") {
    throw new Error("结果格式不完整");
  }
  const header = tag("div",null,"result-heading");
  header.append(tag("span",names[route] ?? route,"result-chip"));
  const missing = Array.isArray(data.missing) && data.missing.length > 0;
  if (missing) header.append(tag("span","待补信息","result-chip warning"));
  else if (data.status === "draft_only") header.append(tag("span","仅预览，未下单","result-chip warning"));
  const resultBody = tag("div",null,"result-body");
  const box = tag("section",null,"result-section");
  box.append(tag("h4","结果"),tag("p",answer,"summary"));
  if (data.missing?.length) {
    box.append(tag("p","请补充：" + data.missing.map((k) => missingLabels[k] ?? k).join("、"),"result-note"));
  }
  const metrics = tag("div",null,"metrics");
  const addMetric = (label,value) => {
    const item = tag("div",null,"metric"); item.append(tag("strong",value),tag("small",label)); metrics.append(item);
  };
  if (route === "inventory" && Object.hasOwn(data,"available")) {
    addMetric("可用库存（台）",pretty(data.available));
    addMetric("日均销量（台）",pretty(data.avg_daily_sales));
    addMetric("覆盖天数",pretty(data.days_of_supply));
  }
  if (route === "lead_time" && Object.hasOwn(data,"minimum_days")) {
    addMetric("样例交期（工作日）",pretty(data.minimum_days)+"–"+pretty(data.maximum_days));
  }
  if (["quote","order_draft"].includes(route) && Number.isFinite(data.total_usd)) {
    addMetric("数量（台）",pretty(data.quantity));
    addMetric("样例总额（USD）",pretty(data.total_usd));
  }
  if (metrics.childElementCount) box.append(metrics);
  const computed = infoList(data);
  if (computed.childElementCount) {
    const detail = tag("details",null,"result-detail"); detail.append(tag("summary","核对数据"),computed); box.append(detail);
  }
  if (route === "order_draft" && data.status === "draft_only") {
    const saveButton = tag("button", useAPI ? "保存到本地演示 ERP" : "保存浏览器草稿","save-button draft-action");
    saveButton.type = "button";
    const receipt = tag("p","仅保存合成示例中提取的商品和数量；不会发送订单。","result-note receipt");
    receipt.setAttribute("role","status");
    saveButton.addEventListener("click", () => saveDraft(data,saveButton,result,receipt));
    box.append(saveButton,receipt);
  }
  resultBody.append(box);
  if (evidence.length) {
    const panel = tag("section",null,"result-section");
    const list = tag("ul",null,"evidence");
    for (const item of evidence) {
      const li = tag("li");
      li.append(tag("strong",item.title),document.createTextNode(" · "+String(item.id)+" "),tag("div",item.detail,"result-note"));
      list.append(li);
    }
    panel.append(tag("h4","证据与口径"),list); resultBody.append(panel);
  }
  if (trace.length) {
    const detail = tag("details",null,"result-detail");
    const list = tag("ol",null,"evidence");
    for (const step of trace) list.append(tag("li",(step.status === "ok" ? "完成 · " : "跳过 · ")+step.step+"： "+step.detail));
    detail.append(tag("summary","查看执行轨迹"),list); resultBody.append(detail);
  }
  output.replaceChildren(header,resultBody);
  last = result;
  save.hidden = false;
}

$("task-form").addEventListener("submit",async (event)=>{
  event.preventDefault();
  if (!ready || working) return;
  const text = input.value.trim();
  if (!text || text.length > 500) {
    input.setAttribute("aria-invalid","true");
    notice("请输入 1–500 字，再运行任务。",true);
    input.focus();
    return;
  }
  working = true;
  count();
  output.setAttribute("aria-busy","true");
  save.hidden = true;
  notice(useAPI ? "正在调用本地演示后端。" : "正在根据合成样例运行。");
  statePanel("正在处理","稍等片刻。");
  try {
    const result = useAPI ? await api("chat",{message:text}) : runBrowserTask(text,fixtures);
    renderResult(result);
    notice(useAPI ? "本地后端已返回结果。" : "浏览器演示任务完成。输入未发送到服务器。");
  } catch(error) {
    last = null;
    statePanel("这次没有得到结果",useAPI ? "请检查本地服务，或重新运行一次。" : "无法处理当前任务，请重试。");
    notice(error.message,true);
  } finally {
    working = false;
    count();
    output.setAttribute("aria-busy","false");
  }
});

input.addEventListener("input",()=>{
  count();
  for (const b of document.querySelectorAll("[data-sample]")) b.setAttribute("aria-pressed","false");
});
save.addEventListener("click",()=>{
  if (!last) return;
  const file = new Blob([JSON.stringify({mode:useAPI ? "local_api" : "browser_demo",...last},null,2)+"\n"],{type:"application/json"});
  const url = URL.createObjectURL(file);
  const a = tag("a");
  a.href = url; a.download = "x900-demo-result.json"; document.body.append(a);
  a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
});

async function startup() {
  try {
    if (useAPI) {
      const health = await api("health");
      if (health.status !== "ok" || health.mode !== "synthetic_demo" || health.schema_version !== 1) throw new Error("API 不是兼容的只读演示环境");
    }
    fixtures = await requestJSON(new URL("./demo-data.json", location.href));
    if (!fixtureReady(fixtures)) throw new Error("样例数据格式不兼容");
    ready = true; count();
    renderChoices(); displayERP();
    setMode(useAPI ? "本地演示后端" : "浏览器演示");
    $("mode-note").textContent = useAPI
      ? "本地后端使用合成样例，不连接生产 ERP。请勿输入真实客户信息。"
      : "公开演示仅用合成样例。任务在浏览器内处理，不连接 ERP。";
    notice(useAPI ? "本地演示后端已连接。可选择示例或输入任务。" : "无需注册或密钥。选一个示例试试。");
  } catch(error) {
    setMode("演示未就绪",true);
    notice((useAPI ? "本地演示后端未就绪：" : "合成样例加载失败：") + error.message + "。请检查启动方式并刷新。",true);
    statePanel("暂不可运行","如果是本地文件，请按 README 启动 HTTP 服务后再打开。");
  }
}
startup();

