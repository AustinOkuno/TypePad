import { Extension, InputRule } from '@tiptap/core';

/**
 * Common typos fixed as you type, when you finish the word. Only words that are
 * never right as typed are listed (so "its", "were", "well", "wont" stay alone).
 * Backspace right after a correction puts back what you typed (TipTap's
 * undoInputRule runs first on Backspace), and Ctrl+Z works too.
 */
export const AUTOCORRECT: Record<string, string> = {
  i: 'I',
  "i'm": "I'm",
  "i've": "I've",
  "i'll": "I'll",
  "i'd": "I'd",
  im: "I'm",
  ive: "I've",
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  isnt: "isn't",
  wasnt: "wasn't",
  arent: "aren't",
  werent: "weren't",
  hasnt: "hasn't",
  havent: "haven't",
  hadnt: "hadn't",
  couldnt: "couldn't",
  shouldnt: "shouldn't",
  wouldnt: "wouldn't",
  mustnt: "mustn't",
  thats: "that's",
  theyre: "they're",
  youre: "you're",
  youve: "you've",
  theyve: "they've",
  weve: "we've",
  whats: "what's",
  wheres: "where's",
  whos: "who's",
  heres: "here's",
  theres: "there's",
  teh: 'the',
  hte: 'the',
  adn: 'and',
  nad: 'and',
  taht: 'that',
  thsi: 'this',
  waht: 'what',
  wich: 'which',
  jsut: 'just',
  knwo: 'know',
  konw: 'know',
  thier: 'their',
  freind: 'friend',
  freinds: 'friends',
  beleive: 'believe',
  recieve: 'receive',
  recieved: 'received',
  recieving: 'receiving',
  shedule: 'schedule',
  wierdly: 'weirdly',
  seperately: 'separately',
  occuring: 'occurring',
  acheive: 'achieve',
  wierd: 'weird',
  seperate: 'separate',
  definately: 'definitely',
  definitly: 'definitely',
  occured: 'occurred',
  occurence: 'occurrence',
  untill: 'until',
  alot: 'a lot',
  becuase: 'because',
  becasue: 'because',
  beacuse: 'because',
  tommorow: 'tomorrow',
  tomorow: 'tomorrow',
  goverment: 'government',
  enviroment: 'environment',
  accomodate: 'accommodate',
  wiht: 'with',
  wtih: 'with',
  abotu: 'about',
  baout: 'about',
  togehter: 'together',
  probaly: 'probably',
  realy: 'really',
  basicly: 'basically',
  begining: 'beginning',
  calender: 'calendar',
  existance: 'existence',
  independant: 'independent',
  neccessary: 'necessary',
  necesary: 'necessary',
  noticable: 'noticeable',
  publically: 'publicly',
  succesful: 'successful',
  sucessful: 'successful',
  truely: 'truly',
  writting: 'writing',
  thnak: 'thank',
  thnaks: 'thanks',
  ahve: 'have',
  yuo: 'you',
  becomeing: 'becoming',
  peice: 'piece',
  greatful: 'grateful',
};

/** The fix for a typed word, keeping a leading capital. Null when none applies. */
export function correctionFor(typed: string): string | null {
  const word = typed.replace(/’/g, "'");
  const lower = word.toLowerCase();
  const fix = AUTOCORRECT[lower];
  if (!fix) return null;
  // Only lowercase or Capitalized input; "TEH" or "tEh" is probably on purpose.
  const capitalized = word[0] !== lower[0] && word.slice(1) === lower.slice(1);
  if (word !== lower && !capitalized) return null;
  const out = capitalized ? fix[0].toUpperCase() + fix.slice(1) : fix;
  return out === word ? null : out;
}

// Word just before the caret, then the character being typed that ends it.
const FIND = /(?:^|[\s([{"'“‘—–-])([A-Za-z]+(?:['’][A-Za-z]+)?)([\s.,!?;:)\]}"”])$/;

export const Autocorrect = Extension.create<{ isEnabled: () => boolean }>({
  name: 'autocorrect',
  addOptions() {
    return { isEnabled: () => true };
  },
  addInputRules() {
    return [
      new InputRule({
        find: FIND,
        handler: ({ state, range, match }) => {
          // Enter arrives without being inserted; correcting there would swallow the new line.
          if (!this.options.isEnabled() || match[2] === '\n') return null;
          const typed = match[1];
          const fix = correctionFor(typed);
          if (!fix) return null;
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.spec.code || $from.marks().some((m) => m.type.spec.code || m.type.name === 'link')) return null;
          // Typed characters are already in the doc here, so the word ends before the boundary.
          const to = range.to - match[2].length;
          state.tr.insertText(fix, to - typed.length, to);
        },
      }),
    ];
  },
});
