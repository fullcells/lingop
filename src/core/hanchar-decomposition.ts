import {
  asSupabaseRuntimeClient,
  type SupabaseClientLike,
  type SupabaseRuntimeClient,
} from "./supabase.js";

export type HancharComponentRole = "semantic" | "phonetic" | "structural";

export type HancharReading = {
  lang: string;
  reading: string;
  readingType: string | null;
  source: string | null;
};

export type HancharComponent = {
  literal: string;
  enGloss: string | null;
  decomposition: string | null;
  readings: HancharReading[];
  ordinal: number;
  role: HancharComponentRole;
  source: string | null;
  components: HancharComponent[];
};

export type HancharDecomposition = {
  literal: string;
  enGloss: string | null;
  decomposition: string | null;
  components: HancharComponent[];
  readings: HancharReading[];
};

type HancharRow = {
  id: number;
  literal: string;
  en_gloss: string | null;
  decomposition: string | null;
  readings?: unknown;
  parts?: unknown;
  more?: unknown;
};
type HancharComponentRow = {
  id: number;
  component_hanchar_id: number;
  child?: unknown;
  parent_hanchar_component_id: number | null;
  ordinal: number;
  role: HancharComponentRole | null;
  source: string | null;
};
type HancharReadingRow = {
  hanchar_id: number;
  lang: string;
  reading: string;
  reading_type: string | null;
  source: string | null;
};

function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return JSON.stringify(error);
}

function isHancharRow(value: unknown): value is HancharRow {
  return !!value && typeof value === "object" &&
    typeof (value as HancharRow).id === "number" &&
    typeof (value as HancharRow).literal === "string" &&
    ((value as HancharRow).en_gloss === null ||
      typeof (value as HancharRow).en_gloss === "string") &&
    ((value as HancharRow).decomposition === null ||
      typeof (value as HancharRow).decomposition === "string");
}

function isComponentRow(value: unknown): value is HancharComponentRow {
  if (!value || typeof value !== "object") return false;
  const row = value as HancharComponentRow;
  return typeof row.id === "number" &&
    typeof row.component_hanchar_id === "number" &&
    (row.parent_hanchar_component_id === null ||
      typeof row.parent_hanchar_component_id === "number") &&
    typeof row.ordinal === "number" &&
    (row.role === null || row.role === "semantic" || row.role === "phonetic" ||
      row.role === "structural") &&
    (row.source === null || typeof row.source === "string");
}

function isReadingRow(value: unknown): value is HancharReadingRow {
  if (!value || typeof value !== "object") return false;
  const row = value as HancharReadingRow;
  return typeof row.hanchar_id === "number" &&
    typeof row.lang === "string" && typeof row.reading === "string" &&
    (row.reading_type === null || typeof row.reading_type === "string") &&
    (row.source === null || typeof row.source === "string");
}

// Fetch two levels per read. At the boundary, a small id-only relation
// distinguishes an atomic character from a branch that needs another read.
function treeSelect(depth: number): string {
  const fields = "id,literal,en_gloss,decomposition,readings:hanchar_readings(hanchar_id,lang,reading,reading_type,source)";
  if (!depth) return fields + ",more:hanchar_components!hanchar_id(id)";
  return fields + ",parts:hanchar_components!hanchar_id(" +
    "id,component_hanchar_id,parent_hanchar_component_id,ordinal,role,source," +
    "child:hanchars!component_hanchar_id(" + treeSelect(depth - 1) + "))";
}

const selection = treeSelect(2);

function readingsFor(row: HancharRow): HancharReading[] {
  if (!Array.isArray(row.readings)) return [];
  // Joined rows are unordered. Display Japanese on-readings before kun-readings.
  const rank = (r: HancharReadingRow) => r.lang === "ja" && r.reading_type === "on" ? 0 : 1;
  return row.readings.filter(isReadingRow)
    .filter(r => r.hanchar_id === row.id)
    .sort((a, b) => a.lang.localeCompare(b.lang) || rank(a) - rank(b))
    .map(({ lang, reading, reading_type, source }) => ({ lang, reading, readingType: reading_type, source }));
}

async function readTree(client: SupabaseRuntimeClient, literal: string): Promise<HancharRow | null> {
  const { data, error } = await client.from("hanchars").select(selection).eq("literal", literal);
  if (error) {
    console.error("Supabase hanchar detail select error:", errorMessage(error));
    return null;
  }
  return Array.isArray(data) ? data.find(isHancharRow) ?? null : null;
}

/** Loads one canonical decomposition tree and its available readings. */
export async function getHancharDecomposition(
  literal: string,
  { supabaseClient }: { supabaseClient?: SupabaseClientLike } = {},
): Promise<HancharDecomposition | null> {
  const normalizedLiteral = literal.trim();
  if (Array.from(normalizedLiteral).length !== 1) {
    console.error("getHancharDecomposition requires exactly one Unicode character.");
    return null;
  }

  const client = asSupabaseRuntimeClient(supabaseClient);
  if (!client) {
    console.error("getHancharDecomposition requires a Supabase client.");
    return null;
  }

  // Only raw reads are shared. Each path needs independent component objects
  // and a separate cycle guard, even when siblings reference the same glyph.
  const cache = new Map<string, Promise<HancharRow | null>>();
  const read = (key: string) => readTree(client, key);
  return loadTree(normalizedLiteral, new Set());

  async function loadTree(
    key: string,
    ancestors: ReadonlySet<string>,
    embedded?: HancharRow,
  ): Promise<HancharDecomposition | null> {
    if (ancestors.has(key)) return null;
    let hanchar: HancharRow | null | undefined = embedded;
    if (!hanchar || (Array.isArray(hanchar.more) && hanchar.more.length)) {
      if (!cache.has(key)) cache.set(key, read(key));
      hanchar = await cache.get(key);
    }
    if (!hanchar) return null;

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(key);
    const componentRows = Array.isArray(hanchar.parts) ? hanchar.parts.filter(isComponentRow) : [];
    const componentsById = new Map<number, HancharComponent>();
    for (const row of componentRows) {
      const componentHanchar = row.child;
      if (!isHancharRow(componentHanchar) || componentHanchar.id !== row.component_hanchar_id) continue;
      componentsById.set(row.id, {
        literal: componentHanchar.literal,
        enGloss: componentHanchar.en_gloss,
        decomposition: componentHanchar.decomposition,
        readings: readingsFor(componentHanchar),
        ordinal: row.ordinal,
        role: row.role ?? "structural",
        source: row.source,
        components: [],
      });
    }

    const rootComponents: HancharComponent[] = [];
    for (const row of componentRows) {
      const component = componentsById.get(row.id);
      if (!component) continue;
      const parent = row.parent_hanchar_component_id === null
        ? undefined
        : componentsById.get(row.parent_hanchar_component_id);
      if (parent) parent.components.push(component);
      else rootComponents.push(component);
    }

    const sortComponents = (components: HancharComponent[]): void => {
      components.sort((left, right) => left.ordinal - right.ordinal);
      for (const component of components) sortComponents(component.components);
    };
    sortComponents(rootComponents);

    // The prefill stores each character's decomposition canonically under that
    // character. Follow those records so a component such as 苗 can expose 艹
    // and 田 even though those rows are not duplicated under 貓.
    await Promise.all(
      componentRows.map(async (row) => {
        const component = componentsById.get(row.id);
        if (!component || component.components.length || !isHancharRow(row.child)) return;
        const nested = await loadTree(component.literal, nextAncestors, row.child);
        if (nested?.components.length) component.components = nested.components;
        if (nested) component.decomposition = nested.decomposition;
      }),
    );

    return {
      literal: hanchar.literal,
      enGloss: hanchar.en_gloss,
      decomposition: hanchar.decomposition,
      components: rootComponents,
      readings: readingsFor(hanchar),
    };
  }
}
