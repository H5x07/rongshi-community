"use client";


import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Palette, Waves } from "lucide-react";

type Theme = "classic" | "ukiyo";
type ThemeContextValue = { theme: Theme; setTheme: (theme: Theme) => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useThemePreference() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useThemePreference must be used inside ThemePreference");
  return value;
}

export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useThemePreference();
  const enabled = theme === "ukiyo";
  return <button
    type="button"
    className={compact ? "theme-switch theme-switch-compact" : "theme-switch"}
    role="switch"
    aria-checked={enabled}
    aria-label="浮世绘风格"
    onClick={() => setTheme(enabled ? "classic" : "ukiyo")}
  >
    <span className="theme-switch-icon" aria-hidden="true">{enabled ? <Waves size={17}/> : <Palette size={17}/>}</span>
    <span className="theme-switch-copy"><strong>{enabled ? "浮世绘风格已开启" : "试试浮世绘风格"}</strong><small>{enabled ? "点击切回原主题" : "可随时切回原主题"}</small></span>
    <span className={`theme-switch-track ${enabled ? "theme-switch-on" : ""}`} aria-hidden="true"><span/></span>
  </button>;
}

export function ThemePreference({ children }: { children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const [theme, updateTheme] = useState<Theme>("classic");
  useEffect(() => {
    let stored: Theme = "classic";
    try { if (window.localStorage.getItem("rs-community-theme") === "ukiyo") stored = "ukiyo"; } catch { /* storage may be blocked */ }
    if (stored === "ukiyo") document.documentElement.dataset.theme = "ukiyo";
    else delete document.documentElement.dataset.theme;
    updateTheme(stored);
  }, []);

  const setTheme = (next: Theme) => {
    if (next === "ukiyo") document.documentElement.dataset.theme = "ukiyo";
    else delete document.documentElement.dataset.theme;
    try { window.localStorage.setItem("rs-community-theme", next); setFailed(false); } catch { setFailed(true); }
    updateTheme(next);
  };

  return <ThemeContext.Provider value={{ theme, setTheme }}>
    {children}
    {failed && <p className="toast" role="status">浏览器限制了存储，主题仅本次生效。</p>}
  </ThemeContext.Provider>;
}
