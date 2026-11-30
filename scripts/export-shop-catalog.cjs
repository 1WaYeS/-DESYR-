// Export existing curated catalog data; never invent live stock or supplier prices.
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const root=path.resolve(__dirname,'..');
const {SHOPPING_CATALOG}=require(path.join(root,'src/data/shopping-catalog.ts'));
const {BRANDS}=require(path.join(root,'src/data/brands.ts'));
const {getSizeChart}=require(path.join(root,'src/data/size-charts.ts'));
const items=Object.entries(SHOPPING_CATALOG).flatMap(([key,products])=>products.map(p=>{const [brandId,category]=key.split('/');const brand=BRANDS.find(b=>b.id===brandId);return {...p,brandId,brandName:brand.name,category,categoryTitle:brand.categories.find(c=>c.slug===category).title,editorial:brand.categories.find(c=>c.slug===category).editorialCaption,sizeChart:getSizeChart(p.id)||{}};}));
const out=path.join(root,'backend/commerce/fixtures/catalog.json');fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(items,null,2)+'\n');console.log('Exported '+items.length+' curated products; stock is configured separately.');
