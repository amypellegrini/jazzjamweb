import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// The jazzjam-videos pipeline imports block-chords.py for its example data. Rendering belongs to
// running it as a script: an import that rendered would overwrite the site's assets. Python
// imports the module with every way it writes or runs MuseScore made to fail, and reports how
// many examples it found. The path arrives by environment variable and `sys.argv` is reset, so
// the module sees the empty argv of a real importer: with the path in argv, top-level render code
// filtering on `sys.argv[1:]` would match no example, render nothing and pass.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const probe = `
import builtins, importlib.util, os, subprocess, sys
def refuse(name):
    def call(*args, **kwargs): raise AssertionError(f"{name} on import: {args!r}")
    return call
subprocess.run = subprocess.Popen = refuse("subprocess")
os.makedirs = os.replace = refuse("filesystem change")
_open = builtins.open
def guarded_open(file, mode="r", *args, **kwargs):
    if any(c in mode for c in "wax+"): refuse("write")(file, mode)
    return _open(file, mode, *args, **kwargs)
builtins.open = guarded_open
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(len(module.E))
`;

test("importing block-chords.py loads the examples and renders nothing", () => {
  const run = spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: { ...process.env, MSCORE: "/usr/bin/false", PROBE_MODULE: script },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(Number(run.stdout.trim()) > 0, `examples found: ${run.stdout}`);
});
