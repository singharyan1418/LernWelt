import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_COUNTRY_OPTIONS,
  resolveCountryMonumentKey,
  resolveCountryMonumentMeta
} from './countryMonumentLogic';
import { buildCountryMonumentCollageDataUri } from './countryCollageGenerator';

test('resolveCountryMonumentKey maps Germany and aliases to germany monument collage', () => {
  assert.equal(resolveCountryMonumentKey('Germany'), 'germany');
  assert.equal(resolveCountryMonumentKey('  germany '), 'germany');
  assert.equal(resolveCountryMonumentKey('Deutschland'), 'germany');
  assert.equal(resolveCountryMonumentKey('DE'), 'germany');

  const meta = resolveCountryMonumentMeta('Germany');
  assert.equal(meta.countryLabel, 'Germany');
  assert.ok(meta.alt.toLowerCase().includes('german'));
});

test('resolveCountryMonumentKey maps distinct countries to distinct monument keys', () => {
  const cases: Array<[string, string]> = [
    ['India', 'india'],
    ['United States', 'usa'],
    ['USA', 'usa'],
    ['United Kingdom', 'uk'],
    ['France', 'france'],
    ['Italy', 'italy'],
    ['Spain', 'spain'],
    ['Japan', 'japan'],
    ['China', 'china'],
    ['Portugal', 'portugal'],
    ['Egypt', 'egypt'],
    ['Brazil', 'brazil'],
    ['Australia', 'australia'],
    ['South Korea', 'south-korea'],
    ['Canada', 'canada'],
    ['Greece', 'greece'],
    ['Switzerland', 'switzerland'],
    ['Turkey', 'turkey']
  ];

  for (const [input, expected] of cases) {
    assert.equal(resolveCountryMonumentKey(input), expected);
    const meta = resolveCountryMonumentMeta(input);
    assert.equal(meta.key, expected);
    assert.ok(meta.monumentName.length > 0);
  }
});

test('resolveCountryMonumentMeta handles empty Global fallback and custom entered countries', () => {
  assert.equal(resolveCountryMonumentKey(''), 'global');
  assert.equal(resolveCountryMonumentKey(null), 'global');
  assert.equal(resolveCountryMonumentKey('Global'), 'global');

  assert.equal(resolveCountryMonumentKey('Morocco'), 'custom');
  const customMeta = resolveCountryMonumentMeta('Morocco');
  assert.equal(customMeta.countryLabel, 'Morocco');
  assert.ok(customMeta.alt.includes('Morocco'));

  const svgUri = buildCountryMonumentCollageDataUri(
    customMeta.key,
    customMeta.countryLabel,
    customMeta.monumentName
  );
  assert.ok(svgUri.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(svgUri);
  assert.ok(decoded.includes('viewBox="0 0 1800 600"'));
  assert.ok(decoded.includes('Morocco Monument Collage'));
});

test('SUPPORTED_COUNTRY_OPTIONS includes Germany, India, and major global destinations', () => {
  assert.ok(SUPPORTED_COUNTRY_OPTIONS.includes('Germany'));
  assert.ok(SUPPORTED_COUNTRY_OPTIONS.includes('India'));
  assert.ok(SUPPORTED_COUNTRY_OPTIONS.includes('United States'));
  assert.ok(SUPPORTED_COUNTRY_OPTIONS.includes('Canada'));
  assert.ok(SUPPORTED_COUNTRY_OPTIONS.includes('Greece'));
});
