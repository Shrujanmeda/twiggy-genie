import React, { useState } from 'react';
import { ShieldCheck, Sparkles, Lock, Mail, User as UserIcon, MapPin, AlertTriangle } from 'lucide-react';
import { api, setToken } from '../api';
import { DietType, User } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface Props {
  onAuth: (user: User) => void;
}

export const AuthModal: React.FC<Props> = ({ onAuth }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(500);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const quickLogin = async (demoEmail: string) => {
    setError('');
    setLoading(true);
    try {
      const res = await api.login(demoEmail, 'TwiggyDemo@2026');
      setToken(res.token);
      onAuth(res.user);
    } catch (e: any) {
      setError(e.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({ email, password, name, city, diet, allergens, budget });
      setToken(res.token);
      onAuth(res.user);
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-950 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-brand-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-4xl grid md:grid-cols-2 bg-surface-900/90 border border-slate-800/80 rounded-3xl overflow-hidden shadow-2xl relative z-10">
        {/* Hero Panel */}
        <div className="p-8 md:p-10 bg-gradient-to-br from-brand-500/20 via-surface-900 to-surface-950 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-800/70">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-500/15 border border-brand-500/30 text-brand-400 text-xs font-semibold mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              Twiggy Genie · Powered by MCP
            </div>
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white leading-tight">
              Order food with AI — <span className="text-brand-400">safely</span>, over MCP.
            </h1>
            <p className="mt-4 text-slate-400 text-sm leading-relaxed">
              120 restaurants and 3,000 dishes across 6 Indian cities. Every allergen, diet, closed-restaurant,
              high-value (₹2,000+), and prompt-injection guardrail is enforced in server-side code.
            </p>

            <div className="mt-6 space-y-3 text-sm text-slate-300">
              {[
                'Streamable HTTP MCP server at /mcp with per-user Bearer auth',
                'Code-enforced confirmation_id gate before any order is placed',
                'English + Hinglish chat, voice ordering, live SSE tracking',
                'Group orders via shareable links + preference memory',
              ].map((txt) => (
                <div key={txt} className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <span>{txt}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800/80">
            <p className="text-xs text-slate-400 font-medium mb-2.5">One-click demo accounts</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => quickLogin('demo@twiggy.ai')}
                className="px-3 py-2 rounded-xl bg-surface-800 hover:bg-surface-700 border border-slate-700/70 text-left transition"
              >
                <div className="text-xs font-semibold text-white">Veg · No Peanut</div>
                <div className="text-[11px] text-slate-400">Bengaluru</div>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => quickLogin('jain@twiggy.ai')}
                className="px-3 py-2 rounded-xl bg-surface-800 hover:bg-surface-700 border border-slate-700/70 text-left transition"
              >
                <div className="text-xs font-semibold text-white">Jain · No Gluten</div>
                <div className="text-[11px] text-slate-400">Mumbai</div>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => quickLogin('foodie@twiggy.ai')}
                className="px-3 py-2 rounded-xl bg-surface-800 hover:bg-surface-700 border border-slate-700/70 text-left transition"
              >
                <div className="text-xs font-semibold text-white">NonVeg · No Shellfish</div>
                <div className="text-[11px] text-slate-400">Hyderabad</div>
              </button>
            </div>
          </div>
        </div>

        {/* Form Panel */}
        <div className="p-8 md:p-10">
          <div className="flex gap-2 p-1 rounded-xl bg-surface-950 border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setEmail('');
                setPassword('');
                setError('');
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === 'login' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setEmail('');
                setPassword('');
                setError('');
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === 'signup' ? 'bg-brand-500 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          <form key={mode} onSubmit={handleSubmit} autoComplete={mode === 'signup' ? 'off' : 'on'} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="text-xs font-medium text-slate-400 block mb-1">Full Name</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  key={`${mode}-email`}
                  name={mode === 'signup' ? 'signup_email' : 'email'}
                  required
                  type="email"
                  autoComplete={mode === 'signup' ? 'off' : 'email'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-400 block mb-1">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  key={`${mode}-password`}
                  name={mode === 'signup' ? 'signup_password' : 'password'}
                  required
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Create a password (min 6 chars)' : 'Enter your password'}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {mode === 'signup' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-400 block mb-1">City</label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white focus:outline-none focus:border-brand-500"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-400 block mb-1">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as DietType)}
                      className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white focus:outline-none focus:border-brand-500"
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-400 block mb-1.5">
                    Restricted Allergens (blocked in code)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                            active
                              ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                              : 'bg-surface-950 border-slate-700 text-slate-400 hover:text-white'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-400 flex justify-between mb-1">
                    <span>Default Budget</span>
                    <span className="text-brand-400 font-semibold">₹{budget}</span>
                  </label>
                  <input
                    type="range"
                    min={150}
                    max={2500}
                    step={50}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full accent-brand-500"
                  />
                </div>
              </>
            )}

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold text-sm transition disabled:opacity-60 shadow-lg shadow-brand-500/20"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Genie' : 'Create Account & Start'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
