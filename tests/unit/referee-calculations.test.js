'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const h=require('../../src/football/rules/referee-calculations');
const c=h.profile(false,130),l=h.profile(true),A=c.box[0];
const p=(id,team,x,y=0,extra={})=>({id,team,x,y,r:15,vx:0,vy:0,...extra});
const ball=(x,y=0,vx=0,vy=0)=>({x,y,vx,vy,r:8,damping:1});
const F={x:0,y:0},control={id:2,safe:false};
const start=(extra={})=>h.start(c,{F,b:ball(0),team:1,victim:2,control,...extra});
const run=(a,n,e)=>{for(let i=0;i<n;i++)a=h.step(c,a,e);return a};
test('Oda profili ve eksik kale',()=>{
  assert.throws(()=>h.profile(false,0));
  assert.equal(A,980);assert.equal(l.L,1040);
});
test('Kutunun dört sınırı ve baraj bantları',()=>{
  for(const cfg of [c,l])for(const s of [1,-1]){
    const t=s===1?1:2,[a,b,w]=cfg.box;
    for(const x of [a,b])for(const y of [w,-w])assert.equal(h.restart(cfg,{x:x*s,y},t).kind,'PK');
    for(const [i,d] of cfg.bands.entries()){
      assert.equal(h.restart(cfg,{x:(a-d)*s,y:0},t).n,cfg.count[i]);
      assert.equal(h.restart(cfg,{x:(a-d-.01)*s,y:0},t).n,cfg.count[i+1]??0);
    }
  }
});
test('Baraj taraması | dik açı, aralık, sınır, kaleci ve yön',()=>{
  let count=0;
  for(const cfg of [c,l])for(const s of [1,-1]){
    const t=s===1?1:2,def=Array.from({length:7},(_,i)=>p(i,3-t,0,i*30,{keeper:i===0,r:14+i%3}));
    for(let x=cfg.box[0]-cfg.bands[2];x<cfg.L;x+=37)for(let y=-cfg.W;y<=cfg.W;y+=41){
      const f={x:s*x,y},n=h.restart(cfg,f,t).n;if(!n)continue;
      const w=h.wall(cfg,f,t,def);count++;
      assert.equal(w.length,n,JSON.stringify({f,n,w}));
      for(const [i,z] of w.entries()){
        assert.notEqual(z.id,0);assert.ok(Math.hypot(z.x-f.x,z.y-f.y)>=cfg.R+z.r+.49);
        assert.ok(Math.abs(z.x)+z.r<=cfg.L&&Math.abs(z.y)+z.r<=cfg.W);
        if(i){
          const dx=z.x-w[i-1].x,dy=z.y-w[i-1].y;
          assert.ok(Math.abs(dx*(s*cfg.L-f.x)-dy*f.y)<1e-6);
          assert.ok(Math.hypot(dx,dy)>=z.r+w[i-1].r+.99);
        }
      }
    }
  }
  console.log('Taranan baraj konumu',count);
});
test('Eksik oyuncu, kapalı alan',()=>{
 const f={x:A-10,y:0},def=[p(8,2,100),p(9,2,200,0,{sentOff:true})];
 assert.equal(h.wall(c,f,1,def).length,1);
 assert.equal(h.wall(c,f,1,def,[{x:A,y:0,r:1000}]).length,0);
});
test('Açık fırsat ve gerçek kapatma',()=>{
 const a=p(1,1,A-80,0,{vx:1}),b=ball(A-52,0,1);
 assert.ok(h.attack(c,a,b,[a],9).dogso);
 const closed=h.attack(c,a,b,[a,p(5,2,A-32)],9);
 assert.ok(!closed.dogso&&closed.spa);
});
test('Tam çıkış ve iki çizginin ilk kesişimi',()=>{
 assert.equal(h.exit(c,F,{x:c.L+8,y:0},8),null);
 assert.equal(h.exit(c,{x:c.L,y:c.W},{x:c.L+10,y:c.W+12},8).axis,'y');
});
test('Falso içeri kıvrılır, ters falso dışarı kıvrılır',()=>{
 const b={...ball(c.L-600,0,6,2),gy:-.04,spinTicks:120},k=p(2,1,b.x);
 assert.equal(h.shot(c,b,k,[k]).usable,true);
 assert.equal(h.shot(c,{...b,gy:0},k,[k]).usable,false);
 assert.equal(h.shot(c,{...b,spinTicks:2},k,[k]).usable,false);
 assert.equal(h.shot(c,{...b,vy:0,gy:.04},k,[k]).usable,false);
});
test('12 karede çizgiyi geçen top ve baskı eşitliği',()=>{
 assert.equal(h.possession(c,ball(0,c.W-5,0,1),[p(1,1,0,c.W-4)],1),null);
 assert.equal(h.possession(c,ball(0),[p(1,1,20),p(2,2,30)],1),null);
 assert.ok(h.possession(c,ball(0),[p(1,1,20),p(2,2,31)],1));
});
test('Kırmızı, öz kale riski, başlangıçta kontrol yok',()=>{
 for(const e of [{red:true},{ownDanger:true},{control:null},{ownBox:true}])assert.equal(start(e).state,'STOP');
});
test('24 kare, alıcıda 18 kare ve geri dönüşsüz kazanım',()=>{
 const e={b:ball(65),control};
 let a=run(start(),23,e);assert.equal(a.state,'WATCH');
 a=h.step(c,a,e);assert.equal(a.reason,'progress');assert.equal(h.step(c,a,{dead:'out'}),a);
 const b=run(start(),7,{b:ball(0)});
 assert.equal(run(b,17,e).state,'WATCH');assert.equal(run(b,18,e).state,'USED');
});
test('Pas doğrulaması, enine taşıma ve tehlikeli bölgede kayıp',()=>{
 const e={b:ball(20,70),control:{id:3}};
 assert.equal(run(start(),24,e).state,'WATCH');
 assert.equal(run(start(),24,{...e,passReceived:true}).reason,'pass');
 assert.equal(run(start(),24,{...e,b:ball(0,90),passReceived:true}).state,'WATCH');
 const a=start({F:{x:A-200,y:0},b:ball(A-200)});
 assert.equal(run(a,24,{b:ball(A-135,650),control}).state,'WATCH');
 assert.equal(run(a,24,{b:ball(A-135),control,chance:true}).state,'USED');
});
test('Dört saniye ve geriye sürme',()=>{
 const e={b:ball(0),control:{id:2,safe:true}};
 assert.equal(run(start(),239,e).state,'WATCH');assert.equal(run(start(),240,e).reason,'safe');
 assert.equal(run(start(),18,{...e,b:ball(-65)}).reason,'retreat');
});
test('Sekme, rakip kontrolü, duraklama, 45 ve 420 kare',()=>{
 const a=run(start(),44,{b:ball(0)});
 assert.equal(a.state,'WATCH');assert.equal(h.step(c,a,{b:ball(0)}).reason,'no_control');
 assert.equal(run(a,500,{paused:true}),a);
 assert.equal(h.step(c,a,{b:ball(0),control}).lost,0);
 assert.equal(h.step(c,a,{rivalControl:true}).state,'STOP');
 assert.equal(run(start(),420,{b:ball(0),control}).reason,'limit');
});
test('Penaltı koruması ve goller',()=>{
 const pk={x:A,y:0};
 assert.equal(start({F:pk}).state,'STOP');
 const a=start({F:pk,flight:true,eta:55});
 assert.equal(h.step(c,a,{usableShot:true,flight:false}).state,'STOP');
 assert.equal(run(a,90,{flight:true}).state,'STOP');
 assert.equal(h.step(c,a,{goal:1}).state,'USED');assert.equal(h.step(c,a,{goal:2}).state,'STOP');
});
test('İkinci faul, ofsayt, şut ve topun dışarı çıkması',()=>{
 const a=start(),pk={x:A,y:0};
 assert.deepEqual(h.step(c,a,{another:{team:1,F:pk,red:true}}).F,pk);
 assert.equal(h.step(c,a,{another:{team:2,F:pk}}).F,F);
 assert.equal(h.step(c,a,{dead:'offside'}).state,'STOP');
 assert.equal(h.step(c,a,{dead:'out'}).state,'STOP');
 assert.equal(h.step(c,a,{usableShot:true}).state,'USED');
});
test('Rakip dokuz kare kontrol, tek sekme ve bilinçli vuruş',()=>{
 const e={id:3,inReach:true,ballSpeed:2,relativeSpeed:1,touch:true};
 let st=h.rival({},e);assert.equal(st.taken,false);
 assert.equal(h.rival(st,{}).ticks,0);
 for(let i=1;i<9;i++)st=h.rival(st,{...e,touch:false});
 assert.equal(st.taken,true);assert.equal(h.rival({},{deliberate:true}).taken,true);
});
test('Açık fırsat ve kaleci noktası',()=>{
 const b=ball(A-40,10,1),u=p(2,1,A-60,10),f={x:A-60,y:40};
 assert.ok(h.chance(c,b,[u],1,control));assert.equal(h.chance(c,b,[u],1,null),false);
 const w=h.wall(c,f,1,[p(5,2,A+5)]);
 const k=h.keeper(c,f,1,w,15);
 assert.ok(k && k.x===c.L-25 && Math.abs(k.y)<=c.H-15.5);
 assert.equal(h.keeper(c,f,1,w,c.H),null);
});
test('Mavi avantajı, Little ve tehlikeli bölge',()=>{
 const a=h.start(l,{F,team:2,b:ball(0),control,victim:2});
 let m=a;for(let i=0;i<24;i++)m=h.step(l,m,{b:ball(-50),control});
 assert.equal(m.reason,'progress');
 const deep=start({F:{x:A-50,y:0},b:ball(A-50)});
 assert.equal(run(deep,24,{b:ball(A+15),control}).reason,'progress');
});
test('Penaltıda yeni faulle süre uzatılamaz',()=>{
 const pk={x:A+10,y:0},e={team:1,F:pk,b:ball(A+20),flight:true,eta:45};
 assert.equal(start({...e,eta:91}).state,'STOP');
 const a=run(start(e),85,{flight:true});
 assert.equal(h.step(c,a,{another:e}).state,'STOP');
 const z=h.step(c,a,{another:{...e,eta:2}});
 assert.equal(run(z,4,{flight:true}).state,'STOP');
});
test('Şut koridoru, rakibin yetişmesi ve öz kale tehdidi',()=>{
 const b=ball(c.L-300,0,6);
 assert.equal(h.flight(c,b,[],1).flight,true);
 assert.equal(h.flight(c,b,[p(5,2,c.L-25)],1).flight,false);
 assert.equal(h.flight(c,b,[p(3,1,c.L-25)],2,true).flight,true);
});
