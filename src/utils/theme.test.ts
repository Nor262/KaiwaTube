import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNextManualTheme,
  parseThemePreference,
  resolveEffectiveTheme,
} from './theme';

test('parseThemePreference defaults unknown or empty values to system', () => {
  assert.equal(parseThemePreference(null), 'system');
  assert.equal(parseThemePreference(undefined), 'system');
  assert.equal(parseThemePreference(''), 'system');
  assert.equal(parseThemePreference('sepia'), 'system');
  assert.equal(parseThemePreference('dark'), 'dark');
  assert.equal(parseThemePreference('light'), 'light');
  assert.equal(parseThemePreference('system'), 'system');
});

test('resolveEffectiveTheme follows system preference when set to system', () => {
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
});

test('resolveEffectiveTheme respects explicit light or dark override', () => {
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
});

test('getNextManualTheme flips between dark and light cleanly', () => {
  assert.equal(getNextManualTheme('dark'), 'light');
  assert.equal(getNextManualTheme('light'), 'dark');
});
