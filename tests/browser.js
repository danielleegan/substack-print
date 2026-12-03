'use strict';
document.getElementById('run').addEventListener('click',async()=>{
 const output=document.getElementById('results'),root=document.getElementById('newsletter');output.textContent='Running';document.body.dataset.generationState='loading';
 const prose=(prefix,count)=>Array.from({length:count},(_,i)=>`${prefix}${String(i).padStart(4,'0')} Every sentence must survive the column and page boundaries, with its punctuation and emphasis intact. `).join('');
 const articles=[
  {title:'A long first article',content:'<h3>Opening heading stays</h3>Unwrapped opening text.<p>'+prose('ALPHA',180)+'</p><h4>Keep this heading with its paragraph</h4><p>I wanted to <a href="/">read more.</a> '+prose('BETA',40)+'</p>'},
  {title:'Lists, images and poetry',content:'<ol start="4"><li><p>'+prose('GAMMA',40)+'</p><figure><img src="../logo.png"><figcaption>One image caption.</figcaption></figure><ul><li>'+prose('DELTA',60)+'</li></ul></li><li>'+prose('EPSILON',60)+'</li></ol><div class="preformatted-block">Poetry line one<br>Poetry line two<br><br>Second stanza first line<br>Second stanza second line</div>'},
  {title:'Footnotes and the final paragraph',content:'<p>'+prose('ZETA',90)+'<a class="footnote-anchor" href="#footnote-5">5</a></p><div class="footnote" data-component-name="FootnoteToDOM"><a id="footnote-5" href="#footnote-anchor-5" class="footnote-number">5</a><div class="footnote-content"><p>Original fifth footnote.</p><p>Another note paragraph.</p></div></div><p>LAST_SENTENCE_MUST_APPEAR.</p>'}
 ].map((a,i)=>({...a,content:NewsContent.clean(a.content,i,location.href)}));
 try{
 root.innerHTML=generateNewsletter({title:'Regression Gazette',description:'A deterministic test of preservation and page boundaries'},articles);
 root.querySelector('.masthead-top-url img').src='../logo.png';
 const report=await NewsLayout.paginate(root,'normal');
 const actual=root.querySelector('.article-content-right').textContent+[...root.querySelectorAll('.newspaper-column')].map(c=>c.textContent).join('');
 const source=articles.map(a=>{const d=document.createElement('div');d.innerHTML=a.content;return d.textContent;}).join('');
 const tokens=s=>s.match(/(?:ALPHA|BETA|GAMMA|DELTA|EPSILON|ZETA)\d{4}/g)||[];
 if(JSON.stringify(tokens(actual))!==JSON.stringify(tokens(source)))throw new Error('Missing, duplicate or reordered fixture sentences');
 if(root.querySelectorAll('.newspaper-column .footnotes-label').length!==1 || !actual.includes('5. Original fifth footnote.'))throw new Error('Footnote heading or original number missing');
 if(!actual.includes('LAST_SENTENCE_MUST_APPEAR.'))throw new Error('Final sentence missing');
 if([...root.querySelectorAll('.newspaper-column ul > li:not(.continued-list-item)')].some(li=>getComputedStyle(li).listStyleType!=='disc'))throw new Error('Nested unordered list lost its bullets');
 if(root.querySelectorAll('.newspaper-column img').length!==1)throw new Error('Image duplicated or dropped');
 document.body.dataset.generationState='ready';output.textContent=JSON.stringify({status:'PASS',...report,uniqueSentences:tokens(actual).length,orderedTextPreserved:true,imagePreserved:true},null,2);
 }catch(e){document.body.dataset.generationState='error';output.textContent='FAIL: '+e.message;console.error(e);}
});