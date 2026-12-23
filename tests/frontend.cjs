const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),assert=require('assert/strict');
(async()=>{
  const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fs.readFileSync('index.html'));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;let posts=[],mode='ok',botRequired=false,monthCalls=0;
  const fullDates=new Set(['2026-10-13']);
  function slotsFor(date){
    return ['14:00','14:30','15:00','15:30','16:00','16:30','17:00','17:30','18:00','18:30','19:00','19:30'].map(slot=>{
      if(fullDates.has(date)){
        return ['14:00','15:30','17:30'].includes(slot)?{slot,state:'full'}:{slot,state:'blocked',reason:'day_full'};
      }
      if(date==='2026-10-12'){
        if(slot==='17:00'||slot==='18:00')return {slot,state:'blocked',reason:'reserved'};
        return {slot,state:slot==='17:30'?'full':'available'};
      }
      // Legacy responses have no reason field.
      return {slot,state:slot==='14:00'?'full':slot==='17:30'?'blocked':'available'};
    });
  }
  try{
    const launch={headless:true};
    if(process.env.PLAYWRIGHT_EXECUTABLE_PATH)launch.executablePath=process.env.PLAYWRIGHT_EXECUTABLE_PATH;
    else if(process.env.PLAYWRIGHT_CHANNEL)launch.channel=process.env.PLAYWRIGHT_CHANNEL;
    else if(!fs.existsSync(chromium.executablePath())&&fs.existsSync('/usr/bin/chromium'))launch.executablePath='/usr/bin/chromium';
    browser=await chromium.launch(launch);const page=await browser.newPage();
    await page.clock.install({time:new Date('2026-10-09T08:00:00+08:00')});
    await page.route('https://fonts.googleapis.com/**',route=>route.fulfill({contentType:'text/css',body:''}));
    await page.route('https://challenges.cloudflare.com/**',route=>route.fulfill({contentType:'application/javascript',body:"window.turnstile={render:function(s,opts){window.testBotOptions=opts;return 1;},reset:function(){}};"}));
    await page.route('https://script.google.com/**',async route=>{
      const url=new URL(route.request().url()),action=url.searchParams.get('action');let body;
      if(mode==='fail')body={status:'error'};
      else if(route.request().method()==='POST'){
        const post=JSON.parse(route.request().postData());posts.push(post);
        if(mode==='dayConflict'){fullDates.add(post.date);body={status:'error',code:'DAY_FULL'};}
        else body=mode==='deposit'?{status:'warning',message:'deposit_required'}:mode==='conflict'?{status:'error',code:'SLOT_FULL'}:{status:'ok'};
      }
      else if(action==='getMonthAvailability'){
        monthCalls++;const month=url.searchParams.get('month'),days={};
        for(let day=9;day<=31;day++){
          const date=month+'-'+String(day).padStart(2,'0');days[date]=slotsFor(date);
        }
        body={status:'ok',month,days,settings:{buffer_hours:'3',bot_required:botRequired,turnstile_site_key:'test-key',booking_minutes:60,weekday_group_limit:3},holidays:{'2026-10-10':{type:'partial',msg:'暫停開放',slots:['17:30']},'2026-10-15':{type:'closed',msg:'公休'}}};
      }
      else if(action==='getSettings')body={status:'ok',settings:{buffer_hours:'3',bot_required:botRequired,turnstile_site_key:'test-key'}};
      else if(action==='getHolidays')body={status:'ok',holidays:{'2026-10-10':{type:'partial',msg:'暫停開放',slots:['17:30']},'2026-10-15':{type:'closed',msg:'公休'}}};
      else body={status:'ok',date:url.searchParams.get('date'),slots:slotsFor(url.searchParams.get('date'))};
      await route.fulfill({json:body,headers:{'Access-Control-Allow-Origin':'*'}});
    });
    const url='http://127.0.0.1:'+server.address().port;
    async function clickDate(day){
      await page.locator('.cal-cell').filter({hasText:new RegExp('^'+day+'$')}).click();
      await page.locator('button.time-chip').first().waitFor();
    }
    async function select(day=10){await page.goto(url);await page.locator('#calCard').waitFor({state:'visible'});await clickDate(day);}
    async function assertDayFull(){
      assert.equal(await page.locator('button.time-chip:disabled').count(),12);
      assert.equal(await page.locator('#slotNotice').isVisible(),true);
      assert.match(await page.locator('#slotNotice').innerText(),/已滿|額滿|已達上限/);
      assert.equal(await page.locator('#formSection').isVisible(),false);
    }
    async function form(){await page.locator('button[data-slot="16:30"]').click();await page.locator('#fName').fill('<Test>');await page.locator('#fPhone').fill('+886 912345678');await page.locator('#fEmail').fill('test@example.com');await page.locator('#fCount').selectOption('5');await page.locator('#policyCheck').check();}
    await select();assert.equal(await page.locator('button.time-chip').count(),12);assert.equal(await page.locator('button[data-slot="14:00"]').isDisabled(),true);assert.match(await page.locator('button[data-slot="14:00"]').textContent(),/已預約/);assert.match(await page.locator('button[data-slot="17:30"]').textContent(),/不開放/);assert.equal(await page.locator('#specialToast').count(),0);assert.doesNotMatch(await page.locator('body').innerText(),/免預約/);
    await page.locator('.cal-cell.special-closed').filter({hasText:/^15$/}).click();assert.equal(await page.locator('#slotSection').isVisible(),false);assert.equal(await page.locator('#specialToast').count(),0);await page.locator('.cal-cell.weekday').filter({hasText:/^10$/}).click();await page.locator('#timeGrid button').first().waitFor();const requestsBefore=monthCalls,timings=[];for(let i=0;i<5;i++){timings.push(await page.evaluate(async()=>{const start=performance.now();selectDate(new Date(2026,9,10));await Promise.resolve();await Promise.resolve();if(document.querySelectorAll('#timeGrid button').length!==12)throw new Error('Slots not rendered');return performance.now()-start;}));}assert.equal(monthCalls,requestsBefore);console.log('Cached date render ms: '+JSON.stringify(timings));
    await page.clock.fastForward(60001);await page.locator('.cal-cell.weekday').filter({hasText:/^10$/}).click();await page.locator('#timeGrid button').first().waitFor();assert.equal(monthCalls,requestsBefore+1);
    await page.locator('#nextBtn').click();await page.waitForFunction(()=>monthCache['2026-11']);const nextCalls=monthCalls;await page.locator('.cal-cell.weekday').filter({hasText:/^10$/}).click();await page.locator('#timeGrid button').first().waitFor();assert.equal(monthCalls,nextCalls);await page.locator('#prevBtn').click();await page.locator('.cal-cell.weekday').filter({hasText:/^10$/}).click();await page.locator('#timeGrid button').first().waitFor();assert.equal(monthCalls,nextCalls);
    await form();await page.locator('#submitBtn').click();await page.locator('#successOverlay').waitFor({state:'visible'});assert.equal(posts[0].count,5);assert.equal(posts[0].phone,'0912345678');assert.match(posts[0].requestId,/^[A-Za-z0-9_-]{16,80}$/);assert.match(await page.locator('#successDetail').textContent(),/<Test>/);assert.equal(await page.locator('#successDetail Test').count(),0);assert.equal(await page.locator('#fCount option').count(),6);
    const callsBeforeReturn=monthCalls;
    await page.locator('#backBtn').click();
    await page.locator('.cal-cell.day-full').filter({hasText:/^13$/}).waitFor();
    assert.equal(monthCalls,callsBeforeReturn+1);
    mode='deposit';await select();await form();await page.locator('#submitBtn').click();await page.locator('#warningOverlay').waitFor({state:'visible'});assert.match(await page.locator('#warningOverlay').innerText(),/不保留時段/);
    mode='conflict';await select();await form();const callsBeforeConflict=monthCalls;await page.locator('#submitBtn').click();await page.locator('#formSection').waitFor({state:'hidden'});await page.locator('#timeGrid button').first().waitFor();assert.equal(monthCalls,callsBeforeConflict+1);assert.equal(await page.locator('#successOverlay').isVisible(),false);assert.equal(await page.evaluate(()=>selectedSlot),null);
    mode='dayConflict';await select(13);await assertDayFull();await clickDate(12);
    for(const slot of ['17:00','17:30','18:00'])assert.equal(await page.locator('button[data-slot="'+slot+'"]').isDisabled(),true,slot);
    for(const slot of ['16:30','18:30','19:30'])assert.equal(await page.locator('button[data-slot="'+slot+'"]').isEnabled(),true,slot);
    assert.doesNotMatch(await page.locator('#slotSection').innerText(),/已滿|額滿/);
    await form();const callsBeforeDayConflict=monthCalls;
    await page.locator('#submitBtn').click();
    await page.locator('#formSection').waitFor({state:'hidden'});
    await page.locator('#timeGrid button').first().waitFor();
    assert.equal(monthCalls,callsBeforeDayConflict+1);
    assert.equal(await page.evaluate(()=>selectedSlot),null);
    assert.equal(await page.locator('#successOverlay').isVisible(),false);
    await assertDayFull();
    await page.locator('.cal-cell.day-full').filter({hasText:/^12$/}).waitFor();
    mode='ok';botRequired=true;await select();await form();assert.equal(await page.locator('#submitBtn').isDisabled(),true);await page.waitForFunction(()=>window.testBotOptions);await page.evaluate(()=>testBotOptions.callback('fake-local-token'));assert.equal(await page.locator('#submitBtn').isDisabled(),false);await page.evaluate(()=>testBotOptions['expired-callback']());assert.equal(await page.locator('#submitBtn').isDisabled(),true);
    mode='fail';await page.goto(url);await page.waitForFunction(()=>document.getElementById('loadingMsg').textContent.includes('暫時無法'));assert.equal(await page.locator('#calCard').isVisible(),false);
    console.log('Browser assertions passed, including no requests for cached date clicks (mock APIs)');
  }finally{if(browser)await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
