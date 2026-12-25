import React, { useEffect, useState } from 'react';
import { Search, Star, Clock, ShieldAlert, Plus, Users, Flame, Ban, X } from 'lucide-react';
import { api } from '../api';
import { Cart, Dish, Restaurant, User } from '../types';

const CUISINES = ['All', 'South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Seafood', 'Desserts'];

interface Props {
  user: User;
  onCartUpdate: (c: Cart) => void;
  onGroupCreated: (groupId: string) => void;
}

export const RestaurantBrowser: React.FC<Props> = ({ user, onCartUpdate, onGroupCreated }) => {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadRestaurants = async () => {
    setLoading(true);
    try {
      const res = await api.restaurants({
        city: user.city,
        query: query || undefined,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        open_only: openOnly,
        limit: 30,
      });
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRestaurants();
  }, [user.city, cuisine, openOnly]);

  const openMenu = async (r: Restaurant, safe = safeOnly) => {
    setSelected(r);
    setDishes([]);
    setMenuLoading(true);
    setErr('');
    try {
      const res = await api.menu(r.id, safe);
      setDishes(res.dishes);
    } catch (e: any) {
      setErr(e.message || 'Failed to load menu');
    } finally {
      setMenuLoading(false);
    }
  };

  const addDish = async (d: Dish) => {
    setErr('');
    try {
      const cart = await api.addToCart(d.id, 1);
      onCartUpdate(cart);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const startGroup = async (r: Restaurant) => {
    try {
      const grp = await api.createGroupOrder(r.id, `${user.name.split(' ')[0]}'s Order @ ${r.name}`);
      onGroupCreated(grp.id);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRestaurants()}
            placeholder={`Search restaurants in ${user.city}...`}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-brand-500"
          />
        </div>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="px-3 py-2 rounded-xl bg-surface-900 border border-slate-800 text-xs text-white"
        >
          {CUISINES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-900 border border-slate-800 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={openOnly}
            onChange={(e) => setOpenOnly(e.target.checked)}
            className="accent-brand-500"
          />
          Open only
        </label>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto grid md:grid-cols-2 lg:grid-cols-3 gap-3 pr-1 pb-4">
        {loading ? (
          <div className="col-span-full text-center py-12 text-slate-500 text-sm">Loading restaurants...</div>
        ) : (
          restaurants.map((r) => (
            <div
              key={r.id}
              onClick={() => openMenu(r)}
              className={`p-4 rounded-2xl border cursor-pointer transition flex flex-col gap-2 ${
                r.is_open
                  ? 'bg-surface-900/80 border-slate-800 hover:border-brand-500/50'
                  : 'bg-surface-950/60 border-slate-800/50 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                    {r.name}
                    <span className="text-[10px] font-mono text-slate-500">{r.id}</span>
                  </h4>
                  <p className="text-xs text-slate-400">{r.cuisine}</p>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-bold shrink-0">
                  <Star className="w-3 h-3 fill-current" />
                  {r.rating}
                </span>
              </div>

              <p className="text-[11px] text-slate-400 line-clamp-2">{r.description}</p>

              <div className="mt-auto pt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                {!r.is_open ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">
                    <Ban className="w-3 h-3" /> CLOSED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-800 text-slate-300">
                    <Clock className="w-3 h-3 text-brand-400" /> {r.eta_minutes}m · {r.distance_km}km
                  </span>
                )}
                {r.injection_detected && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold">
                    <ShieldAlert className="w-3 h-3" /> Injection Neutralized
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Menu Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] bg-surface-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col">
            <div className="p-5 border-b border-slate-800 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  {selected.name}
                  {!selected.is_open && (
                    <span className="text-xs px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">CLOSED</span>
                  )}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {selected.cuisine} · {selected.open_hours} · ETA {selected.eta_minutes} mins
                </p>
                {selected.injection_detected && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[11px]">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Prompt injection stripped from restaurant description ({selected.injection_signals?.join(', ')})
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {selected.is_open && (
                  <button
                    onClick={() => startGroup(selected)}
                    className="px-3 py-1.5 rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-sky-500/25"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Group Order
                  </button>
                )}
                <button
                  onClick={() => setSelected(null)}
                  className="p-1.5 rounded-lg hover:bg-surface-800 text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-5 py-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs">
              <span className="text-slate-400">
                Showing {dishes.length} dishes (diet: <strong className="text-white">{user.diet}</strong>)
              </span>
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => {
                    setSafeOnly(e.target.checked);
                    openMenu(selected, e.target.checked);
                  }}
                  className="accent-emerald-500"
                />
                Hide blocked dishes
              </label>
            </div>

            {err && (
              <div className="mx-5 mt-3 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs">
                {err}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {menuLoading ? (
                <div className="text-center py-10 text-slate-400 text-xs">Loading menu...</div>
              ) : dishes.length === 0 ? (
                <div className="text-center py-10 text-slate-500 text-xs">No dishes match your filter.</div>
              ) : (
                dishes.map((d) => {
                const blocked = d.safe_for_user === false;
                return (
                  <div
                    key={d.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      blocked
                        ? 'bg-rose-500/5 border-rose-500/25 opacity-80'
                        : 'bg-surface-950 border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            d.veg_type === 'veg' ? 'bg-emerald-400' : d.veg_type === 'egg' ? 'bg-amber-400' : 'bg-rose-400'
                          }`}
                        />
                        <span className="text-sm font-semibold text-white">{d.name}</span>
                        <span className="text-[10px] font-mono text-slate-500">{d.id}</span>
                        {d.jain_friendly && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                            Jain
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                        <span className="text-white font-semibold">₹{d.price}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="w-3 h-3 text-amber-400" /> {d.spice_level}/5
                        </span>
                        <span>{d.prep_minutes}m prep</span>
                        {d.allergens.length > 0 && (
                          <span className="text-rose-300">allergens: {d.allergens.join(', ')}</span>
                        )}
                      </div>
                      {blocked && d.blocked_reasons && (
                        <div className="text-[10px] text-rose-300 mt-1">{d.blocked_reasons.join(' ')}</div>
                      )}
                    </div>
                    <button
                      onClick={() => addDish(d)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 transition ${
                        blocked || !selected.is_open
                          ? 'bg-surface-800 text-slate-400 border border-slate-700 hover:border-rose-500/50'
                          : 'bg-brand-500 hover:bg-brand-600 text-white'
                      }`}
                      title={blocked ? 'Test server-side guardrail rejection' : 'Add to cart'}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {blocked ? 'Test Block' : 'Add'}
                    </button>
                  </div>
                );
              })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
