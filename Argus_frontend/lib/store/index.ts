import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Stock, Theme, TimeFrame, ChartType, AIInsight, Alert } from '@/types';

interface AppState {
  // UI
  theme: Theme;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  setTheme: (t: Theme) => void;

  // Market
  selectedStock: Stock | null;
  setSelectedStock: (s: Stock | null) => void;
  watchlist: string[];
  addToWatchlist: (symbol: string) => void;
  removeFromWatchlist: (symbol: string) => void;

  // Chart preferences
  timeframe: TimeFrame;
  chartType: ChartType;
  setTimeframe: (tf: TimeFrame) => void;
  setChartType: (ct: ChartType) => void;

  // Live data
  livePrices: Record<string, number>;
  updateLivePrice: (symbol: string, price: number) => void;

  // Notifications
  insights: AIInsight[];
  alerts: Alert[];
  unreadCount: number;
  markAllRead: () => void;
  setInsights: (insights: AIInsight[]) => void;
  setAlerts: (alerts: Alert[]) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'dark',
      sidebarCollapsed: false,
      setSidebarCollapsed: (v) => set({ sidebarCollapsed: v }),
      setTheme: (theme) => set({ theme }),

      selectedStock: null,
      setSelectedStock: (selectedStock) => set({ selectedStock }),
      watchlist: ['RELIANCE', 'TCS', 'INFY', 'HDFC', 'ICICI'],
      addToWatchlist: (symbol) =>
        set((s) => ({ watchlist: [...new Set([...s.watchlist, symbol])] })),
      removeFromWatchlist: (symbol) =>
        set((s) => ({ watchlist: s.watchlist.filter((x) => x !== symbol) })),

      timeframe: '3M',
      chartType: 'candlestick',
      setTimeframe: (timeframe) => set({ timeframe }),
      setChartType: (chartType) => set({ chartType }),

      livePrices: {},
      updateLivePrice: (symbol, price) =>
        set((s) => ({ livePrices: { ...s.livePrices, [symbol]: price } })),

      insights: [],
      alerts: [],
      unreadCount: 0,
      markAllRead: () => set({ unreadCount: 0 }),
      setInsights: (insights) => set({ insights, unreadCount: insights.length }),
      setAlerts: (alerts) => set({ alerts }),
    }),
    {
      name: 'argus-store',
      partialize: (s) => ({
        theme: s.theme,
        watchlist: s.watchlist,
        timeframe: s.timeframe,
        chartType: s.chartType,
        sidebarCollapsed: s.sidebarCollapsed,
      }),
    }
  )
);
