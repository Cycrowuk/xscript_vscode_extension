// Finds "function [ReturnType] name(Type $var "description", ...)" definitions in a document
// so hover / signature help can show the parameter types and descriptions.
// No dependency on the vscode API, so it can be unit-tested on its own.

export interface UserParam {
    types:       string[];  // e.g. ['Integer', 'String']; empty when untyped
    name:        string;    // includes the leading '$'
    description: string;
}

export interface UserFunction {
    name:        string;
    line:        number;    // 0-based line of the header
    endLine:     number;    // 0-based line of the closing brace (header line if there is no body)
    returnTypes: string[];
    params:      UserParam[];
}

/** Replace comments with spaces (keeping offsets and newlines) so they can't confuse the scanner. */
function maskComments(text: string): string {
    const out = text.split('');
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (ch === '"') {
            i++;
            while (i < text.length && text[i] !== '"' && text[i] !== '\n') {
                if (text[i] === '\\') { i++; }
                i++;
            }
            i++;
        } else if (ch === '/' && text[i + 1] === '/') {
            while (i < text.length && text[i] !== '\n') { out[i] = ' '; i++; }
        } else if (ch === '/' && text[i + 1] === '*') {
            while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
                if (text[i] !== '\n') { out[i] = ' '; }
                i++;
            }
            if (i < text.length) { out[i] = ' '; out[i + 1] = ' '; }
            i += 2;
        } else {
            i++;
        }
    }
    return out.join('');
}

/** Index of the matching close bracket for the open bracket at `open`, skipping strings. */
function findClose(text: string, open: number, openCh: string, closeCh: string): number {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"') {
            i++;
            while (i < text.length && text[i] !== '"' && text[i] !== '\n') {
                if (text[i] === '\\') { i++; }
                i++;
            }
        } else if (ch === openCh) {
            depth++;
        } else if (ch === closeCh) {
            depth--;
            if (depth === 0) { return i; }
        }
    }
    return -1;
}

/** Split on top-level commas, ignoring commas inside "strings". */
function splitParams(text: string): string[] {
    const parts: string[] = [];
    let cur = '';
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"') {
            cur += ch;
            i++;
            while (i < text.length && text[i] !== '"') {
                if (text[i] === '\\' && i + 1 < text.length) { cur += text[i++]; }
                cur += text[i++];
            }
            cur += '"';
        } else if (ch === ',') {
            parts.push(cur);
            cur = '';
        } else {
            cur += ch;
        }
    }
    if (cur.trim()) { parts.push(cur); }
    return parts;
}

export function unescapeXsString(s: string): string {
    return s.replace(/\\(["\\])/g, '$1');
}

export function parseUserFunctions(text: string): UserFunction[] {
    const masked = maskComments(text);
    const lineStarts: number[] = [0];
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\n') { lineStarts.push(i + 1); }
    }
    const lineOf = (offset: number): number => {
        let lo = 0, hi = lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (lineStarts[mid] <= offset) { lo = mid; } else { hi = mid - 1; }
        }
        return lo;
    };

    const result: UserFunction[] = [];
    const headerRe = /(^|[\s;{}])function\s+([^(){};"]*)\(/g;
    let m: RegExpExecArray | null;
    while ((m = headerRe.exec(masked)) !== null) {
        const headerText = m[2].trim();
        if (!headerText) { continue; }

        const words = headerText.split(/\s+/);
        const name = words[words.length - 1];
        const returnTypes = words.slice(0, -1).join('').split('|').map(s => s.trim()).filter(Boolean);

        const openParen = m.index + m[0].length - 1;
        const closeParen = findClose(masked, openParen, '(', ')');
        if (closeParen < 0) { continue; }

        const params: UserParam[] = [];
        for (const raw of splitParams(text.substring(openParen + 1, closeParen))) {
            const pm = /^\s*([^$"]*?)\s*(\$[A-Za-z_][\w.]*)\s*("(?:[^"\\]|\\.)*")?\s*$/s.exec(raw);
            if (!pm) { continue; }
            params.push({
                types: pm[1].split('|').map(s => s.trim()).filter(Boolean),
                name: pm[2],
                description: pm[3] ? unescapeXsString(pm[3].slice(1, -1)) : '',
            });
        }

        // Body: the next '{' after the ')' (same or following lines), brace matched
        let endLine = lineOf(closeParen);
        const after = masked.substring(closeParen + 1);
        const bm = /^\s*\{/.exec(after);
        if (bm) {
            const openBrace = closeParen + 1 + bm[0].length - 1;
            const closeBrace = findClose(masked, openBrace, '{', '}');
            endLine = lineOf(closeBrace >= 0 ? closeBrace : masked.length - 1);
        }

        result.push({ name, line: lineOf(m.index + m[1].length), endLine, returnTypes, params });
    }
    return result;
}

/** The innermost function whose header or body contains the line. */
export function findEnclosingFunction(fns: UserFunction[], line: number): UserFunction | undefined {
    let best: UserFunction | undefined;
    for (const f of fns) {
        if (line >= f.line && line <= f.endLine) {
            if (!best || (f.endLine - f.line) < (best.endLine - best.line)) { best = f; }
        }
    }
    return best;
}

export function formatParam(p: UserParam): string {
    return `${p.types.length ? p.types.join('|') + ' ' : ''}${p.name}`;
}
