const mediaPath = /^\/api\/kugou\/media\/[A-Za-z0-9_-]+={0,2}$/;

export function isKugouMediaPath(value?: string | null): value is string {
    return !!value && value.length <= 4417 && mediaPath.test(value) && !/\s/.test(value);
}
