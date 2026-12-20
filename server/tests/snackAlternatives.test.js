const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RuleBasedPlanner } = require('../services/mealPlannerUtils');
const makeFood = (name, categories, overrides = {}) => ({
  _id: name, name, categories, isActive: true, protein: 0, carbs: 50, fat: 0, calories: 200,
  servingInfo: { baseUnit: 'gram', baseQuantity: 100, displayName: '100 גרם' },
  constraints: { minServing: .1, maxServing: 5, increment: .1 },
  mealSuitability: { breakfast: 10, dinner: 10, snack: 10 }, ...overrides,
});
const planner = (foods, prefs = {}) => new RuleBasedPlanner(foods, {}, prefs, {}, { test: 1 });
const target = (carbs = 20) => ({ protein: 20, carbs, fat: 8, calories: 250 });
const allOptions = (meal) => meal.groups.flatMap((group) => group.options);
const jam = makeFood('ריבה', ['sweet_snack', 'fat_snack', 'fruit_snack', 'protein_snack']);
const bread = makeFood('לחם', ['carbs_bread']);
const yogurt = makeFood('יוגורט', ['flag_dairy', 'protein_breakfast', 'protein_snack'], { protein: 20, carbs: 5, fat: 3 });

test('overlapping jam categories produce one carb portion instead of a fat portion', () => {
  const result = planner([jam, yogurt]).buildSnack(target());
  const rows = allOptions(result).filter((option) => option.food.name === 'ריבה');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nutrition.carbs, 20);
  assert.equal(rows[0].quantity, .4);
  assert.match(rows[0].displayText, /40/);
  assert.equal(result.groups.find((g) => g.key === 'sweet_snack').options[0], rows[0]);
  assert.ok(result.groups[0].options.some((o) => o.food.name === 'יוגורט'));
});
test('duplicate database jams keep the portion closest to the personal carb target', () => {
  const coarseJam = makeFood('ריבה', ['sweet_snack'], { _id: 'duplicate', constraints: { minServing: .1, maxServing: 5, increment: .3 } });
  for (const carbs of [10, 20, 30]) {
    const rows = allOptions(planner([coarseJam, jam]).buildSnack(target(carbs))).filter((o) => o.food.name === 'ריבה');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].nutrition.carbs, carbs);
  }
});
test('a jam stored only as a fat alternative is recalculated as carbohydrates', () => {
  const result = planner([{ ...jam, categories: ['fat_snack'] }]).buildSnack(target());
  assert.equal(result.groups[1].options[0].nutrition.carbs, 20);
  assert.equal(result.groups[3].options.length, 0);
});
test('inactive, excluded and unsuitable jams remain excluded', () => {
  for (const food of [{ ...jam, isActive: false }, { ...jam, mealSuitability: { snack: -1 } }]) {
    assert.equal(allOptions(planner([food]).buildSnack(target())).length, 0);
  }
});
test('jam remains within configured serving limits and fat ceiling', () => {
  const limited = { ...jam, fat: 30 };
  const rows = allOptions(planner([limited]).buildSnack(target()));
  assert.ok(rows.length === 1);
  assert.ok(rows[0].nutrition.fat <= 8);
  assert.ok(rows[0].nutrition.carbs <= 20);
  assert.equal(allOptions(planner([jam]).buildSnack(target(0))).length, 0);
});
for (const name of ['סלים דליס', 'סלים-דליס', 'Slim Delis', 'Slim Delice']) test(`${name} stays out of dairy dinner while other foods remain`, () => {
  const slim = makeFood(name, ['carbs_bread', 'flag_dairy', 'protein_breakfast', 'protein_snack'], { protein: 15, carbs: 20, fat: 2 });
  const p = planner([slim, bread, yogurt]);
  const dinner = allOptions(p.buildBreakfastTemplate('dinner', target()));
  assert.ok(!dinner.some((o) => o.food.name === name));
  assert.ok(dinner.some((o) => o.food.name === 'לחם'));
  assert.ok(dinner.some((o) => o.food.name === 'יוגורט'));
  assert.ok(allOptions(p.buildBreakfastTemplate('breakfast', target())).some((o) => o.food.name === name));
  assert.ok(allOptions(p.buildSnack(target())).some((o) => o.food.name === name));
});
