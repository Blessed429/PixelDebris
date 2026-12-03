import { useState, type FormEvent } from 'react';
import { AlertCircle, BookOpen, Check, Copy, Cpu, FileText, Send, Share2 } from 'lucide-react';
import { apiFetch, readApiJson } from '../lib/apiClient';
import type { LanguageCode, PixelDebrisState } from '../types/pixeldebris';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

interface AiBrainWorkspaceViewProps {
  state: PixelDebrisState;
  language: LanguageCode;
}

type AssistantMode = 'technical' | 'academic' | 'chatgpt_handover' | 'zimbabwe_strategy';

const QUICK_PROMPTS: { mode: AssistantMode; label: string; prompt: string }[] = [
  {
    mode: 'chatgpt_handover',
    label: 'ChatGPT Synchronisation Summary',
    prompt:
      'Generate a structured PixelDebris Synchronisation Summary for handover to ChatGPT covering our current implementation state (Waste Map, Gemini AI Classifier, Haversine Route Optimiser, EN/SN/ND support, 15-entity schema), clearly distinguishing Implemented vs Defined/Proposed items and listing the next recommended engineering actions.',
  },
  {
    mode: 'academic',
    label: 'Chapter 3 Methodology Outline',
    prompt:
      'Draft a structured outline for Chapter Three: Methodology and System Analysis for the PixelDebris Zimbabwe Smart Waste Management project in British English, covering agile prototyping, dataset preparation, GPS/GIS mapping, route optimisation logic, and ethical/data protection considerations without fabricating citations.',
  },
  {
    mode: 'technical',
    label: 'MySQL DDL & OR-Tools Blueprint',
    prompt:
      'Provide production-ready MySQL CREATE TABLE statements for Waste_Reports, AI_Predictions, Route_Plans, and Route_Stops, plus an explanation of migrating the nearest-neighbour solver to Google OR-Tools CVRPTW in Python/Flask.',
  },
  {
    mode: 'zimbabwe_strategy',
    label: 'Low-Bandwidth & Shona/Ndebele Rollout',
    prompt:
      'Recommend a practical rollout strategy for high-density Zimbabwean suburbs (such as Mbare, Highfield, and Nkulumane) addressing intermittent mobile data, affordable devices, and English/ChiShona/isiNdebele accessibility.',
  },
];

export function AiBrainWorkspaceView({ state, language }: AiBrainWorkspaceViewProps) {
  const [mode, setMode] = useState<AssistantMode>('technical');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-welcome',
      role: 'model',
      text: `PixelDebris AI Knowledge Centre ready. Currently tracking ${state.reports.length} waste reports, ${state.vehicles.length} municipal vehicles, and ${state.routePlans.length} route plan(s). Select a mode or prompt below to draft technical architecture, Chapter 1–6 academic documentation (British English), or a structured ChatGPT handover summary.`,
      timestamp: new Date().toISOString(),
    },
  ]);

  const sendMessage = async (promptText: string, overrideMode?: AssistantMode) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const activeMode = overrideMode ?? mode;
    if (overrideMode) setMode(overrideMode);

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          prompt: trimmed,
          mode: activeMode,
          language,
          history: messages
            .filter((m) => m.id !== 'msg-welcome')
            .map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = await readApiJson<{ error?: string; reply?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Assistant failed to respond.');
      }

      const aiMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: data.reply || 'No response received from PixelDebris AI.',
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach PixelDebris AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Mode & Quick Templates */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Knowledge Mode</h3>
          <div className="grid grid-cols-1 gap-1.5">
            {(
              [
                { id: 'technical', label: 'Software & GIS Engineering', icon: Cpu },
                { id: 'academic', label: 'Academic Chapters 1–6 (UK)', icon: BookOpen },
                { id: 'chatgpt_handover', label: 'ChatGPT Handover Summary', icon: Share2 },
                { id: 'zimbabwe_strategy', label: 'Zimbabwe Rollout & Context', icon: FileText },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                    mode === item.id
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Quick-Launch Prompts
          </h3>
          <div className="space-y-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(qp.prompt, qp.mode)}
                className="w-full text-left p-2.5 text-xs bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors disabled:opacity-50"
              >
                <div className="font-semibold text-slate-900 dark:text-white">{qp.label}</div>
                <div className="text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                  {qp.prompt}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Column: Live Multi-turn Gemini Conversation */}
      <div className="lg:col-span-8 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col h-[620px] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              PixelDebris AI Consultation
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Grounded in Master Brain rules · British English · Live system context attached
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            gemini-4-hydrogen
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50 dark:bg-slate-900/50">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                }`}
              >
                {msg.text}
              </div>
              <div className="flex items-center gap-2 mt-1 px-1 text-[11px] text-slate-400">
                <span>{msg.role === 'user' ? 'You' : 'PixelDebris AI'}</span>
                <span className="font-mono tabular-nums">
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {msg.role === 'model' && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(msg.id, msg.text)}
                    className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white ml-1"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-start">
              <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                Synthesising PixelDebris technical response...
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#18202c] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask PixelDebris AI about architecture, Chapters 1–6, OR-Tools, or handover..."
            className="flex-1 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
