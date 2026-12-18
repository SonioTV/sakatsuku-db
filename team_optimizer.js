/* サカつく2027：実数値最適編成共通エンジン v2.0（2026-10-28）
 * ブラウザ / Node.js共通。入力JSONは変更しない。必要能力が欠損した選手は計算対象外。
 * 国籍追加効果＋有利人数段差が重なる場合、二重人数制約の探索は近似として明示。
 */
(function(root, factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SakaTeamOptimizer=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const STATS=[['SHO','finishing'],['SHO','kickPower'],['SHO','composure'],['PAS','shortPass'],['PAS','longPass'],['PAS','kickAccuracy'],['DRB','breakthrough'],['DRB','ballKeeping'],['DRB','ballTouch'],['DEF','tackleSaving'],['DEF','passCutReaction'],['DEF','markOneOnOne'],['PHY','jump'],['PHY','contact'],['PHY','stamina'],['SPD','speed'],['SPD','agility']];
const EFFECTS={
'決定力':[0,'all'],'キック力':[1,'all'],'冷静さ':[2,'all'],'ショートパス':[3,'all'],'ロングパス':[4,'all'],'キック精度':[5,'all'],
'突破力':[6,'all'],'キープ力':[7,'all'],'ボールタッチ':[8,'all'],'タックル':[9,'field'],'パスカット':[10,'field'],'マーク':[11,'field'],
'セービング':[9,'gk'],'反応速度':[10,'gk'],'1対1':[11,'gk'],'ジャンプ':[12,'all'],'コンタクト':[13,'all'],'スタミナ':[14,'all'],'走力':[15,'all'],'敏捷性':[16,'all']};
const ADV_RATES=[0,1,1.5,2,2.5,3,3.5,4,5,7,10,20];
const ADV_VS={'カウンター':'ムービング','ムービング':'ポゼッション','ポゼッション':'リアクション','リアクション':'カウンター'};
const NATIONAL_RE=/フィールド上にいる(.+?)選手1人あたり/;
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const id=p=>String(p?.player_id||p?.playerId||'').trim();
function positions(p){const arr=Array.isArray(p.suitablePositions)?p.suitablePositions:typeof p.suitablePositions==='string'?p.suitablePositions.split(/[、,／/\s]+/):[];return [...new Set([p.mainPosition,...arr].map(x=>String(x||'').trim().toUpperCase()).filter(Boolean))];}
function preparePlayers(rows){const done=new Set(),out=[];for(const p of rows||[]){const pid=id(p);if(!pid||done.has(pid))continue;done.add(pid);const values=STATS.map(([g,k])=>number(p.stats?.[g]?.[k]));if(values.some(v=>v===null))continue;const q={...p,_id:pid,_values:values,_base:values.reduce((a,b)=>a+b,0),_policyGain:values.reduce((a,b)=>a+Math.floor(b*5/100),0),_positions:positions(p)};out.push(q);}return out.sort((a,b)=>a._id.localeCompare(b._id,'ja'));}
function normalizeSlots(slots){const map={};for(const s of slots||[]){const cid=String(s.combo_id??s.comboId??'');const no=Number(s.slot_no??s.slotNo);if(!cid||!Number.isInteger(no))continue;(map[cid]??=[]).push({slotNo:no,position:String(s.position??'').trim().toUpperCase(),x:Number(s.x),y:Number(s.y),conditionNo:(s.condition_no??s.conditionNo)==null||(s.condition_no??s.conditionNo)===""?null:Number(s.condition_no??s.conditionNo)});}Object.values(map).forEach(a=>a.sort((a,b)=>a.slotNo-b.slotNo));return map;}
// ロスター3：欠損と明示的な条件なしを区別する。計算式は従来通り。必須プレイスタイルLvは要求Lv以上で判定。
function validate(combo,slots){
 const policies=Array.isArray(combo?.combo_policys)?combo.combo_policys:[combo?.combo_policys];
 const policy=policies.length===1?String(policies[0]||''):'';
 const fail=error=>({error,policy});
 if(!combo||!Array.isArray(slots)||slots.length!==11||new Set(slots.map(s=>s.slotNo)).size!==11||slots.some(s=>!Number.isInteger(s.slotNo)||s.slotNo<1||s.slotNo>11||!String(s.position||'').trim()))return fail('配置スロットが11枠そろっていません');
 if(!policy.trim())return fail('チームポリシーの定義が不正です');
 if(!Array.isArray(combo.combo_requirements)||!Number.isInteger(combo.requiredPlayers)||combo.requiredPlayers<0||combo.requiredPlayers!==combo.combo_requirements.length)return fail('必要人数と発動条件データが一致していません');
 // normalizeSlots 経由では欠損も null として検出。チームSimの従来形式（conditionNoを省略）は同HTML側で事前検証済み。
 if(combo.requiredPlayers===0&&slots.some(s=>Object.prototype.hasOwnProperty.call(s,'conditionNo')&&(s.conditionNo===null||s.conditionNo===undefined||s.conditionNo===''||Number(s.conditionNo)!==0)))return fail('条件なしコンボの配置条件番号が0で統一されていません');
 const bySlot={};
 for(const r of combo.combo_requirements){
  if(!r||!String(r.playStyle??'').trim()||![1,2,3].includes(Number(r.playStyleLv)))return fail('必須プレイスタイル・Lvが未登録です');
  const n=Number(r.slotNo??r.slot_no),s=slots.find(s=>s.slotNo===n);
  if(!s)return fail(`条件スロット${n}が存在しません`);
  if(bySlot[n])return fail('必須条件の配置枠が重複しています');
  if(r.position&&String(r.position).toUpperCase()!==s.position)return fail(`${n}枠のポジション定義が一致しません`);
  (bySlot[n]??=[]).push(r);
 }
 if(!Array.isArray(combo.effects)||!combo.effects.length)return fail('能力効果が未登録です');
 const nations=new Set();
 for(const e of combo.effects){
  if(!e||!Object.prototype.hasOwnProperty.call(EFFECTS,e.status)||number(e.value)===null)return fail(`未対応の能力効果：${e?.status||'未登録'}`);
  if(e.additionalValue!=null&&number(e.additionalValue)===null)return fail(`未対応の国籍追加条件：${e.status}`);
  if(e.additionalValue!=null&&e.additionalValue!==0){const m=NATIONAL_RE.exec(String(e.additionalCondition||''));if(!m||!m[1].trim())return fail(`未対応の国籍追加条件：${e.status}`);nations.add(m[1].trim());}
  else if(String(e.additionalCondition||'').trim()&&e.additionalValue==null)return fail(`国籍追加効果が未登録：${e.status}`);
 }
 if(nations.size>1)return fail('複数国籍の連動効果は未対応です（データ確認が必要）');
 return{policy,requirements:bySlot,nation:[...nations][0]||''};
}
function matchesRequirement(p,r){const lv=Number(p?.playStyleLv),requiredLv=Number(r?.playStyleLv);return !!p&&!!r&&p.playStyle===r.playStyle&&[1,2,3].includes(lv)&&[1,2,3].includes(requiredLv)&&lv>=requiredLv;}
function isCandidate(p,slot,reqs){if(!p?._positions?.includes(slot.position))return false;return (reqs||[]).every(r=>matchesRequirement(p,r));}
function perPlayer(p,slot,combo,policy,nation,nationCount){let comboGain=0;const gk=slot.position==='GK';for(const e of combo.effects||[]){const spec=EFFECTS[e.status];if(!spec)continue;const [i,scope]=spec;if((scope==='field'&&gk)||(scope==='gk'&&!gk))continue;let rate=e.value;if(nation&&e.additionalValue!=null&&e.additionalValue!==0){const m=NATIONAL_RE.exec(String(e.additionalCondition||''));if(m&&m[1].trim()===nation)rate+=e.additionalValue*nationCount;}comboGain+=Math.floor(p._values[i]*rate/100);}const policyGain=p.policy===policy?p._policyGain:0;return {base:p._base,policyGain,comboGain,total:p._base+policyGain+comboGain};}
function evaluate(combo,slots,picks,mode='normal',info=null){info=info||validate(combo,slots);if(info.error)return null;if(!Array.isArray(picks)||picks.length!==11||picks.some((p,i)=>!p||!isCandidate(p,slots[i],info.requirements[slots[i].slotNo]||[]))||new Set(picks.map(p=>p._id||id(p))).size!==11)return null;
const nationCount=info.nation?picks.filter(p=>p.nationality===info.nation).length:0;let baseReal=0,policyGain=0,buffGain=0,policyCount=0;const players=picks.map((p,i)=>{const slot=slots[i],n=perPlayer(p,slot,combo,info.policy,info.nation,nationCount);baseReal+=n.base;policyGain+=n.policyGain;buffGain+=n.comboGain;if(p.policy===info.policy)policyCount++;return{slotNo:slot.slotNo,position:slot.position,x:slot.x,y:slot.y,playerId:p._id||id(p),playerName:p.name||'',nationality:p.nationality||'',playStyle:p.playStyle||'',playStyleLv:p.playStyleLv,required:!!info.requirements[slot.slotNo]?.length,baseReal:n.base,policyGain:n.policyGain,buffGain:n.comboGain,buffedReal:n.total};});const buffedReal=baseReal+policyGain+buffGain;const advantageRate=ADV_RATES[policyCount];const advantageGain=Math.floor(buffedReal*advantageRate/100);const advantageReal=buffedReal+advantageGain;return{baseReal,policyGain,buffGain,buffedReal,policyCount,advantageRate,advantageGain,advantageReal,score:mode==='advantage'?advantageReal:buffedReal,nationalityBonus:info.nation?{nationality:info.nation,count:nationCount}:null,players};}
function hungarian(matrix){const n=matrix.length,m=matrix[0]?.length||0;if(m<n)return null;const u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1).fill(0);for(let i=1;i<=n;i++){p[0]=i;let j0=0;const min=Array(m+1).fill(Infinity),used=Array(m+1).fill(false);do{used[j0]=true;const i0=p[j0];let d=Infinity,j1=0;for(let j=1;j<=m;j++){if(used[j])continue;const cur=matrix[i0-1][j-1]-u[i0]-v[j];if(cur<min[j]){min[j]=cur;way[j]=j0;}if(min[j]<d){d=min[j];j1=j;}}if(!Number.isFinite(d))return null;for(let j=0;j<=m;j++){if(used[j]){u[p[j]]+=d;v[j]-=d;}else min[j]-=d;}j0=j1;}while(p[j0]!==0);do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0!==0);}const result=Array(n).fill(-1);for(let j=1;j<=m;j++)if(p[j])result[p[j]-1]=j-1;return result;}
function solveHungarian(slots,lists,score){const pool=[...new Map(lists.flat().map(p=>[p._id,p])).values()];if(pool.length<11||lists.some(a=>!a.length))return null;const INF=1e10,allowed=lists.map(xs=>new Set(xs.map(p=>p._id)));const mat=slots.map((s,i)=>pool.map(p=>allowed[i].has(p._id)?-score(p,s):INF));const idx=hungarian(mat);if(!idx||idx.some((j,i)=>j<0||mat[i][j]>=INF))return null;return idx.map(j=>pool[j]);}
function push(h,x){h.push(x);let i=h.length-1;while(i){const p=(i-1)>>1;if(h[p][0]<=x[0])break;h[i]=h[p];i=p;}h[i]=x;}
function pop(h){if(!h.length)return null;const v=h[0],x=h.pop();if(h.length){let i=0;while(true){let j=i*2+1;if(j>=h.length)break;if(j+1<h.length&&h[j+1][0]<h[j][0])j++;if(h[j][0]>=x[0])break;h[i]=h[j];i=j;}h[i]=x;}return v;}
function flowQuota(slots,lists,score,quota,quotaCount){const pool=[...new Map(lists.flat().map(p=>[p._id,p])).values()];if(pool.length<11||lists.some(a=>!a.length))return null;const count=pool.filter(quota).length;if(quotaCount>count||11-quotaCount>pool.length-count)return null;const P=pool.length,source=0,gate1=1,gate2=2,first=3,slotStart=first+P,sink=slotStart+11,graph=Array.from({length:sink+1},()=>[]);const add=(a,b,cap,cost)=>{const edge={to:b,rev:graph[b].length,cap,cost},back={to:a,rev:graph[a].length,cap:0,cost:-cost};graph[a].push(edge);graph[b].push(back);return edge;};add(source,gate1,quotaCount,0);add(source,gate2,11-quotaCount,0);pool.forEach((p,j)=>add(quota(p)?gate1:gate2,first+j,1,0));const allowed=lists.map(xs=>new Set(xs.map(p=>p._id)));const edges=[],scores=[];let max=-Infinity;for(let i=0;i<11;i++)for(let j=0;j<P;j++)if(allowed[i].has(pool[j]._id)){const v=score(pool[j],slots[i]);scores.push([i,j,v]);if(v>max)max=v;}for(let i=0;i<11;i++)add(slotStart+i,sink,1,0);for(const [i,j,v]of scores)edges.push([i,j,add(first+j,slotStart+i,1,max-v)]);
const potential=Array(sink+1).fill(0);let total=0;while(total<11){const dist=Array(sink+1).fill(Infinity),prevNode=Array(sink+1).fill(-1),prevEdge=Array(sink+1).fill(-1),heap=[];dist[source]=0;push(heap,[0,source]);while(heap.length){const [d,v]=pop(heap);if(d!==dist[v])continue;for(let t=0;t<graph[v].length;t++){const e=graph[v][t];if(e.cap<=0)continue;const nd=d+e.cost+potential[v]-potential[e.to];if(nd<dist[e.to]){dist[e.to]=nd;prevNode[e.to]=v;prevEdge[e.to]=t;push(heap,[nd,e.to]);}}}if(!Number.isFinite(dist[sink]))return null;for(let i=0;i<=sink;i++)if(Number.isFinite(dist[i]))potential[i]+=dist[i];for(let v=sink;v!==source;v=prevNode[v]){const e=graph[prevNode[v]][prevEdge[v]];e.cap--;graph[v][e.rev].cap++;}total++;}
const picks=Array(11).fill(null);for(const [i,j,e]of edges)if(e.cap===0)picks[i]=pool[j];return picks.some(p=>!p)?null:picks;}
function solve(combo,slots,players,opts={}){const info=validate(combo,slots),mode=opts.mode==='advantage'?'advantage':'normal';const base={comboId:combo.comboId,name:combo.name||'',rank:combo.rank||'',policy:info.policy||'',formation:combo.formation||'',effects:Array.isArray(combo.effects)?combo.effects:[],requirements:Array.isArray(combo.combo_requirements)?combo.combo_requirements:[],formed:false,reason:'',baseReal:null,policyGain:null,buffGain:null,buffedReal:null,advantageGain:null,advantageReal:null,score:null,players:[]};if(info.error){base.reason=info.error;return base;}
const pool=(players||[]).filter(p=>(!opts.dye||p.policy===info.policy)&&(!opts.nationality||p.nationality===opts.nationality)&&(!opts.acquisition||String(p.acquisitionPlace||'')===opts.acquisition));const lists=slots.map(s=>pool.filter(p=>isCandidate(p,s,info.requirements[s.slotNo]||[])));const missing=lists.findIndex(xs=>!xs.length);if(missing>=0){const s=slots[missing],r=info.requirements[s.slotNo]?.[0];base.reason=r?`${s.position}必須条件（${r.playStyle} Lv${r.playStyleLv}）の選手不足`:`${s.position}の適性選手不足`;return base;}
let best=null,solution=null,heuristic=false;const evaluatePick=(p)=>{if(!p)return;const m=evaluate(combo,slots,p,mode,info);if(m&&(!best||m.score>best.score||(m.score===best.score&&m.buffedReal>best.buffedReal))){best=m;solution=p;}};
const scoring=(n)=>((p,s)=>perPlayer(p,s,combo,info.policy,info.nation,n).total);
if(!info.nation){if(mode==='normal'||opts.dye){evaluatePick(solveHungarian(slots,lists,scoring(0)));}else{for(let k=0;k<=11;k++){const matchCount=pool.filter(p=>p.policy===info.policy).length;if(k>matchCount||11-k>pool.length-matchCount)continue;evaluatePick(flowQuota(slots,lists,scoring(0),p=>p.policy===info.policy,k));}}}
else if(mode==='normal'||opts.dye){for(let n=0;n<=11;n++)evaluatePick(flowQuota(slots,lists,scoring(n),p=>p.nationality===info.nation,n));}
else {heuristic=true; // 2種類の人数制約を同時厳密化しない。独立制約の可行編成を複数探索し、全体評価。
for(let n=0;n<=11;n++){for(const bias of [-18000,-9000,-3000,0,3000,9000,18000]){evaluatePick(flowQuota(slots,lists,(p,s)=>scoring(n)(p,s)+(p.policy===info.policy?bias:0),p=>p.nationality===info.nation,n));}}
for(let n=0;n<=11;n++){const score=scoring(n);for(let k=0;k<=11;k++){if(k===0||k===9||k===10||k===11){evaluatePick(flowQuota(slots,lists,score,p=>p.policy===info.policy,k));}}}
// 一致11人の解が10人以下の理論上限を超え、かつ染め条件内で厳密最大なら最適性を証明できる。
// 追加の国籍探索を含めた正確な通常上限を利用（推定値に上限を置かない）。
if(best?.policyCount===11){
 const normalUpper=solve(combo,slots,players,{...opts,mode:'normal'});
 const dyedOpt=solve(combo,slots,players,{...opts,mode:'normal',dye:true});
 if(normalUpper.formed&&dyedOpt.formed){
   const possible=normalUpper.buffedReal+Math.floor(normalUpper.buffedReal*ADV_RATES[10]/100);
   const dyedScore=dyedOpt.buffedReal+Math.floor(dyedOpt.buffedReal*ADV_RATES[11]/100);
   if(dyedScore>=possible){
     const pickMap=new Map(pool.map(p=>[p._id,p]));
     const exactPicks=dyedOpt.players.map(r=>pickMap.get(r.playerId));
     const full=evaluate(combo,slots,exactPicks,'advantage',info);
     if(full){best=full;solution=exactPicks;heuristic=false;}
   }
 }
}
}
if(!solution){base.reason='11人を重複なく配置して発動条件を満たせません';return base;}
base.formed=true;Object.assign(base,best);base.optimization=heuristic?'heuristic':'exact';return base;}
function rank(results,mode='normal'){results.sort((a,b)=>a.formed===b.formed?(a.formed?((b.score??0)-(a.score??0)||String(a.comboId).localeCompare(String(b.comboId))):String(a.comboId).localeCompare(String(b.comboId))):(a.formed?-1:1));let i=0;results.forEach(r=>r.overallRank=r.formed?++i:null);return results;}
return {STATS,EFFECTS,ADV_RATES,ADV_VS,preparePlayers,normalizeSlots,validate,matchesRequirement,isCandidate,perPlayer,evaluate,solve,rank};
});
