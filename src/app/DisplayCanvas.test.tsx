import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DisplayCanvas } from './DisplayCanvas';
import type { DataSources } from './DisplayCanvas';

const stubFrame = ({ width, height }: { width: number; height: number }) => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    value: height,
  });
};

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
});

const canvas = { width: 960, height: 540 };

describe('DisplayCanvas', () => {
  it('scales the canvas to the frame', () => {
    stubFrame({ width: 480, height: 270 });
    render(
      <DisplayCanvas canvas={canvas} sources={{ departures: 'IRIS' }}>
        <p>Anzeige</p>
      </DisplayCanvas>,
    );

    const scaled = screen.getByText('Anzeige').parentElement;
    expect(scaled?.dataset['scale']).toBe('0.5');
    expect(scaled?.style.transform).toBe('scale(0.5)');
    // The canvas keeps its native size; only the picture is scaled.
    expect(scaled?.style.width).toBe('960px');
  });

  it('fits the limiting side and letterboxes the other, keeping the aspect ratio', () => {
    stubFrame({ width: 1_920, height: 540 });
    render(
      <DisplayCanvas canvas={canvas} sources={{ departures: 'IRIS' }}>
        <p>Anzeige</p>
      </DisplayCanvas>,
    );

    // Height is the constraint: 540 / 540, not 1920 / 960.
    expect(screen.getByText('Anzeige').parentElement?.dataset['scale']).toBe('1');
  });

  describe('source note', () => {
    const renderWithSources = (sources: DataSources) =>
      render(
        <DisplayCanvas canvas={canvas} sources={sources}>
          <p>Anzeige</p>
        </DisplayCanvas>,
      );

    it('names both sources, outside the reproduced display', () => {
      // 960 × 540 at scale 1 leaves 200 px, 100 of them below the picture.
      stubFrame({ width: 960, height: 740 });
      renderWithSources({ departures: 'IRIS', formations: 'bahnhoftafel.de' });

      const note = screen.getByText('Daten: IRIS · Wagenreihung: bahnhoftafel.de');
      expect(screen.getByText('Anzeige').parentElement?.contains(note)).toBe(false);
    });

    it('leaves the Wagenreihung out when it has no source', () => {
      stubFrame({ width: 960, height: 740 });
      renderWithSources({ departures: 'IRIS' });

      expect(screen.getByText('Daten: IRIS')).toBeDefined();
    });

    it.each([
      ['the picture fills the screen', { width: 960, height: 540 }],
      ['the margin is only at the sides', { width: 1_920, height: 540 }],
      ['the margin is too low for the line', { width: 960, height: 560 }],
    ])('is absent when %s', (_case, frame) => {
      stubFrame(frame);
      renderWithSources({ departures: 'IRIS' });

      expect(screen.queryByText(/Daten:/)).toBeNull();
    });

    it('goes away when a resize takes the margin', () => {
      stubFrame({ width: 960, height: 740 });
      renderWithSources({ departures: 'IRIS' });
      expect(screen.getByText('Daten: IRIS')).toBeDefined();

      stubFrame({ width: 960, height: 540 });
      fireEvent(window, new Event('resize'));
      expect(screen.queryByText(/Daten:/)).toBeNull();
    });
  });
});
