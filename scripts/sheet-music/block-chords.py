#!/usr/bin/env python3
"""Generate the block-chords examples: MusicXML -> SVG + MP3 via MuseScore 4.

The article's examples (which are also Part 1 of the course), then the course's Part 2 examples
on the minor 7th chord (keys containing `m7-`), its Part 3 examples on the dominant 7th chord
(keys containing `dom7-`), its Part 4 examples on the whole 2 5 1 (keys containing
`progression-`) and its Part 5 examples, the same runs descending (keys containing
`progression-descending-`) and the 2 5 1 passing tones on the 1 chord (`progression-two-five-one`)."""
import re, sys
STEP={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def pitch(n):
    m=re.fullmatch(r'([A-G])(bb|b|##|#)?(\d)',n); s,a,o=m.groups()  # bb: double flat (Ebb, Gbb); ##: double sharp
    alt={'bb':-2,'b':-1,'#':1,'##':2,None:0}[a]
    return f"<pitch><step>{s}</step>{f'<alter>{alt}</alter>' if alt else ''}<octave>{o}</octave></pitch>"
def acc(n):
    a = 'flat' if 'b' in n[1:] else 'sharp' if '#' in n else None
    return a
TYPES={1:'eighth',2:'quarter',3:'quarter',4:'half',6:'half',8:'whole'}
# Every block is drawn black unless an override colours it. A figure colours only the notes or
# chords its lesson text explains (`lit`, or per-block `rh`/`lh` overrides), never every passing tone
# (docs/course-style-guide.md, "Highlight only what the text explains"; amypellegrini/jazzjamweb#92).
# A figure that shows the full scale prints the chord that governs each bar on its first beat, then
# names only those coloured blocks (`scale_lit`, `full_scale`); a coloured approach is lit with its target.
# EXPLAINED_COLOR is the blue of those chords, and of `<strong class="explained">` in captions.
# Passing tones: any melody note outside the C6 chord tones.
CHORD_TONES = {'C', 'E', 'G', 'A'}
EXPLAINED_COLOR = '#2563EB'
def is_passing(rh): return bool(rh) and rh[0][:-1] not in CHORD_TONES
def notes(chord,dur,staff,voice,color=None):
    if not chord:  # empty hand: a rest for the duration
        return f"<note><rest/><duration>{dur}</duration><voice>{voice}</voice><type>{TYPES[dur]}</type><staff>{staff}</staff></note>"
    colors = color if isinstance(color, list) else [color] * len(chord)
    out=[]
    for i,n in enumerate(chord):
        color = colors[i]
        dot='<dot/>' if dur in (3,6) else ''
        out.append(f"<note{f' color=\"{color}\"' if color else ''}>{'<chord/>' if i else ''}{pitch(n)}<duration>{dur}</duration><voice>{voice}</voice><type>{TYPES[dur]}</type>{dot}<staff>{staff}</staff></note>")
    return ''.join(out)
def harmony(sym):
    if not sym: return ''
    sym, _, bass = sym.partition('/')   # slash chord: "Bbm7/Ab" plays Bbm7 over A-flat
    m=re.fullmatch(r'([A-G])(b|#)?(.*)',sym); r,a,k=m.groups()
    b=''
    if bass:
        bm=re.fullmatch(r'([A-G])(b|#)?',bass); balt={'b':-1,'#':1,None:0}[bm[2]]
        b=f"<bass><bass-step>{bm[1]}</bass-step>{f'<bass-alter>{balt}</bass-alter>' if balt else ''}</bass>"
    if k == '7b9':  # dominant seventh with a flattened ninth
        alt={'b':-1,'#':1,None:0}[a]
        return (f"<harmony><root><root-step>{r}</root-step>{f'<root-alter>{alt}</root-alter>' if alt else ''}</root>"
                f"<kind text=\"7(b9)\">dominant</kind>{b}<degree><degree-value>9</degree-value><degree-alter>-1</degree-alter>"
                f"<degree-type>add</degree-type></degree></harmony>")
    kind={'6':('major-sixth','6'),'dim7':('diminished-seventh','o7'),'maj9':('major-ninth','maj9'),'m7':('minor-seventh','m7'),'7':('dominant','7'),'maj7':('major-seventh','maj7'),'m7b5':('half-diminished','m7b5'),'':('major','')}[k]
    alt={'b':-1,'#':1,None:0}[a]
    return f"<harmony><root><root-step>{r}</root-step>{f'<root-alter>{alt}</root-alter>' if alt else ''}</root><kind text=\"{kind[1]}\">{kind[0]}</kind>{b}</harmony>"
def o(c): return c[4] if len(c) > 4 else {}  # optional per-chord overrides
def label(opts, staff=2):
    """Optional coloured text under the score, e.g. a step in a build-up sequence."""
    if 'text' not in opts: return ''
    words, color = opts['text']
    # Below the lowest staff: clear of chord symbols, so the steps line up on one baseline.
    return (f'<direction placement="below"><direction-type><words color="{color}" font-weight="bold">'
            f'{words}</words></direction-type><staff>{staff}</staff></direction>')
def black_stem(opts, xml):
    """A black stem ('stem': 'up' or 'down'), whatever the colour of the heads: MuseScore
    otherwise colours the stem as its top head."""
    if 'stem' not in opts: return xml
    return re.sub(r'(</type>(?:<dot/>)?)', rf'\1<stem color="#000000">{opts["stem"]}</stem>', xml)
def number(opts, xml):
    """A number under the chord (a scale degree), as a lyric on its first note."""
    if 'num' not in opts: return xml
    return xml.replace('</note>', f'<lyric number="1"><syllabic>single</syllabic><text>{opts["num"]}</text></lyric></note>', 1)
def one_staff(measures): return all(not c[3] for meas in measures for c in meas)
CLEF = {'G': '<sign>G</sign><line>2</line>', 'F': '<sign>F</sign><line>4</line>'}
def build(title, measures, lines=False, bass=False, fifths=0, breaks=None, clefs=None, straight=False):
    # measures: list of list of (dur, symbol, rh_notes(top first), lh_notes[, overrides])
    # overrides: {'rh': colour or per-note colours, 'lh': colour, 'text': (words, colour)}
    # clefs: {measure number: 'F' or 'G'}, a clef change on the left-hand staff from that measure.
    # straight: marks the score to be played in even eighths (see STRAIGHT below).
    # Right hand only (no left-hand note anywhere): one treble staff instead of the grand staff.
    single = one_staff(measures)
    staves = '<clef><sign>G</sign><line>2</line></clef>' if single else '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>' + ('<clef number="2"><sign>F</sign><line>4</line></clef>' if bass else '<clef number="2"><sign>G</sign><line>2</line></clef>')
    body=[]
    for mi,meas in enumerate(measures,1):
        attrs = f"<attributes><divisions>2</divisions><key><fifths>{fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>{staves}</attributes>" if mi==1 else ''
        if clefs and mi in clefs and not single and mi != 1:
            attrs += f'<attributes><clef number="2">{CLEF[clefs[mi]]}</clef></attributes>'
        rh=''.join(label(o(c), 1 if single else 2)+harmony(c[1])+black_stem(o(c), number(o(c), notes(c[2],c[0],1,1,o(c).get('rh')))) for c in meas)
        tot=sum(c[0] for c in meas)
        lh=''.join(notes(c[3],c[0],2,5,o(c).get('lh')) for c in meas)
        # Exercises: the ascending run on its own line, then the descending run + the final chord.
        # `breaks` names the measures that start a line instead, for longer examples.
        brk='<print new-system="yes"/>' if (mi in breaks if breaks is not None else lines and mi == 2) else ''
        bar='<barline location="right"><bar-style>light-heavy</bar-style></barline>' if mi==len(measures) else ''
        hands = rh if single else f'{rh}<backup><duration>{tot}</duration></backup>{lh}'
        body.append(f'<measure number="{mi}">{brk}{attrs}{(straight_tempo if straight else tempo) if mi==1 else ""}{hands}{bar}</measure>')
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
<part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>
<part id="P1">{''.join(body)}</part></score-partwise>'''
BPM = 92
tempo = f"<direction placement=\"above\"><direction-type><words/></direction-type><sound tempo=\"{BPM}\"/></direction>"
# Swing: the scores are written in even eighths and played swung, the eighth on the offbeat two
# thirds of the way into its beat (2:1, the triplet feel, as the JazzJam engine that renders the
# drills swings). Playback only, the notation never shows it: SWING sets both the audio MuseScore
# renders (swing_style) and the cursor timings (swung), so they move together.
SWING = 2 / 3
# Scores played in even (straight) eighths instead, because their lesson says so: add the
# example's key. The published MusicXML then carries the standard <swing><straight/></swing>, which
# is how whatever renders audio from that file (the drills) can tell. MuseScore ignores the mark.
STRAIGHT = set()
straight_tempo = tempo.replace(f'<sound tempo="{BPM}"/>', f'<sound tempo="{BPM}"><swing><straight/></swing></sound>')
def swung(eighths):
    """When a moment of the score, counted in eighths from its start, sounds. Every bar is a whole
    number of beats, and nothing in the scores is shorter than an eighth, so only odd ones move."""
    return eighths - 1 + 2 * SWING if eighths % 2 else eighths
def swing_style():
    """The MuseScore style that swings a score's playback (it ignores <swing> in MusicXML)."""
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n<museScore version="4.40"><Style><swingUnit>eighth</swingUnit>'
            f'<swingRatio>{round(SWING * 100)}</swingRatio></Style></museScore>\n')
def oct_down(n): return n[:-1]+str(int(n[-1])-1)
def blk(d,sym,rh): return (d,sym,rh,[oct_down(rh[0])])
E={}
BLACK, BLUE = {'rh': None, 'lh': None}, {'rh': EXPLAINED_COLOR, 'lh': EXPLAINED_COLOR}
def lit(measures, chords=(), melodies=()):
    """Colour only the blocks the text explains, both hands: those whose chord symbol is in
    `chords`, or whose melody note (`G#5`) is in `melodies`; every other block black."""
    return [[b[:4] + (BLUE if b[1] in chords or (b[2] and b[2][0] in melodies) else BLACK,) for b in meas]
            for meas in measures]
def is_lit(b):
    rh = o(b).get('rh')
    return bool(o(b).get('lh')) or any(rh if isinstance(rh, list) else [rh])
def named_where_lit(measures):
    """Only the coloured blocks keep their chord symbol: the symbol of every plain block is
    dropped. Notes and colours stay."""
    return [[(b[0], b[1] if is_lit(b) else None) + tuple(b[2:]) for b in meas] for meas in measures]
def governed(measures, chord):
    """The chord that governs the scale, printed once on the first beat of every bar. A coloured
    block on the first beat keeps its own symbol in that slot. Notes and colours stay."""
    return [[(b[0], b[1] if is_lit(b) else chord) + tuple(b[2:]) if i == 0 else b for i, b in enumerate(meas)]
            for meas in measures]
def full_scale(measures, governing):
    """Chord symbols on a full-scale figure (docs/course-style-guide.md; amypellegrini/jazzjamweb#92,
    sign-off 21-12-2026): the chord that governs the bar once, on its first beat; after that, a
    symbol only on the coloured blocks. A figure colours an approach together with its target."""
    return governed(named_where_lit(measures), governing)
def scale_lit(measures, governing, chords=(), melodies=()):
    """`lit` for a full-scale figure: the same colouring, with the symbols of `full_scale`."""
    return full_scale(lit(measures, chords, melodies), governing)
# Build-up steps, colour-coded: melody, then the chord tones beneath it, then the doubling.
MELODY, CHORD, DOUBLE = '#C2255C', '#2F9E44', '#7048E8'
E['basic-shape']=("The basic shape",[
 [(8,'C6',['C5'],[], {'rh':[MELODY], 'text':('1. Melody', MELODY)})],
 [(8,None,['C5','A4','G4','E4'],[], {'rh':[MELODY,CHORD,CHORD,CHORD], 'text':('2. Chord tones below', CHORD)})],
 # One treble staff: the left-hand doubling (C4) sits on a ledger line under the right hand.
 [(8,None,['C5','A4','G4','E4','C4'],[], {'rh':[MELODY,CHORD,CHORD,CHORD,DOUBLE],
   'text':('3. Double in left hand', DOUBLE)})]])
# The same block built from the bottom up: the left-hand root, the chord tones stacked above it,
# then the melody doubled on top. Same colours as the basic shape, so the two read as one block.
E['basic-shape-from-below']=("The basic shape, from below",[
 [(8,'C6',['C4'],[], {'rh':[DOUBLE], 'text':('1. Root in left hand', DOUBLE)})],
 [(8,None,['A4','G4','E4','C4'],[], {'rh':[CHORD,CHORD,CHORD,DOUBLE], 'text':('2. Chord tones above', CHORD)})],
 [(8,None,['C5','A4','G4','E4','C4'],[], {'rh':[MELODY,CHORD,CHORD,CHORD,DOUBLE],
   'text':('3. Melody on top', MELODY)})]])
# Exercise: the C6 block in each of its positions, the melody on C, E, G and A, up to the top C and
# back down, one block per beat. Plain black, chord symbol on the first block only.
PLAIN = {'rh': [None] * 4, 'lh': None}
def ex_blk(sym, rh, d=2): return (d, sym, rh, [oct_down(rh[0])], PLAIN)
C6_POS = {'C': ['C5','A4','G4','E4'], 'E': ['E5','C5','A4','G4'], 'G': ['G5','E5','C5','A4'],
          'A': ['A5','G5','E5','C5'], "C'": ['C6','A5','G5','E5']}
E['c6-positions']=("C6 in every position",[
 [ex_blk('C6', C6_POS['C'])] + [ex_blk(None, C6_POS[n]) for n in 'EGA'],
 [ex_blk(None, C6_POS[n]) for n in ["C'", 'A', 'G', 'E']],
 [ex_blk(None, C6_POS['C'], 8)]])
# Lesson 3's text is about the passing tones themselves: "whenever the melody hits a passing tone,
# voice it as G7b9", so every G7b9 is lit (desk check of amypellegrini/jazzjamweb#92, 18-12-2026).
E['diminished']=("Diminished",scale_lit([[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'G7b9',['D5','B4','Ab4','F4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7b9',['F5','D5','B4','Ab4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G7b9',['Ab5','F5','D5','B4']),
 blk(1,'C6',['A5','G5','E5','C5']), blk(1,'G7b9',['B5','Ab5','F5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]], 'C6', {'G7b9'}))
# "On D the block is voiced D-E-G-B-D, and on B it is voiced B-D-E-G-B": the two Cmaj9 are lit.
E['rootless-major-ninth']=("Rootless major ninth",scale_lit([[
 blk(2,'C6',['C5','A4','G4','E4']), blk(2,'Cmaj9',['D5','B4','G4','E4']),
 blk(2,'C6',['E5','C5','A4','G4']), blk(2,None,['G5','E5','C5','A4'])],
 [blk(2,None,['A5','G5','E5','C5']), blk(2,'Cmaj9',['B5','G5','E5','D5']),
 blk(4,'C6',['C6','A5','G5','E5'])]], 'C6', {'Cmaj9'}))
# "Rootless Cmaj9 on D and B, and G7 on F. Keep the A-flat [...] harmonised as G7b9": those four.
E['dominant-seventh']=("Dominant seventh",scale_lit([[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'Cmaj9',['D5','B4','G4','E4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G7b9',['Ab5','F5','D5','B4']),
 blk(1,'C6',['A5','G5','E5','C5']), blk(1,'Cmaj9',['B5','G5','E5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]], 'C6', melodies={'D5','F5','Ab5','B5'}))
# The text explains each approach: "G#m7 into Am7 and B6 into C6", so only those four blocks are lit.
E['chromatic']=("Chromatic",scale_lit([[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'Cmaj9',['D5','B4','G4','E4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G#m7',['G#5','F#5','D#5','B4']),
 blk(1,'Am7',['A5','G5','E5','C5']), blk(1,'B6',['B5','G#5','F#5','D#5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]], 'C6', melodies={'G#5','A5','B5','C6'}))

# 2 5 1: chord tones C, E, G on C6 (the I); the 2nd, 4th and 7th degrees (D, F, B) on G7, the
# dominant of the 5th degree; the 6th degree (A) on Dm7, the ii. Each inverted to put the melody on
# top. The bebop scale's extra note, spelled G-sharp, approaches Dm7 chromatically from a half step
# below: C#m7. The text before this figure introduces that C#m7, so only C#m7 and the Dm7 it
# approaches are lit (amypellegrini/jazzjamweb#92).

E['two-five-one']=("2 5 1 passing tones", scale_lit([[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'G7',['D5','B4','G4','F4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'C#m7',['G#5','E5','C#5','B4']),
 blk(1,'Dm7',['A5','F5','D5','C5']), blk(1,'G7',['B5','G5','F5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]], 'C6', {'C#m7', 'Dm7'}))

# Block voicings by melody note (right hand top-first; the left hand doubles the top note).
V = {
 'C': ['C5','A4','G4','E4'], "C'": ['C6','A5','G5','E5'], 'E': ['E5','C5','A4','G4'],
 'G': ['G5','E5','C5','A4'], 'A': ['A5','G5','E5','C5'],
 'D.maj9': ['D5','B4','G4','E4'], 'B.maj9': ['B5','G5','E5','D5'],
 'D.dim': ['D5','B4','Ab4','F4'], 'F.dim': ['F5','D5','B4','Ab4'], 'Ab.dim': ['Ab5','F5','D5','B4'], 'B.dim': ['B5','Ab5','F5','D5'],
 'D.G7': ['D5','B4','G4','F4'], 'F.G7': ['F5','D5','B4','G4'], 'B.G7': ['B5','G5','F5','D5'], 'A.Dm7': ['A5','F5','D5','C5'],
 'G#.C#m7': ['G#5','E5','C#5','B4'],  # Dm7's C-D-F-A voicing a half step lower
 'Ab.m7': ['Ab5','Gb5','Eb5','Cb5'], 'G#.m7': ['G#5','F#5','D#5','B4'], 'B.6': ['B5','G#5','F#5','D#5'], 'Ab.Bbm7': ['Ab5','F5','Db5','Bb4'], 'F.Bbm7': ['F5','Db5','Bb4','Ab4'],
}
def run(steps, dur):
    """Blocks for a list of (voicing, chord symbol) steps, each `dur` eighths long."""
    return [blk(dur, sym, V[v]) for v, sym in steps]
def bars_of(blocks):
    out, cur, used = [], [], 0
    for b in blocks:
        if used + b[0] > 8: out.append(cur); cur, used = [], 0
        cur.append(b); used += b[0]
    return out + [cur] if cur else out

# Chromatic, descending: B no longer approaches anything by a half step, so it falls back to the
# rootless Cmaj9; A-flat now approaches G from above, so it takes G's voicing (C6 over its fifth,
# read as Am7/G) a half step higher: Bbm7/Ab. Likewise F approaches E from above, so it takes E's
# voicing (C6 over E, read as Am7/E) a half step higher: Bbm7/F.
CHROM_DOWN = [("C'",'C6'), ('B.maj9','Cmaj9'), ('A','C6'), ('Ab.Bbm7','Bbm7/Ab'),
              ('G','Am7/G'), ('F.Bbm7','Bbm7/F'), ('E','Am7/E'), ('D.maj9','Cmaj9')]
# The text explains the two approaches from above, so only Bbm7/Ab, Am7/G, Bbm7/F and Am7/E are lit.
E['chromatic-descending']=("Chromatic, descending", scale_lit(bars_of(run(CHROM_DOWN, 1)) + [[blk(8,'C6',V['C'])]],
                                                              'C6', {'Bbm7/Ab', 'Am7/G', 'Bbm7/F', 'Am7/E'}))
# 2 5 1, descending: every note keeps its ascending chord except A-flat, which now approaches G
# from above with the descending chromatic voicing, named for the C6/G it approaches: Db6/Ab (the
# same notes as the chromatic section's Bbm7/Ab). The text explains that approach, so only Db6/Ab
# and C6/G are lit (amypellegrini/jazzjamweb#92).
TFO_DOWN = [("C'",'C6'), ('B.G7','G7'), ('A.Dm7','Dm7'), ('Ab.Bbm7','Db6/Ab'),
            ('G','C6/G'), ('F.G7','G7'), ('E','C6'), ('D.G7','G7')]
E['two-five-one-descending']=("2 5 1 passing tones, descending",
                              scale_lit(bars_of(run(TFO_DOWN, 1)) + [[blk(8,'C6',V['C'])]], 'C6', {'Db6/Ab', 'C6/G'}))

# Detail figures: the chords the text spells out or compares, shown side by side, half or whole
# notes. Spelled chords (no melody) sit in the right hand alone; blocks keep the left-hand doubling.
def chord(d, sym, notes_, opts=BLACK): return (d, sym, notes_, [], opts)
# Barry Harris's sixth-diminished scale (the C major bebop scale), melody only: in eighth notes the
# C6 chord tones fall on the beat and the passing tones on the offbeats. The text is about those
# passing tones, "D, F, A-flat and B", so they are lit (desk check of #92, 18-12-2026).
# C6 governs both bars, so it is printed on the first beat of each.
E['sixth-diminished-scale'] = ("The sixth-diminished scale", governed(lit([
 [(1, None, [n], [])
  for n in ['C4','D4','E4','F4','G4','Ab4','A4','B4']], [chord(8, None, ['C5'])]],  # from middle C
 melodies={'D4','F4','Ab4','B4'}), 'C6'))
# Building up: the whole scale in the left hand, an octave below where the melody will be, and the
# right hand adding the C6 block only on the chord tones (rests on the passing tones).
def lh_only(n): return (1, None, [], [n], BLACK)
E['scale-chord-tones'] = ("Scale in the left hand, C6 on the chord tones", governed([
 [(blk(1, None, V[n]) + (BLACK,)) if n in V else lh_only(n + '4')
  for n in ['C','D','E','F','G','Ab','A','B']], [blk(8, None, V["C'"]) + (BLACK,)]], 'C6'))
# C6 (green, the chord-tone colour of the basic shape) against B°7 (blue) voiced from D4, the
# inversion closest to C6: each note sits a step from a C6 note. Then the scale, each note in the
# colour of the chord it belongs to.
GREEN = {'rh': CHORD, 'lh': CHORD}
E['detail-c6-bdim7'] = ("C6 and B°7", [
 [chord(8, 'C6', ['A4','G4','E4','C4'], GREEN)], [chord(8, 'G7b9', ['B4','Ab4','F4','D4'], BLUE)],
 [chord(1, None, [n], BLUE if is_passing([n]) else GREEN) for n in ['C4','D4','E4','F4','G4','Ab4','A4','B4']]])
# Ascending from D4, each chord stacked from the next note up: D°7, F°7, A♭°7, B°7.
# G7(b9) resolving to C6: the B°7 notes (D-F-Ab-B) over a G bass are G7(b9) without its root,
# so the diminished chord resolves to C6 just as the dominant does. Grand staff, bass in F clef.
E['detail-g7b9-c6'] = ("G7(b9) to C6", [
 [(4, 'G7b9', ['B4','Ab4','F4','D4'], ['G2'], BLACK),
  (4, 'C6', ['C5','A4','G4','E4'], ['C3'], BLACK)]])
BASS_CLEF = {'detail-g7b9-c6'}  # grand staff with the left hand in F clef
# Ascending from D4, each chord stacked from the next note up and spelled as its own chord, in
# minor thirds from its root: D°7 D-F-Ab-Cb, F°7 F-Ab-Cb-Ebb, A♭°7 Ab-Cb-Ebb-Gbb, B°7 B-D-F-Ab.
E['detail-dim-names'] = ("Four names for one diminished chord", [
 [chord(4, 'Ddim7', ['Cb5','Ab4','F4','D4']), chord(4, 'Fdim7', ['Ebb5','Cb5','Ab4','F4'])],
 [chord(4, 'Abdim7', ['Gbb5','Ebb5','Cb5','Ab4']), chord(4, 'Bdim7', ['Ab5','F5','D5','B4'])]])
# Cmaj9 with its root (in red: the text drops it), then without it: the rootless shape E-G-B-D.
ROOT_RED = '#E03131'
E['detail-rootless'] = ("Rootless major ninth", [
 [chord(4, 'Cmaj9', ['D5','B4','G4','E4','C4'], {'rh': [None] * 4 + [ROOT_RED], 'lh': None}), chord(4, 'Cmaj9', ['D5','B4','G4','E4'], {**BLACK, 'text': ('Rootless', '#000000')})]])
# The two passing shapes spelled out on one treble staff: rootless Cmaj9 (E-G-B-D) and G7 with F on top and below (F-G-B-D-F).
E['detail-g7-maj9'] = ("Rootless Cmaj9 and G7", [[chord(4, 'Cmaj9', ['D5','B4','G4','E4']), chord(4, 'G7', ['F5','D5','B4','G4','F4'])]])
# Ascending, so the approach to A is spelled with sharps: G#m7, not Abm7.
E['detail-chromatic-up'] = ("Chromatic approaches from below", [
 [blk(4, 'G#m7', V['G#.m7']), blk(4, 'Am7', V['A'])], [blk(4, 'B6', V['B.6']), blk(4, 'C6', V["C'"])]])
E['detail-chromatic-down'] = ("Chromatic approaches from above", [
 [blk(4, 'Bbm7/Ab', V['Ab.Bbm7']), blk(4, 'Am7/G', V['G'])], [blk(4, 'Bbm7/F', V['F.Bbm7']), blk(4, 'Am7/E', V['E'])]])
# In ascending order of the melody note: D, F, A, B.
E['detail-two-five-one-voicings'] = ("G7 and Dm7 inversions", [
 [blk(4, 'G7', V['D.G7']), blk(4, 'G7', V['F.G7'])], [blk(4, 'Dm7', V['A.Dm7']), blk(4, 'G7', V['B.G7'])]])
E['detail-two-five-one-cadence'] = ("A 2 5 1 at the top of the scale", [
 [blk(4, 'Dm7', V['A.Dm7']), blk(4, 'G7', V['B.G7'])], [blk(8, 'C6', V["C'"])]])
# The chromatic approach to Dm7: its A-on-top voicing a half step lower, C#m7 with G# on top.
E['detail-two-five-one-chromatic'] = ("C#m7 approaching Dm7", [
 [blk(4, 'C#m7', V['G#.C#m7']), blk(4, 'Dm7', V['A.Dm7'])]])

# A score without the blue: blue becomes black, other colours stay. The course figures no longer
# need it (blocks are black unless lit); jazzjam-videos imports it for its own frames.
def unhighlight(measures):
    def clear(col):
        if isinstance(col, list): return [None if x == EXPLAINED_COLOR else x for x in col]
        return None if col == EXPLAINED_COLOR else col
    return [[c[:4] + ({**o(c), 'rh': clear(o(c).get('rh')), 'lh': clear(o(c).get('lh'))},) for c in meas]
            for meas in measures]

# Exercises: each technique up the C bebop scale and back down, one block per eighth note.
def up_down(up, down):
    """Plain black, and only the opening C6 named: the voicings are explained in the text."""
    blocks = [(d, sym if i == 0 else None, rh, lh, PLAIN) for i, (d, sym, rh, lh, *_) in enumerate(run(up + down, 1))]
    return bars_of(blocks) + [[(8, None, V['C'], [oct_down(V['C'][0])], PLAIN)]]
DIM_UP = [('C','C6'),('D.dim','G7b9'),('E','C6'),('F.dim','G7b9'),('G','C6'),('Ab.dim','G7b9'),('A','C6'),('B.dim','G7b9')]
DIA_UP = [('C','C6'),('D.maj9','Cmaj9'),('E','C6'),('F.G7','G7'),('G','C6'),('Ab.dim','G7b9'),('A','C6'),('B.maj9','Cmaj9')]
CHR_UP = [('C','C6'),('D.maj9','Cmaj9'),('E','C6'),('F.G7','G7'),('G','C6'),('G#.m7','G#m7'),('A','Am7'),('B.6','B6')]
TFO_UP = [('C','C6'),('D.G7','G7'),('E','C6'),('F.G7','G7'),('G','C6'),('Ab.dim','G7b9'),('A.Dm7','Dm7'),('B.G7','G7')]
top = [("C'",'C6')]
desc = lambda up: top + list(reversed(up[1:]))   # same voicings as ascending, top C down to D
# Exercise: the left-hand scale with C6 on the chord tones (Example 4), up and back down.
# Plain black like the other exercises, chord symbol on the first block only.
def lh_step(n, first=False):
    if n in V: return blk(1, 'C6' if first else None, V[n]) + (PLAIN,)
    return (1, None, [], [n + ('5' if n == "C'" else '4')], PLAIN)
E['exercise-scale-chord-tones'] = ("Exercise: scale in the left hand", [
 [lh_step(n, i == 0) for i, n in enumerate(['C','D','E','F','G','Ab','A','B'])],
 [lh_step(n) for n in ["C'",'B','A','Ab','G','F','E','D']],
 [(8, None, V['C'], [oct_down(V['C'][0])], PLAIN)]])
E['exercise-diminished'] = ("Exercise: diminished", up_down(DIM_UP, desc(DIM_UP)))
E['exercise-diatonic']   = ("Exercise: diatonic",   up_down(DIA_UP, desc(DIA_UP)))
E['exercise-chromatic']  = ("Exercise: chromatic",  up_down(CHR_UP, CHROM_DOWN))
E['exercise-two-five-one'] = ("Exercise: 2 5 1",    up_down(TFO_UP, desc(TFO_UP)))

# ---- Course Part 2: harmonising a minor 7th chord ---------------------------------------------
# Dm7, the 2 chord of the 2 5 1 in C that Part 1 ends on, in D Dorian. No bebop scale here: that
# folds the 2 chord into its dominant, while block chords keep Dm7 a chord in its own right, its
# chord tones harmonised differently from its passing tones: Dm7 voicings on D, F, A and C, other
# chords (A7(b9) and D dim7, Am7, G7 on B, C#m7) only on the passing tones in between. The
# material is the "group of 7", the mode from the root up to the seventh, D E F G A B C. In
# eighth notes the chord tones D, F, A, C fall on the beat and the passing tones E, G, B between
# them, both ascending and (from C) descending; the last note fills its beat.
M7_TONES = {'D', 'F', 'A', 'C'}
def m7_passing(n): return n[:-1] not in M7_TONES
# Block voicings by melody note, top first; the left hand doubles the top note an octave lower.
M = {
 'D': ['D5','C5','A4','F4'], 'F': ['F5','D5','C5','A4'], 'A': ['A5','F5','D5','C5'],
 'C': ['C6','A5','F5','D5'], "D'": ['D6','C6','A5','F5'],
 # Diminished: E and G sit in E-G-Bb-C#, the rootless A7(b9), D minor's own dominant; B is not
 # in that chord and takes the diminished chord on Dm7's root, D-F-Ab-B (D dim7), which keeps D
 # and F in place.
 'E.dim': ['E5','C#5','Bb4','G4'], 'G.dim': ['G5','E5','C#5','Bb4'], 'B.dim': ['B5','Ab5','F5','D5'],
 # Diatonic: Am7 (A-C-E-G), the minor 7th on the mode's fifth degree, on E and G; B is not in Am7
 # and takes G7 (G-B-D-F).
 'E.Am7': ['E5','C5','A4','G4'], 'G.Am7': ['G5','E5','C5','A4'], 'B.G7': ['B5','G5','F5','D5'],
 # Chromatic, from below: the target's Dm7 voicing a half step lower, a C#m7.
 'E.C#m7': ['E5','C#5','B4','G#4'],   # F's voicing (A-C-D-F) down a half step
 'B.C#m7': ['B5','G#5','E5','C#5'],   # C's voicing (D-F-A-C) down a half step
}
def m_blk(d, sym, v, plain=True):
    """A Part 2 block, black: a figure lights what its text explains with `hl` or `lit`. `plain` is
    kept for existing callers (jazzjam-videos passes it) and changes nothing."""
    return blk(d, sym, M[v]) + (BLACK,)
def m_run(steps, dur, plain=True): return [m_blk(dur, sym, v) for v, sym in steps]
def group_bar(steps, plain=True):
    """One group of 7 in a bar: six eighth notes, then the seventh note held for the last beat."""
    return m_run(steps[:-1], 1) + m_run(steps[-1:], 2)

# The Dm7 block on its own, a whole note: melody D on top, D-F-A-C-D, the melody doubled an octave
# lower (on one treble staff, like the C6 basic shape).
E['detail-m7-block'] = ("The Dm7 block chord", [[chord(8, 'Dm7', ['D5','C5','A4','F4','D4'])]])
E['m7-positions'] = ("Dm7 in every position", [
 [ex_blk('Dm7', M['D'])] + [ex_blk(None, M[n]) for n in 'FAC'],
 [ex_blk(None, M[n]) for n in ["D'", 'C', 'A', 'F']],
 [ex_blk(None, M['D'], 8)]])

# The group of 7, melody only, from the D above middle C: ascending to the seventh, then descending
# from it. Plain.
M7_GROUP = ['D4','E4','F4','G4','A4','B4','C5']
def melody_bar(ns, sym=None):
    return [(2 if i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLACK)
            for i, n in enumerate(ns)]
# The D Dorian mode on its own, D4 to C5 (no octave D): note heads only (no stems, no time signature),
# played at the pace of quarter notes. All seven notes in one bar, so no bar line breaks the scale.
E['m7-dorian'] = ("The D Dorian mode", [[(2, None, [n], [], BLACK) for n in M7_GROUP]])
STEMLESS = {'m7-dorian': 7, 'm7-group-tones': 7}  # key -> quarter notes in its one bar
def stemless(xml, beats):
    xml = re.sub(r'(</type>(?:<dot/>)?)', r'\1<stem>none</stem>', xml)
    return xml.replace('<time><beats>4</beats>', f'<time print-object="no"><beats>{beats}</beats>', 1)
# The group of 7 sorted into its two kinds of note: the Dm7 chord tones (green, as the chord tones
# of the basic shape) and the passing tones (blue). No labels: the caption names the colours.
# Note heads only.
E['m7-group-tones'] = ("Chord tones and passing tones", [[
    (2, None, [n], [], {'rh': [EXPLAINED_COLOR if m7_passing(n) else CHORD], 'lh': None}) for n in M7_GROUP]])
E['m7-group-of-7'] = ("The D Dorian group of 7", governed([melody_bar(M7_GROUP), melody_bar(M7_GROUP[::-1])], 'Dm7'))
# The ascending group with brackets under the two half steps from a passing tone up to a chord
# tone: E to F, and B to C.
E['m7-group-half-steps'] = ("Half steps in the D Dorian group of 7", governed([melody_bar(M7_GROUP)], 'Dm7'))
# The group in the left hand, an octave below the melody; Dm7 blocks on the chord tones only.
def m_lh_bar(ns, sym=None):
    """`ns` are left-hand notes: a chord tone takes its block above it, a passing tone stands alone."""
    out = []
    for i, n in enumerate(ns):
        d = 2 if i == len(ns) - 1 else 1
        if m7_passing(n): out.append((d, None, [], [n], PLAIN))
        else: out.append(blk(d, sym if i == 0 else None, M[n[:-1]]) + (PLAIN,))
    return out
E['m7-group-chord-tones'] = ("Group of 7 in the left hand, Dm7 on the chord tones", governed([m_lh_bar(M7_GROUP)], 'Dm7'))
E['exercise-m7-group-chord-tones'] = ("Exercise: group of 7 in the left hand", [
 m_lh_bar(M7_GROUP, 'Dm7'), m_lh_bar(M7_GROUP[::-1])])

M7_DIM = [('D','Dm7'),('E.dim','A7b9'),('F','Dm7'),('G.dim','A7b9'),('A','Dm7'),('B.dim','Ddim7'),('C','Dm7')]
# "A7b9 on E and G and D dim7 on B": those three blocks are lit (desk check of #92, 18-12-2026).
E['m7-diminished'] = ("Diminished, on Dm7", scale_lit([group_bar(M7_DIM)], 'Dm7', melodies={'E5','G5','B5'}))
# The dominant-tonic resolution with its bass written out: the left hand plays the roots, single
# notes A2 to D3, under the rootless A7(b9) and the Dm7 it resolves to.
E['detail-m7-dominant-tonic'] = ("A7(b9) resolving to Dm7", [
 [(4, 'A7b9', ['C#5','Bb4','G4','E4'], ['A2'], {**BLACK, 'text': ('V', CHORD)}),
  (4, 'Dm7', ['D5','C5','A4','F4'], ['D3'], {**BLACK, 'text': ('i', CHORD)})]])
BASS_CLEF |= {'detail-m7-dominant-tonic'}
# D dim7 on B next to the Dm7 it leads to: D and F, shared by both chords, highlighted; B and Ab
# move a half step up to C and A.
SHARED = '#C2255C'
E['detail-m7-ddim-dm7'] = ("D dim7 and its Dm7 target", [
 [chord(4, 'Ddim7', ['B4','Ab4','F4','D4'], {'rh': [None, None, SHARED, SHARED], 'lh': None}),
  chord(4, 'Dm7', ['C5','A4','F4','D4'], {'rh': [None, None, SHARED, SHARED], 'lh': None})]])

# The D Dorian mode as note heads, with Am7 (A-C-E-G) stacked on its fifth degree, A.
# Each note numbered as a degree of the mode, and a bracket from D to A marks the fifth between them.
def degree(i, opts): return {**opts, 'num': str(i + 1)}
# Brackets under the numbers, drawn into the SVG after rendering (MuseScore places a bracket
# line by beat, so its ends miss the note heads): key -> (first, last) numbered chord, from 0.
BRACKETS = {'m7-dorian-am7': [(0, 4)], 'm7-c-diatonic': [(0, 5)], 'm7-group-half-steps': [(1, 2), (5, 6)]}
E['m7-dorian-am7'] = ("Am7 on the fifth degree of D Dorian", [[
    (2, 'Am7' if n == 'A4' else None, ['G5','E5','C5','A4'] if n == 'A4' else [n], [],
     degree(i, {'rh': [EXPLAINED_COLOR] * 4, 'lh': None} if n == 'A4' else BLACK))
    for i, n in enumerate(M7_GROUP)]])
# The diatonic seventh chords of C major, note heads only, Am7 highlighted.
C_DIATONIC = [('Cmaj7', ['B4','G4','E4','C4']), ('Dm7', ['C5','A4','F4','D4']), ('Em7', ['D5','B4','G4','E4']),
              ('Fmaj7', ['E5','C5','A4','F4']), ('G7', ['F5','D5','B4','G4']), ('Am7', ['G5','E5','C5','A4']),
              ('Bm7b5', ['A5','F5','D5','B4'])]
E['m7-c-diatonic'] = ("The diatonic seventh chords of C major", [[
    (2, sym, ns, [], degree(i, {'rh': [EXPLAINED_COLOR] * 4, 'lh': None} if sym == 'Am7' else BLACK))
    for i, (sym, ns) in enumerate(C_DIATONIC)]])
# Dm7 next to Am7, half notes in one compact bar: A and C, the tones both chords share, highlighted.
E['detail-m7-dm7-am7'] = ("Dm7 and Am7", [
 [chord(4, 'Dm7', ['C5','A4','F4','D4'], {'rh': [SHARED, SHARED, None, None], 'lh': None, 'stem': 'up'}),
  chord(4, 'Am7', ['G5','E5','C5','A4'], {'rh': [None, None, SHARED, SHARED], 'lh': None})]])
STEMLESS.update({'m7-dorian-am7': 7, 'm7-c-diatonic': 7})
def hl(steps, lit):
    """A group of 7 bar: `steps` are (voicing key or None for a lone melody note, symbol, melody);
    blocks whose melody is in `lit` are highlighted blue, the rest plain."""
    out = []
    for i, (v, sym, n) in enumerate(steps):
        d = 2 if i == len(steps) - 1 else 1
        color = EXPLAINED_COLOR if n in lit else None
        if not v:  # skipped in the right hand: the left hand alone keeps the melody line
            out.append((d, sym, [], [n + '4'], {'lh': color}))
            continue
        rh = M[v]
        out.append((d, sym, rh, [oct_down(rh[0])], {'rh': [color] * len(rh), 'lh': color}))
    return out
# The group with Am7 on E and G (highlighted); A keeps Dm7, and B is not harmonised yet, so
# skipped in the right hand.
E['m7-group-am7'] = ("Am7 on E and G", full_scale([hl(
    [('D','Dm7','D'),('E.Am7','Am7/E','E'),('F','Dm7/F','F'),('G.Am7','Am7/G','G'),('A','Dm7/A','A'),(None,None,'B'),('C','Dm7/C','C')],
    {'E','G'})], 'Dm7'))
# The same, now with G7 over B on the sixth degree (highlighted).
E['m7-group-g7'] = ("G7 on B", full_scale([hl(
    [('D','Dm7','D'),('E.Am7','Am7/E','E'),('F','Dm7/F','F'),('G.Am7','Am7/G','G'),('A','Dm7/A','A'),('B.G7','G7/B','B'),('C','Dm7/C','C')],
    {'B'})], 'Dm7'))
M7_DIA = [('D','Dm7'),('E.Am7','Am7'),('F','Dm7'),('G.Am7','Am7'),('A','Dm7'),('B.G7','G7'),('C','Dm7')]

# Chromatic, ascending: E and B sit a half step below F and C, so each takes its target's Dm7
# voicing a half step lower, a C#m7 under the melody note. G is a whole step from A: it keeps Am7.
M7_CHR_UP = [('D','Dm7'),('E.C#m7','C#m7/E'),('F','Dm7/F'),('G.Am7','Am7'),('A','Dm7'),('B.C#m7','C#m7/B'),('C','Dm7/C')]
# Descending, no passing tone sits a half step above its target (B-A, G-F and E-D are whole
# steps), so the technique does not apply: every passing tone falls back to its diatonic voicing.
M7_CHR_DOWN = list(reversed(M7_DIA))
# Each approach on its own, then G: a whole step below A, it keeps Am7 (Am7/G up to Dm7/A).
E['detail-m7-chromatic-e'] = ("C#m7/E up to Dm7/F", [[m_blk(4, 'C#m7/E', 'E.C#m7', True), m_blk(4, 'Dm7/F', 'F', True)]])
E['detail-m7-chromatic-b'] = ("C#m7/B up to Dm7/C", [[m_blk(4, 'C#m7/B', 'B.C#m7', True), m_blk(4, 'Dm7/C', 'C', True)]])
E['detail-m7-am7-g'] = ("Am7/G up to Dm7/A", [[m_blk(4, 'Am7/G', 'G.Am7', True), m_blk(4, 'Dm7/A', 'A', True)]])

# Exercises: each technique up the group of 7 and back down from the seventh, a bar each way.
def m_up_down(up, down, named=False):
    """Plain black. Only the opening Dm7 is named unless `named`: the voicings are explained in the text."""
    bars = [group_bar(up, True), group_bar(down, True)]
    return [[(d, sym if named or (i, j) == (0, 0) else None, rh, lh, PLAIN) for j, (d, sym, rh, lh, *_) in enumerate(bar)]
            for i, bar in enumerate(bars)]
E['exercise-m7-diminished'] = ("Exercise: diminished, on Dm7", m_up_down(M7_DIM, M7_DIM[::-1]))
E['exercise-m7-diatonic']   = ("Exercise: diatonic, on Dm7",   m_up_down(M7_DIA, M7_DIA[::-1]))
E['exercise-m7-chromatic']  = ("Exercise: chromatic, on Dm7",  m_up_down(M7_CHR_UP, M7_CHR_DOWN))
# The chromatic lesson's scale with every block named, slash chords marking the inversion.
M7_CHR_UP_NAMED = [('D','Dm7'),('E.C#m7','C#m7/E'),('F','Dm7/F'),('G.Am7','Am7/G'),('A','Dm7/A'),('B.C#m7','C#m7/B'),('C','Dm7/C')]
M7_CHR_DOWN_NAMED = [('C','Dm7/C'),('B.G7','G7/B'),('A','Dm7/A'),('G.Am7','Am7/G'),('F','Dm7/F'),('E.Am7','Am7/E'),('D','Dm7')]
# The chromatic approaches in the whole scale, ascending: the first half of the closing figure
# below, same voicings, with each chromatic approach lit together with the Dm7 it approaches:
# C#m7/E and Dm7/F, C#m7/B and Dm7/C. Am7/G keeps its diatonic voicing (G is a whole step below
# A), so it and the Dm7/A after it stay plain (owner rulings on #92, 21-12-2026: "Example 38 should
# be re-worked to include the whole scale, with the chromatic ascending approach and target notes
# highlighted"; "Highlight approaching and target notes when describing chromatic approaches").
E['m7-chromatic-ascending'] = ("Chromatic, on Dm7, ascending",
                               scale_lit([group_bar(M7_CHR_UP_NAMED)], 'Dm7', {'C#m7/E', 'Dm7/F', 'C#m7/B', 'Dm7/C'}))
# The whole lesson in one figure, ascending (chromatic approaches) and descending (diatonic). Lit:
# only what the paragraph above it names, descending "G7 on B, and Am7 on G and E"; the ascent stays
# plain (desk check of #92, 18-12-2026, ruling "Paragraph only"). Dm7 governs both bars, on the first
# beat of each; after it only the lit blocks are named, slash chords marking the inversion, as in
# the detail examples (sign-off 21-12-2026).
E['m7-chromatic-up-down'] = ("Chromatic, on Dm7, ascending and descending",
                             (lambda up, down: scale_lit([up], 'Dm7') + scale_lit([down], 'Dm7', melodies={'B5','G5','E5'}))(
                                 *m_up_down(M7_CHR_UP_NAMED, M7_CHR_DOWN_NAMED, named=True)))

# ---- Course Part 3: harmonising a dominant 7th chord ------------------------------------------
# G7, the 5 chord of the 2 5 1 in C, in G Mixolydian, built like Part 2: no bebop scale, the
# material is the group of 7, the mode from the root to the seventh, G A B C D E F. In eighth
# notes the chord tones G, B, D, F fall on the beat and the passing tones A, C, E between them,
# ascending and (from F) descending; the last note fills its beat. G7 voicings on the chord tones,
# other chords (D7(b9) and G dim7, Dm7, C6 on E, F#7 and Ab7) only on the passing tones.
# The melody runs from the G above middle C to the F above it, the left hand an octave lower.
DOM_TONES = {'G', 'B', 'D', 'F'}
def dom_passing(n): return n[:-1] not in DOM_TONES
# Block voicings by melody note, top first; the left hand doubles the top note an octave lower.
D7 = {
 'G': ['G4','F4','D4','B3'], 'B': ['B4','G4','F4','D4'], 'D': ['D5','B4','G4','F4'],
 'F': ['F5','D5','B4','G4'], "G'": ['G5','F5','D5','B4'],
 # Diminished: A and C sit in F#-A-C-Eb, the rootless D7(b9), G's own dominant; E is not in that
 # chord and takes the diminished chord on G7's root, G-Bb-Db-E (G dim7), which keeps G in place.
 'A.dim': ['A4','F#4','Eb4','C4'], 'C.dim': ['C5','A4','F#4','Eb4'], 'E.dim': ['E5','Db5','Bb4','G4'],
 # Diatonic: Dm7 (D-F-A-C), the seventh chord on the mode's fifth degree, on A and C; E is not in
 # Dm7 and takes C6 (C-E-G-A), the chord on the mode's fourth degree, the 1 of the 2 5 1.
 'A.Dm7': ['A4','F4','D4','C4'], 'C.Dm7': ['C5','A4','F4','D4'], 'E.C6': ['E5','C5','A4','G4'],
 # Chromatic: the target's G7 voicing a half step away. Ascending, E approaches F from below:
 # F's voicing (G-B-D-F) a half step lower, an F#7. Descending, C approaches B from above: B's
 # voicing (D-F-G-B) a half step higher, an Ab7.
 'E.F#7': ['E5','C#5','A#4','F#4'], 'C.Ab7': ['C5','Ab4','Gb4','Eb4'],
}
def d_blk(d, sym, v, plain=True):
    """A Part 3 block, black: a figure lights what its text explains with `dom_hl` or `lit`.
    `plain` is kept for existing callers and changes nothing."""
    return blk(d, sym, D7[v]) + (BLACK,)
def d_run(steps, dur, plain=True): return [d_blk(dur, sym, v) for v, sym in steps]
def d_group_bar(steps, plain=True):
    """One group of 7 in a bar: six eighth notes, then the seventh note held for the last beat."""
    return d_run(steps[:-1], 1) + d_run(steps[-1:], 2)

# The G7 block on its own, a whole note: melody G on top, G-B-D-F-G, the melody doubled an octave
# lower (on one treble staff, like the C6 basic shape and the Dm7 block).
E['detail-dom7-block'] = ("The G7 block chord", [[chord(8, 'G7', ['G4','F4','D4','B3','G3'])]])
E['dom7-positions'] = ("G7 in every position", [
 [ex_blk('G7', D7['G'])] + [ex_blk(None, D7[n]) for n in 'BDF'],
 [ex_blk(None, D7[n]) for n in ["G'", 'F', 'D', 'B']],
 [ex_blk(None, D7['G'], 8)]])

# The group of 7, melody only, from the G above middle C: ascending to the seventh, then
# descending from it. Plain.
DOM_GROUP = ['G4','A4','B4','C5','D5','E5','F5']
def dom_melody_bar(ns, sym=None):
    return [(2 if i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLACK)
            for i, n in enumerate(ns)]
# The G Mixolydian mode on its own, G4 to F5: note heads only, all seven notes in one bar.
E['dom7-mixolydian'] = ("The G Mixolydian mode", [[(2, None, [n], [], BLACK) for n in DOM_GROUP]])
# The group of 7 sorted into its two kinds of note: the G7 chord tones (green) and the passing
# tones (blue). Note heads only; the caption names the colours.
E['dom7-group-tones'] = ("Chord tones and passing tones of G7", [[
    (2, None, [n], [], {'rh': [EXPLAINED_COLOR if dom_passing(n) else CHORD], 'lh': None}) for n in DOM_GROUP]])
STEMLESS.update({'dom7-mixolydian': 7, 'dom7-group-tones': 7})
DOM_UP_DOWN = governed([dom_melody_bar(DOM_GROUP), dom_melody_bar(DOM_GROUP[::-1])], 'G7')
E['dom7-group-of-7'] = ("The G Mixolydian group of 7", DOM_UP_DOWN)
# The same two bars with brackets under the two half steps from a passing tone to a chord tone:
# E to F ascending, and C to B descending.
E['dom7-group-half-steps'] = ("Half steps in the G Mixolydian group of 7", DOM_UP_DOWN)
BRACKETS['dom7-group-half-steps'] = [(5, 6), (10, 11)]
# The group in the left hand, an octave below the melody; G7 blocks on the chord tones only.
def dom_lh_bar(ns, sym=None):
    """`ns` are melody notes: a chord tone takes its block (the left hand doubling it an octave
    lower), a passing tone stands alone in the left hand."""
    out = []
    for i, n in enumerate(ns):
        d = 2 if i == len(ns) - 1 else 1
        if dom_passing(n): out.append((d, None, [], [oct_down(n)], PLAIN))
        else: out.append(blk(d, sym if i == 0 else None, D7[n[:-1]]) + (PLAIN,))
    return out
E['dom7-group-chord-tones'] = ("Group of 7 in the left hand, G7 on the chord tones", governed([dom_lh_bar(DOM_GROUP)], 'G7'))
E['exercise-dom7-group-chord-tones'] = ("Exercise: G Mixolydian group of 7 in the left hand", [
 dom_lh_bar(DOM_GROUP, 'G7'), dom_lh_bar(DOM_GROUP[::-1])])

DOM_DIM = [('G','G7'),('A.dim','D7b9'),('B','G7'),('C.dim','D7b9'),('D','G7'),('E.dim','Gdim7'),('F','G7')]
# "D7b9 on A and C and G dim7 on E": those three blocks are lit (desk check of #92, 18-12-2026).
E['dom7-diminished'] = ("Diminished, on G7", scale_lit([d_group_bar(DOM_DIM)], 'G7', melodies={'A4','C5','E5'}))
# The dominant resolving, its bass written out: the left hand plays the roots, single notes D3 to
# G2, under the rootless D7(b9) and the G7 it resolves to.
E['detail-dom7-dominant'] = ("D7(b9) resolving to G7", [
 [(4, 'D7b9', ['Eb5','C5','A4','F#4'], ['D3'], {**BLACK, 'text': ('V', CHORD)}),
  (4, 'G7', ['D5','B4','G4','F4'], ['G2'], {**BLACK, 'text': ('I', CHORD)})]])
BASS_CLEF |= {'detail-dom7-dominant'}
# G dim7 on E next to the G7 it leads to: G, shared by both chords, highlighted; Bb, Db and E each
# move a half step to B, D and F.
E['detail-dom7-gdim-g7'] = ("G dim7 and its G7 target", [
 [chord(4, 'Gdim7', ['E5','Db5','Bb4','G4'], {'rh': [None, None, None, SHARED], 'lh': None}),
  chord(4, 'G7', ['F5','D5','B4','G4'], {'rh': [None, None, None, SHARED], 'lh': None})]])

# The G Mixolydian mode as note heads, with Dm7 (D-F-A-C) stacked on its fifth degree, D. Each
# note numbered as a degree of the mode, and a bracket from G to D marks the fifth between them.
E['dom7-mixolydian-dm7'] = ("Dm7 on the fifth degree of G Mixolydian", [[
    (2, 'Dm7' if n == 'D5' else None, ['C6','A5','F5','D5'] if n == 'D5' else [n], [],
     degree(i, {'rh': [EXPLAINED_COLOR] * 4, 'lh': None} if n == 'D5' else BLACK))
    for i, n in enumerate(DOM_GROUP)]])
# The diatonic seventh chords of C major, note heads only, Dm7 highlighted on the second degree.
E['dom7-c-diatonic'] = ("The diatonic seventh chords of C major, Dm7 on the second degree", [[
    (2, sym, ns, [], degree(i, {'rh': [EXPLAINED_COLOR] * 4, 'lh': None} if sym == 'Dm7' else BLACK))
    for i, (sym, ns) in enumerate(C_DIATONIC)]])
BRACKETS.update({'dom7-mixolydian-dm7': [(0, 4)], 'dom7-c-diatonic': [(0, 1)]})
STEMLESS.update({'dom7-mixolydian-dm7': 7, 'dom7-c-diatonic': 7})
# G7 next to Dm7, half notes in one compact bar: D and F, the tones both chords share, highlighted.
E['detail-dom7-g7-dm7'] = ("G7 and Dm7", [
 [chord(4, 'G7', ['F4','D4','B3','G3'], {'rh': [SHARED, SHARED, None, None], 'lh': None, 'stem': 'up'}),
  chord(4, 'Dm7', ['C5','A4','F4','D4'], {'rh': [None, None, SHARED, SHARED], 'lh': None})]])
def dom_hl(steps, lit):
    """A group of 7 bar: `steps` are (voicing key or None for a lone melody note, symbol, melody);
    blocks whose melody is in `lit` are highlighted blue, the rest plain."""
    out = []
    for i, (v, sym, n) in enumerate(steps):
        d = 2 if i == len(steps) - 1 else 1
        color = EXPLAINED_COLOR if n[:-1] in lit else None
        if not v:  # skipped in the right hand: the left hand alone keeps the melody line
            out.append((d, sym, [], [oct_down(n)], {'lh': color}))
            continue
        rh = D7[v]
        out.append((d, sym, rh, [oct_down(rh[0])], {'rh': [color] * len(rh), 'lh': color}))
    return out
# The group with Dm7 on A and C (highlighted); E is not harmonised yet, so skipped in the right hand.
E['dom7-group-dm7'] = ("Dm7 on A and C", full_scale([dom_hl(
    [('G','G7','G4'),('A.Dm7','Dm7/A','A4'),('B','G7/B','B4'),('C.Dm7','Dm7/C','C5'),('D','G7/D','D5'),(None,None,'E5'),('F','G7/F','F5')],
    {'A','C'})], 'G7'))
# The same, now with C6 over E on the sixth degree (highlighted).
E['dom7-group-c6'] = ("C6 on E", full_scale([dom_hl(
    [('G','G7','G4'),('A.Dm7','Dm7/A','A4'),('B','G7/B','B4'),('C.Dm7','Dm7/C','C5'),('D','G7/D','D5'),('E.C6','C6/E','E5'),('F','G7/F','F5')],
    {'E'})], 'G7'))
DOM_DIA = [('G','G7'),('A.Dm7','Dm7'),('B','G7'),('C.Dm7','Dm7'),('D','G7'),('E.C6','C6'),('F','G7')]

# Chromatic: the group has one half step from a passing tone to a chord tone in each direction.
# Ascending, E sits a half step below F and takes F's G7 voicing a half step lower, F#7 over E.
# Descending, C sits a half step above B and takes B's G7 voicing a half step higher, Ab7 over C.
# The other passing tones are a whole step from their targets and keep their diatonic voicings.
E['detail-dom7-chromatic-e'] = ("F#7/E to G7/F", [[d_blk(4, 'F#7/E', 'E.F#7', True), d_blk(4, 'G7/F', 'F', True)]])
E['detail-dom7-chromatic-c'] = ("Ab7/C to G7/B", [[d_blk(4, 'Ab7/C', 'C.Ab7', True), d_blk(4, 'G7/B', 'B', True)]])
DOM_CHR_UP = [('G','G7'),('A.Dm7','Dm7/A'),('B','G7/B'),('C.Dm7','Dm7/C'),('D','G7/D'),('E.F#7','F#7/E'),('F','G7/F')]
DOM_CHR_DOWN = [('F','G7/F'),('E.C6','C6/E'),('D','G7/D'),('C.Ab7','Ab7/C'),('B','G7/B'),('A.Dm7','Dm7/A'),('G','G7')]

# Exercises: each technique ascending the group of 7 and descending from the seventh, a bar each.
def d_up_down(up, down, named=False):
    """Plain black. Only the opening G7 is named unless `named`: the voicings are explained in the text."""
    bars = [d_group_bar(up, True), d_group_bar(down, True)]
    return [[(d, sym if named or (i, j) == (0, 0) else None, rh, lh, PLAIN) for j, (d, sym, rh, lh, *_) in enumerate(bar)]
            for i, bar in enumerate(bars)]
E['exercise-dom7-diminished'] = ("Exercise: diminished, on G7", d_up_down(DOM_DIM, DOM_DIM[::-1]))
E['exercise-dom7-diatonic']   = ("Exercise: diatonic, on G7",   d_up_down(DOM_DIA, DOM_DIA[::-1]))
E['exercise-dom7-chromatic']  = ("Exercise: chromatic, on G7",  d_up_down(DOM_CHR_UP, DOM_CHR_DOWN))
# The chromatic approach in the whole scale, a bar each direction: the two halves of the closing
# figure below, same voicings, with the chromatic approach lit instead of the diatonic passing
# tones, each with the G7 it approaches: F#7/E and G7/F ascending, Ab7/C and G7/B descending
# (sign-offs of #92, 21-12-2026: "the whole scale ascending, with the chromatic passing tones
# highlighted", and the same descending; then "Both the approach and the target harmony should be
# notated and highlighted", with "G7 displayed once at the beginning of the bar").
E['dom7-chromatic-ascending'] = ("Chromatic, on G7, ascending", scale_lit([d_group_bar(DOM_CHR_UP)], 'G7', {'F#7/E', 'G7/F'}))
E['dom7-chromatic-descending'] = ("Chromatic, on G7, descending", scale_lit([d_group_bar(DOM_CHR_DOWN)], 'G7', {'Ab7/C', 'G7/B'}))
# The whole lesson in one figure, ascending and descending. Lit: only what the paragraph above it
# names, "ascending, Dm7 on A and C; descending, C6 on E and Dm7 on A"; F#7/E and Ab7/C stay plain
# (desk check of #92, 18-12-2026, ruling "Paragraph only"). G7 governs both bars, on the first beat
# of each; after it only the lit blocks are named, slash chords marking the inversion, as in the
# detail examples (sign-off 21-12-2026).
E['dom7-chromatic-ascending-descending'] = ("Chromatic, on G7, ascending and descending",
                               (lambda up, down: scale_lit([up], 'G7', melodies={'A4','C5'}) + scale_lit([down], 'G7', melodies={'E5','A4'}))(
                                   *d_up_down(DOM_CHR_UP, DOM_CHR_DOWN, named=True)))

# ---- Course Part 4: harmonising a 2 5 1 progression -------------------------------------------
# Dm7, G7 and C6 together, always ascending, each chord as its own part taught it and in the same
# register: Dm7 with Part 2's voicings (the M table, melody D5 to C6), G7 with Part 3's (the D7
# table, melody G4 to F5) and C6, the 1, with Part 1's (the V table, melody C5 to the top C6).
# Each chord's run starts from its root, and no voicing is new here.
# One bar a chord, then the top C held: the Dm7 bar, the G7 bar, the C6 bar and C' as a whole note.
def p_final(named): return [(8, 'C6' if named else None, V["C'"], [oct_down(V["C'"][0])], PLAIN)]
def p_quarters(table, keys, sym):
    """A bar of chord tones in quarter notes, a block on each, the bar's chord named on the first."""
    return [(2, sym if i == 0 else None, table[k], [oct_down(table[k][0])], PLAIN) for i, k in enumerate(keys)]

# The three blocks in root position, as each part built them: Dm7 (D-F-A-C-D) and G7 (G-B-D-F-G)
# as half notes, then C6 (C-E-G-A-C) as a whole note.
E['detail-progression-blocks'] = ("Dm7, G7 and C6 in block chords", [
 [(4, 'Dm7', M['D'], [oct_down(M['D'][0])], PLAIN), (4, 'G7', D7['G'], [oct_down(D7['G'][0])], PLAIN)],
 [(8, 'C6', V['C'], [oct_down(V['C'][0])], PLAIN)]])
# Exercise: the first exercise of each part, ascending only, one after the other: the chord tones in
# quarter notes, a block on every note. Dm7 on D, F, A, C; G7 on G, B, D, F; C6 on C, E, G, A; then
# the top C. Each bar's chord named on its first block only, a root position, so no slash chord.
E['exercise-progression-chord-tones'] = ("Exercise: the 2 5 1 on the chord tones", [
 p_quarters(M, 'DFAC', 'Dm7'), p_quarters(D7, 'GBDF', 'G7'), p_quarters(V, 'CEGA', 'C6'), p_final(False)])

# Part 4's scores of the whole line are full-scale figures of a progression, a bar a chord: each bar
# prints the chord that governs it on its first beat (Dm7, G7, C6, and C6 again on the top C it
# holds), and after that only the coloured blocks are named (docs/course-style-guide.md; owner
# decision 22-12-2026 on amypellegrini/jazzjamweb#92: the full-scale rule applies to Part 4 too).
P_GOVERNING = ['Dm7', 'G7', 'C6', 'C6']
def p_scale(measures, lit_bars=((), (), (), ())):
    """`scale_lit` bar by bar: each bar under its own governing chord, lighting the chord symbols
    `lit_bars` names for that bar (a symbol can recur plain in another bar, as G7/F does)."""
    return [scale_lit([bar], chord, chords)[0] for bar, chord, chords in zip(measures, P_GOVERNING, lit_bars, strict=True)]

# The line, melody only: the D Dorian group of 7 from D4, the G Mixolydian group of 7 from G4,
# each in six eighths and a quarter, then the sixth-diminished scale from C4 in eighths and the C
# above it. Each scale starts on the octave that puts it on the staff without ledger lines (owner's
# readability rule, sign-off 21-12-2026), so the Dm7 and C6 runs sit an octave below the top of
# their blocks. Plain black: the lesson's text explains no colour.
def p_melody_bar(ns, sym, held=True):
    return [(2 if held and i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLACK) for i, n in enumerate(ns)]
E['progression-line'] = ("The 2 5 1 line", p_scale([
 p_melody_bar(M7_GROUP, 'Dm7'), p_melody_bar(DOM_GROUP, 'G7'),
 p_melody_bar(['C4','D4','E4','F4','G4','Ab4','A4','B4'], 'C6', held=False), [(8, None, ['C5'], [], BLACK)]]))
# Exercise: the line in the left hand, an octave below the melody, the right hand adding each bar's
# block on the chord tones in eighths and resting on the passing tones: Part 2's group of 7 bar
# (Exercise 8), Part 3's (Exercise 13) and Part 1's scale in the left hand (Exercise 2).
E['exercise-progression-scales'] = ("Exercise: the 2 5 1 scales in the left hand", [
 m_lh_bar(M7_GROUP, 'Dm7'), dom_lh_bar(DOM_GROUP, 'G7'),
 [lh_step(n, i == 0) for i, n in enumerate(['C','D','E','F','G','Ab','A','B'])], p_final(False)])

# Lessons 19 to 21: lesson 18's line with a block on every note, the passing tones harmonised the
# way each part harmonised them ascending. Each bar is (voicing table, [(voicing key, symbol)],
# held), the Dm7 and G7 bars ending on a quarter, the C6 bar all eighths. Every block has its
# symbol here, an inverted block its slash chord (C6/E, Cmaj9/D, G7/F ...); what a score prints of
# them is decided below: the examples by `p_scale`, the exercises only each bar's first block, a
# root position. `final` replaces the closing top C (Part 5's descending lines close an octave lower).
def p_line(bars, named=True, final=None):
    out = []
    for table, steps, held in bars:
        out.append([(2 if held and i == len(steps) - 1 else 1, sym if named or i == 0 else None,
                     table[v], [oct_down(table[v][0])], PLAIN) for i, (v, sym) in enumerate(steps)])
    return out + [final or p_final(named)]
# Chromatic (Parts 1-3's ascending approaches): over Dm7, E and B approach F and C as C#m7/E and
# C#m7/B, G keeps Am7; over G7, E approaches F as F#7/E, A and C keep Dm7; over C6, as in Part 1,
# G# (the scale's A-flat, spelled as it approaches A) takes G#m7 approaching Am7, B takes B6
# approaching the top C6, D and F keep the rootless Cmaj9 and G7.
P_CHR = [(M, M7_CHR_UP_NAMED, True),
         (D7, DOM_CHR_UP, True),
         (V, [('C','C6'),('D.maj9','Cmaj9/D'),('E','C6/E'),('F.G7','G7/F'),('G','C6/G'),('G#.m7','G#m7'),('A','Am7'),('B.6','B6')], False)]
# Diatonic (Parts 1-3's): over Dm7, Am7 on E and G and G7 on B; over G7, Dm7 on A and C and C6 on E;
# over C6, as in Part 1, the rootless Cmaj9 on D and B, G7 on F and G7(b9) on A-flat.
P_DIA = [(M, [('D','Dm7'),('E.Am7','Am7/E'),('F','Dm7/F'),('G.Am7','Am7/G'),('A','Dm7/A'),('B.G7','G7/B'),('C','Dm7/C')], True),
         (D7, [('G','G7'),('A.Dm7','Dm7/A'),('B','G7/B'),('C.Dm7','Dm7/C'),('D','G7/D'),('E.C6','C6/E'),('F','G7/F')], True),
         (V, [('C','C6'),('D.maj9','Cmaj9/D'),('E','C6/E'),('F.G7','G7/F'),('G','C6/G'),('Ab.dim','G7b9/Ab'),('A','C6/A'),('B.maj9','Cmaj9/B')], False)]
# Lesson 21's text is about "the chromatic passing tones for each scale", so its example lights
# every chromatic approach with the chord it approaches (the owner's second editorial rule,
# "Highlight approaching and target notes when describing chromatic approaches"), bar by bar:
# C#m7/E and Dm7/F, C#m7/B and Dm7/C; F#7/E and G7/F; G#m7 and Am7, B6 and the C6 on the top C.
# The diatonic chords on the other passing tones stay plain and unnamed. This is the one coloured
# figure of Part 4; the exercise stays plain, as every exercise.
P_CHR_PAIRS = [{'C#m7/E', 'Dm7/F', 'C#m7/B', 'Dm7/C'}, {'F#7/E', 'G7/F'}, {'G#m7', 'Am7', 'B6'}, {'C6'}]
E['progression-chromatic'] = ("Chromatic passing tones on a 2 5 1", p_scale(p_line(P_CHR), P_CHR_PAIRS))
E['exercise-progression-chromatic'] = ("Exercise: chromatic, on a 2 5 1", p_line(P_CHR, named=False))
# Lessons 19 and 20 name no chord beyond the three of the progression (owner decision 18-12-2026 on
# amypellegrini/jazzjamweb#104: they "don't explain each passing chord, because Parts 1 to 3
# already do"), so their examples stay plain black: each bar's Dm7, G7 and C6, and nothing else.
E['progression-diatonic'] = ("Diatonic passing tones on a 2 5 1", p_scale(p_line(P_DIA)))
E['exercise-progression-diatonic'] = ("Exercise: diatonic, on a 2 5 1", p_line(P_DIA, named=False))
# Diminished (Parts 1-3's): over Dm7, A7b9 on E and G and Ddim7 on B; over G7, D7b9 on A and C and
# Gdim7 on E; over C6, as in Part 1, G7b9 on every passing tone.
P_DIM = [(M, M7_DIM, True), (D7, DOM_DIM, True), (V, DIM_UP, False)]
E['progression-diminished'] = ("Diminished passing tones on a 2 5 1", p_scale(p_line(P_DIM)))
E['exercise-progression-diminished'] = ("Exercise: diminished, on a 2 5 1", p_line(P_DIM, named=False))
# Layout: every four-bar Part 4 figure puts Dm7 and G7 on the first line, C6 and the top C on the second.
P4_LINES = {'progression-line', 'progression-diminished', 'progression-chromatic', 'progression-diatonic'}
BREAKS = {k: {3} for k in P4_LINES | {k for k in E if k.startswith('exercise-progression-')}}
# Readability (owner's rule, sign-off 21-12-2026): the left hand's G7 bar runs G3 to F4, half of it
# on ledger lines under the treble staff, so the left-hand staff changes to the bass clef for that
# bar and back to the treble clef for C6. Every Part 4 grand staff whose left hand plays the G7 bar.
CLEF_CHANGES = {k: {2: 'F', 3: 'G'} for k in (P4_LINES - {'progression-line'}) | {k for k in E if k.startswith('exercise-progression-')}}

# ---- Course Part 5: consolidating the 2 5 1 ---------------------------------------------------
# Part 4's runs descending (amypellegrini/jazzjamweb#105), with Part 4's voicings in Part 4's
# registers: no voicing is new here either. Each chord's run descends from its seventh to its root
# as Parts 2 and 3 descend their groups of 7 (Dm7 from C, G7 from F), the C6 bar descends the
# sixth-diminished scale from the top C as Part 1 does, and the line closes on C6 with the C an
# octave below the top one. Plain black unless the lesson text explains a chord. The examples are
# full-scale figures like Part 4's (`p_scale`): each bar prints its governing chord on the first beat
# (Dm7, G7, C6, and C6 again on the closing C), then only the coloured blocks. The exercises name
# each bar's chord on its first block (plain, whichever inversion opens the bar) and nothing else.
def p_final_low(): return [(8, None, V['C'], [oct_down(V['C'][0])], PLAIN)]
def bar_named(steps, sym):
    """The bar's first block named as the bar's chord, without a slash."""
    return [(steps[0][0], sym)] + list(steps[1:])
E['exercise-progression-descending-chord-tones'] = ("Exercise: the 2 5 1 on the chord tones, descending", [
 p_quarters(M, 'CAFD', 'Dm7'), p_quarters(D7, 'FDBG', 'G7'), p_quarters(V, ["C'", 'A', 'G', 'E'], 'C6'), p_final_low()])
# The line, melody only, on the octaves Part 4's line uses (the readability rule): the D Dorian
# group of 7 from C5, the G Mixolydian group of 7 from F5, the sixth-diminished scale from C5, then C4.
E['progression-descending-line'] = ("The 2 5 1 line, descending", p_scale([
 p_melody_bar(M7_GROUP[::-1], 'Dm7'), p_melody_bar(DOM_GROUP[::-1], 'G7'),
 p_melody_bar(['C5','B4','A4','Ab4','G4','F4','E4','D4'], 'C6', held=False), [(8, None, ['C4'], [], BLACK)]]))
E['exercise-progression-descending-scales'] = ("Exercise: the 2 5 1 scales in the left hand, descending", [
 m_lh_bar(M7_GROUP[::-1], 'Dm7'), dom_lh_bar(DOM_GROUP[::-1], 'G7'),
 [lh_step(n, i == 0) for i, n in enumerate(["C'",'B','A','Ab','G','F','E','D'])], p_final_low()])
# Diminished and diatonic: a passing tone takes the same chord in both directions, so each bar is
# its ascending bar in reverse (the descending halves of Exercises 3-4, 9-10 and 14-15).
P5_DIM = [(M, M7_DIM[::-1], True), (D7, DOM_DIM[::-1], True), (V, desc(DIM_UP), False)]
P5_DIA = [(M, M7_DIA[::-1], True), (D7, DOM_DIA[::-1], True), (V, desc(DIA_UP), False)]
# Chromatic: the approaches now come from a half step above. Dm7 has none (its bar is the diatonic
# one, as in Part 2); over G7, C approaches B as Ab7/C (Part 3); over C6, A-flat approaches G and
# F approaches E, each as its target's block a half step higher, and B and D keep the rootless
# Cmaj9 (Part 1).
P5_CHR = [(M, M7_CHR_DOWN, True), (D7, bar_named(DOM_CHR_DOWN, 'G7'), True), (V, CHROM_DOWN, False)]
# Lesson 26's text explains the approaches ("descending, each approach comes from a half step above
# its chord tone"), so, as Lesson 21's figure, its example lights each approach with the chord it
# approaches: Ab7/C and G7/B; Bbm7/Ab and Am7/G, Bbm7/F and Am7/E. Lessons 24 and 25 name no chord.
P5_CHR_PAIRS = [(), {'Ab7/C', 'G7/B'}, {'Bbm7/Ab', 'Am7/G', 'Bbm7/F', 'Am7/E'}, ()]
for _k, _bars, _lit in [('diminished', P5_DIM, None), ('diatonic', P5_DIA, None), ('chromatic', P5_CHR, P5_CHR_PAIRS)]:
    E[f'progression-descending-{_k}'] = (f"{_k.capitalize()} passing tones on a 2 5 1, descending", p_scale(p_line(_bars, final=p_final_low()), *([_lit] if _lit else [])))
    E[f'exercise-progression-descending-{_k}'] = (f"Exercise: {_k}, on a 2 5 1, descending", p_line(_bars, named=False, final=p_final_low()))
# The harmonisation Part 4 leaves out: Part 1's 2 5 1 passing tones (Lesson 6) on the C6 bar. D, F
# and B take G7 and the sixth degree, A, takes Dm7 instead of Am7, so the chromatic passing tone
# approaches Dm7: ascending, G-sharp as C#m7, Dm7's block a half step lower; descending, A-flat as
# Db6/Ab, a half step above the C6/G it leads to (the owner's names for the pair, Lesson 6). The
# Dm7 and G7 bars keep their chromatic harmonisation, Part 4's ascending and the one above
# descending. The example colours and names the approach and its target in the C6 bar, the chords
# its lesson explains (editorial rule, 21-12-2026), on top of each bar's governing chord; the
# exercise is plain.
P5_TFO_UP = [('C','C6'),('D.G7','G7'),('E','C6'),('F.G7','G7'),('G','C6'),('G#.C#m7','C#m7'),('A.Dm7','Dm7'),('B.G7','G7')]
P5_TFO_DOWN = [("C'",'C6'),('B.G7','G7'),('A.Dm7','Dm7'),('Ab.Bbm7','Db6/Ab'),('G','C6/G'),('F.G7','G7'),('E','C6'),('D.G7','G7')]
P5_TFO_A = [(M, M7_CHR_UP_NAMED, True), (D7, DOM_CHR_UP, True), (V, P5_TFO_UP, False)]
P5_TFO_D = P5_CHR[:2] + [(V, P5_TFO_DOWN, False)]
E['progression-two-five-one'] = ("2 5 1 passing tones on the 1 chord", p_scale(p_line(P5_TFO_A), [(), (), {'C#m7', 'Dm7'}, ()]))
E['exercise-progression-two-five-one'] = ("Exercise: 2 5 1 passing tones on the 1 chord", p_line(P5_TFO_A, named=False))
E['progression-descending-two-five-one'] = ("2 5 1 passing tones on the 1 chord, descending", p_scale(p_line(P5_TFO_D, final=p_final_low()), [(), (), {'Db6/Ab', 'C6/G'}, ()]))
E['exercise-progression-descending-two-five-one'] = ("Exercise: 2 5 1 passing tones on the 1 chord, descending", p_line(P5_TFO_D, named=False, final=p_final_low()))
# Layout as Part 4: Dm7 and G7 on the first line, C6 and the closing C on the second.
P5 = {k for k in E if 'progression-descending-' in k or k.endswith('progression-two-five-one')}
P5_LINES = {k for k in P5 if not k.startswith('exercise-')}
BREAKS.update({k: {3} for k in P5})
# Readability: ascending, the left hand's G7 bar changes to the bass clef as in Part 4. Descending,
# the same bar starts on the treble staff (F4) and keeps the treble clef: the rule's tie-break,
# since either clef puts three of its seven notes on the staff.
CLEF_CHANGES.update({k: {2: 'F', 3: 'G'} for k in P5 if k.endswith('progression-two-five-one') and 'descending' not in k})

# Render: MusicXML source -> SVG (notation) + MP3 (playback) with MuseScore 4's CLI.
import os, subprocess
# MSCORE overrides; otherwise the macOS app if present, else `mscore` on PATH (Linux/CI).
_MAC_MSCORE = "/Applications/MuseScore 4.app/Contents/MacOS/mscore"
MSCORE = os.environ.get("MSCORE") or (_MAC_MSCORE if os.path.exists(_MAC_MSCORE) else "mscore")
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "src", "assets", "articles", "block-chords")
def add_brackets(k, pairs):
    """Brackets under the score, each from the centre of item `first` to item `last`, its ends
    turned up towards them. The items are the numbers (lyrics) when the score has them, or else
    the note heads (one per chord). The page grows to fit them."""
    path = os.path.join(OUT, f"{k}.svg")
    svg = open(path).read()
    def boxes(cls):  # (left, right, bottom) of each glyph of the class, in reading order
        out = []
        for d in re.findall(rf'class="{cls}"[^>]*? d="([^"]+)"', svg):
            pts = [tuple(map(float, xy)) for xy in re.findall(r'(-?[\d.]+),(-?[\d.]+)', d)]
            out.append((min(x for x, _ in pts), max(x for x, _ in pts), max(y for _, y in pts)))
        return sorted(out)
    items = boxes('Lyrics') or boxes('Note')
    staff = max(float(y) for y in re.findall(r'class="StaffLines"[^>]*? points="[\d.]+,([\d.]+)', svg))
    w, h = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups()
    # Clear of everything drawn so far (stems, beams, ledger lines): the page's own bottom edge.
    top = max(float(h) - 10, staff) + 40
    line = top + 90
    new_h = line + 30
    mm = float(re.search(r'height="([\d.]+)mm"', svg).group(1)) * new_h / float(h)
    svg = svg.replace(f'viewBox="0 0 {w} {h}"', f'viewBox="0 0 {w} {new_h:.3f}"', 1)
    svg = re.sub(r'height="[\d.]+mm"', f'height="{mm:.4f}mm"', svg, count=1)
    svg = svg.replace(f'L{w},{h} L0,{h}', f'L{w},{new_h:.3f} L0,{new_h:.3f}', 1)  # white background
    for first, last in pairs:
        x0 = (items[first][0] + items[first][1]) / 2
        x1 = (items[last][0] + items[last][1]) / 2
        svg = svg.replace('</svg>', f'<polyline class="Bracket" fill="none" stroke="#000000" stroke-width="12.40" '
                          f'stroke-linejoin="miter" points="{x0:.3f},{top:.3f} {x0:.3f},{line:.3f} {x1:.3f},{line:.3f} {x1:.3f},{top:.3f}" />\n</svg>')
    open(path, 'w').write(svg)
def write_cursor(k, measures, out=None, timed=True):
    """Chord timings (from the score durations, swung unless the score is STRAIGHT) + x positions
    (from the SVG's right-hand noteheads: every chord has a right hand, while the left hand may
    rest). The heads, in reading order, are dealt out to the chords by each chord's note count; a
    chord with a second displaces one head sideways, so the cursor sits at the centre of the
    chord's heads."""
    import json
    out = out or OUT
    svg = open(os.path.join(out, f"{k}.svg")).read()
    width = float(re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).group(1))
    # Each notehead path starts at its left edge; centre the cursor on it (heads are ~107 units wide).
    height = float(re.search(r'viewBox="0 0 [\d.]+ ([\d.]+)"', svg).group(1))
    heads = [(float(x) + 54, float(y)) for x, y in re.findall(r'class="Note"[^>]*? d="M([\d.]+),([\d.]+)', svg)]
    # Systems from the staff lines: five lines a staff, two staves (right hand, left hand) a system,
    # or a single treble staff when there is no left hand.
    lines = sorted({round(float(y), 1) for y in re.findall(r'class="StaffLines"[^>]*? points="[\d.]+,([\d.]+)', svg)})
    staves = [lines[i:i + 5] for i in range(0, len(lines), 5)]
    per = 1 if one_staff(measures) else 2
    systems = [(staves[i][0], staves[i][-1], staves[i + per - 1][0], staves[i + per - 1][-1]) for i in range(0, len(staves), per)]
    def system_of(y):  # nearest system, so heads on ledger lines still count
        return min(range(len(systems)), key=lambda i: abs((systems[i][0] + systems[i][3]) / 2 - y))
    rh, lh = [], []  # (system, x) of every right-/left-hand head, in reading order
    for i, (rh_top, rh_bot, lh_top, lh_bot) in enumerate(systems):
        rh += [(i, x) for x in sorted(x for x, y in heads if system_of(y) == i and (per == 1 or y < (rh_bot + lh_top) / 2))]
        lh += [(i, x) for x in sorted(x for x, y in heads if system_of(y) == i and per == 2 and y >= (rh_bot + lh_top) / 2)]
    chords = [c for meas in measures for c in meas]
    assert len(rh) == sum(len(c[2]) for c in chords), (k, len(rh), sum(len(c[2]) for c in chords))
    xs, n, m = [], 0, 0  # (system, chord centre x); a right-hand rest takes its left-hand heads
    for c in chords:
        group = rh[n:n + len(c[2])] if c[2] else lh[m:m + len(c[3])]
        n += len(c[2])
        if per == 2: m += len(c[3])
        assert len({i for i, _ in group}) == 1, (k, 'chord split across lines')
        xs.append((group[0][0], (group[0][1] + group[-1][1]) / 2))
    assert len(xs) == len(chords), (k, len(xs), len(chords))
    eighth = 60 / BPM / 2
    at, events = 0, []  # in eighths, as written
    seconds = lambda n: round((n if k in STRAIGHT else swung(n)) * eighth, 3)
    pad = 2 * (systems[0][1] - systems[0][0]) / 4  # two staff spaces above and below
    for (d, *_rest), (i, x) in zip(chords, xs):
        e = {"t": seconds(at), "end": seconds(at + d), "x": round(x / width * 100, 2)}
        if len(systems) > 1:  # vertical extent of the chord's own line
            e["top"] = round(max(0, systems[i][0] - pad) / height * 100, 2)
            e["bottom"] = round(min(height, systems[i][3] + pad) / height * 100, 2)
        events.append(e)
        at += d
    if not timed:  # a drill's timing comes from the render it is played with: positions only
        events = [{f: v for f, v in e.items() if f not in ("t", "end")} for e in events]
    json.dump(events, open(os.path.join(out, f"{k}.cursor.json"), "w"))

MULTI_LINE = {'m7-chromatic-up-down', 'dom7-chromatic-ascending-descending'} | P4_LINES | P5_LINES  # non-exercise examples laid out like the exercises
def example_xml(k, measures=None, fifths=0, bass=None, clefs=None):
    """The MusicXML the example `k` is engraved from (its `measures` transposed, for a drill, with
    the left-hand clefs that suit them)."""
    t, m = E[k]
    multi = k.startswith('exercise-')
    xml = build(t, measures or m, lines=multi or k in MULTI_LINE, bass=k in BASS_CLEF if bass is None else bass,
                fifths=fifths, breaks=BREAKS.get(k), clefs=CLEF_CHANGES.get(k) if clefs is None else clefs,
                straight=k in STRAIGHT)
    return stemless(xml, STEMLESS[k]) if k in STEMLESS else xml
def render_examples(only):
    for k, (t, m) in E.items():
        if only and k not in only: continue
        src = os.path.join(OUT, f"{k}.musicxml")
        multi = k.startswith('exercise-')
        open(src, "w").write(example_xml(k))
        # The exercises and other examples on several lines keep their lines close together
        # (multi-line.mss; MuseScore ignores layout settings in MusicXML).
        mss = "multi-line.mss" if multi or k in MULTI_LINE else "detail.mss" if k.startswith("detail-") else None
        style = ["-S", os.path.join(os.path.dirname(__file__), mss)] if mss else []
        subprocess.run([MSCORE, *style, "-o", os.path.join(OUT, f"{k}.svg"), "-T", "10", src],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        # Audio from a copy without chord symbols: MuseScore plays a symbol's own realisation over
        # the notated voicings, and its style setting for that doesn't hold from the command line.
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            silent = os.path.join(tmp, f"{k}.musicxml")
            open(silent, "w").write(re.sub(r"<harmony>.*?</harmony>", "", open(src).read(), flags=re.S))
            swing = []
            if k not in STRAIGHT:
                swing = ["-S", os.path.join(tmp, "swing.mss")]
                open(swing[1], "w").write(swing_style())
            subprocess.run([MSCORE, *swing, "-o", os.path.join(OUT, f"{k}.mp3"), silent],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        # MuseScore suffixes page numbers on SVG output; examples are one page each.
        os.replace(os.path.join(OUT, f"{k}-1.svg"), os.path.join(OUT, f"{k}.svg"))
        if k in BRACKETS: add_brackets(k, BRACKETS[k])
        write_cursor(k, m)
        print("rendered", k)

# Drills: an exercise of the course in every key, for the Drills box under its Exercise box.
# Which exercises, and in which keys, is course data: every exercise of the catalogue has a drill
# (`drill_of`), in each of `drills.keys`, so a new one is a data change and a re-run:
#   python3 scripts/sheet-music/block-chords.py drills     renders only these
# Writes src/assets/courses/block-chords/drills/<score>/<key>.musicxml, the <key>.svg MuseScore
# engraves from that very file, and <key>.cursor.json (the x position of each block; a drill has no
# timings of its own, the audio's render supplies them). The MusicXML is published as it is: the
# drills render endpoint fetches it from the site and renders the audio from it (contract v2,
# amypellegrini/musicpracticepro#859), so the sheet music and the sound come from one file.
import json
LETTERS = 'CDEFGAB'
KEY_FIFTHS = {'C': 0, 'F': -1, 'Bb': -2, 'Eb': -3, 'Ab': -4, 'Db': -5, 'Gb': -6,
              'B': 5, 'E': 4, 'A': 3, 'D': 2, 'G': 1}
ALTER = {'bb': -2, 'b': -1, '': 0, '#': 1, '##': 2}
SPELL = {v: a for a, v in ALTER.items()}
def interval(key):
    """(letter steps, semitones) from C to the key's tonic: up as far as F (a fourth), down from
    G flat on, so every key's exercise stays within a tritone of where it is written in C."""
    steps, semis = LETTERS.index(key[0]), STEP[key[0]] + ALTER[key[1:]]
    return (steps, semis) if semis <= 5 else (steps - 7, semis - 12)
def transpose(n, key):
    """A note name (`Ab4`) moved to the key, keeping its letter distance so the spelling follows
    the key signature."""
    letter, alt, octave = re.fullmatch(r'([A-G])(bb|b|##|#)?(\d)', n).groups()
    steps, semis = interval(key)
    d = int(octave) * 7 + LETTERS.index(letter) + steps
    midi = int(octave) * 12 + STEP[letter] + ALTER[alt or ''] + semis
    alter = midi - (d // 7 * 12 + STEP[LETTERS[d % 7]])
    assert alter in SPELL, f"{n} in {key} needs an accidental the generator cannot write"
    return f"{LETTERS[d % 7]}{SPELL[alter]}{d // 7}"
def transpose_symbol(sym, key):
    """A chord symbol's root (and slash bass) moved to the key: C6 -> Bb6."""
    if not sym: return sym
    return re.sub(r'(^|/)([A-G](?:b|#)?)', lambda m: m[1] + transpose(m[2] + '4', key)[:-1], sym)
def tonic_of(key, home):
    """The major key a drill written in C, with its chord on `home`, moves to when that chord's root
    is `key`: Dm7 (home D) on F is Fm7, the 2 of E flat. Always one of KEY_FIFTHS, so the chord
    takes its readable spelling: on Db, C#m7 in B major, not Dbm7 in C flat."""
    semis = (STEP[key[0]] + ALTER[key[1:]] - STEP[home]) % 12
    return next(t for t in KEY_FIFTHS if (STEP[t[0]] + ALTER[t[1:]]) % 12 == semis)
def octaves(n, by): return n[:-1] + str(int(n[-1]) + by)
def transposed(measures, key, by=0):
    """The measures moved to the major key `key`, and `by` octaves further."""
    move = lambda n: octaves(transpose(n, key), by)
    return [[(c[0], transpose_symbol(c[1], key), [move(n) for n in c[2]],
              [move(n) for n in c[3]], *c[4:]) for c in meas] for meas in measures]
# Readability (the owner's rule for the course's scores, sign-off 21-12-2026: the octave without
# ledger lines, or else a clef change), applied to a drill's other keys. A key keeps the nearer
# octave and the exercise's own clefs unless the alternative has less than half the ledger lines, so
# the home key is always the exercise as the lesson prints it.
CLEF_SPAN = {'G': ('E4', 'F5'), 'F': ('G2', 'A3')}  # the lowest and highest staff line
def ledger_lines(ns, clef='G'):
    at = lambda n: int(n[-1]) * 7 + LETTERS.index(n[0])
    low, high = map(at, CLEF_SPAN[clef])
    return sum(max(0, (low - at(n)) // 2, (at(n) - high) // 2) for n in ns)
def drill_measures(k, key, home='C'):
    """The exercise `k` with its home chord's root moved to `key`, on the octave that reads best."""
    tonic, m = tonic_of(key, home), E[k][1]
    near = transposed(m, tonic)
    semis = interval(tonic)[1]
    if not semis: return near
    far = transposed(m, tonic, -1 if semis > 0 else 1)
    lines = lambda measures: sum(ledger_lines(c[2] + c[3]) for meas in measures for c in meas)
    return far if lines(far) * 2 < lines(near) else near
def drill_clefs(k, measures):
    """The left hand's clef in each bar: one for the whole score, or on a 2 5 1 one for each chord's
    bar, the closing block keeping the clef of the bar before it."""
    def best(bars, own):
        other = 'G' if own == 'F' else 'F'
        lines = {clef: sum(ledger_lines(c[3], clef) for meas in bars for c in meas) for clef in CLEF_SPAN}
        return other if lines[other] * 2 < lines[own] else own
    own = 'F' if k in BASS_CLEF else 'G'
    if k not in BREAKS: return [best(measures, own)] * len(measures)
    out = []
    for i, meas in enumerate(measures, 1):
        own = CLEF_CHANGES.get(k, {}).get(i, own)
        out.append(out[-1] if len(meas) == 1 else best([meas], own))
    return out
COURSE = os.path.join(os.path.dirname(__file__), "..", "..", "src", "courses", "block-chords", "block-chords.11tydata.json")
DRILLS_OUT = os.path.join(os.path.dirname(__file__), "..", "..", "src", "assets", "courses", "block-chords", "drills")
def drill_xml(k, key, home='C'):
    """The MusicXML of the example `k`'s drill in `key`, laid out in lines as the example is."""
    measures = drill_measures(k, key, home)
    clefs = drill_clefs(k, measures)
    changes = {i + 1: c for i, c in enumerate(clefs) if i and c != clefs[i - 1]}
    return example_xml(k, measures, fifths=KEY_FIFTHS[tonic_of(key, home)], bass=clefs[0] == 'F', clefs=changes)
def drill_of(course, exercise):
    """What the generator needs of an exercise's drill: the example it transposes and the key that
    example is written in. scripts/drills/drill-of.mjs works out the same, and the rest, for the page."""
    lesson = next((l for l in course["lessons"] if l["slug"] == exercise["lesson"]), {})
    part = next((p for p in course["parts"] if p["number"] == lesson.get("part")), {})
    drill = {**part.get("drill", {}), **exercise.get("drill", {})}
    return {"score": drill.get("score") or exercise["id"].split("/")[-1], "home": drill["home"]}
def drill_scores(course, only):
    """The drills to render: every one with no selection or with `drills`, else each `drill:<score>`."""
    scores = [drill_of(course, e)["score"] for e in course["exercises"]]
    if not only or 'drills' in only: return scores
    return [k for k in scores if f"drill:{k}" in only]
def drill_homes(course): return {d["score"]: d["home"] for d in (drill_of(course, e) for e in course["exercises"])}
def render_drills(only):
    course = json.load(open(COURSE))
    homes = drill_homes(course)
    for k in drill_scores(course, only):
        out = os.path.join(DRILLS_OUT, k)
        os.makedirs(out, exist_ok=True)
        multi = k.startswith('exercise-')
        mss = "multi-line.mss" if multi or k in MULTI_LINE else "detail.mss" if k.startswith("detail-") else None
        style = ["-S", os.path.join(os.path.dirname(__file__), mss)] if mss else []
        for key in course["drills"]["keys"]:
            src = os.path.join(out, f"{key}.musicxml")
            open(src, "w").write(drill_xml(k, key, homes[k]))
            subprocess.run([MSCORE, *style, "-o", os.path.join(out, f"{key}.svg"), "-T", "10", src],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            os.replace(os.path.join(out, f"{key}-1.svg"), os.path.join(out, f"{key}.svg"))
            write_cursor(key, drill_measures(k, key, homes[k]), out=out, timed=False)
            print("rendered drill", k, key)

# Out of date: what a render would change. An example or drill key is out of date when the
# MusicXML the generator builds now differs from the committed one, or a file its render writes
# is missing. The Render Assets workflow renders only these (scripts/render-assets/plan.mjs):
# MuseScore's SVG and MP3 need not come out byte-for-byte the same twice, so rendering an
# up-to-date example again could still rewrite its files.
#   python3 scripts/sheet-music/block-chords.py stale     prints {"examples": [...], "drills": [...]}
def _current(path, xml, others):
    if not os.path.exists(path) or open(path).read() != xml: return False
    return all(os.path.exists(path[:-len("musicxml")] + ext) for ext in others)
def stale(out=OUT, drills_out=DRILLS_OUT, course=COURSE):
    examples = [k for k in E if not _current(os.path.join(out, f"{k}.musicxml"), example_xml(k), ("svg", "mp3", "cursor.json"))]
    data = json.load(open(course))
    homes = drill_homes(data)
    drills = [k for k in drill_scores(data, set())
              if not all(_current(os.path.join(drills_out, k, f"{key}.musicxml"), drill_xml(k, key, homes[k]), ("svg", "cursor.json"))
                         for key in data["drills"]["keys"])]
    return {"examples": examples, "drills": drills}

# Rendering only when run as a script: the separate jazzjam-videos pipeline imports this module
# for its example data, and importing it must not overwrite the site's assets.
if __name__ == "__main__":
    if sys.argv[1:] == ["stale"]:
        print(json.dumps(stale()))
        sys.exit(0)
    only = set(sys.argv[1:])  # optional example keys, `drills` or `drill:<score>`: render just those
    os.makedirs(OUT, exist_ok=True)
    render_examples(only)
    render_drills(only)
