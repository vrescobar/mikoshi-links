// osRuntime.ts — el "sistema operativo" en RAM del navegador.
//
// Carga el corpus UNA vez (api.allLinks/api.tags), monta el VFS y expone un
// `dispatch(cmd)` que corre una línea por el kernel con un ctx cableado a React:
// `display` fija el viewIntent (lo pinta el viewport) y `print` alimenta la
// consola inferior. Es la frontera entre el motor puro (kernel/commands/vfs) y
// la UI. 🔒 Fat-client: sólo lee api.ts; nunca escribe a ningún sitio.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api, type LinkItem, type Tag } from "../../lib/api";
import { readUrlState } from "../../lib/urlState";
import type { CmdCtx, ConsoleLine, HostEffects, Session, ViewIntent, Vfs } from "./types";
import { COMMANDS } from "./commands";
import { runPipeline } from "./kernel";
import { createVfs } from "./vfs";

const PAGE_SIZE = 10;

export interface OsRuntime {
  ready: boolean;
  error: string | null;
  /** Corpus prístino (para la paleta de tags y futuros consumidores). */
  corpus: LinkItem[];
  tags: Tag[];
  /** La vista actual (la fija `display`). */
  viewIntent: ViewIntent | null;
  /** Scrollback de la consola inferior. */
  consoleLines: ConsoleLine[];
  /** Ejecuta una línea de órdenes. `echo` la imprime como entrada (def. true). */
  dispatch(input: string, opts?: { echo?: boolean }): Promise<void>;
  clearConsole(): void;
  /** Nonce que sube en cada cambio del VFS/vista (para re-render defensivo). */
  rev: number;
}

const INTRO: ConsoleLine[] = [
  { kind: "sys", text: "mikoshi OS — sesión efímera en RAM (F5 reinicia el estado)" },
  { kind: "sys", text: "escribe 'help' · tuberías: article-index | filter --tag tool | display" },
];

export function useOsRuntime(fx: HostEffects): OsRuntime {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [corpus, setCorpus] = useState<LinkItem[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [viewIntent, setViewIntent] = useState<ViewIntent | null>(null);
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>(INTRO);
  const [rev, setRev] = useState(0);

  const vfsRef = useRef<Vfs | null>(null);
  const sessionRef = useRef<Session>({
    cwd: "/home/johnny",
    pageSize: PAGE_SIZE,
    tag: null,
    page: 0,
    lastIndexRecords: [],
    history: [],
  });
  // fx puede cambiar de identidad entre renders; siempre usamos la última.
  const fxRef = useRef(fx);
  fxRef.current = fx;

  const bump = useCallback(() => setRev((r) => r + 1), []);

  // Corre una línea por el kernel. Estable (usa refs), no depende de props.
  const runInput = useCallback(
    async (input: string, echo: boolean): Promise<void> => {
      const trimmed = input.trim();
      const vfs = vfsRef.current;
      const session = sessionRef.current;
      if (echo && trimmed) {
        setConsoleLines((l) => [...l, { kind: "in", text: trimmed }]);
        session.history.push(trimmed);
      }
      if (!vfs) {
        setConsoleLines((l) => [...l, { kind: "err", text: "salmorejo: el sistema aún arranca…" }]);
        return;
      }
      const ctx: CmdCtx = {
        vfs,
        fx: fxRef.current,
        session,
        display: (intent) => {
          setViewIntent(intent);
          bump();
        },
        print: (lines) => {
          if (lines.length) setConsoleLines((l) => [...l, ...lines.map((text) => ({ kind: "out" as const, text }))]);
        },
        clearScreen: () => setConsoleLines([]),
      };
      await runPipeline(trimmed, ctx, COMMANDS);
    },
    [bump],
  );

  const dispatch = useCallback(
    (input: string, opts?: { echo?: boolean }) => runInput(input, opts?.echo ?? true),
    [runInput],
  );

  const clearConsole = useCallback(() => setConsoleLines([]), []);

  // Arranque: carga el corpus, monta el VFS y pinta la vista inicial según la URL.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [feed, tagsRes] = await Promise.all([api.allLinks(), api.tags()]);
        if (!alive) return;
        const links = feed.links ?? [];
        setCorpus(links);
        setTags(tagsRes.tags ?? []);
        vfsRef.current = createVfs(links);
        setReady(true);
        // Vista inicial respetando el deep-link de la URL.
        const url = readUrlState();
        const session = sessionRef.current;
        session.page = url.page;
        if (url.link) {
          await runInput(`article-loader ${url.link} | display`, false);
        } else if (url.tag) {
          await runInput(`filter --tag ${url.tag} | display`, false);
          if (url.page > 0) {
            session.page = url.page;
            await runInput("back", false);
          }
        } else {
          await runInput("article-index | display", false);
        }
      } catch (e: unknown) {
        if (alive) setError(String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [runInput]);

  return { ready, error, corpus, tags, viewIntent, consoleLines, dispatch, clearConsole, rev };
}
