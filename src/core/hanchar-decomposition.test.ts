import { describe, expect, it, vi } from "vitest";

import { getHancharDecomposition } from "./hanchar-decomposition.js";

type Row = Record<string, unknown>;

// Model the joined response with real parent links, including the boundary
// where the query asks for ids only to detect still deeper branches.
function joinedClient(tables: Record<string, Row[]>) {
  function expand(row: Row, depth: number): Row {
    const parts = tables.hanchar_components!.filter(part => part.hanchar_id === row.id);
    const readings = tables.hanchar_readings!.filter(r => r.hanchar_id === row.id);
    if (!depth) return { ...row, readings, more: parts.map(({ id }) => ({ id })) };
    return {
      ...row, readings,
      parts: parts.map(part => {
        const child = tables.hanchars!.find(c => c.id === part.component_hanchar_id);
        return { ...part, child: child && expand(child, depth - 1) };
      }),
    };
  }
  const eq = vi.fn(async (column: string, literal: string) => {
    expect(column).toBe("literal");
    const row = tables.hanchars!.find(c => c.literal === literal);
    return { data: row ? [expand(row, 2)] : [], error: null };
  });
  const select = vi.fn((fields: string) => {
    expect(fields.match(/parts:hanchar_components!hanchar_id/g)).toHaveLength(2);
    expect(fields.match(/readings:hanchar_readings/g)).toHaveLength(3);
    expect(fields).toContain("more:hanchar_components!hanchar_id(id)");
    return { eq };
  });
  return { from: (table: string) => {
    expect(table).toBe("hanchars");
    return { select };
  }, eq };
}

describe("getHancharDecomposition", () => {
  it("returns an ordered component tree and readings", async () => {
    const tables: Record<string, Row[]> = {
      hanchars: [
        { id: 1, literal: "語", en_gloss: "language; word", decomposition: "⿰言吾" },
        { id: 2, literal: "言", en_gloss: "speech", decomposition: null },
        { id: 3, literal: "吾", en_gloss: "I; my", decomposition: "⿱五口" },
        { id: 4, literal: "口", en_gloss: "mouth", decomposition: null },
      ],
      hanchar_components: [
        {
          id: 10,
          hanchar_id: 1,
          component_hanchar_id: 3,
          parent_hanchar_component_id: null,
          ordinal: 2,
          role: "phonetic",
          source: "test",
        },
        {
          id: 11,
          hanchar_id: 1,
          component_hanchar_id: 2,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "semantic",
          source: "test",
        },
        {
          id: 12,
          hanchar_id: 1,
          component_hanchar_id: 4,
          parent_hanchar_component_id: 10,
          ordinal: 1,
          role: "structural",
          source: "test",
        },
      ],
      hanchar_readings: [
        {
          hanchar_id: 1,
          lang: "yue",
          reading: "jyu5",
          reading_type: "jyutping",
          source: "test",
        },
        {
          hanchar_id: 2,
          lang: "ja",
          reading: "げん",
          reading_type: "on",
          source: "test",
        },
        {
          hanchar_id: 2,
          lang: "yue",
          reading: "jin4",
          reading_type: "jyutping",
          source: "test",
        },
        {
          hanchar_id: 3,
          lang: "ja",
          reading: "ご",
          reading_type: "on",
          source: "test",
        },
      ],
    };
    const supabaseClient = joinedClient(tables);

    await expect(
      getHancharDecomposition("語", { supabaseClient }),
    ).resolves.toEqual({
      literal: "語",
      enGloss: "language; word",
      decomposition: "⿰言吾",
      components: [
        {
          literal: "言",
          enGloss: "speech",
          decomposition: null,
          readings: [
            {
              lang: "ja",
              reading: "げん",
              readingType: "on",
              source: "test",
            },
            {
              lang: "yue",
              reading: "jin4",
              readingType: "jyutping",
              source: "test",
            },
          ],
          ordinal: 1,
          role: "semantic",
          source: "test",
          components: [],
        },
        {
          literal: "吾",
          enGloss: "I; my",
          decomposition: "⿱五口",
          readings: [
            {
              lang: "ja",
              reading: "ご",
              readingType: "on",
              source: "test",
            },
          ],
          ordinal: 2,
          role: "phonetic",
          source: "test",
          components: [
            {
              literal: "口",
              enGloss: "mouth",
              decomposition: null,
              readings: [],
              ordinal: 1,
              role: "structural",
              source: "test",
              components: [],
            },
          ],
        },
      ],
      readings: [
        {
          lang: "yue",
          reading: "jyu5",
          readingType: "jyutping",
          source: "test",
        },
      ],
    });
  });

  it("returns null when a character has not been prefetched", async () => {
    const supabaseClient = joinedClient({ hanchars: [] });
    await expect(
      getHancharDecomposition("𠄘", { supabaseClient }),
    ).resolves.toBeNull();
  });

  it("recursively follows decompositions stored under component characters", async () => {
    const tables: Record<string, Row[]> = {
      hanchars: [
        { id: 1, literal: "貓", en_gloss: "cat", decomposition: "⿰豸苗" },
        { id: 2, literal: "苗", en_gloss: "seedling", decomposition: "⿱艹田" },
        { id: 3, literal: "艹", en_gloss: "grass", decomposition: null },
        { id: 4, literal: "田", en_gloss: "field", decomposition: null },
      ],
      hanchar_components: [
        {
          id: 10,
          hanchar_id: 1,
          component_hanchar_id: 2,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "phonetic",
          source: "test",
        },
        {
          id: 11,
          hanchar_id: 2,
          component_hanchar_id: 3,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "structural",
          source: "test",
        },
        {
          id: 12,
          hanchar_id: 2,
          component_hanchar_id: 4,
          parent_hanchar_component_id: null,
          ordinal: 2,
          role: "structural",
          source: "test",
        },
      ],
      hanchar_readings: [],
    };
    const supabaseClient = joinedClient(tables);

    const result = await getHancharDecomposition("貓", { supabaseClient });
    expect(supabaseClient.eq).toHaveBeenCalledTimes(1);

    expect(result?.components[0]).toMatchObject({
      literal: "苗",
      decomposition: "⿱艹田",
      components: [
        { literal: "艹", components: [] },
        { literal: "田", components: [] },
      ],
    });
  });

  it("recursively resolves supplementary-plane components into displayable parts", async () => {
    const tables: Record<string, Row[]> = {
      hanchars: [
        { id: 1, literal: "機", en_gloss: "machine", decomposition: "⿰木幾" },
        { id: 2, literal: "幾", en_gloss: "several", decomposition: "⿹⿻戈𢆶人" },
        { id: 3, literal: "𢆶", en_gloss: null, decomposition: "⿰幺幺" },
        { id: 4, literal: "幺", en_gloss: "small", decomposition: null },
      ],
      hanchar_components: [
        {
          id: 20,
          hanchar_id: 1,
          component_hanchar_id: 2,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "phonetic",
          source: "test",
        },
        {
          id: 21,
          hanchar_id: 2,
          component_hanchar_id: 3,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "structural",
          source: "test",
        },
        {
          id: 22,
          hanchar_id: 3,
          component_hanchar_id: 4,
          parent_hanchar_component_id: null,
          ordinal: 1,
          role: "structural",
          source: "test",
        },
        {
          id: 23,
          hanchar_id: 3,
          component_hanchar_id: 4,
          parent_hanchar_component_id: null,
          ordinal: 2,
          role: "structural",
          source: "test",
        },
      ],
      hanchar_readings: [],
    };
    const supabaseClient = joinedClient(tables);

    const result = await getHancharDecomposition("機", { supabaseClient });
    expect(supabaseClient.eq.mock.calls).toEqual([["literal", "機"], ["literal", "𢆶"]]);

    expect(result?.components[0]).toMatchObject({
      literal: "幾",
      components: [{
        literal: "𢆶",
        decomposition: "⿰幺幺",
        components: [
          { literal: "幺", components: [] },
          { literal: "幺", components: [] },
        ],
      }],
    });
  });

  it("shares raw reads across branches, limits cycles and orders nested Japanese readings", async () => {
    const link = (id: number, hanchar_id: number, component_hanchar_id: number) => ({
      id, hanchar_id, component_hanchar_id, ordinal: id,
      parent_hanchar_component_id: null, role: null, source: null,
    });
    const supabaseClient = joinedClient({
      hanchars: ["森", "林", "木"].map((literal, id) => ({ id, literal, en_gloss: null, decomposition: null })),
      hanchar_components: [link(0, 0, 1), link(1, 0, 1), link(2, 1, 2), link(3, 2, 0)],
      hanchar_readings: [
        { hanchar_id: 2, lang: "ja", reading: "き", reading_type: "kun", source: null },
        { hanchar_id: 2, lang: "ja", reading: "もく", reading_type: "on", source: null },
      ],
    });
    const result = await getHancharDecomposition("森", { supabaseClient });
    expect(supabaseClient.eq.mock.calls).toEqual([["literal", "森"], ["literal", "木"]]);
    const [a, b] = result!.components;
    expect(a!.components[0]).not.toBe(b!.components[0]);
    expect(a!.components[0]!.readings.map(r => r.reading)).toEqual(["もく", "き"]);
    expect(a!.components[0]!.components[0]!.components).toEqual([]);
  });

  it("returns atomic characters so the UI can still show the component", async () => {
    const tables: Record<string, Row[]> = {
      hanchars: [{ id: 1, literal: "一", en_gloss: "one", decomposition: null }],
      hanchar_components: [],
      hanchar_readings: [],
    };
    const supabaseClient = joinedClient(tables);

    await expect(
      getHancharDecomposition("一", { supabaseClient }),
    ).resolves.toMatchObject({
      literal: "一",
      enGloss: "one",
      components: [],
    });
  });
});
