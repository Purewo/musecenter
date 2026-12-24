import { Converter } from 'opencc-js/t2cn';
import { songPresentation } from './songPresentation';

const toSimplified = Converter({ from: 't', to: 'cn' });

function searchText(value: unknown) {
    return typeof value === 'string' ? toSimplified(value.trim().toLowerCase()) : '';
}

interface CloudSearchRow {
    name?: string;
    title?: string;
    artist?: string;
    fileName?: string;
    path?: string;
    type?: string;
}

export function filterCloudRows<T extends CloudSearchRow>(rows: T[], query: string): T[] {
    const keyword = searchText(query);
    if (!keyword) return rows;

    return rows.filter(row => {
        if (row.type === 'directory') return searchText(row.name).includes(keyword);

        const filename = row.fileName || row.path?.split(/[\\/]/).pop() || row.name;
        const display = songPresentation(row, filename);
        return [display.title, display.artist, row.title, row.artist, filename].some(
            field => searchText(field).includes(keyword)
        );
    });
}
