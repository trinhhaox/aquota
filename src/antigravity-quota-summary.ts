import type { LimitGroup, LimitItem, QuotaInfo, UserStatus } from './types';

/**
 * Antigravity enforces two limits per model group: weekly and 5-hour.
 * GetUserStatus only exposes one number per model and can report 100% while the
 * weekly limit is exhausted, so RetrieveUserQuotaSummary is the source of truth.
 */

interface SummaryBucket {
    bucketId?: string;
    displayName?: string;
    window?: string;
    remainingFraction?: number;
    resetTime?: string;
    disabled?: boolean;
}

interface SummaryGroup {
    displayName?: string;
    description?: string;
    buckets?: SummaryBucket[];
}

export interface QuotaSummaryResponse {
    response?: { groups?: SummaryGroup[] };
}

type ResetFormatter = (raw: string | undefined) => { resetTime: string; absResetTime: string };

function shortGroupName(displayName: string): string {
    if (/^gemini/i.test(displayName)) return 'Gemini';
    if (/claude|gpt/i.test(displayName)) return 'Claude & GPT';
    return displayName.replace(/\s+models$/i, '');
}

function groupModels(description: string | undefined): string[] {
    const list = description?.match(/:\s*(.+)$/s)?.[1];
    return list ? list.split(',').map(m => m.trim()).filter(Boolean) : [];
}

/** Returns null when the response holds no usable limits, so callers can keep the per-model data. */
export function applyQuotaSummary(
    status: UserStatus,
    summary: QuotaSummaryResponse,
    formatReset: ResetFormatter
): UserStatus | null {
    const quotas: QuotaInfo[] = [];
    const limitGroups: LimitGroup[] = [];

    for (const group of summary.response?.groups ?? []) {
        const title = group.displayName || 'Models';
        const name = shortGroupName(title);
        const models = groupModels(group.description)
            .map(m => m.replace(/^(Claude|Gemini)\s+/i, ''))
            .join(', ');
        const items: LimitItem[] = [];

        for (const bucket of group.buckets ?? []) {
            const isWeekly = bucket.window === 'weekly';
            const is5h = bucket.window === '5h';
            const windowName = isWeekly ? 'Weekly' : is5h ? 'Session (5h)' : (bucket.displayName || bucket.window || 'Limit');
            const label = `${name} ${windowName}`;
            const itemLabel = isWeekly
                ? 'Weekly Limit Remaining'
                : is5h ? 'Five Hour Limit Remaining' : windowName;

            // The server still sends 100% for a window it has switched off
            // (5-hour limit while the weekly one is exhausted).
            if (bucket.disabled) {
                quotas.push({ label, remaining: 0, resetTime: '', displayValue: 'N/A' });
                items.push({ label: itemLabel, remaining: 0, description: '', displayValue: 'N/A', notApplicable: true });
                continue;
            }

            // Protobuf JSON drops zero values: a missing fraction means exhausted.
            const remaining = Math.max(0, Math.min(100, (bucket.remainingFraction ?? 0) * 100));
            const { resetTime, absResetTime } = formatReset(bucket.resetTime);
            quotas.push({ label, remaining, resetTime, absResetTime, style: isWeekly ? models : undefined });
            items.push({ label: itemLabel, remaining: Math.round(remaining), description: '', resetTime, absResetTime });
        }

        if (items.length > 0) {
            limitGroups.push({ id: `antigravity-${name}`, title, infoTooltip: group.description, items });
        }
    }

    return limitGroups.length > 0 ? { ...status, quotas, limitGroups } : null;
}
