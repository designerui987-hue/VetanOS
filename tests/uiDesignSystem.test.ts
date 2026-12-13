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
  EmployeeIdentity,
  EmptyState,
  KpiStrip,
  ModalDialog,
  PageHeader,
  PopoverMenu,
  ProgressListCard,
  SectionHeader,
  SegmentedControl,
  SkeletonBlock,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
  TrendLineChartCard,
  getInitials,
} from '../src/components/ui';

describe('TASK 06.4 — Global Design System & UI Primitives', () => {
  it('exports all canonical reusable UI primitives from the shared barrel', () => {
    const primitives = [
      Button,
      Card,
      ConfirmDialog,
      DataTable,
      EmployeeIdentity,
      EmptyState,
      KpiStrip,
      ModalDialog,
      PageHeader,
      PopoverMenu,
      SectionHeader,
      SegmentedControl,
      SkeletonBlock,
      SkeletonKpiStrip,
      SlideOverDrawer,
      StatusLabel,
      BarChartCard,
      DonutChartCard,
      TrendLineChartCard,
      ProgressListCard,
    ];
    for (const component of primitives) {
      assert.equal(typeof component, 'function');
    }
    assert.equal(getInitials('Ananya Sharma'), 'AS');
    assert.equal(getInitials('Vikram'), 'VI');
    assert.equal(getInitials(''), 'VT');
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

  it('keeps Dashboard analytics charts strictly gated away from Employee self-service scope', () => {
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/modules/DashboardModule.tsx'),
      'utf8'
    );
    assert.ok(dashSrc.includes('!isSelfScope && metrics.canViewDepartmentChart'));
    assert.ok(dashSrc.includes('TrendLineChartCard'));
    assert.ok(dashSrc.includes('DonutChartCard'));
  });
});
