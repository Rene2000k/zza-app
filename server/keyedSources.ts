import type { ProxyOptions } from 'vite';

/**
 * A data source that needs a personal key and sends no CORS headers (ADR-0017). The browser asks
 * its own origin under `/api/<id>`; the Vite server forwards to `target` and adds the key there,
 * so the key never reaches the page or the bundle.
 */
interface KeyedSource {
  /** Path segment under `/api/`; the provider for this source asks only that path. */
  readonly id: string;
  /** Base URL of the source. Everything below `/api/<id>` is appended to it unchanged. */
  readonly target: string;
  /** Environment variable that carries the key — without the `VITE_` prefix, so it is not bundled. */
  readonly keyVariable: string;
}

/** Every key-bearing source. Adding one is adding a line here. */
const keyedSources: readonly KeyedSource[] = [
  {
    id: 'bahnhoftafel',
    target: 'https://developer.bahnhoftafel.de/v1',
    keyVariable: 'BAHNHOFTAFEL_API_KEY',
  },
];

/**
 * The proxy entries for Vite's `server.proxy` and `preview.proxy`, built from the environment.
 *
 * A source without a key is still forwarded, only without the header: the source then answers
 * 401, and the provider reports that in the diagnostics instead of the proxy failing silently.
 */
export const keyedSourceProxies = (
  env: Readonly<Record<string, string | undefined>>,
): Record<string, ProxyOptions> =>
  Object.fromEntries(
    keyedSources.map(({ id, target, keyVariable }) => {
      const prefix = `/api/${id}`;
      const key = env[keyVariable];
      const entry: ProxyOptions = {
        target,
        changeOrigin: true,
        rewrite: (path) => path.slice(prefix.length),
        ...(key === undefined || key === '' ? {} : { headers: { Authorization: `Bearer ${key}` } }),
      };
      return [prefix, entry];
    }),
  );
