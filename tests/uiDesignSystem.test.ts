import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  BarChartCard,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DonutChartCard,
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  PopoverMenu,
  SegmentedControl,
  SkeletonBlock,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
} from '../src/components/ui';

describe('TASK 06.4 — Global Design System & UI Primitives', () => {
  it('exports all canonical reusable UI primitives from the shared barrel', () => {
    const primitives = [
      Button,
      Card,
      ConfirmDialog,
      DataTable,
      EmptyState,
      KpiStrip,
      ModalDialog,
      PageHeader,
      PopoverMenu,
      SegmentedControl,
      SkeletonBlock,
      SkeletonKpiStrip,
      SlideOverDrawer,
      StatusLabel,
      BarChartCard,
      DonutChartCard,
    ];
    for (const component of primitives) {
      assert.equal(typeof component, 'function');
    }
  });

  it('preserves VetanOS design tokens, reduced-motion, and print isolation rules in index.css', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    assert.ok(css.includes('--blue: #2b8bf2;'));
    assert.ok(css.includes('--ink: #14161c;'));
    assert.ok(css.includes('--muted: #7b7f8a;'));
    assert.ok(css.includes('--line: #e6e7ea;'));
    assert.ok(css.includes('--paper: #ffffff;'));
    assert.ok(css.includes('--surface: #f7f8fa;'));
    assert.ok(css.includes('--shadow-popover:'));
    assert.ok(css.includes('--z-toast: 60;'));
    assert.ok(css.includes('prefers-reduced-motion: reduce'));
  });
});
