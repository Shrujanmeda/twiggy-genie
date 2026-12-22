import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, Store, ShieldCheck, Settings2, MapPin, ShieldAlert, ShoppingBag, X } from 'lucide-react';
import { api, getToken, setToken } from './api';
import { Cart, Order, PreferenceMemory, User } from './types';
import { AuthModal } from './components/AuthModal';
import { GenieChat } from './components/GenieChat';
import { LiveCartPanel } from './components/LiveCartPanel';
import { RestaurantBrowser } from './components/RestaurantBrowser';
import { ProfileDrawer } from './components/ProfileDrawer';
import { GroupOrderView } from './components/GroupOrderView';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<'chat' | 'browse'>('chat');
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [memory, setMemory] = useState<PreferenceMemory | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [shieldCount, setShieldCount] = useState(0);
  const [groupId, setGroupId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('group')
  );

  const refreshAll = useCallback(async () => {
    try {
      const [c, o, m, s] = await Promise.all([api.cart(), api.orders(), api.memory(), api.securityEvents()]);
      setCart(c);
      setOrders(o.orders);
      setMemory(m);
      setShieldCount(s.events.length);
    } catch {
      /* ignore transient */
    }
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        return refreshAll();
      })
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, [refreshAll]);

  // G3: Live SSE order tracking subscription for any active order
  useEffect(() => {
    const token = getToken();
    if (!user || !token) return;
    const liveOrder = orders.find((o) => o.order_id === activeOrderId && !['DELIVERED', 'CANCELLED'].includes(o.status))
      || orders.find((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    if (!liveOrder) return;

    const es = new EventSource(`/api/orders/${liveOrder.order_id}/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('status', (ev: MessageEvent) => {
      try {
        const updated: Order = JSON.parse(ev.data);
        setOrders((prev) => prev.map((o) => (o.order_id === updated.order_id ? updated : o)));
      } catch {
        /* ignore */
      }
    });
    es.addEventListener('heartbeat', (ev: MessageEvent) => {
      try {
        const hb = JSON.parse(ev.data);
        setOrders((prev) =>
          prev.map((o) =>
            o.order_id === liveOrder.order_id
              ? { ...o, status: hb.status, remaining_eta_minutes: hb.remaining_eta_minutes }
              : o
          )
        );
      } catch {
        /* ignore */
      }
    });
    es.onerror = () => es.close();
    return () => es.close();
  }, [user, activeOrderId, orders.length]);

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setProfileOpen(false);
  };

  if (groupId) {
    return (
      <GroupOrderView
        groupId={groupId}
        isAuthenticated={!!user}
        onImported={(c) => {
          setCart(c);
          setGroupId(null);
          window.history.replaceState({}, '', '/');
        }}
        onBack={() => {
          setGroupId(null);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center text-slate-400 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthModal
        onAuth={(u) => {
          setUser(u);
          refreshAll();
        }}
      />
    );
  }

  return (
    <div className="h-screen bg-surface-950 flex flex-col overflow-hidden">
      {/* Top Navbar */}
      <header className="px-4 md:px-6 h-14 border-b border-slate-800/80 bg-surface-900/90 backdrop-blur flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-amber-500 flex items-center justify-center font-black text-white text-sm">
            T
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-white">Twiggy Genie</div>
            <div className="text-[10px] text-slate-400 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-brand-400" />
              {user.city}
            </div>
          </div>
        </div>

        {/* Center Switcher */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-surface-950 border border-slate-800">
          <button
            onClick={() => setView('chat')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              view === 'chat' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Genie Chat
          </button>
          <button
            onClick={() => setView('browse')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              view === 'browse' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            Browse
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setProfileOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-surface-950 border border-slate-800 text-[11px] font-semibold text-emerald-300"
            title="Code-enforced security shield events"
          >
            {shieldCount > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>{shieldCount} blocked</span>
          </button>

          <button
            onClick={() => setProfileOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-800 hover:bg-surface-700 border border-slate-700 text-xs font-semibold text-white transition"
          >
            <Settings2 className="w-3.5 h-3.5 text-brand-400" />
            <span className="hidden md:inline">{user.name.split(' ')[0]}</span>
            <span className="px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-300 text-[10px] uppercase">
              {user.diet}
            </span>
          </button>
        </div>
      </header>

      {/* Main Split Layout */}
      <main className="flex-1 min-h-0 p-3 md:p-4 grid lg:grid-cols-[1fr_360px] gap-4 overflow-hidden">
        <div className="min-h-0 h-full overflow-hidden">
          {view === 'chat' ? (
            <GenieChat
              user={user}
              memory={memory}
              onCartUpdate={setCart}
              onOrderPlaced={(oid) => {
                setActiveOrderId(oid);
                refreshAll();
              }}
              onRefreshSecurity={() => api.securityEvents().then((s) => setShieldCount(s.events.length)).catch(() => {})}
            />
          ) : (
            <RestaurantBrowser
              user={user}
              onCartUpdate={setCart}
              onGroupCreated={(gid) => {
                setGroupId(gid);
                window.history.replaceState({}, '', `/?group=${gid}`);
              }}
            />
          )}
        </div>

        <div className="min-h-0 h-full hidden lg:block">
          <LiveCartPanel
            cart={cart}
            orders={orders}
            activeOrderId={activeOrderId}
            onCartUpdate={setCart}
            onOrdersRefresh={refreshAll}
            onClearActiveOrder={() => setActiveOrderId(null)}
          />
        </div>
      </main>

      {/* Mobile Floating Cart / Orders Button */}
      <button
        onClick={() => setMobileCartOpen(true)}
        className="lg:hidden fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-xl shadow-brand-500/30 border border-brand-400/40"
        aria-label="Open Cart and Orders"
      >
        <ShoppingBag className="w-4 h-4" />
        <span>
          {cart?.item_count ? `${cart.item_count} · ₹${cart.total}` : `Orders (${orders.length})`}
        </span>
      </button>

      {/* Mobile Slide-Over Cart / Orders Drawer */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
          <div className="w-full max-w-sm h-full bg-surface-950 border-l border-slate-800 flex flex-col p-3 gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">Cart & Live Orders</span>
              <button
                onClick={() => setMobileCartOpen(false)}
                className="p-1.5 rounded-lg bg-surface-900 border border-slate-800 text-slate-400 hover:text-white"
                aria-label="Close Cart Drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <LiveCartPanel
                cart={cart}
                orders={orders}
                activeOrderId={activeOrderId}
                onCartUpdate={setCart}
                onOrdersRefresh={refreshAll}
                onClearActiveOrder={() => setActiveOrderId(null)}
              />
            </div>
          </div>
        </div>
      )}

      <ProfileDrawer
        user={user}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onUpdate={(u) => {
          setUser(u);
          refreshAll();
        }}
        onLogout={handleLogout}
      />
    </div>
  );
}

export default App;
