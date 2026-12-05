import type { SlimPronunciation } from "./slim-phonetics.js";

type Range = { start: number; end: number };
type SpellingEdit = Range & { spelling: string };

function indexPronunciation({ parts, stressedParts }: SlimPronunciation) {
  const edits: SpellingEdit[] = [];
  const stress: Range[] = [];
  let start = 0;
  for (const [index, [chars, spelling = chars]] of parts.entries()) {
    const end = start + chars.length;
    if (spelling !== chars) edits.push({ start, end, spelling });
    if (stressedParts.includes(index)) stress.push({ start, end });
    start = end;
  }
  return { edits, stress };
}

function spellRange(word: string, range: Range, edits: SpellingEdit[]) {
  let offset = range.start;
  let spelling = "";
  for (const edit of edits) {
    if (edit.start < range.start || edit.end > range.end) continue;
    spelling += word.slice(offset, edit.start) + edit.spelling;
    offset = edit.end;
  }
  return spelling + word.slice(offset, range.end);
}

export function getSlimDifference(word: string, reference: SlimPronunciation, accent: SlimPronunciation): SlimPronunciation {
  const baseline = indexPronunciation(reference);
  const selected = indexPronunciation(accent);
  const edits = [...baseline.edits, ...selected.edits].sort((a, b) => a.start - b.start);
  const parts: SlimPronunciation["parts"] = [];
  const stressedParts: number[] = [];
  let previousEnd = 0;

  for (let index = 0; index < edits.length;) {
    const { start, end } = edits[index++]!;
    const range = { start, end };
    // Compare overlapping edits together so different span boundaries can produce the same spelling.
    while (index < edits.length && edits[index]!.start < range.end) {
      range.end = Math.max(range.end, edits[index++]!.end);
    }
    const spelling = spellRange(word, range, selected.edits);
    const referenceSpelling = spellRange(word, range, baseline.edits);
    if (spelling === referenceSpelling) continue;

    const selectedEdits = selected.edits.filter((edit) => edit.start >= start && edit.end <= range.end);
    // Render accent cues at their own boundaries. The expanded range is only for comparison.
    const changedEdits = selectedEdits.filter((edit) => {
      const leading = spellRange(word, { start, end: edit.end }, selectedEdits);
      const trailing = spellRange(word, { start: edit.start, end: range.end }, selectedEdits);
      return !referenceSpelling.startsWith(leading) && !referenceSpelling.endsWith(trailing);
    });
    const cues = changedEdits.length ? changedEdits : selectedEdits;
    // A change can bring back the original letters when the accent has no respelling here.
    if (cues.length === 0) cues.push({ ...range, spelling });

    for (const cue of cues) {
      if (previousEnd < cue.start) parts.push([word.slice(previousEnd, cue.start), ""]);
      if (selected.stress.some((span) => span.start >= cue.start && span.end <= cue.end)) {
        stressedParts.push(parts.length);
      }
      parts.push([word.slice(cue.start, cue.end), cue.spelling]);
      previousEnd = cue.end;
    }
  }

  if (previousEnd < word.length) parts.push([word.slice(previousEnd), ""]);
  return { parts, stressedParts };
}
