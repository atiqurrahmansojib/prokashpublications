import { useState, useMemo, useEffect } from "react";
import { db } from "./firebase";
import {
  collection, addDoc, updateDoc, deleteDoc, setDoc,
  doc, onSnapshot, serverTimestamp, query, orderBy, getDoc
} from "firebase/firestore";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";

const auth = getAuth();
const CATEGORIES_RAW = ["Fiction","Non-Fiction","Science","History","Technology","Biography","Children","Religion","Poetry","Drama","Others"];
const CATEGORIES = ["All",...CATEGORIES_RAW];
const PAYMENTS = ["Cash","bKash","Nagad","Rocket","Bank Transfer","Card"];
const formatTaka = (n) => `৳${Number(n||0).toLocaleString()}`;

// ── Bangla + English search normalizer ───────────────────────────────────────
const normalize = (str="") => str.toLowerCase().trim();
const searchMatch = (text="", query="") => {
  if(!query.trim()) return true;
  return normalize(text).includes(normalize(query));
};

// ── Today's date in Bangla format ─────────────────────────────────────────────
const getTodayBangla = () => new Date().toLocaleDateString("bn-BD",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
const getTodayEnglish = () => new Date().toLocaleDateString("en-BD",{weekday:"long",year:"numeric",month:"long",day:"numeric"});

// ── Invoice HTML ──────────────────────────────────────────────────────────────
const generateInvoiceHTML = (sale) => `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Invoice #${sale.invoiceNo}</title>
<style>
  *{box-sizing:border-box}body{font-family:Georgia,serif;max-width:740px;margin:30px auto;color:#1a1a2e;padding:24px;background:#fff}
  .hdr{text-align:center;border-bottom:3px double #b8962e;padding-bottom:16px;margin-bottom:16px}
  .pub{font-size:24px;font-weight:bold;color:#b8962e;letter-spacing:2px}.sub{font-size:12px;color:#666;margin-top:4px}
  .meta{display:flex;justify-content:space-between;margin:16px 0;font-size:13px;flex-wrap:wrap;gap:8px}
  .cust{background:#f9f6ee;padding:12px 16px;border-radius:6px;margin:14px 0;font-size:13px}
  table{width:100%;border-collapse:collapse;margin:16px 0}
  th{background:#1a1a2e;color:#e2c97e;padding:10px;text-align:left;font-size:13px}
  td{padding:9px 10px;border-bottom:1px solid #eee;font-size:13px}
  .tot{font-weight:bold;font-size:14px;border-top:2px solid #1a1a2e}
  .ftr{text-align:center;margin-top:30px;font-size:11px;color:#999;border-top:1px solid #ddd;padding-top:12px}
  .stamp{display:inline-block;border:2px solid #27ae60;color:#27ae60;padding:4px 18px;border-radius:4px;transform:rotate(-5deg);font-size:16px;font-weight:bold;margin-top:8px}
  @media print{body{margin:0;padding:16px}}
</style></head><body>
<div class="hdr"><div class="pub">📚 PROKASH PUBLICATIONS</div><div class="sub">Dhaka, Bangladesh | prokash@publisher.com | +880-1700-000000</div></div>
<div class="meta"><div><strong>Invoice:</strong> #${sale.invoiceNo}<br><strong>Date:</strong> ${sale.date}</div><div><strong>Payment:</strong> ${sale.paymentMethod}<br><strong>Status:</strong> <span style="color:#27ae60;font-weight:bold">✓ PAID</span></div></div>
<div class="cust"><strong>Customer:</strong> ${sale.customerName} &nbsp;|&nbsp; <strong>Phone:</strong> ${sale.customerPhone}${sale.customerAddress?` &nbsp;|&nbsp; <strong>Address:</strong> ${sale.customerAddress}`:""}</div>
<table><tr><th>Book Title</th><th>Author</th><th>Edition</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr>
${sale.items.map(i=>`<tr><td>${i.title}</td><td>${i.author}</td><td>${i.edition||"-"}</td><td>${i.qty}</td><td>৳${Number(i.unitPrice).toLocaleString()}</td><td>৳${Number(i.qty*i.unitPrice).toLocaleString()}</td></tr>`).join("")}
<tr class="tot"><td colspan="5" style="text-align:right;padding:10px">Grand Total:</td><td style="padding:10px;color:#27ae60">৳${Number(sale.total).toLocaleString()}</td></tr></table>
<div style="text-align:center"><div class="stamp">✓ PAID</div></div>
<div class="ftr">Thank you! • Non-returnable after 7 days • Prokash Publications</div>
<script>window.onload=()=>setTimeout(()=>window.print(),400)</script></body></html>`;

const printInvoice = (sale) => { const w=window.open("","_blank","width=800,height=600"); w.document.write(generateInvoiceHTML(sale)); w.document.close(); };
const downloadCSV = (rows,filename) => { const csv=rows.map(r=>r.map(c=>`"${String(c??"").replace(/"/g,'""')}"`).join(",")).join("\n"); const a=Object.assign(document.createElement("a"),{href:URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"})),download:filename}); a.click(); URL.revokeObjectURL(a.href); };

const BarChart = ({data,color="#b8962e"}) => {
  if(!data||!data.length) return null;
  const max=Math.max(...data.map(d=>d.value),1);
  return(<div style={{display:"flex",alignItems:"flex-end",gap:5,height:110,padding:"0 2px"}}>
    {data.map((d,i)=>(<div key={i} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
      <div style={{fontSize:10,color:"#777",fontWeight:600,textAlign:"center"}}>{d.value>0?formatTaka(d.value):""}</div>
      <div style={{width:"100%",background:color,borderRadius:"4px 4px 0 0",height:`${Math.max(4,(d.value/max)*85)}px`,transition:"height .4s ease",minHeight:d.value>0?5:2,opacity:.88}}/>
      <div style={{fontSize:10,color:"#555",textAlign:"center",fontWeight:600}}>{d.label}</div>
    </div>))}
  </div>);
};

export default function App() {
  const [user,setUser]=useState(null);
  const [authLoading,setAuthLoading]=useState(true);
  const [loginEmail,setLoginEmail]=useState("");
  const [loginPassword,setLoginPassword]=useState("");
  const [loginError,setLoginError]=useState("");
  const [loginLoading,setLoginLoading]=useState(false);
  const [books,setBooks]=useState([]);
  const [salesHistory,setSalesHistory]=useState([]);
  const [customers,setCustomers]=useState([]);
  const [settings,setSettings]=useState({lowStockThreshold:50,autoLogoutMins:30});
  const [loading,setLoading]=useState(true);
  const [activeTab,setActiveTab]=useState("dashboard");
  const [search,setSearch]=useState("");
  const [activeCategory,setActiveCategory]=useState("All");
  const [lowStockPopup,setLowStockPopup]=useState(false);
  const [notification,setNotification]=useState(null);
  const [showAddBook,setShowAddBook]=useState(false);
  const [editBook,setEditBook]=useState(null);
  const [newBook,setNewBook]=useState({title:"",author:"",category:"Fiction",edition:"1st",stock:"",price:"",discount:"",description:"",image:""});
  const [imagePreview,setImagePreview]=useState("");
  const [addStockModal,setAddStockModal]=useState(null);
  const [addStockQty,setAddStockQty]=useState("");
  const [cart,setCart]=useState([]);
  const [sellForm,setSellForm]=useState({customerName:"",customerPhone:"",customerAddress:"",paymentMethod:"Cash"});
  const [showCart,setShowCart]=useState(false);
  const [cardQtys,setCardQtys]=useState({});
  const [custSearch,setCustSearch]=useState("");
  const [invoicePopup,setInvoicePopup]=useState(null);
  const [salesSearch,setSalesSearch]=useState("");
  const [salesDateFrom,setSalesDateFrom]=useState("");
  const [salesDateTo,setSalesDateTo]=useState("");
  const [showSettings,setShowSettings]=useState(false);
  const [thresholdInput,setThresholdInput]=useState("50");
  const [todayBangla]=useState(getTodayBangla());
  const [todayEnglish]=useState(getTodayEnglish());
  const [autoLogoutInput,setAutoLogoutInput]=useState("30");
  const [logoutWarning,setLogoutWarning]=useState(false);
  const [logoutCountdown,setLogoutCountdown]=useState(120);

  const notify=(msg,type="success")=>{setNotification({msg,type});setTimeout(()=>setNotification(null),3200);};

  useEffect(()=>{ const u=onAuthStateChanged(auth,u=>{setUser(u);setAuthLoading(false);}); return u; },[]);

  const handleLogin=async(e)=>{
    e.preventDefault(); setLoginLoading(true); setLoginError("");
    try{await signInWithEmailAndPassword(auth,loginEmail,loginPassword);}
    catch{setLoginError("Incorrect email or password.");}
    setLoginLoading(false);
  };
  const handleLogout=async()=>{if(window.confirm("Log out?"))await signOut(auth);};

  // ── Auto-logout on inactivity ───────────────────────────────────────────────
  useEffect(()=>{
    if(!user)return;
    const timeoutMins=settings.autoLogoutMins||30;
    const warnAt=120; // warn 2 minutes before
    let logoutTimer=null;
    let warnTimer=null;
    let countdownInterval=null;

    const resetTimers=()=>{
      clearTimeout(logoutTimer);
      clearTimeout(warnTimer);
      clearInterval(countdownInterval);
      setLogoutWarning(false);
      setLogoutCountdown(warnAt);

      warnTimer=setTimeout(()=>{
        setLogoutWarning(true);
        setLogoutCountdown(warnAt);
        countdownInterval=setInterval(()=>{
          setLogoutCountdown(p=>{
            if(p<=1){clearInterval(countdownInterval);return 0;}
            return p-1;
          });
        },1000);
      },(timeoutMins*60-warnAt)*1000);

      logoutTimer=setTimeout(()=>{
        signOut(auth);
      },timeoutMins*60*1000);
    };

    const events=["mousemove","mousedown","keydown","touchstart","scroll","click"];
    events.forEach(e=>window.addEventListener(e,resetTimers,{passive:true}));
    resetTimers();

    return()=>{
      clearTimeout(logoutTimer);
      clearTimeout(warnTimer);
      clearInterval(countdownInterval);
      events.forEach(e=>window.removeEventListener(e,resetTimers));
    };
  },[user,settings.autoLogoutMins]);

  useEffect(()=>{
    if(!user)return;
    const unsubs=[];
    unsubs.push(onSnapshot(query(collection(db,"books"),orderBy("createdAt","desc")),snap=>{
      const data=snap.docs.map(d=>({id:d.id,...d.data()}));
      setBooks(data); setLoading(false);
      if(data.some(b=>(b.stock||0)<(settings.lowStockThreshold||50)))setLowStockPopup(true);
    },err=>{console.error(err);setLoading(false);}));
    unsubs.push(onSnapshot(query(collection(db,"sales"),orderBy("createdAt","desc")),snap=>setSalesHistory(snap.docs.map(d=>({id:d.id,...d.data()}))),console.error));
    unsubs.push(onSnapshot(query(collection(db,"customers"),orderBy("name","asc")),snap=>setCustomers(snap.docs.map(d=>({id:d.id,...d.data()}))),console.error));
    getDoc(doc(db,"settings","main")).then(d=>{if(d.exists())setSettings(d.data());});
    return()=>unsubs.forEach(u=>u());
  },[user,settings.lowStockThreshold]);

  const lowStockBooks=useMemo(()=>books.filter(b=>(b.stock||0)<(settings.lowStockThreshold||50)),[books,settings]);
  const totalStock=useMemo(()=>books.reduce((s,b)=>s+(b.stock||0),0),[books]);
  const totalValue=useMemo(()=>books.reduce((s,b)=>s+(b.stock||0)*(b.discount||0),0),[books]);
  const totalRevenue=useMemo(()=>salesHistory.reduce((s,x)=>s+(x.total||0),0),[salesHistory]);
  const cartTotal=useMemo(()=>cart.reduce((s,i)=>s+i.qty*(i.unitPrice||0),0),[cart]);

  // ── Bangla + English search ─────────────────────────────────────────────────
  const filteredBooks=useMemo(()=>books.filter(b=>{
    const matchSearch=!search||searchMatch(b.title,search)||searchMatch(b.author,search)||searchMatch(b.description||"",search);
    return matchSearch&&(activeCategory==="All"||b.category===activeCategory);
  }),[books,search,activeCategory]);

  const filteredSales=useMemo(()=>salesHistory.filter(s=>{
    const m=!salesSearch||searchMatch(s.invoiceNo||"",salesSearch)||searchMatch(s.customerName||"",salesSearch)||s.items?.some(i=>searchMatch(i.title||"",salesSearch));
    let md=true;
    if(salesDateFrom||salesDateTo){const sd=s.createdAt?.toDate?s.createdAt.toDate():new Date(s.date||0);if(salesDateFrom)md=md&&sd>=new Date(salesDateFrom);if(salesDateTo)md=md&&sd<=new Date(salesDateTo+"T23:59:59");}
    return m&&md;
  }),[salesHistory,salesSearch,salesDateFrom,salesDateTo]);

  const filteredCustomers=useMemo(()=>customers.filter(c=>!custSearch||searchMatch(c.name||"",custSearch)||c.phone?.includes(custSearch)),[customers,custSearch]);
  const chartData=useMemo(()=>{const days=[];for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const label=d.toLocaleDateString("en-BD",{weekday:"short"});const ds=d.toISOString().slice(0,10);const value=salesHistory.filter(s=>{const sd=s.createdAt?.toDate?s.createdAt.toDate():new Date(s.date||0);return sd.toISOString().slice(0,10)===ds;}).reduce((sum,s)=>sum+(s.total||0),0);days.push({label,value});}return days;},[salesHistory]);
  const todaySales=useMemo(()=>{const ds=new Date().toISOString().slice(0,10);return salesHistory.filter(s=>{const sd=s.createdAt?.toDate?s.createdAt.toDate():new Date(s.date||0);return sd.toISOString().slice(0,10)===ds;});},[salesHistory]);
  const todayRevenue=useMemo(()=>todaySales.reduce((s,x)=>s+(x.total||0),0),[todaySales]);

  const openAddModal=()=>{setNewBook({title:"",author:"",category:"Fiction",edition:"1st",stock:"",price:"",discount:"",description:"",image:""});setImagePreview("");setEditBook(null);setShowAddBook(true);};
  const openEditModal=(book)=>{setNewBook({...book});setImagePreview(book.image||"");setEditBook(book.id);setShowAddBook(true);};
  const handleSaveBook=async()=>{
    if(!newBook.title?.trim()||!newBook.author?.trim()){notify("Title and Author required","error");return;}
    const bd={title:newBook.title.trim(),author:newBook.author.trim(),category:newBook.category,edition:newBook.edition||"1st",stock:Number(newBook.stock)||0,price:Number(newBook.price)||0,discount:Number(newBook.discount)||0,description:newBook.description||"",image:newBook.image||""};
    try{if(editBook){await updateDoc(doc(db,"books",editBook),bd);notify("Book updated!");}else{await addDoc(collection(db,"books"),{...bd,createdAt:serverTimestamp()});notify("Book added!");}setShowAddBook(false);setEditBook(null);}
    catch(err){console.error(err);notify("Failed to save","error");}
  };
  const handleDeleteBook=async(id)=>{if(!window.confirm("Delete this book?"))return;try{await deleteDoc(doc(db,"books",id));notify("Deleted");}catch{notify("Failed","error");}};
  const handleAddStock=async()=>{const qty=parseInt(addStockQty)||0;if(qty<1){notify("Enter valid quantity","error");return;}try{await updateDoc(doc(db,"books",addStockModal.id),{stock:(addStockModal.stock||0)+qty});notify(`Added ${qty} copies`);setAddStockModal(null);setAddStockQty("");}catch{notify("Failed","error");}};
  const addToCart=(book,qty=1)=>{const safeQty=Math.max(1,Math.min(qty,book.stock||1));setCart(prev=>{const ex=prev.find(i=>i.id===book.id);if(ex)return prev.map(i=>i.id===book.id?{...i,qty:Math.min(i.qty+safeQty,book.stock)}:i);return[...prev,{...book,qty:safeQty,unitPrice:book.discount||0}];});notify(`✅ "${book.title}" ×${safeQty} added to cart — tap 🛒 to checkout`);};
  const updateCartQty=(id,qty)=>{if(qty<1){setCart(p=>p.filter(i=>i.id!==id));return;}setCart(p=>p.map(i=>i.id===id?{...i,qty}:i));};
  const completeSale=async()=>{
    // customer info is optional
    if(!cart.length){notify("Cart is empty","error");return;}
    for(const item of cart){const b=books.find(b=>b.id===item.id);if(!b||b.stock<item.qty){notify(`Not enough stock: "${item.title}"`,"error");return;}}
    const invoiceNo=`INV-${Date.now()}`;
    const sale={invoiceNo,date:new Date().toLocaleDateString("en-BD",{year:"numeric",month:"long",day:"numeric"}),...sellForm,items:cart.map(i=>({title:i.title,author:i.author,edition:i.edition||"-",qty:i.qty,unitPrice:i.unitPrice})),total:cartTotal,createdAt:serverTimestamp()};
    try{
      await addDoc(collection(db,"sales"),sale);
      for(const item of cart){const b=books.find(b=>b.id===item.id);await updateDoc(doc(db,"books",item.id),{stock:b.stock-item.qty});}
      if(sellForm.customerPhone){const cid=sellForm.customerPhone.replace(/\D/g,"");await setDoc(doc(db,"customers",cid),{name:sellForm.customerName,phone:sellForm.customerPhone,address:sellForm.customerAddress||"",lastPurchase:sale.date},{merge:true});}
      setCart([]);setShowCart(false);setSellForm({customerName:"",customerPhone:"",customerAddress:"",paymentMethod:"Cash"});setInvoicePopup(sale);notify("Sale complete! 🎉");
    }catch(err){console.error(err);notify("Failed","error");}
  };
  const saveSettings=async()=>{const t=parseInt(thresholdInput)||50;const al=parseInt(autoLogoutInput)||30;try{await setDoc(doc(db,"settings","main"),{lowStockThreshold:t,autoLogoutMins:al});setSettings({lowStockThreshold:t,autoLogoutMins:al});notify("Settings saved!");setShowSettings(false);}catch{notify("Failed","error");}};
  const handleDeleteCustomer=async(id)=>{if(!window.confirm("Delete?"))return;try{await deleteDoc(doc(db,"customers",id));notify("Deleted");}catch{notify("Failed","error");}};

  const tabs=[
    {id:"dashboard",label:"Dashboard",icon:"🏠"},
    {id:"books",    label:"Books",    icon:"📚"},
    {id:"sales",    label:"Sales",    icon:"📋"},
    {id:"customers",label:"Customers",icon:"👥"},
    {id:"reports",  label:"Reports",  icon:"📊"},
  ];

  const card=(color="#fff",border="1px solid #e0d8c8")=>({background:color,borderRadius:12,padding:22,border,boxShadow:"0 2px 14px rgba(0,0,0,.07)"});
  const btn=(bg="#1a1a2e",color="#e2c97e",pad="10px 18px")=>({background:bg,color,border:"none",padding:pad,borderRadius:8,cursor:"pointer",fontSize:14,fontFamily:"inherit",fontWeight:700,display:"flex",alignItems:"center",gap:6,transition:"opacity .15s"});
  const inp={width:"100%",padding:"12px 14px",border:"2px solid #e0d8c8",borderRadius:8,fontSize:15,fontFamily:"inherit",boxSizing:"border-box",outline:"none"};

  // ── LOADING ───────────────────────────────────────────────────────────────────
  if(authLoading)return(<div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:"100vh",background:"#f4f0e8",gap:16,fontFamily:"Georgia,serif"}}><div style={{fontSize:26,fontWeight:700,color:"#1a1a2e"}}>📚 PROKASH PUBLICATIONS</div><div style={{width:38,height:38,border:"4px solid #e0d8c8",borderTop:"4px solid #b8962e",borderRadius:"50%",animation:"spin 1s linear infinite"}}/><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style></div>);

  // ── LOGIN ────────────────────────────────────────────────────────────────────
  if(!user)return(
    <div style={{minHeight:"100vh",background:"linear-gradient(135deg,#1a1a2e 0%,#0f3460 100%)",display:"flex",alignItems:"center",justifyContent:"center",padding:16,fontFamily:"Georgia,serif"}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}*{box-sizing:border-box}input::placeholder{color:#bbb}`}</style>
      <div style={{background:"#fff",borderRadius:20,padding:44,width:"100%",maxWidth:420,boxShadow:"0 24px 60px rgba(0,0,0,.4)"}}>
        <div style={{textAlign:"center",marginBottom:34}}>
          <div style={{fontSize:56,marginBottom:12}}>📚</div>
          <div style={{fontSize:24,fontWeight:700,color:"#1a1a2e",letterSpacing:1}}>PROKASH PUBLICATIONS</div>
          <div style={{fontSize:14,color:"#888",marginTop:6}}>Publisher Management System</div>
        </div>
        <form onSubmit={handleLogin}>
          <div style={{marginBottom:16}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:6,fontWeight:700}}>Email</label>
            <input type="email" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} placeholder="your@email.com" required style={{...inp,border:"2px solid #e0d8c8",fontSize:16}}/>
          </div>
          <div style={{marginBottom:22}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:6,fontWeight:700}}>Password</label>
            <input type="password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} placeholder="••••••••" required style={{...inp,border:"2px solid #e0d8c8",fontSize:16}}/>
          </div>
          {loginError&&<div style={{background:"#fdecea",color:"#c0392b",padding:"11px 14px",borderRadius:8,fontSize:14,marginBottom:16}}>{loginError}</div>}
          <button type="submit" disabled={loginLoading} style={{...btn("#1a1a2e","#e2c97e","15px"),width:"100%",justifyContent:"center",fontSize:17,opacity:loginLoading?.6:1}}>{loginLoading?"Logging in…":"🔐 Login"}</button>
        </form>
        <div style={{textAlign:"center",fontSize:13,color:"#aaa",marginTop:20}}>Authorized personnel only</div>
      </div>
    </div>
  );

  if(loading)return(<div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:"100vh",background:"#f4f0e8",gap:16,fontFamily:"Georgia,serif"}}><div style={{fontSize:24,fontWeight:700,color:"#1a1a2e"}}>📚 PROKASH PUBLICATIONS</div><div style={{fontSize:15,color:"#888"}}>Loading from cloud…</div><div style={{width:38,height:38,border:"4px solid #e0d8c8",borderTop:"4px solid #b8962e",borderRadius:"50%",animation:"spin 1s linear infinite"}}/><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style></div>);

  // ── MAIN APP ─────────────────────────────────────────────────────────────────
  return(
    <div style={{fontFamily:"Georgia,serif",background:"#f4f0e8",minHeight:"100vh",color:"#1a1a2e"}}>
      <style>{`
        *{box-sizing:border-box}
        input::placeholder{color:#bbb}
        input[type=number]::-webkit-inner-spin-button{opacity:1}
        select option{background:#fff;color:#1a1a2e}
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:translateY(0)}}
        @keyframes slideUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
        .modal-anim{animation:slideUp .22s ease}
        .nav-tab{transition:all .2s;position:relative}
        .nav-tab:hover{background:rgba(184,150,46,.18)!important;color:#e2c97e!important}
        .nav-tab.active::after{content:"";position:absolute;bottom:0;left:0;right:0;height:3px;background:#b8962e;border-radius:2px 2px 0 0}
        @media(max-width:768px){
          .desktop-nav{display:none!important}
          .mobile-nav{display:flex!important}
          .grid2{grid-template-columns:1fr!important}
          .stat-grid{grid-template-columns:1fr 1fr!important}
          .books-grid{grid-template-columns:1fr 1fr!important}
          .hide-mobile{display:none!important}
        }
        @media(max-width:420px){
          .books-grid{grid-template-columns:1fr 1fr!important}
        }
        @media(min-width:769px){
          .mobile-nav{display:none!important}
        }
      `}</style>

      {/* TOAST */}
      {notification&&<div style={{position:"fixed",top:16,right:16,left:16,zIndex:9999,background:notification.type==="error"?"#c0392b":"#27ae60",color:"#fff",padding:"14px 22px",borderRadius:10,fontSize:15,boxShadow:"0 6px 24px rgba(0,0,0,.25)",animation:"fadeIn .3s ease",maxWidth:420,marginLeft:"auto"}}>{notification.msg}</div>}

      {/* AUTO-LOGOUT WARNING */}
      {logoutWarning&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.7)",zIndex:3000,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div className="modal-anim" style={{background:"#fff",borderRadius:20,padding:36,width:"100%",maxWidth:420,textAlign:"center",boxShadow:"0 16px 60px rgba(0,0,0,.4)"}}>
            <div style={{fontSize:52,marginBottom:12}}>⏱️</div>
            <div style={{fontSize:22,fontWeight:800,color:"#1a1a2e",marginBottom:8}}>Still there?</div>
            <div style={{fontSize:15,color:"#666",marginBottom:20}}>You'll be logged out automatically due to inactivity in</div>
            <div style={{fontSize:56,fontWeight:800,color:logoutCountdown<=30?"#c0392b":"#b8962e",marginBottom:8,fontVariantNumeric:"tabular-nums",lineHeight:1}}>
              {logoutCountdown>=60?`${Math.floor(logoutCountdown/60)}:${String(logoutCountdown%60).padStart(2,"0")}`:logoutCountdown}
            </div>
            <div style={{fontSize:13,color:"#aaa",marginBottom:28}}>{logoutCountdown>=60?"minutes":"seconds"}</div>
            <button onClick={()=>{setLogoutWarning(false);}}
              style={{background:"linear-gradient(135deg,#1a1a2e,#0f3460)",color:"#e2c97e",border:"none",padding:"14px 40px",borderRadius:12,cursor:"pointer",fontSize:16,fontWeight:800,fontFamily:"inherit",boxShadow:"0 4px 16px rgba(26,26,46,.3)",width:"100%"}}>
              ✅ Yes, Keep Me Logged In
            </button>
            <div style={{fontSize:12,color:"#ccc",marginTop:14}}>Any mouse move or keypress also resets the timer</div>
          </div>
        </div>
      )}

      {/* LOW STOCK POPUP */}
      {lowStockPopup&&lowStockBooks.length>0&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.6)",zIndex:2000,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div className="modal-anim" style={{background:"#fff",borderRadius:18,padding:28,width:"100%",maxWidth:480,maxHeight:"82vh",overflowY:"auto",boxShadow:"0 12px 50px rgba(0,0,0,.3)"}}>
            <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:20}}>
              <div style={{fontSize:38}}>⚠️</div>
              <div><div style={{fontSize:21,fontWeight:700,color:"#c0392b"}}>Low Stock Alert!</div><div style={{fontSize:14,color:"#888",marginTop:3}}>{lowStockBooks.length} book{lowStockBooks.length>1?"s are":" is"} below {settings.lowStockThreshold||50} copies</div></div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:22}}>
              {lowStockBooks.map(b=>(<div key={b.id} style={{display:"flex",alignItems:"center",gap:14,background:"#fff5f5",border:"1.5px solid #fcc",borderRadius:10,padding:"12px 16px"}}>
                <img src={b.image||`https://placehold.co/40x54/1a1a2e/e2c97e?text=📚`} alt="" style={{width:40,height:54,objectFit:"cover",borderRadius:5,flexShrink:0}} onError={e=>{e.target.src="https://placehold.co/40x54/1a1a2e/e2c97e?text=Book";}}/>
                <div style={{flex:1,minWidth:0}}><div style={{fontWeight:700,fontSize:15,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{b.title}</div><div style={{fontSize:13,color:"#666",marginTop:2}}>{b.author}</div></div>
                <div style={{background:"#c0392b",color:"#fff",borderRadius:8,padding:"6px 14px",fontWeight:700,fontSize:15,flexShrink:0}}>{b.stock} left</div>
              </div>))}
            </div>
            <button onClick={()=>setLowStockPopup(false)} style={{...btn("#1a1a2e","#e2c97e","14px 28px"),width:"100%",justifyContent:"center",fontSize:16}}>✓ Okay, Got It</button>
          </div>
        </div>
      )}

      {/* ── HEADER ──────────────────────────────────────────────────────────── */}
      <div style={{background:"linear-gradient(90deg,#1a1a2e 0%,#16213e 100%)",color:"#e2c97e",padding:"0 20px",borderBottom:"3px solid #b8962e",boxShadow:"0 2px 12px rgba(0,0,0,.2)"}}>
        <div style={{maxWidth:1400,margin:"0 auto",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
          {/* Logo */}
          <div style={{padding:"16px 0"}}>
            <div style={{fontSize:22,fontWeight:700,letterSpacing:1,display:"flex",alignItems:"center",gap:10}}>
              📚 <span>PROKASH PUBLICATIONS</span>
            </div>
            <div style={{fontSize:12,opacity:.6,marginTop:2}}>Publisher Management System ☁️</div>
          </div>

          {/* Date + Actions */}
          <div style={{display:"flex",alignItems:"center",gap:10,padding:"12px 0",flexWrap:"wrap"}}>
            {/* Today's date */}
            <div className="hide-mobile" style={{background:"rgba(184,150,46,.15)",border:"1px solid rgba(184,150,46,.3)",borderRadius:10,padding:"8px 16px",textAlign:"right"}}>
              <div style={{fontSize:13,fontWeight:700,color:"#e2c97e"}}>{todayEnglish}</div>
              <div style={{fontSize:12,opacity:.7,marginTop:1}}>{todayBangla}</div>
            </div>

            {/* Cart button */}
            {cart.length>0&&(
              <button onClick={()=>setShowCart(true)} style={{background:"#b8962e",color:"#1a1a2e",border:"none",padding:"9px 16px",borderRadius:9,cursor:"pointer",fontSize:14,fontWeight:700,display:"flex",alignItems:"center",gap:6}}>
                🛒 <span>{cart.length} item{cart.length>1?"s":""}</span>
                <span style={{background:"#1a1a2e",color:"#e2c97e",borderRadius:20,padding:"1px 7px",fontSize:12,marginLeft:2}}>{formatTaka(cartTotal)}</span>
              </button>
            )}

            {/* Low stock badge */}
            {lowStockBooks.length>0&&(
              <button onClick={()=>setLowStockPopup(true)} style={{background:"#c0392b",color:"#fff",border:"none",padding:"9px 14px",borderRadius:9,cursor:"pointer",fontSize:13,fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
                ⚠️ {lowStockBooks.length} Low Stock
              </button>
            )}

            {/* Settings */}
            <button onClick={()=>{setThresholdInput(String(settings.lowStockThreshold||50));setAutoLogoutInput(String(settings.autoLogoutMins||30));setShowSettings(true);}} style={{background:"rgba(255,255,255,.1)",color:"#e2c97e",border:"1px solid rgba(255,255,255,.2)",padding:"9px 14px",borderRadius:9,cursor:"pointer",fontSize:13,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
              ⚙️ Settings
            </button>

            {/* Logout */}
            <button onClick={handleLogout} style={{background:"rgba(255,255,255,.08)",color:"#e2c97e",border:"1px solid rgba(255,255,255,.15)",padding:"9px 14px",borderRadius:9,cursor:"pointer",fontSize:13,fontWeight:600,display:"flex",alignItems:"center",gap:5}}>
              🚪 Logout
            </button>
          </div>
        </div>

        {/* ── DESKTOP NAV ─────────────────────────────────────────────────── */}
        <div className="desktop-nav" style={{maxWidth:1400,margin:"0 auto",display:"flex",alignItems:"center",justifyContent:"space-between",borderTop:"1px solid rgba(255,255,255,.08)"}}>
          {/* Main tabs */}
          <div style={{display:"flex"}}>
            {tabs.map(t=>(
              <button key={t.id} onClick={()=>setActiveTab(t.id)}
                className={`nav-tab${activeTab===t.id?" active":""}`}
                style={{background:"transparent",color:activeTab===t.id?"#e2c97e":"#9aa0b0",border:"none",padding:"14px 22px",cursor:"pointer",fontSize:15,fontFamily:"inherit",fontWeight:700,whiteSpace:"nowrap",display:"flex",alignItems:"center",gap:7}}>
                <span style={{fontSize:17}}>{t.icon}</span> {t.label}
                {t.id==="books"&&books.length>0&&<span style={{background:"rgba(184,150,46,.25)",color:"#e2c97e",borderRadius:20,padding:"1px 8px",fontSize:11,marginLeft:2}}>{books.length}</span>}
                {t.id==="customers"&&customers.length>0&&<span style={{background:"rgba(184,150,46,.25)",color:"#e2c97e",borderRadius:20,padding:"1px 8px",fontSize:11,marginLeft:2}}>{customers.length}</span>}
                {t.id==="sales"&&todaySales.length>0&&<span style={{background:"#27ae60",color:"#fff",borderRadius:20,padding:"1px 8px",fontSize:11,marginLeft:2}}>+{todaySales.length} today</span>}
              </button>
            ))}
          </div>

          {/* Quick action buttons in navbar */}
          <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 0"}}>
            <button onClick={()=>{setActiveTab("books");openAddModal();}} style={{background:"#b8962e",color:"#1a1a2e",border:"none",padding:"8px 16px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
              + Add Book
            </button>
            <button onClick={()=>{setActiveTab("books");setShowCart(true);}} style={{background:"rgba(39,174,96,.2)",color:"#27ae60",border:"1px solid rgba(39,174,96,.4)",padding:"8px 16px",borderRadius:8,cursor:"pointer",fontSize:13,fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
              🛒 New Sale
            </button>
            <div style={{width:1,height:24,background:"rgba(255,255,255,.12)",margin:"0 4px"}}/>
            <div style={{fontSize:12,color:"#9aa0b0",display:"flex",alignItems:"center",gap:6}}>
              <span style={{width:8,height:8,background:"#27ae60",borderRadius:"50%",display:"inline-block"}}/>
              Cloud Synced
            </div>
          </div>
        </div>
      </div>

      {/* ── MOBILE BOTTOM NAV ────────────────────────────────────────────────── */}
      <div className="mobile-nav" style={{position:"fixed",bottom:0,left:0,right:0,background:"#16213e",borderTop:"2px solid #b8962e",zIndex:500,justifyContent:"space-around",padding:"5px 0",boxShadow:"0 -4px 16px rgba(0,0,0,.3)"}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>setActiveTab(t.id)} style={{background:"none",border:"none",color:activeTab===t.id?"#b8962e":"#7a8090",cursor:"pointer",fontSize:10,fontFamily:"inherit",fontWeight:700,display:"flex",flexDirection:"column",alignItems:"center",gap:2,padding:"4px 8px",flex:1}}>
            <span style={{fontSize:18}}>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ── PAGE CONTENT ─────────────────────────────────────────────────────── */}
      <div style={{padding:"22px 18px 100px",maxWidth:1400,margin:"0 auto"}}>

        {/* DASHBOARD */}
        {activeTab==="dashboard"&&(<div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20,flexWrap:"wrap",gap:10}}>
            <h2 style={{fontSize:26,margin:0,fontWeight:700}}>Dashboard</h2>
            <div style={{fontSize:14,color:"#666"}}>{todayEnglish}</div>
          </div>

          {/* Today's summary bar */}
          <div style={{background:"linear-gradient(90deg,#1a1a2e,#0f3460)",borderRadius:14,padding:"16px 22px",marginBottom:20,display:"flex",gap:24,flexWrap:"wrap",alignItems:"center",boxShadow:"0 4px 16px rgba(0,0,0,.15)"}}>
            <div style={{color:"#e2c97e"}}>
              <div style={{fontSize:12,opacity:.7,marginBottom:2}}>TODAY'S SALES</div>
              <div style={{fontSize:26,fontWeight:700}}>{todaySales.length} invoice{todaySales.length!==1?"s":""}</div>
            </div>
            <div style={{width:1,height:36,background:"rgba(255,255,255,.15)"}}/>
            <div style={{color:"#e2c97e"}}>
              <div style={{fontSize:12,opacity:.7,marginBottom:2}}>TODAY'S REVENUE</div>
              <div style={{fontSize:26,fontWeight:700}}>{formatTaka(todayRevenue)}</div>
            </div>
            <div style={{width:1,height:36,background:"rgba(255,255,255,.15)"}}/>
            <div style={{color:"#e2c97e"}}>
              <div style={{fontSize:12,opacity:.7,marginBottom:2}}>LOW STOCK BOOKS</div>
              <div style={{fontSize:26,fontWeight:700,color:lowStockBooks.length>0?"#e74c3c":"#27ae60"}}>{lowStockBooks.length}</div>
            </div>
            <div style={{marginLeft:"auto"}}>
              <button onClick={openAddModal} style={{background:"#b8962e",color:"#1a1a2e",border:"none",padding:"10px 20px",borderRadius:9,cursor:"pointer",fontSize:14,fontWeight:700}}>+ Add Book</button>
            </div>
          </div>

          {/* Stats grid */}
          <div className="stat-grid" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:14,marginBottom:22}}>
            {[
              {label:"Total Titles",  value:books.length,                icon:"📖",bg:"#1a1a2e"},
              {label:"Total Copies",  value:totalStock.toLocaleString(), icon:"📦",bg:"#0f3460"},
              {label:"Stock Value",   value:formatTaka(totalValue),      icon:"💰",bg:"#533483"},
              {label:"Total Revenue", value:formatTaka(totalRevenue),    icon:"📈",bg:"#27ae60"},
              {label:"Total Invoices",value:salesHistory.length,         icon:"🧾",bg:"#e67e22"},
              {label:"Low Stock",     value:lowStockBooks.length,        icon:"⚠️",bg:"#c0392b",click:true},
            ].map((c,i)=>(
              <div key={i} onClick={c.click?()=>setLowStockPopup(true):undefined}
                style={{background:c.bg,color:"#e2c97e",borderRadius:12,padding:"18px 20px",boxShadow:"0 4px 16px rgba(0,0,0,.15)",cursor:c.click?"pointer":"default",transition:"transform .15s"}}
                onMouseEnter={e=>e.currentTarget.style.transform="translateY(-2px)"}
                onMouseLeave={e=>e.currentTarget.style.transform="translateY(0)"}>
                <div style={{fontSize:28}}>{c.icon}</div>
                <div style={{fontSize:24,fontWeight:700,margin:"8px 0 4px"}}>{c.value}</div>
                <div style={{fontSize:13,opacity:.8}}>{c.label}</div>
              </div>
            ))}
          </div>

          {/* Chart + Recent sales */}
          <div className="grid2" style={{display:"grid",gridTemplateColumns:"1fr 1.4fr",gap:18,marginBottom:18}}>
            <div style={card()}>
              <div style={{fontWeight:700,fontSize:17,marginBottom:16}}>📊 Revenue — Last 7 Days</div>
              {salesHistory.length===0
                ?<div style={{textAlign:"center",color:"#aaa",padding:"28px 0",fontSize:15}}>No sales yet</div>
                :<BarChart data={chartData}/>}
            </div>
            <div style={card()}>
              <div style={{fontWeight:700,fontSize:17,marginBottom:14}}>📋 Recent Sales</div>
              {salesHistory.length===0
                ?<div style={{color:"#aaa",textAlign:"center",padding:"22px 0",fontSize:15}}>No sales yet — go to Books tab to sell!</div>
                :salesHistory.slice(0,5).map((s,i)=>(<div key={s.id||i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"11px 0",borderBottom:i<4?"1px solid #eee":"none",gap:10,flexWrap:"wrap"}}>
                  <div>
                    <div style={{fontWeight:700,fontSize:15}}>{s.invoiceNo}</div>
                    <div style={{fontSize:13,color:"#666",marginTop:2}}>{s.date} • {s.customerName}</div>
                    <div style={{fontSize:12,color:"#999",marginTop:1}}>{s.items?.map(it=>`${it.title} ×${it.qty}`).join(", ")}</div>
                  </div>
                  <div style={{textAlign:"right",flexShrink:0}}>
                    <div style={{fontSize:17,fontWeight:700,color:"#27ae60"}}>{formatTaka(s.total)}</div>
                    <button onClick={()=>setInvoicePopup(s)} style={{...btn("#1a1a2e","#e2c97e","4px 10px"),marginTop:4,fontSize:12}}>🖨️</button>
                  </div>
                </div>))
              }
            </div>
          </div>
        </div>)}

        {/* BOOKS */}
        {activeTab==="books"&&(<div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:10}}>
            <h2 style={{fontSize:26,margin:0,fontWeight:700}}>Book Catalog</h2>
            <button onClick={openAddModal} style={btn("#b8962e","#1a1a2e")}>+ Add Book</button>
          </div>

          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔍 Search in English or বাংলায় লিখুন…"
            style={{...inp,border:"2px solid #1a1a2e",background:"#fff",marginBottom:14,fontSize:16}}/>

          <div style={{display:"flex",gap:7,flexWrap:"wrap",marginBottom:16}}>
            {CATEGORIES.map(cat=>{
              const count=cat==="All"?books.length:books.filter(b=>b.category===cat).length;
              if(count===0&&cat!=="All")return null;
              return(<button key={cat} onClick={()=>setActiveCategory(cat)} style={{background:activeCategory===cat?"#1a1a2e":"#fff",color:activeCategory===cat?"#e2c97e":"#555",border:"2px solid",borderColor:activeCategory===cat?"#1a1a2e":"#ddd",padding:"7px 14px",borderRadius:22,cursor:"pointer",fontSize:13,fontFamily:"inherit",fontWeight:activeCategory===cat?700:400,whiteSpace:"nowrap",transition:"all .2s"}}>
                {cat}{cat!=="All"&&<span style={{opacity:.6,fontSize:11}}> ({count})</span>}
              </button>);
            })}
          </div>

          <div style={{fontSize:14,color:"#777",marginBottom:14}}>{filteredBooks.length} book{filteredBooks.length!==1?"s":""} found</div>

          {filteredBooks.length===0?(
            <div style={{...card(),textAlign:"center",padding:50}}>
              <div style={{fontSize:40,marginBottom:12}}>📭</div>
              <div style={{fontSize:18,marginBottom:10,fontWeight:600}}>{books.length===0?"No books added yet":"No books match your search"}</div>
              {books.length===0&&<button onClick={openAddModal} style={{...btn("#1a1a2e","#e2c97e"),display:"inline-flex",marginTop:12}}>+ Add First Book</button>}
            </div>
          ):(
            <div className="books-grid" style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:18}}>
              {filteredBooks.map(book=>{
                const inCart=cart.find(i=>i.id===book.id);
                const threshold=settings.lowStockThreshold||50;
                const isLow=(book.stock||0)<threshold;
                const outOfStock=(book.stock||0)<1;
                const cardQty=cardQtys[book.id]||1;
                const setCardQty=(v)=>setCardQtys(p=>({...p,[book.id]:Math.max(1,Math.min(v,book.stock||1))}));
                const discount=book.price>0&&book.discount>0?Math.round((1-book.discount/book.price)*100):0;
                return(
                  <div key={book.id} style={{background:"#fff",borderRadius:16,overflow:"hidden",boxShadow:"0 4px 20px rgba(26,26,46,.10)",border:`1.5px solid ${isLow?"#e74c3c":"#e8e0d0"}`,transition:"transform .22s,box-shadow .22s",display:"flex",flexDirection:"column"}}
                    onMouseEnter={e=>{e.currentTarget.style.transform="translateY(-5px)";e.currentTarget.style.boxShadow="0 12px 32px rgba(26,26,46,.16)";}}
                    onMouseLeave={e=>{e.currentTarget.style.transform="translateY(0)";e.currentTarget.style.boxShadow="0 4px 20px rgba(26,26,46,.10)";}}>
                    <div style={{position:"relative",flexShrink:0}}>
                      <img src={book.image||`https://placehold.co/220x190/1a1a2e/e2c97e?text=${encodeURIComponent((book.title||"").slice(0,6))}`} alt={book.title} style={{width:"100%",height:190,objectFit:"cover",display:"block"}} onError={e=>{e.target.src="https://placehold.co/220x190/1a1a2e/e2c97e?text=Book";}}/>
                      <div style={{position:"absolute",bottom:0,left:0,right:0,height:60,background:"linear-gradient(transparent,rgba(26,26,46,.55))"}}/>
                      <span style={{position:"absolute",top:10,right:10,background:"rgba(184,150,46,.92)",color:"#1a1a2e",fontSize:10,padding:"3px 9px",borderRadius:20,fontWeight:800}}>{book.category}</span>
                      {isLow&&<span style={{position:"absolute",top:10,left:10,background:"rgba(192,57,43,.9)",color:"#fff",fontSize:10,padding:"3px 9px",borderRadius:20,fontWeight:800}}>⚠️ Low Stock</span>}
                      {discount>0&&<span style={{position:"absolute",bottom:10,left:10,background:"#27ae60",color:"#fff",fontSize:10,padding:"3px 9px",borderRadius:20,fontWeight:800}}>{discount}% off</span>}
                      {inCart&&<span style={{position:"absolute",bottom:10,right:10,background:"#27ae60",color:"#fff",fontSize:10,padding:"3px 9px",borderRadius:20,fontWeight:800}}>🛒 ×{inCart.qty} in cart</span>}
                    </div>
                    <div style={{padding:"14px 14px 0",flex:1}}>
                      <div style={{fontSize:14,fontWeight:800,marginBottom:3,lineHeight:1.4,color:"#1a1a2e",overflow:"hidden",display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical"}}>{book.title}</div>
                      <div style={{fontSize:12,color:"#888",marginBottom:10,fontStyle:"italic"}}>{book.author} · {book.edition} Ed.</div>
                      <div style={{display:"flex",alignItems:"center",gap:7,marginBottom:10,background:"#f9f6ee",borderRadius:8,padding:"7px 10px"}}>
                        <span style={{fontSize:18,fontWeight:800,color:"#1a7a3f"}}>{formatTaka(book.discount)}</span>
                        {book.price>0&&<span style={{fontSize:11,color:"#bbb",textDecoration:"line-through"}}>{formatTaka(book.price)}</span>}
                        <span style={{marginLeft:"auto",fontSize:12,color:isLow?"#c0392b":"#27ae60",fontWeight:700}}>{outOfStock?"Out of stock":`${book.stock} left`}</span>
                      </div>
                      {!outOfStock&&(
                        <div style={{marginBottom:10}}>
                          <div style={{fontSize:11,color:"#888",fontWeight:700,marginBottom:5,textTransform:"uppercase",letterSpacing:.5}}>Quantity</div>
                          <div style={{display:"flex",alignItems:"center",background:"#f4f0e8",borderRadius:10,overflow:"hidden",border:"1.5px solid #e0d8c8"}}>
                            <button onClick={()=>setCardQty(cardQty-1)} style={{background:"#1a1a2e",color:"#e2c97e",border:"none",width:38,height:38,cursor:"pointer",fontSize:20,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>−</button>
                            <input type="number" value={cardQty} min={1} max={book.stock} onChange={e=>setCardQty(parseInt(e.target.value)||1)} style={{flex:1,textAlign:"center",border:"none",background:"transparent",fontSize:16,fontWeight:800,fontFamily:"inherit",outline:"none",padding:"8px 4px",color:"#1a1a2e"}}/>
                            <button onClick={()=>setCardQty(cardQty+1)} style={{background:"#1a1a2e",color:"#e2c97e",border:"none",width:38,height:38,cursor:"pointer",fontSize:20,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>+</button>
                          </div>
                          {cardQty>1&&<div style={{fontSize:11,color:"#27ae60",fontWeight:700,marginTop:4,textAlign:"center"}}>Subtotal: {formatTaka(cardQty*(book.discount||0))}</div>}
                        </div>
                      )}
                    </div>
                    <div style={{padding:"0 14px 14px",display:"flex",gap:6,marginTop:6}}>
                      <button onClick={()=>{if(!outOfStock)addToCart(book,cardQty);}} disabled={outOfStock}
                        style={{flex:1,background:outOfStock?"#ccc":"linear-gradient(135deg,#1a7a3f,#27ae60)",color:"#fff",border:"none",padding:"11px 6px",borderRadius:10,cursor:outOfStock?"not-allowed":"pointer",fontSize:13,fontFamily:"inherit",fontWeight:800,boxShadow:outOfStock?"none":"0 3px 10px rgba(39,174,96,.3)"}}>
                        {outOfStock?"Out of Stock":inCart?`🛒 Add ${cardQty} More`:"🛒 Add to Cart"}
                      </button>
                      <button onClick={()=>setAddStockModal(book)} style={{background:"#e8f5e9",color:"#27ae60",border:"1.5px solid #c8e6c9",padding:"11px 10px",borderRadius:10,cursor:"pointer",fontSize:13,fontWeight:800}} title="Add Stock">+📦</button>
                      <button onClick={()=>openEditModal(book)} style={{background:"#fdf6e3",color:"#b8962e",border:"1.5px solid #f0e0a8",padding:"11px 10px",borderRadius:10,cursor:"pointer",fontSize:13}}>✏️</button>
                      <button onClick={()=>handleDeleteBook(book.id)} style={{background:"#fdecea",color:"#c0392b",border:"1.5px solid #f5c6cb",padding:"11px 10px",borderRadius:10,cursor:"pointer",fontSize:13}}>🗑️</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>)}

        {/* SALES */}
        {activeTab==="sales"&&(<div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:10}}>
            <h2 style={{fontSize:26,margin:0,fontWeight:700}}>Sales History</h2>
            <button onClick={()=>{if(!filteredSales.length){notify("No sales","error");return;}downloadCSV([["PROKASH – Sales"],["Generated: "+new Date().toLocaleString()],[],["Invoice","Date","Customer","Phone","Books","Payment","Total"],...filteredSales.map(s=>[s.invoiceNo,s.date,s.customerName,s.customerPhone,s.items?.map(i=>`${i.title} x${i.qty}`).join("; ")||"",s.paymentMethod,s.total])],`Sales_${new Date().toISOString().slice(0,10)}.csv`);notify("Downloaded!");}} style={{...btn("#27ae60","#fff","9px 16px"),fontSize:14}}>📊 Export Excel</button>
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:14}}>
            <input value={salesSearch} onChange={e=>setSalesSearch(e.target.value)} placeholder="🔍 Search invoice, customer, book — English or বাংলা…"
              style={{...inp,flex:1,minWidth:200,border:"2px solid #1a1a2e",background:"#fff",fontSize:15}}/>
            <input type="date" value={salesDateFrom} onChange={e=>setSalesDateFrom(e.target.value)} style={{...inp,width:"auto",border:"2px solid #ddd",background:"#fff"}} title="From date"/>
            <input type="date" value={salesDateTo} onChange={e=>setSalesDateTo(e.target.value)} style={{...inp,width:"auto",border:"2px solid #ddd",background:"#fff"}} title="To date"/>
            {(salesSearch||salesDateFrom||salesDateTo)&&<button onClick={()=>{setSalesSearch("");setSalesDateFrom("");setSalesDateTo("");}} style={{...btn("#eee","#555","9px 14px"),fontSize:13}}>✕ Clear</button>}
          </div>
          <div style={{fontSize:14,color:"#666",marginBottom:14,fontWeight:600}}>{filteredSales.length} sale{filteredSales.length!==1?"s":""} &nbsp;•&nbsp; Total: <span style={{color:"#27ae60"}}>{formatTaka(filteredSales.reduce((s,x)=>s+(x.total||0),0))}</span></div>
          {filteredSales.length===0?(<div style={{...card(),textAlign:"center",padding:50}}><div style={{fontSize:36,marginBottom:10}}>📋</div><div style={{fontSize:18,color:"#888",fontWeight:600}}>{salesHistory.length===0?"No sales yet":"No sales match your filters"}</div></div>):
          filteredSales.map((sale,i)=>(<div key={sale.id||i} style={{...card(),marginBottom:12,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10}}>
            <div style={{minWidth:0}}>
              <div style={{fontWeight:700,fontSize:16}}>{sale.invoiceNo}</div>
              <div style={{fontSize:14,color:"#555",marginTop:3}}>{sale.date} &nbsp;•&nbsp; {sale.customerName} &nbsp;•&nbsp; {sale.customerPhone}</div>
              <div style={{fontSize:13,color:"#888",marginTop:2}}>{sale.items?.length||0} title(s) &nbsp;•&nbsp; {sale.paymentMethod}</div>
              <div style={{fontSize:13,color:"#aaa",marginTop:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:340}}>{sale.items?.map(it=>`${it.title} ×${it.qty}`).join(", ")||""}</div>
            </div>
            <div style={{textAlign:"right",flexShrink:0}}>
              <div style={{fontSize:20,fontWeight:700,color:"#27ae60"}}>{formatTaka(sale.total)}</div>
              <button onClick={()=>setInvoicePopup(sale)} style={{...btn("#1a1a2e","#e2c97e","7px 14px"),marginTop:6,fontSize:13}}>🖨️ Invoice</button>
            </div>
          </div>))}
        </div>)}

        {/* CUSTOMERS */}
        {activeTab==="customers"&&(<div>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:10}}>
            <h2 style={{fontSize:26,margin:0,fontWeight:700}}>Customers</h2>
            <div style={{fontSize:15,color:"#666",fontWeight:600}}>{customers.length} customer{customers.length!==1?"s":""} registered</div>
          </div>
          <input value={custSearch} onChange={e=>setCustSearch(e.target.value)} placeholder="🔍 Search by name or phone — English or বাংলা…"
            style={{...inp,border:"2px solid #1a1a2e",background:"#fff",marginBottom:16,fontSize:16}}/>
          {filteredCustomers.length===0?(
            <div style={{...card(),textAlign:"center",padding:50}}>
              <div style={{fontSize:36,marginBottom:10}}>👥</div>
              <div style={{fontSize:18,color:"#888",fontWeight:600}}>{customers.length===0?"No customers yet — complete a sale to add one":"No customers match"}</div>
            </div>
          ):(
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(270px,1fr))",gap:14}}>
              {filteredCustomers.map(c=>{
                const cSales=salesHistory.filter(s=>s.customerPhone===c.phone);
                const cTotal=cSales.reduce((s,x)=>s+(x.total||0),0);
                return(
                  <div key={c.id} style={card()}>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:12}}>
                      <div>
                        <div style={{fontWeight:700,fontSize:17}}>{c.name}</div>
                        <div style={{fontSize:14,color:"#555",marginTop:3}}>📞 {c.phone}</div>
                        {c.address&&<div style={{fontSize:13,color:"#888",marginTop:2}}>📍 {c.address}</div>}
                      </div>
                      <button onClick={()=>handleDeleteCustomer(c.id)} style={{background:"#fdecea",color:"#c0392b",border:"none",padding:"5px 8px",borderRadius:6,cursor:"pointer",fontSize:12}}>🗑️</button>
                    </div>
                    <div style={{display:"flex",gap:10,marginTop:10}}>
                      <div style={{flex:1,background:"#f4f0e8",borderRadius:9,padding:"10px 12px",textAlign:"center"}}><div style={{fontSize:18,fontWeight:700}}>{cSales.length}</div><div style={{fontSize:12,color:"#888"}}>Purchases</div></div>
                      <div style={{flex:1,background:"#e8f5e9",borderRadius:9,padding:"10px 12px",textAlign:"center"}}><div style={{fontSize:17,fontWeight:700,color:"#27ae60"}}>{formatTaka(cTotal)}</div><div style={{fontSize:12,color:"#888"}}>Total Spent</div></div>
                    </div>
                    {c.lastPurchase&&<div style={{fontSize:12,color:"#aaa",marginTop:10}}>Last purchase: {c.lastPurchase}</div>}
                    <button onClick={()=>{setSellForm(p=>({...p,customerName:c.name,customerPhone:c.phone,customerAddress:c.address||""}));setActiveTab("books");notify(`Selected: ${c.name}`);}} style={{...btn("#1a1a2e","#e2c97e","9px 14px"),marginTop:12,width:"100%",justifyContent:"center",fontSize:14}}>
                      🛒 Sell to this customer
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>)}

        {/* REPORTS */}
        {activeTab==="reports"&&(<div>
          <h2 style={{fontSize:26,margin:"0 0 20px",fontWeight:700}}>Reports & Analytics</h2>
          <div className="grid2" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18}}>
            <div style={card()}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
                <div style={{fontWeight:700,fontSize:17}}>📦 Stock Report</div>
                <button onClick={()=>{downloadCSV([["PROKASH – Stock"],["Generated: "+new Date().toLocaleString()],[],["#","Title","Author","Category","Stock","Sale Price","Value","Status"],...books.map((b,i)=>[i+1,b.title,b.author,b.category,b.stock,b.discount,(b.stock||0)*(b.discount||0),b.stock<(settings.lowStockThreshold||50)?"LOW":b.stock<100?"MEDIUM":"OK"])],`Stock_${new Date().toISOString().slice(0,10)}.csv`);notify("Downloaded!");}} style={{...btn("#27ae60","#fff","7px 14px"),fontSize:13}}>📊 Excel</button>
              </div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:14}}>
                <thead><tr style={{background:"#1a1a2e",color:"#e2c97e"}}><th style={{padding:"9px 12px",textAlign:"left"}}>Book</th><th style={{padding:"9px 8px",textAlign:"center"}}>Stock</th><th style={{padding:"9px 12px",textAlign:"right"}}>Value</th></tr></thead>
                <tbody>
                  {books.length===0?<tr><td colSpan={3} style={{textAlign:"center",padding:24,color:"#aaa",fontSize:15}}>No books yet</td></tr>:
                  books.slice().sort((a,b)=>a.stock-b.stock).map(b=>(<tr key={b.id} style={{borderBottom:"1px solid #eee"}}>
                    <td style={{padding:"9px 12px"}}><div style={{fontWeight:600,fontSize:14}}>{b.title}</div><div style={{fontSize:12,color:"#888"}}>{b.author}</div></td>
                    <td style={{padding:"9px 8px",textAlign:"center",color:(b.stock||0)<(settings.lowStockThreshold||50)?"#c0392b":"#333",fontWeight:(b.stock||0)<(settings.lowStockThreshold||50)?700:400,fontSize:15}}>{b.stock||0}</td>
                    <td style={{padding:"9px 12px",textAlign:"right",fontSize:14}}>{formatTaka((b.stock||0)*(b.discount||0))}</td>
                  </tr>))}
                </tbody>
                {books.length>0&&<tfoot><tr style={{background:"#f4f0e8",fontWeight:700,fontSize:15}}><td style={{padding:"10px 12px"}}>TOTAL</td><td style={{padding:"10px 8px",textAlign:"center"}}>{totalStock}</td><td style={{padding:"10px 12px",textAlign:"right"}}>{formatTaka(totalValue)}</td></tr></tfoot>}
              </table>
            </div>

            <div style={card()}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
                <div style={{fontWeight:700,fontSize:17}}>💹 Sales Summary</div>
                <button onClick={()=>{if(!salesHistory.length){notify("No sales","error");return;}downloadCSV([["PROKASH – Sales"],["Generated: "+new Date().toLocaleString()],[],["Invoice","Date","Customer","Books","Payment","Total"],...salesHistory.map(s=>[s.invoiceNo,s.date,s.customerName,s.items?.map(i=>`${i.title} x${i.qty}`).join("; ")||"",s.paymentMethod,s.total])],`Sales_${new Date().toISOString().slice(0,10)}.csv`);notify("Downloaded!");}} style={{...btn("#27ae60","#fff","7px 14px"),fontSize:13}}>📊 Excel</button>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:18}}>
                {[
                  {label:"Total Transactions",value:salesHistory.length},
                  {label:"Total Revenue",value:formatTaka(totalRevenue)},
                  {label:"Average Sale",value:formatTaka(salesHistory.length?Math.round(totalRevenue/salesHistory.length):0)},
                  {label:"Total Copies Sold",value:salesHistory.reduce((s,sale)=>s+(sale.items?.reduce((s2,i)=>s2+i.qty,0)||0),0)},
                  {label:"Today's Sales",value:todaySales.length},
                  {label:"Today's Revenue",value:formatTaka(todayRevenue)},
                ].map((s,i)=>(<div key={i} style={{background:"#f4f0e8",padding:"12px 14px",borderRadius:9}}>
                  <div style={{fontSize:18,fontWeight:700}}>{s.value}</div>
                  <div style={{fontSize:12,color:"#666",marginTop:2}}>{s.label}</div>
                </div>))}
              </div>
              <div style={{fontWeight:600,fontSize:14,marginBottom:8,color:"#555"}}>Last 7 Days Revenue</div>
              <BarChart data={chartData} color="#27ae60"/>
            </div>
          </div>
        </div>)}
      </div>

      {/* CART SIDEBAR */}
      {showCart&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.6)",zIndex:1000,display:"flex",alignItems:"stretch",justifyContent:"flex-end"}}>
          <div className="modal-anim" style={{background:"#fff",width:"100%",maxWidth:440,display:"flex",flexDirection:"column",boxShadow:"-8px 0 32px rgba(0,0,0,.22)"}}>
            <div style={{background:"linear-gradient(90deg,#1a1a2e,#16213e)",color:"#e2c97e",padding:"18px 20px",display:"flex",justifyContent:"space-between",alignItems:"center",flexShrink:0,borderBottom:"2px solid #b8962e"}}>
              <div style={{fontWeight:700,fontSize:19}}>🛒 Cart ({cart.length} item{cart.length!==1?"s":""})</div>
              <button onClick={()=>setShowCart(false)} style={{background:"rgba(255,255,255,.15)",color:"#e2c97e",border:"none",padding:"6px 12px",borderRadius:7,cursor:"pointer",fontSize:14,fontWeight:700}}>✕ Close</button>
            </div>
            <div style={{flex:1,overflowY:"auto",padding:16}}>
              {cart.length===0?(<div style={{textAlign:"center",padding:40,color:"#aaa",fontSize:16}}>Cart is empty<br/><span style={{fontSize:13,marginTop:8,display:"block"}}>Go to Books tab and click Sell</span></div>):
              cart.map(item=>(
                <div key={item.id} style={{border:"1px solid #eee",borderRadius:12,padding:14,marginBottom:10,background:"#fafaf8"}}>
                  <div style={{fontWeight:700,fontSize:15,marginBottom:3}}>{item.title}</div>
                  <div style={{fontSize:13,color:"#666",marginBottom:10}}>{item.author} &nbsp;•&nbsp; {formatTaka(item.unitPrice)} per copy</div>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                    <div style={{display:"flex",alignItems:"center",border:"2px solid #1a1a2e",borderRadius:8,overflow:"hidden"}}>
                      <button onClick={()=>updateCartQty(item.id,item.qty-1)} style={{background:"#1a1a2e",color:"#e2c97e",border:"none",padding:"7px 13px",cursor:"pointer",fontSize:18,fontWeight:700}}>−</button>
                      <span style={{padding:"7px 14px",fontSize:16,fontWeight:700,minWidth:40,textAlign:"center"}}>{item.qty}</span>
                      <button onClick={()=>updateCartQty(item.id,Math.min(item.qty+1,item.stock))} style={{background:"#1a1a2e",color:"#e2c97e",border:"none",padding:"7px 13px",cursor:"pointer",fontSize:18,fontWeight:700}}>+</button>
                    </div>
                    <div style={{fontWeight:700,fontSize:16,color:"#27ae60"}}>{formatTaka(item.qty*item.unitPrice)}</div>
                    <button onClick={()=>updateCartQty(item.id,0)} style={{background:"#fdecea",color:"#c0392b",border:"none",padding:"7px 10px",borderRadius:7,cursor:"pointer",fontSize:13}}>🗑️</button>
                  </div>
                </div>
              ))}
            </div>
            {cart.length>0&&(
              <div style={{borderTop:"2px solid #eee",padding:16,background:"#fafaf8",flexShrink:0}}>
                <div style={{display:"flex",justifyContent:"space-between",fontSize:19,fontWeight:700,marginBottom:16,color:"#27ae60",borderBottom:"1px solid #eee",paddingBottom:12}}><span>Grand Total</span><span>{formatTaka(cartTotal)}</span></div>
                <div style={{fontSize:15,fontWeight:700,color:"#444",marginBottom:4}}>Customer Information <span style={{fontSize:12,color:"#aaa",fontWeight:400}}>(all optional)</span></div>
                {customers.length>0&&(<select onChange={e=>{const c=customers.find(x=>x.id===e.target.value);if(c)setSellForm(p=>({...p,customerName:c.name,customerPhone:c.phone,customerAddress:c.address||""}));}} style={{...inp,border:"2px solid #ddd",marginBottom:10,fontSize:14}}>
                  <option value="">— Select existing customer —</option>
                  {customers.map(c=><option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
                </select>)}
                {[{key:"customerName",ph:"Customer name (optional)"},{key:"customerPhone",ph:"Phone number (optional)"},{key:"customerAddress",ph:"Address (optional)"}].map(f=>(
                  <input key={f.key} value={sellForm[f.key]} onChange={e=>setSellForm(p=>({...p,[f.key]:e.target.value}))} placeholder={f.ph} style={{...inp,border:"2px solid #e0d8c8",marginBottom:8,fontSize:14}}/>
                ))}
                <select value={sellForm.paymentMethod} onChange={e=>setSellForm(p=>({...p,paymentMethod:e.target.value}))} style={{...inp,border:"2px solid #e0d8c8",marginBottom:14,fontSize:14}}>
                  {PAYMENTS.map(m=><option key={m}>{m}</option>)}
                </select>
                <button onClick={completeSale} style={{...btn("#27ae60","#fff","14px"),width:"100%",justifyContent:"center",fontSize:16,borderRadius:10}}>✅ Complete Sale & Print Invoice</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* INVOICE POPUP */}
      {invoicePopup&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.72)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:14}}>
        <div className="modal-anim" style={{background:"#fff",borderRadius:16,padding:24,width:"100%",maxWidth:640,maxHeight:"90vh",overflowY:"auto"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
            <div style={{fontWeight:700,fontSize:20}}>🧾 Invoice Generated</div>
            <span style={{background:"#e8f5e9",color:"#27ae60",padding:"4px 12px",borderRadius:20,fontSize:13,fontWeight:700}}>✓ PAID</span>
          </div>
          <div dangerouslySetInnerHTML={{__html:generateInvoiceHTML(invoicePopup)}} style={{fontSize:"81%",border:"1px solid #ddd",borderRadius:10,padding:12,marginBottom:16}}/>
          <div style={{display:"flex",gap:10}}>
            <button onClick={()=>printInvoice(invoicePopup)} style={{flex:1,...btn("#1a1a2e","#e2c97e","13px"),justifyContent:"center",fontSize:15}}>🖨️ Print / Download PDF</button>
            <button onClick={()=>setInvoicePopup(null)} style={{flex:1,...btn("#eee","#333","13px"),justifyContent:"center",fontSize:15}}>Close</button>
          </div>
        </div>
      </div>)}

      {/* ADD STOCK MODAL */}
      {addStockModal&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.6)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:14}}>
        <div className="modal-anim" style={{background:"#fff",borderRadius:16,padding:28,width:"100%",maxWidth:380}}>
          <div style={{fontWeight:700,fontSize:20,marginBottom:6}}>+📦 Add Stock</div>
          <div style={{fontSize:14,color:"#555",marginBottom:18}}>"{addStockModal.title}"<br/><span style={{color:"#888"}}>Current stock: <strong>{addStockModal.stock} copies</strong></span></div>
          <label style={{fontSize:14,color:"#555",display:"block",marginBottom:6,fontWeight:600}}>Quantity to add</label>
          <input type="number" value={addStockQty} onChange={e=>setAddStockQty(e.target.value)} placeholder="e.g. 100" min="1" style={{...inp,border:"2px solid #1a1a2e",marginBottom:14,fontSize:17}} autoFocus/>
          {addStockQty&&<div style={{background:"#e8f5e9",borderRadius:9,padding:"10px 16px",marginBottom:16,fontSize:15}}>New total: <strong style={{color:"#27ae60"}}>{(addStockModal.stock||0)+(parseInt(addStockQty)||0)} copies</strong></div>}
          <div style={{display:"flex",gap:10}}>
            <button onClick={handleAddStock} style={{flex:1,...btn("#27ae60","#fff","13px"),justifyContent:"center",fontSize:15}}>✅ Add Stock</button>
            <button onClick={()=>{setAddStockModal(null);setAddStockQty("");}} style={{flex:1,...btn("#eee","#333","13px"),justifyContent:"center",fontSize:15}}>Cancel</button>
          </div>
        </div>
      </div>)}

      {/* SETTINGS MODAL */}
      {showSettings&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.6)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:14}}>
        <div className="modal-anim" style={{background:"#fff",borderRadius:16,padding:28,width:"100%",maxWidth:420}}>
          <div style={{fontWeight:700,fontSize:20,marginBottom:20}}>⚙️ Settings</div>

          <div style={{background:"#f9f6ee",borderRadius:10,padding:"14px 16px",marginBottom:16}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:4,fontWeight:700}}>📦 Low Stock Alert Threshold</label>
            <div style={{fontSize:12,color:"#888",marginBottom:8}}>Show warning when a book's stock falls below this number</div>
            <input type="number" value={thresholdInput} onChange={e=>setThresholdInput(e.target.value)} min="1" style={{...inp,border:"2px solid #1a1a2e",fontSize:16,marginBottom:4}}/>
            <div style={{fontSize:12,color:"#aaa"}}>Currently: <strong>{settings.lowStockThreshold||50} copies</strong></div>
          </div>

          <div style={{background:"#f9f6ee",borderRadius:10,padding:"14px 16px",marginBottom:20}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:4,fontWeight:700}}>🔐 Auto-Logout After Inactivity</label>
            <div style={{fontSize:12,color:"#888",marginBottom:8}}>App will log out automatically if no activity is detected</div>
            <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:4}}>
              <input type="number" value={autoLogoutInput} onChange={e=>setAutoLogoutInput(e.target.value)} min="1" max="480" style={{...inp,border:"2px solid #1a1a2e",fontSize:16,flex:1}}/>
              <span style={{fontSize:14,color:"#555",fontWeight:600,whiteSpace:"nowrap"}}>minutes</span>
            </div>
            <div style={{fontSize:12,color:"#aaa"}}>Currently: <strong>{settings.autoLogoutMins||30} minutes</strong> · You'll get a 2-min warning before logout</div>
            <div style={{display:"flex",gap:6,marginTop:8,flexWrap:"wrap"}}>
              {[15,30,60,120].map(m=>(
                <button key={m} onClick={()=>setAutoLogoutInput(String(m))} style={{background:autoLogoutInput===String(m)?"#1a1a2e":"#fff",color:autoLogoutInput===String(m)?"#e2c97e":"#555",border:"1.5px solid",borderColor:autoLogoutInput===String(m)?"#1a1a2e":"#ddd",padding:"5px 12px",borderRadius:20,cursor:"pointer",fontSize:12,fontFamily:"inherit",fontWeight:700}}>{m}m</button>
              ))}
            </div>
          </div>

          <div style={{display:"flex",gap:10}}>
            <button onClick={saveSettings} style={{flex:1,...btn("#1a1a2e","#e2c97e","13px"),justifyContent:"center",fontSize:15}}>💾 Save Settings</button>
            <button onClick={()=>setShowSettings(false)} style={{flex:1,...btn("#eee","#333","13px"),justifyContent:"center",fontSize:15}}>Cancel</button>
          </div>
        </div>
      </div>)}

      {/* ADD/EDIT BOOK MODAL */}
      {showAddBook&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.65)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:14}}>
        <div className="modal-anim" style={{background:"#fff",borderRadius:16,padding:24,width:"100%",maxWidth:520,maxHeight:"92vh",overflowY:"auto"}}>
          <div style={{fontWeight:700,fontSize:20,marginBottom:18}}>{editBook?"✏️ Edit Book":"+ Add New Book"}</div>
          <div style={{marginBottom:16}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:6,fontWeight:600}}>Cover Image URL</label>
            <div style={{display:"flex",gap:14,alignItems:"flex-start"}}>
              <div style={{width:76,height:102,borderRadius:10,border:"2px dashed #c8b97a",background:"#f9f6ee",overflow:"hidden",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center"}}>
                {imagePreview?<img src={imagePreview} alt="cover" style={{width:"100%",height:"100%",objectFit:"cover"}} onError={()=>setImagePreview("")}/>:<div style={{textAlign:"center",color:"#b8962e",fontSize:12,padding:6}}><div style={{fontSize:22}}>🖼️</div>Preview</div>}
              </div>
              <div style={{flex:1}}>
                <input type="text" placeholder="Paste image URL…" value={newBook.image||""} onChange={e=>{setNewBook(p=>({...p,image:e.target.value}));setImagePreview(e.target.value);}} style={{...inp,border:"2px solid #e0d8c8",marginBottom:6,fontSize:14}}/>
                {imagePreview&&<button onClick={()=>{setImagePreview("");setNewBook(p=>({...p,image:""}));}} style={{...btn("#eee","#333","6px 12px"),fontSize:12}}>✕ Remove</button>}
                <div style={{fontSize:12,color:"#aaa",marginTop:6}}>Right-click any image on the web → "Copy image address" → paste here</div>
              </div>
            </div>
          </div>
          {[
            {label:"Book Title *",key:"title",type:"text"},
            {label:"Author Name *",key:"author",type:"text"},
            {label:"Edition (e.g. 1st, 2nd)",key:"edition",type:"text"},
            {label:"Stock Quantity",key:"stock",type:"number"},
            {label:"Regular Price (৳)",key:"price",type:"number"},
            {label:"Sale / Discount Price (৳)",key:"discount",type:"number"},
            {label:"Description",key:"description",type:"text"},
          ].map(f=>(<div key={f.key} style={{marginBottom:12}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:4,fontWeight:600}}>{f.label}</label>
            <input type={f.type} value={newBook[f.key]} placeholder={f.type==="number"?"0":""}
              onChange={e=>setNewBook(p=>({...p,[f.key]:f.type==="number"?(e.target.value===""?"":+e.target.value):e.target.value}))}
              style={{...inp,border:"2px solid #e0d8c8",fontSize:15}}/>
          </div>))}
          <div style={{marginBottom:20}}>
            <label style={{fontSize:14,color:"#555",display:"block",marginBottom:4,fontWeight:600}}>Category</label>
            <select value={newBook.category} onChange={e=>setNewBook(p=>({...p,category:e.target.value}))} style={{...inp,border:"2px solid #e0d8c8",fontSize:15}}>
              {CATEGORIES_RAW.map(c=><option key={c}>{c}</option>)}
            </select>
          </div>
          <div style={{display:"flex",gap:10}}>
            <button onClick={handleSaveBook} style={{flex:1,...btn("#1a1a2e","#e2c97e","13px"),justifyContent:"center",fontSize:15}}>{editBook?"💾 Save Changes":"✅ Add Book"}</button>
            <button onClick={()=>{setShowAddBook(false);setEditBook(null);}} style={{flex:1,...btn("#eee","#333","13px"),justifyContent:"center",fontSize:15}}>Cancel</button>
          </div>
        </div>
      </div>)}

      {/* FOOTER */}
      <div style={{background:"#1a1a2e",color:"#e2c97e",textAlign:"center",padding:"18px 16px 90px",borderTop:"2px solid #b8962e",marginTop:10}}>
        <div style={{fontSize:14,opacity:.7}}>📚 Prokash Publications Management System</div>
        <div style={{marginTop:6,fontSize:13,opacity:.5}}>
          Developed by <span style={{fontWeight:700,opacity:1,color:"#e2c97e"}}>Atiqur Rahman</span>
          &nbsp;•&nbsp; © {new Date().getFullYear()} All rights reserved
        </div>
      </div>
    </div>
  );
}