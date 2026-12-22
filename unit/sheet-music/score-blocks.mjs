// Chord symbols and blocks read from a rendered MusicXML score, for the tests that hold Part 4's
// scores to the owner's slash-chord ruling and its prose to what the scores show.
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACC = { "-2": "bb", "-1": "b", "0": "", "1": "#" };
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];
const spell = (step, alter) => step + ACC[alter ?? "0"];

export function blocks(xml) {
  const out = [];
  let current = null; // the symbol in force: a block without its own sounds under it
  for (const [, number, measure] of xml.matchAll(/<measure number="(\d+)"[^>]*>(.*?)<\/measure>/gs)) {
    const symbols = new Map(); // onset -> symbol written on it
    const onsets = new Map(); // onset -> notes sounding from it
    let time = 0;
    let onset = 0;
    for (const [el] of measure.matchAll(/<harmony>.*?<\/harmony>|<note[ >].*?<\/note>|<backup>.*?<\/backup>/gs)) {
      if (el.startsWith("<backup>")) { time -= Number(tag(el, "duration")); continue; }
      if (el.startsWith("<harmony>")) {
        const root = spell(tag(el, "root-step"), tag(el, "root-alter"));
        const bassStep = tag(el, "bass-step");
        const bass = bassStep && spell(bassStep, tag(el, "bass-alter"));
        const kind = el.match(/<kind text="([^"]*)"/)?.[1] ?? "";
        symbols.set(time, { root, bass, text: `${root}${kind}${bass ? `/${bass}` : ""}` });
        continue;
      }
      if (!el.includes("<chord/>")) { onset = time; time += Number(tag(el, "duration")); }
      if (el.includes("<rest/>")) continue;
      const step = tag(el, "step"), alter = tag(el, "alter") ?? "0", octave = Number(tag(el, "octave"));
      const notes = onsets.get(onset) ?? [];
      notes.push({ name: spell(step, alter), midi: octave * 12 + STEP[step] + Number(alter) });
      onsets.set(onset, notes);
    }
    for (const time of [...new Set([...symbols.keys(), ...onsets.keys()])].sort((a, b) => a - b)) {
      const written = symbols.get(time);
      if (written) current = written;
      const notes = onsets.get(time) ?? [];
      if (notes.length < 2 || !current) continue; // a melody note on its own is not a block
      const lowest = notes.reduce((a, b) => (b.midi < a.midi ? b : a));
      out.push({ measure: Number(number), symbol: current, named: Boolean(written), lowest: lowest.name });
    }
  }
  return out;
}

// The rule itself: what is wrong with each block of a score, if anything. `unnamed: false` reads
// only the blocks that carry a symbol, for a full-scale figure, which names only its coloured blocks.
export function misnamed(xml, { unnamed = true } = {}) {
  if (!/<bass>/.test(xml)) return []; // no slash chord in this score: the ruling does not apply
  return blocks(xml)
    .filter(({ named }) => named || unnamed)
    .filter(({ symbol, named, lowest }) =>
      named ? (lowest === symbol.root ? symbol.bass : symbol.bass !== lowest) : lowest !== symbol.root,
    )
    .map(({ measure, symbol, named, lowest }) =>
      named ? `m${measure} ${symbol.text} over ${lowest}` : `m${measure} unnamed block over ${lowest} under ${symbol.text}`,
    );
}

// Every chord symbol a score writes, as text: root, kind as the score prints it ("7(b9)" read as
// "7b9", "o7" as "dim7"), then "/bass" for a slash chord.
export function symbols(xml) {
  return [...xml.matchAll(/<harmony>.*?<\/harmony>/gs)].map(([el]) => {
    const root = spell(tag(el, "root-step"), tag(el, "root-alter"));
    const bassStep = tag(el, "bass-step");
    const printed = el.match(/<kind text="([^"]*)"/)?.[1] ?? "";
    const kind = { "7(b9)": "7b9", o7: "dim7" }[printed] ?? printed;
    return `${root}${kind}${bassStep ? `/${spell(bassStep, tag(el, "bass-alter"))}` : ""}`;
  });
}
