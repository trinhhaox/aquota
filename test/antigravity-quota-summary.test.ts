import test from 'node:test';
import assert from 'node:assert/strict';
import { applyQuotaSummary } from '../src/antigravity-quota-summary.ts';

const status = { name: 'U', email: '', tier: 'Pro', quotas: [{ label: 'Claude Opus 5.5', remaining: 100, resetTime: '4h 0m' }] };
const reset = (raw?: string) => ({ resetTime: raw ?? 'Ready', absResetTime: '' });
const claudeGroup = (buckets: object[]) => ({
    response: { groups: [{ displayName: 'Claude and GPT models', description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5', buckets }] }
});

test('exhausted weekly limit replaces the misleading per-model 100%', () => {
    const result = applyQuotaSummary(status, claudeGroup([
        { window: 'weekly', remainingFraction: 0, resetTime: '10h 33m' },
        { window: '5h', remainingFraction: 1, disabled: true }
    ]), reset);
    assert.deepEqual(result?.quotas.map(q => [q.label, q.remaining, q.displayValue]), [
        ['Claude & GPT Weekly', 0, undefined],
        ['Claude & GPT Session (5h)', 0, 'N/A']
    ]);
    assert.equal(result?.quotas[0].style, 'Opus 5.5, Sonnet 5.5');
    assert.equal(result?.limitGroups?.[0].items.length, 2);
});

test('missing remainingFraction means exhausted', () => {
    const result = applyQuotaSummary(status, claudeGroup([{ window: 'weekly', resetTime: '1h 0m' }]), reset);
    assert.equal(result?.quotas[0].remaining, 0);
});

test('empty summary returns null so per-model data is kept', () => {
    assert.equal(applyQuotaSummary(status, {}, reset), null);
    assert.equal(applyQuotaSummary(status, claudeGroup([]), reset), null);
});
