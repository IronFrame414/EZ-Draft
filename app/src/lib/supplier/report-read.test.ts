// EZD-922b (S12 States Loading; assumptions EZD-916 "Progress is the job's percent"): the order report read state.
import { describe, expect, it } from 'vitest';
import { percentOf, reportReadOf, reviewHref } from './report-read';

describe('EZD-922b order report read state', () => {
  describe('reportReadOf', () => {
    it('reads no job as none', () => {
      expect(reportReadOf(null)).toEqual({ status: 'none' });
    });

    it('reads a queued or running job as running with its percent', () => {
      expect(reportReadOf({ id: 'j1', status: 'queued', progress: 0 })).toEqual({
        status: 'running',
        jobId: 'j1',
        percent: 0,
      });
      expect(reportReadOf({ id: 'j1', status: 'running', progress: 40 })).toEqual({
        status: 'running',
        jobId: 'j1',
        percent: 40,
      });
    });

    it('reads done and failed jobs', () => {
      expect(reportReadOf({ id: 'j2', status: 'done', progress: 100 })).toEqual({
        status: 'done',
        jobId: 'j2',
      });
      expect(reportReadOf({ id: 'j3', status: 'failed', progress: 10 })).toEqual({
        status: 'failed',
        jobId: 'j3',
      });
    });
  });

  describe('percentOf', () => {
    it('keeps a whole percent in 0..100', () => {
      expect(percentOf(70)).toBe(70);
      expect(percentOf(-5)).toBe(0);
      expect(percentOf(140)).toBe(100);
      expect(percentOf(Number.NaN)).toBe(0);
      expect(percentOf('40')).toBe(0);
    });
  });

  describe('reviewHref', () => {
    it('opens Import review for the job', () => {
      expect(reviewHref('p1', 'j1')).toBe('/projects/p1/import/j1');
    });
  });
});
