import { DataSet, englishDataset, englishRecommendedTransformers, parseRawPattern, RegExpMatcher } from "obscenity";
import { tidyName } from "../../src/net/protocol";

/** Open rooms show names to strangers. The game is played in Indonesia too, which the English list knows nothing about. */
const ALSO = ["anjing", "bangsat", "kontol", "memek", "ngentot", "jancok", "jancuk", "pepek", "goblok"];
const words = new DataSet<{ originalWord: string }>().addAll(englishDataset);
for (const word of ALSO) words.addPhrase((phrase) => phrase.setMetadata({ originalWord: word }).addPattern(parseRawPattern(word)));
const matcher = new RegExpMatcher({ ...words.build(), ...englishRecommendedTransformers });

/** A name that is fit to show and that nobody else in the room has. */
export function nameFor(wanted: string, id: number, taken: readonly string[]): string {
  const tidy = tidyName(wanted);
  const plain = tidy.normalize("NFKD").replace(/[ '_.-]|\p{M}/gu, "");
  const name = plain.length === 0 || matcher.hasMatch(tidy) || matcher.hasMatch(plain) ? `Driver ${id}` : tidy;
  const free = (n: string) => !taken.some((t) => t.toLowerCase() === n.toLowerCase());
  if (free(name)) return name;
  for (let i = 2; ; i++) if (free(`${name} ${i}`)) return `${name} ${i}`;
}
