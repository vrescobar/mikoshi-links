// osRuntime.ts — el "sistema operativo" en RAM del navegador.
//
// Carga el corpus UNA vez (api.allLinks/api.tags), monta el VFS y expone un
// `dispatch(cmd)` que corre una línea por el kernel con un ctx cableado a React:
// `display` fija el viewIntent (lo pinta el viewport) y `print` alimenta la
// consola inferior. Es la frontera entre el motor puro (kernel/commands/vfs) y
// la UI. 🔒 Fat-client: sólo lee api.ts; nunca escribe a ningún sitio.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api, type Fragment, type LinkItem, type Tag } from "../../lib/api";
import { readUrlState, writeUrlState, displayQuery } from "../../lib/urlState";
import type { AuthChallenge, CmdCtx, ConsoleLine, EditTarget, HostEffects, Session, ViewIntent, Vfs } from "./types";
import { COMMANDS } from "./commands";
import { runPipeline } from "./kernel";
import { createVfs, resolvePath } from "./vfs";
import { complete as completeInput } from "./complete";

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
  /** Prompt vivo del desafío de contraseña en curso (`sudo`/`su`), o null. */
  authPrompt: string | null;
  /** Entrega un intento de contraseña al desafío activo (siempre falla). */
  submitAuth(value: string): void;
  clearConsole(): void;
  /** Autocompletado TAB: dado el input, devuelve el nuevo valor (igual si no hay
   *  avance) e imprime en la consola los candidatos cuando es ambiguo. */
  complete(input: string): string;
  /** Directorio de trabajo actual (alimenta el prompt). */
  cwd: string;
  /** Contenido a editar (markdown del artículo o texto del fichero), o null. */
  readDoc(target: EditTarget): string | null;
  /** Guarda lo editado (patch del artículo u overlay estático) y repinta la vista. */
  saveDoc(target: EditTarget, content: string): void;
  /** Nonce que sube en cada cambio del VFS/vista (para re-render defensivo). */
  rev: number;
}

// La consola arranca limpia (sin instrucciones de uso); `help` las muestra.
const INTRO: ConsoleLine[] = [];

const HOME = "/home/johnny";

/** Construye el prompt: `:<cwd>$` con ~ para el home (sin user@host). */
export function promptLabel(cwd: string): string {
  const path = cwd === HOME ? "~" : cwd.startsWith(`${HOME}/`) ? `~${cwd.slice(HOME.length)}` : cwd;
  return `:${path}$`;
}

export function useOsRuntime(fx: HostEffects): OsRuntime {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [corpus, setCorpus] = useState<LinkItem[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [viewIntent, setViewIntent] = useState<ViewIntent | null>(null);
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>(INTRO);
  const [cwd, setCwd] = useState(HOME);
  const [rev, setRev] = useState(0);
  // Desafío de contraseña en curso (sudo/su). El prompt vivo va a estado (lo pinta
  // la consola en modo password); la cuenta de intentos vive en un ref para leerla
  // sincrónicamente al validar. NUNCA hay contraseña válida: todo intento falla.
  const [authPrompt, setAuthPrompt] = useState<string | null>(null);
  const authRef = useRef<(AuthChallenge & { attempts: number; max: number }) | null>(null);
  const setAuth = useCallback((a: (AuthChallenge & { attempts: number; max: number }) | null) => {
    authRef.current = a;
    setAuthPrompt(a ? a.prompt : null);
  }, []);

  const vfsRef = useRef<Vfs | null>(null);
  const sessionRef = useRef<Session>({
    cwd: "/home/johnny",
    pageSize: PAGE_SIZE,
    tag: null,
    query: null,
    page: 0,
    lastIndexRecords: [],
    history: [],
  });
  // fx puede cambiar de identidad entre renders; siempre usamos la última.
  const fxRef = useRef(fx);
  fxRef.current = fx;

  const bump = useCallback(() => setRev((r) => r + 1), []);
  // Última vista fijada en el pipeline en curso (para sincronizar la URL al
  // terminar, sin esperar al re-render de setViewIntent).
  const lastIntentRef = useRef<ViewIntent | null>(null);
  // Cola de órdenes tecleadas ANTES de montar el VFS (durante el boot): se
  // ejecutan en orden al estar listo, en vez de descartarse.
  const pendingRef = useRef<string[]>([]);

  // Escribe la URL desde la vista (deep-linking). La ficha empuja una entrada
  // de historial (para que "atrás" del navegador vuelva al índice).
  const syncUrl = useCallback((intent: ViewIntent | null) => {
    if (typeof window === "undefined" || !intent) return;
    if (intent.view === "index") {
      writeUrlState({ search: intent.query, tag: intent.tag, page: intent.page });
    } else {
      // Toda vista de fichero (ficha, texto, imagen, signal-lost) refleja en la
      // URL lo que `display` cargó en el CRT: ?display=<ruta>.
      const path =
        intent.view === "article"
          ? (vfsRef.current?.pathOf(intent.link.id) ?? intent.link.id)
          : intent.path;
      const target = displayQuery(path);
      if (window.location.search !== target) {
        window.history.pushState({ view: intent.view }, "", target);
      }
    }
  }, []);

  // Corre una línea por el kernel. Estable (usa refs), no depende de props.
  const runInput = useCallback(
    async (input: string, echo: boolean, sync = true): Promise<void> => {
      const trimmed = input.trim();
      const vfs = vfsRef.current;
      const session = sessionRef.current;
      if (echo && trimmed) {
        // Congela el prompt con el cwd ANTES de ejecutar (cd cambia el siguiente).
        const prompt = promptLabel(session.cwd);
        setConsoleLines((l) => [...l, { kind: "in", text: trimmed, prompt }]);
        session.history.push(trimmed);
      }
      if (!vfs) {
        // El sistema aún arranca: encola (se ejecuta al montar) en vez de perderla.
        if (trimmed) pendingRef.current.push(trimmed);
        return;
      }
      const ctx: CmdCtx = {
        vfs,
        fx: fxRef.current,
        session,
        display: (intent) => {
          lastIntentRef.current = intent;
          setViewIntent(intent);
          bump();
        },
        print: (lines) => {
          if (lines.length) setConsoleLines((l) => [...l, ...lines.map((text) => ({ kind: "out" as const, text }))]);
        },
        clearScreen: () => setConsoleLines([]),
        requestAuth: (challenge) => setAuth({ ...challenge, attempts: 0, max: 3 }),
      };
      await runPipeline(trimmed, ctx, COMMANDS);
      setCwd(session.cwd); // refleja `cd` en el prompt
      if (sync) syncUrl(lastIntentRef.current);
    },
    [bump, syncUrl, setAuth],
  );

  // Valida un intento de contraseña del desafío activo (sudo/su). No se hace eco
  // de la contraseña (como un TTY real); sólo se imprime el resultado. NUNCA hay
  // contraseña válida: tras `max` intentos el desafío termina en fallo.
  const submitAuth = useCallback(
    (value: string) => {
      void value;
      const a = authRef.current;
      if (!a) return;
      const fail = (line: string) =>
        setConsoleLines((l) => [...l, { kind: "err" as const, text: line }]);
      const next = a.attempts + 1;
      if (a.program === "sudo") {
        if (next >= a.max) {
          fail(`sudo: ${a.max} incorrect password attempts`);
          setAuth(null);
        } else {
          fail("Sorry, try again.");
          authRef.current = { ...a, attempts: next };
        }
      } else {
        fail("su: Authentication failure");
        if (next >= a.max) setAuth(null);
        else authRef.current = { ...a, attempts: next };
      }
    },
    [setAuth],
  );

  const dispatch = useCallback(
    (input: string, opts?: { echo?: boolean }) => {
      if (authRef.current) setAuth(null); // un comando normal cancela el desafío
      return runInput(input, opts?.echo ?? true);
    },
    [runInput, setAuth],
  );

  // Botón atrás/adelante del navegador: la URL es la fuente de verdad. Reproduce
  // la orden equivalente SIN volver a escribir la URL (evita el bucle).
  useEffect(() => {
    const onPop = () => {
      if (!vfsRef.current) return;
      const url = readUrlState();
      const session = sessionRef.current;
      session.page = url.page;
      if (url.display) void runInput(`display "${url.display}"`, false, false);
      else if (url.search) void runInput(`search "${url.search}" | display`, false, false);
      else if (url.tag) void runInput(`filter --tag "${url.tag}" | display`, false, false);
      else void runInput("article-index | display", false, false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [runInput]);

  const clearConsole = useCallback(() => setConsoleLines([]), []);

  // Autocompletado TAB. Pasa al motor puro (complete.ts) un entorno cableado al
  // VFS en RAM y al registro de órdenes. Si hay varios candidatos sin avance, los
  // imprime en la consola (como un TTY); devuelve el nuevo valor del input.
  const complete = useCallback((input: string): string => {
    const vfs = vfsRef.current;
    if (!vfs) return input;
    const names = new Set<string>();
    for (const c of COMMANDS) {
      names.add(c.name);
      c.aliases?.forEach((a) => names.add(a));
    }
    const res = completeInput(input, {
      commandNames: [...names],
      cwd: sessionRef.current.cwd,
      home: HOME,
      stat: (p) => vfs.stat(p)?.type ?? null,
      list: (p) => vfs.list(p),
      resolve: resolvePath,
    });
    if (res.options.length > 1) {
      setConsoleLines((l) => [...l, { kind: "sys" as const, text: res.options.join("  ") }]);
    }
    return res.value;
  }, []);

  const readDoc = useCallback((target: EditTarget): string | null => {
    const vfs = vfsRef.current;
    if (!vfs) return null;
    if (target.kind === "article") return vfs.toMarkdown(target.id);
    return vfs.read(target.path)?.join("\n") ?? null;
  }, []);

  // Guarda en el overlay (RAM) y refresca la vista actual con los datos nuevos.
  const saveDoc = useCallback(
    (target: EditTarget, content: string) => {
      const vfs = vfsRef.current;
      if (!vfs) return;
      if (target.kind === "article") {
        vfs.patch(target.id, vfs.fromMarkdown(content));
        bump();
        if (lastIntentRef.current?.view === "article") {
          void runInput(`article-loader ${target.id} | display`, false, false);
        } else {
          void runInput("back", false, false);
        }
      } else {
        vfs.writeText(target.path, content);
        bump();
        void runInput(`display "${target.path}"`, false, false);
      }
    },
    [bump, runInput],
  );

  // Arranque: carga el corpus, monta el VFS y pinta la vista inicial según la URL.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [feed, tagsRes, frags] = await Promise.all([
          api.allLinks(),
          api.tags(),
          // Manifiesto de fotos (easter egg). Si el endpoint no existe, vacío.
          api.fragments().catch((): { items: Fragment[] } => ({ items: [] })),
        ]);
        if (!alive) return;
        const links = feed.links ?? [];
        setCorpus(links);
        setTags(tagsRes.tags ?? []);
        vfsRef.current = createVfs(links, frags.items ?? []);
        setReady(true);
        // Vista inicial respetando el deep-link de la URL.
        const url = readUrlState();
        const session = sessionRef.current;
        session.page = url.page;
        if (url.display) {
          await runInput(`display "${url.display}"`, false, false);
        } else if (url.search) {
          await runInput(`search "${url.search}" | display`, false, false);
          if (url.page > 0) {
            session.page = url.page;
            await runInput("back", false, false);
          }
        } else if (url.tag) {
          await runInput(`filter --tag "${url.tag}" | display`, false, false);
          if (url.page > 0) {
            session.page = url.page;
            await runInput("back", false, false);
          }
        } else {
          await runInput("article-index | display", false, false);
        }
        // Ejecuta lo que el usuario tecleó durante el arranque (en orden).
        const queued = pendingRef.current;
        pendingRef.current = [];
        for (const cmd of queued) {
          if (!alive) break;
          await runInput(cmd, false);
        }
      } catch (e: unknown) {
        if (alive) setError(String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [runInput]);

  return {
    ready,
    error,
    corpus,
    tags,
    viewIntent,
    consoleLines,
    dispatch,
    authPrompt,
    submitAuth,
    clearConsole,
    complete,
    cwd,
    readDoc,
    saveDoc,
    rev,
  };
}
