import { useState, useMemo, useEffect, useRef, useCallback } from "react";

const CATEGORIES = ["Fiction","Non-Fiction","Science","History","Technology","Biography","Children","Religion","Poetry","Drama","Others"];
const PAYMENTS = ["Cash","bKash","Nagad","Rocket","Bank Transfer","Card"];

const formatTaka = (n) => `৳${Number(n).toLocaleString()}`;

const LS = {
  get: (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set: (k, v) => { try { localStorage.setItem(k,JSON.stringify(v)); } catch { void 0; } },
};

const generateInvoiceHTML = (sale) => `
<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Invoice #${sale.invoiceNo}</title>
<style>
  body{font-family:Georgia,serif;max-width:720px;margin:40px auto;color:#1a1a2e;padding:24px}
  .hdr{text-align:center;border-bottom:3px double #b8962e;padding-bottom:18px;margin-bottom:18px}
  .pub{font-size:26px;font-weight:bold;color:#b8962e;letter-spacing:2px}
  .sub{font-size:12px;color:#666;margin-top:4px}
  .meta{display:flex;justify-content:space-between;margin:18px 0;font-size:13px}
  .cust{background:#f9f6ee;padding:14px;border-radius:6px;margin:14px 0;font-size:13px}
  table{width:100%;border-collapse:collapse;margin:18px 0}
  th{background:#1a1a2e;color:#e2c97e;padding:10px;text-align:left;font-size:13px}
  td{padding:9px 10px;border-bottom:1px solid #eee;font-size:13px}
  .tot{font-weight:bold;font-size:15px;border-top:2px solid #1a1a2e}
  .ftr{text-align:center;margin-top:40px;font-size:11px;color:#999;border-top:1px solid #ddd;padding-top:14px}
  .stamp{display:inline-block;border:2px solid green;color:green;padding:5px 20px;border-radius:4px;transform:rotate(-5deg);font-size:18px;font-weight:bold;margin-top:10px}
  @media print{body{margin:0;padding:16px}}
</style></head><body>
<div class="hdr"><div class="pub">📚 PROKASH PUBLICATIONS</div>
<div class="sub">Dhaka, Bangladesh | prokash@publisher.com | +880-1700-000000</div></div>
<div class="meta">
  <div><strong>Invoice:</strong> #${sale.invoiceNo}<br><strong>Date:</strong> ${sale.date}</div>
  <div style="text-align:right"><strong>Payment:</strong> ${sale.paymentMethod}<br><strong>Status:</strong> <span style="color:green">✓ PAID</span></div>
</div>
<div class="cust"><strong>Customer:</strong> ${sale.customerName}<br><strong>Phone:</strong> ${sale.customerPhone}${sale.customerAddress ? `<br><strong>Address:</strong> ${sale.customerAddress}` : ''}</div>
<table>
  <tr><th>Book Title</th><th>Author</th><th>Edition</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr>
  ${sale.items.map(i=>`<tr><td>${i.title}</td><td>${i.author}</td><td>${i.edition}</td><td>${i.qty}</td><td>৳${i.unitPrice}</td><td>৳${i.qty*i.unitPrice}</td></tr>`).join('')}
  <tr class="tot"><td colspan="5" style="text-align:right;padding:10px">Grand Total:</td><td style="padding:10px">৳${sale.total}</td></tr>
</table>
<div style="text-align:center"><div class="stamp">✓ PAID</div></div>
<div class="ftr">Thank you for your purchase! • Books non-returnable after 7 days • Prokash Publications</div>
</body></html>`;

const downloadCSV = (rows, filename) => {
  const csv = rows.map(r=>r.map(c=>`"${String(c??"").replace(/"/g,'""')}"`).join(",")).join("\n");
  const a = Object.assign(document.createElement("a"),{href:URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"})),download:filename});
  a.click(); URL.revokeObjectURL(a.href);
};

const openPrintWindow = (html, title) => {
  const w = window.open("","_blank");
  w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${title}</title>
  <style>*{box-sizing:border-box}body{font-family:Georgia,serif;padding:28px;color:#1a1a2e;max-width:960px;margin:0 auto}
  h1{color:#b8962e;border-bottom:3px double #b8962e;padding-bottom:10px;font-size:22px;margin-bottom:6px}
  .meta{font-size:12px;color:#888;margin-bottom:18px}.stats{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px}
  .stat{background:#1a1a2e;color:#e2c97e;padding:10px 18px;border-radius:7px;font-size:13px}
  .stat span{display:block;font-size:19px;font-weight:bold;margin-top:2px}
  table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px}
  th{background:#1a1a2e;color:#e2c97e;padding:9px 10px;text-align:left}
  td{padding:8px 10px;border-bottom:1px solid #e8e0d0}tr:nth-child(even) td{background:#f9f6ee}
  tfoot td{background:#1a1a2e;color:#e2c97e;font-weight:bold;padding:9px 10px}
  .badge{display:inline-block;padding:2px 8px;border-radius:9px;font-size:11px;font-weight:bold;color:#fff}
  .low{background:#c0392b}.med{background:#e67e22}.ok{background:#27ae60}
  .footer{margin-top:32px;font-size:11px;color:#aaa;border-top:1px solid #ddd;padding-top:10px;text-align:center}
  @media print{body{padding:10px}}</style></head><body>${html}
  <div class="footer">Prokash Publications Management System • Printed ${new Date().toLocaleString()}</div>
  <script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
};

// Image → base64
const fileToBase64 = (file) => new Promise((res, rej) => {
  const reader = new FileReader();
  reader.onload = () => res(reader.result);
  reader.onerror = rej;
  reader.readAsDataURL(file);
});

// ─────────────────────────────────────────────────────────────────────────────
export default function App() {
  const [books, setBooks] = useState(() => LS.get("pub_books", []));
  const [salesHistory, setSalesHistory] = useState(() => LS.get("pub_sales", []));
  const [activeTab, setActiveTab] = useState("dashboard");
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("All");
  const [filterAuthor, setFilterAuthor] = useState("All");
  const [saleItems, setSaleItems] = useState([]);
  const [saleForm, setSaleForm] = useState({ customerName:"", customerPhone:"", customerAddress:"", paymentMethod:"Cash" });
  const [showInvoice, setShowInvoice] = useState(null);
  const [showAddBook, setShowAddBook] = useState(false);
  const [editBook, setEditBook] = useState(null); // book being edited
  const [newBook, setNewBook] = useState({ title:"", author:"", category:"Fiction", edition:"1st", stock:0, price:0, discount:0, description:"", image:"" });
  const [imagePreview, setImagePreview] = useState("");
  const [notification, setNotification] = useState(null);
  const [sellSearch, setSellSearch] = useState("");
  const fileInputRef = useRef();

  // Persist to localStorage whenever data changes
  useEffect(() => { LS.set("pub_books", books); }, [books]);
  useEffect(() => { LS.set("pub_sales", salesHistory); }, [salesHistory]);

  const notify = useCallback((msg, type="success") => {
    setNotification({msg, type});
    setTimeout(() => setNotification(null), 3200);
  }, []);

  const filteredBooks = useMemo(() => books.filter(b => {
    const q = search.toLowerCase();
    return (!q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q))
      && (filterCategory==="All" || b.category===filterCategory)
      && (filterAuthor==="All" || b.author===filterAuthor);
  }), [books, search, filterCategory, filterAuthor]);

  const authors = useMemo(() => [...new Set(books.map(b=>b.author))].sort(), [books]);

  // ── Image upload ────────────────────────────────────────────────────────────
  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2*1024*1024) { notify("Image must be under 2MB","error"); return; }
    const b64 = await fileToBase64(file);
    setImagePreview(b64);
    setNewBook(p => ({...p, image: b64}));
  };

  const openAddModal = () => {
    setNewBook({ title:"", author:"", category:"Fiction", edition:"1st", stock:0, price:0, discount:0, description:"", image:"" });
    setImagePreview("");
    setEditBook(null);
    setShowAddBook(true);
  };

  const openEditModal = (book) => {
    setNewBook({...book});
    setImagePreview(book.image||"");
    setEditBook(book.id);
    setShowAddBook(true);
  };

  // ── Save book (add or edit) ─────────────────────────────────────────────────
  const handleSaveBook = () => {
    if (!newBook.title.trim() || !newBook.author.trim()) { notify("Title and Author are required","error"); return; }
    if (editBook) {
      setBooks(prev => prev.map(b => b.id===editBook ? {...newBook, id:editBook} : b));
      notify("Book updated!");
    } else {
      setBooks(prev => [...prev, {...newBook, id: Date.now()}]);
      notify("Book added!");
    }
    setShowAddBook(false);
    setEditBook(null);
  };

  const handleDeleteBook = (id) => {
    if (!window.confirm("Delete this book?")) return;
    setBooks(prev => prev.filter(b => b.id!==id));
    notify("Book deleted");
  };

  // ── Sell ────────────────────────────────────────────────────────────────────
  const addToSale = (book) => {
    setSaleItems(prev => {
      const ex = prev.find(i=>i.id===book.id);
      if (ex) return prev.map(i=>i.id===book.id ? {...i, qty:i.qty+1} : i);
      return [...prev, {...book, qty:1, unitPrice:book.discount}];
    });
    notify(`"${book.title}" added`);
  };
  const updateQty = (id, qty) => {
    if (qty<=0) { setSaleItems(p=>p.filter(i=>i.id!==id)); return; }
    setSaleItems(p=>p.map(i=>i.id===id?{...i,qty}:i));
  };
  const saleTotal = saleItems.reduce((s,i)=>s+i.qty*i.unitPrice,0);

  const completeSale = useCallback(() => {
    if (!saleForm.customerName||!saleForm.customerPhone){notify("Customer name & phone required","error");return;}
    if (!saleItems.length){notify("Add at least one book","error");return;}
    for (const item of saleItems){
      const b=books.find(b=>b.id===item.id);
      if(b.stock<item.qty){notify(`Not enough stock for "${item.title}"`, "error");return;}
    }
    const invoiceNo=`INV-${Date.now()}`;
    const sale={
      invoiceNo,
      date:new Date().toLocaleDateString("en-BD",{year:"numeric",month:"long",day:"numeric"}),
      ...saleForm,
      items:saleItems.map(i=>({title:i.title,author:i.author,edition:i.edition,qty:i.qty,unitPrice:i.unitPrice})),
      total:saleTotal,
    };
    setBooks(prev=>prev.map(b=>{const it=saleItems.find(i=>i.id===b.id);return it?{...b,stock:b.stock-it.qty}:b;}));
    setSalesHistory(prev=>[sale,...prev]);
    setSaleItems([]);
    setSaleForm({customerName:"",customerPhone:"",customerAddress:"",paymentMethod:"Cash"});
    setShowInvoice(generateInvoiceHTML(sale));
    notify("Sale complete! Invoice ready.");
  }, [books, saleItems, saleForm, saleTotal, notify, setBooks, setSalesHistory, setSaleItems, setSaleForm, setShowInvoice]);

  const printInvoice = () => {const w=window.open("","_blank");w.document.write(showInvoice);w.document.close();w.print();};

  // ── Stats ───────────────────────────────────────────────────────────────────
  const totalStock = books.reduce((s,b)=>s+b.stock,0);
  const totalValue = books.reduce((s,b)=>s+b.stock*b.discount,0);
  const totalRevenue = salesHistory.reduce((s,s2)=>s+s2.total,0);
  const lowStockCount = books.filter(b=>b.stock<50).length;

  // ── Downloads ───────────────────────────────────────────────────────────────
  const dlStockCSV = () => {
    downloadCSV([
      ["PROKASH PUBLICATIONS – Stock Report"],
      [`Generated: ${new Date().toLocaleString()}`],
      [],
      ["#","Title","Author","Category","Edition","Stock","Reg. Price","Sale Price","Stock Value","Status"],
      ...books.map((b,i)=>[i+1,b.title,b.author,b.category,b.edition,b.stock,b.price,b.discount,b.stock*b.discount,b.stock<50?"LOW":b.stock<100?"MEDIUM":"OK"]),
      [],
      ["","","","","TOTALS",totalStock,"","",totalValue,""],
    ],`Stock_Report_${new Date().toISOString().slice(0,10)}.csv`);
    notify("Stock Excel downloaded!");
  };
  const dlStockPDF = () => {
    const rows=books.slice().sort((a,b)=>a.stock-b.stock).map((b,i)=>`<tr><td>${i+1}</td><td><strong>${b.title}</strong></td><td>${b.author}</td><td>${b.category}</td><td>${b.edition}</td><td style="text-align:center;color:${b.stock<50?"#c0392b":"#333"};font-weight:${b.stock<50?700:400}">${b.stock}</td><td style="text-align:right">৳${b.price.toLocaleString()}</td><td style="text-align:right;color:#27ae60;font-weight:bold">৳${b.discount.toLocaleString()}</td><td style="text-align:right">৳${(b.stock*b.discount).toLocaleString()}</td><td><span class="badge ${b.stock<50?"low":b.stock<100?"med":"ok"}">${b.stock<50?"LOW":b.stock<100?"MED":"OK"}</span></td></tr>`).join("");
    openPrintWindow(`<h1>📦 Stock Report</h1><div class="meta">Generated: ${new Date().toLocaleString()}</div><div class="stats"><div class="stat">Titles<span>${books.length}</span></div><div class="stat">Total Copies<span>${totalStock.toLocaleString()}</span></div><div class="stat">Stock Value<span>৳${totalValue.toLocaleString()}</span></div><div class="stat">Low Stock<span>${lowStockCount}</span></div></div><table><thead><tr><th>#</th><th>Title</th><th>Author</th><th>Category</th><th>Edition</th><th>Stock</th><th>Reg. Price</th><th>Sale Price</th><th>Value</th><th>Status</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="5" style="text-align:right">TOTALS</td><td style="text-align:center">${totalStock.toLocaleString()}</td><td colspan="2"></td><td style="text-align:right">৳${totalValue.toLocaleString()}</td><td></td></tr></tfoot></table>`,"Stock Report – Prokash Publications");
    notify("PDF opened → Ctrl+P to save as PDF");
  };
  const dlSalesCSV = () => {
    if(!salesHistory.length){notify("No sales yet","error");return;}
    downloadCSV([
      ["PROKASH PUBLICATIONS – Sales History"],
      [`Generated: ${new Date().toLocaleString()}`],
      [],
      ["Invoice","Date","Customer","Phone","Address","Books","Payment","Total (BDT)"],
      ...salesHistory.map(s=>[s.invoiceNo,s.date,s.customerName,s.customerPhone,s.customerAddress||"",s.items.map(i=>`${i.title} x${i.qty}`).join("; "),s.paymentMethod,s.total]),
      [],
      ["","","","","","","GRAND TOTAL",totalRevenue],
    ],`Sales_${new Date().toISOString().slice(0,10)}.csv`);
    notify("Sales Excel downloaded!");
  };
  const dlSalesPDF = () => {
    if(!salesHistory.length){notify("No sales yet","error");return;}
    const totalQty=salesHistory.reduce((s,sale)=>s+sale.items.reduce((s2,i)=>s2+i.qty,0),0);
    const rows=salesHistory.map((s,i)=>`<tr><td>${i+1}</td><td><strong>${s.invoiceNo}</strong></td><td>${s.date}</td><td>${s.customerName}<br><small>${s.customerPhone}</small></td><td>${s.items.map(i=>`${i.title} ×${i.qty}`).join("<br>")}</td><td>${s.paymentMethod}</td><td style="text-align:right;font-weight:bold;color:#27ae60">৳${s.total.toLocaleString()}</td></tr>`).join("");
    openPrintWindow(`<h1>📋 Sales History</h1><div class="meta">Generated: ${new Date().toLocaleString()}</div><div class="stats"><div class="stat">Transactions<span>${salesHistory.length}</span></div><div class="stat">Revenue<span>৳${totalRevenue.toLocaleString()}</span></div><div class="stat">Avg Sale<span>৳${salesHistory.length?Math.round(totalRevenue/salesHistory.length).toLocaleString():0}</span></div><div class="stat">Copies Sold<span>${totalQty}</span></div></div><table><thead><tr><th>#</th><th>Invoice</th><th>Date</th><th>Customer</th><th>Books</th><th>Payment</th><th>Amount</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="6" style="text-align:right">GRAND TOTAL</td><td style="text-align:right">৳${totalRevenue.toLocaleString()}</td></tr></tfoot></table>`,"Sales Report – Prokash Publications");
    notify("PDF opened → Ctrl+P to save as PDF");
  };

  // ── Styles ──────────────────────────────────────────────────────────────────
  const tabs=[
    {id:"dashboard",label:"Dashboard",icon:"🏠"},
    {id:"books",label:"Books",icon:"📚"},
    {id:"sell",label:"Sell",icon:"🛒"},
    {id:"sales",label:"Sales History",icon:"📋"},
    {id:"categories",label:"Categories",icon:"🏷️"},
    {id:"reports",label:"Reports",icon:"📊"},
  ];
  const card = (color="#fff", border="1px solid #e0d8c8") => ({background:color,borderRadius:10,padding:20,border,boxShadow:"0 2px 12px rgba(0,0,0,.06)"});
  const btn = (bg="#1a1a2e",color="#e2c97e",pad="9px 18px") => ({background:bg,color,border:"none",padding:pad,borderRadius:7,cursor:"pointer",fontSize:13,fontFamily:"inherit",fontWeight:700,display:"flex",alignItems:"center",gap:6});

  // ── Sell tab filtered books ─────────────────────────────────────────────────
  const sellFiltered = useMemo(()=>books.filter(b=>!sellSearch||b.title.toLowerCase().includes(sellSearch.toLowerCase())||b.author.toLowerCase().includes(sellSearch.toLowerCase())),[books,sellSearch]);

  return (
    <div style={{fontFamily:"'Crimson Text',Georgia,serif",background:"#f4f0e8",minHeight:"100vh",color:"#1a1a2e"}}>
      <link href="https://fonts.googleapis.com/css2?family=Crimson+Text:wght@400;600&family=Playfair+Display:wght@700;900&display=swap" rel="stylesheet"/>

      {/* Toast */}
      {notification && (
        <div style={{position:"fixed",top:20,right:20,zIndex:9999,background:notification.type==="error"?"#c0392b":"#27ae60",color:"#fff",padding:"12px 24px",borderRadius:8,fontSize:14,boxShadow:"0 4px 20px rgba(0,0,0,.3)"}}>
          {notification.msg}
        </div>
      )}

      {/* Header */}
      <div style={{background:"#1a1a2e",color:"#e2c97e",padding:"0 30px",display:"flex",alignItems:"center",justifyContent:"space-between",borderBottom:"3px solid #b8962e"}}>
        <div style={{padding:"16px 0"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:24,fontWeight:900,letterSpacing:1}}>📚 PROKASH PUBLICATIONS</div>
          <div style={{fontSize:11,opacity:.7,marginTop:2}}>Publisher Management System — Data saved automatically</div>
        </div>
        <div style={{fontSize:12,opacity:.8}}>{new Date().toLocaleDateString("en-BD",{weekday:"long",year:"numeric",month:"long",day:"numeric"})}</div>
      </div>

      {/* Nav */}
      <div style={{background:"#16213e",display:"flex",borderBottom:"2px solid #b8962e",overflowX:"auto"}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>setActiveTab(t.id)} style={{background:activeTab===t.id?"#b8962e":"transparent",color:activeTab===t.id?"#1a1a2e":"#c8c8c8",border:"none",padding:"13px 20px",cursor:"pointer",fontSize:13,fontFamily:"'Crimson Text',serif",fontWeight:600,whiteSpace:"nowrap",transition:"all .2s"}}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      <div style={{padding:"24px 28px",maxWidth:1400,margin:"0 auto"}}>

        {/* ── DASHBOARD ─────────────────────────────────────────────────────── */}
        {activeTab==="dashboard" && (
          <div>
            <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:"0 0 20px"}}>Dashboard Overview</h2>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:14,marginBottom:28}}>
              {[
                {label:"Total Titles",value:books.length,icon:"📖",bg:"#1a1a2e"},
                {label:"Total Copies",value:totalStock.toLocaleString(),icon:"📦",bg:"#0f3460"},
                {label:"Stock Value",value:formatTaka(totalValue),icon:"💰",bg:"#533483"},
                {label:"Total Revenue",value:formatTaka(totalRevenue),icon:"📈",bg:"#27ae60"},
                {label:"Invoices",value:salesHistory.length,icon:"🧾",bg:"#e67e22"},
                {label:"Low Stock",value:lowStockCount,icon:"⚠️",bg:"#c0392b"},
              ].map((c,i)=>(
                <div key={i} style={{background:c.bg,color:"#e2c97e",borderRadius:10,padding:"18px 20px",boxShadow:"0 4px 15px rgba(0,0,0,.15)"}}>
                  <div style={{fontSize:26}}>{c.icon}</div>
                  <div style={{fontSize:22,fontFamily:"'Playfair Display',serif",fontWeight:700,margin:"6px 0 3px"}}>{c.value}</div>
                  <div style={{fontSize:11,opacity:.8}}>{c.label}</div>
                </div>
              ))}
            </div>

            {books.length===0 ? (
              <div style={{...card(),textAlign:"center",padding:60}}>
                <div style={{fontSize:48,marginBottom:16}}>📚</div>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:20,marginBottom:10}}>No books yet</div>
                <div style={{color:"#888",fontSize:14,marginBottom:20}}>Go to the Books tab to add your first book</div>
                <button onClick={()=>setActiveTab("books")} style={{...btn("#b8962e","#1a1a2e","11px 24px"),display:"inline-flex",margin:"0 auto"}}>📚 Go to Books</button>
              </div>
            ) : (
              <>
                <h3 style={{fontFamily:"'Playfair Display',serif",marginBottom:14}}>⚠️ Low Stock Books</h3>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:12}}>
                  {books.filter(b=>b.stock<100).sort((a,b)=>a.stock-b.stock).map(b=>(
                    <div key={b.id} style={{background:"#fff",borderRadius:8,padding:14,display:"flex",gap:12,alignItems:"center",border:`2px solid ${b.stock<50?"#c0392b":"#e67e22"}`}}>
                      <img src={b.image||`https://placehold.co/50x70/1a1a2e/e2c97e?text=${encodeURIComponent(b.title.slice(0,4))}`} alt="" style={{width:46,height:64,objectFit:"cover",borderRadius:4}}/>
                      <div>
                        <div style={{fontWeight:600,fontSize:14}}>{b.title}</div>
                        <div style={{fontSize:11,color:"#666"}}>{b.author}</div>
                        <div style={{fontSize:13,color:b.stock<50?"#c0392b":"#e67e22",fontWeight:700,marginTop:3}}>{b.stock} copies left</div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── BOOKS ─────────────────────────────────────────────────────────── */}
        {activeTab==="books" && (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18,flexWrap:"wrap",gap:10}}>
              <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:0}}>Book Catalog</h2>
              <button onClick={openAddModal} style={{...btn("#b8962e","#1a1a2e")}}>+ Add New Book</button>
            </div>
            <div style={{display:"flex",gap:10,marginBottom:18,flexWrap:"wrap"}}>
              <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔍 Search by title or author…" style={{flex:1,minWidth:220,padding:"9px 14px",border:"2px solid #1a1a2e",borderRadius:6,fontSize:14,fontFamily:"inherit",background:"#fff"}}/>
              <select value={filterCategory} onChange={e=>setFilterCategory(e.target.value)} style={{padding:"9px 12px",border:"2px solid #1a1a2e",borderRadius:6,fontSize:13,fontFamily:"inherit",background:"#fff"}}>
                <option value="All">All Categories</option>
                {CATEGORIES.map(c=><option key={c}>{c}</option>)}
              </select>
              <select value={filterAuthor} onChange={e=>setFilterAuthor(e.target.value)} style={{padding:"9px 12px",border:"2px solid #1a1a2e",borderRadius:6,fontSize:13,fontFamily:"inherit",background:"#fff"}}>
                <option value="All">All Authors</option>
                {authors.map(a=><option key={a}>{a}</option>)}
              </select>
            </div>
            <div style={{fontSize:13,color:"#777",marginBottom:14}}>{filteredBooks.length} book{filteredBooks.length!==1?"s":""} found</div>

            {filteredBooks.length===0 ? (
              <div style={{...card(),textAlign:"center",padding:60}}>
                <div style={{fontSize:40,marginBottom:12}}>📭</div>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,marginBottom:8}}>{books.length===0?"No books added yet":"No books match your search"}</div>
                {books.length===0 && <button onClick={openAddModal} style={{...btn("#1a1a2e","#e2c97e"),display:"inline-flex",margin:"16px auto 0"}}>+ Add Your First Book</button>}
              </div>
            ) : (
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(210px,1fr))",gap:18}}>
                {filteredBooks.map(book=>(
                  <div key={book.id} style={{background:"#fff",borderRadius:10,overflow:"hidden",boxShadow:"0 3px 12px rgba(0,0,0,.08)",border:"1px solid #e0d8c8",transition:"transform .2s",cursor:"default"}}
                    onMouseEnter={e=>e.currentTarget.style.transform="translateY(-3px)"}
                    onMouseLeave={e=>e.currentTarget.style.transform="translateY(0)"}>
                    <div style={{position:"relative"}}>
                      <img src={book.image||`https://placehold.co/210x180/1a1a2e/e2c97e?text=${encodeURIComponent(book.title.slice(0,8))}`} alt={book.title} style={{width:"100%",height:190,objectFit:"cover"}}/>
                      <span style={{position:"absolute",top:7,right:7,background:"#b8962e",color:"#1a1a2e",fontSize:10,padding:"3px 8px",borderRadius:10,fontWeight:700}}>{book.category}</span>
                      {book.stock<50 && <span style={{position:"absolute",top:7,left:7,background:"#c0392b",color:"#fff",fontSize:10,padding:"3px 8px",borderRadius:10,fontWeight:700}}>Low Stock</span>}
                    </div>
                    <div style={{padding:13}}>
                      <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,marginBottom:3,lineHeight:1.3}}>{book.title}</div>
                      <div style={{fontSize:11,color:"#666",marginBottom:7}}>by {book.author} • {book.edition} Ed.</div>
                      <div style={{display:"flex",gap:7,alignItems:"center",marginBottom:7}}>
                        <span style={{fontSize:15,fontWeight:700,color:"#27ae60"}}>{formatTaka(book.discount)}</span>
                        <span style={{fontSize:11,color:"#aaa",textDecoration:"line-through"}}>{formatTaka(book.price)}</span>
                        {book.price>0&&<span style={{fontSize:10,background:"#e8f5e9",color:"#27ae60",padding:"1px 5px",borderRadius:8}}>{Math.round((1-book.discount/book.price)*100)}% off</span>}
                      </div>
                      <div style={{fontSize:11,color:book.stock<50?"#c0392b":"#555",marginBottom:11}}>📦 {book.stock} copies in stock</div>
                      <div style={{display:"flex",gap:6}}>
                        <button onClick={()=>addToSale(book)} style={{flex:1,background:"#1a1a2e",color:"#e2c97e",border:"none",padding:"7px 4px",borderRadius:6,cursor:"pointer",fontSize:12,fontFamily:"inherit",fontWeight:600}}>🛒 Sell</button>
                        <button onClick={()=>openEditModal(book)} style={{background:"#f0e8d0",color:"#1a1a2e",border:"none",padding:"7px 10px",borderRadius:6,cursor:"pointer",fontSize:12}}>✏️</button>
                        <button onClick={()=>handleDeleteBook(book.id)} style={{background:"#fdecea",color:"#c0392b",border:"none",padding:"7px 10px",borderRadius:6,cursor:"pointer",fontSize:12}}>🗑️</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── SELL ──────────────────────────────────────────────────────────── */}
        {activeTab==="sell" && (
          <div style={{display:"grid",gridTemplateColumns:"1fr 370px",gap:22}}>
            <div>
              <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:"0 0 14px"}}>Sell Books</h2>
              <div style={card()}>
                <h3 style={{margin:"0 0 12px",fontSize:15}}>Select Books to Sell</h3>
                <input value={sellSearch} onChange={e=>setSellSearch(e.target.value)} placeholder="Search book…" style={{width:"100%",padding:"9px 14px",border:"2px solid #1a1a2e",borderRadius:6,fontSize:14,fontFamily:"inherit",boxSizing:"border-box",marginBottom:12}}/>
                {books.length===0 ? (
                  <div style={{textAlign:"center",padding:40,color:"#999"}}>Add books first from the Books tab</div>
                ) : (
                  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(185px,1fr))",gap:10,maxHeight:370,overflowY:"auto"}}>
                    {sellFiltered.map(book=>(
                      <div key={book.id} style={{border:"1px solid #e0d8c8",borderRadius:8,padding:10,display:"flex",gap:9,alignItems:"center",background:"#fafaf8",cursor:"pointer",transition:"border-color .15s"}}
                        onClick={()=>addToSale(book)}
                        onMouseEnter={e=>e.currentTarget.style.borderColor="#b8962e"}
                        onMouseLeave={e=>e.currentTarget.style.borderColor="#e0d8c8"}>
                        <img src={book.image||`https://placehold.co/40x55/1a1a2e/e2c97e?text=Book`} alt="" style={{width:38,height:52,objectFit:"cover",borderRadius:3,flexShrink:0}}/>
                        <div>
                          <div style={{fontSize:12,fontWeight:600,lineHeight:1.3}}>{book.title}</div>
                          <div style={{fontSize:10,color:"#666"}}>{book.author}</div>
                          <div style={{fontSize:12,color:"#27ae60",fontWeight:700}}>{formatTaka(book.discount)}</div>
                          <div style={{fontSize:10,color:book.stock<50?"#c0392b":"#888"}}>Stock: {book.stock}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Cart panel */}
            <div>
              <div style={{background:"#1a1a2e",color:"#e2c97e",borderRadius:10,padding:20,position:"sticky",top:20}}>
                <h3 style={{fontFamily:"'Playfair Display',serif",fontSize:19,margin:"0 0 14px"}}>🛒 Current Sale</h3>
                {saleItems.length===0 ? (
                  <div style={{textAlign:"center",padding:"28px 0",opacity:.55,fontSize:13}}>No books added yet.<br/>Click a book to add.</div>
                ) : (
                  <div style={{marginBottom:14}}>
                    {saleItems.map(item=>(
                      <div key={item.id} style={{background:"rgba(255,255,255,.07)",borderRadius:8,padding:11,marginBottom:9}}>
                        <div style={{fontSize:13,fontWeight:600}}>{item.title}</div>
                        <div style={{fontSize:11,opacity:.7,marginBottom:7}}>{item.author} • {formatTaka(item.unitPrice)} each</div>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                          <div style={{display:"flex",gap:7,alignItems:"center"}}>
                            <button onClick={()=>updateQty(item.id,item.qty-1)} style={{background:"#b8962e",color:"#1a1a2e",border:"none",width:25,height:25,borderRadius:4,cursor:"pointer",fontSize:15,fontWeight:700}}>−</button>
                            <span style={{minWidth:22,textAlign:"center"}}>{item.qty}</span>
                            <button onClick={()=>updateQty(item.id,item.qty+1)} style={{background:"#b8962e",color:"#1a1a2e",border:"none",width:25,height:25,borderRadius:4,cursor:"pointer",fontSize:15,fontWeight:700}}>+</button>
                          </div>
                          <span style={{fontWeight:700}}>{formatTaka(item.qty*item.unitPrice)}</span>
                        </div>
                      </div>
                    ))}
                    <div style={{borderTop:"1px solid rgba(255,255,255,.2)",paddingTop:11,fontSize:17,fontWeight:700,display:"flex",justifyContent:"space-between"}}>
                      <span>Total</span><span>{formatTaka(saleTotal)}</span>
                    </div>
                  </div>
                )}
                <div style={{borderTop:"1px solid rgba(255,255,255,.14)",paddingTop:14,marginTop:6}}>
                  <div style={{fontSize:13,opacity:.8,marginBottom:10,fontWeight:600}}>Customer Info</div>
                  {[{key:"customerName",ph:"Customer name *"},{key:"customerPhone",ph:"Phone number *"},{key:"customerAddress",ph:"Address (optional)"}].map(f=>(
                    <input key={f.key} value={saleForm[f.key]} onChange={e=>setSaleForm(p=>({...p,[f.key]:e.target.value}))} placeholder={f.ph}
                      style={{width:"100%",marginBottom:8,padding:"8px 11px",border:"1px solid rgba(255,255,255,.2)",borderRadius:6,background:"rgba(255,255,255,.08)",color:"#e2c97e",fontSize:13,boxSizing:"border-box",fontFamily:"inherit"}}/>
                  ))}
                  <select value={saleForm.paymentMethod} onChange={e=>setSaleForm(p=>({...p,paymentMethod:e.target.value}))}
                    style={{width:"100%",marginBottom:14,padding:"8px 11px",border:"1px solid rgba(255,255,255,.2)",borderRadius:6,background:"#16213e",color:"#e2c97e",fontSize:13}}>
                    {PAYMENTS.map(m=><option key={m}>{m}</option>)}
                  </select>
                  <button onClick={completeSale} style={{width:"100%",background:"#b8962e",color:"#1a1a2e",border:"none",padding:"12px",borderRadius:8,cursor:"pointer",fontSize:15,fontFamily:"'Playfair Display',serif",fontWeight:700}}>
                    ✅ Complete Sale & Invoice
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── SALES HISTORY ─────────────────────────────────────────────────── */}
        {activeTab==="sales" && (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18,flexWrap:"wrap",gap:10}}>
              <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:0}}>Sales History</h2>
              <div style={{display:"flex",gap:8}}>
                <button onClick={dlSalesCSV} style={{...btn("#27ae60","#fff")}}>📊 Excel</button>
                <button onClick={dlSalesPDF} style={{...btn("#c0392b","#fff")}}>📄 PDF</button>
              </div>
            </div>
            {salesHistory.length===0 ? (
              <div style={{...card(),textAlign:"center",padding:60}}>
                <div style={{fontSize:40,marginBottom:12}}>📋</div>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,color:"#888"}}>No sales recorded yet</div>
              </div>
            ) : salesHistory.map((sale,i)=>(
              <div key={i} style={{...card(),marginBottom:14,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10}}>
                <div>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700}}>{sale.invoiceNo}</div>
                  <div style={{fontSize:12,color:"#666",marginTop:3}}>{sale.date} • {sale.customerName} • {sale.customerPhone}</div>
                  <div style={{fontSize:11,color:"#888",marginTop:2}}>{sale.items.length} title(s) • {sale.paymentMethod}</div>
                  <div style={{fontSize:11,color:"#888",marginTop:1}}>{sale.items.map(it=>`${it.title} ×${it.qty}`).join(", ")}</div>
                </div>
                <div style={{textAlign:"right"}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,color:"#27ae60"}}>{formatTaka(sale.total)}</div>
                  <button onClick={()=>setShowInvoice(generateInvoiceHTML(sale))} style={{...btn("#1a1a2e","#e2c97e","6px 14px"),marginTop:7,fontSize:12}}>🖨️ Print Invoice</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── CATEGORIES ────────────────────────────────────────────────────── */}
        {activeTab==="categories" && (
          <div>
            <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:"0 0 22px"}}>Categories</h2>
            <h3 style={{marginBottom:14}}>By Category</h3>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:14,marginBottom:28}}>
              {CATEGORIES.map(cat=>{
                const cb=books.filter(b=>b.category===cat);
                if(!cb.length) return null;
                return <div key={cat} style={{...card(),cursor:"pointer"}} onClick={()=>{setFilterCategory(cat);setActiveTab("books");}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:17,fontWeight:700,marginBottom:6}}>{cat}</div>
                  <div style={{fontSize:13,color:"#666",marginBottom:4}}>{cb.length} titles • {cb.reduce((s,b)=>s+b.stock,0)} copies</div>
                  <div style={{fontSize:11,color:"#999"}}>{cb.map(b=>b.title).join(", ")}</div>
                </div>;
              })}
            </div>
            <h3 style={{marginBottom:14}}>By Author</h3>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:14}}>
              {authors.map(author=>{
                const ab=books.filter(b=>b.author===author);
                return <div key={author} style={{background:"#1a1a2e",color:"#e2c97e",borderRadius:10,padding:18,cursor:"pointer"}} onClick={()=>{setFilterAuthor(author);setActiveTab("books");}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,marginBottom:6}}>✍️ {author}</div>
                  <div style={{fontSize:13,opacity:.8}}>{ab.length} titles • {ab.reduce((s,b)=>s+b.stock,0)} copies</div>
                  <div style={{fontSize:12,opacity:.6,marginTop:4}}>{ab.map(b=>b.title).join(", ")}</div>
                </div>;
              })}
              {authors.length===0&&<div style={{...card(),color:"#999",textAlign:"center",padding:40}}>No authors yet</div>}
            </div>
          </div>
        )}

        {/* ── REPORTS ───────────────────────────────────────────────────────── */}
        {activeTab==="reports" && (
          <div>
            <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:26,margin:"0 0 22px"}}>Reports & Analytics</h2>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18}}>
              <div style={card()}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
                  <h3 style={{fontFamily:"'Playfair Display',serif",margin:0}}>📦 Stock Report</h3>
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={dlStockCSV} style={{...btn("#27ae60","#fff","7px 13px"),fontSize:12}}>📊 Excel</button>
                    <button onClick={dlStockPDF} style={{...btn("#c0392b","#fff","7px 13px"),fontSize:12}}>📄 PDF</button>
                  </div>
                </div>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5}}>
                  <thead><tr style={{background:"#1a1a2e",color:"#e2c97e"}}>
                    <th style={{padding:"8px 10px",textAlign:"left"}}>Book</th>
                    <th style={{padding:"8px 10px",textAlign:"center"}}>Stock</th>
                    <th style={{padding:"8px 10px",textAlign:"right"}}>Value</th>
                  </tr></thead>
                  <tbody>
                    {books.length===0?<tr><td colSpan={3} style={{textAlign:"center",padding:30,color:"#aaa"}}>No books yet</td></tr>:
                    books.slice().sort((a,b)=>a.stock-b.stock).map(b=>(
                      <tr key={b.id} style={{borderBottom:"1px solid #eee"}}>
                        <td style={{padding:"7px 10px"}}><div style={{fontWeight:600}}>{b.title}</div><div style={{fontSize:10,color:"#888"}}>{b.author}</div></td>
                        <td style={{padding:"7px 10px",textAlign:"center",color:b.stock<50?"#c0392b":"#333",fontWeight:b.stock<50?700:400}}>{b.stock}</td>
                        <td style={{padding:"7px 10px",textAlign:"right"}}>{formatTaka(b.stock*b.discount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {books.length>0&&<tfoot><tr style={{background:"#f4f0e8",fontWeight:700}}>
                    <td style={{padding:"8px 10px"}}>TOTAL</td>
                    <td style={{padding:"8px 10px",textAlign:"center"}}>{totalStock}</td>
                    <td style={{padding:"8px 10px",textAlign:"right"}}>{formatTaka(totalValue)}</td>
                  </tr></tfoot>}
                </table>
              </div>

              <div style={card()}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
                  <h3 style={{fontFamily:"'Playfair Display',serif",margin:0}}>💹 Sales Report</h3>
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={dlSalesCSV} style={{...btn("#27ae60","#fff","7px 13px"),fontSize:12}}>📊 Excel</button>
                    <button onClick={dlSalesPDF} style={{...btn("#c0392b","#fff","7px 13px"),fontSize:12}}>📄 PDF</button>
                  </div>
                </div>
                {salesHistory.length===0?<div style={{textAlign:"center",padding:40,color:"#aaa"}}>No sales yet</div>:(
                  <div>
                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:16}}>
                      {[
                        {label:"Transactions",value:salesHistory.length},
                        {label:"Total Revenue",value:formatTaka(totalRevenue)},
                        {label:"Avg Sale",value:formatTaka(Math.round(totalRevenue/salesHistory.length))},
                        {label:"Copies Sold",value:salesHistory.reduce((s,sale)=>s+sale.items.reduce((s2,i)=>s2+i.qty,0),0)},
                      ].map((s,i)=>(
                        <div key={i} style={{background:"#f4f0e8",padding:12,borderRadius:8}}>
                          <div style={{fontSize:18,fontFamily:"'Playfair Display',serif",fontWeight:700}}>{s.value}</div>
                          <div style={{fontSize:11,color:"#666"}}>{s.label}</div>
                        </div>
                      ))}
                    </div>
                    <div style={{fontSize:13,fontWeight:600,marginBottom:8}}>Recent Transactions</div>
                    {salesHistory.slice(0,6).map((s,i)=>(
                      <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"1px solid #eee",fontSize:12}}>
                        <div><span style={{fontWeight:600}}>{s.invoiceNo}</span><br/><span style={{color:"#888"}}>{s.customerName} • {s.date}</span></div>
                        <div style={{fontWeight:700,color:"#27ae60"}}>{formatTaka(s.total)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── ADD / EDIT BOOK MODAL ─────────────────────────────────────────── */}
      {showAddBook && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.65)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div style={{background:"#fff",borderRadius:12,padding:28,width:520,maxWidth:"100%",maxHeight:"90vh",overflowY:"auto"}}>
            <h3 style={{fontFamily:"'Playfair Display',serif",fontSize:20,margin:"0 0 18px"}}>{editBook?"✏️ Edit Book":"+ Add New Book"}</h3>

            {/* Image upload */}
            <div style={{marginBottom:16}}>
              <label style={{fontSize:13,color:"#555",display:"block",marginBottom:6}}>Book Cover Image</label>
              <div style={{display:"flex",gap:14,alignItems:"flex-start"}}>
                <div style={{width:90,height:120,borderRadius:6,border:"2px dashed #c8b97a",background:"#f9f6ee",overflow:"hidden",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}
                  onClick={()=>fileInputRef.current?.click()}>
                  {imagePreview
                    ? <img src={imagePreview} alt="cover" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                    : <div style={{textAlign:"center",color:"#b8962e",fontSize:11,padding:8}}><div style={{fontSize:22,marginBottom:4}}>📷</div>Click to upload</div>
                  }
                </div>
                <div>
                  <input ref={fileInputRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleImageUpload}/>
                  <button onClick={()=>fileInputRef.current?.click()} style={{...btn("#b8962e","#1a1a2e","9px 16px"),fontSize:12,marginBottom:8}}>📷 Choose Image</button>
                  {imagePreview && <button onClick={()=>{setImagePreview("");setNewBook(p=>({...p,image:""}));}} style={{...btn("#eee","#333","9px 16px"),fontSize:12,display:"flex"}}>✕ Remove</button>}
                  <div style={{fontSize:11,color:"#aaa",marginTop:6}}>JPG, PNG • Max 2MB</div>
                </div>
              </div>
            </div>

            {/* Text fields */}
            {[
              {label:"Book Title *",key:"title",type:"text"},
              {label:"Author Name *",key:"author",type:"text"},
              {label:"Edition (e.g. 1st, 2nd)",key:"edition",type:"text"},
              {label:"Stock Quantity",key:"stock",type:"number"},
              {label:"Regular Price (৳)",key:"price",type:"number"},
              {label:"Discount / Sale Price (৳)",key:"discount",type:"number"},
              {label:"Description",key:"description",type:"text"},
            ].map(f=>(
              <div key={f.key} style={{marginBottom:12}}>
                <label style={{fontSize:12,color:"#555",display:"block",marginBottom:4}}>{f.label}</label>
                <input type={f.type} value={newBook[f.key]} onChange={e=>setNewBook(p=>({...p,[f.key]:f.type==="number"?+e.target.value:e.target.value}))}
                  style={{width:"100%",padding:"8px 11px",border:"2px solid #e0d8c8",borderRadius:6,fontSize:14,fontFamily:"inherit",boxSizing:"border-box"}}/>
              </div>
            ))}

            <div style={{marginBottom:18}}>
              <label style={{fontSize:12,color:"#555",display:"block",marginBottom:4}}>Category</label>
              <select value={newBook.category} onChange={e=>setNewBook(p=>({...p,category:e.target.value}))}
                style={{width:"100%",padding:"8px 11px",border:"2px solid #e0d8c8",borderRadius:6,fontSize:14,fontFamily:"inherit"}}>
                {CATEGORIES.map(c=><option key={c}>{c}</option>)}
              </select>
            </div>

            <div style={{display:"flex",gap:10}}>
              <button onClick={handleSaveBook} style={{flex:1,...btn("#1a1a2e","#e2c97e","12px"),justifyContent:"center",fontSize:15}}>
                {editBook?"💾 Save Changes":"✅ Add Book"}
              </button>
              <button onClick={()=>{setShowAddBook(false);setEditBook(null);}} style={{flex:1,...btn("#eee","#333","12px"),justifyContent:"center",fontSize:15}}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ── INVOICE MODAL ─────────────────────────────────────────────────── */}
      {showInvoice && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div style={{background:"#fff",borderRadius:12,padding:26,width:620,maxWidth:"100%",maxHeight:"88vh",overflowY:"auto"}}>
            <h3 style={{fontFamily:"'Playfair Display',serif",margin:"0 0 14px"}}>🧾 Invoice Ready</h3>
            <div dangerouslySetInnerHTML={{__html:showInvoice}} style={{fontSize:"83%",border:"1px solid #ddd",borderRadius:8,padding:10}}/>
            <div style={{display:"flex",gap:10,marginTop:14}}>
              <button onClick={printInvoice} style={{flex:1,...btn("#1a1a2e","#e2c97e","12px"),justifyContent:"center",fontSize:14}}>🖨️ Print Invoice</button>
              <button onClick={()=>setShowInvoice(null)} style={{flex:1,...btn("#eee","#333","12px"),justifyContent:"center",fontSize:14}}>Close</button>
            </div>
          </div>
        </div>
      )}

      <style>{`*{box-sizing:border-box}input::placeholder{color:#bbb}select option{background:#fff;color:#1a1a2e}`}</style>
    </div>
  );
}
