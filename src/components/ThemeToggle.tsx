import { useState } from "react";
import { Moon, Sun } from "lucide-react";

const key = "memoraize-theme";

export function initializeTheme() {
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    // Private browsing can block storage even on reads.
  }
  applyTheme(
    saved === "dark" || saved === "light"
      ? saved
      : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light",
  );
}

function applyTheme(theme: "light" | "dark") {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content =
    theme === "dark" ? "#090f1b" : "#f6f8fc";
}

export function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      className="theme-toggle plain icon"
      title={label}
      aria-label={label}
      onClick={() => {
        const theme = dark ? "light" : "dark";
        applyTheme(theme);
        setDark(!dark);
        try {
          localStorage.setItem(key, theme);
        } catch {
          // Keep the selection for this tab when storage is unavailable.
        }
      }}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
}
