/**
 * studioDiagnostics.ts
 *
 * Shows the errors and warnings that XScript Studio found when it compiled the project.
 *
 * XScript Studio writes them to  <workspace>/.vscode/xscript-diagnostics.json  after every compile:
 *
 *   {
 *     "version": 1,
 *     "generator": "XScript Studio",
 *     "generated": "2026-12-26T23:23:30Z",
 *     "diagnostics": [
 *       { "file": "C:/mod/scripts/plugin.a.xs", "severity": "error" | "warning" | "info",
 *         "line": 2, "column": 14, "code": 59, "message": "Unknown Constant 'Integer'", "origin": "C:/mod/scripts/plugin.a.xs" }
 *     ]
 *   }
 *
 * line / column are 1-based. The file is watched, so the squiggles and the Problems panel follow every compile in
 * Studio. A file's Studio diagnostics are dropped as soon as it is edited (they would point at the old lines) or
 * compiled from VS Code (which reports its own).
 */

import * as vscode from 'vscode';
import * as path   from 'path';
import * as fs     from 'fs';

const FILE_REL = path.join('.vscode', 'xscript-diagnostics.json');

interface StudioDiagnostic {
    file:     string;
    severity: string;
    line:     number;
    column?:  number;
    code?:    number;
    message:  string;
}

export class StudioDiagnostics {
    private collection: vscode.DiagnosticCollection;
    private watchers:   vscode.FileSystemWatcher[] = [];
    /** workspace-folder path -> files that currently carry Studio diagnostics */
    private shown = new Map<string, Set<string>>();

    constructor(context: vscode.ExtensionContext) {
        this.collection = vscode.languages.createDiagnosticCollection('xscript-studio');
        context.subscriptions.push(this.collection);

        this.watch();
        context.subscriptions.push(
            vscode.workspace.onDidChangeWorkspaceFolders(() => { this.watch(); this.reload(); }),
            vscode.workspace.onDidChangeConfiguration((e: vscode.ConfigurationChangeEvent) => {
                if (e.affectsConfiguration('xscript.studio.showDiagnostics')) { this.reload(); }
            }),
            // the squiggles of Studio's compile point at the old text: drop them when the file is edited
            vscode.workspace.onDidChangeTextDocument((e: vscode.TextDocumentChangeEvent) => {
                if (e.contentChanges.length > 0) { this.clearFile(e.document.uri.fsPath); }
            }),
            { dispose: () => this.disposeWatchers() }
        );
        this.reload();
    }

    /** Drop the Studio diagnostics of one file (VS Code compiled it, or it was edited). */
    clearFile(filePath: string): void {
        const uri = vscode.Uri.file(filePath);
        if (this.collection.has(uri)) { this.collection.delete(uri); }
    }

    /** Read the diagnostics file of every workspace folder again. */
    reload(): void {
        this.collection.clear();
        this.shown.clear();
        const enabled = vscode.workspace.getConfiguration('xscript').get<boolean>('studio.showDiagnostics', true);
        if (!enabled) { return; }
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            this.loadFolder(folder.uri.fsPath);
        }
    }

    private watch(): void {
        this.disposeWatchers();
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, '.vscode/xscript-diagnostics.json'));
            const again = () => this.reload();
            w.onDidChange(again);
            w.onDidCreate(again);
            w.onDidDelete(again);
            this.watchers.push(w);
        }
    }

    private disposeWatchers(): void {
        for (const w of this.watchers) { w.dispose(); }
        this.watchers = [];
    }

    private loadFolder(root: string): void {
        const file = path.join(root, FILE_REL);
        let data: { diagnostics?: StudioDiagnostic[] };
        try {
            if (!fs.existsSync(file)) { return; }
            data = JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch {
            return;   // being written, or not valid: the next change event reads it again
        }

        const byFile = new Map<string, vscode.Diagnostic[]>();
        for (const d of data.diagnostics ?? []) {
            if (!d || !d.file || typeof d.message !== 'string') { continue; }
            const filePath = path.isAbsolute(d.file) ? d.file : path.resolve(root, d.file);
            const line = Math.max(0, (d.line ?? 1) - 1);
            const col  = Math.max(0, (d.column ?? 1) - 1);
            const severity =
                d.severity === 'warning' ? vscode.DiagnosticSeverity.Warning :
                d.severity === 'info'    ? vscode.DiagnosticSeverity.Information :
                                           vscode.DiagnosticSeverity.Error;
            // same range convention as the compiler's own diagnostics
            const diag = new vscode.Diagnostic(new vscode.Range(line, col, line, col + 120), d.message, severity);
            diag.source = 'xscript (Studio)';
            if (d.code && d.code > 0) { diag.code = d.code; }
            if (!byFile.has(filePath)) { byFile.set(filePath, []); }
            byFile.get(filePath)!.push(diag);
        }

        const files = new Set<string>();
        for (const [filePath, diags] of byFile) {
            this.collection.set(vscode.Uri.file(filePath), diags);
            files.add(filePath);
        }
        this.shown.set(root, files);
    }

    dispose(): void {
        this.disposeWatchers();
        this.collection.dispose();
    }
}
