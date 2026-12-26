import { create } from "zustand";
import type { Account } from "./api";

interface QuantumState {
  token: string;
  userEmail: string;
  accounts: Account[];
  accountId: string;
  symbol: string;
  timeframe: string;
  setToken: (t: string) => void;
  setUser: (email: string) => void;
  setAccounts: (a: Account[]) => void;
  selectAccount: (id: string) => void;
  setSymbol: (s: string) => void;
  setTimeframe: (tf: string) => void;
}

export const useQuantum = create<QuantumState>((set) => ({
  token: "",
  userEmail: "",
  accounts: [],
  accountId: "",
  symbol: "EURUSD",
  timeframe: "M15",
  setToken: (t) => set({ token: t }),
  setUser: (email) => set({ userEmail: email }),
  setAccounts: (a) => set((s) => ({ accounts: a, accountId: s.accountId || (a[0]?.id ?? "") })),
  selectAccount: (id) => set({ accountId: id }),
  setSymbol: (symbol) => set({ symbol }),
  setTimeframe: (timeframe) => set({ timeframe }),
}));
