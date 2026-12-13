// Checks every built-in preset. A new preset in src/presets.ts is covered here automatically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import picomatch from 'picomatch';
import { loadConfig } from '../src/config.js';
import { PRESETS, PRESET_NAMES, isValidPreset } from '../src/presets.js';
import { makeProject } from './helpers.js';

const README = readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../README.md'),
  'utf-8'
);

const compiles = (glob: string) => {
  assert.doesNotThrow(() => picomatch(glob), `invalid glob: ${glob}`);
};

for (const name of PRESET_NAMES) {
  test(`preset "${name}" is well-formed`, () => {
    const preset = PRESETS[name];
    const rules = preset.rules ?? [];
    const isolations = [preset.isolateFeatures ?? []].flat();
    assert.ok(rules.length + isolations.length > 0, 'a preset needs at least one rule or isolation');

    const ruleNames = rules.map((r) => r.name);
    assert.equal(new Set(ruleNames).size, ruleNames.length, `duplicate rule names: ${ruleNames.join(', ')}`);

    for (const rule of rules) {
      assert.ok(rule.name.trim(), 'every rule needs a name');
      assert.ok(rule.from.trim(), `rule "${rule.name}" needs "from"`);
      assert.ok(rule.deny.length > 0, `rule "${rule.name}" needs at least one "deny" entry`);
      compiles(rule.from);
      rule.deny.forEach(compiles);
    }
    for (const iso of isolations) {
      assert.match(iso.pattern, /\/\*$/, `isolation pattern "${iso.pattern}" should end in /* (one slice per folder)`);
      if (iso.crossImports) assert.ok(['forbid', 'public-api'].includes(iso.crossImports));
    }
    (preset.unrestricted ?? []).forEach(compiles);
  });

  test(`preset "${name}" loads from the CLI and from arch-guard.json`, () => {
    assert.ok(isValidPreset(name));
    const fromFlag = loadConfig(makeProject({ 'src/a.ts': '' }), name);
    assert.equal(fromFlag.activePreset, name);
    const fromFile = loadConfig(makeProject({ 'arch-guard.json': JSON.stringify({ preset: name }) }));
    assert.equal(fromFile.activePreset, name);
  });

  test(`preset "${name}" is documented in the README presets table`, () => {
    assert.match(README, new RegExp(`^\\| \`${name}\` \\|`, 'm'), `add a "| \`${name}\` | … |" row under ## Presets`);
  });
}

test('unknown preset names are rejected', () => {
  assert.equal(isValidPreset('toString'), false);
  assert.equal(isValidPreset('nope'), false);
});
