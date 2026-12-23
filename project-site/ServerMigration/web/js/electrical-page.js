import { PLAN } from './electrical-plan.js';
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const table=(rows,cols)=>`<table><thead><tr>${cols.map(([title])=>`<th>${esc(title)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(([,key])=>`<td>${esc(typeof key==='function'?key(r):r[key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
document.getElementById('components').innerHTML=table(PLAN.components,[['代號','id'],['元件','title'],['型號','model'],['尺寸 mm',r=>r.size.join(' × ')],['說明','description']]);
const render=()=>{const q=document.getElementById('filter').value.trim().toLowerCase(),rows=PLAN.electrical.io.filter(r=>Object.values(r).join(' ').toLowerCase().includes(q));document.getElementById('count').textContent=`顯示 ${rows.length}／${PLAN.electrical.io.length} 點`;document.getElementById('io').innerHTML=table(rows,[['訊號','signal'],['功能','function'],['迴路','circuit'],['元件','device'],['位置','location'],['BOM','bomLine'],['狀態',r=>r.assumed?'示意／待確認':'提案定義']]);};
document.getElementById('filter').addEventListener('input',render);render();
document.getElementById('routes').innerHTML=table(PLAN.routes,[['線束','name'],['起點','from'],['終點','to'],['進線孔','gland'],['路徑','via']]);
for(const [title,data]of [['控制介面與交握',PLAN.electrical],['相機與取像限制',PLAN.cameras],['安全裝置位置',PLAN.safetyDevices],['電源計算與待確認',PLAN.power],['氣路',PLAN.pneumatics],['拖鏈選型與尺寸',PLAN.carriers]]){
  const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('pre');s.textContent=title;p.textContent=JSON.stringify(data,null,2);d.append(s,p);document.getElementById('details').append(d);
}
