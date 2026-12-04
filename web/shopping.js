import {foods} from './catalog.js';

const byName = new Intl.Collator('ru');
export const weightNote = 'Количество указано по рецептам. Для варёных и запечённых продуктов это вес после приготовления, не вес сырого продукта при покупке.';
export function shoppingGroups(meals) {
  const totals = new Map();
  for (const meal of meals) {
    for (const {id,g} of meal.ingredients) {
      if (id!=='cookingWater' && Object.hasOwn(foods,id) && Number.isFinite(g) && g>0) {
        totals.set(id,(totals.get(id)??0)+g);
      }
    }
  }
  const groups = new Map();
  for (const [id,g] of totals) {
    const [label,category] = foods[id];
    const group = category || 'Прочее';
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push({label,g});
  }
  return [...groups].sort(([a],[b])=>byName.compare(a,b))
    .map(([group,items])=>[group,items.sort((a,b)=>byName.compare(a.label,b.label))]);
}
export function shoppingText(groups) {
  return ['Список покупок на день', ...groups.map(([group,items])=>
    group+'\n'+items.map(({label,g})=>'• '+label+' — '+g+' г').join('\n')), weightNote].join('\n\n');
}
