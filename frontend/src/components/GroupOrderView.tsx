import React, { useEffect, useState } from 'react';
import { Users, Copy, Check, Plus, ShoppingCart, ArrowLeft, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import { Cart, GroupOrder } from '../types';

interface Props {
  groupId: string;
  isAuthenticated: boolean;
  onImported: (cart: Cart) => void;
  onBack: () => void;
}

export const GroupOrderView: React.FC<Props> = ({ groupId, isAuthenticated, onImported, onBack }) => {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [name, setName] = useState('');
  const [dishId, setDishId] = useState('');
  const [qty, setQty] = useState(1);
  const [copied, setCopied] = useState(false);
  const [blocked, setBlocked] = useState<{ dish_id: string; participant: string; reason: string }[]>([]);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const g = await api.getGroupOrder(groupId);
      setGroup(g);
      if (!dishId && g.available_dishes.length) setDishId(g.available_dishes[0].id);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [groupId]);

  const shareUrl = `${window.location.origin}/?group=${groupId}`;

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !dishId) return;
    setErr('');
    try {
      const updated = await api.addGroupItem(groupId, name.trim(), dishId, qty);
      setGroup(updated);
      setQty(1);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  const importToCart = async () => {
    setErr('');
    try {
      const res = await api.importGroupOrder(groupId);
      setBlocked(res.blocked_items || []);
      onImported(res.cart);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  if (!group) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center p-6 text-slate-400">
        {err || 'Loading group order...'}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-950 p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          Back to Twiggy Genie
        </button>
        <button
          onClick={copyLink}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface-900 border border-slate-700 text-xs font-semibold text-white hover:border-brand-500"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Link Copied!' : 'Copy Share Link'}
        </button>
      </div>

      <div className="p-6 rounded-3xl bg-surface-900 border border-slate-800 space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-400">
          <Users className="w-4 h-4" />
          Shared Group Order · {group.id}
        </div>
        <h1 className="text-2xl font-extrabold text-white">{group.title}</h1>
        <p className="text-sm text-slate-400">
          Restaurant: <strong className="text-white">{group.restaurant.name}</strong> ({group.restaurant.cuisine} ·{' '}
          {group.restaurant.city})
        </p>
      </div>

      {err && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs">{err}</div>}

      {blocked.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            Some group items were blocked by host's safety guardrails:
          </div>
          {blocked.map((b, i) => (
            <div key={i}>
              • {b.participant} ({b.dish_id}): {b.reason}
            </div>
          ))}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        {/* Add Item Form */}
        <form onSubmit={addItem} className="p-5 rounded-2xl bg-surface-900 border border-slate-800 space-y-4">
          <h3 className="text-sm font-bold text-white">Add Your Dish</h3>
          <div>
            <label className="text-xs text-slate-400 block mb-1">Your Name</label>
            <input
              required
              disabled={group.is_locked}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Priya"
              className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-slate-400 block mb-1">Dish</label>
            <select
              disabled={group.is_locked}
              value={dishId}
              onChange={(e) => setDishId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
            >
              {group.available_dishes.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} — ₹{d.price} ({d.veg_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-400 block mb-1">Quantity</label>
            <input
              type="number"
              min={1}
              max={10}
              disabled={group.is_locked}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              className="w-24 px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            disabled={group.is_locked}
            className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {group.is_locked ? 'Order Locked' : 'Add to Group Order'}
          </button>
        </form>

        {/* Current Items */}
        <div className="p-5 rounded-2xl bg-surface-900 border border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Everyone's Items ({group.items.length})</h3>
            <span className="text-sm font-bold text-brand-400">₹{group.subtotal}</span>
          </div>
          <div className="space-y-2 flex-1 max-h-64 overflow-y-auto">
            {group.items.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No items yet — share the link with friends!</p>
            ) : (
              group.items.map((it) => (
                <div key={it.id} className="p-2.5 rounded-xl bg-surface-950 border border-slate-800 flex justify-between text-xs">
                  <div>
                    <span className="font-semibold text-white">{it.participant_name}</span>
                    <span className="text-slate-400"> · {it.quantity}× {it.dish_name}</span>
                  </div>
                  <span className="font-semibold text-slate-200">₹{it.line_total}</span>
                </div>
              ))
            )}
          </div>
          {isAuthenticated && group.items.length > 0 && !group.is_locked && (
            <button
              onClick={importToCart}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <ShoppingCart className="w-4 h-4" />
              Import All to Host Cart (with Guardrails)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
