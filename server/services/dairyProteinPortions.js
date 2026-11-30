// Quantities are multiples of the food's base serving, never grams directly.
// Protein portions use only their own protein and fat budgets; bread is separate.
module.exports = function buildDairyProteinPortions({ foods, targets, mealType, helpers }) {
  const { macros, display, isEgg, suitable, safe, isFish } = helpers;
  const keys = ['protein', 'carbs', 'fat', 'calories'];
  const T = Object.fromEntries(keys.map(k => [k, Number(targets[k])]));
  const budgetKeys = ['protein', 'fat'];
  if (budgetKeys.some(k => !Number.isFinite(T[k]) || T[k] < 0)) return [];
  const add = (a,b) => Object.fromEntries(keys.map(k => [k, a[k]+b[k]]));
  const times = (a,q) => Object.fromEntries(keys.map(k => [k, a[k]*q]));
  const zero = Object.fromEntries(keys.map(k => [k,0]));
  const fits = n => keys.every(k => Number.isFinite(n[k]) && n[k] >= 0) && budgetKeys.every(k => n[k] <= T[k]+1e-7);
  // Protein is the primary objective; fat is a hard cap and then a tie-breaker.
  const score = n => (T.protein-n.protein)*1000 + (T.fat-n.fat);
  const id = f => String(f._id || f.id || f.name);
  const valid = f => f.isActive !== false && safe(f) && suitable(f,mealType) && keys.every(k => Number.isFinite(macros(f)[k]) && macros(f)[k]>=0);
  const servingText = (f,q) => f.servingInfo?.baseUnit === 'piece' && /גביע/.test(f.servingInfo?.displayName || '') ? `${q} ${f.servingInfo.displayName}` : display(f,q);
  const pack = (f,q,n = times(macros(f),q),text = `${f.name}: ${servingText(f,q)}`) => ({foodId:id(f),name:f.name,quantity:q,displayText:text,nutrition:n});
  const quantities = f => {
    const c=f.constraints || {};
    const lo=Number(c.minServing ?? .5), hi=Number(c.maxServing ?? 5), step=Number(c.increment ?? .5);
    if (!(lo>0 && hi>=lo && step>0) || !Number.isFinite(hi) || (hi-lo)/step>120) return [];
    const out=[];
    for(let i=Math.ceil((lo-1e-9)/step); i*step<=hi+1e-9; i++) {
      const q=Number((i*step).toFixed(8));
      // A piece may be a 250g tub: fractional servings follow its configured step.
      // Whole eggs are handled separately below and never split.
      const p=pack(f,q); if(fits(p.nutrition)) out.push(p);
    }
    return out;
  };
  // L egg white, edible portion 33 g, approximate USDA composition.
  // Prefer an explicitly entered egg-white product and its own nutrition label.
  const whiteFood=foods.find(f => valid(f) && /חלבון.*ביצ|egg\s*white/i.test(f.name || '') && f.servingInfo?.baseUnit==='piece' && Number(f.servingInfo.baseQuantity)===1);
  const white=whiteFood ? macros(whiteFood) : {protein:3.6,carbs:.24,fat:.06,calories:17};
  function kind(f) {
    const name=String(f.name || '');
    if (/קוטג|cottage/i.test(name)) return 'cottage';
    if (/בולגר|bulgar/i.test(name)) return 'bulgarian';
    if (/צפתית|צפתיה|tzfat|safed/i.test(name) && /(?:^|\D)5(?:[.,]0)?\s*(?:%|אחוז)/.test(name)) return 'safed';
    if (/צהובה|עמק|yellow\s*cheese|emek/i.test(name) && /(?:^|\D)9(?:[.,]0)?\s*(?:%|אחוז)/.test(name)) return 'yellow9';
    if (/טונה|tuna/i.test(name) && isFish(f)) return 'tuna';
    return null;
  }
  const allowedPairs = new Set([
    'cottage|egg', 'egg|tuna', 'bulgarian|tuna', 'bulgarian|egg',
    'egg|safed', 'bulgarian|cottage', 'cottage|safed', 'tuna|yellow9', 'egg|yellow9',
  ]);
  const proteinFoods=foods.filter(f => valid(f) && kind(f) && macros(f).protein>0)
    .map(f => ({id:id(f),items:quantities(f),kind:kind(f)}));
  // A ready-made egg serving already includes its whites and one yolk.
  // Do not multiply it by the egg count or subtract a yolk a second time.
  const isPreparedEgg = f => /(?:צהוב|חלמון)\s*(?:אחד|1)(?:\s|$|[,.)])/i.test(f.name || '');
  for (const f of foods.filter(f => valid(f) && isEgg(f) && isPreparedEgg(f))) {
    const items=quantities(f).filter(p => p.quantity === 1)
      .map(p => ({...p,displayText:`${f.name}: מנה אחת`}));
    proteinFoods.push({id:id(f),items,kind:'egg'});
  }
  const eggs=foods.filter(f => valid(f) && isEgg(f) && !isPreparedEgg(f) && !/חלבון|חלמון|white|yolk/i.test(f.name) && f.servingInfo?.baseUnit==='piece' && Number(f.servingInfo.baseQuantity)===1);
  for (const f of eggs) {
    const c=f.constraints || {}, items=[];
    for(let count=1;count<=4;count++) {
      if(count<Number(c.minServing ?? 1) || count>Number(c.maxServing ?? 5)) continue;
      const step=Number(c.increment ?? 1);
      if(!(step>0) || Math.abs(count/step-Math.round(count/step))>1e-7) continue;
      const n=add(macros(f),times(white,count-1));
      if(fits(n)) items.push(pack(f,count,n,`${f.name}: ביצה שלמה אחת${count>1 ? ` + ${count-1} חלבוני ביצה${whiteFood ? '' : ' L (ערכים משוערים)'}` : ''}`));
    }
    proteinFoods.push({id:id(f),items,kind:'egg'});
  }
  const best=new Map();
  function consider(parts) {
    const all=parts;
    const n=all.reduce((s,p)=>add(s,p.nutrition),zero);
    if(!fits(n)) return;
    const key=parts.map(p=>p.foodId).sort().join('|');
    const s=score(n);
    if(best.has(key) && best.get(key)._score<=s) return;
    best.set(key,{food:{name:all.map(p=>p.name).join(' + ')},quantity:null,
      displayText:all.map(p=>p.displayText).join(' + '),nutrition:n,components:all,
      _score:s,_composite:'dairy_protein_portion'});
  }
  for(let i=0;i<proteinFoods.length;i++) {
    const a=proteinFoods[i];
    for(let j=i+1;j<proteinFoods.length;j++) {
      const b=proteinFoods[j];
      if(!allowedPairs.has([a.kind,b.kind].sort().join('|'))) continue;
      for(const p of a.items) for(const q of b.items) {
        if(!fits(add(p.nutrition,q.nutrition))) continue;
        consider([p,q]);
      }
    }
  }
  return [...best.values()].sort((a,b)=>a._score-b._score).slice(0,40);
};
