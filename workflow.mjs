/**
 * Browser-only, deterministic workflow for the synthetic catalog.
 * No network I/O. All figures are calculated from the released fixture.
 */
const hasAny = (text, parts) => parts.some((term) => contains(text, term));
const clean = (text) => String(text ?? "").normalize("NFKC").toLowerCase().trim();
const take = (p, field) => Array.isArray(p?.[field]) ? p[field] : [];
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function contains(text, term) {
  const needle = clean(term);
  if (!needle) return false;
  if (/^[a-z\d-]+$/.test(needle)) {
    return text.split(/[^a-z\d-]+/).includes(needle);
  }
  return text.includes(needle);
}

function inspectRoute(text) {
  const matches = {
    order_draft: hasAny(text, ["草稿", "下单", "订购", "订单", "采购", "create order", "order draft", "draft order", "place order"]),
    quote: hasAny(text, ["报价", "询价", "多少钱", "单价", "价格", "quote", "price", "pricing"]),
    lead_time: hasAny(text, ["交期", "到货", "运输", "多久到", "几天到", "发货", "lead time", "ship", "shipping", "delivery", "eta"]),
    inventory: hasAny(text, ["库存", "仓库还有", "可售", "还能卖", "缺货", "余量", "stock", "inventory", "available"]),
    faq: hasAny(text, ["质保", "保修", "折叠", "参数", "特点", "卖点", "说明书", "手册", "规格", "装箱", "配件", "包装", "included", "in the box", "folding", "warranty", "fold", "foldable", "specs", "manual", "features"]),
  };
  return Object.entries(matches).find(([, present]) => present)?.[0] ?? "unknown";
}

function readQuantity(text) {
  const tokens = new Set([
    ...text.matchAll(/([+-]?\d+(?:[.,]\d+)?)\s*(?:台|件|套|units?\b|pcs?\b)/gi),
    ...text.matchAll(/(?:数量|quantity|qty)\s*[:=：]?\s*([+-]?\d+(?:[.,]\d+)?)/gi),
  ].map((m) => m[1]));
  if (tokens.size === 0) return null;
  if (tokens.size !== 1) return NaN;
  const value = [...tokens][0];
  if (!/^[0-9]+$/.test(value)) return NaN;
  const q = Number(value);
  return q >= 1 && q <= 1000 ? q : NaN;
}

export function fixtureReady(fixture) {
  return fixture?.schema_version === 1 && fixture.mode === "synthetic_demo"
    && ["products", "warehouses", "inventory", "lead_times", "faqs", "examples"].every((k) => Array.isArray(fixture[k]));
}

export function runBrowserTask(raw, fixture) {
  if (!fixtureReady(fixture)) throw new Error("样例数据未加载。");
  const text = clean(raw);
  const route = inspectRoute(text);
  const out = {
    route,
    answer: "",
    evidence: [],
    trace: [{step:"识别任务", status:"ok", detail:route}],
    data: {},
  };
  const stop = (answer, missing = []) => {
    out.answer = answer;
    if (missing.length) out.data.missing = missing;
    out.trace.push({step:"读取数据", status:"skipped", detail:"输入超出样例范围或需要补充。"});
    return out;
  };
  const finish = (answer, data, ...evidence) => {
    out.answer = answer;
    out.data = data;
    out.evidence.push(...evidence);
    out.trace.push({step:"读取合成样例", status:"ok", detail:"已使用内置的 X900 演示数据。"});
    out.trace.push({step:"生成结果", status:"ok", detail:"未调用模型、未连接外部服务。"});
    return out;
  };
  if (text.length === 0 || text.length > 500) return stop("请输入 1–500 字的任务描述。");
  if (route === "unknown") return stop("暂不能辨认这条任务。请说明要查询库存、交期、产品资料、报价，还是预览订单草稿。");

  const ids = new Set(text.match(/(?<![a-z\d])x\d{2,6}(?![a-z\d])/g) ?? []);
  if (route !== "lead_time" && ids.size > 1) return stop("请每次只指定一个商品编号。",["sku"]);
  const items = take(fixture,"products").filter((p) => ids.has(clean(p.sku)));
  if (route !== "lead_time" && items.length !== 1) return stop(items.length > 1 ? "请每次只指定一个商品编号。" : "没有识别到支持的商品编号。可尝试 X900。", ["sku"]);
  const sku = items[0]?.sku;
  const wh = take(fixture,"warehouses").filter((w) => hasAny(text,[w.id,w.name,...take(w,"aliases")]));
  if (route === "inventory" || route === "lead_time") {
    if (wh.length !== 1) return stop("请指定一个样例仓库，例如美国仓或 US-LA。", ["warehouse_id"]);
    const warehouse = wh[0];
    if (route === "inventory") {
      const row = take(fixture,"inventory").find((r) => r.sku === sku && r.warehouse_id === warehouse.id);
      if (!row) return stop("合成库存表没有这件商品在该仓库的记录，无法估计可售天数。");
      const available = Math.max(0, row.on_hand - row.reserved - row.frozen);
      const days = row.avg_daily_sales > 0 ? round2(available / row.avg_daily_sales) : null;
      const summary = days === null ? "没有正的日均销量，暂不估算覆盖天数。" : "按样例日均销量约可售 " + days + " 天。";
      return finish(`${warehouse.name}的 ${sku} 可用库存为 ${available} 台，${summary}`,
        {...row, available, days_of_supply:days},
        {id:`inventory:${warehouse.id}:${sku}`,title:"样例库存表",detail:`可用库存 = ${row.on_hand} 在库 − ${row.reserved} 预留 − ${row.frozen} 冻结（最低为 0）`},
        {id:"calc:days-of-supply",title:"库存覆盖天数口径",detail:"可用库存 ÷ 样例日均销量；并非实时预测。"});
    }
    const lanes = take(fixture,"lead_times").filter((r) => r.warehouse_id === warehouse.id && hasAny(text,[r.destination,...take(r,"destination_aliases")]));
    if (lanes.length !== 1) return stop("没有匹配到一条明确的样例线路。请补充样例目的地，例如加州（California）。",["destination"]);
    const lane = lanes[0];
    return finish(`${warehouse.name}发往 ${lane.destination} 的样例交期为 ${lane.minimum_days}–${lane.maximum_days} 个工作日，不代表实际承诺。`,
      {warehouse_id:warehouse.id,destination:lane.destination,minimum_days:lane.minimum_days,maximum_days:lane.maximum_days},
      {id:lane.source_id,title:"样例线路交期",detail:`${warehouse.id} → ${lane.destination}`});
  }
  if (route === "faq") {
    if (sku !== "X900") return stop("样例资料库目前仅覆盖 X900 问答，没有对应资料，不能把 X900 的参数套到其他商品。",["supported_faq"]);
    const matches = take(fixture,"faqs").filter((doc) => hasAny(text, take(doc,"keywords")));
    if (matches.length === 0) return stop("样例资料库没有支持这条问答的资料。可试试 X900 的保修或折叠。",["supported_faq"]);
    return finish(matches.map((doc) => doc.answer).join("\n"), {id:matches[0].id},
      ...matches.map((doc) => ({id:doc.id,title:doc.title,detail:doc.answer})));
  }
  const q = readQuantity(text);
  if (!Number.isInteger(q)) return stop(q === null ? "还需要数量，例如「20 台」。" : "样例数量必须是 1–1000 的整数。", ["quantity"]);
  const unit = items[0].unit_price_usd;
  if (!Number.isFinite(unit)) return stop("合成商品库缺少这件商品的价格，不能预览金额。");
  const total = round2(unit * q);
  const quote = route === "quote";
  return finish(`${sku} · ${q} 台 · ${total.toFixed(2)} USD（${quote ? "样例金额，不是正式报价" : "订单草稿预览，尚未保存"}）。`,
    {sku, quantity:q,unit_price_usd:unit,total_usd:total,currency:fixture.currency,status:quote ? "quote_preview" : "draft_only"},
    {id:`catalog:${sku}`,title:"合成商品价目",detail:`样例单价 ${unit.toFixed(2)} USD × ${q} 台。不包含运费和税费。`});
}

export function browserDraft(data, fixture, old = []) {
  if (!fixtureReady(fixture)) throw new Error("样例数据未加载。");
  const p = take(fixture,"products").find((item) => item.sku === data?.sku);
  const q = data?.quantity;
  if (!p || !Number.isInteger(q) || q < 1 || q > 1000) throw new Error("无可保存的草稿。");
  const existing = old.find((row) => row.sku === p.sku && row.quantity === q);
  if (existing) return {...existing, already_exists:true};
  return {
    draft_id:"BROWSER-D" + String(old.length + 1).padStart(3, "0"),
    sku:p.sku,quantity:q,unit_price_usd:p.unit_price_usd,
    total_usd:round2(p.unit_price_usd * q),currency:fixture.currency,
    status:"saved_demo_draft",already_exists:false,
  };
}

