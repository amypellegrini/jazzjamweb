import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// Builds one block-chords example (or, with `allExamples`, every one) in Python, without MuseScore, and returns its blocks and
// MusicXML. Each block: [melody, symbol, right-hand colours, left-hand colour], the colours
// resolved the way `build` resolves them (an override, else the default). `bars` holds the number
// of blocks in each bar, and `voicings` each block's right-hand notes, top first.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const probe = `
import importlib.util, json, os, sys
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
def colours(c):
    rh = m.o(c).get("rh")
    return [rh if isinstance(rh, list) else [rh] * len(c[2]), m.o(c).get("lh")]
def xml(k, t, measures):  # exactly as render_examples writes the example's .musicxml
    x = m.build(t, measures, lines=k.startswith("exercise-") or k in m.MULTI_LINE, bass=k in m.BASS_CLEF,
                breaks=m.BREAKS.get(k), clefs=m.CLEF_CHANGES.get(k))
    return m.stemless(x, m.STEMLESS[k]) if k in m.STEMLESS else x
def one(k):
    t, measures = m.E[k]
    return {
        "blocks": [[c[2][0] if c[2] else None, c[1], *colours(c)] for meas in measures for c in meas],
        "bars": [len(meas) for meas in measures],
        "voicings": [c[2] for meas in measures for c in meas],
        "xml": xml(k, t, measures),
    }
k = os.environ["PROBE_EXAMPLE"]
print(json.dumps({key: one(key) for key in m.E} if k == "*" else one(k)))
`;

const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
export const needsPython = {
  skip: version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false,
};

// Every example at once, keyed by name: one Python run instead of one per example.
export const allExamples = () => example("*");

export function example(key) {
  const run = spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: { ...process.env, MSCORE: "/usr/bin/false", PROBE_MODULE: script, PROBE_EXAMPLE: key },
  });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

// What MuseScore plays: the notes, without chord symbols (the audio is rendered from a copy
// without them) and without colours (which only change how the notes are drawn).
export const soundingNotes = (xml) =>
  xml.replace(/<harmony>.*?<\/harmony>/gs, "").replace(/ color="[^"]*"/g, "");

// The symbols of the blocks drawn in colour, in order.
export const highlighted = (blocks) =>
  blocks
    .filter(([, , rh, lh]) => [rh, lh].flat().some(Boolean))
    .map(([, symbol]) => symbol);
