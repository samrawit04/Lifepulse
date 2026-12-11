import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Turns text with HTML entities (YouTube titles use "&amp;", "&#39;") into plain text.
 * Safe: the result is shown as text, never as HTML.
 */
export function decodeHtml(text: string | null | undefined): string {
  if (!text) return "";
  if (typeof document === "undefined") return text;
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}
