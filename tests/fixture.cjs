// In-memory Sheets, Apps Script services and disabled external notifications.
const fs=require('fs'),vm=require('vm'),crypto=require('crypto');
function sheet(name,data){return {data,getName:()=>name,getDataRange(){return {getValues:()=>this.data.map(r=>r.slice())};},getMaxColumns:()=>27,getLastRow(){return this.data.length;},appendRow(r){this.data.push(r);},getRange(row,col,height=1,width=1){const self=this;return {getValues:()=>Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>self.data[row-1+i]?.[col-1+j]??'')),getValue:()=>self.data[row-1]?.[col-1]??'',setValue(v){self.data[row-1][col-1]=v;},setValues(v){v.forEach((r,i)=>r.forEach((x,j)=>{self.data[row-1+i][col-1+j]=x;}));}};}};}
function fixture({liveClock=false}={}){
  const headers=['time','name','phone','email','date','slot','count','status',...Array(5).fill(''), '請求ID','內容指紋','回應JSON','通知狀態JSON','日曆事件ID','日曆ID'];
  const bookings=sheet('工作室預約紀錄',[headers]),log=sheet('提交紀錄',[['time','phone','id','digest','response','notifications']]),holidays=sheet('公休日設定',[['date','reason','slots']]),settings=sheet('系統設定',[['key','value'],['buffer_hours','3']]);
  const properties={SHEET_ID:'test',BOOKING_META_COLUMN:'14',ALLOW_UNPROTECTED_TEST_ONLY:'true'};
  let locked=false,flushes=0;
  const context={console,Date,PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties[k]??null})},SpreadsheetApp:{openById:()=>({getSheetByName:n=>[bookings,log,holidays,settings].find(s=>s.getName()===n)}),flush:()=>flushes++},LockService:{getScriptLock:()=>({tryLock:()=>{if(locked)return false;locked=true;return true;},releaseLock:()=>{locked=false;}})},Logger:{log:()=>{}},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>({text})})},Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,text)=>[...crypto.createHash('sha256').update(text).digest()],formatDate:(d,tz,fmt)=>{const p=new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d);return fmt==='HH:mm'?p.slice(11,16):fmt==='yyyy-MM-dd'?p.slice(0,10):p;}}};
  if(!liveClock)context.Date=class extends Date {constructor(...args){super(...(args.length?args:['2026-10-09T00:00:00+08:00']));}static now(){return Date.parse('2026-10-09T00:00:00+08:00');}};
  vm.createContext(context);vm.runInContext(fs.readFileSync('backend/code.js','utf8'),context);const deliver=context.deliverNotifications;context.deliverNotifications=()=>{};
  const now=new context.Date();
  const payload={name:'Test',phone:'0912345678',email:'test@example.com',date:'2026-10-10',slot:'14:00',count:5,requestId:'request_1234567890'};
  return {c:context,bookings,log,holidays,settings,properties,deliver,now,payload,post:p=>JSON.parse(context.doPost({postData:{contents:JSON.stringify(p)}}).text)};
}
module.exports={fixture};
