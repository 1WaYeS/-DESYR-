import { useEffect, useState, type FormEvent } from 'react';
import { money, useShop } from './ShopContext';
import './admin-dashboard.css';

type AdminOrder = { id:string;customerName:string;email:string;status:string;paymentStatus:string;total:string;createdAt:string;demo:boolean;address:{name:string;line:string;city:string;phone:string;postal_code?:string};items:{name:string;size:string;colour:string;quantity:number;unit_price:string}[];shipments:{brand_id:string;status:string;tracking_number:string}[];events:{kind:string;detail:string;createdAt:string}[] };
type Stock = {id:number;name:string;brand:string;size:string;colour:string;stock:number;price:string;active:boolean};
type Page = {page:number;pages:number;count:number};
type Data = {demo:boolean;summary:{orders:number;pending:number;orderValue:string;stockUnits:number;lowStock:number};permissions:{stock:boolean;orders:boolean};orders:AdminOrder[];inventory:Stock[];ordersPage:Page;stockPage:Page};
const transitions:Record<string,string[]> = {PLACED:['CONFIRMED','CANCELLED'],CONFIRMED:['SHIPPED','CANCELLED'],SHIPPED:['DELIVERED']};
const label = (value:string) => value.toLowerCase().replace(/_/g,' ');

export function AdminDashboard() {
  const shop = useShop();
  const [username,setUsername] = useState('');
  const [password,setPassword] = useState('');
  const [data,setData] = useState<Data|null>(null);
  const [tab,setTab] = useState<'orders'|'inventory'>('orders');
  const [query,setQuery] = useState('');
  const [brand,setBrand] = useState('');
  const [status,setStatus] = useState('');
  const [low,setLow] = useState(false);
  const [orderPage,setOrderPage] = useState(1);
  const [stockPage,setStockPage] = useState(1);
  const [reload,setReload] = useState(0);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const adminUrl = import.meta.env.VITE_SHOP_API_URL ? import.meta.env.VITE_SHOP_API_URL.replace(/\/api\/shop\/?$/, '/admin/') : '/admin/';
  useEffect(()=>{setData(null);setError('');},[shop.user?.id]);
  useEffect(()=>{
    if(!shop.connected || !shop.user?.staff)return;
    let active=true;
    setLoading(true);
    const timer=window.setTimeout(()=>{
      const params=new URLSearchParams({q:query,brand,status,low:low?'1':'0',ordersPage:String(orderPage),stockPage:String(stockPage)});
      shop.request<Data>('admin-data/?'+params).then(value=>{if(active){setData(value);setError('');}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    },200);
    return()=>{active=false;window.clearTimeout(timer);};
  },[shop.connected,shop.user?.id,shop.user?.staff,query,brand,status,low,orderPage,stockPage,reload,shop.request]);
  const run=async(action:()=>Promise<unknown>,message:string)=>{
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try {await action();setNotice(message);setReload(n=>n+1);}catch(e){setError(e instanceof Error?e.message:'Could not save this change.');}finally{setBusy(false);}
  };
  const filters=()=>{setOrderPage(1);setStockPage(1);};
  if(!shop.user?.staff)return <section className="desyr-admin-login">
    <span className="admin-eyebrow">DESYR / ADMINISTRATION</span><h3>Administrator sign in</h3>
    <p>Manage orders, delivery details and inventory in one place.</p>
    {shop.user && <p className="admin-alert">This customer account does not have administrator access. Sign in with an administrator account below.</p>}
    <form onSubmit={(event:FormEvent)=>{event.preventDefault();void run(()=>shop.authenticate(false,{email:username,password}),'');}}>
      <label>Username<input name="adminUsername" autoComplete="username" required value={username} onChange={e=>setUsername(e.target.value)} placeholder="Administrator username"/></label>
      <label>Password<input name="adminPassword" autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
      {error && <p role="alert" className="admin-alert">{error}</p>}
      <button className="shop-primary" disabled={busy || !shop.connected}>{busy?'Signing in…':'Sign in to admin →'}</button>
    </form>
    {!shop.connected && <p role="status">Start the DESYR backend to use administration.</p>}
  </section>;
  const page=data && (tab==='orders'?data.ordersPage:data.stockPage);
  return <section className="desyr-admin" aria-label="DESYR admin dashboard">
    <header className="admin-heading"><div><span className="admin-eyebrow">DESYR / CONTROL ROOM</span><h3>Orders &amp; inventory</h3><p>Signed in as {shop.user.username}</p></div><div className="admin-heading-actions"><button disabled={loading||busy} onClick={()=>setReload(n=>n+1)}>↻ Refresh data</button><a href={adminUrl} target="_blank" rel="noopener noreferrer">All backend records ↗</a><button disabled={busy} onClick={()=>void run(()=>shop.signOut(),'Signed out.')}>Sign out</button></div></header>
    <nav className="admin-management-links" aria-label="Administration tools">
      <a href={adminUrl+'commerce/product/'} target="_blank" rel="noopener noreferrer">Products</a>
      <a href={adminUrl+'commerce/customerprofile/'} target="_blank" rel="noopener noreferrer">Customers</a>
      <a href={adminUrl+'commerce/shipment/'} target="_blank" rel="noopener noreferrer">Deliveries</a>
      <a href={adminUrl+'commerce/supportticket/'} target="_blank" rel="noopener noreferrer">Support requests</a>
      <a href={adminUrl+'commerce/returnrequest/'} target="_blank" rel="noopener noreferrer">Returns</a>
      <a href={adminUrl+'price_alerts/pricealert/'} target="_blank" rel="noopener noreferrer">Price alerts</a>
    </nav>
    {data?.demo && <p className="admin-demo">Sample orders and inventory · No real delivery or payment is performed in this local environment.</p>}
    {notice && <p role="status" className="admin-success">{notice}</p>}{error && <p role="alert" className="admin-alert">{error}</p>}
    {data && <div className="admin-metrics">{[['Total orders',data.summary.orders],['Awaiting dispatch',data.summary.pending],['Order value',money(data.summary.orderValue)],['Units in stock',data.summary.stockUnits],['Low / out of stock',data.summary.lowStock]].map(([title,value])=><article key={title}><span>{title}</span><strong>{value}</strong></article>)}</div>}
    <div className="admin-tabs" role="group" aria-label="Admin sections"><button aria-pressed={tab==='orders'} onClick={()=>setTab('orders')}>Orders</button><button aria-pressed={tab==='inventory'} onClick={()=>setTab('inventory')}>Stock &amp; inventory</button></div>
    <div className="admin-filters"><label>Search orders or products<input type="search" value={query} onChange={e=>{setQuery(e.target.value);filters();}} placeholder="Customer, product or order ID"/></label><label>Brand<select value={brand} onChange={e=>{setBrand(e.target.value);filters();}}><option value="">All brands</option><option value="guzel">Guzel</option><option value="gorur-ghash">GoruGhash</option><option value="wrongs-and-rebels">Wrongs &amp; Rebels</option></select></label>{tab==='orders'?<label>Order status<select value={status} onChange={e=>{setStatus(e.target.value);filters();}}><option value="">All statuses</option>{['PLACED','CONFIRMED','SHIPPED','DELIVERED','CANCELLED'].map(s=><option key={s} value={s}>{label(s)}</option>)}</select></label>:<label className="admin-check"><input type="checkbox" checked={low} onChange={e=>{setLow(e.target.checked);filters();}}/>Only low / out of stock</label>}</div>
    {loading && <p role="status">Loading backend data…</p>}
    {data && <div className="admin-table-wrap" tabIndex={0} role="region" aria-label={tab==='orders'?'Order records':'Inventory records'}><table className="admin-table">
      {tab==='orders'?<><thead><tr><th>Order / customer</th><th>Total / payment</th><th>Status</th><th>Details &amp; actions</th></tr></thead><tbody>{data.orders.map(order=><tr key={order.id}><td><strong>#{order.id.slice(0,8).toUpperCase()}</strong>{order.demo&&<small className="admin-demo-tag">Sample order</small>}<span>{order.customerName}</span><small>{order.email}</small><small>{new Date(order.createdAt).toLocaleString()}</small></td><td><strong>{money(order.total)}</strong><span>Cash on delivery</span><small>{label(order.paymentStatus)}</small></td><td><span className={'admin-status admin-status--'+order.status.toLowerCase()}>{label(order.status)}</span></td><td><details><summary>View items &amp; delivery</summary><ul>{order.items.map((item,index)=><li key={index}>{item.name} · {item.size} · {item.colour} · Qty {item.quantity} · {money(item.unit_price)} each</li>)}</ul><address>{order.address.name}<br/>{order.address.line}, {order.address.city} {order.address.postal_code}<br/>{order.address.phone}</address><p>Full order ID: {order.id}</p>{order.shipments.map((s,i)=><p key={i}>{s.brand_id} · {label(s.status)} {s.tracking_number}</p>)}{order.events.map((event,i)=><p key={i}><strong>{event.kind}</strong> — {event.detail}</p>)}</details>{data.permissions.orders && transitions[order.status] && <form onSubmit={e=>{e.preventDefault();const value=String(new FormData(e.currentTarget).get('status'));void run(()=>shop.request('admin-orders/'+order.id+'/','POST',{status:value}),'Order status updated.');}}><select name="status" aria-label={'New status for order '+order.id.slice(0,8)} required defaultValue=""><option value="" disabled>Choose next status</option>{transitions[order.status].map(s=><option key={s} value={s}>{label(s)}</option>)}</select><button disabled={busy||loading}>Update order</button></form>}<a href={adminUrl+'commerce/order/'+order.id+'/change/'} target="_blank" rel="noopener noreferrer">Open full record ↗</a></td></tr>)}{!data.orders.length&&<tr><td colSpan={4}>No orders match these filters.</td></tr>}</tbody></>:<><thead><tr><th>Product / brand</th><th>Size / colour</th><th>Price</th><th>Stock</th><th>Update inventory</th></tr></thead><tbody>{data.inventory.map(item=><tr key={item.id}><td><strong>{item.name}</strong><small>{item.brand}</small></td><td>{item.size}<small>{item.colour||'As pictured'} · {item.active?'Active':'Inactive'}</small></td><td>{money(item.price)}</td><td><span className={'admin-status '+(item.stock===0?'admin-status--cancelled':item.stock<=3?'admin-status--placed':'admin-status--delivered')}>{item.stock} {item.stock===0?'· Out of stock':item.stock<=3?'· Low stock':'available'}</span></td><td>{data.permissions.stock?<form key={item.id+'-'+item.stock} onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void run(()=>shop.request('admin-stock/'+item.id+'/','POST',{stock:Number(form.get('stock')),expectedStock:item.stock,reason:'Inventory updated in DESYR admin dashboard'}),'Stock saved. The storefront now uses the updated quantity.');}}><input name="stock" aria-label={'Stock for '+item.name+' '+item.size} type="number" min="0" max="100000" step="1" required defaultValue={item.stock}/><button disabled={busy||loading}>Save stock</button></form>:<span>View only</span>}</td></tr>)}{!data.inventory.length&&<tr><td colSpan={5}>No stock items match these filters.</td></tr>}</tbody></>}
    </table></div>}
    {page && <footer className="admin-pagination"><span>{page.count} records · Page {page.page} of {page.pages}</span><button disabled={loading||page.page<=1} onClick={()=>tab==='orders'?setOrderPage(page.page-1):setStockPage(page.page-1)}>← Previous</button><button disabled={loading||page.page>=page.pages} onClick={()=>tab==='orders'?setOrderPage(page.page+1):setStockPage(page.page+1)}>Next →</button></footer>}
  </section>;
}
