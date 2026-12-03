const {copyFileSync,mkdirSync}=require('node:fs');
mkdirSync('vendor',{recursive:true});
for(const [from,to] of [['dompurify/dist/purify.min.js','purify.min.js'],['dompurify/LICENSE','DOMPurify-LICENSE'],['acorn/dist/acorn.js','acorn.js'],['acorn/LICENSE','Acorn-LICENSE']]) copyFileSync('node_modules/'+from,'vendor/'+to);
