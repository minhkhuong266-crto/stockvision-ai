"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

type UIState = {
  theme: "dark" | "light";
  mode: "beginner" | "pro";
  collapsed: boolean;
  setTheme: (t: "dark" | "light") => void;
  toggleTheme: () => void;
  setMode: (m: "beginner" | "pro") => void;
  toggleCollapsed: () => void;
};

function applyTheme(t: "dark" | "light") {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", t === "dark");
  try {
    localStorage.setItem("sv-theme", t);
  } catch {
    /* ignore */
  }
}

export const useUI = create<UIState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      mode: "beginner",
      collapsed: false,
      setTheme: (t) => {
        applyTheme(t);
        set({ theme: t });
      },
      toggleTheme: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
      setMode: (m) => set({ mode: m }),
      toggleCollapsed: () => set({ collapsed: !get().collapsed }),
    }),
    { name: "sv-ui", onRehydrateStorage: () => (state) => state && applyTheme(state.theme) },
  ),
);
