import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const {outputText}=ts.transpileModule(readFileSync(new URL('../lib/categoryImportDates.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020},
});
const {latestImportDate,formatImportDate}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
assert.equal(latestImportDate([]),null);
assert.equal(latestImportDate([null,undefined,'','incorrecto']),null);
assert.equal(latestImportDate(['2026-12-29T11:57:19.683908+00:00','2026-12-28T23:59:00Z',null]),'2026-12-29T11:57:19.683Z');
assert.equal(latestImportDate(['2026-12-29T08:55:00-03:00','2026-12-29T11:57:00Z']),'2026-12-29T11:57:00.000Z');
assert.equal(formatImportDate('2026-12-29T11:57:19.683Z'),'29/12/2026 · 08:57');
assert.equal(formatImportDate('2027-01-01T02:00:00Z'),'31/12/2026 · 23:00');
assert.equal(formatImportDate('2026-12-29T03:00:00Z'),'29/12/2026 · 00:00');
console.log('Category import dates: 7 assertions passed.');
