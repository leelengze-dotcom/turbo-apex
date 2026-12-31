/**
 * Original compositions for TURBO APEX '98.
 * Each section: chord progression (one or two chords per bar, '|' separated)
 * and a lead line of note:duration tokens (duration in 16th steps; '-' rests).
 */
export type DrumStyle = 'rock' | 'euro' | 'funk' | 'shuffle' | 'half';
export type BassStyle = 'drive' | 'octave' | 'funk' | 'walk' | 'root';
export type ArpStyle = 'stab' | 'up' | 'pad' | 'power' | 'ep' | 'none';

export interface SectionDef {
  bars: number;
  chords: string;
  lead: string;
  drums?: DrumStyle;
  arp?: ArpStyle;
  fill?: boolean;
}

export interface SongDef {
  title: string;
  bpm: number;
  swing?: number;
  drums: DrumStyle;
  bass: BassStyle;
  arp: ArpStyle;
  lead: 'saw' | 'square' | 'guitar' | 'brass' | 'bell';
  leadVol?: number;
  sections: Record<string, SectionDef>;
  form: string[];
  loopFrom?: number;
}

export const SONGS: Record<string, SongDef> = {
  // ------------------------------------------------------------------ title / attract
  title: {
    title: 'INSERT YOUR DREAM',
    bpm: 140,
    drums: 'euro',
    bass: 'octave',
    arp: 'up',
    lead: 'saw',
    sections: {
      intro: {
        bars: 4,
        chords: 'Fmaj7 | G | Em7 | Am',
        lead: '-:16 | -:16 | -:8 E5:2 G5:2 A5:2 B5:2 | C6:8 B5:4 G5:4',
        drums: 'half',
      },
      a: {
        bars: 8,
        chords: 'Am | F | C | G | Am | F | C | E7',
        lead:
          'A5:3 C6:3 E6:2 D6:4 C6:2 B5:2 | A5:6 F5:2 A5:4 C6:4 | G5:3 E5:3 G5:2 C6:4 B5:4 | D6:8 B5:4 G5:4 |' +
          ' A5:3 C6:3 E6:2 G6:4 F6:2 E6:2 | F6:6 E6:2 D6:4 C6:4 | E6:3 D6:3 C6:2 G5:4 C6:4 | B5:12 G#5:4',
      },
      b: {
        bars: 8,
        chords: 'F | G | Em | Am | Dm | G | C E7 | Am',
        lead:
          'C6:4 A5:4 C6:4 F6:4 | D6:6 B5:2 G5:8 | E6:4 B5:4 G5:4 E6:4 | C6:12 A5:4 |' +
          ' D6:4 F6:4 A6:4 F6:4 | G6:6 F6:2 D6:8 | E6:4 G6:4 B6:4 G#6:4 | A6:16',
        arp: 'stab',
      },
    },
    form: ['intro', 'a', 'b', 'a', 'b'],
    loopFrom: 1,
  },

  // ------------------------------------------------------------------ track 1: bright pop-rock
  sunshine: {
    title: 'SUNSHINE ON THE APEX',
    bpm: 152,
    drums: 'rock',
    bass: 'drive',
    arp: 'power',
    lead: 'guitar',
    sections: {
      intro: {
        bars: 4,
        chords: 'E5 | E5 | C5 D5 | E5',
        lead: 'E5:2 E5:2 G5:2 E5:2 A5:2 E5:2 B5:2 A5:2 | G5:4 E5:4 D5:4 B4:4 | C5:2 E5:2 G5:4 D5:2 F#5:2 A5:4 | B5:16',
      },
      a: {
        bars: 8,
        chords: 'E | B | C#m | A | E | B | A | B',
        lead:
          'B5:4 G#5:2 E5:2 B5:4 C#6:4 | B5:6 A5:2 F#5:8 | E5:4 G#5:2 B5:2 C#6:4 E6:4 | C#6:12 B5:4 |' +
          ' B5:4 G#5:2 E5:2 B5:4 E6:4 | D#6:6 C#6:2 B5:8 | C#6:4 B5:4 A5:4 C#6:4 | B5:16',
      },
      b: {
        bars: 8,
        chords: 'A | B | G#m | C#m | A | B | C | D',
        lead:
          'C#6:4 E6:4 F#6:4 E6:4 | D#6:4 B5:4 F#5:8 | G#5:4 B5:4 D#6:4 E6:4 | C#6:16 |' +
          ' A5:2 C#6:2 E6:4 A6:4 G#6:4 | F#6:4 D#6:4 B5:8 | C6:2 E6:2 G6:4 C7:8 | D7:4 A6:4 F#6:4 D6:4',
      },
      c: {
        bars: 8,
        chords: 'E | G#m | A | B | E | G#m | A | B',
        lead:
          'E6:6 B5:2 E6:4 F#6:4 | G#6:8 F#6:4 E6:4 | E6:4 C#6:4 E6:4 A6:4 | F#6:12 D#6:4 |' +
          ' E6:6 B5:2 E6:4 F#6:4 | G#6:8 B6:4 G#6:4 | A6:4 G#6:4 F#6:4 E6:4 | F#6:4 G#6:4 A6:4 B6:4',
        arp: 'stab',
      },
    },
    form: ['intro', 'a', 'b', 'c', 'a', 'c'],
    loopFrom: 1,
  },

  // ------------------------------------------------------------------ track 2: breezy funk-fusion
  emerald: {
    title: 'EMERALD BREEZE',
    bpm: 124,
    swing: 0.12,
    drums: 'funk',
    bass: 'funk',
    arp: 'ep',
    lead: 'brass',
    sections: {
      intro: {
        bars: 4,
        chords: 'Dm9 | G9 | Dm9 | G9',
        lead: '-:16 | -:16 | -:12 A5:2 C6:2 | D6:6 E6:2 F6:4 E6:4',
      },
      a: {
        bars: 8,
        chords: 'Dm9 | G9 | Cmaj7 | Am7 | Dm9 | G9 | Em7 | A7',
        lead:
          'D6:3 F6:3 A6:4 G6:2 F6:4 | E6:6 D6:2 B5:8 | C6:3 E6:3 G6:4 B6:2 A6:4 | E6:16 |' +
          ' F6:3 E6:3 D6:4 C6:2 D6:4 | B5:6 C6:2 D6:8 | E6:4 G6:4 F6:4 E6:4 | C#6:12 E6:4',
      },
      b: {
        bars: 8,
        chords: 'Bbmaj7 | C | Am7 | Dm9 | Bbmaj7 | C | E7 | A7',
        lead:
          'F6:4 D6:4 F6:4 A6:4 | G6:6 E6:2 C6:8 | E6:4 C6:4 E6:4 G6:4 | F6:12 A5:4 |' +
          ' D6:4 F6:4 A6:4 D7:4 | C7:6 Bb6:2 G6:8 | G#6:4 E6:4 B5:4 D6:4 | C#6:16',
        arp: 'pad',
      },
    },
    form: ['intro', 'a', 'b', 'a', 'b'],
    loopFrom: 1,
  },

  // ------------------------------------------------------------------ track 3: dark driving eurobeat
  midnight: {
    title: 'MIDNIGHT SUMMIT',
    bpm: 156,
    drums: 'euro',
    bass: 'octave',
    arp: 'up',
    lead: 'saw',
    sections: {
      intro: {
        bars: 4,
        chords: 'Cm | Ab | Bb | G',
        lead: 'C5:2 G5:2 C6:2 G5:2 Eb6:2 G5:2 D6:2 G5:2 | C6:2 Ab5:2 Eb5:2 Ab5:2 C6:4 Eb6:4 | D6:2 Bb5:2 F5:2 Bb5:2 D6:4 F6:4 | G6:8 F6:4 D6:4',
        drums: 'half',
      },
      a: {
        bars: 8,
        chords: 'Cm | Ab | Eb | Bb | Cm | Ab | Bb | G',
        lead:
          'G5:3 C6:3 Eb6:2 D6:4 C6:4 | C6:6 Eb6:2 Ab6:8 | G6:3 Eb6:3 Bb5:2 G6:4 F6:4 | F6:12 D6:4 |' +
          ' Eb6:3 D6:3 C6:2 G5:4 C6:4 | Eb6:6 F6:2 Ab6:8 | G6:4 F6:4 D6:4 Bb5:4 | B5:12 D6:4',
      },
      b: {
        bars: 8,
        chords: 'Ab | Bb | Gm | Cm | Ab | Bb | Fm G | Cm',
        lead:
          'C6:4 Eb6:4 Ab6:4 G6:4 | F6:4 D6:4 Bb5:8 | D6:4 G6:4 Bb6:4 A6:4 | G6:12 Eb6:4 |' +
          ' Ab6:4 G6:4 F6:4 Eb6:4 | D6:4 Eb6:4 F6:8 | Ab6:4 G6:4 F6:4 D6:4 | C6:16',
        arp: 'stab',
      },
    },
    form: ['intro', 'a', 'b', 'a', 'b'],
    loopFrom: 1,
  },

  // ------------------------------------------------------------------ select screens
  select: {
    title: 'CHOOSE YOUR MACHINE',
    bpm: 132,
    drums: 'funk',
    bass: 'octave',
    arp: 'stab',
    lead: 'square',
    leadVol: 0.8,
    sections: {
      a: {
        bars: 8,
        chords: 'Fmaj7 | Em7 | Dm7 | Cmaj7 | Fmaj7 | Em7 | Dm7 | G',
        lead:
          'A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | G5:2 B5:2 D6:4 C6:2 B5:2 G5:4 | F5:2 A5:2 C6:4 B5:2 A5:2 F5:4 | E5:4 G5:4 C6:8 |' +
          ' A5:2 C6:2 F6:4 E6:2 D6:2 C6:4 | B5:2 D6:2 G6:4 F6:2 E6:2 D6:4 | C6:4 A5:4 F5:4 A5:4 | B5:8 D6:8',
      },
    },
    form: ['a'],
  },

  // ------------------------------------------------------------------ results / name entry
  results: {
    title: 'WINNER\'S CIRCLE',
    bpm: 118,
    drums: 'shuffle',
    bass: 'walk',
    arp: 'ep',
    lead: 'bell',
    sections: {
      a: {
        bars: 8,
        chords: 'Cmaj7 | Am7 | Dm7 | G | Cmaj7 | Am7 | Dm7 G | C',
        lead:
          'E6:4 G6:4 B6:4 G6:4 | C7:6 A6:2 E6:8 | F6:4 A6:4 C7:4 A6:4 | B6:8 G6:8 |' +
          ' E6:4 G6:4 B6:4 D7:4 | C7:4 B6:4 A6:8 | F6:4 A6:4 G6:4 D6:4 | C6:16',
      },
    },
    form: ['a'],
  },

  // ------------------------------------------------------------------ game over (short, sad, loops softly)
  gameover: {
    title: 'SEE YOU NEXT TIME',
    bpm: 90,
    drums: 'half',
    bass: 'root',
    arp: 'pad',
    lead: 'bell',
    leadVol: 0.8,
    sections: {
      a: {
        bars: 4,
        chords: 'Am | F | Dm | E',
        lead: 'E6:8 C6:8 | A5:8 C6:8 | F6:8 D6:8 | B5:8 G#5:8',
        fill: false,
      },
    },
    form: ['a'],
  },
};
