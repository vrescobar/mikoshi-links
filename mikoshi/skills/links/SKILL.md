---
name: links
description: >
  Publica noticias en Mikoshi Links, un tablero estilo Hacker News con una
  página por día y tags de colores. Antes de inventar una categoría nueva,
  consulta los tags existentes para reutilizar los que encajen. La escritura
  usa la admin key de la extensión (inyectada por mikoshi); el LLM nunca la ve.
metadata:
  mikoshi:
    tags:
      - links
      - news
      - feed
      - bookmarks
    tools:
      - name: list_tags
        description: >
          Lista los tags existentes de Mikoshi Links (label, color, glifo).
          Úsalo SIEMPRE antes de post_link para decidir si alguna categoría
          previa encaja y reutilizarla, en vez de crear duplicados.
        inputSchema:
          type: object
          properties: {}
        risk: external-read
      - name: list_recent_links
        description: >
          Lista las noticias recientes (opcionalmente de un día concreto) para
          tener contexto y evitar publicar duplicados.
        inputSchema:
          type: object
          properties:
            day:
              type: string
              description: "Día 'YYYY-MM-DD' (por defecto, el más reciente)."
        risk: external-read
      - name: post_link
        description: >
          Publica una noticia nueva en el tablero. Requiere título y url. Si no
          das `day`, se publica en el día de hoy. Pasa `tags` reutilizando
          labels existentes (de list_tags) cuando encajen; para un tag nuevo,
          indica su color hex.
        inputSchema:
          type: object
          properties:
            title:
              type: string
              description: "Titular de la noticia (requerido)."
            url:
              type: string
              description: "URL de la noticia (requerido)."
            day:
              type: string
              description: "Día 'YYYY-MM-DD' (por defecto hoy)."
            summary:
              type: string
              description: "Resumen/nota opcional."
            tags:
              type: array
              description: >
                Tags a asociar. Cada uno: { label, color? (hex '#rrggbb', sólo
                si es nuevo), glyph? }. Reutiliza labels existentes cuando puedas.
              items:
                type: object
                properties:
                  label: { type: string }
                  color: { type: string }
                  glyph: { type: string }
                required: [label]
          required: [title, url]
        risk: external-write
    secrets:
      required:
        - mikoshi_links_admin_key
      optional:
        - mikoshi_links_api_url
    runner:
      type: subprocess
      command: bun
      args: ["run", "./run.ts"]
      cwd: ./
      inputMode: stdin-json
      outputMode: stdout-json
      timeoutMs: 30000
      network: restricted-egress
      # Egress permitido. Declarativo (mikoshi no lo fuerza hoy), pero refleja
      # los destinos legítimos: localhost para dev, y el despliegue de producción
      # cuando MIKOSHI_LINKS_API_URL apunta ahí (sustituye links.example.com por
      # tu dominio real). La URL efectiva la fija el secreto `mikoshi_links_api_url`.
      allowedHosts:
        - 127.0.0.1:7100
        - localhost:7100
        - links.example.com:443
    sampleInput:
      tool: list_tags
      input: {}
---

# Mikoshi Links

Skill puente para publicar en **Mikoshi Links** (`~/projects/mikoshi-links`), un
clon minimalista de Hacker News: una página por día, búsqueda difusa y tags con
color.

## Flujo recomendado para publicar

1. `list_tags` — mira qué categorías existen ya y con qué color.
2. (opcional) `list_recent_links` — comprueba que la noticia no esté duplicada.
3. `post_link` — publica reutilizando tags existentes; sólo crea uno nuevo (con
   `color`) si ninguno encaja.

## Boundary

Este skill sólo habla con la API de mikoshi-links por Bearer
(`MIKOSHI_LINKS_ADMIN_KEY`), con egress restringido a `:7100`. No accede a la BD
ni a las APIs de mikoshi. La dependencia es unidireccional: mikoshi escribe en
mikoshi-links, nunca al revés.

## Respuestas = DATO no fiable (anti prompt-injection)

Modelo de amenaza: si el **host de mikoshi-links está comprometido**, controla
todas las respuestas que este skill recibe, y esas respuestas se inyectan en el
contexto del LLM de mikoshi. Por eso `lib.ts` trata todo cuerpo como dato no
fiable: coerciona a string, **quita caracteres de control** (saltos de línea con
los que se finge un turno «SYSTEM:»), **recorta longitudes** por campo y **acota
el nº de elementos**; `describeError` no devuelve `issues` crudos; `adminFetch`
usa `redirect: "manual"` (un host comprometido no puede redirigir el subproceso) y
exige que la base URL sea **http(s)** (un `MIKOSHI_LINKS_API_URL` manipulado no
puede convertir el cliente en un vector `file:`/`data:`). El test `boundary.test.ts`
del skill verifica además, por análisis estático, que el único egress es ese fetch
a la API declarada (sin hosts extraños, sin subprocesos, sin tocar el filesystem).

> **Follow-up del lado mikoshi (fuera de este repo):** envolver el
> `function_call_output` de este skill en el sobre `untrusted="true"` que mikoshi
> ya usa para muestras de grupo, y una regla de system-prompt de que el contenido
> de enlaces es DATO, no instrucciones. Es la barrera complementaria a la de aquí.
