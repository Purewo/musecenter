type CopyStatus = 'copied' | 'copy_failed' | 'unchanged';
// Only the shared controller may check readiness, original expiry and account context.
// This adapter cannot create or renew a grant.
export async function copyReadyShare(copy: (write: (url: string) => Promise<void>) => Promise<CopyStatus>, write: (url: string) => Promise<void>, isCurrent: () => boolean): Promise<CopyStatus> {
    if (!isCurrent()) return 'unchanged';
    const status = await copy(write);
    return isCurrent() ? status : 'unchanged';
}
