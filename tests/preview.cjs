// Local booking preview. Run the actual Apps Script handlers against memory only.
const fs=require('node:fs');
const http=require('node:http');
const {fixture}=require('./fixture.cjs');
const {c,bookings,now}=fixture({liveClock:true});

// Use future days so that today's advance-booking cutoff cannot hide the examples.
const weekdays=[];
let saturday;
for(let i=1;i<=7;i++){
  const date=c.dayString(new Date(now.getTime()+i*86400000));
  const day=new Date(date+'T00:00:00Z').getUTCDay();
  if(day===6)saturday=date;
  else if(day!==0)weekdays.push(date);
}
function seed(date,slots){
  for(const slot of slots)bookings.data.push(['','','','',date,slot,'1 人','確認']);
}
seed(weekdays[0],['17:30']);
seed(weekdays[1],['14:00','15:00','17:30']);
seed(saturday,['14:00','15:00','16:00']);

const sample=`<aside style="padding:12px;text-align:center;font-size:12px;line-height:1.8;background:#fff4d8;color:#664711">
  <strong>測試環境，請使用虛構資料</strong> · 不會成立正式預約或寄送通知<br>
  ${weekdays[0].slice(5)} 已訂 17:30　·　${weekdays[1].slice(5)} 平日額滿　·　${saturday.slice(5)} 週六已有 3 組
</aside>`;

http.createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  res.setHeader('Cache-Control','no-store');
  if(url.pathname==='/' && req.method==='GET'){
    const html=fs.readFileSync('index.html','utf8')
      .replace(/var API_URL='[^']+';/,"var API_URL='/api';")
      .replace('確認通知將寄送至','測試完成，不會寄送通知至')
      .replace('<body>','<body>'+sample);
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy',"connect-src 'self'; form-action 'none'");
    return res.end(html);
  }
  if(url.pathname!=='/api')return res.writeHead(404).end();
  res.setHeader('Content-Type','application/json');
  if(req.method==='GET')return res.end(c.doGet({parameter:Object.fromEntries(url.searchParams)}).text);
  if(req.method!=='POST')return res.writeHead(405).end();
  let contents='';
  req.setEncoding('utf8');
  for await (const chunk of req){
    contents+=chunk;
    if(contents.length>8192)return res.writeHead(413).end();
  }
  res.end(c.doPost({postData:{contents}}).text);
}).listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',function(){
  console.log('Booking preview listening on port '+this.address().port);
});
