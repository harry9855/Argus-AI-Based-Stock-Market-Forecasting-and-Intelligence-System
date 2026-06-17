'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Newspaper, TrendingUp, TrendingDown, Minus, ExternalLink, RefreshCw, Clock } from 'lucide-react';
import { aiApi } from '@/lib/api';

interface Article {
  headline: string;
  source: string;
  url: string;
  published_at: string;
  sentiment_score: number;
  sentiment_label: string;
  category: string;
  impact_score?: number;
}

interface NewsWidgetProps {
  symbol?: string;           // if provided, shows stock-specific news
  symbols?: string[];        // if provided, shows news for multiple stocks
  limit?: number;
  compact?: boolean;         // compact mode for sidebar use
  showHeader?: boolean;
}

function SentimentIcon({ score }: { score: number }) {
  if (score > 0.1)  return <TrendingUp  size={11} className="text-green-400 shrink-0" />;
  if (score < -0.1) return <TrendingDown size={11} className="text-red-400 shrink-0" />;
  return <Minus size={11} className="text-yellow-400 shrink-0" />;
}

function SentimentBadge({ label, score }: { label: string; score: number }) {
  const cfg = label === 'POSITIVE'
    ? 'text-green-400 bg-green-400/10 border-green-400/20'
    : label === 'NEGATIVE'
    ? 'text-red-400 bg-red-400/10 border-red-400/20'
    : 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20';
  return (
    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${cfg}`}>
      {score >= 0 ? '+' : ''}{score.toFixed(2)}
    </span>
  );
}

function CategoryBadge({ cat }: { cat: string }) {
  const colors: Record<string, string> = {
    EARNINGS: 'text-accent-purple bg-accent-purple/10',
    MACRO:    'text-accent-blue bg-accent-blue/10',
    SECTOR:   'text-orange-400 bg-orange-400/10',
    GLOBAL:   'text-teal-400 bg-teal-400/10',
    GENERAL:  'text-text-muted bg-bg-tertiary',
  };
  return (
    <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${colors[cat] || colors.GENERAL}`}>
      {cat}
    </span>
  );
}

function timeAgo(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60)  return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)   return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  } catch {
    return '';
  }
}

function ArticleCard({ article, compact }: { article: Article; compact?: boolean }) {
  return (
    <div className={`group border-b border-border-subtle last:border-0 ${compact ? 'py-2.5' : 'py-3.5'}`}>
      <div className="flex items-start gap-2.5">
        <SentimentIcon score={article.sentiment_score} />
        <div className="flex-1 min-w-0">
          {/* Headline */}
          <a
            href={article.url || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-text-primary leading-snug hover:text-accent-blue
                       transition-colors line-clamp-2 font-medium group-hover:text-accent-blue"
          >
            {article.headline}
            {article.url && (
              <ExternalLink size={9} className="inline ml-1 opacity-0 group-hover:opacity-60 transition-opacity" />
            )}
          </a>

          {/* Meta row */}
          <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
            <span className="text-[10px] text-text-muted font-medium">{article.source}</span>
            {article.published_at && (
              <>
                <span className="text-text-muted opacity-40">·</span>
                <span className="text-[10px] text-text-muted flex items-center gap-0.5">
                  <Clock size={8} />
                  {timeAgo(article.published_at)}
                </span>
              </>
            )}
            <span className="text-text-muted opacity-40">·</span>
            <CategoryBadge cat={article.category || 'GENERAL'} />
            <SentimentBadge label={article.sentiment_label} score={article.sentiment_score} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Single stock news ────────────────────────────────────────────────────────
function StockNews({ symbol, limit = 8, compact }: { symbol: string; limit?: number; compact?: boolean }) {
  const [data,    setData]    = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await aiApi.getStockNews(symbol, limit);
      setData(r);
    } catch {}
    finally { setLoading(false); }
  }, [limit, symbol]);

  useEffect(() => { load(); }, [load]);

  if (loading) return (
    <div className="space-y-3">
      {[1,2,3].map(i => (
        <div key={i} className="animate-pulse">
          <div className="h-3 bg-bg-tertiary rounded w-full mb-1.5" />
          <div className="h-2 bg-bg-tertiary rounded w-2/3" />
        </div>
      ))}
    </div>
  );

  const sentiment = data?.sentiment;
  const articles  = data?.articles || [];

  return (
    <>
      {/* Sentiment summary */}
      {sentiment && (
        <div className={`flex items-center justify-between rounded-lg border px-3 py-2 mb-3 ${
          sentiment.label === 'POSITIVE' ? 'border-green-500/20 bg-green-500/5' :
          sentiment.label === 'NEGATIVE' ? 'border-red-500/20 bg-red-500/5' :
          'border-border-subtle bg-bg-secondary'}`}>
          <div className="flex items-center gap-2">
            <SentimentIcon score={sentiment.score} />
            <span className="text-xs font-semibold text-text-primary">{symbol} Sentiment</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-bold ${
              sentiment.label === 'POSITIVE' ? 'text-green-400' :
              sentiment.label === 'NEGATIVE' ? 'text-red-400' : 'text-yellow-400'}`}>
              {sentiment.label}
            </span>
            <SentimentBadge label={sentiment.label} score={sentiment.score} />
            <span className="text-[10px] text-text-muted">
              {sentiment.article_count} articles
            </span>
          </div>
        </div>
      )}

      {articles.length === 0 ? (
        <p className="text-xs text-text-muted text-center py-4">
          No recent news for {symbol}
        </p>
      ) : (
        articles.map((a: Article, i: number) => (
          <ArticleCard key={i} article={a} compact={compact} />
        ))
      )}
    </>
  );
}

// ─── Multi-stock news (watchlist) ─────────────────────────────────────────────
function WatchlistNews({ symbols, limit = 15, compact }: { symbols: string[]; limit?: number; compact?: boolean }) {
  const [articles, setArticles] = useState<(Article & { symbol: string })[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [lastFetch, setLastFetch] = useState<Date | null>(null);
  const symbolKey = symbols.join(',');
  const stocksToFetch = useMemo(
    () => symbolKey.split(',').filter(s => s && !s.startsWith('^')).slice(0, 4),
    [symbolKey],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled(
        stocksToFetch.map(sym => aiApi.getStockNews(sym, 5))
      );
      const all: (Article & { symbol: string })[] = [];
      results.forEach((r, i) => {
        if (r.status === 'fulfilled' && r.value?.articles) {
          r.value.articles.forEach((a: Article) => {
            all.push({ ...a, symbol: stocksToFetch[i] });
          });
        }
      });
      // Sort by published_at desc
      all.sort((a, b) => {
        const ta = a.published_at ? new Date(a.published_at).getTime() : 0;
        const tb = b.published_at ? new Date(b.published_at).getTime() : 0;
        return tb - ta;
      });
      setArticles(all.slice(0, limit));
      setLastFetch(new Date());
    } catch {}
    finally { setLoading(false); }
  }, [limit, stocksToFetch]);

  useEffect(() => { if (stocksToFetch.length > 0) load(); }, [load, stocksToFetch.length]);

  if (loading) return (
    <div className="space-y-3">
      {[1,2,3,4,5].map(i => (
        <div key={i} className="animate-pulse border-b border-border-subtle pb-3">
          <div className="h-3 bg-bg-tertiary rounded w-full mb-1.5" />
          <div className="h-2 bg-bg-tertiary rounded w-3/4 mb-1" />
          <div className="h-2 bg-bg-tertiary rounded w-1/2" />
        </div>
      ))}
    </div>
  );

  if (articles.length === 0) return (
    <div className="text-center py-8">
      <Newspaper size={24} className="text-text-muted mx-auto mb-2 opacity-40" />
      <p className="text-xs text-text-muted">No news available for your watchlist</p>
      <button onClick={load} className="mt-2 text-xs text-accent-blue hover:underline">
        Try refreshing
      </button>
    </div>
  );

  return (
    <>
      {lastFetch && (
        <p className="text-[10px] text-text-muted mb-2">
          Updated {timeAgo(lastFetch.toISOString())} · {articles.length} articles
        </p>
      )}
      {articles.map((a, i) => (
        <div key={i} className="border-b border-border-subtle last:border-0 py-3">
          <div className="flex items-start gap-2.5">
            <SentimentIcon score={a.sentiment_score} />
            <div className="flex-1 min-w-0">
              <a
                href={a.url || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-text-primary leading-snug hover:text-accent-blue
                           transition-colors line-clamp-2 font-medium"
              >
                {a.headline}
                {a.url && <ExternalLink size={9} className="inline ml-1 opacity-50" />}
              </a>
              <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                {/* Stock badge */}
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded
                                 bg-accent-purple/15 text-accent-purple border border-accent-purple/20">
                  {a.symbol}
                </span>
                <span className="text-[10px] text-text-muted">{a.source}</span>
                {a.published_at && (
                  <span className="text-[10px] text-text-muted flex items-center gap-0.5">
                    <Clock size={8} />
                    {timeAgo(a.published_at)}
                  </span>
                )}
                <CategoryBadge cat={a.category || 'GENERAL'} />
                <SentimentBadge label={a.sentiment_label} score={a.sentiment_score} />
              </div>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

function MarketNews({ limit = 15, compact }: { limit?: number; compact?: boolean }) {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    aiApi.getMarketNews(limit)
      .then((result) => setArticles(result?.articles || []))
      .catch(() => setArticles([]))
      .finally(() => setLoading(false));
  }, [limit]);

  if (loading) return <p className="py-4 text-center text-xs text-text-muted">Loading market news...</p>;
  if (!articles.length) return <p className="py-4 text-center text-xs text-text-muted">No recent market news available.</p>;
  return <>{articles.map((article, index) => <ArticleCard key={index} article={article} compact={compact} />)}</>;
}

// ─── Main exported component ──────────────────────────────────────────────────
export function NewsWidget({
  symbol,
  symbols = [],
  limit = 10,
  compact = false,
  showHeader = true,
}: NewsWidgetProps) {
  const [refreshKey, setRefreshKey] = useState(0);

  const effectiveSymbols = symbol ? [symbol] : symbols;
  const isMulti = !symbol && symbols.length > 0;

  return (
    <div className="flex flex-col h-full">
      {showHeader && (
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Newspaper size={13} className="text-accent-purple" />
            <h3 className="text-sm font-semibold text-text-primary">
              {symbol ? `${symbol} News` : symbols.length ? 'Watchlist News' : 'Market News'}
            </h3>
          </div>
          <button
            onClick={() => setRefreshKey(k => k + 1)}
            className="text-text-muted hover:text-text-primary transition-colors"
            title="Refresh news"
          >
            <RefreshCw size={11} />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto" key={refreshKey}>
        {symbol ? (
          <StockNews symbol={symbol} limit={limit} compact={compact} />
        ) : symbols.length === 0 ? (
          <MarketNews limit={limit} compact={compact} />
        ) : (
          <WatchlistNews symbols={effectiveSymbols} limit={limit} compact={compact} />
        )}
      </div>
    </div>
  );
}
