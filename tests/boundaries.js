'use strict';
document.getElementById('run').addEventListener('click',()=>{
 const root=document.getElementById('newsletter'),results=document.getElementById('results');
 const failures=[];let cases=0;
 for(let height=250;height<=1000;height+=25){
  root.innerHTML='<div class="newsletter-page"><div class="newspaper-column" style="width:240px;height:'+height+'px"></div></div>';
  const column=root.querySelector('.newspaper-column'),list=document.createElement('ul');
  list.innerHTML=Array.from({length:12},(_,i)=>'<li><p>'+('Long item '+i+' keeps its words together. ').repeat(12)+'</p><ul><li>Short complete item.</li><li>Another short item.</li></ul></li>').join('');
  const expected=list.textContent,queue=[list];let actual='',iterations=0;
  while(queue.length && iterations++<100){
   column.replaceChildren();NewsLayout.fill(column,queue);
   if(!column.textContent.trim()){failures.push({height,reason:'Refused to split a text list in an empty column'});break;}
   actual+=column.textContent;
   if(column.scrollHeight>column.clientHeight+1){failures.push({height,reason:'Overflow'});break;}
  }
  if(!queue.length && actual!==expected)failures.push({height,reason:'Content changed'});
  if(iterations>=100)failures.push({height,reason:'Did not finish'});
  cases++;
 }
 results.textContent=JSON.stringify({status:failures.length?'FAIL':'PASS',cases,failures},null,2);
});
