import { canonicalExerciseName, exerciseAliases } from '../../apps/web/src/lib/exercise-identity.mjs';

const aliases = new Map([
  ['air squat', ['bodyweight squat', 'unweighted squat']],
  ['bodyweight squat', ['air squat', 'unweighted squat']],
  ['inverted rows', ['bodyweight rows', 'australian pull ups']],
  ['australian pull ups', ['inverted rows', 'bodyweight rows']],
  ['farmer s carry', ['farmer carry', 'farmers walk']],
  ['farmer s walk', ['farmer carry', 'farmers walk']],
  ['figure 4 stretch', ['fringe 4 stretch']],
  ['seated figure 4 stretch', ['seated fringe 4 stretch']],
  ['lying figure 4 stretch', ['lying fringe 4 stretch']]
]);

const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const numberWords = new RegExp(`\\b(?:${tens.join('|')})(?: (?:${units.slice(1, 10).join('|')}))?\\b|\\b(?:${units.join('|')})\\b`, 'g');

function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(numberWords, phrase => {
      const [first, second] = phrase.split(' ');
      return String(units.includes(first) ? units.indexOf(first) :
        (tens.indexOf(first) + 2) * 10 + (second ? units.indexOf(second) : 0));
    }).replace(/\b(?:single|double)(?= (?:arm|leg|hand|foot|feet)\b)/g, word => word === 'single' ? '1' : '2');
}

function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let earlier = previous;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], earlier[j - 2] + 1);
      }
    }
    earlier = previous;
    previous = row;
  }
  return previous[b.length];
}

const equipment = new Set(['bodyweight', 'barbell', 'dumbbells', 'machines cables', 'weighted', 'weighted squats']);
const reviewed = new Set(exerciseAliases.map(([name]) => name));

export function catalogIdentities(catalog) {
  const groups = new Map();
  const byId = new Map();
  for (const item of catalog) {
    const name = canonicalExerciseName(item.name);
    const gear = normalize(item.equipmentGroup);
    const key = JSON.stringify([normalize(name), !reviewed.has(name) && equipment.has(gear) ? gear : '',
      item.description, item.instructions, item.media]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const records of groups.values()) {
    const representative = records.find(item => item.name === canonicalExerciseName(item.name)) || records[0];
    const identity = { representative, records, aliases: [...new Set(records.map(item => item.name))] };
    for (const item of records) byId.set(item.id, identity);
  }
  return byId;
}

export function createExerciseSearch(catalog, identities = catalogIdentities(catalog)) {
  const index = catalog.map(item => {
    const name = normalize(item.name);
    const identity = identities.get(item.id);
    const terms = [...new Set([name, ...identity.aliases.map(normalize)].flatMap(term => [term, ...(aliases.get(term) || [])]))];
    return { item, name, terms, identity, context: normalize(`${item.category} ${item.section} ${item.equipmentGroup}`) };
  });
  return ({ q, category, phase, equipment, library }) => {
    const query = normalize(q.slice(0, 120));
    const words = query.split(' ');
    const ranked = [];
    for (const row of index) {
      const { item, name, terms, identity, context } = row;
      if (category && item.category !== category || phase && item.phase !== phase ||
          equipment && item.equipmentGroup !== equipment) continue;
      let rank = 0;
      if (query) {
        if (name === query) rank = 1;
        else if (terms.includes(query)) rank = 2;
        else if (terms.some(term => term.startsWith(query))) rank = 3;
        else if (terms.some(term => term.includes(query) || term.replaceAll(' ', '').includes(query.replaceAll(' ', '')))) rank = 4;
        else if (context.includes(query)) rank = 5;
        else if (terms.some(term => words.every(word => term.split(' ').some(token =>
          token.startsWith(word) || (word.length >= 4 && distance(word, token) <= (word.length >= 6 ? 2 : 1))
        )))) rank = 6;
        else continue;
      }
      ranked.push({ item, rank, identity });
    }
    const hasDirectMatch = ranked.some(row => row.rank > 0 && row.rank < 5);
    const matches = ranked.filter(row => !hasDirectMatch || row.rank < 6).sort((a, b) => a.rank - b.rank);
    if (!library) return matches.map(row => row.item);
    const seen = new Set();
    return matches.flatMap(({item,identity}) => {
      const {representative} = identity;
      if (seen.has(representative.id)) return [];
      seen.add(representative.id);
      return [{...item,id:representative.id,name:representative.name,aliases:identity.aliases.filter(name=>name!==representative.name)}];
    });
  };
}
