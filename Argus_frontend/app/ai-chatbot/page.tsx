'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3, Bot, Brain, Briefcase, BookOpen, Clock, Eraser,
  History, MessageSquare, Send, Sparkles, User, Zap, Newspaper,
  Activity, ShieldCheck,
} from 'lucide-react';
import { Badge, Card, SectionHeader, Skeleton } from '@/components/ui';
import { aiApi, chatApi } from '@/lib/api';
import { useLivePrices, useWatchlist } from '@/lib/hooks';

type Mode = 'market' | 'investment' | 'portfolio' | 'learning';
type RightTab = 'watchlist' | 'news' | 'status';
type Message = {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  mode?: string;
  symbols?: string[];
};

const MODES: { id: Mode; label: string; icon: any; description: string }[] = [
  { id: 'market', label: 'Market Analyst', icon: BarChart3, description: 'Live prices, technicals, news, sentiment' },
  { id: 'investment', label: 'Investment Advisor', icon: Briefcase, description: 'Valuation, fundamentals, long-term risk' },
  { id: 'portfolio', label: 'Portfolio Advisor', icon: Brain, description: 'Holdings, allocation, winners, losers' },
  { id: 'learning', label: 'Learning Assistant', icon: BookOpen, description: 'RSI, MACD, ROE, PCR, options' },
];

const PROMPTS: Record<Mode, string[]> = {
  market: ['Analyze RELIANCE', 'Current NIFTY Trend', 'Should I Buy INFY?', 'Compare TCS vs INFY', 'Explain RSI'],
  investment: ['Is RELIANCE undervalued?', 'Compare TCS vs INFY', 'Evaluate HDFCBANK for 5 years', 'Best long-term stock in my watchlist'],
  portfolio: ['Review Portfolio', 'Find risky holdings', 'Suggest diversification', 'What stock is hurting returns?'],
  learning: ['Explain RSI', 'What is MACD?', 'What is ROE?', 'Explain PCR'],
};

function fallbackResponse(message: string) {
  const lower = message.toLowerCase();
  if (lower.includes('rsi')) {
    return '**RSI Explained**\n\nDefinition: RSI is a momentum oscillator from 0 to 100.\n\nPurpose: It helps identify overbought and oversold conditions.\n\nPractical Usage: Combine RSI with trend, volume, support, and resistance. Never trade on RSI alone.';
  }
  return 'Data unavailable from backend chat service. Please start the FastAPI backend, then retry. I will not invent live prices or indicators.';
}

function renderInline(text: string) {
  return text.split(/\*\*(.*?)\*\*/g).map((part, idx) => (
    idx % 2 ? <strong key={idx} className="text-text-primary">{part}</strong> : part
  ));
}

function formatContent(content: string) {
  const lines = content.split('\n');
  const blocks: JSX.Element[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={`code-${i}`} className="my-2 overflow-x-auto rounded-md border border-border-subtle bg-bg-primary p-3 font-mono text-xs text-text-secondary">
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (line.includes('|') && lines[i + 1]?.includes('|')) {
      const tableRows: string[][] = [];
      while (i < lines.length && lines[i].includes('|')) {
        const cleaned = lines[i].trim().replace(/^\||\|$/g, '');
        const cells = cleaned.split('|').map((cell) => cell.trim());
        if (!cells.every((cell) => /^:?-{2,}:?$/.test(cell))) tableRows.push(cells);
        i += 1;
      }
      const [head, ...body] = tableRows;
      blocks.push(
        <div key={`table-${i}`} className="my-2 overflow-x-auto">
          <table className="data-table text-xs">
            <thead><tr>{head.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
            <tbody>{body.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={`${rowIndex}-${cellIndex}`}>{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.startsWith('**') && line.endsWith('**')) {
      blocks.push(<p key={`h-${i}`} className="mb-1 font-semibold text-text-primary">{line.replace(/\*\*/g, '')}</p>);
    } else if (/^[-*]\s+/.test(line)) {
      blocks.push(<p key={`li-${i}`} className="mb-1 pl-3 text-sm leading-relaxed text-text-secondary">- {renderInline(line.replace(/^[-*]\s+/, ''))}</p>);
    } else {
      blocks.push(<p key={`p-${i}`} className="mb-1 text-sm leading-relaxed text-text-secondary">{renderInline(line)}</p>);
    }
    i += 1;
  }

  return blocks;
}

function StatusRow({ label, ok, text }: { label: string; ok?: boolean; text: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border-subtle bg-bg-secondary px-3 py-2">
      <span className="text-xs text-text-secondary">{label}</span>
      <Badge variant={ok ? 'buy' : 'amber'}>{text}</Badge>
    </div>
  );
}

export default function AIChat() {
  const [mode, setMode] = useState<Mode>('market');
  const [rightTab, setRightTab] = useState<RightTab>('watchlist');
  const [messages, setMessages] = useState<Message[]>([{
    role: 'assistant',
    content: 'Welcome to ARGUS AI. I use ARGUS market data first: quotes, technicals, fundamentals, predictions, portfolio, sentiment, and news. Choose a mode or ask directly.',
    timestamp: new Date().toISOString(),
    mode: 'market',
  }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [marketNews, setMarketNews] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const conversationId = 'default';

  const { data: watchlist } = useWatchlist();
  const stockWatchlist = useMemo(() => watchlist?.filter((s) => !s.symbol.startsWith('^')) || [], [watchlist]);
  const livePrices = useLivePrices(watchlist?.map((s) => s.symbol) || []);
  const modeLabel = MODES.find((m) => m.id === mode)?.label || 'Market Analyst';

  useEffect(() => {
    chatApi.history(conversationId)
      .then((rows) => {
        if (rows.length) setMessages(rows.map((r) => ({ role: r.role, content: r.content, timestamp: r.timestamp, mode: r.mode, symbols: r.symbols })));
      })
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
    chatApi.status().then(setStatus).catch(() => setStatus(null));
    aiApi.getMarketNews(5)
      .then((data) => setMarketNews(data?.articles || []))
      .catch(() => setMarketNews([]));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || loading) return;
    const userMsg: Message = { role: 'user', content: clean, timestamp: new Date().toISOString(), mode };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const response = await chatApi.query(clean, mode, conversationId);
      setMessages((prev) => [...prev, {
        role: 'assistant',
        content: response.reply,
        timestamp: new Date().toISOString(),
        mode: response.mode,
        symbols: response.symbols,
      }]);
    } catch {
      setMessages((prev) => [...prev, {
        role: 'assistant',
        content: fallbackResponse(clean),
        timestamp: new Date().toISOString(),
        mode,
      }]);
    } finally {
      setLoading(false);
    }
  };

  const clearHistory = async () => {
    await chatApi.clearHistory(conversationId).catch(() => null);
    setMessages([{
      role: 'assistant',
      content: 'Chat history cleared. Ask me about a stock, portfolio, or market concept.',
      timestamp: new Date().toISOString(),
      mode,
    }]);
  };

  return (
    <div className="h-[calc(100vh-var(--topbar-height)-48px)] overflow-hidden">
      <div className="grid h-full grid-cols-1 gap-3 xl:grid-cols-[minmax(230px,300px)_minmax(0,1fr)_minmax(280px,330px)] lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="order-2 hidden min-h-0 space-y-3 overflow-y-auto lg:order-1 lg:block xl:max-w-[320px]">
          <Card padding="sm">
            <SectionHeader title="Chat Modes" />
            <div className="space-y-2">
              {MODES.map(({ id, label, icon: Icon, description }) => (
                <button
                  key={id}
                  onClick={() => setMode(id)}
                  className={`w-full rounded-md border p-2.5 text-left transition-colors ${mode === id ? 'border-accent-blue/40 bg-accent-blue/15' : 'border-border-subtle bg-bg-secondary hover:bg-bg-hover'}`}
                >
                  <div className="flex items-center gap-2">
                    <Icon size={13} className={mode === id ? 'text-accent-blue' : 'text-text-muted'} />
                    <span className="text-sm font-semibold text-text-primary">{label}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-text-muted">{description}</p>
                </button>
              ))}
            </div>
          </Card>

          <Card padding="sm">
            <SectionHeader title="Recent Conversations" action={<button onClick={clearHistory} className="text-text-muted hover:text-bear" title="Clear history"><Eraser size={13} /></button>} />
            <div className="space-y-2">
              {historyLoading ? <Skeleton className="h-16" /> : messages.filter((m) => m.role === 'user').slice(-5).reverse().map((msg, index) => (
                <button key={`${msg.timestamp}-${index}`} onClick={() => setInput(msg.content)} className="w-full rounded-md border border-border-subtle bg-bg-secondary p-2 text-left hover:bg-bg-hover">
                  <div className="flex items-center gap-2">
                    <History size={11} className="text-text-muted" />
                    <p className="truncate text-xs text-text-secondary">{msg.content}</p>
                  </div>
                </button>
              ))}
              {!historyLoading && messages.filter((m) => m.role === 'user').length === 0 && (
                <p className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-xs text-text-muted">No recent prompts yet.</p>
              )}
            </div>
          </Card>
        </aside>

        <Card padding="none" className="order-1 flex min-h-0 flex-col overflow-hidden lg:order-2">
          <div className="flex min-h-[58px] items-center gap-3 border-b border-border-subtle px-4 py-3">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-accent-blue/30 bg-accent-blue/15">
              <Bot size={14} className="text-accent-blue" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-text-primary">ARGUS Intelligence Layer</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge variant="blue">{modeLabel}</Badge>
                <Badge variant={status?.ollama?.available ? 'buy' : 'amber'}>{status?.ollama?.available ? 'Ollama' : 'Fallback'}</Badge>
                <Badge variant="neutral">{status?.history_messages ?? messages.length} memory</Badge>
              </div>
            </div>
            <Badge variant="neutral" className="ml-auto hidden sm:inline-flex">No guaranteed returns</Badge>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <div className="mx-auto flex max-w-4xl flex-col gap-4">
              {messages.map((msg, index) => (
                <div key={`${msg.timestamp}-${index}`} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {msg.role === 'assistant' && (
                    <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-accent-blue/30 bg-accent-blue/10">
                      <Bot size={13} className="text-accent-blue" />
                    </div>
                  )}
                  <div className={`max-w-[86%] rounded-md border p-3 ${msg.role === 'user' ? 'border-accent-blue/25 bg-accent-blue/10' : 'border-border-subtle bg-bg-secondary'}`}>
                    <div>{formatContent(msg.content)}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
                      <Clock size={10} />
                      {new Date(msg.timestamp).toLocaleTimeString('en-IN')}
                      {msg.mode && <Badge variant="neutral">{msg.mode}</Badge>}
                      {msg.symbols?.map((sym) => <Badge key={sym} variant="blue">{sym}</Badge>)}
                    </div>
                  </div>
                  {msg.role === 'user' && (
                    <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-accent-blue/30 bg-accent-blue/15">
                      <User size={13} className="text-accent-blue" />
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="flex gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border border-accent-blue/30 bg-accent-blue/10">
                    <Bot size={13} className="text-accent-blue" />
                  </div>
                  <div className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                    <div className="flex items-center gap-2">
                      <Sparkles size={13} className="text-accent-blue" />
                      <span className="text-xs text-text-muted">Building ARGUS context...</span>
                      {[0, 1, 2].map((dot) => <span key={dot} className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent-blue" style={{ animationDelay: `${dot * 0.12}s` }} />)}
                    </div>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          <div className="sticky bottom-0 border-t border-border-subtle bg-bg-card px-4 py-3">
            <div className="mx-auto max-w-4xl">
              <div className="mb-2 flex flex-wrap gap-2">
                {PROMPTS[mode].map((prompt) => (
                  <button key={prompt} onClick={() => sendMessage(prompt)} className="rounded-md border border-border-subtle bg-bg-secondary px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary">
                    {prompt}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage(input);
                    }
                  }}
                  rows={1}
                  placeholder={`Ask in ${modeLabel} mode...`}
                  className="input-base max-h-28 min-h-[48px] flex-1 resize-none px-4 py-3 text-sm"
                />
                <button onClick={() => sendMessage(input)} disabled={!input.trim() || loading} className="btn btn-primary h-12 w-14 px-0 disabled:opacity-40" title="Send">
                  <Send size={15} />
                </button>
              </div>
            </div>
          </div>
        </Card>

        <aside className="order-3 min-h-0 overflow-hidden lg:col-span-2 xl:col-span-1 xl:max-w-[350px]">
          <Card padding="sm" className="flex h-full min-h-0 flex-col">
            <div className="mb-3 flex gap-1 rounded-md border border-border-subtle bg-bg-secondary p-1">
              {(['watchlist', 'news', 'status'] as RightTab[]).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setRightTab(tab)}
                  className={`flex-1 rounded px-2 py-1.5 text-xs capitalize ${rightTab === tab ? 'bg-accent-blue/15 text-accent-blue' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {rightTab === 'watchlist' && (
                <div className="space-y-2">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-primary"><MessageSquare size={14} className="text-accent-blue" /> Watchlist</div>
                  {stockWatchlist.slice(0, 8).map((stock) => {
                    const live = livePrices[stock.symbol];
                    const pct = live?.changePercent ?? stock.changePercent;
                    return (
                      <div key={stock.symbol} className="rounded-md border border-border-subtle bg-bg-secondary p-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-text-primary">{stock.symbol}</span>
                          <span className={`font-mono text-[11px] ${pct >= 0 ? 'bull' : 'bear'}`}>{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-1">
                          <button onClick={() => sendMessage(`Analyze ${stock.symbol}`)} className="rounded border border-border-subtle px-2 py-1 text-[10px] text-text-secondary hover:bg-bg-hover">Analyze</button>
                          <button onClick={() => sendMessage(`Buy/sell analysis for ${stock.symbol}`)} className="rounded border border-border-subtle px-2 py-1 text-[10px] text-text-secondary hover:bg-bg-hover">Buy/Sell</button>
                        </div>
                      </div>
                    );
                  })}
                  {stockWatchlist.length === 0 && <p className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-xs text-text-muted">No watchlist stocks yet.</p>}
                </div>
              )}

              {rightTab === 'news' && (
                <div className="space-y-2">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-primary"><Newspaper size={14} className="text-accent-purple" /> Market News</div>
                  {marketNews.slice(0, 5).map((article, index) => {
                    const score = Number(article.sentiment_score ?? article.impact_score ?? 0);
                    return (
                      <div key={article.url || article.headline || index} className="rounded-md border border-border-subtle bg-bg-secondary p-3">
                        <p className="line-clamp-2 text-xs font-semibold text-text-primary">{article.headline || article.title}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
                          <span>{article.source || 'market'}</span>
                          <Badge variant={score > 0.1 ? 'buy' : score < -0.1 ? 'sell' : 'neutral'}>{article.sentiment_label || article.sentiment || 'NEUTRAL'}</Badge>
                          <Badge variant={score > 0 ? 'buy' : score < 0 ? 'sell' : 'amber'}>{score >= 0 ? '+' : ''}{score.toFixed(2)}</Badge>
                        </div>
                      </div>
                    );
                  })}
                  {marketNews.length === 0 && <p className="rounded-md border border-border-subtle bg-bg-secondary p-3 text-xs text-text-muted">No fresh market news available.</p>}
                </div>
              )}

              {rightTab === 'status' && (
                <div className="space-y-2">
                  <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-primary"><Activity size={14} className="text-accent-amber" /> Status</div>
                  <StatusRow label="Backend" ok={Boolean(status)} text={status ? 'Online' : 'Offline'} />
                  <StatusRow label="Ollama" ok={status?.ollama?.available} text={status?.ollama?.available ? 'Detected' : 'Fallback'} />
                  <StatusRow label="RAG" ok text="SQLite memory" />
                  <StatusRow label="FinBERT" ok={false} text="Lite scorer" />
                  <StatusRow label="Memory" ok text={`${status?.history_messages ?? messages.length} rows`} />
                  <div className="mt-3 rounded-md border border-border-subtle bg-bg-secondary p-3">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-text-primary"><ShieldCheck size={13} className="text-accent-blue" /> Safety</div>
                    <p className="text-xs text-text-muted">ARGUS data first. No invented live prices. No guaranteed returns.</p>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
