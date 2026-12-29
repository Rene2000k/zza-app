import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Diagnostics } from './Diagnostics';
import { DiagnosticsOverlay } from './DiagnosticsOverlay';
import { createDiagnosticsLog } from './diagnosticsLog';
import { displayConfigSchema } from '../config';
import { useFormations } from '@/hooks/useFormations';
import { manualClock } from '@/platform/clock';
import { ProviderError } from '@/providers/errors';
import type { ReactNode } from 'react';
import type { StationBoard } from '@/domain/board';
import type { DepartureEntry } from '@/domain/boardEntry';
import type { Coach, TrainFormation } from '@/domain/formation';
import type { ZzaBoardViewModel } from '@/hooks/useZzaBoard';
import type { FormationProvider } from '@/providers/types';

const config = displayConfigSchema.parse({ station: '8000105', platform: '9', provider: 'mock' });

const setup = (board: ZzaBoardViewModel = { state: 'loading' }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const log = createDiagnosticsLog(manualClock(new Date('2026-10-01T18:00:00Z')), () => undefined);
  render(
    <QueryClientProvider client={client}>
      <Diagnostics config={config} log={log}>
        <DiagnosticsOverlay config={config} board={board} />
      </Diagnostics>
    </QueryClientProvider>,
  );
  return { client, log };
};

const texts = (log: ReturnType<typeof createDiagnosticsLog>) =>
  log.getSnapshot().entries.map((entry) => entry.text);

describe('diagnostics recording', () => {
  it('notes the start with the configuration', () => {
    const { log } = setup();
    expect(texts(log)[0]).toContain('Bahnhof 8000105, Gleis 9');
  });

  it('records board polls, but not other queries', async () => {
    const { client, log } = setup();

    await act(() => client.query({ queryKey: ['board', 'x'], queryFn: () => 1 }));
    await act(() =>
      client
        .query({ queryKey: ['board', 'y'], queryFn: () => Promise.reject(new Error('503')) })
        .catch(() => undefined),
    );
    await act(() => client.query({ queryKey: ['station', 'x'], queryFn: () => 1 }));

    expect(log.getSnapshot()).toMatchObject({ successes: 1, failures: 1 });
  });

  it('records a failing Wagenreihung lookup with its status, apart from the board', async () => {
    const { client, log } = setup();
    lookUpFormation(client, () =>
      Promise.reject(new ProviderError('source answered 401', { status: 401 })),
    );

    await waitFor(() => expect(log.getSnapshot().formation.failures).toBe(1));
    expect(texts(log)).toContain(
      'Wagenreihung: Abruf fehlgeschlagen: HTTP 401 — source answered 401',
    );
    expect(log.getSnapshot()).toMatchObject({
      successes: 0,
      failures: 0,
      lastError: undefined,
      outageSince: undefined,
    });
  });

  it('leaves no entry for a train without a Wagenreihung', async () => {
    const { client, log } = setup();
    const before = texts(log);
    lookUpFormation(client, () => Promise.resolve(null));

    await waitFor(() => expect(log.getSnapshot().formation.successes).toBe(1));
    expect(log.getSnapshot().formation.failures).toBe(0);
    expect(texts(log)).toEqual(before);
  });

  it('records the browser going offline, where polling pauses instead of failing', () => {
    const { log } = setup();
    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    expect(texts(log)).toContain('Browser meldet: offline');
    expect(texts(log)).toContain('Browser meldet: wieder online');
  });
});

describe('diagnostics view', () => {
  it('is hidden until "d" is pressed, and goes away on the next "d"', () => {
    setup();
    expect(screen.queryByRole('complementary', { name: 'Diagnose' })).toBeNull();

    fireEvent.keyDown(window, { key: 'd' });
    expect(screen.getByRole('complementary', { name: 'Diagnose' })).toBeDefined();

    fireEvent.keyDown(window, { key: 'd' });
    expect(screen.queryByRole('complementary', { name: 'Diagnose' })).toBeNull();
  });

  it('describes the configuration as the start entry does', () => {
    const { log } = setup();
    fireEvent.keyDown(window, { key: 'd' });
    const description = 'Bahnhof 8000105, Gleis 9, Design debug, Quelle mock, Wagenreihung none';
    expect(texts(log)[0]).toContain(description);
    expect(screen.getByText(new RegExp(`^${description}`))).toBeDefined();
  });

  it('shows the counters and the latest failure', () => {
    const { log } = setup();
    fireEvent.keyDown(window, { key: 'd' });
    act(() => {
      log.boardSucceeded();
      log.boardFailed(new Error('Board fetch did not finish within 10000 ms'));
    });

    expect(screen.getByText('1 ok · 1 fehlgeschlagen')).toBeDefined();
    expect(screen.getAllByText(/did not finish/).length).toBeGreaterThan(0);
  });

  it('shows the Wagenreihung counters and failure apart from the board ones', () => {
    const { log } = setup();
    fireEvent.keyDown(window, { key: 'd' });
    act(() => {
      log.boardSucceeded();
      log.formationSucceeded();
      log.formationSucceeded();
      log.formationFailed(new ProviderError('source answered 403', { status: 403 }));
    });

    expect(screen.getByText('1 ok · 0 fehlgeschlagen')).toBeDefined();
    expect(screen.getByText('2 ok · 1 fehlgeschlagen')).toBeDefined();
    expect(screen.getByText('Letzter Fehler Board').nextElementSibling?.textContent).toBe('—');
    expect(
      screen.getByText('Letzter Fehler Wagenreihung').nextElementSibling?.textContent,
    ).toContain('HTTP 403');
  });

  it('shows the train on screen as the design got it', () => {
    setup({
      state: 'ready',
      station: { evaNumber: '8000105', name: 'Frankfurt(Main)Hbf' },
      platform: '9',
      current: undefined,
      secondPart: undefined,
      following: [],
      entries: [],
      now: new Date('2026-09-11T10:00:00+02:00'),
      messages: [],
      dataAgeSeconds: 42,
      stale: false,
    });
    fireEvent.keyDown(window, { key: 'd' });
    expect(screen.getByText('42 s')).toBeDefined();
  });

  it('names the accuracy of each Wagenreihung on the board, and skips entries without one', () => {
    const coaches: Coach[] = [
      { number: '1', travelClass: 'second', lengthMetres: 26.4, features: [] },
    ];
    const scheduled = departure('ice-571', '571', { coaches, accuracy: 'scheduled' });
    const actual = departure('ice-573', '573', { coaches, accuracy: 'actual' });
    const without = departure('ice-575', '575', undefined);
    setup(readyBoard([scheduled, actual, without]));
    fireEvent.keyDown(window, { key: 'd' });

    const list = screen.getByRole('list', { name: 'Wagenreihungen' });
    expect([...list.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      'ICE 571 · planmäßig',
      'ICE 573 · tagesaktuell',
    ]);
  });

  it('says so when no entry on the board has a Wagenreihung', () => {
    setup(readyBoard([departure('ice-575', '575', undefined)]));
    fireEvent.keyDown(window, { key: 'd' });
    expect(screen.queryByRole('list', { name: 'Wagenreihungen' })).toBeNull();
    expect(screen.getByText('keine')).toBeDefined();
  });
});

/** Looks up one train's Wagenreihung the way the display does, answered by `getFormation`. */
const lookUpFormation = (client: QueryClient, getFormation: FormationProvider['getFormation']) => {
  const provider: FormationProvider = { id: 'fake', name: 'Fake', getFormation };
  const board: StationBoard = {
    station: { evaNumber: '8000105', name: 'Frankfurt(Main)Hbf' },
    entries: [departure('ice-571', '571', undefined)],
    fetchedAt: new Date('2026-09-11T10:00:00+02:00'),
  };
  renderHook(() => useFormations(provider, board, 30), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

const departure = (
  id: string,
  number: string,
  formation: TrainFormation | undefined,
): DepartureEntry => {
  const time = new Date('2026-09-11T10:04:00+02:00');
  return {
    kind: 'departure',
    id,
    train: { category: 'ICE', number },
    platform: { planned: '9', actual: '9', changed: false },
    time: { planned: time, expected: time },
    status: 'onTime',
    messages: [],
    routeChanges: [],
    destination: { name: 'Stuttgart Hbf' },
    via: [],
    ...(formation === undefined ? {} : { formation }),
  };
};

const readyBoard = (entries: readonly DepartureEntry[]): ZzaBoardViewModel => ({
  state: 'ready',
  station: { evaNumber: '8000105', name: 'Frankfurt(Main)Hbf' },
  platform: '9',
  current: entries[0],
  secondPart: undefined,
  following: entries.slice(1),
  entries,
  now: new Date('2026-09-11T10:00:00+02:00'),
  messages: [],
  dataAgeSeconds: 42,
  stale: false,
});
