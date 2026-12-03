import {readFile,writeFile} from 'node:fs/promises';
import {catalogIdentities} from '../services/api/exercise-search.mjs';
import {canonicalExerciseKey,exerciseAliases,exerciseIdentityKey} from '../apps/web/src/lib/exercise-identity.mjs';

const read = async path => JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
const catalog = await read('../services/api/exercise-catalog.json');
const db = await read('../data/exercise-video-db.json');
const groups = [...new Set(catalogIdentities(catalog).values())];
const names = [...new Set(catalog.map(row=>row.name))];
const existingReviews = db.equivalenceReviews || [];
const distinct = [
  ...existingReviews.filter(row=>row.status==='distinct'),
  {nameA:'Low-to-High Cable Fly',nameB:'High-to-Low Cable Fly',status:'distinct',reason:'Opposite cable path and pulley setup.'}
];
const reviewed = new Set([...existingReviews,...distinct].map(row=>[row.nameA,row.nameB].sort().join('|')));
const uncertain = existingReviews.filter(row=>row.status==='conditional');
const signatures = new Map();
for (const name of names) {
  const tokens = exerciseIdentityKey(name).split(' ')
    .map(token=>token==='presses'?'press':token.replace(/(squat|lunge|raise|stretch|curl|swing|sweep|extension|row|jump|hold|up)s$/,'$1'));
  const key = tokens.sort().join(' ');
  if (!signatures.has(key)) signatures.set(key,[]);
  signatures.get(key).push(name);
}
for (const matches of signatures.values()) {
  for (let i=0;i<matches.length;i++) for (let j=i+1;j<matches.length;j++) {
    const [nameA,nameB]=[matches[i],matches[j]];
    if (reviewed.has([nameA,nameB].sort().join('|'))||canonicalExerciseKey(nameA)===canonicalExerciseKey(nameB)) continue;
    uncertain.push({nameA,nameB,status:'conditional',reason:'Similar naming. Confirm equipment, starting posture, and movement before mapping.'});
  }
}
const sameNameVariants = names.flatMap(name=>{
  const matches=groups.filter(identity=>identity.aliases.includes(name));
  return matches.length>1?[{name,groups:matches.map(g=>g.records.map(row=>({id:row.id,equipment:row.equipmentGroup,phase:row.phase})))}]:[];
});
const report={
  originalCatalogEntries:catalog.length,originalNames:names.length,canonicalIdentities:groups.length,
  duplicateRecordsMapped:catalog.length-groups.length,confirmedCrossNamePairs:exerciseAliases.map(([canonical,alias,evidence])=>({canonical,alias,evidence})),
  canonicalMappings:groups.filter(g=>g.records.length>1).map(({representative,records,aliases})=>({
    canonicalId:representative.id,canonicalName:representative.name,aliases,
    sourceRecords:records.map(row=>({id:row.id,name:row.name,category:row.category,phase:row.phase,equipment:row.equipmentGroup}))
  })),
  uncertainCrossNamePairs:uncertain,sameNameVariantsRetained:sameNameVariants,
  knownDistinctPairs:distinct
};
await writeFile(new URL('../reports/exercise-catalog-standardization.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({original:catalog.length,names:names.length,identities:groups.length,
  mapped:report.duplicateRecordsMapped,crossName:exerciseAliases.length,uncertain:uncertain.length,sameNameVariants:sameNameVariants.length}));
