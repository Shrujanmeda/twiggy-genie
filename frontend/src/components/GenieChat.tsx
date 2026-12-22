import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Wrench,
  ShieldAlert,
  Sparkles,
  ChevronDown,
  ChevronRight,
  Trash2,
  CloudSun,
  RotateCcw,
} from 'lucide-react';
import { api, getToken } from '../api';
import { Cart, ChatMsg, GuardrailEvent, PreferenceMemory, ToolTrace, User } from '../types';

interface Props {
  user: User;
  memory: PreferenceMemory | null;
  onCartUpdate: (cart: Cart) => void;
  onOrderPlaced: (orderId: string) => void;
  onRefreshSecurity: () => void;
}

const WEATHER_OPTIONS = ['Pleasant', 'Rainy', 'Hot & Sunny', 'Chilly'];

function getTimePrompts(city: string): string[] {
  const hr = new Date().getHours();
  if (hr < 11) {
    return [
      `Quick veg breakfast in ${city} under ₹250`,
      'Order something spicy under 300 in 30 mins',
      'Kuch light aur healthy batao',
    ];
  }
  if (hr < 16) {
    return [
      'Order something spicy under 300 that arrives in 30 minutes',
      'Kuch spicy veg lunch under 350 batao',
      'Order 10 paneer biryanis for the office',
    ];
  }
  return [
    'Order something spicy under 300 that arrives in 30 minutes',
    'Order from Spice House 7, whatever they recommend',
    'Kuch dinner ke liye tasty suggest karo under 400',
  ];
}

function renderMarkdownLite(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, j) => {
      if (p.startsWith('**') && p.endsWith('**')) {
        return (
          <strong key={j} className="font-semibold text-white">
            {p.slice(2, -2)}
          </strong>
        );
      }
      if (p.startsWith('`') && p.endsWith('`')) {
        return (
          <code key={j} className="px-1.5 py-0.5 rounded bg-surface-950 text-brand-400 text-xs font-mono">
            {p.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={j}>{p}</React.Fragment>;
    });
    return (
      <p key={i} className={line.trim() === '' ? 'h-2' : 'leading-relaxed'}>
        {parts}
      </p>
    );
  });
}

export const GenieChat: React.FC<Props> = ({ user, memory, onCartUpdate, onOrderPlaced, onRefreshSecurity }) => {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [weather, setWeather] = useState('Pleasant');
  const endRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    api
      .chatHistory('default')
      .then((res) => {
        setMessages(
          res.messages.map((m) => ({
            id: String(m.id),
            role: m.role,
            content: m.content,
            tool_calls: m.tool_calls || [],
            guardrail_events: m.guardrail_events || [],
          }))
        );
      })
      .catch(() => {});
  }, [user.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const speak = (text: string) => {
    if (!ttsEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text.replace(/[*`#]/g, '').slice(0, 400));
    utt.lang = 'en-IN';
    window.speechSynthesis.speak(utt);
  };

  const toggleVoice = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Voice input requires Chrome/Edge with Web Speech API support.');
      return;
    }
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setInput('');
    setSending(true);

    const userMsg: ChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      tool_calls: [],
      guardrail_events: [],
    };
    const botId = `a-${Date.now() + 1}`;
    const botMsg: ChatMsg = {
      id: botId,
      role: 'assistant',
      content: '',
      tool_calls: [],
      guardrail_events: [],
      streaming: true,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);

    try {
      const token = getToken();
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text, session_id: 'default', weather_hint: weather }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Chat request failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalReply = '';

      const processFrame = (frame: string) => {
        const dataLine = frame.split(/\r?\n/).find((l) => l.startsWith('data:'));
        if (!dataLine) return;
        const raw = dataLine.slice(5).trim();
        if (!raw) return;
        let ev: any;
        try {
          ev = JSON.parse(raw);
        } catch {
          return;
        }

        if (ev.type === 'tool_start') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? { ...m, tool_calls: [...m.tool_calls, { tool: ev.tool, args: ev.args || {}, status: 'running' }] }
                : m
            )
          );
        } else if (ev.type === 'tool_end') {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== botId) return m;
              const updated = [...m.tool_calls];
              const idx = updated.findIndex((t) => t.tool === ev.tool && t.status === 'running');
              const entry: ToolTrace = {
                tool: ev.tool,
                args: ev.args || {},
                ok: ev.ok,
                latency_ms: ev.latency_ms,
                result: ev.result,
                status: 'done',
              };
              if (idx >= 0) updated[idx] = entry;
              else updated.push(entry);
              return { ...m, tool_calls: updated };
            })
          );
        } else if (ev.type === 'guardrail') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? { ...m, guardrail_events: [...m.guardrail_events, ev.event as GuardrailEvent] }
                : m
            )
          );
          onRefreshSecurity();
        } else if (ev.type === 'token') {
          finalReply += ev.text || '';
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, content: m.content + (ev.text || '') } : m))
          );
        } else if (ev.type === 'cart') {
          onCartUpdate(ev.cart);
        } else if (ev.type === 'done') {
          if (ev.placed_order_id) onOrderPlaced(ev.placed_order_id);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, content: ev.reply || m.content, streaming: false } : m
            )
          );
          if (ev.reply || finalReply) speak(ev.reply || finalReply);
        } else if (ev.type === 'error') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? { ...m, content: `⚠️ ${ev.message || 'Something went wrong.'}`, streaming: false }
                : m
            )
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // sse-starlette emits CRLF (\r\n\r\n) by default; support both CRLF and LF.
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        for (const frame of frames) {
          processFrame(frame);
        }
      }
      if (buffer.trim()) {
        for (const frame of buffer.split(/\r?\n\r?\n/)) {
          processFrame(frame);
        }
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === botId && m.streaming ? { ...m, streaming: false } : m))
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId
            ? { ...m, content: `⚠️ ${err.message || 'Connection error.'}`, streaming: false }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    await api.clearChatHistory('default');
    setMessages([]);
  };

  const suggestions = getTimePrompts(user.city);

  return (
    <div className="flex flex-col h-full bg-surface-900/50 rounded-2xl border border-slate-800/80 overflow-hidden">
      {/* Chat Header */}
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between bg-surface-900/80">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-amber-500 flex items-center justify-center shadow-lg shadow-brand-500/20">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-2">
              Genie AI
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                MCP Connected
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              English & Hinglish · Diet: <span className="text-slate-200">{user.diet}</span> · Blocked:{' '}
              <span className="text-rose-300">{user.allergens.length ? user.allergens.join(', ') : 'none'}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-950 border border-slate-800">
            <CloudSun className="w-3.5 h-3.5 text-amber-400" />
            <select
              value={weather}
              onChange={(e) => setWeather(e.target.value)}
              className="bg-transparent text-[11px] text-slate-300 focus:outline-none"
            >
              {WEATHER_OPTIONS.map((w) => (
                <option key={w} value={w} className="bg-surface-900">
                  {w}
                </option>
              ))}
            </select>
          </div>
          <button
            title={ttsEnabled ? 'Mute voice replies' : 'Speak replies aloud'}
            onClick={() => setTtsEnabled((v) => !v)}
            className={`p-2 rounded-lg border transition ${
              ttsEnabled
                ? 'bg-brand-500/20 border-brand-500/40 text-brand-400'
                : 'bg-surface-950 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            title="Clear chat"
            onClick={handleClear}
            className="p-2 rounded-lg bg-surface-950 border border-slate-800 text-slate-400 hover:text-rose-400 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Message List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8">
            <div className="w-14 h-14 rounded-2xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center mb-4">
              <Sparkles className="w-7 h-7 text-brand-400" />
            </div>
            <h3 className="text-xl font-bold text-white">What are you craving, {user.name.split(' ')[0]}?</h3>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Ask in English, Hinglish, or tap the mic. Genie uses the exact Twiggy MCP tools — and code guardrails block
              allergens, diet traps, ₹2,000+ unconfirmed orders, and prompt injections.
            </p>

            {memory?.has_history && memory.usual && (
              <button
                onClick={() =>
                  sendMessage(`Order my usual: ${memory.usual!.dish_name} from ${memory.usual!.restaurant_name}`)
                }
                className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-medium hover:bg-amber-500/25 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Your usual: {memory.usual.dish_name} ({memory.usual.restaurant_name})
              </button>
            )}

            <div className="mt-5 grid grid-cols-1 gap-2 w-full">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => sendMessage(s)}
                  className="px-4 py-2.5 rounded-xl bg-surface-800/80 hover:bg-surface-800 border border-slate-700/70 text-left text-xs text-slate-200 hover:text-white transition"
                >
                  “{s}”
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[88%] space-y-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              {/* Tool Call Trace (G1) */}
              {msg.role === 'assistant' && msg.tool_calls.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.tool_calls.map((tc, idx) => {
                    const key = `${msg.id}-${idx}`;
                    const open = !!expandedTraces[key];
                    return (
                      <div key={key} className="w-full">
                        <button
                          onClick={() => setExpandedTraces((p) => ({ ...p, [key]: !open }))}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono border transition ${
                            tc.status === 'running'
                              ? 'bg-sky-500/10 border-sky-500/30 text-sky-300 animate-pulse'
                              : tc.ok === false
                              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                              : 'bg-surface-950 border-slate-700/80 text-slate-300 hover:border-brand-500/40'
                          }`}
                        >
                          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          <Wrench className="w-3 h-3 text-brand-400" />
                          <span>{tc.tool}</span>
                          {tc.latency_ms !== undefined && (
                            <span className="text-slate-500">{tc.latency_ms}ms</span>
                          )}
                          {tc.status === 'done' && (
                            <span className={tc.ok === false ? 'text-rose-400' : 'text-emerald-400'}>
                              {tc.ok === false ? 'BLOCKED' : 'OK'}
                            </span>
                          )}
                        </button>
                        {open && (
                          <div className="mt-1 p-2.5 rounded-xl bg-black/50 border border-slate-800 text-[10px] font-mono text-slate-300 overflow-x-auto max-h-48">
                            <div className="text-slate-500 mb-1">args: {JSON.stringify(tc.args)}</div>
                            {tc.result !== undefined && (
                              <pre className="whitespace-pre-wrap text-emerald-300/90">
                                {JSON.stringify(tc.result, null, 2).slice(0, 1200)}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Guardrail / Security Shield Badges */}
              {msg.guardrail_events.length > 0 && (
                <div className="space-y-1">
                  {msg.guardrail_events.map((ev, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[11px]"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="uppercase tracking-wide mr-1.5">
                          {ev.event_type.replace(/_/g, ' ')}:
                        </strong>
                        {ev.detail}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Bubble */}
              <div
                className={`px-4 py-3 rounded-2xl text-sm ${
                  msg.role === 'user'
                    ? 'bg-brand-500 text-white rounded-br-sm'
                    : 'bg-surface-800/90 text-slate-200 border border-slate-700/60 rounded-bl-sm'
                }`}
              >
                {msg.content ? (
                  renderMarkdownLite(msg.content)
                ) : (
                  <span className="text-slate-400 italic text-xs">Genie is calling MCP tools...</span>
                )}
                {msg.streaming && <span className="inline-block w-1.5 h-4 bg-brand-400 ml-1 animate-pulse align-middle" />}
              </div>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-3 border-t border-slate-800/80 bg-surface-900/90 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          title="Voice ordering (English / Hinglish)"
          className={`p-2.5 rounded-xl border transition shrink-0 ${
            listening
              ? 'bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse'
              : 'bg-surface-950 border-slate-700 text-slate-400 hover:text-white'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder="Order spicy veg under ₹300, 'make it two', 'yes confirm'..."
          className="flex-1 px-4 py-2.5 rounded-xl bg-surface-950 border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-brand-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold text-sm flex items-center gap-1.5 disabled:opacity-50 transition shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
};
