import test from 'node:test';
import assert from 'node:assert/strict';
import {shoppingGroups,shoppingText} from '../web/shopping.js';
import {buildMenu} from '../web/nutrition.js';

test('groups and adds recipe quantities without cooking water',()=>{
  const groups=shoppingGroups([
    {ingredients:[{id:'oats',g:22},{id:'banana',g:12},{id:'cookingWater',g:200}]},
    {ingredients:[{id:'oats',g:18},{id:'dryPasta',g:73},{id:'pasta',g:100},{id:'unknown',g:5}]},
  ]);
  const items=groups.flatMap(([,items])=>items);
  assert.equal(items.length,4);
  assert.equal(items.find(({label})=>label.includes('Овсяные')).g,40);
  assert.equal(items.find(({label})=>label.includes('сухие')&&label.startsWith('Макароны')).g,73);
  assert.equal(items.find(({label})=>label.includes('варёные')&&label.startsWith('Макароны')).g,100);
  assert.doesNotMatch(shoppingText(groups),/Вода для приготовления/);
  assert.match(shoppingText(groups),/не вес сырого продукта/);
});
test('uses only ingredients from the actual alternative menu',()=>{
  const selected=['oats','banana','blueberry'];
  const meals=buildMenu(selected,0);
  assert.ok(meals.length);
  const items=shoppingGroups(meals).flatMap(([,items])=>items);
  assert.equal(items.length,3);
  assert.deepEqual(shoppingGroups([]),[]);
});
