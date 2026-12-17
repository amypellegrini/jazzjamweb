import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// Builds one block-chords example in Python, without MuseScore, and returns its blocks and
// MusicXML. Each block: [melody, symbol, right-hand colours, left-hand colour], the colours
// resolved the way `build` resolves them (an override, else the default).
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const probe = `
import importlib.util, json, os, sys
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
k = os.environ["PROBE_EXAMPLE"]
t, measures = m.E[k]
def colours(c):
    rh = m.o(c).get("rh", m.default_color(c[2]))
    return [rh if isinstance(rh, list) else [rh] * len(c[2]), m.o(c).get("lh", m.default_color(c[2]))]
print(json.dumps({
    "blocks": [[c[2][0], c[1], *colours(c)] for meas in measures for c in meas],
    "xml": m.build(t, measures, lines=k in m.MULTI_LINE, bass=k in m.BASS_CLEF),
}))
`;

const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
export const needsPython = {
  skip: version.status !== 0 || major < 3 || (major === 3 && minor < 12) ? "needs python3 >= 3.12" : false,
};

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
