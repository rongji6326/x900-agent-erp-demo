export const $ = (id) => document.getElementById(id);
const glyphs = {
 grid:"M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
 boxes:"m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4m-8 4v10m-4-16 8 4",
 doc:"M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6",
 upload:"M12 16V4m-4 4 4-4 4 4M5 14v6h14v-6",
 download:"M12 4v12m-4-4 4 4 4-4M5 16v4h14v-4",
 person:"M8 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0Zm-3 13a7 7 0 0 1 14 0",
 search:"M16 16l4 4a1 1 0 0 1-1 1l-4-4m-9-2a6 6 0 1 0 8-9 6 6 0 0 0-8 9z",
 terminal:"M4 5h16v14H4zM7 9l3 3-3 3m6 0h4",
 check:"M4 12l5 5L20 6",
 arrow:"M4 12h15m-6-6 6 6-6 6",
 shield:"M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6zM9 12l2 2 4-5",
 truck:"M3 5h12v12H3zm12 4h3l3 4v4h-6M7 20a2 2 0 1 0-.01-4A2 2 0 0 0 7 20zm12 0a2 2 0 1 0-.01-4A2 2 0 0 0 19 20z",
 close:"m6 6 12 12M18 6 6 18",
};
const S="http://www.w3.org/2000/svg";
export function icon(name) {
  const svg=document.createElementNS(S,"svg");
  svg.setAttribute("viewBox","0 0 24 24"); svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(S,"path"); path.setAttribute("d",glyphs[name] ?? glyphs.doc); svg.append(path);
  return svg;
}
export function replaceIcons() { document.querySelectorAll("[data-icon]").forEach((t)=>t.replaceChildren(icon(t.dataset.icon))); }
export function el(name,label,cls) {
  const node=document.createElement(name);
  if(label!==undefined&&label!==null) node.textContent=String(label);
  if(cls) node.className=cls;
  return node;
}
export function btn(text,fn,tone="ghost",glyph=null) {
  const b=el("button",null,"btn "+tone); b.type="button";
  if(glyph) b.append(icon(glyph));
  b.append(document.createTextNode(text)); if(fn) b.addEventListener("click",fn);
  return b;
}
export function pill(text,tone="neutral"){return el("span",text,"pill "+tone);}
export function empty(heading,detail,shape="boxes"){
  const box=el("div",null,"empty"); box.append(icon(shape),el("strong",heading),el("p",detail)); return box;
}
export function notice(text,level=""){
  const box=el("p",text,"notice"+(level?" "+level:""));box.setAttribute("role","status");return box;
}
const fmt = new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2});
export function nice(x){return typeof x==="number" && Number.isFinite(x)?fmt.format(x):typeof x==="string"?x: x===true?"是":x===false?"否":"—";}
export function usd(v){return Number.isFinite(v)?new Intl.NumberFormat("zh-CN",{style:"currency",currency:"USD"}).format(v):"—";}
export function table(caption,columns,rows,{firstHeader=true,tab=true}={}) {
  const wrap=el("div",null,"table-frame");
  if(tab){wrap.tabIndex=0;wrap.setAttribute("role","region");wrap.setAttribute("aria-label",caption);}
  const t=el("table",null,"table"),head=el("thead"),hr=el("tr"),body=el("tbody");
  t.append(el("caption",caption)); head.append(hr);
  for(const col of columns){const h=el("th",col.label,col.num?"num":null);h.scope="col";hr.append(h);}
  for(const row of rows){const tr=el("tr");columns.forEach((c,i)=>{
    const e=el(firstHeader&&i===0?"th":"td",null,[c.num?"num":"",c.wrap?"wrap":""].filter(Boolean).join(" "));
    if(i===0&&firstHeader) e.scope="row";
    const v=c.render?c.render(row):nice(row[c.key]); if(v instanceof Node)e.append(v); else e.textContent=String(v??"—");
    tr.append(e);
  });body.append(tr);}
  t.append(head,body);wrap.append(t);return wrap;
}
export function saveBlob(blob,name){
  const u=URL.createObjectURL(blob);
  const a=el("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1500);
}

