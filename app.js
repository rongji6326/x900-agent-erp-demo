import {$,el,btn,icon,pill,replaceIcons,notice,empty,table,saveBlob,nice,usd} from "./ui.mjs";
import {fixtureReady,runBrowserTask,browserDraft} from "./workflow.mjs";

const views={overview:"工作台",inventory:"库存目录",drafts:"订单草稿"};
const routeName={inventory:"库存分析",lead_time:"运输交期",faq:"资料问答",quote:"报价预览",order_draft:"订单草稿",unknown:"暂无匹配"};
const fieldName={sku:"商品编号",warehouse_id:"仓库编号",on_hand:"在库",reserved:"预留",frozen:"冻结",available:"可用",avg_daily_sales:"日均销量",days_of_supply:"覆盖天数",destination:"目的地",minimum_days:"最短天数",maximum_days:"最长天数",quantity:"数量",unit_price_usd:"单价（USD）",total_usd:"总额（USD）",currency:"币种",draft_id:"草稿编号",id:"资料编号",supported_faq:"资料库支持的主题"};
let current="overview",fixture=null,drafts=[],ready=false,working=false,last=null;
let searchTimer=0;
const query=$("query"), submit=$("submit-task"), output=$("result"), exportButton=$("export-result");
replaceIcons();

function globalMessage(message,tone="error"){
  const el=$("global-notice");
  el.textContent=message;el.hidden=!message;
  el.className="notice banner "+tone;
}
function status(text,error=false){
  const node=$("command-status");
  node.textContent=text;node.className="inline-status"+(error?" error":"");
}
function setMode(label,style){
  $("mode-badge").textContent=label;$("mode-badge").className="pill "+style;
  $("rail-status").textContent=label;
}
function go(name,{historyUpdate=true,focus=true}={}){
  if(!Object.hasOwn(views,name))name="overview";
  current=name;
  for(const key of Object.keys(views))$("view-"+key).hidden=key!==name;
  for(const b of document.querySelectorAll("[data-view]")){
    if(b.dataset.view===name)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
  }
  $("breadcrumb").textContent=views[name];
  if(historyUpdate){
    const next=new URL(location.href);next.hash=name==="overview"?"":"#"+name;
    if(next.hash!==location.hash) history.pushState({view:name},"",next);
  }
  if(name==="inventory")showInventory();
  if(name==="drafts") showDrafts();
  if(focus){const h=$("view-"+name).querySelector("h1");h.tabIndex=-1;h.focus({preventScroll:true});window.scrollTo({top:0});}
}
window.addEventListener("popstate",()=>go(location.hash.slice(1)||"overview",{historyUpdate:false}));
for(const b of document.querySelectorAll("[data-view]"))b.addEventListener("click",()=>go(b.dataset.view));
for(const b of document.querySelectorAll("[data-go]"))b.addEventListener("click",()=>go(b.dataset.go));
function command(){go("overview",{focus:false});query.focus();}
$("command-jump").addEventListener("click",command);
document.addEventListener("keydown",(event)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();command();}});
function inputState(){
  $("input-meta").textContent=query.value.length+" / 500";
  submit.disabled=!ready||working;
}
query.addEventListener("input",()=>{query.removeAttribute("aria-invalid");inputState();
  for(const b of $("examples").querySelectorAll("button"))b.setAttribute("aria-pressed","false");
});
query.addEventListener("keydown",(e)=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter")$("task-form").requestSubmit();});
function samples(){
  const examples=fixture?.examples??[];
  $("examples").replaceChildren(...examples.map(x=>{
     const b=el("button",x.label,"sample");b.type="button";b.dataset.sample=x.route;b.disabled=!ready;
     b.setAttribute("aria-pressed","false");b.title=x.message;
     b.addEventListener("click",()=>{query.value=x.message;inputState();query.removeAttribute("aria-invalid");
      for(const other of $("examples").querySelectorAll("button"))other.setAttribute("aria-pressed",String(other===b));
      status("已填入示例。可直接运行或修改措辞。");
      query.focus();
     });return b;
  }));
}
function overview(){
  const counts=fixture?{products:fixture.products.length,warehouses:fixture.warehouses.length,inventory:fixture.inventory.length,drafts:drafts.length}:null;
  const metrics=[
    ["商品",counts?.products,"boxes","商品目录"],
    ["仓库",counts?.warehouses,"truck","仓库数量"],
    ["库存行",counts?.inventory,"grid","按商品 × 仓库"],
    ["本页草稿",counts?.drafts,"doc","刷新后清空"]
  ];
  $("summary-grid").replaceChildren(...metrics.map(([title,value,glyph,detail])=>{
     const box=el("div",null,"metric-card"),label=el("p",title,"metric-title");label.append(icon(glyph));
     box.append(label,el("strong",nice(value)),el("small",detail));return box;
  }));
  const list=demoStock();
  $("stock-snapshot").replaceChildren(list.length?stockTable(list.slice(0,5),"库存速览"):empty("暂无库存记录","样例数据未就绪。"));
}
function numericAvailable(x){return Math.max(0,Number(x.on_hand)-Number(x.reserved)-Number(x.frozen));}
function addNames(items,products,warehouses) {
  const ps=new Map((products??[]).map(x=>[x.sku,x.name])),wh=new Map((warehouses??[]).map(x=>[x.id,x.name]));
  return(items??[]).map(x=>({...x,product_name:x.product_name??ps.get(x.sku)??"",warehouse_name:x.warehouse_name??wh.get(x.warehouse_id)??x.warehouse_id}));
}
function demoStock(){return addNames(fixture?.inventory,fixture?.products,fixture?.warehouses);}
function stockTable(list,label){
 const cols=[
   {label:"商品",render:r=>{const span=el("span",r.sku);if(r.product_name)span.append(el("small",r.product_name,"row-sub"));return span;}},
   {key:"warehouse_name",label:"仓库"},
   {key:"on_hand",label:"在库",num:true},{key:"reserved",label:"预留",num:true},{key:"frozen",label:"冻结",num:true},
   {label:"可用",num:true,render:r=>pill(nice(numericAvailable(r)),numericAvailable(r)>0?"good":"warn")},
   {key:"avg_daily_sales",label:"日均销量",num:true}];
 return table(label,cols,list);
}
function warehouseOptions(rows){
 const s=$("stock-warehouse"),prior=s.value;
 s.replaceChildren(el("option","全部仓库"));s.firstElementChild.value="";
 for(const x of rows??[]){if(typeof x.id!=="string")continue;const opt=el("option",x.name??x.id);opt.value=x.id;s.append(opt);}
 if([...s.options].some(o=>o.value===prior))s.value=prior;
}
$("stock-search").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(showInventory,120);});
$("stock-warehouse").addEventListener("change",showInventory);
function showInventory(){
 const host=$("inventory-table"),search=$("stock-search").value.trim().toLowerCase(),wh=$("stock-warehouse").value;
 warehouseOptions(fixture?.warehouses);
 const list=demoStock().filter(r=>(!wh||r.warehouse_id===wh)&&[r.product_name,r.sku].join(" ").toLowerCase().includes(search));
 $("inventory-count").textContent=nice(list.length)+" 条记录";
 host.replaceChildren(list.length?stockTable(list,"库存明细"):empty("没有符合条件的库存",search||wh?"清除筛选，再查看全部记录。":"当前没有样例库存记录。"));
}
function showDrafts(){
 const host=$("draft-table");
 $("draft-note").textContent="公开演示的草稿只保存于这个页面，刷新后清空。不会下单、付款或占用库存。";
 $("draft-count").textContent=nice(drafts.length)+" 条";
 if(!drafts.length){host.replaceChildren(empty("暂无草稿","用任务指令预览订单，核对后再保存草稿。","doc"));return;}
 host.replaceChildren(table("订单草稿",[
   {key:"draft_id",label:"草稿编号"},{key:"sku",label:"商品"},{key:"quantity",label:"数量（台）",num:true},
   {label:"金额（USD）",num:true,render:d=>usd(d.total_usd)},
   {label:"状态",render:()=>pill("仅草稿","warn")}
 ],drafts));
}
async function start(){
 go(location.hash.slice(1)||"overview",{historyUpdate:false,focus:false});
 setMode("公开演示","good");
 $("footer-mode").textContent="公开演示 · 仅合成数据，不发送任务";
 try{
   const res=await fetch(new URL("./demo-data.json",location.href),{redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw Error("样例资料未加载。");
   const f=await res.json();
   if(!fixtureReady(f))throw Error("样例资料格式不兼容。");
   fixture=f;ready=true;globalMessage("公开演示只用合成数据。输入留在浏览器，不连接外部系统。","");status("选一个示例，或直接输入任务。");
 }catch(e){globalMessage(e.message);status("请重新加载页面。",true);}
 inputState();samples();overview();if(current==="inventory")showInventory();
}
function resultMetrics(data,route){
 const grid=el("div",null,"value-grid");
 const add=(title,value)=>{const tile=el("div");tile.append(el("strong",value),el("small",title));grid.append(tile);};
 if(route==="inventory"&&Number.isFinite(data.available)){add("可用库存（台）",nice(data.available)); add("日均销量（台）",nice(data.avg_daily_sales)); add("覆盖天数",nice(data.days_of_supply));}
 if(route==="lead_time"&&Number.isFinite(data.minimum_days)&&Number.isFinite(data.maximum_days))add("参考交期（工作日）",nice(data.minimum_days)+"–"+nice(data.maximum_days));
 if(["quote","order_draft"].includes(route)&&Number.isFinite(data.total_usd)){add("数量（台）",nice(data.quantity));add("金额（USD）",usd(data.total_usd));}
 return grid;
}
function detail(label,body){
 const n=el("details",null,"result-detail");n.append(el("summary",label),body);return n;
}
function replay(res){
 if(typeof res?.route!=="string"||typeof res.answer!=="string"||!Array.isArray(res.evidence)||!Array.isArray(res.trace))throw Error("没有收到可核对的结果。");
 const data=res.data??{},top=el("div",null,"result-top");
 top.append(pill(routeName[res.route]??"任务结果","good"));
 if(data.missing?.length)top.append(pill("待补信息","warn"));
 if(data.status==="draft_only")top.append(pill("预览，未保存","warn"));
 output.replaceChildren(top,el("p",res.answer,"answer"));
 if(Array.isArray(data.missing)&&data.missing.length)output.append(el("p","请补充："+data.missing.map(k=>fieldName[k]??k).join("、"),"muted"));
 const grid=resultMetrics(data,res.route);if(grid.childElementCount)output.append(grid);
 if(data.status==="draft_only"){
   const feedback=el("p","只保存草稿，不会下单。","inline-status");feedback.setAttribute("aria-live","polite");
   const actions=el("div",null,"result-actions");
   const save=btn("保存本页草稿",()=>{
     save.disabled=true;feedback.textContent="正在保存…";
     try{
       const receipt=browserDraft(data,fixture,drafts);
       if(receipt.status!=="saved_demo_draft"||typeof receipt.draft_id!=="string"||receipt.sku!==data.sku||receipt.quantity!==data.quantity)throw Error("收到的草稿回执不完整。");
       if(!drafts.some(x=>x.draft_id===receipt.draft_id))drafts.push(receipt);
       if(last===res)last={...res,draft_receipt:receipt};
       overview();showDrafts();
       feedback.textContent=(receipt.already_exists?"已有相同草稿：":"草稿已保存：")+receipt.draft_id+"。没有下单。";
       save.textContent=receipt.already_exists?"已有草稿":"已保存";
     }catch(e){feedback.textContent=e.message;save.disabled=false;}
   },"ghost small","doc");save.id="save-draft";actions.append(save,feedback);output.append(actions);
 }
 if(res.evidence.length){const list=el("ul");for(const e of res.evidence){const item=el("li");item.append(el("strong",e.title),document.createTextNode(" · "+String(e.id??"")),el("p",e.detail));list.append(item);}const first=detail("数据依据 ("+res.evidence.length+")",list);first.open=true;output.append(first);}
 const defs=el("dl",null,"result-details");
 for(const[k,v]of Object.entries(data)){if(Object.hasOwn(fieldName,k))defs.append(el("dt",fieldName[k]),el("dd",nice(v)));}
 if(defs.childElementCount)output.append(detail("查看字段",defs));
 if(res.trace.length){const steps=el("ol");for(const t of res.trace)steps.append(el("li",(t.status==="ok"?"完成 · ":"跳过 · ")+String(t.step??"")+"： "+String(t.detail??"")));output.append(detail("执行路径",steps));}
 last=res;exportButton.hidden=false;
}
$("task-form").addEventListener("submit",(event)=>{
 event.preventDefault();
 if(!ready||working)return;
 const text=query.value.trim();
 if(!text||text.length>500){query.setAttribute("aria-invalid","true");status("请输入 1–500 字。",true);query.focus();return;}
 working=true;inputState();last=null;exportButton.hidden=true;output.setAttribute("aria-busy","true");
 output.replaceChildren(empty("正在处理","待返回结果后显示。","terminal"));status("正在运行指令…");
 try{
   const result=runBrowserTask(text,fixture);
   replay(result);status("演示完成；输入没有发送到服务器。");
 }catch(e){output.replaceChildren(empty("没有得到结果",e.message,"terminal"));status(e.message,true);}
 finally{working=false;inputState();output.setAttribute("aria-busy","false");}
});
exportButton.addEventListener("click",()=>{if(last)saveBlob(new Blob([JSON.stringify({mode:"browser_demo",...last},null,2)+"\n"],{type:"application/json"}),"x900-result.json");});
start();

