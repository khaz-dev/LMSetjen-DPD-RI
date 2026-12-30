/**
 * Utilitas untuk memparsing, menyunting per butir, dan menyusun ulang
 * teks Arah Prioritas / Ringkasan Eksekutif berformat (1) ..., (2) ..., serta (N) ...
 */

export function parsePriorityPoints(text) {
    if (!text) return [];
    const parts = text
        .split(/(?=\(\d+\)\s)/)
        .map((s) => s.trim())
        .filter((s) => /^\(\d+\)\s/.test(s))
        .map((s) => s.replace(/,\s*(?:(?:dan|serta)\s*)?$/i, '').trim());
    if (parts.length > 0) return parts;

    const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length > 1) {
        return lines.map((ln, idx) => (/^\(\d+\)\s/.test(ln) ? ln : `(${idx + 1}) ${ln}`));
    }

    const dotParts = text.split(/(?=(?:^|\s)\d+\.\s)/).map((s) => s.trim()).filter((s) => /^\d+\.\s/.test(s));
    if (dotParts.length > 1) {
        return dotParts.map((dp, idx) => `(${idx + 1}) ${dp.replace(/^\d+\.\s*/, '')}`);
    }

    return [text];
}

export function splitPriorityTextToEditor(text) {
    const raw = (text || '').trim();
    if (!raw) return { prefix: '', items: [''] };

    const firstIdx = raw.search(/\(\d+\)\s/);
    if (firstIdx >= 0) {
        const prefix = raw.slice(0, firstIdx).trim();
        const rest = raw.slice(firstIdx);
        const items = rest
            .split(/(?=\(\d+\)\s)/)
            .map((s) => s.trim())
            .filter((s) => /^\(\d+\)\s/.test(s))
            .map((s) => s.replace(/^\(\d+\)\s*/, '').replace(/,\s*(?:(?:dan|serta)\s*)?$/i, '').trim());
        return { prefix, items: items.length > 0 ? items : [raw] };
    }

    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length > 1) {
        return { prefix: '', items: lines.map((ln) => ln.replace(/^\(\d+\)\s*|\d+\.\s*/, '').trim()) };
    }

    return { prefix: '', items: [raw] };
}

export function rebuildPriorityDirection(prefix, items, dropEmpty = false) {
    const cleanItems = dropEmpty
        ? items.map((x) => x.trim()).filter(Boolean)
        : items.map((x) => x.replace(/^\s+/, ''));
    if (cleanItems.length === 0) return prefix || '';

    const formatted = cleanItems
        .map((txt, idx) => {
            if (idx === cleanItems.length - 1 && cleanItems.length > 1) {
                return `serta (${idx + 1}) ${txt}`;
            }
            return `(${idx + 1}) ${txt}`;
        })
        .join(', ');

    return prefix ? `${prefix} ${formatted}` : formatted;
}
