const {test}=require('node:test');
const assert=require('node:assert/strict');
const {RuleBasedPlanner}=require('../services/mealPlannerUtils');
function food(name,p,c,f,k,categories=[],unit='gram',lo=.5,hi=2,step=.5) {
  return {name,protein:p,carbs:c,fat:f,calories:k,isActive:true,categories,
    servingInfo:{baseUnit:unit,baseQuantity:unit==='piece'?1:100,displayName:unit==='piece'?'ביצה':'100 גרם'},
    constraints:{minServing:lo,maxServing:hi,increment:step},mealSuitability:{breakfast:10,dinner:10}};
}
const cheese=food('בולגרית גד 5%',10,2,5,93,['flag_dairy']);
const cottage=food('קוטג',12,3,3,87,['flag_dairy']);
const egg=food('ביצה L',6.3,.36,4.8,72,['flag_egg'],'piece',1,4,1);
const bread=food('לחם',8,40,2,210,['carbs_bread']);
const foods=[cheese,cottage,egg,bread];
const planner=fs=>new RuleBasedPlanner(fs,{},{},{},{test:1});
const combos = options => options.filter(o => o._composite === 'dairy_protein_portion');
const parts = option => option.components || [{name: option.food?.name, quantity: option.quantity, nutrition: option.nutrition}];
const target=p=>({protein:p,carbs:40,fat:18,calories:500});
function check(options,t) {
  for(const o of options) {
    for(const key of ['protein','fat']) {
      assert.ok(o.nutrition[key]<=t[key]+1e-7,`${key} exceeds target`);
      assert.ok(Math.abs(parts(o).reduce((n,c)=>n+c.nutrition[key],0)-o.nutrition[key])<1e-7);
      assert.equal(o.targetGaps,undefined);
    }
  }
}
test('egg/white + Bulgarian and other dairy pairs; bread excluded',()=>{
  const t=target(30), o=planner(foods).buildBreakfastTemplate('breakfast',t).groups[0].options;
  assert.ok(o.length);
  assert.ok(o.some(x=>parts(x).some(c=>c.name===egg.name)&&parts(x).some(c=>c.name===cheese.name)));
  assert.ok(o.some(x=>parts(x).some(c=>c.name===cottage.name)&&parts(x).some(c=>c.name===cheese.name)));
  assert.ok(o.every(x=>!parts(x).some(c=>c.name===bread.name)));
  check(o,t);
  for(const x of combos(o)) for(const c of parts(x)) if(c.name===egg.name) {
    assert.ok(Number.isInteger(c.quantity));
    assert.ok(Math.abs(c.nutrition.protein-(6.3+(c.quantity-1)*3.6))<1e-7);
    assert.match(c.displayText,/ביצה שלמה אחת/);
  }
});
test('personal breakfast and dinner targets vary, no fixed 30g',()=>{
  const p=planner(foods);
  for(const [meal,t] of [['breakfast',target(20)],['dinner',target(45)]]) {
    const result=p.buildBreakfastTemplate(meal,t); check(result.groups[0].options,t);
    assert.equal(result.targets.protein,t.protein);
    assert.ok(result.groups[0].options.length);
  }
  assert.ok(p.buildBreakfastTemplate('dinner',target(45)).groups[0].options[0].nutrition.protein>30);
});
test('bounds/steps and inactive or unsuitable foods respected',()=>{
  const disabled={...cheese,name:'inactive',isActive:false};
  const dinnerOnly={...cottage,name:'קוטג ערב',mealSuitability:{breakfast:0,dinner:10}};
  const narrow={...cheese,constraints:{minServing:.5,maxServing:1,increment:.25}};
  const p=planner([narrow,disabled,dinnerOnly,egg,bread]);
  const breakfast=p.buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  for(const o of breakfast) for(const c of parts(o)) {
    assert.notEqual(c.name,'inactive');assert.notEqual(c.name,'קוטג ערב');
    if(c.name===narrow.name) { assert.ok(c.quantity>=.5&&c.quantity<=1);assert.equal(c.quantity*4%1,0); }
  }
  assert.ok(p.buildBreakfastTemplate('dinner',target(30)).groups[0].options.some(o=>o.components.some(c=>c.name==='קוטג ערב')));
});
test('lactose/gluten and vegetarian exclusions preserved',()=>{
  const p=planner(foods);p.prefs={lactoseSensitive:true};
  assert.equal(p.buildBreakfastTemplate('breakfast',target(30)).groups[0].options.length,0);
  const safe=foods.map(f=>({...f,categories:[...f.categories,'safe_lactose_free','safe_gluten_free','safe_vegetarian']}));
  const p2=planner(safe);p2.prefs={lactoseSensitive:true,glutenSensitive:true,isVegetarian:true};
  const o=p2.buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  assert.ok(o.length);check(o,target(30));
});
test('impossible/zero budgets return no misleading meal; missing targets fail closed',()=>{
  for(const t of [{protein:1,carbs:0,fat:0,calories:1},{protein:0,carbs:0,fat:0,calories:0},{protein:30}])
    assert.equal(planner(foods).buildBreakfastTemplate('breakfast',t).groups[0].options.length,0);
});
test('explicit egg-white values used instead of estimate',()=>{
  const white=food('חלבון ביצה L',4,.2,0,18,['flag_egg'],'piece',1,4,1);
  const o=planner([...foods,white]).buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  const eggParts=combos(o).flatMap(x=>parts(x)).filter(c=>c.name===egg.name&&c.quantity>1);
  assert.ok(eggParts.length);
  for(const c of eggParts) {assert.ok(Math.abs(c.nutrition.protein-(6.3+(c.quantity-1)*4))<1e-7);assert.ok(!c.displayText.includes('משוערים'));}
});
test('serving grid cannot produce fractions of eggs or malformed loops',()=>{
  const invalid={...cheese,constraints:{minServing:.5,maxServing:Infinity,increment:0}};
  const o=planner([invalid,egg,bread]).buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  assert.ok(combos(o).every(x=>!parts(x).some(c=>c.name===cheese.name)));
});
test('dinner styles route complete meals and vegan breakfast stays legacy',()=>{
  const p=planner(foods), t=target(30);
  const result=p.buildDinner(t);
  assert.ok(Array.isArray(result.dairyStyle.groups[0].options));
  assert.ok(result.meatStyle);
  p.prefs={isVegetarian:true};
  const v=p.buildDinner(t);assert.ok(Array.isArray(v.groups[0].options));
  p.prefs={isVegan:true};
  assert.equal(p.buildBreakfastTemplate('breakfast',t).proteinPortionMode,false);
});
test('food data is not modified',()=>{
  const input=structuredClone(foods), before=JSON.stringify(input);
  planner(input).buildBreakfastTemplate('breakfast',target(30));
  assert.equal(JSON.stringify(input),before);
});
test('tuna combines with Bulgarian or egg but not cottage',()=>{
  const fish=food('טונה',25,0,1,110,['flag_fish']);
  const o=planner([...foods,fish]).buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  const tunaOptions=combos(o).filter(x=>parts(x).some(c=>c.name===fish.name));
  assert.ok(tunaOptions.some(x=>parts(x).some(c=>c.name===cheese.name)));
  assert.ok(tunaOptions.some(x=>parts(x).some(c=>c.name===egg.name)));
  for(const x of tunaOptions) assert.ok(!parts(x).some(c=>c.name===cottage.name));
});

test('changing bread macros cannot change the protein portion',()=>{
  const t=target(30);
  const base=planner(foods).buildBreakfastTemplate('breakfast',t).groups[0].options;
  const changed=planner([cheese,cottage,egg,{...bread,protein:80,fat:30}]).buildBreakfastTemplate('breakfast',t).groups[0].options;
  assert.deepEqual(combos(changed),combos(base));
});
test('protein portion is bounded by protein/fat, not by carbohydrate or calorie sub-budgets',()=>{
  const t={protein:30,fat:18,carbs:0,calories:0};
  const result=planner(foods).buildBreakfastTemplate('breakfast',t);
  assert.ok(result.groups[0].options.length);check(result.groups[0].options,t);
  assert.ok(result.groups[0].options.some(o=>o.nutrition.calories>0));
});

test('all requested combinations available; unapproved products and pairs excluded',()=>{
  const tuna=food('טונה במים',25,0,1,110,['flag_fish']);
  const safed=food('צפתית 5%',15,3,5,117,['flag_dairy']);
  const yellow=food('עמק גבינה צהובה 9%',30,0,9,201,['flag_dairy'],'piece',1,3,1);
  const unwanted=[food('גבינה לבנה 5%',10,3,5,97,['flag_dairy']),food('צפתית 16%',15,3,16,216,['flag_dairy']),food('עמק 28%',25,0,28,352,['flag_dairy'])];
  const p=planner([...foods,tuna,safed,yellow,...unwanted]);
  const o=p.buildBreakfastTemplate('breakfast',target(45)).groups[0].options;
  const pairs=combos(o).map(x=>parts(x).map(c=>c.name).sort().join('|'));
  const expected=[[cottage,egg],[tuna,egg],[cheese,tuna],[cheese,egg],[safed,egg],[cottage,cheese],[cottage,safed],[yellow,tuna],[yellow,egg]].map(a=>a.map(f=>f.name).sort().join('|'));
  assert.deepEqual(new Set(pairs),new Set(expected));
  assert.ok(combos(o).every(x=>x.components.length===2));
  check(o,target(45));
  p.prefs={isVegetarian:true};
  assert.ok(p.buildBreakfastTemplate('breakfast',target(45)).groups[0].options.every(x=>!parts(x).some(c=>c.name===tuna.name)));
});
test('20 through 45g protein ceilings and different fat ceilings never exceeded',()=>{
  for(const protein of [20,25,30,35,45]) for(const fat of [3,5,8,12,18]) {
    const t={...target(protein),fat};
    const o=planner(foods).buildBreakfastTemplate('dinner',t).groups[0].options;
    check(o,t);
    for(const x of combos(o)) for(const c of parts(x)) {
      assert.ok(c.quantity>=.5 && c.quantity<=4);
      assert.ok(c.name===egg.name ? Number.isInteger(c.quantity) : Number.isInteger(c.quantity*2));
    }
  }
});
test('website and PDF keep portions without per-option macros or deficits',()=>{
  const fs=require('node:fs'), path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'../../client/src/pages/PersonalMenu.jsx'),'utf8');
  assert.ok(!source.includes('targetGaps'));
  assert.ok(!source.includes('פער חלבון'));
  assert.ok(!source.includes('fmt(p.nutrition.protein, 1)'));
  assert.ok(!source.includes('fmt(p.nutrition.fat, 1)'));
});

test('existing protein choices survive when none of the requested pairs exist',()=>{
  const yogurt=food('יוגורט חלבון',20,5,2,118,['flag_dairy']);
  const whiteCheese=food('גבינה לבנה 5%',10,3,5,97,['flag_dairy']);
  for(const items of [[yogurt],[whiteCheese],[yogurt,whiteCheese]]) {
    const p=planner([...items,bread]);
    for(const meal of ['breakfast','dinner']) {
      const o=p.buildBreakfastTemplate(meal,target(30)).groups[0].options;
      assert.ok(o.length, 'protein list must never be replaced by an empty combo list');
      for(const f of items) assert.ok(o.some(x=>x.food.name===f.name));
      assert.equal(combos(o).length,0);
      check(o,target(30));
    }
  }
});
test('adding allowed pairs keeps pre-existing yogurt and cheese choices',()=>{
  const yogurt=food('יוגורט חלבון',20,5,2,118,['flag_dairy']);
  const o=planner([...foods,yogurt]).buildBreakfastTemplate('breakfast',target(30)).groups[0].options;
  assert.ok(combos(o).length>0);
  assert.ok(o.some(x=>x.food.name===yogurt.name));
  assert.ok(o.some(x=>x.food.name===cheese.name));
  check(o,target(30));
});

const photographedEgg={...food('2 ביצים, רק צהוב אחד',17,.6,6,135,['flag_egg','protein_breakfast','safe_vegetarian','safe_gluten_free','safe_lactose_free'],'piece',1,1,1),servingInfo:{baseUnit:'piece',baseQuantity:2,displayName:'1'}};
const photographedCottage={...food('קוטג 5%',28,3.7,12.5,237,['flag_dairy','protein_breakfast','protein_dinner','safe_vegetarian','safe_gluten_free'],'gram',.1,1,.1),servingInfo:{baseUnit:'gram',baseQuantity:250,displayName:'250 גרם'}};
test('photographed prepared eggs and updated 250g cottage combine without double counting',()=>{
  for(const [protein,qty,expectedProtein,expectedFat] of [[20,.1,19.8,7.25],[30,.4,28.2,11]]) {
    const t={...target(protein),fat:15};
    const result=planner([photographedEgg,photographedCottage,bread]).buildBreakfastTemplate('breakfast',t);
    const o=combos(result.groups[0].options);
    assert.equal(o.length,1);
    const e=o[0].components.find(c=>c.name===photographedEgg.name);
    const c=o[0].components.find(c=>c.name===photographedCottage.name);
    assert.equal(e.quantity,1);assert.equal(e.nutrition.protein,17);assert.equal(e.nutrition.fat,6);
    assert.equal(c.quantity,qty);
    assert.ok(Math.abs(o[0].nutrition.protein-expectedProtein)<1e-8);
    assert.ok(Math.abs(o[0].nutrition.fat-expectedFat)<1e-8);
    assert.ok(!o[0].displayText.includes('משוערים'));
    assert.ok(o[0].displayText.includes('מנה אחת'));
    check(result.groups[0].options,t);
  }
});
test('original half-tub setting explains no pair below 31g, but never removes single choices',()=>{
  const cottage={...photographedCottage,servingInfo:{baseUnit:'piece',baseQuantity:250,displayName:'גביע'},constraints:{minServing:.5,maxServing:3,increment:.5}};
  const p=planner([photographedEgg,cottage,bread]);
  const result=p.buildBreakfastTemplate('breakfast',{...target(30),fat:15});
  assert.equal(combos(result.groups[0].options).length,0);
  assert.ok(result.groups[0].options.some(o=>o.food.name===cottage.name));
  assert.ok(result.groups[0].options.some(o=>o.food.name===photographedEgg.name));
  const larger=p.buildBreakfastTemplate('breakfast',{...target(45),fat:20});
  const pair=combos(larger.groups[0].options)[0];
  assert.equal(pair.nutrition.protein,45);assert.equal(pair.nutrition.fat,18.5);
});
test('fractional dairy tubs follow the configured step instead of being rounded to whole tubs',()=>{
  const cottage={...photographedCottage,servingInfo:{baseUnit:'piece',baseQuantity:250,displayName:'גביע'}};
  const pair=combos(planner([photographedEgg,cottage]).buildBreakfastTemplate('dinner',{...target(20),fat:15}).groups[0].options)[0];
  assert.ok(pair);assert.match(pair.displayText,/0.1 גביע/);assert.ok(pair.nutrition.protein<=20);
});
