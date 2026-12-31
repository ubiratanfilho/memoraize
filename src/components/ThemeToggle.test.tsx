// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { initializeTheme, ThemeToggle } from "./ThemeToggle";

const meta = document.createElement("meta");
meta.name = "theme-color";

beforeEach(() => {
  document.head.append(meta);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  meta.remove();
});

function switchToLight() {
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<ThemeToggle />));
  const toggle = host.querySelector("button")!;
  expect(toggle.getAttribute("aria-label")).toBe("Switch to light mode");
  act(() => toggle.click());
  expect(toggle.getAttribute("aria-label")).toBe("Switch to dark mode");
  expect(document.documentElement.dataset.theme).toBe("light");
  act(() => root.unmount());
}

test("the first visit uses the device theme and a manual selection survives reload", () => {
  initializeTheme();
  expect(document.documentElement.dataset.theme).toBe("dark");
  const darkColor = meta.content;
  switchToLight();
  expect(meta.content).not.toBe(darkColor);
  delete document.documentElement.dataset.theme;
  initializeTheme();
  expect(document.documentElement.dataset.theme).toBe("light");
});

test("the theme can still be changed when the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("Storage blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
  initializeTheme();
  switchToLight();
});
