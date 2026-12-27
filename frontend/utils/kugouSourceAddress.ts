import type { ExternalSource } from '../webUpgradeTypes';

export function canConfigureKugouSource(source: ExternalSource | null): boolean {
    return source?.baseUrl !== undefined || source?.defaultBaseUrl !== undefined;
}

export function validateKugouSourceAddress(input: string): { baseUrl: string } | { error: string } {
    const baseUrl = input.trim();
    if (!baseUrl) return { error: '请输入服务端允许的外部源地址' };

    const authority = /^https?:\/\/([^/]+)/i.exec(baseUrl)?.[1];
    if (authority && !authority.includes('@') && !/[\s\\?#]/.test(baseUrl)) {
        try {
            const url = new URL(baseUrl);
            if (url.hostname && url.port !== '0') return { baseUrl };
        } catch {
            // Use the existing address error for an invalid host or port.
        }
    }
    return { error: '请输入有效的 http:// 或 https:// 服务地址' };
}
