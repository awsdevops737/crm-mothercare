import React,{useEffect,useRef,useState} from 'react';import {createRoot} from 'react-dom/client';import {createClient} from '@supabase/supabase-js';import * as XLSX from 'xlsx';import {parseSalesRows,billKey,groupPdfTextItems,parseSalesPdfText} from './salesImport.js';import './style.css';
const SB_URL=import.meta.env.VITE_SUPABASE_URL||'',SB_KEY=import.meta.env.VITE_SUPABASE_ANON_KEY||'';
const sb=(SB_URL&&SB_KEY&&!SB_URL.includes('your-project')&&SB_KEY!=='your-anon-key')?createClient(SB_URL,SB_KEY):null;
const inr=n=>'₹'+Math.round(+n||0).toLocaleString('en-IN');
const today=()=>new Date().toLocaleDateString('en-CA');
// Add one bill to a day's daily_sales total, blending margin so the bill's exact
// profit is counted once: new margin% = (old margin ₹ + bill profit)/(old total + bill total)*100.
async function addToDaily(date,channel,billTotal,billProfit){
 const{data:old,error}=await sb.from('daily_sales').select('*').eq('date',date).eq('channel',channel).maybeSingle();
 if(error)throw error;
 const oldTotal=+old?.total_sales||0,oldMargin=oldTotal*(+old?.margin_pct||0)/100,newTotal=oldTotal+billTotal;
 const margin_pct=newTotal?(oldMargin+billProfit)/newTotal*100:0;
 const{error:e2}=await sb.from('daily_sales').upsert({date,channel,total_sales:newTotal,margin_pct},{onConflict:'date,channel'});
 if(e2)throw e2;}
function App(){
 const[user,setUser]=useState(null);const[role,setRole]=useState('employee');const[tab,setTab]=useState('dashboard');
 const[products,setProducts]=useState([]);const[sales,setSales]=useState([]);const[expenses,setExpenses]=useState([]);const[invoices,setInvoices]=useState([]);const[parties,setParties]=useState([]);const[dues,setDues]=useState([]);
 const admin=role==='admin';
 async function load(){for(const[t,s]of[['products',setProducts],['daily_sales',setSales],['expenses',setExpenses],['invoices',setInvoices],['parties',setParties],['dues',setDues]]){const{data}=await sb.from(t).select('*').order('id',{ascending:false});s(data||[])}}
 useEffect(()=>{if(!sb)return;sb.auth.getSession().then(async({data})=>{setUser(data.session?.user||null)});sb.auth.onAuthStateChange((_,s)=>setUser(s?.user||null))},[]);
 useEffect(()=>{if(!user){setRole('employee');return}
  let live=true;load();
  (async()=>{
   const email=(user.email||'').trim().toLowerCase();
   // Owner account is always admin, even if profiles lookup fails (RLS/id mismatch).
   if(email==='admin@mothercare.com'){if(live)setRole('admin');return}
   try{
    // Look up by auth user id first, then by email (profiles row may have a
    // different id if it was created manually in the SQL editor).
    let{data,error}=await sb.from('profiles').select('role').eq('id',user.id).maybeSingle();
    if((error||!data?.role)&&email){
     const r=await sb.from('profiles').select('role').ilike('email',email).maybeSingle();
     if(r.data?.role)data=r.data;else if(r.error&&error)console.warn('profiles role lookup failed:',error.message,r.error.message);
    }
    if(live)setRole(data?.role==='admin'?'admin':'employee');
   }catch(err){console.warn('profiles role lookup failed:',err);if(live)setRole('employee')}
  })();
  return()=>{live=false}},[user]);
 if(!sb)return <div className="card"><h1>Mother Care CRM — setup needed</h1><p>Supabase keys are missing, so login cannot start yet. This is not a blank-page error anymore.</p><ol><li>In the project folder, copy <b>.env.example</b> to a new file named <b>.env</b></li><li>Replace the two placeholder values with your real Supabase Project URL and anon key (Supabase → Settings → API)</li><li>Stop the terminal (Ctrl+C) and run <b>npm run dev</b> again</li><li>On Vercel, add the same two names under Settings → Environment Variables, then redeploy</li></ol><p>Never use the service_role key here — anon key only.</p></div>;
 if(!user)return <Login/>;
 const month=today().slice(0,7);
 const ms=sales.filter(s=>s.date?.startsWith(month));
 const dist=ms.filter(s=>s.channel==='distribution'),ret=ms.filter(s=>s.channel==='retail');
 const margin=a=>a.reduce((x,s)=>x+s.total_sales*s.margin_pct/100,0);
 const fixed=expenses.filter(e=>e.is_fixed).reduce((x,e)=>x+ +e.amount,0);
 const other=expenses.filter(e=>!e.is_fixed&&e.date?.startsWith(month)).reduce((x,e)=>x+ +e.amount,0);
 const net=margin(ms)-fixed-other;
 const low=products.filter(p=>p.stock<=p.low_stock_at);
 const tabs=['dashboard','retail','distribution','inventory','invoices','scanner','expenses','parties','dues','reports'];
 return <div><header><h1>Mother Care CRM</h1><span>{user.email} ({role})</span><button onClick={()=>sb.auth.signOut()}>Logout</button></header>
 <nav>{tabs.map(t=><button key={t} className={tab===t?'on':''} onClick={()=>setTab(t)}>{t}</button>)}</nav>
 {!admin&&<p className="note">⚠ You are logged in as EMPLOYEE (read-only) — import, add/edit, expenses, reports & net profit are hidden. If you are Mohammed/admin, set your role to admin in Supabase profiles table (see README), then logout/login. Read-only access. Only admin can add/edit. Cost prices, margins and net profit are hidden from employees.</p>}
 {tab==='dashboard'&&<div className="grid">
   {admin&&<div className="card big">Net Profit (this month)<h2 className={net>=0?'green':'red'}>{inr(net)}</h2></div>}
   <div className="card">Distribution sales<h3>{inr(dist.reduce((x,s)=>x+ +s.total_sales,0))}</h3>{admin&&<>Margin {inr(margin(dist))}</>}</div>
   <div className="card">Retail counter sales<h3>{inr(ret.reduce((x,s)=>x+ +s.total_sales,0))}</h3>{admin&&<>Margin {inr(margin(ret))}</>}</div>
   {admin&&<div className="card">Expenses<h3>{inr(fixed+other)}</h3>Fixed {inr(fixed)} + Other {inr(other)}</div>}
   {admin&&<div className="card">Break-even sales<h3>{inr(fixed/0.08)}</h3>at 8% margin</div>}
   <div className="card">Low stock alerts<h3>{low.length}</h3>{low.slice(0,5).map(p=><div key={p.id}>{p.name}: {p.stock}</div>)}</div>
   <div className="card">Products in inventory<h3>{products.length}</h3>{admin&&<>Stock value at cost {inr(products.reduce((x,p)=>x+p.stock*p.cost_price,0))}</>}</div>
   <div className="card">Today's sales<h3>{inr(sales.filter(s=>s.date===today()).reduce((x,s)=>x+ +s.total_sales,0))}</h3>Retail + Distribution</div>
   <div className="card">Pending dues<h3>{inr(dues.filter(d=>!d.paid).reduce((x,d)=>x+ +d.amount,0))}</h3></div>
 </div>}
 {(tab==='retail'||tab==='distribution')&&<DailySales channel={tab} sales={sales} admin={admin} reload={load}/>}
 {tab==='inventory'&&<Inventory products={products} admin={admin} reload={load}/>}
 {tab==='invoices'&&<Invoices invoices={invoices} products={products} parties={parties} dues={dues} admin={admin} reload={load}/>}
 {tab==='scanner'&&<Scanner products={products} admin={admin} reload={load}/>}
 {tab==='parties'&&<Parties parties={parties} admin={admin} reload={load}/>}
 {tab==='dues'&&<Dues dues={dues} admin={admin} reload={load}/>}
 {tab==='expenses'&&(admin?<Expenses expenses={expenses} admin={admin} reload={load}/>:<div className="card">Expenses are admin-only. Login with admin account to add/edit expenses.</div>)}
 {tab==='reports'&&(admin?<Reports sales={sales} expenses={expenses} invoices={invoices} products={products}/>:<div className="card">Reports & net profit are admin-only.</div>)}
 </div>}
function Login(){const[email,setEmail]=useState('');const[password,setPassword]=useState('');const[show,setShow]=useState(false);const[msg,setMsg]=useState('');
 return <form className="card login" onSubmit={async e=>{e.preventDefault();const{error}=await sb.auth.signInWithPassword({email,password});if(error)setMsg(error.message)}}>
 <h1>Mother Care CRM</h1><input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} required/>
 <div className="pwrow"><input type={show?'text':'password'} placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required/>
 <button type="button" onClick={()=>setShow(!show)}>{show?'🙈 Hide':'👁 Show'}</button></div>
 <button>Login</button><p>{msg}</p>
 <button type="button" className="ghost" onClick={async()=>{if(!email){setMsg('Enter email first');return}const{error}=await sb.auth.resetPasswordForEmail(email);setMsg(error?error.message:'Password reset email sent')}}>Forgot password?</button>
 <p className="note">Admin and employees login with accounts created in Supabase.</p></form>}
function DailySales({channel,sales,admin,reload}){const[date,setDate]=useState(today());const[total,setTotal]=useState('');const[margin,setMargin]=useState(channel==='retail'?15:8);const[msg,setMsg]=useState('');
 const rows=sales.filter(s=>s.channel===channel);
 return <div className="card"><h2>{channel==='retail'?'Retail Counter':'Distribution'} — Daily Sales</h2>
 {admin&&<form onSubmit={async e=>{e.preventDefault();const{error}=await sb.from('daily_sales').upsert({date,channel,total_sales:+total,margin_pct:+margin},{onConflict:'date,channel'});setMsg(error?error.message:'Saved. Note: this replaces that day\'s total (scanner/bill additions for the day are overwritten, not added).');reload()}}>
 <input type="date" value={date} onChange={e=>setDate(e.target.value)}/><input type="number" placeholder="Total sales ₹" value={total} onChange={e=>setTotal(e.target.value)} required/>
 <input type="number" placeholder="Margin %" value={margin} onChange={e=>setMargin(e.target.value)}/><button>Save</button></form>}
 {msg&&<p className="note">{msg}</p>}
 <table><thead><tr><th>Date</th><th>Total sales</th>{admin&&<><th>Margin %</th><th>Margin ₹</th></>}{admin&&<th></th>}</tr></thead>
 <tbody>{rows.map(s=><tr key={s.id}><td>{s.date}</td><td>{inr(s.total_sales)}</td>{admin&&<><td>{(+s.margin_pct).toFixed(2)}%</td><td>{inr(s.total_sales*s.margin_pct/100)}</td></>}
 {admin&&<td><button onClick={async()=>{if(!confirm(`Delete ${channel} daily sales for ${s.date} (${inr(s.total_sales)})?`))return;const{error}=await sb.from('daily_sales').delete().eq('id',s.id);setMsg(error?error.message:'Deleted.');reload()}}>Delete</button></td>}</tr>)}</tbody></table></div>}
function Inventory({products,admin,reload}){const[q,setQ]=useState('');const[name,setName]=useState('');const[barcode,setBarcode]=useState('');const[cost,setCost]=useState('');const[sell,setSell]=useState('');const[stock,setStock]=useState('');
 async function imp(e){const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const wb=XLSX.read(await f.arrayBuffer());const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  const pick=(r,ks,ex=[])=>{for(const k of Object.keys(r)){const lk=k.toLowerCase();if(ks.some(x=>lk.includes(x))&&!ex.some(x=>lk.includes(x)))return r[k]}};
  const items=rows.map(r=>{const bc=pick(r,['barcode','sku','code']);return{name:String(pick(r,['name','item','product'])||'').trim(),
   barcode:bc==null||String(bc).trim()===''?null:String(bc).trim(),stock:+pick(r,['stock','qty','quantity'])||0,
   cost_price:+pick(r,['purchase','cost','buy'])||0,selling_price:+pick(r,['selling','sale','price'],['purchase','cost','buy','mrp'])||0,
   mrp:+pick(r,['mrp'])||0}}).filter(x=>x.name);
  if(!items.length){alert('No products found in that file. Check it has a product name column.');return}
  if(!confirm(`Import ${items.length} products from MyBillBook file? Products already in inventory (same barcode, or same name) will be UPDATED with the file's stock/cost/selling price — not duplicated.`))return;
  // Match existing by barcode first, else exact name (case-insensitive). Track
  // rows inserted/updated during this import so duplicates inside the file
  // update the same product instead of inserting twice.
  const byBarcode=new Map(),byName=new Map();
  const remember=p=>{if(p.barcode)byBarcode.set(String(p.barcode),p);byName.set(p.name.trim().toLowerCase(),p)};
  products.forEach(remember);
  let imported=0,updated=0,failed=0;const errs=[];
  for(const item of items){
   const existing=(item.barcode&&byBarcode.get(item.barcode))||byName.get(item.name.toLowerCase());
   if(existing){
    const payload={stock:item.stock,...(item.cost_price>0?{cost_price:item.cost_price}:{}),
     ...(item.selling_price>0?{selling_price:item.selling_price}:{}),...(item.mrp>0?{mrp:item.mrp}:{}),
     ...(item.barcode&&!existing.barcode&&!byBarcode.has(item.barcode)?{barcode:item.barcode}:{})};
    const{error}=await sb.from('products').update(payload).eq('id',existing.id);
    if(error){failed++;errs.push(item.name+': '+error.message)}else{updated++;remember({...existing,...payload})}
   }else{
    const{data,error}=await sb.from('products').insert(item).select().single();
    if(error){failed++;errs.push(item.name+': '+error.message)}else{imported++;remember(data)}
   }}
  reload();
  alert(`Import done: ${imported} new product(s) added, ${updated} existing product(s) updated${failed?`, ${failed} failed:\n`+errs.slice(0,5).join('\n'):''}.`);
  }catch(err){alert('Import failed: '+err.message)}}
 return <div className="card"><h2>Inventory ({products.length})</h2>
 {admin&&<><label className="btn">Import MyBillBook Excel/CSV<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={imp}/></label>
 <button type="button" onClick={()=>{const ws=XLSX.utils.json_to_sheet([{ 'Item Name':'Sample Diaper M','Barcode':'8901234567890','Stock':10,'Purchase Price':400,'Selling Price':500,'MRP':599}]);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Items');XLSX.writeFile(wb,'mybillbook-import-template.xlsx')}}>Download import template</button>
 <p className="note">MyBillBook: Items/Inventory → Export Excel/CSV → upload here. Columns auto-matched (name, barcode, stock, purchase, selling). Re-importing is safe: same barcode/name updates stock &amp; prices instead of duplicating.</p>
 <form onSubmit={async e=>{e.preventDefault();const{error}=await sb.from('products').insert({name,barcode:barcode||null,cost_price:+cost,selling_price:+sell,stock:+stock});if(error)alert(error.message);reload()}}>
 <input placeholder="Product name" value={name} onChange={e=>setName(e.target.value)} required/><input placeholder="Barcode" value={barcode} onChange={e=>setBarcode(e.target.value)}/>
 <input type="number" placeholder="Cost ₹" value={cost} onChange={e=>setCost(e.target.value)}/><input type="number" placeholder="Selling ₹" value={sell} onChange={e=>setSell(e.target.value)}/>
 <input type="number" placeholder="Stock" value={stock} onChange={e=>setStock(e.target.value)}/><button>Add</button></form></>}
 <input placeholder="Search product/barcode" value={q} onChange={e=>setQ(e.target.value)}/>
 <table><thead><tr><th>Product</th><th>Barcode</th><th>Stock</th>{admin&&<th>Cost</th>}<th>Selling</th>{admin&&<th>Margin</th>}{admin&&<th>Actions</th>}</tr></thead>
 <tbody>{products.filter(p=>(p.name+(p.barcode||'')).toLowerCase().includes(q.toLowerCase())).map(p=><tr key={p.id} className={p.stock<=p.low_stock_at?'low':''}><td>{p.name}</td><td>{p.barcode}</td><td>{p.stock}</td>{admin&&<td>{inr(p.cost_price)}</td>}<td>{inr(p.selling_price)}</td>{admin&&<td>{p.selling_price?Math.round((p.selling_price-p.cost_price)/p.selling_price*100):0}%</td>}
 {admin&&<td><button onClick={async()=>{const stock=prompt('Stock for '+p.name,p.stock);if(stock===null)return;const sell=prompt('Selling price ₹',p.selling_price);if(sell===null)return;const{error}=await sb.from('products').update({stock:+stock,selling_price:+sell}).eq('id',p.id);if(error)alert(error.message);reload()}}>Edit</button>{' '}
 <button onClick={async()=>{if(!confirm('Delete '+p.name+'?'))return;const{error}=await sb.from('products').delete().eq('id',p.id);if(error)alert(error.message);reload()}}>Delete</button></td>}</tr>)}</tbody></table></div>}
function SalesImport({invoices,products,parties,dues,reload}){
 const[channel,setChannel]=useState('distribution');const[marginPct,setMarginPct]=useState(8);
 const[addDaily,setAddDaily]=useState(true);const[deductStock,setDeductStock]=useState(false);
 const[bills,setBills]=useState(null);const[file,setFile]=useState(null);const[fileName,setFileName]=useState('');
 const[msg,setMsg]=useState('');const[busy,setBusy]=useState(false);
 // Manual fallback when a PDF cannot be parsed (scanned/summary-only):
 // store the PDF itself and save the total Mohammed types.
 const[manual,setManual]=useState(null); // {date,total,party,invoice_no}
 const isPdf=f=>!!f&&(/\.pdf$/i.test(f.name)||f.type==='application/pdf');
 // Profit per bill: report's own profit column if present, else exact cost
 // profit for items matched in inventory, else margin% of the (unmatched) total.
 function billProfit(b){
  if(b.profit!=null)return b.profit;
  if(!b.items.length)return b.total*marginPct/100;
  let profit=0,matchedTotal=0;
  for(const i of b.items){const p=products.find(p=>p.name.toLowerCase()===i.name.trim().toLowerCase());
   if(p&&+p.cost_price>0){profit+=i.qty*(i.rate-+p.cost_price);matchedTotal+=i.qty*i.rate}}
  const rest=Math.max(0,b.total-matchedTotal);
  return profit+rest*marginPct/100}
 // Duplicate = same invoice no + date already saved as a sales bill (or the
 // same bill twice in this file). Bills without a number dedupe on
 // date+party+total.
 const existing=new Set(invoices.filter(i=>i.kind==='sales').map(i=>billKey(i)));
 const seen=new Set();const rows=(bills||[]).map(b=>{const k=billKey(b);const dup=existing.has(k)||seen.has(k);seen.add(k);
  return{...b,profitCalc:billProfit(b),dup}});
 const fresh=rows.filter(r=>!r.dup);
 async function uploadPdf(f,date){
  const safe=f.name.replace(/[^a-zA-Z0-9._-]/g,'_');
  const path=`${date}/${Date.now()}-${safe}`;
  const{error}=await sb.storage.from('invoice-photos').upload(path,f,{contentType:'application/pdf'});
  if(error)throw new Error(error.message);
  return path}
 // Step 1 (Submit button): read the chosen file and show a preview.
 // Nothing is saved at this step — saving happens only on Confirm import.
 async function submitFile(){
  if(busy)return;
  if(!file){setMsg('Choose the MyBillBook sales report file first (Excel/CSV/PDF), then press Submit — read file.');return}setBusy(true);setMsg('');setBills(null);setManual(null);setFileName(file.name);
  try{
   if(isPdf(file)){
    // Lazy-load pdf.js only when a PDF is actually submitted.
    const pdfjs=await import('pdfjs-dist');
    const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
    const doc=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
    const pdfRows=[];const textLines=[];
    for(let p=1;p<=doc.numPages;p++){
     const page=await doc.getPage(p);
     const tc=await page.getTextContent();
     const pageRows=groupPdfTextItems(tc.items);
     pdfRows.push(...pageRows);
     textLines.push(...pageRows.map(r=>r.join(' ')));
    }
    let parsed=parseSalesRows(pdfRows);
    let summaryTotal=null;
    if(parsed.error||!parsed.bills.length){
     const fallback=parseSalesPdfText(textLines.join('\n'));
     summaryTotal=fallback.summaryTotal;
     if(fallback.bills.length)parsed={bills:fallback.bills,skipped:fallback.skipped,error:null};
    }else{
     summaryTotal=parseSalesPdfText(textLines.join('\n')).summaryTotal;
    }
    if(parsed.error||!parsed.bills.length){
     setManual({date:today(),total:summaryTotal||'',party:'',invoice_no:''});
     setMsg(`Could not read bills automatically from ${file.name} (it may be a scanned/image PDF or a summary-only report). No problem: the PDF will be stored for record — type the report total below${summaryTotal?` (prefilled with the ${inr(summaryTotal)} total printed in the PDF — please check it)`:''}, then press "Submit PDF + save total".`);
     return;
    }
    const billsTotal=parsed.bills.reduce((x,b)=>x+b.total,0);
    const mismatch=summaryTotal&&Math.abs(summaryTotal-billsTotal)>1
     ?` ⚠ The PDF prints a total of ${inr(summaryTotal)} but the bills read add up to ${inr(billsTotal)} — check the preview carefully; if it looks wrong, Cancel and use the Excel export or the manual PDF total instead.`:'';
    setBills(parsed.bills);
    setMsg(`Read ${parsed.bills.length} bill(s) from PDF ${file.name}. Check the preview total against your MyBillBook report, then press "Confirm import" to save — nothing is saved yet.${mismatch}`);
    return;
   }
   const wb=XLSX.read(await file.arrayBuffer(),{cellDates:true});
   const ws=wb.Sheets[wb.SheetNames[0]];
   const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
   const{bills:parsed,skipped,error}=parseSalesRows(aoa);
   if(error){setMsg(error);return}
   const noDate=parsed.filter(b=>!b.date).length;
   setBills(parsed);
   setMsg(`Read ${parsed.length} bill(s) from ${file.name}${skipped?`, skipped ${skipped} blank/total row(s)`:''}${noDate?`. ⚠ ${noDate} bill(s) have no readable date — they will be saved with today's date`:''}. Check the preview total against your MyBillBook report total, then press "Confirm import" to save — nothing is saved yet.`);
  }catch(err){setMsg('Could not read that file: '+err.message+' — use the Excel (.xlsx), CSV or PDF sales-report export from MyBillBook.')}
  finally{setBusy(false)}}
 // Manual PDF fallback submit: upload/store the PDF, save one sales record
 // for the typed total, and add it to daily sales/net profit if ticked.
 async function submitManualPdf(){
  if(!file||!manual||busy)return;
  const total=+manual.total;
  if(!(total>0)){setMsg('Enter the sales total from the PDF first.');return}
  const date=manual.date||today();
  const invoice_no=(manual.invoice_no||'').trim()||`PDF:${file.name}`;
  const party_name=(manual.party||'').trim()||'MyBillBook sales report (PDF)';
  if(existing.has(billKey({invoice_no,date}))){
   setMsg(`This PDF report (${invoice_no}, ${date}) is already saved — skipped to avoid double counting. Change the date/invoice no if it is really a different report.`);return}
  setBusy(true);
  try{
   let photo_url;
   try{photo_url=await uploadPdf(file,date)}
   catch(err){setMsg('PDF upload failed: '+err.message+' — nothing saved. Make sure the invoice-photos storage bucket exists: in Supabase SQL Editor delete the old text, paste the whole supabase/schema.sql once, and Run.');return}
   const profit=Math.round(total*marginPct)/100;
   const{error}=await sb.from('invoices').insert({kind:'sales',party_name,invoice_no,date,total,profit,items:[],photo_url});
   if(error){setMsg('Save failed: '+error.message);return}
   let dailyNote='';
   if(addDaily){try{await addToDaily(date,channel,total,profit);
     dailyNote=` Added to ${date} ${channel} daily sales, so net profit counts it.`}
    catch(err){dailyNote=' ⚠ Saved, but adding to daily sales failed: '+err.message}}
   setMsg(`PDF report saved: ${inr(total)} sales, profit ${inr(profit)} at ${marginPct}% margin. PDF stored for record (View photo in the list below).${dailyNote}`);
   setManual(null);setFile(null);setFileName('');reload();
  }finally{setBusy(false)}}
 // Step 2 (Confirm import button): save the previewed bills.
 async function confirmImport(){if(!fresh.length||busy)return;setBusy(true);
  let saved=0,savedTotal=0,failed=0;const errs=[];const byDate=new Map();const stockUse=new Map();const newParties=new Set();
  const knownParties=new Set(parties.map(p=>p.name.trim().toLowerCase()));
  // For a parsed PDF, also store the PDF itself and link it to its bills.
  // If the bucket is missing, still import the bills and warn (Excel import
  // must not be blocked by storage), unlike the manual fallback above.
  let photo_url=null,pdfNote='';
  if(isPdf(file)){try{photo_url=await uploadPdf(file,fresh[0].date||today());pdfNote=' PDF stored for record.'}
   catch(err){pdfNote=' ⚠ Bills imported, but storing the PDF failed ('+err.message+') — re-run supabase/schema.sql to create the invoice-photos bucket.'}}
  for(const b of fresh){
   const date=b.date||today();
   const{error}=await sb.from('invoices').insert({kind:'sales',party_name:b.party_name,invoice_no:b.invoice_no||null,date,total:b.total,profit:Math.round(b.profitCalc*100)/100,items:b.items,photo_url});
   if(error){failed++;errs.push((b.invoice_no||b.party_name)+': '+error.message);continue}
   saved++;savedTotal+=b.total;
   const agg=byDate.get(date)||{total:0,profit:0};agg.total+=b.total;agg.profit+=b.profitCalc;byDate.set(date,agg);
   if(deductStock)for(const i of b.items){const p=products.find(p=>p.name.toLowerCase()===i.name.trim().toLowerCase());
    if(p)stockUse.set(p.id,(stockUse.get(p.id)||0)+i.qty)}
   const pn=b.party_name.trim();
   if(pn&&pn!=='Cash / Walk-in'&&!knownParties.has(pn.toLowerCase())){knownParties.add(pn.toLowerCase());newParties.add(pn)}
  }
  let dailyNote='';
  if(addDaily&&saved){try{for(const[date,agg]of byDate)await addToDaily(date,channel,agg.total,agg.profit);
    dailyNote=` Added to ${channel} daily sales for ${byDate.size} day(s), so net profit counts it.`}
   catch(err){dailyNote=' ⚠ Bills saved, but adding to daily sales failed: '+err.message}}
  if(deductStock&&saved){for(const[id,qty]of stockUse){const p=products.find(p=>p.id===id);
    if(p)await sb.from('products').update({stock:+p.stock-qty}).eq('id',id)}}
  // Invoice Report Remaining > 0 = unpaid balance: add to Dues (udhaar)
  // once per invoice, so pending dues match MyBillBook.
  let duesNote='';const dueRows=fresh.filter(b=>+b.remaining>0&&!(dues||[]).some(d=>!d.paid&&(d.note||'').includes('Invoice '+(b.invoice_no||''))&&d.party_name===b.party_name))
   .map(b=>({party_name:b.party_name,amount:+b.remaining,due_date:b.due_date||null,note:'MyBillBook Invoice '+(b.invoice_no||'')+' ('+(b.status||'Unpaid')+')'}));
  if(dueRows.length){const{error}=await sb.from('dues').insert(dueRows);
   duesNote=error?' ⚠ Adding unpaid balances to Dues failed: '+error.message:` ${dueRows.length} unpaid balance(s) (${inr(dueRows.reduce((x,d)=>x+d.amount,0))}) added to Dues.`}
  let partyNote='';
  if(newParties.size){const{error}=await sb.from('parties').insert([...newParties].map(name=>({name,type:'customer'})));
   if(!error)partyNote=` ${newParties.size} new customer(s) added to Parties.`}
  setMsg(`Import done: ${saved} bill(s) saved (${inr(savedTotal)} sales), ${rows.length-fresh.length} duplicate(s) skipped${failed?`, ${failed} failed: ${errs.slice(0,3).join('; ')}`:''}.${dailyNote}${partyNote}${duesNote}${pdfNote}`);
  setBills(null);setFile(null);setFileName('');reload();setBusy(false)}
 return <div className="card"><h3>Import MyBillBook sales report (Excel / CSV / PDF) — Submit-button version</h3>
 <p className="note">MyBillBook → Reports → Sales report → Export Excel/CSV <b>or PDF</b> → choose the file below and press <b>Submit</b> next to it. Submit only reads the file and shows a preview — nothing is saved until you press <b>Confirm import</b>. Excel is still the most accurate; a PDF is read from its text when possible, and if its bills cannot be read (scanned/summary PDF) you can store the PDF and type its total instead. Bills already imported are skipped, so re-uploading the same file is safe. Import retail and distribution reports separately, choosing the channel below each time. ⚠ If a day's total was already typed manually in Retail/Distribution including these bills, untick "add to daily sales" or it will count twice.</p>
 <label>Channel: <select value={channel} onChange={e=>{setChannel(e.target.value);setMarginPct(e.target.value==='retail'?15:8)}}>
 <option value="distribution">Distribution</option><option value="retail">Retail counter</option></select></label>
 <label>Margin % (used only where item cost/profit is not known): <input type="number" value={marginPct} onChange={e=>setMarginPct(+e.target.value)}/></label>
 <label><input type="checkbox" checked={addDaily} onChange={e=>setAddDaily(e.target.checked)}/> Add to daily sales + net profit (per bill date)</label>
 <label><input type="checkbox" checked={deductStock} onChange={e=>setDeductStock(e.target.checked)}/> Also deduct item stock from inventory (leave unticked if inventory stock was imported from MyBillBook after these sales — it already reflects them)</label>
 <div className="importrow">
 <input type="file" accept=".xlsx,.xls,.csv,.pdf,application/pdf" onChange={e=>{setFile(e.target.files[0]||null);setBills(null);setManual(null);setMsg('')}}/>
 <button type="button" disabled={busy} onClick={submitFile}>{busy?'Reading…':'Submit — read file'}</button>
 </div>
 {file&&<p className="note">Selected: <b>{file.name}</b> — press Submit to read it. Nothing is saved until you confirm the preview.</p>}
 <button type="button" className="ghost" onClick={()=>{const ws=XLSX.utils.json_to_sheet([
   {'Invoice Date':'22/12/2026','Invoice No':'INV-101','Party Name':'Ramesh Stores','Item Name':'Diaper M','Qty':2,'Rate':500,'Total Amount':1000},
   {'Invoice Date':'22/12/2026','Invoice No':'INV-102','Party Name':'Cash','Item Name':'','Qty':'','Rate':'','Total Amount':1349}]);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Sales');XLSX.writeFile(wb,'mybillbook-sales-report-sample.xlsx')}}>Download sample Excel format</button>
 {msg&&<p className="note">{msg}</p>}
 {manual&&<div className="card"><h4>Store PDF + enter its total manually</h4>
 <p className="note">The PDF file itself will be stored for record. Profit is taken at the {marginPct}% margin above{addDaily?' and added to daily sales/net profit':''}. Importing the same PDF name for the same date again is blocked as a duplicate.</p>
 <label>Report date: <input type="date" value={manual.date} onChange={e=>setManual({...manual,date:e.target.value})}/></label>
 <label>Total sales in this PDF report ₹: <input type="number" value={manual.total} onChange={e=>setManual({...manual,total:e.target.value})} placeholder="e.g. 45670"/></label>
 <label>Party / note (optional): <input value={manual.party} onChange={e=>setManual({...manual,party:e.target.value})} placeholder="MyBillBook sales report (PDF)"/></label>
 <label>Invoice/report no (optional): <input value={manual.invoice_no} onChange={e=>setManual({...manual,invoice_no:e.target.value})} placeholder={'Defaults to PDF:'+(file?.name||'report.pdf')}/></label>
 <button type="button" disabled={busy||!(+manual.total>0)} onClick={submitManualPdf}>{busy?'Saving…':'Submit PDF + save total'}</button>{' '}
 <button type="button" className="ghost" onClick={()=>{setManual(null);setMsg('')}}>Cancel</button></div>}
 {bills&&<><p><b>{fileName}</b>: {rows.length} bill(s), total {inr(rows.reduce((x,b)=>x+b.total,0))} · {fresh.length} new ({inr(fresh.reduce((x,b)=>x+b.total,0))}, profit {inr(fresh.reduce((x,b)=>x+b.profitCalc,0))}) · {rows.length-fresh.length} duplicate(s) will be skipped</p>
 <table><thead><tr><th>Date</th><th>Invoice no</th><th>Party</th><th>Items</th><th>Total</th><th>Remaining</th><th>Profit</th><th>Status</th></tr></thead>
 <tbody>{rows.slice(0,50).map((b,i)=><tr key={i}><td>{b.date||today()+' (today)'}</td><td>{b.invoice_no||'—'}</td><td>{b.party_name}</td>
 <td>{b.items.length?b.items.map(x=>`${x.name} ×${x.qty}`).join(', '):'—'}</td><td>{inr(b.total)}</td><td>{b.remaining!=null?inr(b.remaining):'—'}{b.status?' ('+b.status+')':''}</td><td>{inr(b.profitCalc)}</td>
 <td>{b.dup?'Duplicate — skip':'New'}</td></tr>)}</tbody></table>
 {rows.length>50&&<p className="note">Showing first 50 of {rows.length} bills.</p>}
 <button disabled={busy||!fresh.length} onClick={confirmImport}>{busy?'Importing…':`Confirm import — save ${fresh.length} new bill(s) as ${channel}`}</button>{' '}
 <button type="button" className="ghost" onClick={()=>{setBills(null);setMsg('')}}>Cancel</button></>}
 </div>}
function Invoices({invoices,products,parties,dues,admin,reload}){const[kind,setKind]=useState('purchase');const[party,setParty]=useState('');const[no,setNo]=useState('');const[date,setDate]=useState(today());
 const[channel,setChannel]=useState('retail');const[addDaily,setAddDaily]=useState(true);const[file,setFile]=useState(null);
 const[items,setItems]=useState([{name:'',qty:1,rate:0}]);const[msg,setMsg]=useState('');const[busy,setBusy]=useState(false);const[urls,setUrls]=useState({});const[fileKey,setFileKey]=useState(0);
 const total=items.reduce((x,i)=>x+i.qty*i.rate,0);
 const profit=kind==='sales'?items.reduce((x,i)=>{const p=products.find(p=>p.name.toLowerCase()===i.name.trim().toLowerCase());return x+i.qty*(i.rate-(p?.cost_price||0))},0):0;
 // Signed links for stored invoice photos/PDFs (private bucket). Purchase
 // photos show company cost, so they are only linked for admin in the UI.
 useEffect(()=>{let live=true;(async()=>{const m={};
  for(const i of invoices){if(!i.photo_url||(!admin&&i.kind==='purchase'))continue;
   if(/^https?:\/\//.test(i.photo_url))m[i.id]=i.photo_url;
   else{const{data}=await sb.storage.from('invoice-photos').createSignedUrl(i.photo_url,3600);if(data?.signedUrl)m[i.id]=data.signedUrl}}
  if(live)setUrls(m)})();return()=>{live=false}},[invoices,admin]);
 async function save(e){e.preventDefault();setBusy(true);setMsg('');
  let photo_url=null,saved=false;
  try{
   if(file){const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');photo_url=`${date}/${Date.now()}-${safe}`;
    const{error}=await sb.storage.from('invoice-photos').upload(photo_url,file,{contentType:file.type||undefined});
    if(error)throw new Error('Photo upload failed: '+error.message+' — invoice NOT saved. Make sure the invoice-photos storage bucket exists (re-run supabase/schema.sql).');}
   const{error}=await sb.from('invoices').insert({kind,party_name:party,invoice_no:no,date,total,profit,items,photo_url});
   if(error)throw new Error('Invoice save failed: '+error.message);
   saved=true;
   const stockNow=new Map(products.map(p=>[p.id,+p.stock]));
   for(const i of items){const p=products.find(p=>p.name.toLowerCase()===i.name.trim().toLowerCase());
    if(p){const ns=stockNow.get(p.id)+(kind==='purchase'?+i.qty:-i.qty);stockNow.set(p.id,ns);
     const{error:se}=await sb.from('products').update({stock:ns,...(kind==='purchase'?{cost_price:i.rate}:{})}).eq('id',p.id);
     if(se)throw new Error('Invoice saved, but stock update failed for '+i.name+': '+se.message)}
    else if(kind==='purchase'){const{error:se}=await sb.from('products').insert({name:i.name.trim(),stock:i.qty,cost_price:i.rate});
     if(se)throw new Error('Invoice saved, but adding product '+i.name+' failed: '+se.message)}}
   if(kind==='sales'&&addDaily)await addToDaily(date,channel,total,profit);
   setMsg('Invoice saved.'+(file?' Photo uploaded.':'')+(kind==='sales'&&addDaily?` Added to ${date} ${channel} daily sales.`:''));
   setParty('');setNo('');setFile(null);setFileKey(k=>k+1);setItems([{name:'',qty:1,rate:0}]);reload();
  }catch(err){
   if(photo_url&&!saved)await sb.storage.from('invoice-photos').remove([photo_url]);
   setMsg(err.message);reload();
  }finally{setBusy(false)}}
 return <div className="card"><h2>Invoices</h2><p className="note">Attach the company invoice photo/PDF (purchase) or manual/MyBillBook bill photo (sales) for record, and type the items to update stock/profit — there is no auto-read/OCR. Company invoice = Purchase, manual/MyBillBook bill = Sales.</p>
 {admin?<SalesImport invoices={invoices} products={products} parties={parties||[]} dues={dues||[]} reload={reload}/>:<p className="note">⚠ Sales-report import (Submit button) and manual bill entry are admin-only and hidden for employee login. Login as admin@mothercare.com to see them.</p>}
 {admin&&<form onSubmit={save}><select value={kind} onChange={e=>setKind(e.target.value)}><option value="purchase">Purchase (company)</option><option value="sales">Sales bill</option></select>
 <input type="date" value={date} onChange={e=>setDate(e.target.value)}/>
 <input placeholder="Party name" value={party} onChange={e=>setParty(e.target.value)}/><input placeholder="Invoice no" value={no} onChange={e=>setNo(e.target.value)}/>
 <label>Invoice/bill photo or PDF (optional): <input key={fileKey} type="file" accept="image/*,application/pdf,.pdf" onChange={e=>setFile(e.target.files[0]||null)}/></label>
 {items.map((i,idx)=><div key={idx}><input placeholder="Product" list="plist" value={i.name} onChange={e=>{const a=[...items];a[idx].name=e.target.value;setItems(a)}}/>
 <input type="number" placeholder="Qty" value={i.qty} onChange={e=>{const a=[...items];a[idx].qty=+e.target.value;setItems(a)}}/>
 <input type="number" placeholder="Rate ₹" value={i.rate} onChange={e=>{const a=[...items];a[idx].rate=+e.target.value;setItems(a)}}/></div>)}
 <datalist id="plist">{products.map(p=><option key={p.id} value={p.name}/>)}</datalist>
 <button type="button" onClick={()=>setItems([...items,{name:'',qty:1,rate:0}])}>+ Item</button>
 {kind==='sales'&&<><label><input type="checkbox" checked={addDaily} onChange={e=>setAddDaily(e.target.checked)}/> Add to that day's daily sales (counts this bill's profit once) — uncheck if this bill is already included in the day's total</label>
 <label>Channel: <select value={channel} onChange={e=>setChannel(e.target.value)}><option value="retail">Retail counter</option><option value="distribution">Distribution</option></select></label></>}
 <p>Total {inr(total)} {kind==='sales'&&<>· Profit {inr(profit)}</>}</p><button disabled={busy}>{busy?'Saving…':'Save invoice'}</button></form>}
 {msg&&<p className="note">{msg}</p>}
 <table><thead><tr><th>Date</th><th>Kind</th><th>Party</th><th>Invoice no</th><th>Total</th>{admin&&<th>Profit</th>}<th>Photo</th></tr></thead>
 <tbody>{invoices.map(i=><tr key={i.id}><td>{i.date}</td><td>{i.kind}</td><td>{i.party_name}</td><td>{i.invoice_no}</td><td>{inr(i.total)}</td>{admin&&<td>{i.kind==='sales'?inr(i.profit):''}</td>}
 <td>{i.photo_url&&(admin||i.kind==='sales')?(urls[i.id]?<a href={urls[i.id]} target="_blank" rel="noreferrer">View photo</a>:'Photo…'):''}</td></tr>)}</tbody></table></div>}
function Scanner({products,admin,reload}){const[code,setCode]=useState('');const[found,setFound]=useState(null);const[qty,setQty]=useState(1);
 const[addDaily,setAddDaily]=useState(true);const[busy,setBusy]=useState(false);const[msg,setMsg]=useState('');
 const videoRef=useRef();const controlsRef=useRef();
 function lookup(c){setCode(c);setFound(products.find(p=>String(p.barcode)===String(c).trim())||null)}
 async function camera(){const{BrowserMultiFormatReader}=await import('@zxing/browser');const reader=new BrowserMultiFormatReader();
  controlsRef.current=await reader.decodeFromVideoDevice(undefined,videoRef.current,(res)=>{if(res){lookup(res.getText());controlsRef.current?.stop()}})}
 async function record(){if(!found||busy)return;setBusy(true);setMsg('');
  const total=found.selling_price*qty,profit=(found.selling_price-found.cost_price)*qty;
  try{
   const{error}=await sb.from('products').update({stock:found.stock-qty}).eq('id',found.id);
   if(error)throw new Error('Stock update failed: '+error.message);
   const{error:e2}=await sb.from('invoices').insert({kind:'sales',party_name:'Retail counter',date:today(),total,profit,items:[{name:found.name,qty,rate:found.selling_price}]});
   if(e2)throw new Error('Stock deducted, but sale bill save failed: '+e2.message);
   if(addDaily)await addToDaily(today(),'retail',total,profit);
   setMsg('Sale recorded: '+inr(total)+(addDaily?" — added to today's retail daily sales.":' — bill/stock only, NOT added to daily sales.'));
   setFound({...found,stock:found.stock-qty});reload();
  }catch(err){setMsg(err.message);reload()}finally{setBusy(false)}}
 return <div className="card"><h2>Barcode Scanner</h2><p className="note">USB scanner: click box and scan (types + Enter). Or use phone camera.</p>
 <input autoFocus placeholder="Scan barcode here" value={code} onChange={e=>lookup(e.target.value)}/>
 <button onClick={camera}>Open camera scanner</button><video ref={videoRef} style={{width:'100%',maxWidth:420}}/>
 {code&&!found&&<p className="red">Product not found for {code}. Add it in Inventory with this barcode.</p>}
 {found&&<div className="card"><h3>{found.name}</h3><p>Selling price: <b>{inr(found.selling_price)}</b>{found.mrp>0&&<> · MRP {inr(found.mrp)}</>} · Stock {found.stock}</p>
 {admin&&<><input type="number" min="1" value={qty} onChange={e=>setQty(+e.target.value)}/>
 <label><input type="checkbox" checked={addDaily} onChange={e=>setAddDaily(e.target.checked)}/> Add to today's retail daily sales (counts profit once — uncheck only if you will include this sale in tonight's retail total yourself)</label>
 <button disabled={busy} onClick={record}>{busy?'Recording…':'Record retail sale'}</button></>}</div>}
 {msg&&<p className="note">{msg}</p>}
 </div>}
function FixedExpense({e,reload}){const[amount,setAmount]=useState(e.amount);const[msg,setMsg]=useState('');
 return <tr><td>{e.category}</td><td><input type="number" value={amount} onChange={ev=>setAmount(ev.target.value)}/></td>
 <td><button onClick={async()=>{const{error}=await sb.from('expenses').update({amount:+amount}).eq('id',e.id);setMsg(error?error.message:'Saved');reload()}}>Save</button> {msg}</td></tr>}
function Expenses({expenses,admin,reload}){const[date,setDate]=useState(today());const[category,setCategory]=useState('');const[amount,setAmount]=useState('');const[msg,setMsg]=useState('');
 const month=today().slice(0,7);
 const fixed=expenses.filter(e=>e.is_fixed);
 const other=expenses.filter(e=>!e.is_fixed&&e.date?.startsWith(month)).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 return <div className="card"><h2>Expenses</h2>
 <h3>Fixed monthly expenses — {inr(fixed.reduce((x,e)=>x+ +e.amount,0))}/month</h3>
 <p className="note">These monthly amounts are deducted every month in dashboard/reports. Editing an amount changes it for all months shown.</p>
 <table><thead><tr><th>Expense</th><th>Amount ₹/month</th><th></th></tr></thead>
 <tbody>{fixed.map(e=><FixedExpense key={e.id+'-'+e.amount} e={e} reload={reload}/>)}</tbody></table>
 <h3>Other expenses (this month) — {inr(other.reduce((x,e)=>x+ +e.amount,0))}</h3>
 {admin&&<form onSubmit={async e=>{e.preventDefault();const{error}=await sb.from('expenses').insert({date,category,amount:+amount,is_fixed:false});
   setMsg(error?error.message:'Expense added.');if(!error){setCategory('');setAmount('')}reload()}}>
 <input type="date" value={date} onChange={e=>setDate(e.target.value)}/>
 <input placeholder="Category / name (e.g. Electricity bill, Transport, Tea)" value={category} onChange={e=>setCategory(e.target.value)} required/>
 <input type="number" placeholder="Amount ₹" value={amount} onChange={e=>setAmount(e.target.value)} required/><button>Add expense</button></form>}
 {msg&&<p className="note">{msg}</p>}
 <table><thead><tr><th>Date</th><th>Category</th><th>Amount</th>{admin&&<th></th>}</tr></thead>
 <tbody>{other.map(e=><tr key={e.id}><td>{e.date}</td><td>{e.category}</td><td>{inr(e.amount)}</td>
 {admin&&<td><button onClick={async()=>{if(!confirm(`Delete expense "${e.category}" ${inr(e.amount)} on ${e.date}?`))return;
   const{error}=await sb.from('expenses').delete().eq('id',e.id);setMsg(error?error.message:'Deleted.');reload()}}>Delete</button></td>}</tr>)}</tbody></table></div>}
function Parties({parties,admin,reload}){const[name,setName]=useState('');const[type,setType]=useState('customer');const[phone,setPhone]=useState('');
 return <div className="card"><h2>Customers / Suppliers</h2>{admin&&<form onSubmit={async e=>{e.preventDefault();await sb.from('parties').insert({name,type,phone});reload()}}>
 <input placeholder="Name" value={name} onChange={e=>setName(e.target.value)} required/><select value={type} onChange={e=>setType(e.target.value)}><option>customer</option><option>supplier</option></select>
 <input placeholder="Phone" value={phone} onChange={e=>setPhone(e.target.value)}/><button>Add</button></form>}
 <table><tbody>{parties.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.type}</td><td>{p.phone}</td></tr>)}</tbody></table></div>}
function Dues({dues,admin,reload}){const[name,setName]=useState('');const[amt,setAmt]=useState('');const[date,setDate]=useState('');
 return <div className="card"><h2>Udhaar / Dues</h2>{admin&&<form onSubmit={async e=>{e.preventDefault();await sb.from('dues').insert({party_name:name,amount:+amt,due_date:date||null});reload()}}>
 <input placeholder="Party" value={name} onChange={e=>setName(e.target.value)} required/><input type="number" placeholder="Amount ₹" value={amt} onChange={e=>setAmt(e.target.value)} required/>
 <input type="date" value={date} onChange={e=>setDate(e.target.value)}/><button>Add due</button></form>}
 <table><tbody>{dues.map(d=><tr key={d.id}><td>{d.party_name}</td><td>{inr(d.amount)}</td><td>{d.due_date}</td><td>{d.paid?'Paid':'Pending'}</td>
 <td>{admin&&!d.paid&&<button onClick={async()=>{await sb.from('dues').update({paid:true}).eq('id',d.id);reload()}}>Mark paid</button>}</td></tr>)}</tbody></table></div>}
// --- Reports date helpers (local dates, YYYY-MM-DD strings compare correctly) ---
const pad2=n=>String(n).padStart(2,'0');
const dateStr=d=>`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;
const parseDate=s=>{const[y,m,d]=String(s||'').split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const addDays=(s,n)=>{const d=parseDate(s);d.setDate(d.getDate()+n);return dateStr(d)};
const monthStart=s=>`${String(s).slice(0,7)}-01`;
const monthEnd=s=>{const d=parseDate(monthStart(s));return dateStr(new Date(d.getFullYear(),d.getMonth()+1,0))};
const shiftMonth=(s,n)=>{const d=parseDate(monthStart(s));return dateStr(new Date(d.getFullYear(),d.getMonth()+n,1))};
const monthLabel=m=>parseDate(monthStart(m)).toLocaleDateString('en-IN',{month:'long',year:'numeric'});
// Fixed expenses are monthly: charge the share of each calendar month that
// falls inside the range (a full month = the full monthly amount).
function fixedForRange(from,to,monthly){
 let total=0,cur=monthStart(from);
 while(cur<=to){
  const end=monthEnd(cur),lo=from>cur?from:cur,hi=to<end?to:end;
  const daysInMonth=parseDate(end).getDate();
  const overlap=Math.round((parseDate(hi)-parseDate(lo))/86400000)+1;
  total+=monthly*overlap/daysInMonth;
  cur=shiftMonth(cur,1);
 }
 return total;
}
function Reports({sales,expenses,invoices,products}){
 const now=today();
 const[from,setFrom]=useState(monthStart(now));
 const[to,setTo]=useState(now);
 const[preset,setPreset]=useState('This month');
 const fixedMonthly=expenses.filter(e=>e.is_fixed).reduce((x,e)=>x+ +e.amount,0);
 // Months that actually have data, so imported past months (e.g. November)
 // are one click away even when the current month is still empty.
 const dataDates=[...sales.map(s=>s.date),...expenses.filter(e=>!e.is_fixed).map(e=>e.date),...invoices.map(i=>i.date)].filter(Boolean).sort();
 const months=[...new Set(dataDates.map(d=>d.slice(0,7)))].sort().reverse();
 const apply=(label,f,t)=>{setPreset(label);setFrom(f);setTo(t)};
 const presets=[
  ['Today',now,now],
  ['Last 7 days',addDays(now,-6),now],
  ['This month',monthStart(now),now],
  ['Last month',shiftMonth(now,-1),monthEnd(shiftMonth(now,-1))],
  ['Last 30 days',addDays(now,-29),now],
  ...(dataDates.length?[['All data',dataDates[0],dataDates[dataDates.length-1]]]:[]),
 ];
 const valid=from&&to&&from<=to;
 const inRange=d=>valid&&d&&d>=from&&d<=to;
 const rangeSales=sales.filter(s=>inRange(s.date));
 const sumSales=a=>a.reduce((x,s)=>x+ +s.total_sales,0);
 const sumMargin=a=>a.reduce((x,s)=>x+ +s.total_sales*+s.margin_pct/100,0);
 const totalSales=sumSales(rangeSales),grossProfit=sumMargin(rangeSales);
 const otherExp=expenses.filter(e=>!e.is_fixed&&inRange(e.date)).reduce((x,e)=>x+ +e.amount,0);
 const fixedExp=valid?fixedForRange(from,to,fixedMonthly):0;
 const totalExp=fixedExp+otherExp,net=grossProfit-totalExp;
 const days=valid?Math.round((parseDate(to)-parseDate(from))/86400000)+1:0;
 const channels=[['retail','Retail counter'],['distribution','Distribution']].map(([key,label])=>{
  const rows=rangeSales.filter(s=>s.channel===key);
  return{key,label,sales:sumSales(rows),profit:sumMargin(rows),days:new Set(rows.map(s=>s.date)).size};
 });
 const byDay={};
 for(const s of rangeSales){
  const r=byDay[s.date]||(byDay[s.date]={date:s.date,retail:0,distribution:0,total:0,margin:0});
  if(s.channel==='retail')r.retail+=+s.total_sales;else if(s.channel==='distribution')r.distribution+=+s.total_sales;
  r.total+=+s.total_sales;r.margin+=+s.total_sales*+s.margin_pct/100;
 }
 const dayRows=Object.values(byDay).sort((a,b)=>a.date.localeCompare(b.date));
 const rangeBills=invoices.filter(i=>i.kind==='sales'&&inRange(i.date));
 return <div className="card"><h2>Reports</h2>
 <p>Stock value at cost: {inr(products.reduce((x,p)=>x+p.stock*p.cost_price,0))}</p>
 <h3>Date range</h3>
 <div className="presetrow">
  <label>From <input type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPreset('Custom')}}/></label>
  <label>To <input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPreset('Custom')}}/></label>
  <label>Month <select value={months.includes(from?.slice(0,7))&&from===monthStart(from)&&to===monthEnd(from)?from.slice(0,7):''}
    onChange={e=>{const m=e.target.value;if(m)apply(monthLabel(m),monthStart(m),monthEnd(m))}}>
   <option value="">Select month…</option>
   {months.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}
  </select></label>
 </div>
 <div className="presetrow">
  {presets.map(([label,f,t])=><button key={label} type="button" className={preset===label?'':'ghost'} onClick={()=>apply(label,f,t)}>{label}</button>)}
 </div>
 {!valid?<p className="note">⚠ Choose a valid date range — the From date must be on or before the To date.</p>:<>
 <p className="note">Showing <b>{from}</b> to <b>{to}</b> ({days} day{days===1?'':'s'}{preset?`, ${preset}`:''}). Sales and profit come from the daily-sales entries (Retail / Distribution tabs, including imported MyBillBook bills added to daily sales).</p>
 <div className="grid reportstats">
  <div className="card">Total sales<h3>{inr(totalSales)}</h3>{days?<>Avg {inr(totalSales/days)}/day</>:null}</div>
  <div className="card">Gross profit (margin)<h3>{inr(grossProfit)}</h3>{totalSales?<>{(grossProfit/totalSales*100).toFixed(1)}% of sales</>:'No sales in range'}</div>
  <div className="card">Expenses<h3>{inr(totalExp)}</h3>Fixed {inr(fixedExp)} + Other {inr(otherExp)}</div>
  <div className="card big">Net profit<h2 className={net>=0?'green':'red'}>{inr(net)}</h2></div>
 </div>
 <p className="note">Fixed expenses ({inr(fixedMonthly)}/month) are charged for the share of the month inside the selected range — a full calendar month charges the full amount. Other expenses are counted on their actual dates.</p>
 <h3>Channel split</h3>
 <div className="tablewrap"><table><thead><tr><th>Channel</th><th>Sales</th><th>Share</th><th>Gross profit</th><th>Margin %</th><th>Days with sales</th></tr></thead><tbody>
 {channels.map(c=><tr key={c.key}><td>{c.label}</td><td>{inr(c.sales)}</td><td>{totalSales?(c.sales/totalSales*100).toFixed(1)+'%':'—'}</td><td>{inr(c.profit)}</td><td>{c.sales?(c.profit/c.sales*100).toFixed(1)+'%':'—'}</td><td>{c.days}</td></tr>)}
 <tr><td><b>Total</b></td><td><b>{inr(totalSales)}</b></td><td><b>{totalSales?'100%':'—'}</b></td><td><b>{inr(grossProfit)}</b></td><td><b>{totalSales?(grossProfit/totalSales*100).toFixed(1)+'%':'—'}</b></td><td><b>{dayRows.length}</b></td></tr>
 </tbody></table></div>
 <p className="note">Expenses and net profit are shown for the whole business above; they are not split between channels.</p>
 <h3>Day-wise sales in range</h3>
 {dayRows.length?<div className="tablewrap"><table><thead><tr><th>Date</th><th>Retail</th><th>Distribution</th><th>Total sales</th><th>Gross profit</th></tr></thead><tbody>
 {dayRows.map(r=><tr key={r.date}><td>{r.date}</td><td>{inr(r.retail)}</td><td>{inr(r.distribution)}</td><td>{inr(r.total)}</td><td>{inr(r.margin)}</td></tr>)}
 </tbody></table></div>:<p className="note">No daily-sales entries in this range. If you imported a MyBillBook report for these dates, check the sales-bills line below — and that “add to daily sales” was ticked during import.</p>}
 <p>Sales bills in range (record only — already counted in daily sales when the "add to daily sales" box was ticked; do not add again): {rangeBills.length} bill(s), {inr(rangeBills.reduce((x,i)=>x+ +i.total,0))} sales, {inr(rangeBills.reduce((x,i)=>x+ +i.profit,0))} profit.</p>
 </>}
 <h3>Month-wise summary (all data)</h3>
 <div className="tablewrap"><table><thead><tr><th>Month</th><th>Sales</th><th>Margin</th><th>Expenses</th><th>Net</th><th></th></tr></thead><tbody>
 {months.map(m=>{const ms=sales.filter(s=>s.date?.startsWith(m));const mg=sumMargin(ms);
 const ex=fixedMonthly+expenses.filter(e=>!e.is_fixed&&e.date?.startsWith(m)).reduce((x,e)=>x+ +e.amount,0);
 return <tr key={m}><td>{monthLabel(m)}</td><td>{inr(sumSales(ms))}</td><td>{inr(mg)}</td><td>{inr(ex)}</td><td>{inr(mg-ex)}</td>
 <td><button type="button" className="ghost" onClick={()=>apply(monthLabel(m),monthStart(m),monthEnd(m))}>View</button></td></tr>})}
 </tbody></table></div>
 {!months.length&&<p className="note">No sales, expenses or invoices yet.</p>}
 </div>}
createRoot(document.getElementById('root')).render(<App/>);
