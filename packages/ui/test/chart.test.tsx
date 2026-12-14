// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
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
    renderChart();
    const svg = screen.getByRole('img', { name: 'Clicks, 3 days' });
    const heights = [...svg.querySelectorAll('rect')].map((rect) => rect.getAttribute('height'));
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
});
