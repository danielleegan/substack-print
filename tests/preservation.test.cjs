const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const acorn=require('acorn');
const {JSDOM}=require('jsdom');
const baseline='audit/2026-12-02-preservation/baseline/';
const deployed=fs.readFileSync(baseline+'script.js','utf8');
function declarations(source,names){return acorn.parse(source,{ecmaVersion:'latest'}).body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');}
function windowFor(html='<!doctype html><body></body>'){
 const w=new JSDOM(html,{url:'http://localhost',runScripts:'outside-only'}).window;
 Object.assign(w,{AbortController,DOMException,TextDecoder,matchMedia:()=>({matches:false})});return w;
}
function presentation(old){
 const w=windowFor();
 w.eval(declarations(old?deployed:fs.readFileSync('script.js','utf8'),['generateNewsletter','formatHeaderDate','formatYear','findMainImage','findLeadImage','getCurrentMode','appendMultiSubstackDisclaimer']));
 w.eval('function cleanHTMLContent(s){return s;}');return w;
}
function normalized(node){return node.outerHTML.replace(/ data-article-id="\d+"/g,'').replace(/\s+/g,' ').trim();}
test('existing form copy, defaults, options, help links and mobile text match deployed baseline',()=>{
 const old=windowFor(fs.readFileSync(baseline+'index.html','utf8')),next=windowFor(fs.readFileSync('index.html','utf8'));
 const snapshot=w=>[...w.document.querySelectorAll('header, .container > p, label, #publication-mode-explanation, input, textarea, select, button[type="submit"], #mobile-message, #mobile-front-page-label, #mobile-example-label')].map(e=>({tag:e.tagName,id:e.id,text:e.textContent.trim().replace(/\s+/g,' '),value:e.value,checked:e.checked,placeholder:e.getAttribute('placeholder'),hrefs:[...e.querySelectorAll('a')].map(a=>a.getAttribute('href'))}));
 assert.deepEqual(snapshot(next),snapshot(old));old.close();next.close();
});
test('masthead dates, labels, bylines, article headings, images and source footer match deployed presentation',()=>{
 const old=presentation(true),next=presentation(false);
 for(const scenario of [{date:'2021-06-01',multi:false},{date:null,multi:true},{date:'invalid',multi:true},{date:null,multi:false,empty:true}]){
  for(const w of [old,next]){
   const articles=scenario.empty?[]:[0,1,2].map(i=>({title:'Story '+i,content:'<p>First paragraph.</p><p>Second paragraph.</p><figure><img src="https://example.com/photo.jpg"><figcaption>Original caption</figcaption></figure>',pubDate:new w.Date((2024-i)+'-06-01'),author:'Writer '+i,substackName:'Publication '+i}));
   w.document.body.innerHTML=w.generateNewsletter({title:'Original newspaper',description:'Original tagline',establishedDate:scenario.date,isMultiSubstack:scenario.multi},articles);
   w.appendMultiSubstackDisclaimer(['https://example.com/p/one']);
  }
  for(const selector of ['.newsletter-masthead','.article-title','.article-author','.featured-image','.article-image','.multi-substack-disclaimer']){
   assert.deepEqual([...next.document.querySelectorAll(selector)].map(normalized),[...old.document.querySelectorAll(selector)].map(normalized),selector+' '+JSON.stringify(scenario));
  }
 }
 old.close();next.close();
});
test('feed EST date comes from the last RSS item, including items beyond the three printed stories',()=>{
 const w=windowFor();w.eval(fs.readFileSync('loader.js','utf8'));
 const xml='<rss><channel><title>Sample</title>'+[2026,2025,2024,2020].map(y=>'<item><title>Article</title><pubDate>Tue, 02 Jun '+y+' 12:00:00 GMT</pubDate><description>Words</description></item>').join('')+'</channel></rss>';
 const result=w.NewsLoad.parseFeed(xml,'https://example.com/feed');assert.equal(result.articles.length,3);assert.equal(result.publication.establishedDate.getFullYear(),2020);w.close();
});
test('mode switches preserve deployed autoload, field visibility, clearing and required-field behavior',async()=>{
 const run=async old=>{
  const w=windowFor(fs.readFileSync((old?baseline:'')+'index.html','utf8'));let calls=[];
  await new Promise(r=>w.addEventListener('DOMContentLoaded',r,{once:true}));
  if(old){w.eval(deployed);w.processSubstackURL=()=>calls.push('single');w.processMultiPublicationURLs=()=>calls.push('multi');}
  else {w.stubEdition=async data=>calls.push(data.mode);w.eval(fs.readFileSync('script.js','utf8')+'\ngenerateEdition=window.stubEdition;');}
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const capture=()=>({calls:[...calls],singleHidden:w.document.querySelector('#single-publication-fields').classList.contains('hidden'),multiHidden:w.document.querySelector('#multi-publication-fields').classList.contains('hidden'),singleRequired:w.document.querySelector('#substack-url').required,multiRequired:w.document.querySelector('#substack-urls').required,explanation:w.document.querySelector('#publication-mode-explanation').textContent,output:w.document.querySelector('#newsletter').textContent});
  let states=[capture()];
  for(const mode of ['multi','single','multi']){w.document.querySelector('#newsletter').textContent='Old edition';const radio=w.document.querySelector('#pub-mode-'+mode);radio.checked=true;radio.dispatchEvent(new w.Event('change'));states.push(capture());}
  w.close();return states;
 };
 assert.deepEqual(await run(false),await run(true));
});
test('FAQ retains original source except the user-requested Safari answer; article-test pages are unchanged',()=>{
 for(const file of ['article-test.html','article-test.js'])assert.equal(fs.readFileSync(file,'utf8'),fs.readFileSync(baseline+file,'utf8'),file);
 const expected=fs.readFileSync(baseline+'faq/index.html','utf8')
  .replace('My newspaper works on the web, but when I try to print/save, the output gets messed up. What gives?', 'My newspaper looks good on the web, but when I try to print/save, the print preview looks messed up. What gives?')
  .replace('<p>If you’re using Safari, make sure that the option to “print headers and footers” is NOT checked. If that still doesn’t work, switch to Chrome. Unfortunately Safari overrides print settings sometimes, there isn’t anything I can do about it :(</p>', '<p>If you’re using Safari, make sure that the option to “print headers and footers” is NOT checked.<br>If the output appears shifted up, this is a known problem with Safari\'s print preview. It should actually print fine, try saving as a PDF first, then you can verify the PDF looks fine and print from there.<br>If that still doesn’t work, switch to Chrome.</p>');
 assert.equal(fs.readFileSync('faq/index.html','utf8'),expected);
});
test('headline fitting retains the deployed algorithm',()=>{
 const compact=s=>s.replace(/\s+/g,' ').trim();
 const source=fs.readFileSync('layout.js','utf8');
 const start=source.indexOf('function adjustTitleFontSize('),end=source.indexOf('    function sizeTitles(',start);
 assert.equal(compact(source.slice(start,end)),compact(declarations(deployed,['adjustTitleFontSize'])));
});
test('article title extraction prefers the post heading over an earlier publication heading',()=>{
 const w=windowFor();w.NewsContent={embeddedData:()=>null,safeURL:()=>''};w.eval(fs.readFileSync('loader.js','utf8'));
 for(const className of ['post-title','custom-post-title-heading']){
  const article=w.NewsLoad.parseArticle('<h1>Publication name</h1><h1 class="'+className+'">Original article title</h1><div class="body markup"><p>Actual prose.</p></div>','https://example.com/p/story');
  assert.equal(article.title,'Original article title');
 }
 const fallback=w.NewsLoad.parseArticle('<title>Original article title - by Author - Publication</title><div class="body markup"><p>Actual prose.</p></div>','https://example.com/p/story');
 assert.equal(fallback.title,'Original article title');w.close();
});
