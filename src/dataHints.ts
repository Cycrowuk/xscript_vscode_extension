/**
 * dataHints.ts — #datahint support
 *
 * `#datahint "key" Type [value]` tells the compiler what data::get("key") returns.
 * This module indexes the hints (and the keys used with data::get / data::set /
 * getGlobalData / setGlobalData) of all .xs files in the workspace so the editor can:
 *   - complete the key inside  data::get("|")  and the other key functions
 *   - show the hinted type / value when hovering a key string
 */

import * as vscode from 'vscode';

export interface DataKeyInfo {
    key:     string;
    /** Hinted type(s), e.g. "Integer" or "Integer|String"; empty if the key is only used */
    types:   string;
    /** Hinted value (a text page id, for example), or '' */
    value:   string;
    /** True when a #datahint exists for the key */
    hinted:  boolean;
    /** Number of data::get / data::set uses found in the workspace */
    uses:    number;
    /** Where the #datahint is */
    file?:   string;
    line?:   number;
}

const TYPE_WORD = '[A-Za-z_][A-Za-z0-9_]*(?: [A-Za-z_][A-Za-z0-9_]*)*';  // "Integer", "Station Serial"
const HINT_RE = new RegExp(
    '^\\s*#datahint\\s+"([^"]*)"\\s+(' + TYPE_WORD + '(?:\\|' + TYPE_WORD + ')*)(?:\\s+(\\d+|"[^"]*"))?\\s*(?://.*)?$'
);
const USE_RE  = /(?:\bdata\s*::\s*(?:get|set)|\b(?:get|set)GlobalData)\s*\(\s*"([^"]+)"/g;

/** Matches the start of a key argument: the text before the cursor ends inside the string */
const KEY_CONTEXT_RE = /(?:\bdata\s*::\s*(?:get|set)|\b(?:get|set)GlobalData)\s*\(\s*"([^"]*)$/;

export class DataHintIndex {
    private perFile = new Map<string, { hints: DataKeyInfo[]; used: string[] }>();
    private pending: Promise<void> | null = null;

    constructor(context: vscode.ExtensionContext) {
        const watcher = vscode.workspace.createFileSystemWatcher('**/*.xs');
        const refresh = (uri: vscode.Uri) => { void this.scanFile(uri); };
        context.subscriptions.push(
            watcher,
            watcher.onDidChange(refresh),
            watcher.onDidCreate(refresh),
            watcher.onDidDelete((uri: vscode.Uri) => { this.perFile.delete(uri.fsPath); }),
            vscode.workspace.onDidChangeTextDocument((e: vscode.TextDocumentChangeEvent) => {
                if (e.document.fileName.endsWith('.xs')) { this.scanText(e.document.fileName, e.document.getText()); }
            })
        );
        this.pending = this.scanAll();
    }

    /** Wait until the first scan of the workspace is done */
    async ready(): Promise<void> { if (this.pending) { await this.pending; } }

    async scanAll(): Promise<void> {
        const files = await vscode.workspace.findFiles('**/*.xs', '**/node_modules/**');
        await Promise.all(files.map(f => this.scanFile(f)));
    }

    private async scanFile(uri: vscode.Uri): Promise<void> {
        try {
            // open documents are scanned from the editor buffer (see onDidChangeTextDocument)
            const open = vscode.workspace.textDocuments.find((d: vscode.TextDocument) => d.uri.fsPath === uri.fsPath);
            const text = open ? open.getText() : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('latin1');
            this.scanText(uri.fsPath, text);
        } catch { /* unreadable file — ignore */ }
    }

    private scanText(file: string, text: string): void {
        const hints: DataKeyInfo[] = [];
        const used: string[] = [];
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const hm = HINT_RE.exec(line);
            if (hm) {
                hints.push({
                    key: hm[1], types: hm[2].trim(), value: (hm[3] ?? '').replace(/^"|"$/g, ''),
                    hinted: true, uses: 0, file, line: i,
                });
                continue;
            }
            if (/^\s*\/\//.test(line)) { continue; }
            const re = new RegExp(USE_RE.source, 'g');
            let um: RegExpExecArray | null;
            while ((um = re.exec(line)) !== null) { used.push(um[1]); }
        }
        this.perFile.set(file, { hints, used });
    }

    /** All known keys: hinted ones plus the ones only used in code */
    keys(): DataKeyInfo[] {
        const map = new Map<string, DataKeyInfo>();
        for (const f of this.perFile.values()) {
            for (const h of f.hints) {
                const prev = map.get(h.key);
                if (!prev || !prev.hinted) { map.set(h.key, { ...h, uses: prev?.uses ?? 0 }); }
            }
        }
        for (const f of this.perFile.values()) {
            for (const k of f.used) {
                const e = map.get(k);
                if (e) { e.uses++; }
                else { map.set(k, { key: k, types: '', value: '', hinted: false, uses: 1 }); }
            }
        }
        return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
    }

    find(key: string): DataKeyInfo | undefined {
        return this.keys().find(k => k.key === key);
    }
}

function describe(info: DataKeyInfo): string {
    if (!info.hinted) { return 'no #datahint'; }
    return info.types + (info.value ? ` = ${info.value}` : '');
}

// ── Completion: keys inside data::get("…") ───────────────────────────────────

export class DataKeyCompletionProvider implements vscode.CompletionItemProvider {
    constructor(private index: DataHintIndex) {}

    async provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.CompletionItem[] | null> {
        const prefix = document.lineAt(position.line).text.slice(0, position.character);
        const m = KEY_CONTEXT_RE.exec(prefix);
        if (!m) { return null; }

        await this.index.ready();
        const typed = m[1];
        const range = new vscode.Range(position.line, position.character - typed.length, position.line, position.character);

        return this.index.keys().map(info => {
            const item = new vscode.CompletionItem(info.key, vscode.CompletionItemKind.Value);
            item.detail = describe(info);
            const md = new vscode.MarkdownString();
            if (info.hinted) {
                md.appendMarkdown(`\`#datahint "${info.key}" ${info.types}${info.value ? ' ' + info.value : ''}\``);
            } else {
                md.appendMarkdown(`Key used ${info.uses}× in the workspace, but has no \`#datahint\` yet.`);
            }
            item.documentation = md;
            item.range      = range;
            item.filterText = info.key;
            item.sortText   = (info.hinted ? '0' : '1') + info.key.toLowerCase();
            return item;
        });
    }
}

// ── Hover: a key string shows its hint ───────────────────────────────────────

export class DataKeyHoverProvider implements vscode.HoverProvider {
    constructor(private index: DataHintIndex) {}

    async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | null> {
        const line = document.lineAt(position.line).text;

        // the key in a data::get("key") style call, or in a #datahint line
        const re = new RegExp(`${USE_RE.source}|^\\s*#datahint\\s+"([^"]*)"`, 'g');
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
            const key = m[1] ?? m[2];
            const start = line.indexOf('"' + key + '"', m.index);
            if (start < 0) { continue; }
            if (position.character < start || position.character > start + key.length + 2) { continue; }

            await this.index.ready();
            const info = this.index.find(key);
            if (!info) { return null; }
            const md = new vscode.MarkdownString();
            md.appendMarkdown(`**data key** \`${key}\`\n\n`);
            if (info.hinted) {
                md.appendMarkdown(`Type: \`${info.types}\``);
                if (info.value) { md.appendMarkdown(`  \nValue: \`${info.value}\``); }
            } else {
                md.appendMarkdown('No `#datahint` for this key — add one (for example in a library given with `--include`) so the compiler can check what is done with the result.');
            }
            return new vscode.Hover(md);
        }
        return null;
    }
}
