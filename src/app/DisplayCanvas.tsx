import { useLayoutEffect, useRef, useState } from 'react';
import styles from './DisplayCanvas.module.css';
import type { ReactNode } from 'react';

export interface DisplayCanvasProps {
  /** Native resolution of the display being reproduced. */
  readonly canvas: { readonly width: number; readonly height: number };
  /** The sources to name in the margin below the picture. */
  readonly sources: DataSources;
  readonly children: ReactNode;
}

/** The active data sources, by the providers' human-readable names. */
export interface DataSources {
  readonly departures: string;
  /** Absent when the display has no Wagenreihung source. */
  readonly formations?: string;
}

/** Height of the source note in screen pixels; a lower margin has no room for it. */
const NOTE_HEIGHT = 20;

/**
 * Puts a design's native canvas onto whatever screen it runs on.
 *
 * The design draws at the real resolution of the hardware it reproduces and the whole
 * picture is scaled from here, keeping the aspect ratio and letterboxing the remainder.
 * That is what allows a design to think in fixed pixels — the alternative, every design
 * doing its own relative sizing, is exactly what makes a replica stop being one.
 *
 * The margin below the picture names the data sources, as bahnhoftafel.de's terms require
 * (ADR-0016). The note is never drawn over the picture: without room for it, it is left out.
 */
export const DisplayCanvas = ({ canvas, sources, children }: DisplayCanvasProps) => {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [noteFits, setNoteFits] = useState(false);

  useLayoutEffect(() => {
    const fit = () => {
      const element = frame.current;
      if (element === null) return;
      const { clientWidth, clientHeight } = element;
      // Before layout — and under jsdom — the frame has no size; keep the last scale
      // instead of collapsing the display to nothing.
      if (clientWidth === 0 || clientHeight === 0) return;
      const fitted = Math.min(clientWidth / canvas.width, clientHeight / canvas.height);
      setScale(fitted);
      // The picture is centred, so half of the free height lies below it.
      setNoteFits((clientHeight - canvas.height * fitted) / 2 >= NOTE_HEIGHT);
    };

    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [canvas.width, canvas.height]);

  return (
    <div className={styles.frame} ref={frame}>
      <div
        className={styles.canvas}
        data-scale={scale}
        style={{ width: canvas.width, height: canvas.height, transform: `scale(${scale})` }}
      >
        {children}
      </div>
      {noteFits ? (
        <p className={styles.note} style={{ height: NOTE_HEIGHT, lineHeight: `${NOTE_HEIGHT}px` }}>
          {describeSources(sources)}
        </p>
      ) : null}
    </div>
  );
};

const describeSources = ({ departures, formations }: DataSources): string =>
  formations === undefined
    ? `Daten: ${departures}`
    : `Daten: ${departures} · Wagenreihung: ${formations}`;
