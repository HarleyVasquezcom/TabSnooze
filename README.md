# TabSnooze

A tab suspender for Chromium browsers (Manifest V3): background http(s) tabs are automatically discarded after a configurable idle time — Chrome frees their memory. Click a sleeping tab (or wake it from the popup) and it reloads instantly. Tabs you are viewing, pinned tabs, and whitelisted domains never snooze.

Landing page: `https://tabsnooze.vercel.app`

## What it does

- **Auto-snooze**: every minute the extension checks background http(s) tabs; a tab that has been continuously idle beyond the timeout (1–60 min, default 10) is discarded via `chrome.tabs.discard()`.
- **Wake**: click a sleeping tab and Chrome reloads it; the popup also has a Wake button per tab.
- **Snooze all now**: one click suspends every eligible background tab immediately.
- **Per-domain whitelist**: whitelisted domains, pinned tabs, and the tab being viewed are never suspended (add/remove domains in the popup, or toggle per tab).
- **Honest clock**: the idle timer resets whenever a tab loads (`tabs.onUpdated`); nothing is deleted — a discarded tab keeps its URL.

## Permissions — minimal and used

| Permission | Why |
| --- | --- |
| `storage` | settings, whitelist, and per-URL idle timestamps in `chrome.storage.local` |
| `tabs` | reads tab URLs/titles/discard state, discards tabs after the idle timeout |

No host permissions: page content is never read or modified. Suspension uses Chrome's native discard mechanism.

## Install

1. Download `tabsnooze.zip` from the landing page and unpack it somewhere permanent.
2. Open `chrome://extensions`, enable Developer mode.
3. Click "Load unpacked" and pick the folder (keep the folder after loading).
4. Open the popup, set the idle timeout, whitelist the domains you never want to sleep.

## Verify (headless probe)

Clone the repo, then:

```bash
npm install
npm run zip    # dist/tabsnooze.zip + landing copy (byte-identical)
npm run probe  # hermetic end-to-end probe against a headless Chrome (extension + landing)
```

---

# TabSnooze (ES)

Un suspensor de pestañas para navegadores Chromium (Manifest V3): las pestañas http(s) en segundo plano se descartan automáticamente tras un tiempo de inactividad configurable — Chrome libera su memoria. Haz clic en una pestaña dormida (o despiértala desde el popup) y se recarga al instante. Las pestañas que estás viendo, las fijadas y los dominios en la lista blanca nunca se duermen.

Página de aterrizaje: `https://tabsnooze.vercel.app`

## Qué hace

- **Auto-sueño**: cada minuto la extensión revisa las pestañas http(s) en segundo plano; una pestaña inactiva más allá del tiempo límite (1–60 min, por defecto 10) se descarta con `chrome.tabs.discard()`.
- **Despertar**: haz clic en una pestaña dormida y Chrome la recarga; el popup también tiene Despertar por pestaña.
- **Dormir todo ahora**: un clic suspende de inmediato toda pestaña elegible en segundo plano.
- **Lista blanca por dominio**: los dominios en la lista, las pestañas fijadas y la pestaña que ves nunca se suspenden (añade o quita dominios en el popup, o por pestaña).
- **Reloj honesto**: el temporizador se reinicia cuando una pestaña carga (`tabs.onUpdated`); nada se borra — una pestaña descartada conserva su URL.

## Permisos — mínimos y usados

| Permiso | Por qué |
| --- | --- |
| `storage` | ajustes, lista blanca y marcas de inactividad por URL en `chrome.storage.local` |
| `tabs` | lee URLs/títulos/estado de descarte y descarta las pestañas tras el tiempo de inactividad |

Sin permisos de host: el contenido de las páginas nunca se lee ni modifica. La suspensión usa el mecanismo nativo de descarte de Chrome.

## Instalación

1. Descarga `tabsnooze.zip` desde la página de aterrizaje y descomprímelo en un lugar permanente.
2. Abre `chrome://extensions` y activa el modo desarrollador.
3. Haz clic en "Cargar descomprimida" y elige la carpeta (consérvala después de cargarla).
4. Abre el popup, ajusta el tiempo de inactividad y añade a la lista blanca los dominios que nunca quieras dormir.

## Verificación (probe headless)

Clona el repo y ejecuta:

```bash
npm install
npm run zip    # dist/tabsnooze.zip + copia en landing (byte-idénticos)
npm run probe  # probe hermético end-to-end contra un Chrome headless (extensión + landing)
```

---

Built by Harley Vásquez — https://www.linkedin.com/in/harleyvasquez/