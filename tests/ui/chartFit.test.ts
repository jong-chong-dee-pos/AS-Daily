import { describe, expect, it } from 'vitest';
import { axisWidth, fmtFull, labelWidth, needsUpright, widestLabel } from '../../src/ui/chartFit';
import { chartFileName } from '../../src/export/chartImage';

describe('full numbers on charts', () => {
  it('writes whole numbers with commas from 1,000 up and keeps small decimals', () => {
    expect(fmtFull(1234567.89, 2)).toBe('1,234,568');
    expect(fmtFull(-45210, 0)).toBe('-45,210');
    expect(fmtFull(12.345, 2)).toBe('12.35');
    expect(fmtFull(999.5, 1)).toBe('999.5');
  });
  it('sizes labels and axes for the longest number', () => {
    expect(widestLabel([1, null, 1234567, 'x'], (v) => fmtFull(v, 0))).toBe(labelWidth('1,234,567'));
    expect(axisWidth(1234567, (v) => fmtFull(v, 0))).toBeGreaterThan(axisWidth(900, (v) => fmtFull(v, 0)));
  });
  it('stands labels upright when paired or when they do not fit their column', () => {
    expect(needsUpright(true, 10, 1000, 12)).toBe(true);
    expect(needsUpright(false, 40, 1200, 12)).toBe(false);
    expect(needsUpright(false, 70, 700, 12)).toBe(true);
    expect(needsUpright(false, 70, 0, 12)).toBe(false);
  });
});

describe('chart picture file name', () => {
  it('keeps Latin letters and digits only', () => {
    expect(chartFileName('Process Cost 2026')).toBe('Process_Cost_2026.png');
    expect(chartFileName('% PER รายเดือน 2026')).toBe('PER_2026.png');
    expect(chartFileName('แผนประกอบรายวัน')).toBe('chart.png');
  });
});
