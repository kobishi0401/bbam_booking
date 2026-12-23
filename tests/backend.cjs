const assert=require('assert/strict');
const {fixture}=require('./fixture.cjs');
let tests=0;
function check(name,fn){fn();tests++;console.log('PASS '+name);}
function slotStates(f,date){
  const get=parameter=>JSON.parse(f.c.doGet({parameter}).text);
  const daily=get({action:'getAvailability',date});
  const monthly=get({action:'getMonthAvailability',month:date.slice(0,7)});
  assert.equal(daily.status,'ok');
  assert.equal(monthly.status,'ok');
  assert.deepEqual(monthly.days[date],daily.slots);
  return Object.fromEntries(daily.slots.map(({slot,state,reason})=>{
    if(reason==='reserved'||reason==='day_full'){
      assert.equal(state,'blocked');
      return [slot,reason];
    }
    return [slot,state];
  }));
}
function submitGroup(f,date,slot,group,count=5){
  return f.post({...f.payload,date,slot,count,phone:'091234567'+group,requestId:'request_booking_'+group});
}
check('An empty Saturday is open for bookings',()=>{const f=fixture();assert.equal(f.c.availability('2026-10-10',f.bookings.data,{}, {buffer_hours:3},f.now)[0].state,'available');});
check('17:30 reserves both overlapping starts but allows an exact hour on either side',()=>{
  const f=fixture(),date='2026-10-12';
  assert.equal(submitGroup(f,date,'17:30',1).status,'ok');
  const states=slotStates(f,date);
  assert.equal(states['17:30'],'full');
  assert.equal(states['17:00'],'reserved');
  assert.equal(states['18:00'],'reserved');
  assert.equal(states['16:30'],'available');
  assert.equal(states['18:30'],'available');
  assert.equal(submitGroup(f,date,'17:00',2).code,'SLOT_FULL');
  assert.equal(submitGroup(f,date,'18:00',3).code,'SLOT_FULL');
  assert.equal(submitGroup(f,date,'18:30',4).status,'ok');
  assert.equal(submitGroup(f,date,'16:30',5).status,'ok');
  assert.equal(f.bookings.data.length,4);
});
check('Monday through Friday cap groups per day across phones, regardless of group size',()=>{
  for(const date of ['2026-10-12','2026-10-13','2026-10-14','2026-10-15','2026-10-16']){
    const f=fixture();
    for(const [i,slot] of ['14:00','15:00','16:00'].entries()){
      assert.equal(submitGroup(f,date,slot,i,[5,1,2][i]).status,'ok');
    }
    const states=slotStates(f,date);
    assert.equal(states['18:30'],'day_full',date);
    assert.ok(!Object.values(states).includes('available'),date);
    assert.equal(submitGroup(f,date,'18:30',3).code,'DAY_FULL');
    assert.equal(f.bookings.data.length,4);
    assert.equal(slotStates(f,'2026-10-19')['14:00'],'available');
  }
});
check('Earlier groups count all day, including when their start times have passed',()=>{
  const f=fixture(),date='2026-10-09';
  for(const slot of ['14:00','15:00','16:00'])f.bookings.data.push(['','','','',date,slot,1,'確認']);
  const now=new Date(date+'T16:30:00+08:00');
  const slots=f.c.monthAvailability('2026-10',now).days[date];
  assert.equal(slots[0].state,'past');
  assert.equal(slots.at(-1).reason,'day_full');
  f.bookings.data[1][7]='取消';
  assert.equal(f.c.availability(date,f.bookings.data,{}, {buffer_hours:3},now).at(-1).state,'available');
});
check('The API advertises the same limits for settings and monthly availability',()=>{
  const f=fixture();
  const settings=JSON.parse(f.c.doGet({parameter:{action:'getSettings'}}).text).settings;
  assert.equal(settings.booking_minutes,60);
  assert.equal(settings.weekday_group_limit,3);
  assert.deepEqual(settings,JSON.parse(JSON.stringify(f.c.monthAvailability('2026-10',f.now).settings)));
});
check('Saturday accepts a fourth group and still requires an hour between starts',()=>{
  const f=fixture(),date='2026-10-17';
  for(const [i,slot] of ['14:00','15:00','16:00','17:30'].entries()){
    assert.equal(submitGroup(f,date,slot,i).status,'ok');
  }
  const states=slotStates(f,date);
  assert.equal(states['18:00'],'reserved');
  assert.equal(states['18:30'],'available');
  assert.equal(submitGroup(f,date,'18:00',4).code,'SLOT_FULL');
});
check('Sheet date and time cells use Taipei time for overlap and the daily limit',()=>{
  const f=fixture(),date='2026-10-13',day=new Date(date+'T00:00:00+08:00');
  f.bookings.data.push(['','','','',day,new Date(date+'T17:30:00+08:00'),1,'確認']);
  assert.equal(slotStates(f,date)['18:00'],'reserved');
  for(const slot of ['14:00','15:00'])f.bookings.data.push(['','','','',date,slot,1,'確認']);
  assert.equal(slotStates(f,date)['18:30'],'day_full');
});
check('Cancellation frees the group quota and hour, unpaid rows use neither',()=>{
  const f=fixture(),date='2026-10-13';
  for(const slot of ['14:00','15:00','17:30'])f.bookings.data.push(['','','','',date,slot,1,'確認']);
  for(const status of ['待付款','待付保證金','未付款'])f.bookings.data.push(['','','','',date,'17:30',1,status]);
  assert.equal(slotStates(f,date)['18:30'],'day_full');
  f.bookings.data[3][7]='取消';
  const states=slotStates(f,date);
  for(const slot of ['17:00','17:30','18:00'])assert.equal(states[slot],'available');
  assert.equal(submitGroup(f,date,'18:00',1).status,'ok');
});
check('Payment confirmation rechecks a conflicting hour and the weekday quota',()=>{
  const f=fixture(),date='2026-10-14';
  f.bookings.data.push(['','Test',f.payload.phone,f.payload.email,date,'18:00',1,'待付款']);
  assert.equal(submitGroup(f,date,'17:30',1).status,'ok');
  assert.throws(()=>f.c.confirmDepositRow(f.bookings,2),/無空位|時段/);
  assert.equal(f.bookings.data[1][7],'待付款');
  f.bookings.data[1][5]='18:30';
  assert.equal(submitGroup(f,date,'14:00',2).status,'ok');
  assert.equal(submitGroup(f,date,'15:00',3).status,'ok');
  assert.throws(()=>f.c.confirmDepositRow(f.bookings,2),/無空位|額滿|上限/);
  assert.equal(f.bookings.data[1][7],'待付款');
  f.bookings.data[3][7]='取消';
  assert.equal(f.c.confirmDepositRow(f.bookings,2).status,'ok');
  assert.equal(f.bookings.data[1][7],'確認');
});
check('Calendar events reserve one hour in Taipei time',()=>{
  const {c,payload:p}=fixture();
  let event;
  c.CalendarApp={getDefaultCalendar:()=>({
    getId:()=>'test',
    createEvent(title,start,end){event={start,end};return {getId:()=>'test-event'};}
  })};
  c.addEventToCalendar(p.name,p.phone,p.email,p.date,'17:30','1 人');
  assert.equal(event.start.getTime(),Date.parse(p.date+'T17:30:00+08:00'));
  assert.equal(event.end-event.start,60*60*1000);
  c.addEventToCalendar(p.name,p.phone,p.email,p.date,'19:30','1 人');
  assert.equal(event.end.getTime(),Date.parse(p.date+'T20:30:00+08:00'));
});
check('Sunday remains closed',()=>{const f=fixture();assert.equal(f.c.availability('2026-10-11',f.bookings.data,{}, {},f.now)[0].state,'blocked');});
check('One confirmed group blocks slot regardless of count',()=>{const f=fixture();f.bookings.data.push(['','','','','2026-10-10','14:00',500,'確認']);assert.equal(f.c.availability('2026-10-10',f.bookings.data,{}, {},f.now)[0].state,'full');});
for(const status of ['取消','待付款','待付保證金','未付款'])check(status+' does not reserve a slot',()=>{const f=fixture();f.bookings.data.push(['','','','','2026-10-10','14:00',5,status]);assert.equal(f.c.availability('2026-10-10',f.bookings.data,{}, {},f.now)[0].state,'available');});
check('Three-hour buffer applies across midnight',()=>{const f=fixture();assert.equal(f.c.availability('2026-10-10',f.bookings.data,{}, {buffer_hours:16},new Date('2026-10-09T23:00:00+08:00'))[0].state,'past');});
check('A booking may end when a partial closure begins but cannot overlap it',()=>{
  const f=fixture(),date='2026-10-10';
  f.holidays.data.push([date,'公休','17:00-20:00']);
  assert.deepEqual(Array.from(f.c.getHolidays()[date].slots),['16:30','17:00','17:30','18:00','18:30','19:00','19:30']);
  const states=slotStates(f,date);
  assert.equal(states['16:00'],'available');
  assert.equal(states['16:30'],'blocked');
  assert.equal(submitGroup(f,date,'16:30',1).code,'UNAVAILABLE');
  assert.equal(submitGroup(f,date,'16:00',2).status,'ok');
});
check('19:30 normally ends at 20:30 but respects closures after the last start',()=>{
  const f=fixture(),date='2026-10-10';
  assert.equal(submitGroup(f,date,'19:30',1).status,'ok');
  assert.equal(slotStates(f,date)['19:00'],'reserved');
  assert.equal(slotStates(f,date)['18:30'],'available');
  for(const hours of ['20:00','20:00-20:30','19:45-20:30']){
    const g=fixture();
    g.holidays.data.push([date,'公休',hours]);
    assert.equal(slotStates(g,date)['19:30'],'blocked');
    assert.equal(submitGroup(g,date,'19:30',1).code,'UNAVAILABLE');
  }
});
check('Whole-day holiday wins over later partial rows',()=>{const f=fixture();f.holidays.data.push(['2026-10-10','公休',''],['2026-10-10','預約已滿','14:00-15:00']);assert.equal(f.c.getHolidays()['2026-10-10'].type,'closed');});
check('Partial holiday rows merge',()=>{const f=fixture();f.holidays.data.push(['2026-10-10','公休','14:00'],['2026-10-10','公休','15:00']);assert.deepEqual(Array.from(f.c.getHolidays()['2026-10-10'].slots),['14:00','14:30','15:00']);});
check('Frontend numeric count and request ID satisfy validation',()=>{const f=fixture();assert.equal(f.c.validateInput(f.payload).count,5);});
check('Old frontend submission is rejected',()=>{const f=fixture();assert.equal(f.c.validateInput({...f.payload,count:'5 人以上',requestId:undefined}),null);});
check('Two separate submissions cannot book the same slot',()=>{const f=fixture();assert.equal(f.post(f.payload).status,'ok');assert.equal(f.post({...f.payload,phone:'0923456789',requestId:'request_2345678901'}).code,'SLOT_FULL');assert.equal(f.bookings.data.length,2);});
check('Replay with same request ID writes only once',()=>{const f=fixture();assert.equal(f.post(f.payload).status,'ok');assert.equal(f.post(f.payload).status,'ok');assert.equal(f.bookings.data.length,2);});
check('Deposit warning creates no booking and leaves slot available',()=>{const f=fixture();f.bookings.data.push(['','Test','0912345678','','2026-09-01','14:00',1,'爽約']);assert.equal(f.post(f.payload).message,'deposit_required');assert.equal(f.bookings.data.length,2);assert.equal(f.post({...f.payload,phone:'0923456789',requestId:'request_2345678901'}).status,'ok');});
check('Payment confirmation rejects a slot taken in the meantime',()=>{const f=fixture();f.bookings.data.push(['','Test','0912345678','test@example.com','2026-10-10','14:00',5,'待付款'],['','Other','0923456789','other@example.com','2026-10-10','14:00',1,'確認']);assert.throws(()=>f.c.confirmDepositRow(f.bookings,2),/無空位/);assert.equal(f.bookings.data[1][7],'待付款');});
check('Payment confirmation reserves an available slot',()=>{const f=fixture();f.bookings.data.push(['','Test','0912345678','test@example.com','2026-10-10','14:00','5 人以上','待付款']);assert.equal(f.c.confirmDepositRow(f.bookings,2).status,'ok');assert.equal(f.bookings.data[1][7],'確認');assert.equal(f.post({...f.payload,phone:'0923456789',requestId:'request_2345678901'}).code,'SLOT_FULL');});
check('Same request ID with different contents is rejected',()=>{const f=fixture();f.post(f.payload);assert.equal(f.post({...f.payload,name:'Changed'}).code,'REQUEST_REUSED');});
check('Three rejected or accepted attempts trigger phone rate limit',()=>{const f=fixture();for(let i=0;i<3;i++)f.post({...f.payload,requestId:'request_rate_'+i+'12345678'});assert.equal(f.post({...f.payload,requestId:'request_rate_412345678'}).code,'RATE_LIMIT');});
check('Three future bookings reject a fourth at a different slot',()=>{const f=fixture();for(const slot of ['14:00','14:30','15:00'])f.bookings.data.push(['','Test','0912345678','test@example.com','2026-10-10',slot,1,'確認']);assert.equal(f.post({...f.payload,slot:'16:00'}).code,'BOOKING_LIMIT');});
check('Bot protection rejects missing token',()=>{const f=fixture();f.properties.ALLOW_UNPROTECTED_TEST_ONLY='false';f.properties.TURNSTILE_SECRET='fake';f.properties.TURNSTILE_HOSTNAMES='booking.bbam.com.tw';assert.equal(f.post(f.payload).code,'BOT_REJECTED');assert.equal(f.bookings.data.length,1);});
check('Bot verification rejects wrong hostname',()=>{const f=fixture();f.properties.ALLOW_UNPROTECTED_TEST_ONLY='false';f.properties.TURNSTILE_SECRET='fake';f.properties.TURNSTILE_HOSTNAMES='booking.bbam.com.tw';f.c.UrlFetchApp={fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({success:true,action:'booking',hostname:'other.example'})})};assert.equal(f.post({...f.payload,botToken:'fake'}).code,'BOT_REJECTED');});
check('Bot verification rejects wrong action',()=>{const f=fixture();f.properties.ALLOW_UNPROTECTED_TEST_ONLY='false';f.properties.TURNSTILE_SECRET='fake';f.properties.TURNSTILE_HOSTNAMES='booking.bbam.com.tw';f.c.UrlFetchApp={fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({success:true,action:'other',hostname:'booking.bbam.com.tw'})})};assert.equal(f.post({...f.payload,botToken:'fake'}).code,'BOT_REJECTED');});
check('Matching verified token permits a booking',()=>{const f=fixture();f.properties.ALLOW_UNPROTECTED_TEST_ONLY='false';f.properties.TURNSTILE_SECRET='fake';f.properties.TURNSTILE_HOSTNAMES='booking.bbam.com.tw';f.c.UrlFetchApp={fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({success:true,action:'booking',hostname:'booking.bbam.com.tw'})})};assert.equal(f.post({...f.payload,botToken:'fake'}).status,'ok');});
check('LINE event payload never creates a booking or notifications',()=>{const f=fixture();assert.equal(f.post({events:[]}).status,'ok');assert.equal(f.bookings.data.length,1);assert.equal(f.log.data.length,1);});
check('Notification attempts happen once and save calendar identity',()=>{const f=fixture(),calls={calendar:0,line:0,email:0};f.post(f.payload);f.c.addEventToCalendar=()=>{calls.calendar++;return {eventId:'event-test',calendarId:'calendar-test'};};f.c.sendLineMessage=()=>calls.line++;f.c.sendConfirmEmail=()=>calls.email++;const n={sheet:f.bookings,row:2,col:17,booking:true,p:f.payload,badRecords:[]};f.deliver(n);f.deliver(n);assert.deepEqual(calls,{calendar:1,line:1,email:1});assert.equal(f.bookings.data[1][17],'event-test');assert.equal(f.bookings.data[1][18],'calendar-test');});
check('Failed email records failure and does not prevent other notifications',()=>{const f=fixture();f.post(f.payload);f.c.addEventToCalendar=()=>({eventId:'e',calendarId:'c'});f.c.sendLineMessage=()=>{};f.c.sendConfirmEmail=()=>{throw new Error('mail failure');};f.deliver({sheet:f.bookings,row:2,col:17,booking:true,p:f.payload,badRecords:[]});const states=JSON.parse(f.bookings.data[1][16]);assert.equal(states.email,'failed');assert.equal(states.calendar,'sent');assert.equal(states.line,'sent');});
check('Cancellation deletes event and notifies LINE only once',()=>{const f=fixture();f.post(f.payload);f.bookings.data[1][7]='取消';f.bookings.data[1][17]='event-test';f.bookings.data[1][18]='calendar-test';let deleted=0,notified=0;f.c.CalendarApp={getCalendarById:()=>({getEventById:()=>({deleteEvent:()=>deleted++})})};f.c.sendLineCancelNotify=()=>notified++;const range={getSheet:()=>f.bookings,getColumn:()=>8,getNumColumns:()=>1,getRow:()=>2,getNumRows:()=>1};f.c.onSheetEdit({range,source:{}});f.c.onSheetEdit({range,source:{}});assert.equal(deleted,1);assert.equal(notified,1);});
check('Canceled booking does not send new confirmation notifications',()=>{const f=fixture();f.post(f.payload);f.bookings.data[1][7]='取消';let calls=0;f.c.addEventToCalendar=f.c.sendLineMessage=f.c.sendConfirmEmail=()=>calls++;f.deliver({sheet:f.bookings,row:2,col:17,booking:true,p:f.payload,badRecords:[]});assert.equal(calls,0);});
check('Daily reminder excludes canceled, no-show, late, and unpaid rows',()=>{const f=fixture(),today=f.c.dayString(f.now);for(const status of ['確認','取消','爽約','逾時','待付款'])f.bookings.data.push(['','Test','0912345678','test@example.com',today,'14:00',1,status,...Array(11).fill('')]);let calls=0;f.c.sendReminderEmail=()=>calls++;f.c.sendDailyReminders();f.c.sendDailyReminders();assert.equal(calls,1);});
check('Email HTML escapes customer name',()=>{const f=fixture();let sent;f.c.MailApp={sendEmail:(email,subject,plain,options)=>{sent=options;}};f.c.sendConfirmEmail('test@example.com','<script>','2026-10-10','14:00','5 人以上');assert.match(sent.htmlBody,/&lt;script&gt;/);assert.doesNotMatch(sent.htmlBody,/<script>/);});
check('Five-or-more label is preserved in record',()=>{const f=fixture();f.post(f.payload);assert.equal(f.bookings.data[1][6],'5 人以上');});
check('Month query reads E:H once and matches individual date results',()=>{const f=fixture();f.bookings.data.push(['','Test','0912345678','test@example.com','2026-10-10','14:00',5,'確認'],['','Test','0912345678','test@example.com','2026-10-10','15:00',5,'待付款']);let reads=0;const original=f.bookings.getRange;f.bookings.getRange=function(...args){reads++;assert.deepEqual(args,[2,5,2,4]);return original.apply(this,args);};const result=f.c.monthAvailability('2026-10',f.now);assert.equal(reads,1);assert.equal(Object.keys(result.days).length,23);for(const date of Object.keys(result.days)){assert.equal(JSON.stringify(result.days[date]),JSON.stringify(f.c.availability(date,f.bookings.data,{}, {buffer_hours:3},f.now)));}assert.equal(result.days['2026-10-10'][0].state,'full');assert.equal(result.days['2026-10-10'][2].state,'available');assert.equal(JSON.stringify(result).includes('0912345678'),false);});
check('Month query rejects malformed and out-of-window months',()=>{const f=fixture();for(const month of ['2026-9','2026-13','2026-09','2027-01'])assert.throws(()=>f.c.monthAvailability(month,f.now),/INVALID_MONTH/);assert.equal(Object.keys(f.c.monthAvailability('2026-12',f.now).days).length,31);});
check('Month query honors whole and partial holidays',()=>{const f=fixture();f.holidays.data.push(['2026-10-10','公休','17:00-20:00'],['2026-10-12','公休','']);const result=f.c.monthAvailability('2026-10',f.now);assert.equal(result.days['2026-10-10'][6].state,'blocked');assert.equal(result.days['2026-10-12'].every(s=>s.state==='blocked'),true);});
console.log(tests+' backend tests passed');
