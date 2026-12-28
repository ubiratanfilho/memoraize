import { useCallback, useEffect, useRef, useState } from "react";

export type Color = "mint" | "lilac" | "peach" | "sky" | "lemon" | "rose";
export type Preferences = {
  name: string;
  retention: number;
  daily_limit: number;
  study_language: "pt-BR" | "en-US";
  sync_days: number;
  timezone: string;
};
export type User = Preferences & {
  email: string;
  enrolled: boolean;
  has_key: boolean;
  custom_key: boolean;
};
export type Session = { user: User | null; first: boolean };
export type Deck = {
  id: number;
  title: string;
  color: Color;
  total: number;
  due: number;
  fresh: number;
  late: number;
  learned: number;
  upcoming: string | null;
};
export type Home = {
  decks: Deck[];
  available: number;
  remaining: number;
  review_limit: number;
  proposals: number;
  sources: number;
  streak: number;
  today: number;
  date: string;
  now: string;
  days: { day: string; total: number; correct: number }[];
};
export type Chart =
  | { kind: "regression"; predicted: number; observed: number }
  | { kind: "histogram"; counts: number[] }
  | { kind: "boxplot"; a: number[]; b: number[] }
  | { kind: "normal"; tail: "left" | "right" | "both" }
  | { kind: "roc"; a: number[]; b: number[] };
export type Visual = {
  side: "question" | "answer";
  chart: Chart;
  language: "pt-BR" | "en-US";
};
export type Draft = {
  question: string;
  answer: string;
  criteria: string[];
  visual?: Visual | null;
  remove_visual?: boolean;
};
export type Card = Draft & {
  id: number;
  version: number;
  deck_id: number;
  total: number;
  status: "active" | "paused" | "conflict";
  revoked: boolean | null;
  due_at: string | null;
  last_rating: Rating | null;
  last_reviewed_at: string | null;
  source_url: string | null;
  source_title: string | null;
  excerpt: string | null;
};
export type SessionPlan = { deck: number | null; size: number };
export type Start = (deck: number | null) => void;
export type Refresh = (notice?: string) => void;
export type Feedback = {
  verdict: "correct" | "partial" | "incorrect" | "uncertain";
  feedback: string;
};
export type Prompt = {
  id: number;
  version: number;
  attempt: string;
  deck_id: number;
  title: string;
  color: Color;
  question: string;
  visual?: Visual;
  fresh: boolean;
};
export type Rating = 1 | 2 | 3 | 4;
export type Result = {
  answer: string;
  visual: Visual | null;
  criteria: string[];
  excerpt: string | null;
  source_title: string | null;
  source_url: string | null;
  verdict: Feedback | null;
  intervals: Record<Rating, number>;
};
export const ratings = [
  { id: 1, name: "De novo", hint: "Não lembrei" },
  { id: 2, name: "Difícil", hint: "Com esforço" },
  { id: 3, name: "Bom", hint: "Lembrei bem" },
  { id: 4, name: "Fácil", hint: "Na hora" },
] as const;

const messages: Record<string, string> = {
  invalid_invite: "Confira o código do convite privado.",
  invalid_fields: "Confira os campos e os limites de tamanho.",
  wrong_credentials: "E-mail ou senha incorretos.",
  account_exists: "A conta já foi criada. Entre com e-mail e senha.",
  login_required: "Entre de novo para continuar.",
  too_many_attempts:
    "Muitas tentativas. Aguarde dez minutos antes de tentar novamente.",
  already_exists:
    "Esse nome, pergunta ou página já existe. Escolha outro ou edite o item existente.",
  database_unavailable:
    "O banco de dados está indisponível. Tente de novo em instantes.",
  invalid_origin: "Abra o Memoraize pelo endereço original e tente de novo.",
  deck_missing: "Baralho não encontrado. Atualize a página.",
  last_deck: "Mantenha pelo menos um baralho na biblioteca.",
  deck_used:
    "Abra a confirmação novamente para excluir o baralho com os cartões e as fontes.",
  stale_card:
    "Este cartão mudou em outro lugar. Recarregue a fila para continuar.",
  stale_selection:
    "Um dos cartões selecionados mudou. Atualize a lista e revise a seleção.",
  audio_format: "Este navegador não oferece um formato compatível para ditado.",
  audio_empty: "Nenhuma fala foi transcrita. Grave novamente.",
  audio_large: "A gravação ficou grande demais. Tente uma resposta mais curta.",
  daily_limit: "Você já atingiu o limite de cartões novos de hoje.",
  review_limit: "Você já atingiu o limite diário de perguntas.",
  cannot_undo:
    "Só é possível desfazer a última revisão de um cartão que não tenha sido editado.",
  source_changed:
    "A fonte ou os cartões mudaram. Confira a versão atual e solicite outra geração.",
  source_empty:
    "Não encontrei conteúdo de estudo. Se a página só tem imagens, inclua os anexos do Notion.",
  source_children:
    "Esta página reúne subpáginas. Marque Incluir subpáginas para importar as notas.",
  source_large:
    "Divida a nota em partes menores. Cada parte aceita até 60 mil caracteres e 600 trechos.",
  generation_busy:
    "Já existe uma geração em andamento para esta nota. Aguarde antes de tentar de novo.",
  generation_changed:
    "Já houve outro pedido para esta nota. Confira as sugestões antes de gerar de novo.",
  generation_confirmation:
    "Atualize a página e confirme a geração com IA nesta versão do app.",
  generation_failed:
    "Não foi possível concluir a geração. Confira as sugestões antes de tentar de novo.",
  source_missing: "Esta fonte foi removida. Atualize a página.",
  pairs_required:
    "Use uma pergunta e uma resposta por linha, separadas por ::.",
  pairs_large: "Importe no máximo 100 pares por vez.",
  invalid_evidence:
    "A proposta não corresponde aos trechos desta fonte. Gere um novo lote.",
  proposal_invalid: "Confira os textos e os dados do gráfico da sugestão.",
  conflict_edit: "Resolva o conflito editando a resposta antes de aprovar.",
  key_required: "Adicione uma chave da OpenAI em Configurações para usar a IA.",
  provider_access:
    "A OpenAI não autorizou a solicitação. Verifique a chave e o acesso ao modelo.",
  provider_limit:
    "A OpenAI atingiu um limite. Confira o saldo e a cota da API.",
  provider_unavailable:
    "A OpenAI não respondeu como esperado. Não houve nova tentativa automática.",
  provider_rejected:
    "A OpenAI recusou a solicitação. Confira o conteúdo e o acesso ao modelo.",
  provider_timeout:
    "A resposta da OpenAI demorou demais. A solicitação não foi repetida automaticamente.",
  provider_incomplete: "A resposta da IA ficou incompleta. Tente novamente.",
  invalid_key: "Confira se você colou uma chave válida da API da OpenAI.",
  update_available:
    "Esta aba está desatualizada. Salve o que estiver editando e atualize a página.",
  notion_image:
    "O Notion não retornou uma imagem compatível. Confira os anexos ou gere só com o texto.",
  images_large:
    "Use até 12 imagens, com no máximo 5 MB cada e 16 MB no total, ou gere só com o texto.",
  notion_url: "Cole o link de uma página ou base do Notion.",
  notion_disconnected: "Conecte o Notion para continuar.",
  webhook_waiting:
    "O código ainda não chegou. Crie a assinatura no Notion e tente consultar de novo dentro de 15 minutos.",
  notion_access:
    "Não foi possível ler o conteúdo. Confira o acesso e reconecte o Notion.",
  notion_limit: "O Notion limitou as consultas. Aguarde um instante.",
  notion_unavailable:
    "O Notion não respondeu como esperado. Tente novamente ou use a integração interna.",
  notion_pick_pages: "Escolha as páginas com as notas dentro da base.",
  notion_view:
    "Não consegui listar essa visualização. Busque pelo título ou cole o link de uma página individual.",
  offline:
    "Sem conexão com o Memoraize. Verifique a internet e tente novamente.",
};
export class ApiError extends Error {
  constructor(public code: string) {
    super(
      messages[code] || "Não foi possível concluir a ação. Tente novamente.",
    );
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response;
  const audio = body instanceof Blob;
  try {
    res = await fetch("/api" + path, {
      method,
      signal,
      cache: "no-store",
      headers: {
        "X-Memoraize": "1",
        ...(body === undefined || audio
          ? {}
          : { "Content-Type": "application/json" }),
      },
      body: audio
        ? body
        : body === undefined
          ? undefined
          : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("offline");
  }
  const deployment = res.headers.get("X-Memoraize-Deployment");
  const build = import.meta.env.VERCEL_DEPLOYMENT_ID;
  const outdated = deployment && build && deployment !== build;
  if (outdated) window.dispatchEvent(new Event("memoraize:update"));
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(outdated ? "update_available" : "unavailable");
  const data = await res.json();
  if (!res.ok) {
    if (data.detail === "login_required")
      window.dispatchEvent(new Event("expired"));
    throw new ApiError(
      outdated && !messages[data.detail] ? "update_available" : data.detail,
    );
  }
  return data;
}

export function useResource<T>(path: string | null, revision = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [stamp, setStamp] = useState(0);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => setStamp((s) => s + 1), []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<T>(path, "GET", undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision, stamp]);
  return { data, loading, error, refresh };
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

export function count(n: number, one: string, many: string) {
  return n + " " + (n === 1 ? one : many);
}
export function totalDue(
  decks: Deck[],
  { available, remaining }: Pick<Home, "available" | "remaining">,
) {
  const due = Math.min(
    remaining,
    decks.reduce((n, d) => n + d.due, 0),
  );
  const fresh = Math.min(
    remaining - due,
    available,
    decks.reduce((n, d) => n + d.fresh, 0),
  );
  return { due, fresh, total: due + fresh };
}
export function interval(seconds: number) {
  if (seconds < 60) return "<1 min";
  if (seconds < 3600) {
    const rest = seconds % 60;
    return Math.floor(seconds / 60) + " min" + (rest ? " " + rest + " s" : "");
  }
  if (seconds < 86400) return Math.round(seconds / 3600) + " h";
  return count(Math.round(seconds / 86400), "dia", "dias");
}
export function formatTime(date: string, timezone: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}
export function formatNext(next: string | null, now: string, timezone: string) {
  if (!next) return "";
  const diff = (Date.parse(next) - Date.parse(now)) / 1000;
  return diff < 3600 ? "em " + interval(diff) : formatTime(next, timezone);
}
