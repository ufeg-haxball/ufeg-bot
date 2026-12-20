'use strict';
// UFEG V7 | Saf karar fonksiyonları. Oda olayları ve yan etkiler adaptörde kalır.
const regular = require('../../../config/rules/referee.config');
const kicks = require('../../../config/rules/free-kick.config');
const little = require('../../../config/rules/little-match.config');

function profile(small = false, halfGoal) {
  const ref = small ? little.referee : regular;
  const fk = small ? little.freeKick : kicks;
  const { minX, maxX, maxY } = fk.penaltyAreas.right;
  const { wall, exclusionArea } = fk;
  const H = halfGoal ?? ref.field.goalHalfWidth;
  if (!(H > 0 && H < ref.field.bottom)) throw new Error('invalid_goal_width');
  return {
    L: ref.field.right, W: ref.field.bottom, H, box: [minX, maxX, maxY],
    bands: [wall.firstBand, wall.secondBand, wall.thirdBand],
    count: [wall.firstCount, wall.secondCount, wall.thirdCount],
    R: exclusionArea.radius, gap: exclusionArea.wallGap,
    progress: ref.advantageProgressDistance, pass: ref.advantagePassDistance,
    shot: ref.advantageShotDistance, danger: ref.dangerousDistance,
  };
}
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const finite=p=>p && Number.isFinite(p.x) && Number.isFinite(p.y);
const active=p=>finite(p) && (p.team===1 || p.team===2) && !p.waiting && !p.sentOff && p.active!==false;
function sign(team){if(team!==1 && team!==2)throw Error('Takım 1 veya 2 olmalı');return team===1?1:-1}
function box(c,p,t){
  const [a,b,h]=c.box,x=sign(t)*p.x;
  return Math.hypot(Math.max(a-x,0,x-b),Math.max(0,Math.abs(p.y)-h));
}
function restart(c,F,t){
  const d=box(c,F,t),i=c.bands.findIndex(v=>d<=v);
  return {kind:d===0?'PK':'FK',d,n:d===0||i<0?0:c.count[i],exclusive:d>0&&i>=0};
}
function better(c,a,b,t){
  const da=box(c,a,t),db=box(c,b,t);
  return db<da || (db===da && db>0 && Math.abs(b.y)<Math.abs(a.y)) ? b:a;
}
function wall(c,F,t,players,obstacles=[]){
  const {n}=restart(c,F,t);
  if(!n)return [];
  const G={x:c.L*sign(t),y:0},len=dist(G,F);
  if(!len)return [];
  const u={x:(G.x-F.x)/len,y:-F.y/len},v={x:-u.y,y:u.x};
  const pool=players.filter(p=>active(p)&&p.team!==t&&!p.keeper&&!p.sliding&&!p.locked&&p.r>0);
  const inside=p=> Math.abs(p.x)+p.r+.5<=c.L && Math.abs(p.y)+p.r+.5<=c.W;
  for(let k=Math.min(n,pool.length);k>0;k--){
    const first=c.R+c.gap;
    const C={x:F.x+first*u.x,y:F.y+first*u.y};
    const group=pool.slice().sort((a,b)=>(a.priority??2)-(b.priority??2)||dist(a,C)-dist(b,C)||a.id-b.id)
      .slice(0,k).sort((a,b)=>dot(a,v)-dot(b,v)||a.id-b.id);
    const r=Math.max(...group.map(p=>p.r)),step=2*r+1;
    const start=Math.max(first,c.R+r+.5),min=c.R+r+.5;
    for(let q=0;q<=Math.ceil(start-min);q++){
      const D=Math.max(min,start-q);
      for(const j of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6,-6]){
        const pts=group.map((p,i)=>{
          const offset=(i-(k-1)/2+j/2)*step;
          return {id:p.id,r:p.r,x:F.x+D*u.x+offset*v.x,y:F.y+D*u.y+offset*v.y};
        });
        if(pts.every(p=>inside(p)&&dist(p,F)+1e-8>=c.R+p.r+.5 &&
          obstacles.every(o=>(o.a?segment(p,o.a,o.b):dist(p,o))>=p.r+o.r+.5)))return pts;
      }
    }
  }
  return [];
}
function segment(p,a,b){
  const v=sub(b,a),h=dot(v,v),k=h?clamp(dot(sub(p,a),v)/h,0,1):0;
  return dist(p,{x:a.x+k*v.x,y:a.y+k*v.y});
}
function attack(c,v,b,players,offenderId){
  const s=sign(v.team),G={x:s*c.L,y:0};
  const live=players.filter(p=>active(p)&&Math.abs(p.x)<=c.L&&Math.abs(p.y)<=c.W);
  const opp=live.filter(p=>p.team!==v.team&&p.id!==offenderId);
  const near=p=>dist(p,v)<=350;
  const cover=opp.filter(p=>(p.x-v.x)*s>=-30 && segment(p,v,G)<=220).length;
  const lanes=[-.8,-.4,0,.4,.8].filter(z=>!opp.some(p=>
    (p.x-b.x)*s>=-p.r && segment(p,b,{x:G.x,y:z*c.H})<=p.r+b.r+Math.min(90,dist(b,p)/5*1.5))).length;
  const control=dist(v,b)<=100&&(b.x-v.x)*s>=-50;
  const forward=Math.max(s*v.vx,s*b.vx)>=.35 && Math.min(s*v.vx,s*b.vx)>=-.15;
  const superior=live.filter(p=>p.team===v.team&&near(p)).length>opp.filter(near).length;
  const dogso=control&&forward&&box(c,v,v.team)<=c.danger&&Math.abs(v.y)<=480&&cover<=1&&lanes>=2;
  const spa=control&&forward&&s*v.x>=-250&&Math.abs(v.y)<=650&&(cover<=3||superior);
  return {control,forward,cover,lanes,dogso,spa};
}
// Dışarı çıkış için topun tamamı, şut tahmini için kale düzlemi kullanılır.
function exit(c,a,b,r){
  const cuts=[];
  for(const [axis,max] of [['x',c.L+r],['y',c.W+r]])for(const s of [-1,1]){
    const d=(b[axis]-a[axis])*s;
    if(d<=0||a[axis]*s>max||b[axis]*s<=max)continue;
    const f=(max-a[axis]*s)/d;
    cuts.push({axis,s,f,x:a.x+f*(b.x-a.x),y:a.y+f*(b.y-a.y)});
  }
  return cuts.sort((m,n)=>m.f-n.f)[0]??null;
}
function path(c,b,steps=180){
  const out=[];
  let {x,y,vx,vy,gx=0,gy=0,spinTicks=0,damping,r}=b;
  if(![x,y,vx,vy,gx,gy,damping,r].every(Number.isFinite)||r<=0||damping<0||damping>1)return out;
  for(let k=1;k<=Math.min(180,steps);k++){
    const a={x,y};x+=vx;y+=vy;
    const cut=exit(c,a,{x,y},r);
    const goalSide=x>c.L&&a.x<=c.L?1:x< -c.L&&a.x>=-c.L?-1:0;
    const crossY=goalSide?a.y+(goalSide*c.L-a.x)/vx*vy:null;
    out.push({k,x,y,cut,goalSide,crossY});
    if(cut||goalSide)break;
    vx=(vx+(k<=spinTicks?gx:0))*damping;
    vy=(vy+(k<=spinTicks?gy:0))*damping;
  }
  return out;
}
function flight(c,b,players,t,own=false,pts=path(c,b)){
  const last=pts.at(-1),s=sign(t)*(own?-1:1);
  if(last?.goalSide!==s||Math.abs(last.crossY)>c.H-b.r)return {flight:false,eta:Infinity};
  const opponents=own?[]:players.filter(p=>active(p)&&p.team!==t);
  let prev=b;
  for(const pt of pts){
    const dest=pt.goalSide?{x:s*c.L,y:pt.crossY}:pt;
    if(opponents.some(p=>segment(p,prev,dest)<=p.r+b.r+Math.min(90,pt.k*1.5)))
      return {flight:false,eta:pt.k};
    prev=pt;
  }
  return {flight:true,eta:last.k};
}
function shot(c,b,kicker,players,pts=path(c,b)){
  const s=sign(kicker.team),rem=c.L-s*b.x;
  const last=pts.at(-1);
  const aimed=last?.goalSide===s && Math.abs(last.crossY)<=c.H-b.r;
  const near=last?.goalSide===s && Math.abs(last.crossY)<=c.H+b.r;
  const lanes=attack(c,kicker,b,players,null).lanes;
  const usable=active(kicker)&&dist(kicker,b)<=100 && rem>0 && rem<=c.shot &&
    b.vx*s>=5 && lanes>=2 && near;
  return {aimed,usable,lanes,ticks:last?.k};
}
function possession(c,b,players,team,track=path(c,b,12)){
  const q=track.at(-1);
  if(!q||q.k<12||q.cut||q.goalSide||Math.abs(b.x)>c.L||Math.abs(b.y)>c.W||
    track.some(p=>Math.abs(p.x)>c.L||Math.abs(p.y)>c.W))return null;
  let friend=null,df=Infinity,dr=Infinity;
  for(const p of players){
    if(!active(p))continue;
    const d=dist(q,{x:p.x+12*p.vx,y:p.y+12*p.vy});
    if(p.team!==team)dr=Math.min(dr,d);
    else if(d<df||(d===df&&p.id<friend?.id)){df=d;friend=p}
  }
  if(!friend||df>80||df+10>=dr)return null;
  return {id:friend.id,safe:dr>=120,d:df,dr};
}
// Her adım bir canlı fizik karesidir. Olayları adaptör zaman sırasına dizer.
const stop=(F,reason)=>({state:'STOP',F,reason});
const used=reason=>({state:'USED',reason});
function start(c,{F,b,team,victim,control,flight=false,eta=Infinity,chance=false,ownDanger=false,red=false,ownBox=false}){
  if(red || ownDanger || ownBox || box(c,F,3-team)===0)return stop(F,red?'red':'unsafe');
  const pk=box(c,F,team)===0;
  if(pk?(!flight||eta>90||eta<0):(!flight&&!control&&!chance))return stop(F,'no_gain');
  return {state:'WATCH',F,team,pk,origin:{x:b.x,y:b.y},initial:control?.id??victim,
    age:0,total:0,pkAge:0,lost:0,held:0,safe:0,back:0,owner:null};
}
function step(c,a,e){
  if(a.state!=='WATCH'||e.paused)return a;
  if(e.goal)return e.goal===a.team?used('goal'):stop(a.F,'opponent_goal');
  if(e.another){
    if(e.another.team!==a.team)return stop(a.F,'beneficiary_foul');
    const F=better(c,a.F,e.another.F,a.team);
    if(a.total+1>=420)return stop(F,'limit');
    const next=start(c,{...e.another,F,ownBox:e.another.ownBox || box(c,e.another.F,3-a.team)===0});
    if(next.state==='WATCH'){
      next.total=a.total+1;
      if(a.pk){
        next.pkAge=a.pkAge+1;
        if(next.pkAge>=90 || next.pkAge+e.another.eta>90)return stop(F,'penalty_protected');
      }
    }
    return next;
  }
  if(e.dead||e.ownDanger||e.rivalControl)return stop(a.F,e.dead||'lost');
  const age=a.age+1,total=a.total+1;
  if(a.pk){
    if(!e.flight||a.pkAge+1>=90||total>=420)return stop(a.F,'penalty_protected');
    return {...a,age,total,pkAge:a.pkAge+1};
  }
  if(e.usableShot)return used('shot');
  const {b,control:p}=e;
  if(!finite(b))return stop(a.F,'invalid_sample');
  const s=sign(a.team),dx=(b.x-a.origin.x)*s,move=dist(b,a.origin);
  const held=p?(a.owner===p.id?a.held+1:1):0;
  const safe=p?.safe?(a.owner===p.id?a.safe+1:1):0;
  const threat=box(c,a.F,a.team)<=c.danger;
  const inside=box(c,b,a.team)===0;
  const tactical=!threat || inside || (e.chance && box(c,b,a.team)<box(c,a.F,a.team));
  if(p&&held>=18&&age>=24&&tactical){
    if(dx>=c.progress)return used('progress');
    if(p.id!==a.initial&&e.passReceived&&dx>=20&&move>=c.pass)return used('pass');
    if(!threat&&safe>=240&&dx>=0)return used('safe');
  }
  const back=dx<=-c.progress && !e.flight && !e.chance ? a.back+1:0;
  const lost=p||e.flight||e.chance?0:a.lost+1;
  if(back>=18||lost>=45||total>=420)return stop(a.F,back>=18?'retreat':lost>=45?'no_control':'limit');
  return {...a,age,total,held,safe,owner:p?.id??null,lost,back};
}
module.exports={segment,profile,box,restart,better,wall,attack,exit,path,flight,shot,possession,start,step};

// Adaptör gerçek temasları fizik olaylarından bir kez üretir.
function rival(prev={},e={}){
  if(e.paused)return prev;
  const same=e.id!=null && e.id===prev.id;
  const ticks=e.id!=null && e.inReach && e.ballSpeed<=3 && e.relativeSpeed<=1.5
    && (e.touch || (same && prev.ticks>0)) ? (same?prev.ticks:0)+1:0;
  return {id:e.id,ticks,taken:!!e.deliberate||ticks>=9};
}
function chance(c,b,players,t,control){
  if(!control)return false;
  const p=players.find(p=>p.id===control.id&&p.team===t&&active(p));
  if(!p||box(c,b,t)>c.danger)return false;
  const a=attack(c,p,b,players,null);
  return a.control&&a.forward&&a.lanes>=2;
}
// Kaleci için yasal merkez aralığında, barajın daha az kapattığı tarafı seç.
function keeper(c,F,t,w,r,inset=25,obstacles=[]){
  const s=sign(t),x=s*(c.L-Math.max(inset,r+.5)),bound=c.H-r-.5;
  if(bound<0||s*(x-F.x)<=0)return null;
  const samples=[-.8,-.4,0,.4,.8].map(k=>({x:s*c.L,y:k*c.H}));
  const visible=samples.filter(z=>w.every(a=>segment(a,F,z)>a.r));
  const target=visible.length?visible.reduce((sum,z)=>sum+z.y,0)/visible.length:0;
  const y0=clamp(F.y+(target-F.y)*(x-F.x)/(s*c.L-F.x),-bound,bound);
  for(let i=0;i<=Math.ceil(2*bound);i++)for(const d of i?[i,-i]:[0]){
    const p={x,y:clamp(y0+d,-bound,bound),r};
    if(dist(p,F)>=c.R+r+.5 && [...w,...obstacles].every(o=>(o.a?segment(p,o.a,o.b):dist(o,p))>=o.r+r+.5))return p;
  }
  return null;
}
module.exports.rival=rival;
module.exports.chance=chance;
module.exports.keeper=keeper;
