import {parseNumber} from './salesImport.js';
const norm=h=>String(h??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const num=v=>parseNumber(typeof v==='string'?v.replace(/rs\.?|inr/gi,''):v); // handles "₹ 1,250" and "10 PCS"
const COLS={name:[['itemname','productname','name','item','product'],['code','hsn','category','value','price']],
 barcode:[['barcode','itemcode','sku'],['hsn']],
 stock:[['currentstock','stockquantity','stockqty','closingstock','stock','quantity','qty'],['value','low','alert','min','price']],
 cost_price:[['purchaseprice','purchaserate','costprice','purchase','cost'],['value','qty','quantity','date']],
 selling_price:[['sellingprice','salesprice','saleprice','selling','salerate','salesrate'],['value','qty','quantity','purchase','mrp','date']],
 mrp:[['mrp'],['value']]};
export function parseStock(rows){
 let head=-1,map={};
 for(let i=0;i<Math.min(rows.length,20);i++){const h=(rows[i]||[]).map(norm),m={},used=new Set();
  for(const[f,[want,skip]]of Object.entries(COLS)){const free=(x,j)=>x&&!used.has(j)&&!skip.some(s=>x.includes(s));
   let j=-1;for(const w of want){j=h.findIndex((x,k)=>x===w&&!used.has(k));if(j<0)j=h.findIndex((x,k)=>free(x,k)&&x.includes(w));if(j>=0)break}
   if(j>=0){m[f]=j;used.add(j)}}
  if(m.name!=null&&Object.keys(m).length>Object.keys(map).length){head=i;map=m}}
 if(head<0)return{items:[],found:{}};
 const found=Object.fromEntries(Object.entries(map).map(([f,j])=>[f,String(rows[head][j]).trim()]));
 const items=rows.slice(head+1).map(r=>{const get=f=>map[f]==null?undefined:r[map[f]];
  const o={name:String(get('name')??'').trim(),barcode:String(get('barcode')??'').trim()||null};
  for(const f of['stock','cost_price','selling_price','mrp'])o[f]=num(get(f));return o}).filter(x=>x.name&&!/^(grand )?total\b/i.test(x.name));
 return{items,found}}
