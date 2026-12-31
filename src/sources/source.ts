import { ClipboardPaste, File, Gem, Globe, NotebookText } from "lucide-react";
import type { Deck, Draft, Refresh } from "../data";

export type Source = {
  id: number;
  deck_id: number;
  title: string;
  url: string | null;
  provider: "text" | "notion" | "web" | "pdf" | "obsidian";
  path: string | null;
  status: "ready" | "pending" | "revoked" | "empty";
  changed: boolean;
  checked_at: string;
  cards: number;
  images: number;
  revision: string;
  generating: boolean;
  generation_id: string | null;
  generation_error: string | null;
  pending: number;
};

export type Proposal = Draft & {
  id: number;
  source_id: number;
  title: string;
  url: string | null;
  deck_id: number;
  reason: string;
  excerpt: string;
  action: "create" | "revise" | "replace" | "flag";
  previous: string | null;
};

export type SourceIndex = {
  sources: Source[];
  proposals: Proposal[];
  connection: { workspace: string; kind: string } | null;
};

export type Overlay =
  | "text"
  | "pdf"
  | "obsidian"
  | { web: string }
  | "notion"
  | "disconnect"
  | "webhook"
  | { passages: Source }
  | { remove: Source }
  | { edit: Proposal };

export type DialogProps = { close: () => void; refresh: Refresh };
export type ImportProps = DialogProps & { decks: Deck[] };

export const formats = {
  text: { icon: ClipboardPaste, name: "Text", color: "mint" },
  pdf: { icon: File, name: "PDF", color: "rose" },
  web: { icon: Globe, name: "Web page", color: "sky" },
  obsidian: { icon: Gem, name: "Obsidian", color: "lilac" },
  notion: { icon: NotebookText, name: "Notion", color: "peach" },
};

export const endpoint = (s: Source) => "/sources/" + s.id;
