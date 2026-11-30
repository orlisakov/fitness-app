// Render the real menu table with generated legacy and combined protein options.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const {RuleBasedPlanner} = require('../../server/services/mealPlannerUtils');
const source = fs.readFileSync(path.join(__dirname,'../src/pages/PersonalMenu.jsx'),'utf8');
const ast = babel.parseSync(source,{sourceType:'module',parserOpts:{plugins:['jsx']},configFile:false,babelrc:false});
const wanted = new Set(['DualGroupTable','splitByPlus','renderCombo','fmt']);
const functions=[];
function visit(node) {
  if(!node || typeof node !== 'object') return;
  if(node.type==='FunctionDeclaration' && wanted.has(node.id?.name)) functions.push(source.slice(node.start,node.end));
  for(const [key,value] of Object.entries(node)) {
    if(key==='loc') continue;
    if(Array.isArray(value)) value.forEach(visit); else if(value && typeof value==='object') visit(value);
  }
}
visit(ast);
assert.equal(functions.length,4);
const code = babel.transformSync(functions.join('\n'),{plugins:[require.resolve('@babel/plugin-transform-react-jsx')],configFile:false,babelrc:false}).code;
const Table = vm.runInNewContext(code+'\nDualGroupTable;',{React});
const food=(name,p,c,f,categories,unit='gram')=>({name,protein:p,carbs:c,fat:f,calories:p*4+c*4+f*9,categories,servingInfo:{baseUnit:unit,baseQuantity:unit==='piece'?1:100},constraints:{minServing:unit==='piece'?1:.5,maxServing:3,increment:unit==='piece'?1:.5}});
const yogurt=food('יוגורט חלבון',20,5,2,['flag_dairy']);
const cottage=food('קוטג׳',12,3,3,['flag_dairy']);
const egg=food('ביצה L',6.3,.36,4.8,['flag_egg'],'piece');
const bread=food('לחם',8,40,2,['carbs_bread']);
const target={protein:30,carbs:45,fat:15,calories:435};
for(const foods of [[yogurt,bread],[yogurt,cottage,egg,bread]]) {
 const planner=new RuleBasedPlanner(foods,{},{},{},{test:1});
 const result=planner.buildBreakfastTemplate('breakfast',target);
 const html=renderToStaticMarkup(React.createElement(Table,{proteinOptions:result.groups[0].options,carbOptions:result.groups[1].options}));
 assert.ok(html.includes('יוגורט חלבון'),'existing protein must render even without approved pairs');
 assert.ok(html.includes('לחם'));
 assert.ok(!html.includes('פער') && !html.includes('חסר'));
 if(foods.includes(egg)) {
   assert.match(html.replace(/<[^>]+>/g,''), /קוטג׳\s*\+\s*ביצה L/);
   assert.ok(!html.includes('חלבון:'));
   assert.ok(!html.includes('שומן:'));
 }
}
console.log('Real React table rendering: passed with legacy-only and mixed protein lists; no deficit text.');

const packet={...egg,name:'2 ביצים, רק צהוב אחד',protein:17,fat:6,carbs:.6,calories:135,servingInfo:{baseUnit:'piece',baseQuantity:2,displayName:'1'},constraints:{minServing:1,maxServing:1,increment:1}};
const tub={...cottage,name:'קוטג 5%',protein:28,fat:12.5,carbs:3.7,calories:237,servingInfo:{baseUnit:'gram',baseQuantity:250,displayName:'250 גרם'},constraints:{minServing:.1,maxServing:1,increment:.1}};
for(const [protein,expected,grams] of [[20,'19.8','25'],[30,'28.2','100']]) {
 const p=new RuleBasedPlanner([packet,tub,bread],{},{},{},{test:1});
 const result=p.buildBreakfastTemplate('breakfast',{...target,protein});
 const html=renderToStaticMarkup(React.createElement(Table,{proteinOptions:result.groups[0].options,carbOptions:result.groups[1].options}));
 assert.ok(html.includes('קוטג 5%'));
 assert.ok(html.includes('2 ביצים, רק צהוב אחד'));
 assert.ok(!html.includes('חלבון:') && !html.includes('שומן:'));assert.ok(html.includes(grams));
 assert.ok(!html.includes('פער') && !html.includes('חסר'));
}
console.log('Photographed egg packet + updated cottage: real React table keeps correct quantities without per-option protein/fat labels.');
