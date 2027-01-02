# XScript — X3 Farnham's Legacy VS Code Extension

Full IntelliSense, syntax highlighting, and diagnostics for XScript — the scripting language for X3 Farnham's Legacy.

---

## What's New in v2.4.1

- Reads the newest .dat files: functions with a list of true types and arguments that accept several types (the "offset is out of range" error), and the localised compiler texts (data format 5).

## What's New in v2.3.0

Companion release for XScript Studio:

- **Script descriptions** — the `#DESCRIPTION` of each script (data format SCRIPTS v3/v4, including whether it came from an `.xs` file) is read from the data file and shown in the script-name completions and the signature help of `call()`-style commands
- **Studio diagnostics** — when you compile a project in XScript Studio, its errors and warnings appear in VS Code as squiggles and in the Problems panel, exactly like a compile from VS Code. Studio writes them to `.vscode/xscript-diagnostics.json` in the project folder; the extension watches that file. A file's Studio diagnostics are cleared when you edit it (they would point at the old lines) or compile it from VS Code. Turn it off with `xscript.studio.showDiagnostics`. Studio also writes `xscript.dataPath`, `xscript.compiler.dataFile`, `outputDir`, `defines`, `includes`, `includeDirs`, `errorWarnings` and `ignoreWarnings` to the workspace settings when it opens the project in VS Code

---

## What's New in v2.2.0

Companion release for XScript Compiler v1.2.0:

- **Data file format 4** — the binary `.dat` reader now follows the compiler's current format: command categories (`CATEGORY` / `CATMAP`), the game text prefix, version 2 `SCRIPTS` entries (alternative argument types) and version 2 `CUSTOM` data (namespaces and aliases for custom constants, usable as `Namespace::Member`). A `.dat` from an older compiler is refused with a message to rebuild it with `--builddata`; the compile commands keep working even when no definition file could be loaded
- **Command categories** — hover and completion docs show where a command sits in the in-game script editor menu (for example *General Commands > Flow Control*); the XML definition file's `<Categories>` and `categories="…"` are read as well
- **`--include` libraries** — new setting `xscript.compiler.includes` passes `--include <file>` for each entry, so shared files (such as a `#datahint` library) are included in every script without an `#include` line. The included files are skipped by *Compile All*; `xscript.compiler.excludeFromCompileAll` skips more
- **Text export** — new setting `xscript.compiler.textFile` passes `--text <file>`: the default texts of `T()` and `#text` are written to the game text file when you compile (page 9620 becomes page 399620 for X3FL)
- **`xscript.compiler.multiType`** — passes `--multitype first|value`
- **Data key completion** — inside `data::get("…")`, `data::set("…")`, `getGlobalData("…")` and `setGlobalData("…")` the keys from all `#datahint` lines of the workspace (and the keys already used in code) are offered; hovering a key shows its hinted type and value
- **Syntax highlighting** for `switch` / `case` / `default`, `forTable`, `#datahint`, `#text` and `#pragma warning`
- **Snippets** — `switch`, `case`, `forTable`, `foreach`, inline array / table, `T()`, `#text`, `#datahint`, `#pragma`, `#include`, `#ifdef`, `main`, `function`, `sub`
- **Error messages without a file** (for example an `--include` file that cannot be opened) are shown on the script being compiled
- **Argument counting** in the static diagnostics no longer counts commas inside strings, `{ }` inline arrays or `[ ]` inline tables
- **Reloading** now updates the running IntelliSense, and `default_data.dat` is watched as well as `x3fl.dat`

---

## What's New in v2.1.0

- **`race::` namespace** — `race::Argon` and the other race constants are recognised in both the `.dat` and XML data loaders (mirroring the compiler), and highlighted in the editor; a data-defined `race` namespace still takes priority
- Packaged as `xscript-x3fl-2.1.0.vsix`

---

## What's New in v2.0.0

Companion release for XScript Compiler v1.0:

- **Namespace-qualified object method calls** — `$obj->namespace::method(args)` is now fully supported; completions and signature help work correctly for namespaced methods on objects (e.g. `$flying.ware->player::setLFLTarget(TRUE, 200000)`)
- **Binary `.dat` parser fix** — macro strings were being read as UTF-16LE when they are written as narrow latin-1; fixed for all macro names, argument names, and routine text so the parser no longer crashes on `.dat` files that include macro definitions
- **Script definition completions** — `scriptCheck` arguments now surface registered script names from the SCRIPTS section of the `.dat`, populated by `--scan_scripts` during `--builddata`
- **Extension version aligned to compiler** — versioned as 2.0.0 to match the XScript Compiler 1.0 release

---

## What's New in v1.5.0

Compiler v0.9 language features are now fully supported in the editor:

- **`foreach` macro** — `foreach($value, $array) { ... }` has autocomplete, snippet, hover docs, and signature help
- **`scriptCheck` arguments** — functions with a `scriptCheck` argument offer script-name completions at that position
- **`allowNullObject` / `call()` bare invocation** — recognised in function argument metadata for signature help and hover
- **`xscript.addDefine` command** — Command Palette shortcut to interactively add a compile-time `#define` symbol to your workspace settings without editing `settings.json`
- **Binary `.dat` database** — `binaryParser.ts` added; the extension now loads the compact binary `.dat` format produced by `--builddata`, which is significantly faster than the XML fallback

---

## What's New in v1.4.0

Compiler v0.8 language features are now fully supported in the editor:

- **`function main()` wrapper** — `function` and `sub`/`endsub`/`void` are now first-class keywords with dedicated syntax highlighting and snippet completions
- **Function definition highlighting** — `function DATATYPE_NULL main(VARSECTOR $sector)` highlights the `function` keyword, return type, and function name as distinct tokens
- **Sub definition highlighting** — `sub myHelper()` highlights `sub` and the sub name separately
- **New keyword snippets** — `function main`, `function`, `sub`, `if`, `if else`, `while` appear in autocomplete as structural snippet templates
- **`endsub` keyword** — highlighted as a control keyword; `endsub;` inside a sub block is recognised as an early-exit statement

## What's New in v1.3.0

- **Namespace support** — `Utils::random(...)` style calls: autocomplete, hover, and signature help for namespaced functions and constants (e.g. `RaceFlag::NPC`, `race::Argon`, `TC::Small`, `Role::Fighter`)

Parameter descriptions: `function main(Integer $id "The id")` shows on hover and in signature help.

Custom entries set their namespace in the data file: `namespace="..."` on the `<CustomEntry>` and an optional `namespaceAlias="..."` on each `<Entry>`. An entry is then reachable as its code, `ns::code`, or `ns::alias`, e.g. `<CustomEntry name="TC" namespace="Class"><Entry code="TC.Small" namespaceAlias="S"/>` gives `Class::S`.
- **Function macros** — `foreach($value, $array) { ... }` and other compiler macros now get autocomplete snippets, hover docs, and signature help
- **`#datatype` directive highlighting** — `#datatype $var DATATYPE_SHIP|DATATYPE_STATION` now highlighted correctly
- **Multi-line `#define`** — `#define` directives using trailing `\` continuation are now highlighted across all lines
- **Function overloads/aliases** — functions with multiple signatures (e.g. `random(max)` / `random(min, max)`) are resolved correctly in autocomplete and signature help

## What's New in v1.2.0

- **Preprocessor syntax highlighting** — `#ifdef`, `#ifndef`, `#elseif`, `#else`, `#endif`, `#define`, `#undef`, `#include`, `#DESCRIPTION`, `#VERSION`, `#COMMAND` all highlighted correctly
- **Compile flags** — `xscript.compiler.errorWarnings` (`--error:<warning>`: the warning stops the compile) and `xscript.compiler.ignoreWarnings` (`--ignoreWarning:<warning>`: it is not reported) take a warning's number, its name (e.g. `UnusedVariable`) or `all`; `xscript.compiler.includeDirs` is `--includedir`, and `xscript.compiler.extraArgs` adds any other argument as it is. A warning that is made an error shows as an error in the Problems panel
- **Compile-time defines** — Set `xscript.compiler.defines` to pre-define symbols for `#ifdef` use (e.g. `["DEBUG", "PLATFORM_PC"]`)
- **#include support** — Include files are resolved relative to the current file


## Features

| Feature | Description |
|---------|-------------|
| **Syntax highlighting** | Keywords, variables (`$var`), method calls (`$obj->method`), constants, strings, comments |
| **Autocomplete** | All 2,482 functions with argument snippets and tab stops |
| **Method completions** | Typing `$ship->` shows only ship methods; `$station->` shows station methods |
| **Signature help** | Full parameter names and descriptions as you type inside `(` |
| **Hover docs** | Hover any function name to see description, parameters, return type, and example |
| **Diagnostics** | Warns on obvious argument count mismatches |
| **Auto-reload** | Automatically reloads when `x3fl.dat` / `default_data.dat` / `x3fl.xml` changes in your workspace |
| **Command categories** | Hover and completion docs show the in-game menu category of a command |
| **Data keys** | `data::get("…")` key completion and hover from the workspace's `#datahint` lines |
| **Snippets** | `switch`, `forTable`, `foreach`, inline arrays and tables, `T()`, `#text`, `#datahint`, … |

---

## Installation

### From VSIX (manual install)

1. Download or build `xscript-x3fl-2.1.0.vsix`
2. In VS Code: `Extensions` → `…` → `Install from VSIX…`
3. Select the `.vsix` file

### Building from source

```bash
npm install
npm run compile
npx vsce package
# produces xscript-x3fl-1.0.0.vsix
```

---

## Setup

### 1 — Place your definition file in your workspace

The extension supports two definition file formats:

| File | Source | Contents |
|------|--------|---------|
| `x3fl.dat` | Compiled by XScript compiler | Functions + ware types + object commands + races + custom types — **recommended** |
| `x3fl.xml` | Edited manually | Functions and properties only — fallback |

Copy either `x3fl.dat` or `x3fl.xml` into the root of your script project folder. **If both are present, `.dat` takes priority.**

Alternatively, set paths explicitly in VS Code settings:

```json
"xscript.dataPath": "C:/path/to/x3fl.dat",
"xscript.xmlPath":  "C:/path/to/x3fl.xml"
```

### 2 — Open your script folder

`File → Open Folder` — open the folder containing your `.xs` files.

### 3 — That's it

`.xs` files are automatically recognised as XScript. IntelliSense activates immediately.

---

## File format priority

```
1. xscript.dataPath setting  →  explicit .dat path
2. xscript.xmlPath setting   →  explicit .xml path
3. x3fl.dat in workspace root
4. x3fl.xml in workspace root
5. x3fl.dat bundled in extension
6. x3fl.xml bundled in extension
```

---

## Usage

### Global function completions

Start typing any function name:

```
createS  →  createShip, createStation, createSun ...
```

Press `Tab` to insert the full snippet with placeholders for each argument.

### Method completions on objects

Type `$myShip->` and VS Code shows only ship methods.

For the best experience, add a JSDoc type annotation on your variables:

```javascript
/** @type {Ship} */
var myShip = getPlayerShip();

myShip->  // ← shows ship methods only, sorted alphabetically
```

Supported types: `Ship`, `Station`, `Sector`, `XObject`, `RaceObject`

### Signature help

Inside a function call, `Ctrl+Shift+Space` shows the full signature:

```
createShip(shipType: ShipType, ownerRace: Race, env: any, x: number, y: number, z: number)
           ^^^^^^^^^^^
           Current parameter highlighted
```

### Hover documentation

Hover over any function name to see:
- Description
- All parameter names, types, and descriptions  
- Return type
- Usage example (where available)

---

## Compiler integration

The extension can call the XScript compiler directly, showing errors as squiggles in the editor.

### Compiler command format

```
XScriptCompiler.exe --load_data x3fl.dat --compile "input.xs" --out "output.xml"
```

### Configure (VS Code settings)

Open Settings (`Ctrl+,`) and search for `xscript.compiler`:

```json
{
    // Required: path to the compiler executable
    "xscript.compiler.exePath": "C:\\XScript\\XScriptCompiler.exe",

    // Optional: path to x3fl.dat  (auto-detected in workspace root if blank)
    "xscript.compiler.dataFile": "C:\\XScript\\x3fl.dat",

    // Optional: where to write compiled .xml files
    // Leave blank to write them alongside the .xs source file
    "xscript.compiler.outputDir": "C:\\XScript\\output",

    // Optional: compile automatically whenever a .xs file is saved
    "xscript.compiler.compileOnSave": false,

    // Optional: libraries included in every script (--include), e.g. a #datahint library.
    // Relative to the compiler working directory; ${workspaceFolder} works too.
    "xscript.compiler.includes": ["src/libs/lib.datahints.xs"],

    // Optional: game text file that receives the default texts of T() and #text (--text)
    "xscript.compiler.textFile": "t/0001-L044.xml"
}
```

### Compile commands

| Action | How |
|--------|-----|
| Compile current file | **`Ctrl+Shift+B`** or the `▶` button in the editor title bar |
| Compile all `.xs` files | Command Palette → **XScript: Compile All Files** |
| Auto-compile on save | Set `xscript.compiler.compileOnSave: true` |
| View full output | **Output** panel → **XScript Compiler** channel |

Errors and warnings from the compiler appear as red/yellow squiggles directly in the source file, and in the **Problems** panel (`Ctrl+Shift+M`).

### Alternative: tasks.json

A `tasks.json.template` is included in the extension zip. Copy it to `.vscode/tasks.json` in your project and edit the three paths marked `CONFIGURE` if you prefer to drive compilation through VS Code's built-in Tasks system instead of the extension commands.

---

## Status bar

The status bar item in the bottom-right shows the current state:

- `⟳ XScript: Loading…` — parsing the XML
- `✓ XScript: 2,482 functions loaded` — ready
- `◈ XScript` — idle (click to reload)
- `⚠ XScript: Parse error` — check the Output panel

Click the status bar item at any time to reload the definition database.

---

## File associations

`.xs` files are treated as XScript automatically. If VS Code doesn't pick them up, add this to your workspace settings:

```json
"files.associations": {
    "*.xs": "xscript"
}
```

---

## Method context detection

The extension determines which method completions to show by:

1. **JSDoc annotation** — `/** @type {Ship} */ var $s = ...` → ship methods only
2. **Variable name heuristics** — `$shipVar`, `$fighter`, `$hauler` → ship methods
3. **Fallback** — shows all methods from all object types

---

## Building the VSIX

```bash
# Install dependencies
npm install

# Compile TypeScript
npm run compile

# Package as VSIX
npx vsce package

# Install into VS Code
code --install-extension xscript-x3fl-2.1.0.vsix
```

---

## Project structure

```
xscript-x3fl/
├── src/
│   ├── extension.ts      # Entry point — activation, provider registration
│   ├── xmlParser.ts      # Parses x3fl.xml into the function database
│   ├── binaryParser.ts   # Parses x3fl.dat / default_data.dat binary format
│   ├── providers.ts      # Completion, SignatureHelp, Hover providers
│   ├── dataHints.ts      # #datahint index, data::get("key") completion and hover
│   └── diagnostics.ts    # Argument count checking
├── syntaxes/
│   └── xscript.tmLanguage.json   # TextMate grammar for syntax highlighting
├── snippets/
│   └── xscript.json      # Code snippets
├── icons/
│   └── icon.png          # Extension marketplace icon
├── language-configuration.json   # Brackets, comments, auto-close
├── package.json          # Extension manifest
├── tsconfig.json
└── README.md
```

---

## Licence

MIT — free for anyone to use, modify and redistribute. See `LICENSE`.
