const fs = require('node:fs');
const {icons} = require('lucide');
const text = path => fs.readFileSync(path, 'utf8');
const b64 = path => fs.readFileSync(path).toString('base64');
const embed = (html,data) => html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if(!(key in data)) throw new Error('Undefined placeholder ' + key);
  return data[key];
});
let template = text('src/index.html');
const symbols = new Set(['Check','X','Plus','Pipette','Minimize','Maximize','Columns2']);
template = template.replace(/\{\{(X|[A-Z][a-z]\w*)\}\}/g, (_, key) => {
  symbols.add(key);
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + key + '"/></svg>';
});
const vars = {};
vars.SYMBOLS = Array.from(symbols, key => {
  const shape = icons[key][2].map(([tag,props]) => '<' + tag + ' ' +
    Object.entries(props).map(([k,v])=> k+'="'+v+'"').join(' ') + '/>').join('');
  return '<symbol id="i-'+key+'" viewBox="0 0 24 24">' + shape + '</symbol>';
}).join('');
vars.CSS = embed(text('src/style.css'), {INTER:b64('src/assets/inter.woff2'),MANROPE:b64('src/assets/manrope.woff2')});
vars.LOGO = text('src/assets/peel.svg');
vars.FAVICON = b64('src/assets/peel.svg');
vars.LICENSES = ['THIRD_PARTY_NOTICES.md','src/assets/LICENSE-inter.txt','src/assets/LICENSE-manrope.txt','notices/icons.txt','notices/jszip.txt'].map(text).join('\n\n');
vars.ZIP = text('node_modules/jszip/dist/jszip.min.js');
vars.WOOD = text('wood.js');
vars.LIGHT = text('src/light.js');
vars.APP = text('src/app.js');
vars.SAMPLE = b64('media/sample.jpg');
vars.CUTOUT = b64('media/cutout.jpg');
for(const key of ['LICENSES','ZIP','WOOD','LIGHT','APP']) {
  if(/<\/script/i.test(vars[key])) throw new Error('Unsafe HTML in ' + key);
}
fs.mkdirSync('docs',{recursive:true});
fs.copyFileSync('engine/segment.js','docs/segment.js');
vars.ENGINE='<script defer src="segment.js"></script>';
fs.writeFileSync('docs/index.html',embed(template, vars));
vars.ENGINE='<script>'+text('engine/segment.js')+'</script>';
fs.writeFileSync('Peel.html',embed(template,vars));
