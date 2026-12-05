export type MealType='Breakfast'|'Lunch'|'Snack'|'Dinner';
export type Macro={calories:number;proteinG:number;carbsG:number;fatG:number};
export type FoodSwap={id:string;label:string;description:string;caloriesDelta:number;proteinDelta:number;carbsDelta:number;fatDelta:number;ingredient:string};
export type MealOption=Macro&{id:string;name:string;type:MealType;diet:'Vegan'|'Vegetarian'|'Non-vegetarian';portion:string;ingredients:string[];swaps:FoodSwap[]};
const swap=(id:string,label:string,description:string,ingredient:string,caloriesDelta=0,proteinDelta=0,carbsDelta=0,fatDelta=0):FoodSwap=>({id,label,description,ingredient,caloriesDelta,proteinDelta,carbsDelta,fatDelta});
const make=(id:string,type:MealType,name:string,diet:MealOption['diet'],portion:string,ingredients:string[],calories:number,proteinG:number,carbsG:number,fatG:number,swaps:FoodSwap[]=[]):MealOption=>({id,type,name,diet,portion,ingredients,calories,proteinG,carbsG,fatG,swaps});

export const mealCatalog:MealOption[]=[
  make('idli-sambar','Breakfast','Idli with sambar','Vegan','3 idli + 1 bowl sambar',['Idli','Sambar','Coconut chutney','Seasonal fruit'],350,13,62,6,[swap('more-dal','Add extra dal','Add ½ bowl dal for a protein boost','+ ½ bowl dal',90,6,14,1)]),
  make('moong-chilla','Breakfast','Moong dal chilla','Vegan','2 medium chillas + mint chutney',['Moong dal','Onion','Tomato','Mint chutney'],360,22,48,9,[swap('tofu-fill','Add tofu filling','Add 75 g tofu to the filling','+ 75 g tofu',65,8,2,3)]),
  make('masala-oats','Breakfast','Masala oats with vegetables','Vegan','1½ cups cooked oats',['Rolled oats','Mixed vegetables','Soy beverage','Spices'],390,16,63,9,[swap('soy-to-curd','Use soy yogurt','Swap soy beverage for a small soy-yogurt side','soy yogurt',5,1,-1,0)]),
  make('egg-roti','Breakfast','Egg bhurji with whole-wheat roti','Non-vegetarian','2 eggs + 2 small rotis',['Eggs','Whole-wheat roti','Tomato','Onion'],430,25,48,15,[swap('egg-tofu','Use tofu instead','Replace eggs with 120 g tofu','120 g tofu instead of eggs',-10,-3,1,-1)]),
  make('yogurt-fruit','Breakfast','Yogurt, fruit and oats bowl','Vegetarian','1 bowl yogurt + ½ cup oats + fruit',['Plain yogurt','Seasonal fruit','Rolled oats','Seeds'],390,20,58,8,[swap('yogurt-soy','Use soy yogurt','Swap yogurt for unsweetened soy yogurt','soy yogurt instead of dairy',-10,-2,1,0)]),
  make('dal-rice','Lunch','Dal, rice and seasonal vegetables','Vegan','1 bowl dal + 1 cup rice + 1 cup vegetables',['Toor dal','Rice','Seasonal vegetables','Lemon'],560,22,92,11,[swap('rice-millet','Swap rice for millets','Replace rice with cooked millet','millets instead of rice',10,1,-2,0)]),
  make('rajma-rice','Lunch','Rajma rice with cucumber salad','Vegan','1 bowl rajma + 1 cup rice',['Rajma','Rice','Cucumber','Tomato'],570,23,96,9,[swap('rice-quinoa','Swap rice for quinoa','Replace rice with cooked quinoa','quinoa instead of rice',35,3,-5,1)]),
  make('paneer-roti','Lunch','Paneer, roti and greens','Vegetarian','120 g paneer + 2 rotis + greens',['Paneer','Whole-wheat roti','Spinach','Tomato'],640,34,62,26,[swap('paneer-tofu','Swap paneer for tofu','Use 150 g firm tofu instead of paneer','tofu instead of paneer',-110,-8,2,-10)]),
  make('chicken-rice','Lunch','Chicken rice bowl with vegetables','Non-vegetarian','130 g chicken + 1 cup rice + vegetables',['Chicken breast','Rice','Mixed vegetables','Curd dressing'],590,43,70,13,[swap('chicken-tofu','Use tofu instead','Replace chicken with 180 g firm tofu','tofu instead of chicken',-15,-18,5,8)]),
  make('tofu-quinoa','Lunch','Tofu quinoa and vegetable bowl','Vegan','150 g tofu + ¾ cup quinoa',['Firm tofu','Quinoa','Mixed vegetables','Lemon dressing'],540,29,64,18,[swap('quinoa-rice','Swap quinoa for rice','Replace quinoa with cooked rice','rice instead of quinoa',-25,-4,7,-2)]),
  make('roasted-chana','Snack','Roasted chana and fruit','Vegan','½ cup roasted chana + 1 fruit',['Roasted chana','Seasonal fruit'],245,11,42,4,[swap('chana-yogurt','Add soy yogurt','Pair with 100 g unsweetened soy yogurt','+ soy yogurt',55,5,3,2)]),
  make('curd-berries','Snack','Yogurt with fruit and seeds','Vegetarian','¾ cup thick yogurt + fruit',['Plain thick yogurt','Seasonal fruit','Pumpkin seeds'],230,18,28,6,[swap('curd-soy','Use soy yogurt','Swap dairy yogurt for soy yogurt','soy yogurt instead of curd',-15,-5,2,1)]),
  make('sprout-chaat','Snack','Sprout chaat','Vegan','1 medium bowl',['Moong sprouts','Tomato','Onion','Lemon'],220,14,35,3,[swap('sprout-tofu','Add tofu cubes','Add 75 g tofu cubes','+ 75 g tofu',65,8,2,3)]),
  make('banana-peanut','Snack','Banana with peanut butter','Vegan','1 banana + 1 tbsp peanut butter',['Banana','Peanut butter'],280,8,38,12,[swap('peanut-chana','Use roasted chana','Swap peanut butter for ¼ cup roasted chana','roasted chana instead of peanut butter',-35,3,5,-5)]),
  make('boiled-eggs','Snack','Boiled eggs with fruit','Non-vegetarian','2 eggs + 1 fruit',['Eggs','Seasonal fruit'],230,13,26,9,[swap('egg-edamame','Use edamame','Swap eggs for ¾ cup cooked edamame','edamame instead of eggs',45,5,8,-1)]),
  make('veg-khichdi','Dinner','Vegetable khichdi with curd','Vegetarian','1½ bowls khichdi + ½ cup curd',['Rice','Moong dal','Vegetables','Plain curd'],500,21,78,11,[swap('curd-soy-dinner','Use soy yogurt','Replace curd with unsweetened soy yogurt','soy yogurt instead of curd',-10,-2,1,0)]),
  make('tofu-stir-fry','Dinner','Tofu and vegetable stir-fry with rice','Vegan','150 g tofu + 1 cup rice',['Firm tofu','Rice','Mixed vegetables','Ginger'],550,28,70,17,[swap('rice-cauliflower','Add more vegetables','Replace ½ cup rice with cauliflower','cauliflower instead of ½ cup rice',-90,-2,-18,0)]),
  make('paneer-bhurji','Dinner','Paneer bhurji with roti','Vegetarian','100 g paneer + 2 small rotis',['Paneer','Whole-wheat roti','Tomato','Onion'],560,30,55,23,[swap('paneer-tofu-dinner','Swap paneer for tofu','Use 140 g firm tofu instead of paneer','tofu instead of paneer',-75,-6,2,-8)]),
  make('chicken-curry','Dinner','Chicken curry, rice and vegetables','Non-vegetarian','120 g chicken + ¾ cup rice',['Chicken','Rice','Tomato curry','Seasonal vegetables'],570,40,68,14,[swap('chicken-dal','Use dal instead','Replace chicken with ¾ bowl dal','dal instead of chicken',-55,-23,18,2)]),
  make('chana-pita','Dinner','Chickpea salad with whole-wheat pita','Vegan','¾ cup chickpeas + 1 small pita',['Chickpeas','Whole-wheat pita','Cucumber','Tomato'],510,20,82,10,[swap('chana-tofu','Add tofu','Add 75 g tofu','+ 75 g tofu',65,8,2,3)])
];

export function mealById(id:string){return mealCatalog.find(m=>m.id===id)}
export function mealForPreference(meal:MealOption,pref:string,restrictions:string){
  const dietaryOk=pref==='Vegan'?meal.diet==='Vegan':pref==='Vegetarian'?meal.diet!=='Non-vegetarian':pref==='Eggetarian'?meal.diet!=='Non-vegetarian'||/\beggs?\b/i.test(meal.ingredients.join(' ')):true;
  if(!dietaryOk)return false;
  const text=`${meal.name} ${meal.ingredients.join(' ')}`.toLowerCase();
  const note=restrictions.toLowerCase();
  const rules:[RegExp,RegExp][]=[[/\b(dairy|milk|lactose|curd|yogurt|paneer)\b/,/\b(milk|curd|yogurt|paneer|dairy)\b/],[/\b(peanut|groundnut)\b/,/\b(peanut|groundnut)\b/],[/\b(tree nut|nuts?|almond|cashew|walnut|pistachio)\b/,/\b(almond|cashew|walnut|pistachio|nuts?)\b/],[/\b(egg|eggs)\b/,/\beggs?\b/],[/\b(gluten|wheat)\b/,/\b(roti|pita|wheat|gluten|oats)\b/],[/\b(soy|soya)\b/,/\b(soy|tofu)\b/],[/\b(fish)\b/,/\bfish\b/],[/\b(shellfish|prawn|shrimp)\b/,/\b(shellfish|prawn|shrimp)\b/],[/\b(sesame|til)\b/,/\b(sesame|til)\b/]];
  if(rules.some(([mention,food])=>mention.test(note)&&food.test(text)))return false;
  const exclusions=note.split(/[,;\n]+/).map(x=>x.trim().replace(/^(?:no|avoid|allergic to|intolerant to|without)\s+/i,'')).filter(x=>x.length>2&&!/^(no|avoid|allergy|allergic|intolerant|intolerance|not|with|without|and|or|to|foods?)$/.test(x));
  return !exclusions.some(term=>text.includes(term));
}

export function estimateNutrition(assessment?:{age?:number;gender?:string|null;weightKg?:number;heightCm?:number;goal?:string;workoutDays?:string[];fitnessLevel?:string}|null){
  if(!assessment)return null;
  const {age,gender,weightKg,heightCm}=assessment;
  if(!Number.isFinite(age)||!Number.isFinite(weightKg)||!Number.isFinite(heightCm)||!gender||!['Male','Female'].includes(gender)||age!<19||age!>78||weightKg!<30||weightKg!>250||heightCm!<120||heightCm!>230)return null;
  const bmr=10*weightKg!+6.25*heightCm!-5*age!+(gender==='Male'?5:-161);
  const days=assessment.workoutDays?.length||0,level=assessment.fitnessLevel||'';
  const activityFactor=days>=5||level.includes('really fit')?1.55:days>=3?1.4:1.25;
  const maintenance=bmr*activityFactor,goal=assessment.goal||'Stay Fit';
  const calories=Math.round(maintenance*(goal==='Lose weight'?.9:goal==='Gain Muscle'?1.05:1));
  if(calories<1200||(gender==='Male'&&calories<1500))return null;
  const protein=Math.round(weightKg!*(goal==='Gain Muscle'?1.6:1.4));
  const fat=Math.round(calories*.28/9),carbs=Math.max(0,Math.round((calories-protein*4-fat*9)/4));
  return {calories,maintenance:Math.round(maintenance),proteinG:protein,carbsG:carbs,fatG:fat,activityFactor};
}
