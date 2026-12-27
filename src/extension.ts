import * as vscode from 'vscode';
import * as path   from 'path';
import * as fs     from 'fs';
import { parseXml, XDatabase }                    from './xmlParser';
import { parseBinaryDatabase }                    from './binaryParser';
import { XScriptCompiler, loadCompilerConfig }    from './compiler';
import { XScriptTaskProvider }                    from './taskProvider';
import {
    XScriptCompletionProvider,
    XScriptSignatureHelpProvider,
    XScriptHoverProvider,
} from './providers';
import { XScriptDiagnosticsProvider } from './diagnostics';
import { StudioDiagnostics } from './studioDiagnostics';
import { DataHintIndex, DataKeyCompletionProvider, DataKeyHoverProvider } from './dataHints';

// ── Globals ────────────────────────────────────────────────────────────────────

let db: XDatabase | null = null;
let statusBarItem: vscode.StatusBarItem;
let compiler: XScriptCompiler | null = null;

/** The language providers; created once a definition file has loaded, then handed each reloaded database */
interface Providers {
    completion: XScriptCompletionProvider;
    signature:  XScriptSignatureHelpProvider;
    hover:      XScriptHoverProvider;
    diagnostics: XScriptDiagnosticsProvider;
}
let providers: Providers | null = null;

// ── Database loader ────────────────────────────────────────────────────────────

interface ResolvedFile { filePath: string; isBinary: boolean; }

function resolveDataFile(context: vscode.ExtensionContext): ResolvedFile | null {
    const config = vscode.workspace.getConfiguration('xscript');

    // 1. Explicit settings take priority
    const datPath: string = config.get('dataPath') ?? '';
    if (datPath && fs.existsSync(datPath)) { return { filePath: datPath, isBinary: true }; }

    const xmlPath: string = config.get('xmlPath') ?? '';
    if (xmlPath && fs.existsSync(xmlPath)) { return { filePath: xmlPath, isBinary: false }; }

    // 2. Probe workspace folders — x3fl.dat, then default_data.dat, then x3fl.xml
    const DAT_NAMES  = ['x3fl.dat', 'default_data.dat'];
    const XML_NAMES  = ['x3fl.xml'];
    const folders    = vscode.workspace.workspaceFolders ?? [];

    for (const name of DAT_NAMES) {
        for (const folder of folders) {
            const p = path.join(folder.uri.fsPath, name);
            if (fs.existsSync(p)) { return { filePath: p, isBinary: true }; }
        }
    }
    for (const name of XML_NAMES) {
        for (const folder of folders) {
            const p = path.join(folder.uri.fsPath, name);
            if (fs.existsSync(p)) { return { filePath: p, isBinary: false }; }
        }
    }

    // 3. Bundled fallback inside the extension install directory
    for (const name of DAT_NAMES) {
        const p = path.join(context.extensionPath, name);
        if (fs.existsSync(p)) { return { filePath: p, isBinary: true }; }
    }
    for (const name of XML_NAMES) {
        const p = path.join(context.extensionPath, name);
        if (fs.existsSync(p)) { return { filePath: p, isBinary: false }; }
    }

    return null;
}

async function loadDatabase(context: vscode.ExtensionContext): Promise<XDatabase | null> {
    const resolved = resolveDataFile(context);
    if (!resolved) {
        vscode.window.showWarningMessage(
            'XScript: Could not find a definition file. ' +
            'Place x3fl.dat, default_data.dat, or x3fl.xml in your workspace root, ' +
            'or set "xscript.dataPath" / "xscript.xmlPath" in settings.'
        );
        return null;
    }

    const { filePath, isBinary } = resolved;
    const fileType = isBinary ? 'binary .dat' : 'XML';

    try {
        statusBarItem.text = '$(loading~spin) XScript: Loading…';
        statusBarItem.show();

        const loaded = isBinary ? parseBinaryDatabase(filePath) : parseXml(filePath);
        const fnCount = loaded.functions.size.toLocaleString();

        statusBarItem.text = `$(check) XScript: ${fnCount} functions loaded`;
        setTimeout(() => {
            statusBarItem.text    = '$(symbol-misc) XScript';
            statusBarItem.tooltip = `Loaded ${fnCount} functions from ${fileType}:\n${filePath}`;
        }, 3000);

        return loaded;
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(
            `XScript: Failed to parse ${fileType} (${path.basename(filePath)}) — ${msg}`
        );
        statusBarItem.text = '$(error) XScript: Parse error';
        return null;
    }
}

// ── Workspace root helper ──────────────────────────────────────────────────────

function workspaceRoot(): string {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
}

// ── Auto-create .vscode/tasks.json ────────────────────────────────────────────
//
// Ctrl+Shift+B (Run Build Task) requires a tasks.json entry to be the default
// build task. A TaskProvider alone only populates Terminal → Run Task.
// We write a minimal tasks.json on first activation if one doesn't exist.

function ensureTasksJson(root: string): void {
    if (!root) { return; }

    const vscodeDir  = path.join(root, '.vscode');
    const tasksFile  = path.join(vscodeDir, 'tasks.json');

    if (fs.existsSync(tasksFile)) { return; }  // already exists — don't touch it

    if (!fs.existsSync(vscodeDir)) {
        fs.mkdirSync(vscodeDir, { recursive: true });
    }

    const tasksJson = {
        version: '2.0.0',
        tasks: [
            {
                type:   'xscript',
                action: 'compile',
                label:  'XScript: Compile Current File',
                group: { kind: 'build', isDefault: true },
                presentation: {
                    reveal:           'always',
                    panel:            'shared',
                    showReuseMessage: false,
                    clear:            true,
                },
            },
            {
                type:   'xscript',
                action: 'compileAll',
                label:  'XScript: Compile All Files',
                group:  'build',
                presentation: {
                    reveal: 'always',
                    panel:  'shared',
                    clear:  true,
                },
            },
        ],
    };

    try {
        fs.writeFileSync(tasksFile, JSON.stringify(tasksJson, null, 4));
        console.log('[XScript] Created .vscode/tasks.json');
    } catch (err) {
        // Non-fatal — user can create tasks.json manually
        console.warn('[XScript] Could not create .vscode/tasks.json:', err);
    }
}

// ── Activate ───────────────────────────────────────────────────────────────────

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    console.log('[XScript] Extension activating…');

    // Status bar — click to reload database
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'xscript.reloadDatabase';
    statusBarItem.text    = '$(loading~spin) XScript';
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);

    // Load definition database. Without one the compile commands still work; only IntelliSense is off.
    db = await loadDatabase(context);

    // Compiler instance
    compiler = new XScriptCompiler(context);

    // Errors and warnings from XScript Studio's compile (.vscode/xscript-diagnostics.json)
    const studioDiagnostics = new StudioDiagnostics(context);
    compiler.onBeforeCompile = (file: string) => studioDiagnostics.clearFile(file);

    // Task provider — makes XScript tasks appear in Terminal → Run Task
    const root = workspaceRoot();
    context.subscriptions.push(
        vscode.tasks.registerTaskProvider(
            XScriptTaskProvider.type,
            new XScriptTaskProvider(root, compiler)
        )
    );

    // Auto-create .vscode/tasks.json if it doesn't exist.
    // Ctrl+Shift+B (Run Build Task) only picks up tasks defined in tasks.json —
    // a TaskProvider alone is not enough to become the default build task.
    ensureTasksJson(root);

    // ── Language providers ──────────────────────────────────────────────────

    const selector: vscode.DocumentSelector = [
        { language: 'xscript' },
        { language: 'javascript', pattern: '**/*.xs' },
    ];

    // Keys of data::get("…"): from the #datahint lines and the data::get/set calls of the workspace.
    // Works without a definition file.
    const dataHints = new DataHintIndex(context);
    context.subscriptions.push(
        vscode.languages.registerCompletionItemProvider(selector, new DataKeyCompletionProvider(dataHints), '"'),
        vscode.languages.registerHoverProvider(selector, new DataKeyHoverProvider(dataHints))
    );

    // Creates the providers on the first successful load, hands the new database to them after a reload
    const applyDatabase = (): void => {
        if (!db) { return; }
        if (providers) {
            providers.completion.setDatabase(db);
            providers.signature.setDatabase(db);
            providers.hover.setDatabase(db);
            providers.diagnostics.setDatabase(db);
            return;
        }

        providers = {
            completion:  new XScriptCompletionProvider(db),
            signature:   new XScriptSignatureHelpProvider(db),
            hover:       new XScriptHoverProvider(db),
            diagnostics: new XScriptDiagnosticsProvider(db, context),
        };

        // Completion — trigger on '>' (second char of '->') and ':' (second colon of ::).
        // Do NOT trigger on '.' — that char appears inside $my.variable names.
        context.subscriptions.push(
            vscode.languages.registerCompletionItemProvider(selector, providers.completion, '>', ':'),
            vscode.languages.registerSignatureHelpProvider(selector, providers.signature, '(', ','),
            vscode.languages.registerHoverProvider(selector, providers.hover)
        );

        // Static diagnostics (arg-count checking)
        const staticDiag = providers.diagnostics;
        const runStatic  = (doc: vscode.TextDocument) => {
            if (doc.languageId === 'xscript' ||
                (doc.languageId === 'javascript' && doc.fileName.endsWith('.xs'))) {
                staticDiag.update(doc);
            }
        };
        context.subscriptions.push(
            vscode.workspace.onDidOpenTextDocument(runStatic),
            vscode.workspace.onDidChangeTextDocument((e: vscode.TextDocumentChangeEvent) => runStatic(e.document)),
            vscode.workspace.onDidSaveTextDocument(runStatic),
            vscode.workspace.onDidCloseTextDocument((d: vscode.TextDocument) => staticDiag.clear(d))
        );
        for (const doc of vscode.workspace.textDocuments) { runStatic(doc); }
    };

    /** Load the definition file again and give it to the providers */
    const reloadDatabase = async (): Promise<XDatabase | null> => {
        db = await loadDatabase(context);
        applyDatabase();
        return db;
    };
    applyDatabase();

    // ── Compile-on-save ─────────────────────────────────────────────────────

    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument(async (doc: vscode.TextDocument) => {
            if (!compiler) { return; }
            const isXScript = doc.languageId === 'xscript' ||
                              doc.fileName.endsWith('.xs') ||
                              doc.fileName.endsWith('.xscript');
            if (!isXScript) { return; }

            const cfg = loadCompilerConfig(workspaceRoot());
            if (cfg.onSave) {
                await compiler.compileFile(doc.fileName, cfg);
            }
        })
    );

    // ── Commands ────────────────────────────────────────────────────────────

    // Compile current file  (Ctrl+Shift+B default build)
    context.subscriptions.push(
        vscode.commands.registerCommand('xscript.compile', async () => {
            if (!compiler) { return; }
            await compiler.compileActive(loadCompilerConfig(workspaceRoot()));
        })
    );

    // Compile all .xs files in workspace
    context.subscriptions.push(
        vscode.commands.registerCommand('xscript.compileAll', async () => {
            if (!compiler) { return; }
            await compiler.compileAll(loadCompilerConfig(workspaceRoot()));
        })
    );

    // Add compile-time define interactively
    context.subscriptions.push(
        vscode.commands.registerCommand('xscript.addDefine', async () => {
            const name = await vscode.window.showInputBox({
                prompt:      'Enter a symbol name to define (e.g. DEBUG)',
                placeHolder: 'SYMBOL_NAME',
                validateInput: (v: string) => {
                    if (!v.trim()) { return 'Symbol name cannot be empty.'; }
                    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.trim())) {
                        return 'Must be a valid identifier (letters, digits, underscores; not starting with a digit).';
                    }
                    return undefined;
                },
            });
            if (!name) { return; }

            const cfg      = vscode.workspace.getConfiguration('xscript.compiler');
            const existing: string[] = cfg.get('defines') ?? [];
            const trimmed  = name.trim();
            if (existing.includes(trimmed)) {
                vscode.window.showInformationMessage(`XScript: "${trimmed}" is already defined.`);
                return;
            }
            await cfg.update('defines', [...existing, trimmed], vscode.ConfigurationTarget.Workspace);
            vscode.window.showInformationMessage(`XScript: Added define "${trimmed}".`);
        })
    );

    // Reload definition database
    context.subscriptions.push(
        vscode.commands.registerCommand('xscript.reloadDatabase', async () => {
            const loaded = await reloadDatabase();
            if (loaded) {
                vscode.window.showInformationMessage(
                    `XScript: Reloaded — ${loaded.functions.size.toLocaleString()} functions, ` +
                    `${loaded.categories.length} categories.`
                );
            }
        })
    );

    // Show function stats
    context.subscriptions.push(
        vscode.commands.registerCommand('xscript.showFunctionCount', () => {
            if (!db) { vscode.window.showWarningMessage('XScript: Database not loaded.'); return; }
            vscode.window.showInformationMessage(
                `XScript: ${db.globalFunctions.length.toLocaleString()} global functions, ` +
                `${db.shipFunctions.length.toLocaleString()} ship, ` +
                `${db.stationFunctions.length.toLocaleString()} station, ` +
                `${db.sectorFunctions.length.toLocaleString()} sector, ` +
                `${db.properties.length.toLocaleString()} properties.`
            );
        })
    );

    // ── File watchers ───────────────────────────────────────────────────────

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(async (e: vscode.ConfigurationChangeEvent) => {
            if (e.affectsConfiguration('xscript.xmlPath') ||
                e.affectsConfiguration('xscript.dataPath')) {
                await reloadDatabase();
            }
        })
    );

    const datWatcher = vscode.workspace.createFileSystemWatcher('**/{x3fl,default_data}.dat');
    const xmlWatcher = vscode.workspace.createFileSystemWatcher('**/x3fl.xml');
    const reload     = async () => {
        if (await reloadDatabase()) {
            vscode.window.showInformationMessage('XScript: Definition file changed — reloaded.');
        }
    };
    context.subscriptions.push(
        datWatcher, xmlWatcher,
        datWatcher.onDidChange(reload), datWatcher.onDidCreate(reload),
        xmlWatcher.onDidChange(reload),
    );

    console.log(`[XScript] Activated. ${db ? db.functions.size : 0} functions loaded.`);
}

// ── Deactivate ─────────────────────────────────────────────────────────────────

export function deactivate(): void {
    compiler?.dispose();
    console.log('[XScript] Deactivated.');
}
