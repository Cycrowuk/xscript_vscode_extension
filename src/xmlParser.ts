import * as path from 'path';
import * as fs from 'fs';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface FunctionArg {
    pardef: string;
    description: string;
    tsType: string;
    paramName: string;
}

export interface XFunction {
    id: number;
    name: string;
    description: string;
    /** DATATYPE_SHIP, DATATYPE_STATION, DATATYPE_SECTOR, DATATYPE_OBJECT, DATATYPE_RACE, or [] */
    refTypes: string[];
    returnStyle: 'return' | 'if' | 'no_if' | 'start' | null;
    returnType: string | null;
    returnTs: string;
    args: FunctionArg[];
    example: string;
    /** Which interface this belongs to: 'ship'|'station'|'sector'|'object'|'race'|'global' */
    scope: 'ship' | 'station' | 'sector' | 'object' | 'race' | 'global';
    /** Namespace this function belongs to (e.g. 'Utils'), or null */
    namespace: string | null;
    /** Name to use when called via namespace (e.g. 'random' for Utils::random) */
    namespaceAlias: string | null;
    /** Ids of the in-game script editor menu categories this command is listed in (data format 4) */
    categories: number[];
    /** Full menu paths of the categories, e.g. "General Commands > Flow Control" (filled in after loading) */
    categoryPaths?: string[];
}

/** A command category: one node of the in-game script editor menu (data format 4) */
export interface XCategory {
    id: number;
    /** Parent category id, 0 = top level */
    parent: number;
    name: string;
    /** Full menu path, e.g. "General Commands > Flow Control" */
    path: string;
}

export interface XProperty {
    name: string;
    description: string;
    getterId: number;
    setterId: number | null;
    tsType: string;
    readonly: boolean;
}

export interface XConstant {
    code: string;
    description: string;
    type: string;
}

export interface XMacro {
    name: string;
    /** Positional argument names, e.g. ["value", "array"] for foreach($value, $array) */
    argNames: string[];
    /** True if the macro takes a { ... } block, e.g. foreach($v, $a) { ... } */
    hasBlock: boolean;
}

export interface XScriptArgDef {
    pardefId: number;
    altPardefIds?: number[]; // extra accepted types from "Integer|String $x" (pardefId is the first)
    name:     string;  // variable name (from .xs) or empty
    desc:     string;  // description (from .xml SetArgument)
}

export interface XScriptDef {
    fromXs?: boolean;         // true when defined from an .xs source file (data file v4+)
    description?: string;     // from #DESCRIPTION / the xml description field (data file v3+)
    name:        string;
    returnTypes: number[];  // DataTypes enum values; empty/[0] = unknown
    args:        XScriptArgDef[];
}

export interface XDatabase {
    functions: Map<number, XFunction>;
    /** Lookup by name — multiple overloads possible */
    byName: Map<string, XFunction[]>;
    properties: XProperty[];
    constants: XConstant[];
    /** Ship methods */
    shipFunctions: XFunction[];
    /** Station methods */
    stationFunctions: XFunction[];
    /** Sector methods */
    sectorFunctions: XFunction[];
    /** XObject methods */
    objectFunctions: XFunction[];
    /** Race methods */
    raceFunctions: XFunction[];
    /** Global functions */
    globalFunctions: XFunction[];
    /** Namespace → list of functions in that namespace */
    namespaceFunctions: Map<string, XFunction[]>;
    /** Namespace → list of constants in that namespace (e.g. RaceFlag → [NPC, Argon, ...]) */
    constantNamespaces: Map<string, XConstant[]>;
    /** All known namespace names (functions + constant groups) */
    namespaces: string[];
    /** Function macros (e.g. foreach) defined in <Macros> */
    macros: XMacro[];
    /** Script definitions extracted from .xs/.xml files during --builddata */
    scripts: Map<string, XScriptDef>;
    /** Command categories (the in-game script editor menu), in menu order */
    categories: XCategory[];
    /** Text page prefixes of the game (39 for X3FL): page 9620 is page 399620 in the game */
    textPrefixes: number[];
}

/** Fill in the full menu path of every category */
export function buildCategoryPaths(cats: { id: number; parent: number; name: string }[]): XCategory[] {
    const byId = new Map<number, { id: number; parent: number; name: string }>();
    for (const c of cats) { byId.set(c.id, c); }
    return cats.map(c => {
        const names: string[] = [c.name];
        const seen = new Set<number>([c.id]);
        let p = byId.get(c.parent);
        while (p && !seen.has(p.id)) {
            names.unshift(p.name);
            seen.add(p.id);
            p = byId.get(p.parent);
        }
        return { id: c.id, parent: c.parent, name: c.name, path: names.join(' > ') };
    });
}

/** Set categoryPaths on every function (call once the categories are known) */
export function applyCategoryPaths(functions: Iterable<XFunction>, categories: XCategory[]): void {
    const byId = new Map<number, XCategory>();
    for (const c of categories) { byId.set(c.id, c); }
    for (const fn of functions) {
        fn.categoryPaths = fn.categories
            .map(id => byId.get(id)?.path)
            .filter((p): p is string => !!p);
    }
}

// ── Pardef → TypeScript type ──────────────────────────────────────────────────

const PARDEF_TS: Record<string, string> = {
    'VALUE': 'any', 'NUMBER': 'number', '11': 'string', 'VARBOOLEAN': 'boolean',
    'RACE': 'Race', 'WARE': 'Ware', 'VARSECTOR': 'Sector',
    'STATIONTYPE': 'StationType', 'SHIPTYPE': 'ShipType',
    'SHIPSTATIONTYPE': 'ShipType | StationType',
    'STATIONSHIP': 'Ship | Station', 'OBJECTCLASS': 'number',
    'ARRAY': 'any[]', 'ARRAYTABLE': 'any[] | Record<any, any>',
    'TABLE': 'Record<any, any>', '74': 'Record<any, any>', '29': 'Record<any, any>',
    '7': 'string', '12': 'Station', '21': 'Ship', '22': 'Ship | Station',
    'LASER': 'number', 'SHIELD': 'number', '83': 'number', '82': 'number',
    'RELATION': 'number', 'STATIONSERIAL': 'string',
    '89': 'number', '65': 'number', '88': 'number', '72': 'AgentCommand',
    '66': 'Passenger', 'CALLNAME': 'string', 'VARSTRING': 'string',
    'WINGCMD': 'number', 'OBJCMD': 'number',
};

const DTYPE_TS: Record<string, string> = {
    'DATATYPE_INT': 'number', 'DATATYPE_STRING': 'string',
    'DATATYPE_ARRAY': 'any[]', 'DATATYPE_SHIP': 'Ship',
    'DATATYPE_STATION': 'Station', 'DATATYPE_SECTOR': 'Sector',
    'DATATYPE_OBJECT': 'XObject', 'DATATYPE_RACE': 'Race',
    'DATATYPE_WARE': 'Ware', 'VALUE': 'any',
    '29': 'Record<any, any>', '74': 'Record<any, any>',
    '28': 'AgentCommand', '18': 'number', '5': 'string',
};

export function pardefToTs(pardef: string): string {
    return PARDEF_TS[pardef] ?? 'any';
}

export function dtypeToTs(dtype: string | null): string {
    if (!dtype) { return 'void'; }
    return DTYPE_TS[dtype] ?? 'any';
}

export function retTs(style: string | null, dtype: string | null): string {
    const t = dtype ? dtypeToTs(dtype) : 'any';
    if (style === 'return' || style === 'start') { return t; }
    if (style === 'if' || style === 'no_if')     { return `${t} | false`; }
    return 'void';
}

// ── Param name derivation ─────────────────────────────────────────────────────

const STRIP_LEAD = /^(true|false|the|a|an|if|whether|enable|disable|pass)\s+/gi;
const STRIP_TRAIL = /\s*(to\s+\w+|\([^)]*\))\s*$/i;
const FALLBACKS: Record<string, string> = {
    'RACE': 'race', 'WARE': 'ware', 'NUMBER': 'value', 'VARBOOLEAN': 'enabled',
    'VARSECTOR': 'sector', '11': 'text', 'ARRAY': 'arr', 'TABLE': 'table',
    'SHIPTYPE': 'shipType', 'STATIONTYPE': 'stationType',
    '12': 'station', '21': 'ship', 'VALUE': 'value',
};

export function makeParamName(pardef: string, desc: string, idx: number): string {
    let d = desc.trim().replace(/[^a-zA-Z0-9 ]/g, ' ');
    d = d.replace(STRIP_LEAD, '').replace(STRIP_TRAIL, '');
    const words = d.split(/\s+/).filter(Boolean).slice(0, 4);
    if (words.length > 0) {
        const name = words[0][0].toLowerCase() + words[0].slice(1)
            + words.slice(1, 3).map(w => w[0].toUpperCase() + w.slice(1)).join('');
        const clean = name.replace(/[^a-zA-Z0-9_$]/g, '');
        if (clean && !/^\d/.test(clean) && !['in', 'for', 'if', 'do', 'new', 'var', 'let', 'function'].includes(clean)) {
            return clean;
        }
    }
    return FALLBACKS[pardef] ?? `arg${idx}`;
}

// ── Regex-based XML parser (no DOM dependency) ────────────────────────────────

function attr(tag: string, name: string): string {
    const m = new RegExp(`${name}="([^"]*)"`, 'i').exec(tag);
    return m ? m[1] : '';
}

function allMatches(pattern: RegExp, text: string): RegExpExecArray[] {
    const results: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    while ((m = re.exec(text)) !== null) { results.push(m); }
    return results;
}

/**
 * Register a custom entry under its namespace, mirroring the compiler
 * (CScriptData::resolveCustomNamespace). The namespace is the group's `namespace`
 * attribute (else the code's "prefix." part, else the group name). The entry is listed as
 * its namespaceAlias when set, else as the code without its "prefix.". With a group
 * namespace the full code is accepted as well (ns::code).
 * Merges into an existing namespace of the same name (e.g. CmdMenu) without duplicating members.
 */
export interface CustomNsOptions { groupNs?: string; alias?: string; }

export function addCustomNamespaceEntry(
    namespaces: Map<string, XConstant[]>,
    groupName: string,
    code: string,
    description: string,
    opts: CustomNsOptions = {},
): void {
    let derivedNs = groupName;
    let derivedMember = code;
    const dot = code.indexOf('.');
    if (dot > 0 && dot + 1 < code.length) {
        derivedNs = code.substring(0, dot);
        derivedMember = code.substring(dot + 1);
    }
    const nsName = opts.groupNs || derivedNs;
    const member = opts.alias || derivedMember;
    if (!nsName || !member) { return; }

    let list = namespaces.get(nsName);
    if (!list) {
        list = [];
        namespaces.set(nsName, list);
    }
    if (!list.some(c => c.code === member)) {
        list.push({ code: member, description, type: groupName });
    }
}

export function parseXml(xmlPath: string): XDatabase {
    const xml = fs.readFileSync(xmlPath, 'utf-8');

    const functions = new Map<number, XFunction>();
    const byName    = new Map<string, XFunction[]>();
    const properties: XProperty[] = [];
    const constants: XConstant[]  = [];

    // ── Parse functions ──────────────────────────────────────────────────────

    const funcRe = /<Function id="(\d+)"[^>]*name="([^"]*)"[^>]*description="([^"]*)"[^>]*>([\s\S]*?)<\/Function>/g;
    let fm: RegExpExecArray | null;

    while ((fm = funcRe.exec(xml)) !== null) {
        const fid  = parseInt(fm[1]);
        const name = fm[2];
        const desc = fm[3];
        const body = fm[4];

        // RefObjectTypes
        const refTypes = allMatches(/<RefObjectType>([^<]+)<\/RefObjectType>/g, body)
            .map(m => m[1].trim());

        // ReturnValue
        let returnStyle: XFunction['returnStyle'] = null;
        let returnType: string | null = null;
        const rvOuter = /<ReturnValue type="([^"]+)">([\s\S]*?)<\/ReturnValue>/g.exec(body);
        if (rvOuter) {
            returnStyle = rvOuter[1] as XFunction['returnStyle'];
            const inner = /<ReturnValue>([^<]+)<\/ReturnValue>/g.exec(rvOuter[2]);
            if (inner) { returnType = inner[1].trim(); }
        }

        // Arguments
        const args: FunctionArg[] = [];
        const argRe = /<Argument pardef="([^"]+)"\s+description="([^"]*)"/g;
        let am: RegExpExecArray | null;
        while ((am = argRe.exec(body)) !== null) {
            const pardef = am[1];
            const argDesc = am[2];
            args.push({
                pardef,
                description: argDesc,
                tsType:      pardefToTs(pardef),
                paramName:   makeParamName(pardef, argDesc, args.length),
            });
        }

        // Example
        const exampleM = /<Example>([^<]*)<\/Example>/i.exec(body);
        const example = exampleM ? exampleM[1].trim() : '';

        // Scope
        let scope: XFunction['scope'] = 'global';
        if (refTypes.length > 0) {
            if      (refTypes.includes('DATATYPE_SHIP'))    { scope = 'ship'; }
            else if (refTypes.includes('DATATYPE_STATION')) { scope = 'station'; }
            else if (refTypes.includes('DATATYPE_SECTOR'))  { scope = 'sector'; }
            else if (refTypes.includes('DATATYPE_OBJECT'))  { scope = 'object'; }
            else if (refTypes.includes('DATATYPE_RACE'))    { scope = 'race'; }
            else { scope = 'global'; }
        }
        // Multi-ref: prefer most-specific
        if (refTypes.includes('DATATYPE_SHIP') && refTypes.includes('DATATYPE_STATION')) {
            scope = 'ship'; // will be added to both via byName
        }

        // Namespace attributes
        const nsMatch      = /namespace="([^"]*)"/.exec(fm[0]);
        const nsAliasMatch = /namespaceAlias="([^"]*)"/.exec(fm[0]);
        const namespace      = nsMatch      ? nsMatch[1]      : null;
        const namespaceAlias = nsAliasMatch ? nsAliasMatch[1] : null;

        // categories="101,603" — ids of the <Category> entries the command is listed in
        const catMatch = /\bcategories="([^"]*)"/.exec(fm[0]);
        const categories = catMatch
            ? catMatch[1].split(',').map(t => parseInt(t.trim(), 10)).filter(n => !isNaN(n))
            : [];

        const fn: XFunction = {
            id: fid, name, description: desc, refTypes,
            returnStyle, returnType,
            returnTs: retTs(returnStyle, returnType),
            args, example, scope, namespace, namespaceAlias, categories,
        };

        functions.set(fid, fn);

        if (!byName.has(name)) { byName.set(name, []); }
        byName.get(name)!.push(fn);

        // Register under namespace alias for namespace completions (e.g. Utils::random)
        if (namespace) {
            const nsKey = namespaceAlias ?? name;
            // Also register alias name in byName for signature help
            if (namespaceAlias && namespaceAlias !== name) {
                if (!byName.has(namespaceAlias)) { byName.set(namespaceAlias, []); }
                byName.get(namespaceAlias)!.push(fn);
            }
        }
    }

    // ── Parse properties ─────────────────────────────────────────────────────

    const propRe = /<Property name="([^"]+)"\s+description="([^"]*)"\s+getter="(\d+)"(?:\s+setter="(\d+)")?/g;
    let pm: RegExpExecArray | null;
    while ((pm = propRe.exec(xml)) !== null) {
        const getterId = parseInt(pm[3]);
        const gFn = functions.get(getterId);
        const tsType = gFn ? gFn.returnTs : 'any';
        const setterId = pm[4] ? parseInt(pm[4]) : null;
        properties.push({
            name: pm[1], description: pm[2],
            getterId, setterId, tsType,
            readonly: setterId === null,
        });
    }

    // ── Parse constants ───────────────────────────────────────────────────────

    const constRe = /<Constant[^>]+code="([^"]+)"[^>]+description="([^"]*)"[^>]+type="([^"]*)"/g;
    let cm: RegExpExecArray | null;
    while ((cm = constRe.exec(xml)) !== null) {
        constants.push({ code: cm[1], description: cm[2], type: cm[3] });
    }

    // ── Custom entries: <CustomEntry name="TC"> <Entry code="TC.Small" .../> ───
    const customNs: Array<{ group: string; code: string; desc: string; opts: CustomNsOptions }> = [];
    const xmlAttr = (tag: string, name: string): string | undefined => {
        const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag);
        return m ? m[1] : undefined;
    };
    const customRe = /<CustomEntry\s([^>]*)>([\s\S]*?)<\/CustomEntry>/g;
    let cem: RegExpExecArray | null;
    while ((cem = customRe.exec(xml)) !== null) {
        const group = xmlAttr(cem[1], 'name');
        if (!group) { continue; }
        const groupNs = xmlAttr(cem[1], 'namespace');
        const entryRe = /<Entry\s([^>]*?)\/?>/g;
        let em: RegExpExecArray | null;
        while ((em = entryRe.exec(cem[2])) !== null) {
            const code = xmlAttr(em[1], 'code');
            if (!code) { continue; }
            customNs.push({
                group, code,
                desc: xmlAttr(em[1], 'description') ?? '',
                opts: { groupNs, alias: xmlAttr(em[1], 'namespaceAlias') },
            });
        }
    }

    // ── Parse races (<Race id="1" code="Argon" name="Argon" .../>) ─────────────
    const races: XConstant[] = [];
    const raceRe = /<Race\s[^>]*?code="([^"]+)"[^>]*?name="([^"]*)"/g;
    let rm: RegExpExecArray | null;
    while ((rm = raceRe.exec(xml)) !== null) {
        races.push({ code: rm[1], description: rm[2], type: 'Race' });
        constants.push({ code: rm[1], description: rm[2], type: 'Race' });
    }

    // ── Parse constant namespaces (ConstantGroup with namespace="true") ────────
    const constantNamespaces = new Map<string, XConstant[]>();
    const cgNsRe = /<ConstantGroup\s+code="([^"]+)"[^>]*namespace="true"[^>]*>([\s\S]*?)<\/ConstantGroup>/g;
    let cgm: RegExpExecArray | null;
    while ((cgm = cgNsRe.exec(xml)) !== null) {
        const nsName  = cgm[1];
        const nsBody  = cgm[2];
        const members: XConstant[] = [];
        const memRe = /<Constant\s(?:[^>]*?\s)?code="([^"]+)"[^>]*?description="([^"]*)"[^>]*>/g;
        let mm: RegExpExecArray | null;
        while ((mm = memRe.exec(nsBody)) !== null) {
            members.push({ code: mm[1], description: mm[2], type: nsName });
        }
        if (members.length > 0) {
            constantNamespaces.set(nsName, members);
        }
    }

    // ── Parse function macros (<Macros><Macro name="foreach">...) ──────────────
    const macros: XMacro[] = [];
    const macroRe = /<Macro\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/Macro>/g;
    let mcm: RegExpExecArray | null;
    while ((mcm = macroRe.exec(xml)) !== null) {
        const macroName = mcm[1];
        const macroBody = mcm[2];

        const argNames: string[] = [];
        const argsMatch = /<Arguments>([\s\S]*?)<\/Arguments>/.exec(macroBody);
        if (argsMatch) {
            const argRe = /<Argument[^>]*\sname="([^"]*)"[^>]*\/?>/g;
            let am: RegExpExecArray | null;
            while ((am = argRe.exec(argsMatch[1])) !== null) {
                argNames.push(am[1]);
            }
        }

        const hasBlock = /<BlockCommands\s*\/?>/.test(macroBody);

        macros.push({ name: macroName, argNames, hasBlock });
    }

    // ── Parse command categories (<Categories><Category id="100" name="..."> nested) ──
    const rawCats: { id: number; parent: number; name: string }[] = [];
    const catBlock = /<Categories>([\s\S]*?)<\/Categories>/.exec(xml);
    if (catBlock) {
        const stack: number[] = [];
        const tagRe = /<(\/?)Category\b([^>]*?)(\/?)>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tagRe.exec(catBlock[1])) !== null) {
            if (tm[1]) { stack.pop(); continue; }       // </Category>
            const id   = parseInt(attr(tm[2], 'id'), 10);
            const name = attr(tm[2], 'name');
            if (!isNaN(id)) {
                rawCats.push({ id, parent: stack.length > 0 ? stack[stack.length - 1] : 0, name });
            }
            if (!tm[3]) { stack.push(isNaN(id) ? 0 : id); } // opening tag with children
        }
    }
    const categories = buildCategoryPaths(rawCats);
    applyCategoryPaths(functions.values(), categories);

    // <TextPrefix value="39"/> — game text page prefix
    const textPrefixes = allMatches(/<TextPrefix\s+value="(\d+)"/g, xml).map(m => parseInt(m[1], 10));

    // ── Build scoped lists ────────────────────────────────────────────────────

    const shipFunctions:    XFunction[] = [];
    const stationFunctions: XFunction[] = [];
    const sectorFunctions:  XFunction[] = [];
    const objectFunctions:  XFunction[] = [];
    const raceFunctions:    XFunction[] = [];
    const globalFunctions:  XFunction[] = [];

    for (const fn of functions.values()) {
        const refs = fn.refTypes;
        if (refs.length === 0) {
            globalFunctions.push(fn);
        } else {
            if (refs.includes('DATATYPE_SHIP'))    { shipFunctions.push(fn); }
            if (refs.includes('DATATYPE_STATION')) { stationFunctions.push(fn); }
            if (refs.includes('DATATYPE_SECTOR'))  { sectorFunctions.push(fn); }
            if (refs.includes('DATATYPE_OBJECT'))  { objectFunctions.push(fn); }
            if (refs.includes('DATATYPE_RACE'))    { raceFunctions.push(fn); }
        }
    }

    // Build namespace function map
    const namespaceFunctions = new Map<string, XFunction[]>();
    for (const fn of functions.values()) {
        if (fn.namespace) {
            if (!namespaceFunctions.has(fn.namespace)) {
                namespaceFunctions.set(fn.namespace, []);
            }
            // Use namespaceAlias if set, otherwise the function's own name
            const nsFn: XFunction = {
                ...fn,
                name: fn.namespaceAlias ?? fn.name,
            };
            namespaceFunctions.get(fn.namespace)!.push(nsFn);
        }
    }
    // Custom-entry namespaces (TC::Small, Role::Fighter, FlRet::FLRET_LANDED, ...)
    for (const c of customNs) {
        addCustomNamespaceEntry(constantNamespaces, c.group, c.code, c.desc, c.opts);
    }

    // Built-in "race" namespace (race::Argon) — mirrors the compiler. A
    // data-defined "race" namespace wins.
    if (!constantNamespaces.has('race') && races.length > 0) {
        constantNamespaces.set('race', races);
    }

    const namespaces = Array.from(namespaceFunctions.keys()).sort();

    // Merge all namespace names (function namespaces + constant namespaces)
    const allNamespaces = Array.from(new Set([
        ...namespaces,
        ...Array.from(constantNamespaces.keys()),
    ])).sort();

    return {
        functions, byName, properties, constants,
        shipFunctions, stationFunctions, sectorFunctions,
        objectFunctions, raceFunctions, globalFunctions,
        namespaceFunctions, constantNamespaces,
        namespaces: allNamespaces,
        macros,
        scripts: new Map<string, XScriptDef>(),
        categories,
        textPrefixes,
    };
}
