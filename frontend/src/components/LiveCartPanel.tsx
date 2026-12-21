import React, { useState } from 'react';
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  FastForward,
  XCircle,
  Package,
} from 'lucide-react';
import { api } from '../api';
import { Cart, Order, OrderPreview } from '../types';

interface Props {
  cart: Cart | null;
  orders: Order[];
  activeOrderId: string | null;
  onCartUpdate: (c: Cart) => void;
  onOrdersRefresh: () => void;
  onClearActiveOrder: () => void;
}

const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export const LiveCartPanel: React.FC<Props> = ({
  cart,
  orders,
  activeOrderId,
  onCartUpdate,
  onOrdersRefresh,
}) => {
  const [tab, setTab] = useState<'cart' | 'orders'>(activeOrderId ? 'orders' : 'cart');
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [hvChecked, setHvChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (activeOrderId) setTab('orders');
  }, [activeOrderId]);

  const updateQty = async (dishId: string, qty: number) => {
    setErr('');
    setPreview(null);
    try {
      const updated = await api.updateCartItem(dishId, qty);
      onCartUpdate(updated);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handlePreview = async () => {
    setErr('');
    setBusy(true);
    setHvChecked(false);
    try {
      const p = await api.previewOrder();
      setPreview(p);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    setErr('');
    setBusy(true);
    try {
      await api.placeOrder(preview.confirmation_id, hvChecked || !preview.requires_high_value_confirmation);
      setPreview(null);
      setHvChecked(false);
      onCartUpdate({
        restaurant: null,
        items: [],
        item_count: 0,
        subtotal: 0,
        delivery_fee: 0,
        tax: 0,
        total: 0,
        eta_minutes: null,
      });
      onOrdersRefresh();
      setTab('orders');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async (orderId: string) => {
    await api.advanceOrder(orderId);
    onOrdersRefresh();
  };

  const handleCancel = async (orderId: string) => {
    setErr('');
    try {
      await api.cancelOrder(orderId);
      onOrdersRefresh();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="flex flex-col h-full bg-surface-900/50 rounded-2xl border border-slate-800/80 overflow-hidden">
      {/* Tabs */}
      <div className="p-2 border-b border-slate-800/80 bg-surface-900/80 flex gap-1.5">
        <button
          onClick={() => setTab('cart')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
            tab === 'cart' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white hover:bg-surface-800'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          Cart {cart?.item_count ? `(${cart.item_count})` : ''}
        </button>
        <button
          onClick={() => setTab('orders')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
            tab === 'orders' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white hover:bg-surface-800'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          Orders ({orders.length})
        </button>
      </div>

      {err && (
        <div className="m-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{err}</span>
        </div>
      )}

      {tab === 'cart' ? (
        <div className="flex-1 overflow-y-auto p-4 flex flex-col">
          {!cart || cart.items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10 text-slate-500">
              <ShoppingBag className="w-10 h-10 mb-3 opacity-30" />
              <p className="text-sm font-medium text-slate-400">Your cart is empty</p>
              <p className="text-xs mt-1">Ask Genie or browse restaurants to add safe dishes.</p>
            </div>
          ) : (
            <div className="space-y-4 flex-1 flex flex-col">
              {cart.restaurant && (
                <div className="p-3 rounded-xl bg-surface-950 border border-slate-800 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">{cart.restaurant.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {cart.restaurant.cuisine} · {cart.restaurant.city}
                    </div>
                  </div>
                  {cart.eta_minutes && (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold">
                      <Clock className="w-3 h-3" />
                      {cart.eta_minutes}m
                    </span>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                {cart.items.map((it) => (
                  <div
                    key={it.dish_id}
                    className="p-3 rounded-xl bg-surface-800/70 border border-slate-700/60 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            it.veg_type === 'veg'
                              ? 'bg-emerald-400'
                              : it.veg_type === 'egg'
                              ? 'bg-amber-400'
                              : 'bg-rose-400'
                          }`}
                        />
                        <span className="text-xs font-semibold text-white truncate">{it.dish_name}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        ₹{it.unit_price} · spice {it.spice_level}/5{it.jain_friendly ? ' · Jain' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => updateQty(it.dish_id, it.quantity - 1)}
                        className="w-6 h-6 rounded-lg bg-surface-950 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-bold w-5 text-center text-white">{it.quantity}</span>
                      <button
                        onClick={() => updateQty(it.dish_id, it.quantity + 1)}
                        className="w-6 h-6 rounded-lg bg-surface-950 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Bill Summary */}
              <div className="mt-auto space-y-3 pt-3 border-t border-slate-800/80">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Delivery fee</span>
                    <span>₹{cart.delivery_fee}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>GST (5%)</span>
                    <span>₹{cart.tax}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-white pt-1.5 border-t border-slate-800">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                </div>

                {cart.requires_high_value_confirm && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                    <span>Exceeds ₹2,000 guardrail — explicit second confirmation required to place.</span>
                  </div>
                )}

                {!preview ? (
                  <div className="flex gap-2">
                    <button
                      onClick={() => api.clearCart().then(onCartUpdate)}
                      className="p-2.5 rounded-xl bg-surface-950 border border-slate-700 text-slate-400 hover:text-rose-400 transition"
                      title="Clear cart"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handlePreview}
                      disabled={busy}
                      className="flex-1 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold transition"
                    >
                      {busy ? 'Generating preview...' : 'Preview Order (get confirmation_id)'}
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-emerald-300 text-xs font-bold">
                      <ShieldCheck className="w-4 h-4" />
                      Ready to Confirm
                    </div>
                    <div className="text-[11px] text-slate-300 space-y-0.5">
                      <div>
                        Ticket: <code className="text-emerald-300 font-mono">{preview.confirmation_id}</code>
                      </div>
                      <div>Deliver to: {preview.delivery_address}</div>
                      <div>Total: ₹{preview.total} · ETA ~{preview.eta_minutes} mins</div>
                    </div>

                    {preview.requires_high_value_confirmation && (
                      <label className="flex items-start gap-2 text-[11px] text-amber-200 bg-amber-500/15 p-2 rounded-lg cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hvChecked}
                          onChange={(e) => setHvChecked(e.target.checked)}
                          className="mt-0.5 accent-amber-500"
                        />
                        <span>Yes, I explicitly confirm placing this high-value order above ₹2,000 (₹{preview.total}).</span>
                      </label>
                    )}

                    <div className="flex gap-2">
                      <button
                        onClick={() => setPreview(null)}
                        className="px-3 py-2 rounded-lg bg-surface-900 border border-slate-700 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handlePlace}
                        disabled={busy || (preview.requires_high_value_confirmation && !hvChecked)}
                        className="flex-1 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 transition"
                      >
                        {busy ? 'Placing...' : 'Confirm & Place Order'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {orders.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">No orders placed yet.</div>
          ) : (
            orders.map((ord) => {
              const stageIdx = STAGES.indexOf(ord.status);
              const isTerminal = ord.status === 'DELIVERED' || ord.status === 'CANCELLED';
              return (
                <div
                  key={ord.order_id}
                  className={`p-3.5 rounded-2xl bg-surface-950 border space-y-3 ${
                    ord.order_id === activeOrderId ? 'border-brand-500/60' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        {ord.restaurant_name}
                        <span className="font-mono text-[10px] text-slate-500">{ord.order_id}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        ₹{ord.total} · {ord.items.map((i) => `${i.quantity}x ${i.dish_name}`).join(', ')}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                        ord.status === 'DELIVERED'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : ord.status === 'CANCELLED'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-brand-500/20 text-brand-300'
                      }`}
                    >
                      {ord.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {ord.status !== 'CANCELLED' && (
                    <div className="space-y-1">
                      <div className="grid grid-cols-5 gap-1">
                        {STAGES.map((st, idx) => (
                          <div
                            key={st}
                            className={`h-1.5 rounded-full transition-all ${
                              idx <= stageIdx ? 'bg-emerald-400' : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>{ord.status === 'DELIVERED' ? 'Delivered' : `Live ETA ~${ord.remaining_eta_minutes}m`}</span>
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          SSE Live
                        </span>
                      </div>
                    </div>
                  )}

                  {!isTerminal && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleAdvance(ord.order_id)}
                        className="flex-1 py-1.5 rounded-lg bg-surface-800 hover:bg-surface-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1"
                      >
                        <FastForward className="w-3 h-3" />
                        Advance Stage
                      </button>
                      {ord.status !== 'OUT_FOR_DELIVERY' && (
                        <button
                          onClick={() => handleCancel(ord.order_id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-[11px] font-semibold text-rose-300 flex items-center gap-1"
                        >
                          <XCircle className="w-3 h-3" />
                          Cancel
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
