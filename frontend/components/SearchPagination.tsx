import React from 'react';
import type { SearchPage } from '../types';

export function SearchPagination({pagination,category,busy,onPage}:{pagination?:SearchPage['pagination'];category:string;busy:boolean;onPage:(page:number)=>void}) {
    if (!pagination || category === 'all') return null;
    const page = pagination[category as keyof typeof pagination];
    if (!page || page.totalPages <= 1) return null;
    return <nav aria-label="搜索分页" className="shrink-0 flex items-center justify-center gap-4 py-6 text-sm text-slate-600">
        <button className="rounded-full bg-white px-4 py-2 disabled:opacity-40" disabled={busy || page.page <= 1} onClick={() => onPage(page.page-1)}>上一页</button>
        <span>{page.page} / {page.totalPages} · 共 {page.total} 项</span>
        <button className="rounded-full bg-white px-4 py-2 disabled:opacity-40" disabled={busy || !page.hasNextPage} onClick={() => onPage(page.page+1)}>下一页</button>
    </nav>;
}
