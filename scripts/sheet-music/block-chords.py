#!/usr/bin/env python3
"""Generate the block-chords examples: MusicXML -> SVG + MP3 via MuseScore 4.

The article's examples (which are also Part 1 of the course), then the course's Part 2 examples
on the minor 7th chord (keys containing `m7-`), its Part 3 examples on the dominant 7th chord
(keys containing `dom7-`) and its Part 4 examples on the whole 2 5 1 (keys containing
`progression-`)."""
import re, sys
STEP={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def pitch(n):
    m=re.fullmatch(r'([A-G])(bb|b|#)?(\d)',n); s,a,o=m.groups()  # bb: double flat (Ebb, Gbb)
    alt={'bb':-2,'b':-1,'#':1,None:0}[a]
    return f"<pitch><step>{s}</step>{f'<alter>{alt}</alter>' if alt else ''}<octave>{o}</octave></pitch>"
def acc(n):
    a = 'flat' if 'b' in n[1:] else 'sharp' if '#' in n else None
    return a
TYPES={1:'eighth',2:'quarter',3:'quarter',4:'half',6:'half',8:'whole'}
# Passing tones: any melody note outside the C6 chord tones. Their whole block (both hands)
# is painted in PASSING_COLOR so the harmonised passing tones stand out in the notation.
CHORD_TONES = {'C', 'E', 'G', 'A'}
PASSING_COLOR = '#2563EB'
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
def default_color(rh): return PASSING_COLOR if is_passing(rh) else None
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
def build(title, measures, lines=False, bass=False, fifths=0, breaks=None):
    # measures: list of list of (dur, symbol, rh_notes(top first), lh_notes[, overrides])
    # overrides: {'rh': colour or per-note colours, 'lh': colour, 'text': (words, colour)}
    # Right hand only (no left-hand note anywhere): one treble staff instead of the grand staff.
    single = one_staff(measures)
    staves = '<clef><sign>G</sign><line>2</line></clef>' if single else '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>' + ('<clef number="2"><sign>F</sign><line>4</line></clef>' if bass else '<clef number="2"><sign>G</sign><line>2</line></clef>')
    body=[]
    for mi,meas in enumerate(measures,1):
        attrs = f"<attributes><divisions>2</divisions><key><fifths>{fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>{staves}</attributes>" if mi==1 else ''
        rh=''.join(label(o(c), 1 if single else 2)+harmony(c[1])+black_stem(o(c), number(o(c), notes(c[2],c[0],1,1,o(c).get('rh',default_color(c[2]))))) for c in meas)
        tot=sum(c[0] for c in meas)
        lh=''.join(notes(c[3],c[0],2,5,o(c).get('lh',default_color(c[2]))) for c in meas)
        # Exercises: the ascending run on its own line, then the descending run + the final chord.
        # `breaks` names the measures that start a line instead, for longer examples.
        brk='<print new-system="yes"/>' if (mi in breaks if breaks is not None else lines and mi == 2) else ''
        bar='<barline location="right"><bar-style>light-heavy</bar-style></barline>' if mi==len(measures) else ''
        hands = rh if single else f'{rh}<backup><duration>{tot}</duration></backup>{lh}'
        body.append(f'<measure number="{mi}">{brk}{attrs}{tempo if mi==1 else ""}{hands}{bar}</measure>')
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
<part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>
<part id="P1">{''.join(body)}</part></score-partwise>'''
BPM = 92
tempo = f"<direction placement=\"above\"><direction-type><words/></direction-type><sound tempo=\"{BPM}\"/></direction>"
def oct_down(n): return n[:-1]+str(int(n[-1])-1)
def blk(d,sym,rh): return (d,sym,rh,[oct_down(rh[0])])
E={}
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
E['diminished']=("Diminished",[[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'G7b9',['D5','B4','Ab4','F4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7b9',['F5','D5','B4','Ab4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G7b9',['Ab5','F5','D5','B4']),
 blk(1,'C6',['A5','G5','E5','C5']), blk(1,'G7b9',['B5','Ab5','F5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]])
E['rootless-major-ninth']=("Rootless major ninth",[[
 blk(2,'C6',['C5','A4','G4','E4']), blk(2,'Cmaj9',['D5','B4','G4','E4']),
 blk(2,'C6',['E5','C5','A4','G4']), blk(2,None,['G5','E5','C5','A4'])],
 [blk(2,None,['A5','G5','E5','C5']), blk(2,'Cmaj9',['B5','G5','E5','D5']),
 blk(4,'C6',['C6','A5','G5','E5'])]])
E['dominant-seventh']=("Dominant seventh",[[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'Cmaj9',['D5','B4','G4','E4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G7b9',['Ab5','F5','D5','B4']),
 blk(1,'C6',['A5','G5','E5','C5']), blk(1,'Cmaj9',['B5','G5','E5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]])
E['chromatic']=("Chromatic",[[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'Cmaj9',['D5','B4','G4','E4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'G#m7',['G#5','F#5','D#5','B4']),
 blk(1,'Am7',['A5','G5','E5','C5']), blk(1,'B6',['B5','G#5','F#5','D#5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]])

# 2 5 1: chord tones C, E, G on C6 (the I); the 2nd, 4th and 7th degrees (D, F, B) on G7, the
# dominant of the 5th degree; the 6th degree (A) on Dm7, the ii. Each inverted to put the melody on
# top. Here A is a passing tone too, so its Dm7 block is marked like the others. The bebop
# scale's extra note, spelled G-sharp, approaches Dm7 chromatically from a half step below: C#m7.
def p_blk(d, sym, rh): return blk(d, sym, rh) + ({'rh': [PASSING_COLOR] * 4, 'lh': PASSING_COLOR},)
E['two-five-one']=("2 5 1 passing tones",[[
 blk(1,'C6',['C5','A4','G4','E4']), blk(1,'G7',['D5','B4','G4','F4']),
 blk(1,'C6',['E5','C5','A4','G4']), blk(1,'G7',['F5','D5','B4','G4']),
 blk(1,'C6',['G5','E5','C5','A4']), blk(1,'C#m7',['G#5','E5','C#5','B4']),
 p_blk(1,'Dm7',['A5','F5','D5','C5']), blk(1,'G7',['B5','G5','F5','D5'])],
 [blk(8,'C6',['C6','A5','G5','E5'])]])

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
    return [blk(dur, sym, V[v]) if not v.startswith('A.Dm7') else p_blk(dur, sym, V[v]) for v, sym in steps]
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
E['chromatic-descending']=("Chromatic, descending", bars_of(run(CHROM_DOWN, 1)) + [[blk(8,'C6',V['C'])]])
# 2 5 1, descending: every note keeps its ascending chord except A-flat, which now approaches G
# from above with the descending chromatic chord (Bbm7/Ab, as in the chromatic section).
TFO_DOWN = [("C'",'C6'), ('B.G7','G7'), ('A.Dm7','Dm7'), ('Ab.Bbm7','Bbm7/Ab'),
            ('G','C6'), ('F.G7','G7'), ('E','C6'), ('D.G7','G7')]
E['two-five-one-descending']=("2 5 1 passing tones, descending", bars_of(run(TFO_DOWN, 1)) + [[blk(8,'C6',V['C'])]])

# Detail figures: the chords the text spells out or compares, shown side by side, half or whole
# notes. Spelled chords (no melody) sit in the right hand alone; blocks keep the left-hand doubling.
BLACK, BLUE = {'rh': None, 'lh': None}, {'rh': PASSING_COLOR, 'lh': PASSING_COLOR}
def chord(d, sym, notes_, opts=BLACK): return (d, sym, notes_, [], opts)
# Barry Harris's sixth-diminished scale (the C major bebop scale), melody only: in eighth notes the
# C6 chord tones fall on the beat and the passing tones (blue) on the offbeats.
E['sixth-diminished-scale'] = ("The sixth-diminished scale", [
 [(1, 'C6' if n == 'C4' else None, [n], [], {'rh': PASSING_COLOR if is_passing([n]) else None})
  for n in ['C4','D4','E4','F4','G4','Ab4','A4','B4']], [chord(8, None, ['C5'])]])  # from middle C
# Building up: the whole scale in the left hand, an octave below where the melody will be, and the
# right hand adding the C6 block only on the chord tones (rests on the passing tones, in blue).
def lh_only(n): return (1, None, [], [n], {'lh': PASSING_COLOR})
E['scale-chord-tones'] = ("Scale in the left hand, C6 on the chord tones", [
 [(blk(1, 'C6' if n == 'C' else None, V[n]) + (BLACK,)) if n in V else lh_only(n + '4')
  for n in ['C','D','E','F','G','Ab','A','B']], [blk(8, None, V["C'"]) + (BLACK,)]])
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
 [(4, 'G7b9', ['B4','Ab4','F4','D4'], ['G2'], {'rh': PASSING_COLOR, 'lh': None}),
  (4, 'C6', ['C5','A4','G4','E4'], ['C3'], BLACK)]])
BASS_CLEF = {'detail-g7b9-c6'}  # grand staff with the left hand in F clef
# Ascending from D4, each chord stacked from the next note up and spelled as its own chord, in
# minor thirds from its root: D°7 D-F-Ab-Cb, F°7 F-Ab-Cb-Ebb, A♭°7 Ab-Cb-Ebb-Gbb, B°7 B-D-F-Ab.
E['detail-dim-names'] = ("Four names for one diminished chord", [
 [chord(4, 'Ddim7', ['Cb5','Ab4','F4','D4'], BLUE), chord(4, 'Fdim7', ['Ebb5','Cb5','Ab4','F4'], BLUE)],
 [chord(4, 'Abdim7', ['Gbb5','Ebb5','Cb5','Ab4'], BLUE), chord(4, 'Bdim7', ['Ab5','F5','D5','B4'], BLUE)]])
# Cmaj9 with its root (in red, for contrast), then without it: the rootless shape E-G-B-D.
ROOT_RED = '#E03131'
E['detail-rootless'] = ("Rootless major ninth", [
 [chord(4, 'Cmaj9', ['D5','B4','G4','E4','C4'], {'rh': [None] * 4 + [ROOT_RED], 'lh': None}), chord(4, 'Cmaj9', ['D5','B4','G4','E4'], {**BLUE, 'text': ('Rootless', PASSING_COLOR)})]])
# The two passing shapes spelled out on one treble staff: rootless Cmaj9 (E-G-B-D) and G7 with F on top and below (F-G-B-D-F).
E['detail-g7-maj9'] = ("Rootless Cmaj9 and G7", [[chord(4, 'Cmaj9', ['D5','B4','G4','E4'], BLUE), chord(4, 'G7', ['F5','D5','B4','G4','F4'], BLUE)]])
# Ascending, so the approach to A is spelled with sharps: G#m7, not Abm7.
E['detail-chromatic-up'] = ("Chromatic approaches from below", [
 [blk(4, 'G#m7', V['G#.m7']), blk(4, 'Am7', V['A'])], [blk(4, 'B6', V['B.6']), blk(4, 'C6', V["C'"])]])
E['detail-chromatic-down'] = ("Chromatic approaches from above", [
 [blk(4, 'Bbm7/Ab', V['Ab.Bbm7']), blk(4, 'Am7/G', V['G'])], [blk(4, 'Bbm7/F', V['F.Bbm7']), blk(4, 'Am7/E', V['E'])]])
# In ascending order of the melody note: D, F, A, B.
E['detail-two-five-one-voicings'] = ("G7 and Dm7 inversions", [
 [blk(4, 'G7', V['D.G7']), blk(4, 'G7', V['F.G7'])], [p_blk(4, 'Dm7', V['A.Dm7']), blk(4, 'G7', V['B.G7'])]])
E['detail-two-five-one-cadence'] = ("A 2 5 1 at the top of the scale", [
 [p_blk(4, 'Dm7', V['A.Dm7']), blk(4, 'G7', V['B.G7'])], [blk(8, 'C6', V["C'"])]])
# The chromatic approach to Dm7: its A-on-top voicing a half step lower, C#m7 with G# on top.
E['detail-two-five-one-chromatic'] = ("C#m7 approaching Dm7", [
 [blk(4, 'C#m7', V['G#.C#m7']), p_blk(4, 'Dm7', V['A.Dm7'])]])

# Examples shown without the passing-tone highlight: blue becomes black, other colours stay.
def unhighlight(measures):
    def clear(col):
        if isinstance(col, list): return [None if x == PASSING_COLOR else x for x in col]
        return None if col == PASSING_COLOR else col
    return [[c[:4] + ({**o(c), 'rh': clear(o(c).get('rh')), 'lh': clear(o(c).get('lh'))},) for c in meas]
            for meas in measures]
for _k in ['scale-chord-tones', 'detail-g7b9-c6', 'detail-dim-names', 'detail-g7-maj9',
           'detail-chromatic-up', 'detail-chromatic-down', 'detail-two-five-one-voicings',
           'detail-two-five-one-cadence', 'detail-two-five-one-chromatic']:
    E[_k] = (E[_k][0], unhighlight(E[_k][1]))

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
# Colours are explicit here: the default passing-tone test above only knows C6.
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
def m_blk(d, sym, v, plain=False):
    """A Part 2 block: blue when its melody note is a passing tone, unless `plain`."""
    rh = M[v]
    return blk(d, sym, rh) + (BLUE if m7_passing(rh[0]) and not plain else BLACK,)
def m_run(steps, dur, plain=False): return [m_blk(dur, sym, v, plain) for v, sym in steps]
def group_bar(steps, plain=False):
    """One group of 7 in a bar: six eighth notes, then the seventh note held for the last beat."""
    return m_run(steps[:-1], 1, plain) + m_run(steps[-1:], 2, plain)

# The Dm7 block on its own, a whole note: melody D on top, D-F-A-C-D, the melody doubled an octave
# lower (on one treble staff, like the C6 basic shape).
E['detail-m7-block'] = ("The Dm7 block chord", [[chord(8, 'Dm7', ['D5','C5','A4','F4','D4'])]])
E['m7-positions'] = ("Dm7 in every position", [
 [ex_blk('Dm7', M['D'])] + [ex_blk(None, M[n]) for n in 'FAC'],
 [ex_blk(None, M[n]) for n in ["D'", 'C', 'A', 'F']],
 [ex_blk(None, M['D'], 8)]])

# The group of 7, melody only, from the D above middle C: up to the seventh, then back down from
# it. Passing tones in blue.
M7_GROUP = ['D4','E4','F4','G4','A4','B4','C5']
def melody_bar(ns, sym=None):
    return [(2 if i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLUE if m7_passing(n) else BLACK)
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
    (2, None, [n], [], {'rh': [PASSING_COLOR if m7_passing(n) else CHORD], 'lh': None}) for n in M7_GROUP]])
E['m7-group-of-7'] = ("The D Dorian group of 7", [melody_bar(M7_GROUP, 'Dm7'), melody_bar(M7_GROUP[::-1])])
# The ascending group with brackets under the two half steps from a passing tone up to a chord
# tone: E to F, and B to C.
E['m7-group-half-steps'] = ("Half steps in the D Dorian group of 7", [melody_bar(M7_GROUP, 'Dm7')])
# The group in the left hand, an octave below the melody; Dm7 blocks on the chord tones only.
def m_lh_bar(ns, sym=None):
    """`ns` are left-hand notes: a chord tone takes its block above it, a passing tone stands alone."""
    out = []
    for i, n in enumerate(ns):
        d = 2 if i == len(ns) - 1 else 1
        if m7_passing(n): out.append((d, None, [], [n], PLAIN))
        else: out.append(blk(d, sym if i == 0 else None, M[n[:-1]]) + (PLAIN,))
    return out
E['m7-group-chord-tones'] = ("Group of 7 in the left hand, Dm7 on the chord tones", [m_lh_bar(M7_GROUP, 'Dm7')])
E['exercise-m7-group-chord-tones'] = ("Exercise: group of 7 in the left hand", [
 m_lh_bar(M7_GROUP, 'Dm7'), m_lh_bar(M7_GROUP[::-1])])

M7_DIM = [('D','Dm7'),('E.dim','A7b9'),('F','Dm7'),('G.dim','A7b9'),('A','Dm7'),('B.dim','Ddim7'),('C','Dm7')]
E['m7-diminished'] = ("Diminished, on Dm7", [group_bar(M7_DIM)])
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
     degree(i, {'rh': [PASSING_COLOR] * 4, 'lh': None} if n == 'A4' else BLACK))
    for i, n in enumerate(M7_GROUP)]])
# The diatonic seventh chords of C major, note heads only, Am7 highlighted.
C_DIATONIC = [('Cmaj7', ['B4','G4','E4','C4']), ('Dm7', ['C5','A4','F4','D4']), ('Em7', ['D5','B4','G4','E4']),
              ('Fmaj7', ['E5','C5','A4','F4']), ('G7', ['F5','D5','B4','G4']), ('Am7', ['G5','E5','C5','A4']),
              ('Bm7b5', ['A5','F5','D5','B4'])]
E['m7-c-diatonic'] = ("The diatonic seventh chords of C major", [[
    (2, sym, ns, [], degree(i, {'rh': [PASSING_COLOR] * 4, 'lh': None} if sym == 'Am7' else BLACK))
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
        color = PASSING_COLOR if n in lit else None
        if not v:  # skipped in the right hand: the left hand alone keeps the melody line
            out.append((d, sym, [], [n + '4'], {'lh': color}))
            continue
        rh = M[v]
        out.append((d, sym, rh, [oct_down(rh[0])], {'rh': [color] * len(rh), 'lh': color}))
    return out
# The group with Am7 on E and G (highlighted); A keeps Dm7, and B is not harmonised yet, so
# skipped in the right hand.
E['m7-group-am7'] = ("Am7 on E and G", [hl(
    [('D','Dm7','D'),('E.Am7','Am7/E','E'),('F','Dm7/F','F'),('G.Am7','Am7/G','G'),('A','Dm7/A','A'),(None,None,'B'),('C','Dm7/C','C')],
    {'E','G'})])
# The same, now with G7 over B on the sixth degree (highlighted).
E['m7-group-g7'] = ("G7 on B", [hl(
    [('D','Dm7','D'),('E.Am7','Am7/E','E'),('F','Dm7/F','F'),('G.Am7','Am7/G','G'),('A','Dm7/A','A'),('B.G7','G7/B','B'),('C','Dm7/C','C')],
    {'B'})])
M7_DIA = [('D','Dm7'),('E.Am7','Am7'),('F','Dm7'),('G.Am7','Am7'),('A','Dm7'),('B.G7','G7'),('C','Dm7')]

# Chromatic, ascending: E and B sit a half step below F and C, so each takes its target's Dm7
# voicing a half step lower, a C#m7 under the melody note. G is a whole step from A: it keeps Am7.
M7_CHR_UP = [('D','Dm7'),('E.C#m7','C#m7/E'),('F','Dm7/F'),('G.Am7','Am7'),('A','Dm7'),('B.C#m7','C#m7/B'),('C','Dm7/C')]
# Descending, no passing tone sits a half step above its target (B-A, G-F and E-D are whole
# steps), so the technique does not apply: every passing tone falls back to its diatonic voicing.
M7_CHR_DOWN = list(reversed(M7_DIA))
E['detail-m7-chromatic-up'] = ("Chromatic approaches from below, on Dm7", [
 [m_blk(4, 'C#m7/E', 'E.C#m7', True), m_blk(4, 'Dm7/F', 'F', True)],
 [m_blk(4, 'C#m7/B', 'B.C#m7', True), m_blk(4, 'Dm7/C', 'C', True)]])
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
# The whole lesson in one figure, ascending (chromatic approaches) and descending (diatonic), plain.
# Every block named, slash chords marking the inversion, as in the detail examples.
M7_CHR_UP_NAMED = [('D','Dm7'),('E.C#m7','C#m7/E'),('F','Dm7/F'),('G.Am7','Am7/G'),('A','Dm7/A'),('B.C#m7','C#m7/B'),('C','Dm7/C')]
M7_CHR_DOWN_NAMED = [('C','Dm7/C'),('B.G7','G7/B'),('A','Dm7/A'),('G.Am7','Am7/G'),('F','Dm7/F'),('E.Am7','Am7/E'),('D','Dm7')]
E['m7-chromatic-up-down'] = ("Chromatic, on Dm7, ascending and descending",
                             m_up_down(M7_CHR_UP_NAMED, M7_CHR_DOWN_NAMED, named=True))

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
def d_blk(d, sym, v, plain=False):
    """A Part 3 block: blue when its melody note is a passing tone, unless `plain`."""
    rh = D7[v]
    return blk(d, sym, rh) + (BLUE if dom_passing(rh[0]) and not plain else BLACK,)
def d_run(steps, dur, plain=False): return [d_blk(dur, sym, v, plain) for v, sym in steps]
def d_group_bar(steps, plain=False):
    """One group of 7 in a bar: six eighth notes, then the seventh note held for the last beat."""
    return d_run(steps[:-1], 1, plain) + d_run(steps[-1:], 2, plain)

# The G7 block on its own, a whole note: melody G on top, G-B-D-F-G, the melody doubled an octave
# lower (on one treble staff, like the C6 basic shape and the Dm7 block).
E['detail-dom7-block'] = ("The G7 block chord", [[chord(8, 'G7', ['G4','F4','D4','B3','G3'])]])
E['dom7-positions'] = ("G7 in every position", [
 [ex_blk('G7', D7['G'])] + [ex_blk(None, D7[n]) for n in 'BDF'],
 [ex_blk(None, D7[n]) for n in ["G'", 'F', 'D', 'B']],
 [ex_blk(None, D7['G'], 8)]])

# The group of 7, melody only, from the G above middle C: ascending to the seventh, then
# descending from it. Passing tones in blue.
DOM_GROUP = ['G4','A4','B4','C5','D5','E5','F5']
def dom_melody_bar(ns, sym=None):
    return [(2 if i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLUE if dom_passing(n) else BLACK)
            for i, n in enumerate(ns)]
# The G Mixolydian mode on its own, G4 to F5: note heads only, all seven notes in one bar.
E['dom7-mixolydian'] = ("The G Mixolydian mode", [[(2, None, [n], [], BLACK) for n in DOM_GROUP]])
# The group of 7 sorted into its two kinds of note: the G7 chord tones (green) and the passing
# tones (blue). Note heads only; the caption names the colours.
E['dom7-group-tones'] = ("Chord tones and passing tones of G7", [[
    (2, None, [n], [], {'rh': [PASSING_COLOR if dom_passing(n) else CHORD], 'lh': None}) for n in DOM_GROUP]])
STEMLESS.update({'dom7-mixolydian': 7, 'dom7-group-tones': 7})
DOM_UP_DOWN = [dom_melody_bar(DOM_GROUP, 'G7'), dom_melody_bar(DOM_GROUP[::-1])]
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
E['dom7-group-chord-tones'] = ("Group of 7 in the left hand, G7 on the chord tones", [dom_lh_bar(DOM_GROUP, 'G7')])
E['exercise-dom7-group-chord-tones'] = ("Exercise: G Mixolydian group of 7 in the left hand", [
 dom_lh_bar(DOM_GROUP, 'G7'), dom_lh_bar(DOM_GROUP[::-1])])

DOM_DIM = [('G','G7'),('A.dim','D7b9'),('B','G7'),('C.dim','D7b9'),('D','G7'),('E.dim','Gdim7'),('F','G7')]
E['dom7-diminished'] = ("Diminished, on G7", [d_group_bar(DOM_DIM)])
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
     degree(i, {'rh': [PASSING_COLOR] * 4, 'lh': None} if n == 'D5' else BLACK))
    for i, n in enumerate(DOM_GROUP)]])
# The diatonic seventh chords of C major, note heads only, Dm7 highlighted on the second degree.
E['dom7-c-diatonic'] = ("The diatonic seventh chords of C major, Dm7 on the second degree", [[
    (2, sym, ns, [], degree(i, {'rh': [PASSING_COLOR] * 4, 'lh': None} if sym == 'Dm7' else BLACK))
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
        color = PASSING_COLOR if n[:-1] in lit else None
        if not v:  # skipped in the right hand: the left hand alone keeps the melody line
            out.append((d, sym, [], [oct_down(n)], {'lh': color}))
            continue
        rh = D7[v]
        out.append((d, sym, rh, [oct_down(rh[0])], {'rh': [color] * len(rh), 'lh': color}))
    return out
# The group with Dm7 on A and C (highlighted); E is not harmonised yet, so skipped in the right hand.
E['dom7-group-dm7'] = ("Dm7 on A and C", [dom_hl(
    [('G','G7','G4'),('A.Dm7','Dm7/A','A4'),('B','G7/B','B4'),('C.Dm7','Dm7/C','C5'),('D','G7/D','D5'),(None,None,'E5'),('F','G7/F','F5')],
    {'A','C'})])
# The same, now with C6 over E on the sixth degree (highlighted).
E['dom7-group-c6'] = ("C6 on E", [dom_hl(
    [('G','G7','G4'),('A.Dm7','Dm7/A','A4'),('B','G7/B','B4'),('C.Dm7','Dm7/C','C5'),('D','G7/D','D5'),('E.C6','C6/E','E5'),('F','G7/F','F5')],
    {'E'})])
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
# The whole lesson in one figure, ascending and descending, plain. Every block named, slash
# chords marking the inversion, as in the detail examples.
E['dom7-chromatic-ascending-descending'] = ("Chromatic, on G7, ascending and descending",
                               d_up_down(DOM_CHR_UP, DOM_CHR_DOWN, named=True))

# ---- Course Part 4: harmonising a 2 5 1 progression -------------------------------------------
# Dm7, G7 and C6 together, each chord harmonised as its own part taught it: Dm7 on the D Dorian
# group of 7 with Part 2's voicings (the M table), G7 on the G Mixolydian group of 7 with Part 3's
# (the D7 table), and C6, the 1, as a C6 block from Part 1 (the V table). No voicing is new here.
# The melody is one line through the progression, a bar a chord:
#   line A: the Dm7 group descending from C to D, the G7 group ascending from G to F, then F
#           resolving a half step to E, the third of C6 (C6/E);
#   line B: the Dm7 group ascending from D to C, the G7 group descending from F to G, then G
#           resolving a fourth higher to C (C6).
# Each step is (melody, voicing key, symbol). Plain black throughout (owner ruling, 17-12-2026):
# a block is coloured only where the lesson's text explains it, which is `lit`.
def p_step(d, step, lit=()):
    n, v, sym = step
    table = V if v in V and n == 'C6' else M if n == 'Dm7' else D7
    rh = table[v]
    color = PASSING_COLOR if v in lit else None
    return (d, sym, rh, [oct_down(rh[0])], {'rh': [color] * len(rh), 'lh': color})
def p_bar(chord_, steps, lit=()):
    """One bar of a 2 5 1 line: a group of 7 (six eighths, the seventh note held for a beat), or
    the C6 block it resolves to as a whole note."""
    if len(steps) == 1: return [p_step(8, (chord_, *steps[0]), lit)]
    return [p_step(2 if i == len(steps) - 1 else 1, (chord_, *st), lit) for i, st in enumerate(steps)]
def p_line(dm7, g7, c6, lit=(), named=True):
    """A 2 5 1 line, three bars. Unless `named`, only each bar's first block carries its symbol."""
    bars = [p_bar('Dm7', dm7, lit), p_bar('G7', g7, lit), p_bar('C6', c6, lit)]
    if named: return bars
    return [[c if j == 0 else (c[0], None, *c[2:]) for j, c in enumerate(bar)] for bar in bars]
# C6, the 1: E on top after line A (E-G-A-C-E), C on top after line B (C-E-G-A-C), as in Part 1.
C6_AFTER_A, C6_AFTER_B = [('E', 'C6/E')], [('C', 'C6')]

# The three chords connected, the melody moving to the nearest tone of the next chord: Dm7/C, the
# seventh of Dm7 on top, falls a half step to B, the third of G7 (G7/B, B-D-F-G-B, Part 2's G7
# over B), and rises again to C, the root of C6 (C-E-G-A-C, Part 1's top C6).
E['detail-progression-blocks'] = ("Dm7, G7 and C6 in block chords", [
 [p_step(4, ('Dm7', 'C', 'Dm7/C')), (4, 'G7/B', M['B.G7'], [oct_down(M['B.G7'][0])], BLACK)],
 [p_step(8, ('C6', "C'", 'C6'))]])
# Exercise: from each Dm7 position, the nearest G7 and C6 blocks: D-D-E, F-F-E, A-G-G and C-B-C on
# top. Dm7 and G7 a half note each, C6 a whole note; every block named, the chord changing.
def p_round(dm7, g7, c6):
    (dv, ds), (gv, gs), (cv, cs) = dm7, g7, c6
    g = D7[gv] if gv in D7 else M[gv]
    return [[p_step(4, ('Dm7', dv, ds)), (4, gs, g, [oct_down(g[0])], PLAIN)],
            [(8, cs, V[cv], [oct_down(V[cv][0])], PLAIN)]]
E['exercise-progression-positions'] = ("Exercise: the 2 5 1 from every Dm7 position",
    p_round(('D', 'Dm7'), ('D', 'G7/D'), ('E', 'C6/E')) + p_round(('F', 'Dm7/F'), ('F', 'G7/F'), ('E', 'C6/E')) +
    p_round(('A', 'Dm7/A'), ("G'", 'G7'), ('G', 'C6/G')) + p_round(('C', 'Dm7/C'), ('B.G7', 'G7/B'), ("C'", 'C6')))

# The line, melody only: line A, a chord symbol at the start of each bar.
P_LINE_A = [['C6','B5','A5','G5','F5','E5','D5'], ['G4','A4','B4','C5','D5','E5','F5'], ['E5']]
P_LINE_B = [['D5','E5','F5','G5','A5','B5','C6'], ['F5','E5','D5','C5','B4','A4','G4'], ['C5']]
def p_melody(line):
    out = []
    for sym, ns in zip(['Dm7', 'G7', 'C6'], line):
        out.append([(8 if len(ns) == 1 else 2 if i == len(ns) - 1 else 1, sym if i == 0 else None, [n], [], BLACK)
                    for i, n in enumerate(ns)])
    return out
E['progression-line'] = ("A 2 5 1 line", p_melody(P_LINE_A))
# The line in the left hand, an octave below the melody, with the blocks on the chord tones of
# each bar's chord only: Dm7 on D, F, A, C; G7 on G, B, D, F; C6 on its own bar.
P_TONES = {'Dm7': M7_TONES, 'G7': DOM_TONES}
def p_chord_tones(line):
    out = []
    for sym, ns in zip(['Dm7', 'G7', 'C6'], line):
        bar = []
        for i, n in enumerate(ns):
            d = 8 if len(ns) == 1 else 2 if i == len(ns) - 1 else 1
            # Inverted blocks name their bass, the melody note doubled below: Dm7/C, G7/F.
            name = (sym if n[:-1] == sym[0] else f'{sym}/{n[:-1]}') if i == 0 else None
            if sym == 'C6': bar.append((d, 'C6/E' if n == 'E5' else 'C6', V[n[:-1]], [oct_down(n)], PLAIN)); continue
            if n[:-1] not in P_TONES[sym]: bar.append((d, name, [], [oct_down(n)], PLAIN)); continue
            table, key = (M, 'C' if n == 'C6' else n[:-1]) if sym == 'Dm7' else (D7, n[:-1])
            bar.append((d, name, table[key], [oct_down(n)], PLAIN))
        out.append(bar)
    return out
E['progression-chord-tones'] = ("A 2 5 1 line in the left hand, blocks on the chord tones", p_chord_tones(P_LINE_A))
E['exercise-progression-chord-tones'] = ("Exercise: 2 5 1 lines, blocks on the chord tones",
                                         p_chord_tones(P_LINE_A) + p_chord_tones(P_LINE_B))

# Each technique on line A, every block named, then the exercise on lines A and B, each bar's
# first block named. Dm7's passing tones take Part 2's chords, G7's take Part 3's.
# Every inverted block names its bass (owner ruling: these scores carry C6/E, so every inverted
# block is a slash chord), the passing chords included: A7b9/G, Ddim7/B, D7b9/A, Gdim7/E.
P_DIM_A = ([('C','Dm7/C'),('B.dim','Ddim7/B'),('A','Dm7/A'),('G.dim','A7b9/G'),('F','Dm7/F'),('E.dim','A7b9/E'),('D','Dm7')],
           [('G','G7'),('A.dim','D7b9/A'),('B','G7/B'),('C.dim','D7b9/C'),('D','G7/D'),('E.dim','Gdim7/E'),('F','G7/F')], C6_AFTER_A)
P_DIM_B = ([('D','Dm7'),('E.dim','A7b9/E'),('F','Dm7/F'),('G.dim','A7b9/G'),('A','Dm7/A'),('B.dim','Ddim7/B'),('C','Dm7/C')],
           [('F','G7/F'),('E.dim','Gdim7/E'),('D','G7/D'),('C.dim','D7b9/C'),('B','G7/B'),('A.dim','D7b9/A'),('G','G7')], C6_AFTER_B)
P_DIA_A = ([('C','Dm7/C'),('B.G7','G7/B'),('A','Dm7/A'),('G.Am7','Am7/G'),('F','Dm7/F'),('E.Am7','Am7/E'),('D','Dm7')],
           [('G','G7'),('A.Dm7','Dm7/A'),('B','G7/B'),('C.Dm7','Dm7/C'),('D','G7/D'),('E.C6','C6/E'),('F','G7/F')], C6_AFTER_A)
P_DIA_B = ([('D','Dm7'),('E.Am7','Am7/E'),('F','Dm7/F'),('G.Am7','Am7/G'),('A','Dm7/A'),('B.G7','G7/B'),('C','Dm7/C')],
           [('F','G7/F'),('E.C6','C6/E'),('D','G7/D'),('C.Dm7','Dm7/C'),('B','G7/B'),('A.Dm7','Dm7/A'),('G','G7')], C6_AFTER_B)
# Chromatic: a half-step approach only where the line has one, by direction. Line A: the Dm7 group
# descending has none (B-A, G-F, E-D are whole steps), so Dm7 keeps its diatonic voicings; the G7
# group ascending has E to F, F#7/E. Line B: the Dm7 group ascending has E to F and B to C, C#m7/E
# and C#m7/B; the G7 group descending has C to B, Ab7/C.
P_CHR_A = (P_DIA_A[0], [('G','G7'),('A.Dm7','Dm7/A'),('B','G7/B'),('C.Dm7','Dm7/C'),('D','G7/D'),('E.F#7','F#7/E'),('F','G7/F')], C6_AFTER_A)
P_CHR_B = ([('D','Dm7'),('E.C#m7','C#m7/E'),('F','Dm7/F'),('G.Am7','Am7/G'),('A','Dm7/A'),('B.C#m7','C#m7/B'),('C','Dm7/C')],
           [('F','G7/F'),('E.C6','C6/E'),('D','G7/D'),('C.Ab7','Ab7/C'),('B','G7/B'),('A.Dm7','Dm7/A'),('G','G7')], C6_AFTER_B)
E['progression-diminished'] = ("Diminished passing tones on a 2 5 1", p_line(*P_DIM_A))
E['progression-diatonic'] = ("Diatonic passing tones on a 2 5 1", p_line(*P_DIA_A))
# The chromatic approach chords are the subject of their lesson's text, so they alone are coloured.
E['progression-chromatic-a'] = ("Chromatic passing tones on a 2 5 1, line A", p_line(*P_CHR_A, lit={'E.F#7'}))
E['progression-chromatic-b'] = ("Chromatic passing tones on a 2 5 1, line B",
                                p_line(*P_CHR_B, lit={'E.C#m7', 'B.C#m7', 'C.Ab7'}))
E['exercise-progression-diminished'] = ("Exercise: diminished, on a 2 5 1", p_line(*P_DIM_A, named=False) + p_line(*P_DIM_B, named=False))
E['exercise-progression-diatonic'] = ("Exercise: diatonic, on a 2 5 1", p_line(*P_DIA_A, named=False) + p_line(*P_DIA_B, named=False))
E['exercise-progression-chromatic'] = ("Exercise: chromatic, on a 2 5 1", p_line(*P_CHR_A, named=False) + p_line(*P_CHR_B, named=False))
# Line layout: the Dm7 bar on a line of its own, then G7 and C6 together, as the Part 1 exercises.
# A six-bar exercise does that for each of its two lines; the positions exercise is two rounds a line.
P4_LINES = {'progression-line', 'progression-chord-tones', 'progression-diminished', 'progression-diatonic',
               'progression-chromatic-a', 'progression-chromatic-b'}
BREAKS = {k: {2, 4, 5} for k in E if k.startswith('exercise-progression-') and k != 'exercise-progression-positions'}
BREAKS['exercise-progression-positions'] = {5}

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
    """Chord timings (from the score durations) + x positions (from the SVG's right-hand
    noteheads: every chord has a right hand, while the left hand may rest). The heads, in
    reading order, are dealt out to the chords by each chord's note count; a chord with a
    second displaces one head sideways, so the cursor sits at the centre of the chord's heads."""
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
    t, events = 0.0, []
    pad = 2 * (systems[0][1] - systems[0][0]) / 4  # two staff spaces above and below
    for (d, *_rest), (i, x) in zip(chords, xs):
        e = {"t": round(t, 3), "end": round(t + d * eighth, 3), "x": round(x / width * 100, 2)}
        if len(systems) > 1:  # vertical extent of the chord's own line
            e["top"] = round(max(0, systems[i][0] - pad) / height * 100, 2)
            e["bottom"] = round(min(height, systems[i][3] + pad) / height * 100, 2)
        events.append(e)
        t += d * eighth
    if not timed:  # a drill's timing comes from the render it is played with: positions only
        events = [{f: v for f, v in e.items() if f not in ("t", "end")} for e in events]
    json.dump(events, open(os.path.join(out, f"{k}.cursor.json"), "w"))

MULTI_LINE = {'m7-chromatic-up-down', 'dom7-chromatic-ascending-descending'} | P4_LINES  # non-exercise examples laid out like the exercises
def render_examples(only):
    for k, (t, m) in E.items():
        if only and k not in only: continue
        src = os.path.join(OUT, f"{k}.musicxml")
        multi = k.startswith('exercise-')
        xml = build(t, m, lines=multi or k in MULTI_LINE, bass=k in BASS_CLEF, breaks=BREAKS.get(k))
        open(src, "w").write(stemless(xml, STEMLESS[k]) if k in STEMLESS else xml)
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
            subprocess.run([MSCORE, *style, "-o", os.path.join(OUT, f"{k}.mp3"), silent],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        # MuseScore suffixes page numbers on SVG output; examples are one page each.
        os.replace(os.path.join(OUT, f"{k}-1.svg"), os.path.join(OUT, f"{k}.svg"))
        if k in BRACKETS: add_brackets(k, BRACKETS[k])
        write_cursor(k, m)
        print("rendered", k)

# Drills: an exercise of the course in every key, for the Drills box under its Exercise box.
# Which exercises, and in which keys, is course data (`exercises[].drill.score` names the example
# above to transpose; `drills.keys` lists the keys), so a new drill is a data change and a re-run:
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
ALTER = {'bb': -2, 'b': -1, '': 0, '#': 1}
SPELL = {v: a for a, v in ALTER.items()}
def interval(key):
    """(letter steps, semitones) from C to the key's tonic: up as far as F (a fourth), down from
    G flat on, so every key's exercise stays within a tritone of where it is written in C."""
    steps, semis = LETTERS.index(key[0]), STEP[key[0]] + ALTER[key[1:]]
    return (steps, semis) if semis <= 5 else (steps - 7, semis - 12)
def transpose(n, key):
    """A note name (`Ab4`) moved to the key, keeping its letter distance so the spelling follows
    the key signature."""
    letter, alt, octave = re.fullmatch(r'([A-G])(bb|b|#)?(\d)', n).groups()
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
def transposed(measures, key):
    return [[(c[0], transpose_symbol(c[1], key), [transpose(n, key) for n in c[2]],
              [transpose(n, key) for n in c[3]], *c[4:]) for c in meas] for meas in measures]
COURSE = os.path.join(os.path.dirname(__file__), "..", "..", "src", "courses", "block-chords", "block-chords.11tydata.json")
DRILLS_OUT = os.path.join(os.path.dirname(__file__), "..", "..", "src", "assets", "courses", "block-chords", "drills")
def render_drills(only):
    if not only or 'drills' in only:
        course = json.load(open(COURSE))
        for exercise in course.get("exercises", []):
            k = exercise.get("drill", {}).get("score")
            if not k: continue
            t, m = E[k]
            out = os.path.join(DRILLS_OUT, k)
            os.makedirs(out, exist_ok=True)
            multi = k.startswith('exercise-')
            mss = "multi-line.mss" if multi or k in MULTI_LINE else "detail.mss" if k.startswith("detail-") else None
            style = ["-S", os.path.join(os.path.dirname(__file__), mss)] if mss else []
            for key in course["drills"]["keys"]:
                measures = transposed(m, key)
                xml = build(t, measures, lines=multi or k in MULTI_LINE, bass=k in BASS_CLEF, fifths=KEY_FIFTHS[key])
                src = os.path.join(out, f"{key}.musicxml")
                open(src, "w").write(stemless(xml, STEMLESS[k]) if k in STEMLESS else xml)
                subprocess.run([MSCORE, *style, "-o", os.path.join(out, f"{key}.svg"), "-T", "10", src],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
                os.replace(os.path.join(out, f"{key}-1.svg"), os.path.join(out, f"{key}.svg"))
                write_cursor(key, measures, out=out, timed=False)
                print("rendered drill", k, key)

# Rendering only when run as a script: the separate jazzjam-videos pipeline imports this module
# for its example data, and importing it must not overwrite the site's assets.
if __name__ == "__main__":
    only = set(sys.argv[1:])  # optional example keys (or `drills`): render just those
    os.makedirs(OUT, exist_ok=True)
    render_examples(only)
    render_drills(only)
