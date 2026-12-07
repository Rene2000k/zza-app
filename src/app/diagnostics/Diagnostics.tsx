import { useEffect, useState } from 'react';
import { matchQuery, useQueryClient } from '@tanstack/react-query';
import { DiagnosticsContext } from './DiagnosticsContext';
import { describeConfig } from '../config';
import { createDiagnosticsLog } from './diagnosticsLog';
import type { QueryCacheNotifyEvent } from '@tanstack/react-query';
import type { DiagnosticsLog } from './diagnosticsLog';
import type { DisplayConfig } from '../config';
import type { ReactNode } from 'react';

export interface DiagnosticsProps {
  readonly config: DisplayConfig;
  /** Replaced in tests; a fresh log writing to the console otherwise. */
  readonly log?: DiagnosticsLog;
  readonly children: ReactNode;
}

/**
 * Records what happens to a running display into its diagnostics log and hands the log to
 * everything below.
 */
export const Diagnostics = ({ config, log: given, children }: DiagnosticsProps) => {
  const [log] = useState(() => given ?? createDiagnosticsLog());
  useLogStartup(log, config);
  useRecordBoardResults(log);
  useRecordConnectivity(log);
  return <DiagnosticsContext.Provider value={log}>{children}</DiagnosticsContext.Provider>;
};

/** Logs which configuration the display started with. */
const useLogStartup = (log: DiagnosticsLog, config: DisplayConfig) => {
  useEffect(() => {
    log.note('info', `Anzeige gestartet: ${describeConfig(config)}`);
  }, [log, config]);
};

/**
 * Logs every board result — one entry per poll, after its retries. Read from the query cache
 * rather than from the board hook, so recording adds no second poller.
 */
const useRecordBoardResults = (log: DiagnosticsLog) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    const recordBoardResult = (event: QueryCacheNotifyEvent) => {
      if (event.type !== 'updated' || !matchQuery({ queryKey: ['board'] }, event.query)) return;
      if (event.action.type === 'success') log.boardSucceeded();
      if (event.action.type === 'error') log.boardFailed(event.action.error);
    };
    // subscribe returns the matching unsubscribe, which serves as the cleanup.
    return queryClient.getQueryCache().subscribe(recordBoardResult);
  }, [log, queryClient]);
};

/**
 * Logs the browser's offline/online events. While offline, TanStack Query pauses polling
 * instead of failing, so without them an outage would leave no trace at all.
 */
const useRecordConnectivity = (log: DiagnosticsLog) => {
  useEffect(() => {
    const onOffline = () => log.note('warn', 'Browser meldet: offline');
    const onOnline = () => log.note('info', 'Browser meldet: wieder online');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [log]);
};
