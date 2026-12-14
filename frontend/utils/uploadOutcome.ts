// A lost or malformed response cannot establish whether storage committed.
export class UploadOutcomeError extends Error {
    constructor(message: string, public outcome: 'failed' | 'unconfirmed') { super(message); }
}
export function parseUploadResponse(status: number, text: string): any {
    let result: any;
    try { result = JSON.parse(text); } catch { throw new UploadOutcomeError('上传响应无法解析，请核对历史记录后再决定是否重传', 'unconfirmed'); }
    if (!result || typeof result.code !== 'number') throw new UploadOutcomeError('上传响应格式异常，结果未确认', 'unconfirmed');
    if (result.code !== 20000) throw new UploadOutcomeError(result.message || '上传失败', 'failed');
    if (status < 200 || status >= 300 || !result.data || typeof result.data !== 'object') throw new UploadOutcomeError('上传响应异常，结果未确认', 'unconfirmed');
    return result.data;
}
