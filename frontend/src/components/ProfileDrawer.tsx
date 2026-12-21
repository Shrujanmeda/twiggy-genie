import React, { useEffect, useState } from 'react';
import { X, Copy, Check, ShieldAlert, LogOut, Save, Terminal } from 'lucide-react';
import { api, getToken } from '../api';
import { DietType, GuardrailEvent, User } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface Props {
  user: User;
  open: boolean;
  onClose: () => void;
  onUpdate: (u: User) => void;
  onLogout: () => void;
}

export const ProfileDrawer: React.FC<Props> = ({ user, open, onClose, onUpdate, onLogout }) => {
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens || []);
  const [budget, setBudget] = useState(user.budget);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [events, setEvents] = useState<GuardrailEvent[]>([]);

  useEffect(() => {
    if (open) {
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens || []);
      setBudget(user.budget);
      api.securityEvents().then((r) => setEvents(r.events)).catch(() => {});
    }
  }, [open, user]);

  if (!open) return null;

  const toggleAllergen = (a: string) =>
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg('');
    try {
      const updated = await api.updateProfile({ city, address, diet, allergens, budget });
      onUpdate(updated);
      setSavedMsg('Profile saved! Guardrails updated immediately.');
      setTimeout(() => setSavedMsg(''), 2500);
    } finally {
      setSaving(false);
    }
  };

  const token = getToken() || '';
  const mcpUrl = `${window.location.origin}/mcp`;
  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2
  );

  const copyConfig = () => {
    navigator.clipboard.writeText(mcpSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md bg-surface-900 border-l border-slate-800 h-full overflow-y-auto p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">{user.name}</h2>
            <p className="text-xs text-slate-400">{user.email}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-surface-800 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Diet</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
              >
                <option value="veg">Veg</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">Delivery Address</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white"
            />
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1.5">Restricted Allergens</label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                    allergens.includes(a)
                      ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                      : 'bg-surface-950 border-slate-700 text-slate-400'
                  }`}
                >
                  {a.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-slate-400 flex justify-between mb-1">
              <span>Default Budget</span>
              <span className="text-brand-400 font-semibold">₹{budget}</span>
            </label>
            <input
              type="range"
              min={150}
              max={3000}
              step={50}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full accent-brand-500"
            />
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold transition"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
          {savedMsg && <p className="text-xs text-emerald-400 text-center">{savedMsg}</p>}
        </div>

        {/* MCP Client Connect Card */}
        <div className="p-4 rounded-2xl bg-surface-950 border border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Terminal className="w-4 h-4 text-brand-400" />
              Connect External MCP Client
            </div>
            <button
              onClick={copyConfig}
              className="flex items-center gap-1 text-xs text-brand-400 hover:text-brand-300"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Use this in Claude Desktop, Cursor, or MCP Inspector with your personal Bearer token.
          </p>
          <pre className="text-[10px] leading-relaxed text-emerald-300 bg-black/50 p-2.5 rounded-xl overflow-x-auto max-h-40">
            {mcpSnippet}
          </pre>
        </div>

        {/* Security Shield Audit Log */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            Security Shield Audit Log ({events.length})
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">No blocked events yet. Try ordering an allergen or an injected restaurant!</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {events.map((ev, i) => (
                <div key={ev.id || i} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                  <div className="flex items-center justify-between text-amber-300 font-semibold">
                    <span>{ev.event_type.replace(/_/g, ' ')}</span>
                    <span className="text-[10px] uppercase opacity-80">{ev.source}</span>
                  </div>
                  <p className="text-slate-300 mt-1 text-[11px] leading-snug">{ev.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-surface-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 text-sm font-medium transition"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
};
