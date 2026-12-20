const test=require('node:test');
const assert=require('node:assert/strict');
const {createFullFlowRoom}=require('../fixtures/full-flow-room');
const {createSupabaseFixture}=require('../fixtures/supabase-account-backend');
const {createSharedPremiumService}=require('../../src/services/shared-premium');
const {OWNER_AUTH}=require('../../config/room/test-mode.config');

test('only owner grants persisted Premium in the room; chat benefits apply immediately and days extend',async t=>{
  const backend=createSupabaseFixture();
  const premium=createSharedPremiumService({url:'https://example.supabase.co',key:'sb_secret_test',fetchImpl:backend.fetchImpl});
  const f=createFullFlowRoom({accountRepository:backend.repository,sharedPremium:premium,enableMatchFlow:false});
  t.after(()=>f.close());
  async function enter(id,name,auth) {
    const data=f.config.modifyPlayerDataBefore(id,name,'tr',null,`conn-${id}`,auth);
    f.sandbox.playerJoin(id,data[0][0],'tr',null,`conn-${id}`,auth);await f.settle();
    // Join announcements use a real readiness timer. Let them finish before
    // asserting that a later command's response is private, even under load.
    const deadline=Date.now()+5000;
    while(!f.config.playerSessions.get(id)?.joinReady && Date.now()<deadline) {
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(f.config.playerSessions.get(id)?.joinReady,true);
    await f.settle();
    return f.config.playerSessions.get(id);
  }
  await enter(1,'Owner',OWNER_AUTH);
  const target=await enter(7,'Recipient','vip-grant-recipient');
  await enter(8,'OtherAdmin','vip-grant-other-admin');
  f.room.setPlayerAdmin(8,true);await f.settle();
  f.messages.length=0;
  f.chat(8,'!premiumver 7 30');await f.settle();
  assert.equal(backend.memberships.size,0);assert.equal(target.vip,0);
  assert.ok(f.messages.every(message=>message.id===8));
  f.messages.length=0;
  f.chat(1,'!premiumver 7 30');await f.settle();
  const expiry=await premium.get('vip-grant-recipient');
  assert.ok(expiry>Date.now());assert.equal(target.premiumUntil,expiry);assert.equal(target.vip,1);
  assert.ok(f.messages.every(message=>message.id===1));
  f.chat(7,'Premium now');
  assert.ok(f.messages.some(message=>message.text.includes('Premium ▪ Recipient:')));
  f.chat(1,'!grantpremium 7 1');await f.settle();
  assert.equal(await premium.get('vip-grant-recipient'),expiry,'a choice must not write membership');
  assert.ok(f.messages.some(message=>message.id===1 && message.text.includes('1.') && message.text.includes('2.')));
  f.chat(8,'2');await f.settle();
  assert.equal(await premium.get('vip-grant-recipient'),expiry,'a different admin cannot answer the owner selection');
  assert.equal(f.chat(1,'1'),false);await f.settle();
  assert.equal(await premium.get('vip-grant-recipient'),expiry+86400000);
  assert.equal(target.premiumUntil,expiry+86400000);
  f.messages.length=0;
  f.chat(1,'!premiumver 7 30');await f.settle();
  assert.equal(f.chat(1,'2'),false);await f.settle();
  const reset=await premium.get('vip-grant-recipient');
  assert.ok(Math.abs(reset-Date.now()-30*86400000)<3000);
  assert.equal(target.premiumUntil,reset);
  assert.ok(f.messages.every(message=>message.id===1),'confirmation must stay private');
  assert.deepEqual(f.errors,[]);
});
