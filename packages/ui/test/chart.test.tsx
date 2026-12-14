// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BarChart } from '../src/components/chart/BarChart.tsx';
import { sparklinePoints } from '../src/components/chart/scale.ts';
import { Sparkline } from '../src/components/chart/Sparkline.tsx';

afterEach(cleanup);

describe('sparklinePoints', () => {
  it('maps the maximum to the top inset and zero to the bottom inset', () => {
    expect(sparklinePoints([0, 5, 10], 80, 22)).toBe('0,20 40,11 80,2');
  });

  it('draws a single value and an all-zero series as flat lines', () => {
    expect(sparklinePoints([7], 80, 22)).toBe('0,2 80,2');
    expect(sparklinePoints([0, 0], 80, 22)).toBe('0,20 80,20');
  });

  it('treats negative and non-finite values as zero and handles no data', () => {
    expect(sparklinePoints([-3, Number.NaN, 4], 10, 10)).toBe('0,8 5,8 10,2');
    expect(sparklinePoints([], 80, 22)).toBe('');
  });
});

describe('Sparkline', () => {
  it('is hidden from screen readers without a label', () => {
    const { container } = render(<Sparkline values={[1, 2, 3]} />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is an image with a description when labelled', () => {
    render(<Sparkline values={[1, 2, 3]} label="Rising from 1 to 3" tone="muted" />);
    const svg = screen.getByRole('img', { name: 'Rising from 1 to 3' });
    expect(svg.getAttribute('class')).toContain('muted');
  });
});

describe('BarChart', () => {
  const data = [
    { label: 'Mon', value: 10, displayValue: '10' },
    { label: 'Tue', value: 0 },
    { label: 'Wed', value: 1200, displayValue: '1,200' },
  ];

  function renderChart(highlightIndex?: number) {
    return render(
      <BarChart
        title="Clicks, 3 days"
        data={data}
        height={100}
        {...(highlightIndex === undefined ? {} : { highlightIndex })}
        tableToggleLabel="Show as table"
        columnLabels={{ label: 'Day', value: 'Clicks' }}
      />,
    );
  }

  it('scales bars to the largest value', () => {
    const { container } = renderChart();
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    const heights = [...(svg?.querySelectorAll('rect') ?? [])].map((rect) =>
      rect.getAttribute('height'),
    );
    expect(heights).toEqual(['0.8', '0', '99']);
  });

  it('offers the exact numbers as a table in a native disclosure', () => {
    const { container } = renderChart();
    expect(container.querySelector('details summary')?.textContent).toBe('Show as table');
    const table = screen.getByRole('table', { name: 'Clicks, 3 days', hidden: true });
    const rows = [...table.querySelectorAll('tbody tr')].map((row) => row.textContent);
    expect(rows).toEqual(['Mon10', 'Tue0', 'Wed1,200']);
  });

  it('dims every bar except the highlighted one', () => {
    const { container } = renderChart(2);
    const classes = [...container.querySelectorAll('rect')].map(
      (rect) => rect.getAttribute('class') ?? '',
    );
    expect(classes[0]).toContain('dimmed');
    expect(classes[1]).toContain('dimmed');
    expect(classes[2]).toBe('');
  });

  it('labels the ends of the chart for sighted readers only', () => {
    const { container } = render(
      <BarChart
        title="Clicks, 3 days"
        data={data}
        tableToggleLabel="Show as table"
        columnLabels={{ label: 'Day', value: 'Clicks' }}
        axisLabels={{ start: 'Mon', end: 'Wed' }}
      />,
    );
    const axis = container.querySelector('p');
    expect(axis?.getAttribute('aria-hidden')).toBe('true');
    expect(axis?.textContent).toBe('MonWed');
  });

  it('has no axis labels unless asked', () => {
    const { container } = renderChart();
    expect(container.querySelector('p')).toBeNull();
  });

  it('lists every bar with its period and value as tooltip text', () => {
    render(
      <BarChart
        title="Clicks, 2 days"
        data={[
          { label: 'Mon', value: 1, tooltipLabel: 'Monday, 14 December', tooltipValue: '1 click' },
          { label: 'Tue', value: 1200, displayValue: '1,200' },
        ]}
        tableToggleLabel="Show as table"
        columnLabels={{ label: 'Day', value: 'Clicks' }}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(screen.getByRole('list', { name: 'Clicks, 2 days' })).toBeDefined();
    expect(items.map((item) => item.textContent)).toEqual([
      'Monday, 14 December: 1 click',
      'Tue: 1,200',
    ]);
    expect(items[0]?.querySelector('[class*="tooltip"]')).not.toBeNull();
  });

  /** The bar columns, which the tooltip tests press keys on. */
  function columns() {
    const items = screen.getAllByRole('listitem');
    return {
      items,
      at: (index: number): HTMLElement => {
        const item = items[index];
        if (item === undefined) {
          throw new Error(`No column ${String(index)}`);
        }
        return item;
      },
    };
  }

  it('is one tab stop that the arrow keys, Home and End move along', () => {
    renderChart(2);
    const { items, at } = columns();
    const tabStops = () => items.map((item) => item.getAttribute('tabindex'));
    expect(tabStops()).toEqual(['-1', '-1', '0']);
    at(2).focus();
    fireEvent.keyDown(at(2), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(items[1]);
    expect(tabStops()).toEqual(['-1', '0', '-1']);
    fireEvent.keyDown(at(1), { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(at(0), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(at(0), { key: 'End' });
    expect(document.activeElement).toBe(items[2]);
  });

  it('hides the tooltip on Escape until the focus moves', () => {
    renderChart();
    const list = screen.getByRole('list');
    const { at } = columns();
    at(2).focus();
    fireEvent.keyDown(at(2), { key: 'Escape' });
    expect(list.getAttribute('class')).toContain('dismissed');
    fireEvent.keyDown(at(2), { key: 'ArrowLeft' });
    expect(list.getAttribute('class')).not.toContain('dismissed');
  });

  it('highlights only the bar under the pointer', () => {
    const { container } = renderChart();
    const { at } = columns();
    const rectClass = (index: number) =>
      container.querySelectorAll('rect')[index]?.getAttribute('class') ?? '';
    fireEvent.pointerEnter(at(1));
    expect(rectClass(1)).toContain('hovered');
    expect(rectClass(0)).not.toContain('hovered');
    fireEvent.pointerLeave(at(1));
    expect(rectClass(1)).not.toContain('hovered');
  });
});
