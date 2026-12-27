import { describe, expect, it } from 'vitest';
import { keyedSourceProxies } from './keyedSources';

describe('keyedSourceProxies', () => {
  it('forwards /api/bahnhoftafel to the source and adds the key as a bearer token', () => {
    const proxies = keyedSourceProxies({ BAHNHOFTAFEL_API_KEY: 'bt_app_secret' });

    expect(proxies['/api/bahnhoftafel']).toEqual({
      target: 'https://developer.bahnhoftafel.de/v1',
      changeOrigin: true,
      rewrite: expect.any(Function),
      headers: { Authorization: 'Bearer bt_app_secret' },
    });
  });

  it('strips the local prefix, so the path below it reaches the source unchanged', () => {
    const proxy = keyedSourceProxies({})['/api/bahnhoftafel'];

    expect(proxy?.rewrite?.('/api/bahnhoftafel/formation?station=8000105')).toBe(
      '/formation?station=8000105',
    );
  });

  it('still forwards without a key, but sends no Authorization header', () => {
    const proxy = keyedSourceProxies({})['/api/bahnhoftafel'];

    expect(proxy?.target).toBe('https://developer.bahnhoftafel.de/v1');
    expect(proxy?.headers).toBeUndefined();
  });

  it('treats an empty key as no key', () => {
    const proxy = keyedSourceProxies({ BAHNHOFTAFEL_API_KEY: '' })['/api/bahnhoftafel'];

    expect(proxy?.headers).toBeUndefined();
  });
});
