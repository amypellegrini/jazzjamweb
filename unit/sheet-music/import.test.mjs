import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// The jazzjam-videos pipeline imports block-chords.py for its example data. Rendering belongs to
// running it as a script: an import that rendered would overwrite the site's assets. Python
// imports the module with every way it writes, deletes or runs a program made to fail (reads
// still work), and reports how many examples it found. The path arrives by environment variable
// and `sys.argv` is reset, so the module sees the empty argv of a real importer: with the path in
// argv, top-level render code filtering on `sys.argv[1:]` would match no example, render nothing
// and pass.
const script = path.join(import.meta.dirname, "../../scripts/sheet-music/block-chords.py");
const probe = `
import builtins, importlib.util, io, os, pathlib, shutil, subprocess, sys, tempfile
def refuse(name):
    def call(*args, **kwargs): raise AssertionError(f"{name} on import: {args!r}")
    return call
def patch(owner, names, label):
    for name in names:
        if hasattr(owner, name): setattr(owner, name, refuse(f"{label}.{name}"))
patch(subprocess, ["run", "Popen", "call", "check_call", "check_output", "getoutput", "getstatusoutput"], "subprocess")
patch(os, ["system", "popen", "mkdir", "makedirs", "rename", "renames", "replace", "remove", "unlink",
           "rmdir", "removedirs", "link", "symlink", "truncate", "mkfifo",
           "execv", "execve", "execvp", "execvpe", "posix_spawn", "posix_spawnp", "spawnv", "spawnve", "fork"], "os")
patch(shutil, ["copy", "copy2", "copyfile", "copytree", "copymode", "copystat", "move", "rmtree"], "shutil")
patch(tempfile, ["mkstemp", "mkdtemp", "mktemp", "NamedTemporaryFile", "TemporaryFile",
                 "SpooledTemporaryFile", "TemporaryDirectory"], "tempfile")
patch(pathlib.Path, ["write_text", "write_bytes", "mkdir", "touch", "unlink", "rmdir", "rename", "replace",
                     "symlink_to", "hardlink_to"], "pathlib.Path")
_open, _path_open, _os_open = builtins.open, pathlib.Path.open, os.open
def writes(mode): return any(c in str(mode) for c in "wax+")
def guarded_open(file, mode="r", *args, **kwargs):
    if writes(mode): refuse("open for write")(file, mode)
    return _open(file, mode, *args, **kwargs)
def guarded_path_open(self, mode="r", *args, **kwargs):
    if writes(mode): refuse("pathlib.Path.open for write")(self, mode)
    return _path_open(self, mode, *args, **kwargs)
def guarded_os_open(file, flags, *args, **kwargs):
    if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC):
        refuse("os.open for write")(file, flags)
    return _os_open(file, flags, *args, **kwargs)
builtins.open = io.open = guarded_open
pathlib.Path.open = guarded_path_open
os.open = guarded_os_open
sys.argv = ["importer"]
spec = importlib.util.spec_from_file_location("block_chords", os.environ["PROBE_MODULE"])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(len(module.E))
`;

// block-chords.py puts a backslash inside an f-string expression, a SyntaxError before Python
// 3.12, so these tests need that version or later; CI pins it with actions/setup-python. Without
// it the first test fails saying so, and the rest skip instead of failing on the SyntaxError.
const version = spawnSync("python3", ["-c", "import sys; print(*sys.version_info[:2])"], { encoding: "utf8" });
const [major, minor] = (version.stdout ?? "").trim().split(" ").map(Number);
const pythonProblem =
  version.status !== 0 ? "no python3 on PATH"
  : major < 3 || (major === 3 && minor < 12) ? `python3 is ${major}.${minor}`
  : null;
const needsPython = { skip: pythonProblem ? `needs python3 >= 3.12 (${pythonProblem})` : false };

test("python3 >= 3.12 is on PATH", () => {
  if (pythonProblem) assert.fail(`unit/sheet-music needs python3 >= 3.12 on PATH (${pythonProblem})`);
});

function importModule(file) {
  return spawnSync("python3", ["-B", "-c", probe], {
    encoding: "utf8",
    env: { ...process.env, MSCORE: "/usr/bin/false", PROBE_MODULE: file },
  });
}

test("importing block-chords.py loads the examples and renders nothing", needsPython, () => {
  const run = importModule(script);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(Number(run.stdout.trim()) > 0, `examples found: ${run.stdout}`);
});

// The probe bites: a module doing any one of these at import fails it. Targets sit in a throwaway
// directory, so a probe that stopped biting would still write nowhere that matters.
const sideEffects = {
  "subprocess.run": `import subprocess; subprocess.run(["true"])`,
  "subprocess.check_output": `import subprocess; subprocess.check_output(["true"])`,
  "subprocess.call": `import subprocess; subprocess.call(["true"])`,
  "os.system": `import os; os.system("true")`,
  "os.popen": `import os; os.popen("true")`,
  "os.mkdir": `import os; os.mkdir(os.path.join(DIR, "d"))`,
  "os.makedirs": `import os; os.makedirs(os.path.join(DIR, "d", "e"))`,
  "os.rename": `import os; os.rename(os.path.join(DIR, "src"), os.path.join(DIR, "dst"))`,
  "os.replace": `import os; os.replace(os.path.join(DIR, "src"), os.path.join(DIR, "dst"))`,
  "os.remove": `import os; os.remove(os.path.join(DIR, "src"))`,
  "os.unlink": `import os; os.unlink(os.path.join(DIR, "src"))`,
  "os.open for write": `import os; os.open(os.path.join(DIR, "f"), os.O_WRONLY | os.O_CREAT)`,
  "open for write": `open(os.path.join(DIR, "f"), "w")`,
  "open for append": `open(os.path.join(DIR, "src"), "a")`,
  "io.open for write": `import io; io.open(os.path.join(DIR, "f"), "wb")`,
  "shutil.copy": `import shutil; shutil.copy(os.path.join(DIR, "src"), os.path.join(DIR, "dst"))`,
  "shutil.move": `import shutil; shutil.move(os.path.join(DIR, "src"), os.path.join(DIR, "dst"))`,
  "shutil.rmtree": `import shutil; shutil.rmtree(os.path.join(DIR, "sub"))`,
  "tempfile.mkstemp": `import tempfile; tempfile.mkstemp(dir=DIR)`,
  "tempfile.NamedTemporaryFile": `import tempfile; tempfile.NamedTemporaryFile(dir=DIR)`,
  "tempfile.TemporaryDirectory": `import tempfile; tempfile.TemporaryDirectory(dir=DIR)`,
  "pathlib.Path.write_text": `import pathlib; pathlib.Path(DIR, "f").write_text("x")`,
  "pathlib.Path.write_bytes": `import pathlib; pathlib.Path(DIR, "f").write_bytes(b"x")`,
  "pathlib.Path.mkdir": `import pathlib; pathlib.Path(DIR, "d").mkdir()`,
  "pathlib.Path.touch": `import pathlib; pathlib.Path(DIR, "f").touch()`,
  "pathlib.Path.open for write": `import pathlib; pathlib.Path(DIR, "f").open("w")`,
};

function moduleDoing(body) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "import-probe-"));
  writeFileSync(path.join(dir, "src"), "x");
  const file = path.join(dir, "module.py");
  writeFileSync(file, `import os\nDIR = ${JSON.stringify(dir)}\n${body}\nE = {"example": None}\n`);
  return { dir, file };
}

for (const [name, body] of Object.entries(sideEffects)) {
  test(`the import probe refuses ${name}`, needsPython, () => {
    const { dir, file } = moduleDoing(body);
    try {
      const run = importModule(file);
      assert.notEqual(run.status, 0, `the probe let ${name} through`);
      assert.match(run.stderr, /on import/, run.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("the import probe lets a module read files", needsPython, () => {
  const { dir, file } = moduleDoing(`import json, pathlib
open(os.path.join(DIR, "src")).read(); pathlib.Path(DIR, "src").read_text(); os.listdir(DIR)`);
  try {
    const run = importModule(file);
    assert.equal(run.status, 0, run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
