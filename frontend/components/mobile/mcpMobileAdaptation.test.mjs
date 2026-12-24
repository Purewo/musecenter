import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

// Pure Node static checks only: no browser, network, backend, or private storage access.
const readLocal = (name) => fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

test('MobileMcpSettings.css is strictly mobile-gated (<640px) with balanced braces', () => {
    const css = readLocal('MobileMcpSettings.css');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();

    let depth = 0;
    for (const ch of stripped) {
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        assert.ok(depth >= 0, 'unexpected closing brace in MobileMcpSettings.css');
    }
    assert.equal(depth, 0, 'unbalanced braces in MobileMcpSettings.css');

    // Every top-level block must be an @media (max-width: 639.98px) rule so desktop >=640px is untouched.
    const topLevelBlocks = [];
    let current = '';
    depth = 0;
    for (const ch of stripped) {
        if (ch === '{') {
            if (depth === 0) topLevelBlocks.push(current.trim());
            depth += 1;
            current = '';
        } else if (ch === '}') {
            depth -= 1;
        } else if (depth === 0) {
            current += ch;
        }
    }
    assert.ok(topLevelBlocks.length >= 2, 'expected primary mobile and short-viewport @media blocks');
    for (const prelude of topLevelBlocks) {
        assert.match(prelude, /^@media\s*\(max-width:\s*639\.98px\)/, `non-mobile top-level rule: ${prelude}`);
    }
});

test('MobileMcpSettings.css covers scroll containment, 44px touch targets, anti-zoom, copy, permissions, and confirm dialogs', () => {
    const css = readLocal('MobileMcpSettings.css');
    assert.match(css, /overscroll-behavior:\s*contain/);
    assert.match(css, /-webkit-overflow-scrolling:\s*touch/);
    assert.match(css, /env\(safe-area-inset-bottom\)/);
    assert.match(css, /min-height:\s*44px/);
    assert.match(css, /touch-action:\s*manipulation/);
    assert.match(css, /font-size:\s*16px/);
    assert.match(css, /overscroll-behavior-x:\s*contain/);
    assert.match(css, /overflow-wrap:\s*anywhere/);
    assert.match(css, /user-select:\s*all/);
    assert.match(css, /\[role="alertdialog"\]\[aria-modal="true"\]/);
    assert.match(css, /\[aria-label\^="移除目录 "\]/);
    assert.match(css, /position:\s*sticky/);
    assert.match(css, /max-height:\s*600px/);
});

test('MobileLayout loads MobileMcpSettings.css and transpiles cleanly without diagnostics', () => {
    const layoutSource = readLocal('MobileLayout.tsx');
    assert.match(layoutSource, /import\s+['"]\.\/MobileMcpSettings\.css['"];/);

    const compiled = ts.transpileModule(layoutSource, {
        reportDiagnostics: true,
        compilerOptions: {
            jsx: ts.JsxEmit.React,
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
    });
    assert.equal(compiled.diagnostics?.length ?? 0, 0);
});

test('MobileProfile reuses existing SettingsNavigation entry without duplicating MCP flow or state', () => {
    const profileSource = readLocal('MobileProfile.tsx');
    assert.match(profileSource, /useSettingsNavigation/);
    assert.match(profileSource, /onOpenSettings/);
    assert.match(profileSource, /min-w-11\s+min-h-11/);
    assert.ok(!profileSource.includes('useMcpManagement'), 'MobileProfile must not duplicate MCP management hook');
    assert.ok(!profileSource.includes('SettingsModal'), 'MobileProfile must delegate dialog rendering to AppOverlays');
    assert.ok(!profileSource.includes('ConfirmModal'), 'MobileProfile must not introduce z-[100] ConfirmModal');
});
