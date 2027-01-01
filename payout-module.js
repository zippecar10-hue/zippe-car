(() => {
'use strict';
const $=id=>document.getElementById(id);
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brDate=d=>new Date(d).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
const monthKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
const monthLabel=d=>d.toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
const settings=()=>window.ZippeFleetModule.getPayoutSettings();
const receipts=()=>window.ZippeFleetModule.getPayoutReceipts();
const drivers=()=>window.ZippeFleetModule.getDrivers();
const currentToken=()=>window.ZippeFleetModule.getActiveDriverToken()||new URLSearchParams(location.search).get('token')||$('driverTokenInput')?.value||'';
const DAY=86400000;
function releaseAt(monthDate,day,time){
 const y=monthDate.getFullYear(),m=monthDate.getMonth(),maxDay=new Date(y,m+1,0).getDate();
 const safeDay=Math.min(Math.max(1,Number(day)||1),maxDay),parts=String(time||'08:00').split(':').map(Number);
 return new Date(y,m,safeDay,parts[0]||0,parts[1]||0,0,0);
}
function manualEligibleAt(monthDate,n){
 const y=monthDate.getFullYear(),m=monthDate.getMonth(),day=n===1?15:new Date(y,m+1,0).getDate();
 return new Date(y,m,day,0,0,0,0);
}
function manualPeriodEligible(period,now=new Date()){
 const match=/^(\d{4})-(\d{2})-P([12])$/.exec(String(period||''));
 if(!match)return false;
 const monthDate=new Date(Number(match[1]),Number(match[2])-1,1);
 return !Number.isNaN(monthDate.getTime())&&now>=manualEligibleAt(monthDate,Number(match[3]));
}
function cycleInfo(monthDate,n,cfg){
 const lastDay=new Date(monthDate.getFullYear(),monthDate.getMonth()+1,0).getDate();
 const start=n===1?1:16,end=n===1?15:lastDay;
 const scheduledDay=n===1?cfg.releaseDay1:lastDay;
 const scheduledTime=n===1?cfg.releaseTime1:'23:59';
 return {period:monthKey(monthDate)+'-P'+n,label:n+'º repasse • '+String(start).padStart(2,'0')+' a '+String(end).padStart(2,'0')+' • '+monthLabel(monthDate),at:releaseAt(monthDate,scheduledDay,scheduledTime),number:n,monthDate:monthDate};
}
function statusFor(receipt,at,cfg,manualReleased=false){
 const now=new Date(),elapsed=Math.max(0,Math.floor((now-at)/DAY)),deadline=Math.max(1,Number(cfg.deadlineDays)||3);
 if(receipt&&receipt.status==='confirmed')return {key:'confirmed',label:'Confirmado',elapsed:elapsed};
 if(manualReleased)return {key:'approved',label:'Aprovado',elapsed:0};
 if(now<at)return {key:'scheduled',label:'Aguardando liberação',elapsed:0};
 if(now.getTime()>at.getTime()+deadline*DAY)return {key:'overdue',label:'Atrasado',elapsed:elapsed};
 return {key:'approved',label:'Aprovado',elapsed:elapsed};
}

const ocrInProgress=new Set();
let ocrWorkerPromise=null,ocrScriptPromise=null,pdfScriptPromise=null;
function loadExternalScript(src,marker){
 if(marker&&document.querySelector('script[data-'+marker+']'))return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');if(marker)script.dataset[marker]='1';
  script.src=src;script.async=true;script.onload=resolve;script.onerror=()=>reject(new Error('Não foi possível carregar o leitor automático de comprovantes.'));
  document.head.appendChild(script);
 });
}
async function getPayoutOcrWorker(){
 if(ocrWorkerPromise)return ocrWorkerPromise;
 ocrWorkerPromise=(async()=>{
  if(!window.Tesseract)await loadExternalScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js','zippeOcr');
  if(!window.Tesseract?.createWorker)throw new Error('Leitor automático indisponível.');
  return window.Tesseract.createWorker('por+eng',1,{
   workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js',
   langPath:'https://tessdata.projectnaptha.com/4.0.0',
   corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5'
  });
 })().catch(error=>{ocrWorkerPromise=null;throw error});
 return ocrWorkerPromise;
}
async function getPayoutPdfJs(){
 if(window.pdfjsLib)return window.pdfjsLib;
 if(!pdfScriptPromise)pdfScriptPromise=loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js','zippePdfJs');
 await pdfScriptPromise;
 if(!window.pdfjsLib)throw new Error('Leitor de PDF indisponível.');
 window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 return window.pdfjsLib;
}
function normalizeOcrText(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
}
function ocrContainsDriverName(text,name){
 const wanted=normalizeOcrText(name),found=normalizeOcrText(text);
 if(!wanted||!found)return false;
 if(found.includes(wanted))return true;
 const tokens=wanted.split(' ').filter(x=>x.length>=3);
 if(tokens.length<2)return false;
 const hits=tokens.filter(token=>found.includes(token)).length;
 return hits/tokens.length>=0.8;
}
async function recognizePayoutReceipt(receipt){
 const worker=await getPayoutOcrWorker();
 let text='',confidence=0;
 if(receipt.mimeType==='application/pdf'){
  const pdfjs=await getPayoutPdfJs(),binary=atob(String(receipt.fileData||'').replace(/\s/g,''));
  const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
  const pdf=await pdfjs.getDocument({data:bytes}).promise;
  const pages=Math.min(pdf.numPages||1,2),parts=[];
  for(let pageNo=1;pageNo<=pages;pageNo++){
   const page=await pdf.getPage(pageNo),viewport=page.getViewport({scale:1.8}),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   await page.render({canvasContext:ctx,viewport}).promise;
   const result=await worker.recognize(canvas);parts.push(result.data.text||'');confidence=Math.max(confidence,Number(result.data.confidence)||0);
  }
  text=parts.join('\n');
 }else{
  const result=await worker.recognize('data:'+(receipt.mimeType||'image/jpeg')+';base64,'+receipt.fileData);
  text=result.data.text||'';confidence=Number(result.data.confidence)||0;
 }
 const nameFound=ocrContainsDriverName(text,receipt.driverName);
 const amountMatch=text.match(/(?:R\$\s*)?([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2}|[0-9]+,[0-9]{2})/i);
 const dateMatch=text.match(/\b\d{2}[/-]\d{2}[/-]\d{4}\b/);
 return {
  ocrStatus:nameFound&&confidence>=45?'recognized':'review',
  ocrNameFound:nameFound,
  ocrConfidence:Math.round(confidence),
  ocrAmount:amountMatch?amountMatch[1]:null,
  ocrDate:dateMatch?dateMatch[0]:null,
  ocrCheckedAt:new Date().toISOString()
 };
}
async function recognizePendingPayoutReceipts(){
 if(!window.ZippeFleetModule||!window.ZippeCloudSync?.ready)return;
 const pending=receipts().filter(r=>r&&r.fileData&&!r.ocrStatus&&!ocrInProgress.has(r.id));
 if(!pending.length)return;
 for(const receipt of pending){
  ocrInProgress.add(receipt.id);
  try{
   const result=await recognizePayoutReceipt(receipt);
   const updated=receipts().map(r=>r.id===receipt.id?{...r,...result}:r);
   await window.ZippeFleetModule.savePayoutSettings({payoutReceipts:updated});
  }catch(error){
   console.warn('Reconhecimento automático do comprovante:',error);
   const updated=receipts().map(r=>r.id===receipt.id?{...r,ocrStatus:'error',ocrError:'Não foi possível ler automaticamente; confira o arquivo.',ocrCheckedAt:new Date().toISOString()}:r);
   try{await window.ZippeFleetModule.savePayoutSettings({payoutReceipts:updated})}catch(saveError){console.error('Não foi possível salvar o resultado da leitura:',saveError)}
  }finally{ocrInProgress.delete(receipt.id)}
 }
 window.renderPayoutAdminArea();
}

function payoutDeadlineNotice(c,receipt,cfg,now){
 if(receipt&&receipt.status==='confirmed')return '';
 const deadlineAt=c.at.getTime()+Math.max(1,Number(cfg.deadlineDays)||3)*DAY;
 if(now<c.at)return '';
 const remaining=deadlineAt-now.getTime();
 const label=remaining<=0?'Prazo de confirmação encerrado':'Faltam '+Math.ceil(remaining/DAY)+' dia(s) para confirmar o pagamento';
 return '<p class="text-[11px] font-bold '+(remaining<=0?'text-rose-700':'text-blue-800')+'" data-payout-deadline="'+deadlineAt+'">'+esc(label)+'</p>';
}
function colorClass(days){
 if(days<=0)return 'bg-blue-100 text-blue-900 border-blue-200';
 if(days===1)return 'bg-blue-300 text-blue-950 border-blue-400';
 if(days===2)return 'bg-blue-600 text-white border-blue-700';
 return 'bg-blue-950 text-white border-blue-950 payout-deep-pulse';
}
function reportData(token,period){
 const d=window.ZippeFleetModule.getDriverByToken(token);
 if(!d)throw new Error('Não foi possível localizar os dados deste motorista.');
 return {driver:d,ev:window.ZippeFleetModule.evaluateDriverCommission(d)};
}
function csvDownload(token,period){
 const x=reportData(token,period),d=x.driver,e=x.ev;
 const rows=[['Sistema de Mobilidade Urbana - Zippê Car'],['Motorista',d.name],['Token',d.token],['Período',period],['Faturamento mês anterior',e.prev],['Faturamento mês atual',e.curr],['Taxa aplicada (%)',e.rate],['Repasse à Zippê Car',e.repasse],['Líquido estimado do motorista',e.curr-e.repasse]];
 const csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download='Zippe-Car-Repasse-'+String(d.name||'motorista').replace(/[^a-z0-9]+/gi,'-')+'-'+period+'.csv';a.click();URL.revokeObjectURL(url);
}
const DEC_2026_P1_REPORT={
 'caique lima':{gross:5238.70,repasse:680.80},
 'henrique cesar gomes de oliveira':{gross:2201.50,repasse:286.08},
 'marcos vinicius lopes pereira':{gross:2060.40,repasse:267.73},
 'camilla tomas felix da silva':{gross:1390.48,repasse:180.68},
 'israel pelegrini rambra':{gross:410.75,repasse:53.32},
 'ruan vagner souza nogueira':{gross:356.77,repasse:46.35},
 'ana julia salatini':{gross:57.01,repasse:7.41},
 'carlos eduardo garcia de oliveira':{gross:0,repasse:0}
};
function normalizePayoutDriverName(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
async function ensureDecember2026P1ReportBase(driver){
 const cfg=settings(),all={...(cfg.payoutBases||{})},byDriver={...(all[driver.id]||{})};
 const report=DEC_2026_P1_REPORT[normalizePayoutDriverName(driver.name)];
 if(!report)return null;
 const key='2026-12';
 if(!byDriver[key]){
  const historicalBase={gross:report.gross,repasse:report.repasse,rate:13,capturedAt:'2026-12-15T23:59:59-03:00',source:'relatorio-original-01-a-15-informado-pelo-administrador'};
  if(window.ZippeCloudSync?.ready){
   byDriver[key]=historicalBase;
   all[driver.id]=byDriver;
   await window.ZippeFleetModule.savePayoutSettings({payoutBases:all});
  }else{
   // No portal público, usa a base histórica somente para gerar o PDF.
   // A gravação permanece restrita à sessão administrativa.
   return historicalBase;
  }
 }
 return (all[driver.id]||{})[key]||null;
}
async function calculateSecondPayoutSnapshot(driver,period){
 const match=/^(\\d{4})-(\\d{2})-P2$/.exec(String(period||''));
 if(!match)throw new Error('Período inválido para salvar o segundo repasse.');
 const year=Number(match[1]),month=Number(match[2]),periodKey=year+'-'+String(month).padStart(2,'0');
 const ev=window.ZippeFleetModule.evaluateDriverCommission(driver);
 const cfg=settings();
 let base=((cfg.payoutBases||{})[driver.id]||{})[periodKey]||null;
 if(year===2026&&month===12&&!base)base=await ensureDecember2026P1ReportBase(driver);
 if(!base)throw new Error('A base do primeiro repasse de '+periodKey+' não foi encontrada para '+driver.name+'.');
 const currentMonthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1);
 const selectedMonthNextStart=new Date(year,month,1);
 const isPreviousMonth=selectedMonthNextStart.getTime()===currentMonthStart.getTime();
 const accumulatedGross=isPreviousMonth?Number(driver.prevGross):Number(ev.curr);
 if(!Number.isFinite(accumulatedGross)||accumulatedGross<0)throw new Error('Faturamento fechado não localizado para '+driver.name+'.');
 const grossPeriod=accumulatedGross-(Number(base.gross)||0);
 if(grossPeriod<0)throw new Error('Faturamento do período inválido para '+driver.name+'.');
 const rate=isPreviousMonth&&Number.isFinite(Number(base.rate))?Number(base.rate):(Number(ev.rate)||0);
 const repassePeriod=Math.round((grossPeriod*rate/100+Number.EPSILON)*100)/100;
 return {period,periodKey,driverId:driver.id,driverName:driver.name,token:driver.token,grossPeriod,rate,repassePeriod,netPeriod:Math.round((grossPeriod-repassePeriod+Number.EPSILON)*100)/100,closedAt:new Date().toISOString(),source:'central-segundo-repasse'};
}
async function pdfDownload(token,period){
 const w=window.open('','_blank');
 if(!w)throw new Error('Permita a abertura de janelas para gerar o PDF.');
 try{
  const x=reportData(token,period),d=x.driver,e=x.ev;
  const match=/^(\d{4})-(\d{2})-P([12])$/.exec(String(period||''));
  if(!match)throw new Error('Período de repasse inválido.');
  const year=Number(match[1]),month=Number(match[2]),number=Number(match[3]);
  const periodKey=year+'-'+String(month).padStart(2,'0');
  const payoutCfg=settings();
  let base=null,grossPeriod=0,repassePeriod=0,rate=Number(e.rate)||0,periodLabel='';
  const savedBases=payoutCfg.payoutBases||{};
  base=(savedBases[d.id]||{})[periodKey]||null;
  if(year===2026&&month===12&&!base){
   base=await ensureDecember2026P1ReportBase(d);
  }
  if(number===1){
   if(!base&&new Date().getFullYear()===year&&new Date().getMonth()+1===month&&new Date().getDate()>15)throw new Error('A base da primeira quinzena não foi registrada no fechamento do dia 15. Não vou gerar um PDF com o faturamento do mês inteiro como se fosse da primeira quinzena.');
   grossPeriod=base?Number(base.gross)||0:Number(e.curr)||0;
   rate=base&&Number.isFinite(Number(base.rate))?Number(base.rate):(Number(e.rate)||0);
   repassePeriod=base&&Number.isFinite(Number(base.repasse))?Number(base.repasse):Math.round((grossPeriod*rate/100+Number.EPSILON)*100)/100;
   periodLabel='1ª quinzena — dias 01 a 15';
  }else{
   const currentMonthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1);
   const selectedMonthNextStart=new Date(year,month,1);
   const isPreviousMonth=selectedMonthNextStart.getTime()===currentMonthStart.getTime();
   if(isPreviousMonth){
    const saved=(payoutCfg.payoutClosures||{})[d.id+'|'+period];
    if(!saved)throw new Error('O fechamento original do segundo repasse não foi salvo pela administração. Não será feito novo cálculo.');
    grossPeriod=Number(saved.grossPeriod);
    rate=Number(saved.rate);
    repassePeriod=Number(saved.repassePeriod);
    periodLabel='2ª quinzena — dia 16 até o último dia do mês';
   }else{
    const savedResult=await calculateSecondPayoutSnapshot(d,period);
    grossPeriod=savedResult.grossPeriod;
    rate=savedResult.rate;
    repassePeriod=savedResult.repassePeriod;
    periodLabel='2ª quinzena — dia 16 até o último dia do mês';
   }
  }
  const savedClosure=number===2?(payoutCfg.payoutClosures||{})[d.id+'|'+period]:null;
  const currentMonthStartForPdf=new Date(new Date().getFullYear(),new Date().getMonth(),1);
  const isPreviousMonthForPdf=new Date(year,month,1).getTime()===currentMonthStartForPdf.getTime();
  const netPeriod=number===2&&isPreviousMonthForPdf?Number(savedClosure.netPeriod):grossPeriod-repassePeriod;
  let html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Relatório de Repasse Zippê Car</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{position:relative;margin:0;padding:18px 22px;font:14px Arial,sans-serif;color:#172554;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}body:before{content:"Zippê Car";position:fixed;z-index:0;top:42%;left:10%;width:80%;text-align:center;font-size:76px;font-weight:900;letter-spacing:2px;color:rgba(0,102,204,.055);transform:rotate(-28deg);pointer-events:none}.page{position:relative;z-index:1}.brand{display:flex;align-items:center;gap:14px;padding:0 0 16px;border-bottom:3px solid #0066CC}.mark{width:56px;height:64px;flex:none}.brand-name{font-size:30px;line-height:1;font-weight:900;color:#002366;letter-spacing:-1px}.brand-name span{color:#0066CC}.tagline{margin-top:5px;color:#002366;font-size:13px;font-weight:600}.doc-title{margin:22px 0 16px;color:#002366;font-size:20px;font-weight:900;letter-spacing:.5px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 18px}.meta div,.metric{border:1px solid #dbeafe;border-radius:10px;padding:12px;background:rgba(240,245,255,.92)}small{display:block;color:#64748b;font-size:10px;text-transform:uppercase;letter-spacing:.6px;margin-bottom:5px}.meta strong{font-size:13px;color:#002366}.section-label{margin:20px 0 8px;color:#0066CC;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase}.metrics{display:grid;grid-template-columns:1fr 1fr;gap:10px}.metric strong{font-size:17px;color:#002366}.metric.featured{background:#002366;border-color:#002366}.metric.featured small,.metric.featured strong{color:#fff}.metric.net{background:#eaf7f1;border-color:#b7e4ce}.metric.net strong{color:#087443}.note{margin-top:24px;padding-top:12px;border-top:1px solid #dbeafe;color:#64748b;font-size:10px;line-height:1.55}.footer{margin-top:20px;text-align:center;color:#64748b;font-size:10px}@media print{body{padding:0}}</style>';
  html+='<div class="page"><header class="brand"><svg class="mark" viewBox="0 0 64 78" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M32 2C15.9837 2 3 14.9837 3 31C3 49.4 26.2 71.1 30.6 75.1C31.39 75.82 32.61 75.82 33.4 75.1C37.8 71.1 61 49.4 61 31C61 14.9837 48.0163 2 32 2Z" fill="#0066CC"/><circle cx="32" cy="30" r="18" fill="#FFFFFF"/><path d="M34.5 18L24.5 31.5H31.8L29.5 42L39.5 28.5H32.2L34.5 18Z" fill="#0066CC"/></svg><div><div class="brand-name">Zippê <span>Car</span></div><div class="tagline">Vai que é rápido</div></div></header>';
  html+='<h1 class="doc-title">RELATÓRIO INDIVIDUAL DE REPASSE</h1><section class="meta"><div><small>Motorista</small><strong>'+esc(d.name)+'</strong></div><div><small>Token</small><strong>'+esc(d.token)+'</strong></div><div><small>Competência</small><strong>'+esc(periodKey)+'</strong></div><div><small>Período</small><strong>'+esc(periodLabel)+'</strong></div></section>';
  html+='<div class="section-label">Resumo financeiro do repasse</div><section class="metrics"><div class="metric"><small>Faturamento deste período</small><strong>'+money(grossPeriod)+'</strong></div><div class="metric"><small>Taxa efetiva do período</small><strong>'+rate+'%</strong></div><div class="metric featured"><small>Repasse à Zippê Car</small><strong>'+money(repassePeriod)+'</strong></div><div class="metric net"><small>Líquido estimado do motorista</small><strong>'+money(netPeriod)+'</strong></div></section>';
  html+='<p class="note">Relatório de consulta. Na primeira quinzena, o PDF utiliza a taxa e o valor de repasse registrados na base de fechamento dos dias 01 a 15, preservando esse período mesmo que a taxa seja atualizada depois. Na segunda quinzena, é descontado do faturamento o valor já registrado até o dia 15 e aplicada a taxa vigente desse período ao faturamento restante. Para salvar, escolha “Salvar como PDF” na janela de impressão.</p><p class="footer">Documento emitido pelo Portal do Motorista Zippê Car • Vai que é rápido</p></div><script>window.onload=function(){window.print()}<\\/script></html>';
  w.document.open();w.document.write(html);w.document.close();
 }catch(error){w.close();throw error}
}
window.copyPayoutPix=async function(){
 const pix='64.600.972/0001-08',status=$('payoutPixCopyStatus');
 try{
  if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(pix);
  else{
   const field=document.createElement('textarea');field.value=pix;field.setAttribute('readonly','');field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();
   const copied=document.execCommand('copy');field.remove();if(!copied)throw new Error('Não foi possível copiar automaticamente.');
  }
  if(status)status.textContent='Chave PIX copiada!';
 }catch(error){
  if(status)status.textContent='Não foi possível copiar. Selecione e copie a chave PIX acima.';
 }
};
let payoutBaseCaptureRunning=false;
async function captureFirstHalfBaseAtRollover(){
 if(payoutBaseCaptureRunning||!window.ZippeFleetModule||!window.ZippeCloudSync?.ready)return;
 const now=new Date();
 if(now.getDate()!==16)return;
 payoutBaseCaptureRunning=true;
 try{
  const key=monthKey(now),cfg=settings(),payoutBases={...(cfg.payoutBases||{})};
  let changed=false;
  drivers().filter(d=>d&&d.active!==false).forEach(d=>{
   payoutBases[d.id]={...(payoutBases[d.id]||{})};
   if(!payoutBases[d.id][key]){
    const ev=window.ZippeFleetModule.evaluateDriverCommission(d);
    payoutBases[d.id][key]={gross:Number(ev.curr)||0,repasse:Number(ev.repasse)||0,rate:Number(ev.rate)||0,capturedAt:now.toISOString(),source:'automatic-central-rollover'};
    changed=true;
   }
  });
  if(changed){
   await window.ZippeFleetModule.savePayoutSettings({payoutBases});
   await window.ZippeFleetModule.refreshPayoutState();
  }
 }catch(error){console.error('Fechamento automático da primeira quinzena:',error)}
 finally{payoutBaseCaptureRunning=false}
}
window.renderPayoutAdminArea=function(){
 const list=$('payoutAdminList'),history=$('payoutConfirmedHistory');if(!list||!window.ZippeFleetModule)return;
 captureFirstHalfBaseAtRollover();
 const cfg=settings(),vals={payoutReleaseDay1:cfg.releaseDay1,payoutReleaseTime1:cfg.releaseTime1,payoutDeadlineDays:cfg.deadlineDays};
 Object.keys(vals).forEach(id=>{const el=$(id);if(el&&document.activeElement!==el)el.value=vals[id]});
 const now=new Date(),calendarInput=$('payoutCalendarMonth'),selectedMonth=calendarInput?.value||monthKey(now),monthParts=/^(\d{4})-(\d{2})$/.exec(selectedMonth),month=monthParts?new Date(Number(monthParts[1]),Number(monthParts[2])-1,1):new Date(now.getFullYear(),now.getMonth(),1),cycles=[cycleInfo(month,1,cfg),cycleInfo(month,2,cfg)],all=receipts(),active=drivers().filter(d=>d&&d.active!==false),rows=[];
 if(calendarInput&&!calendarInput.value)calendarInput.value=monthKey(month);
 active.forEach(d=>cycles.forEach(c=>{
  const r=all.find(x=>x.driverId===d.id&&x.period===c.period),manualKey=d.id+'|'+c.period,manual=!!(cfg.manualReleases&&cfg.manualReleases[manualKey]),preview=!!(cfg.previewReleases&&cfg.previewReleases[manualKey]),st=statusFor(r,c.at,cfg,manual);
  const periodMonth=new Date(Number(c.period.slice(0,4)),Number(c.period.slice(5,7))-1,1),manualDate=manualEligibleAt(periodMonth,c.number);
  let actions=manual?'<span class="text-[10px] font-black text-emerald-700">Liberado manualmente</span> <button type="button" onclick="revokeManualReleasePayout(\''+esc(d.id)+'\',\''+esc(c.period)+'\')" class="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">Revogar liberação</button>':(st.key==='overdue'?'<button type="button" onclick="manualReleasePayout(\''+esc(d.id)+'\',\''+esc(c.period)+'\')" class="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">Liberar bloqueio</button>':(now>=manualDate?'<button type="button" onclick="manualReleasePayout(\''+esc(d.id)+'\',\''+esc(c.period)+'\')" class="rounded-lg bg-[#0066CC] px-2 py-1 text-[10px] font-bold text-white">Liberar agora</button>':'<span class="text-[10px] text-slate-500">Liberação manual a partir de '+brDate(manualDate)+'</span>'));
  if(c.number===2)actions+=' '+(preview?'<span class="text-[10px] font-black text-blue-700">Conferência liberada</span> <button type="button" onclick="revokePayoutPreview(\''+esc(d.id)+'\',\''+esc(c.period)+'\')" class="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-800">Revogar conferência</button>':'<button type="button" onclick="releasePayoutPreview(\''+esc(d.id)+'\',\''+esc(c.period)+'\')" class="rounded-lg bg-blue-700 px-2 py-1 text-[10px] font-bold text-white">Liberar para conferência</button>');
  if(r)actions+=' <button type="button" onclick="openPayoutReceipt(\''+esc(r.id)+'\')" class="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-[#002366]">Ver comprovante</button>'+(r.status!=='confirmed'?' <button type="button" onclick="confirmPayoutReceipt(\''+esc(r.id)+'\')" class="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">Confirmar pagamento</button>':'');
  rows.push('<tr class="border-t border-slate-100"><td class="px-3 py-3"><div class="flex items-center gap-1.5"><b>'+esc(d.name)+'</b>'+(r&&r.ocrStatus==='recognized'?'<span title="Comprovante reconhecido automaticamente. Confira se o depósito caiu na conta." aria-label="Comprovante reconhecido" class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-black text-emerald-700">✓</span>':r&&(r.ocrStatus==='review'||r.ocrStatus==='error')?'<span title="Leitura automática inconclusiva. Conferência necessária." aria-label="Conferência necessária" class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-100 text-[11px] font-black text-amber-700">!</span>':r?'<span title="Comprovante recebido; reconhecimento automático em andamento." aria-label="Reconhecimento em andamento" class="inline-flex h-4 w-4 items-center justify-center rounded-full bg-blue-100 text-[11px] font-black text-blue-700">…</span>':'')+'</div><div class="text-[10px] text-slate-500">'+esc(d.token||'')+'</div></td><td class="px-3 py-3">'+esc(c.label)+'<div class="text-[10px] text-slate-500">Liberação: '+brDate(c.at)+'</div></td><td class="px-3 py-3"><span class="inline-flex rounded-full border px-2 py-1 text-[10px] font-black '+(st.key==='approved'?'bg-emerald-100 text-emerald-800 border-emerald-200 payout-approved-pulse':colorClass(st.elapsed))+'">'+esc(st.label)+'</span></td><td class="px-3 py-3 text-right whitespace-nowrap">'+actions+'</td></tr>');
 }));
 list.className='max-h-[30vh] overflow-y-auto overflow-x-auto';
 const closurePeriod=monthKey(month)+'-P2',closureMap=cfg.payoutClosures||{},savedClosureCount=active.filter(d=>closureMap[d.id+'|'+closurePeriod]).length;
 const closureAction='<div class="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-blue-50 p-3"><div><b class="text-xs text-[#002366]">Fechamento do 2º repasse</b><p class="text-[10px] text-slate-600">'+savedClosureCount+' de '+active.length+' motorista(s) com valores salvos para '+esc(closurePeriod)+'</p></div><button type="button" onclick="saveSecondPayoutClosure(\''+esc(closurePeriod)+'\')" class="rounded-lg bg-[#0066CC] px-3 py-2 text-[11px] font-extrabold text-white">'+(savedClosureCount===active.length&&active.length?'Fechamento já salvo':'Salvar fechamento do 2º repasse')+'</button></div>';
 list.innerHTML=closureAction+(rows.length?'<table class="min-w-full text-left text-xs"><thead class="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th class="px-3 py-2">Motorista</th><th class="px-3 py-2">Repasse programado</th><th class="px-3 py-2">Situação</th><th class="px-3 py-2 text-right">Ações</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>':'<p class="p-4 text-xs text-slate-400">Nenhum motorista ativo cadastrado.</p>');
 const confirmed=all.filter(r=>r.status==='confirmed').sort((a,b)=>String(b.reviewedAt||'').localeCompare(String(a.reviewedAt||'')));
 history.innerHTML=confirmed.length?'<table class="min-w-full text-left text-xs"><thead class="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th class="px-3 py-2">Motorista</th><th class="px-3 py-2">Período</th><th class="px-3 py-2">Confirmado em</th><th class="px-3 py-2">Comprovante</th></tr></thead><tbody>'+confirmed.map(r=>'<tr class="border-t border-slate-100"><td class="px-3 py-2">'+esc(r.driverName)+'</td><td class="px-3 py-2">'+esc(r.period)+'</td><td class="px-3 py-2">'+(r.reviewedAt?brDate(r.reviewedAt):'—')+'</td><td class="px-3 py-2"><button type="button" onclick="openPayoutReceipt(\''+esc(r.id)+'\')" class="text-[#0066CC] font-bold underline">Visualizar</button></td></tr>').join('')+'</tbody></table>':'<p class="p-4 text-xs text-slate-400">Nenhum comprovante confirmado ainda.</p>';
 setTimeout(recognizePendingPayoutReceipts,0);
};
window.saveSecondPayoutClosure=async function(period){
 if(!/^\\d{4}-\\d{2}-P2$/.test(String(period||''))){alert('Selecione o segundo repasse de um mês válido.');return}
 const active=drivers().filter(d=>d&&d.active!==false),cfg=settings(),closures={...(cfg.payoutClosures||{})};
 if(!active.length){alert('Não há motoristas ativos para salvar.');return}
 if(!confirm('Salvar os valores já calculados do segundo repasse de '+period+' para todos os motoristas? Depois desse salvamento, o PDF do mês anterior usará estes valores sem recalcular.'))return;
 try{
  let saved=0,already=0;
  for(const driver of active){
   const key=driver.id+'|'+period;
   if(closures[key]){already++;continue}
   closures[key]=await calculateSecondPayoutSnapshot(driver,period);
   saved++;
  }
  if(saved)await window.ZippeFleetModule.savePayoutSettings({payoutClosures:closures});
  await window.ZippeFleetModule.refreshPayoutState();
  window.renderPayoutAdminArea();
  alert('Fechamento salvo na nuvem. '+saved+' motorista(s) registrado(s) e '+already+' já estavam salvos.');
 }catch(error){alert(error.message||'Não foi possível salvar o fechamento. Nenhum valor foi substituído.')}
};
window.savePayoutSettingsFromAdmin=async function(){
 try{
  const d1=Number($('payoutReleaseDay1').value),days=Number($('payoutDeadlineDays').value),t1=$('payoutReleaseTime1').value;
  if(!Number.isInteger(d1)||d1<1||d1>31)throw new Error('Confira o dia do primeiro repasse.');
  if(!t1||!Number.isInteger(days)||days<1||days>15)throw new Error('Confira o horário do primeiro repasse e configure o prazo entre 1 e 15 dias.');
  await window.ZippeFleetModule.savePayoutSettings({releaseDay1:d1,releaseTime1:t1,deadlineDays:days});
  window.renderPayoutAdminArea();alert('Programação de repasses salva e confirmada na nuvem.');
 }catch(e){alert(e.message||'Não foi possível salvar a programação.')}
};
window.manualReleasePayout=async function(driverId,period){
 if(!confirm('Liberar imediatamente CSV e PDF deste repasse para este motorista?'))return;
 try{
  const cfg=settings(),manualReleases={...(cfg.manualReleases||{}),[driverId+'|'+period]:true};
  await window.ZippeFleetModule.savePayoutSettings({manualReleases});
  await window.ZippeFleetModule.refreshPayoutState();
  window.renderPayoutAdminArea();
  const token=drivers().find(d=>d.id===driverId)?.token;
  if(token&&currentToken()===token)window.renderPayoutDriverArea(token);
  alert('Repasse liberado manualmente para este motorista.');
 }catch(e){alert(e.message||'Não foi possível salvar a liberação manual.')}
};
window.revokeManualReleasePayout=async function(driverId,period){
 if(!confirm('Revogar a liberação manual deste repasse? Se o prazo já venceu, ele voltará a aparecer como atrasado para o motorista.'))return;
 try{
  const cfg=settings(),manualReleases={...(cfg.manualReleases||{})};
  delete manualReleases[driverId+'|'+period];
  await window.ZippeFleetModule.savePayoutSettings({manualReleases});
  await window.ZippeFleetModule.refreshPayoutState();
  window.renderPayoutAdminArea();
  const token=drivers().find(d=>d.id===driverId)?.token;
  if(token&&currentToken()===token)await window.renderPayoutDriverArea(token);
  alert('Liberação manual revogada. O status voltou a seguir o prazo normal do repasse.');
 }catch(e){alert(e.message||'Não foi possível revogar a liberação manual.')}
};
window.releasePayoutPreview=async function(driverId,period){
 if(!/^\d{4}-\d{2}-P2$/.test(String(period||''))){alert('A liberação de conferência está disponível somente para o segundo repasse.');return}
 if(!confirm('Liberar o 2º repasse apenas para você visualizar e gerar o PDF de conferência? Isso não confirma pagamento nem remove bloqueios por atraso.'))return;
 try{
  const cfg=settings(),previewReleases={...(cfg.previewReleases||{}),[driverId+'|'+period]:true};
  await window.ZippeFleetModule.savePayoutSettings({previewReleases});
  await window.ZippeFleetModule.refreshPayoutState();
  window.renderPayoutAdminArea();
  alert('Segundo repasse liberado para conferência. Entre na área do motorista e gere o PDF.');
 }catch(e){alert(e.message||'Não foi possível liberar a conferência.')}
};
window.revokePayoutPreview=async function(driverId,period){
 if(!confirm('Revogar a liberação de conferência deste segundo repasse?'))return;
 try{
  const cfg=settings(),previewReleases={...(cfg.previewReleases||{})};
  delete previewReleases[driverId+'|'+period];
  await window.ZippeFleetModule.savePayoutSettings({previewReleases});
  await window.ZippeFleetModule.refreshPayoutState();
  window.renderPayoutAdminArea();
  const token=drivers().find(d=>d.id===driverId)?.token;
  if(token&&currentToken()===token)await window.renderPayoutDriverArea(token);
  alert('Liberação de conferência revogada.');
 }catch(e){alert(e.message||'Não foi possível revogar a conferência.')}
};
window.openPayoutReceipt=function(id){
 const r=receipts().find(x=>x.id===id);if(!r||!r.fileData){alert('Arquivo do comprovante indisponível. Atualize o painel e tente novamente.');return}
 const w=window.open('','_blank');if(!w){alert('Permita a abertura de janelas para visualizar o comprovante.');return}
 const mime=r.mimeType||'application/octet-stream';
 if(mime==='application/pdf')w.document.write('<iframe title="Comprovante" style="border:0;width:100vw;height:100vh" src="data:'+mime+';base64,'+r.fileData+'"></iframe>');
 else w.document.write('<img alt="Comprovante" style="max-width:100%;height:auto;display:block;margin:auto" src="data:'+mime+';base64,'+r.fileData+'">');
};
window.confirmPayoutReceipt=async function(id){
 if(!confirm('Confirma que este pagamento foi realizado e que o comprovante está correto?'))return;
 try{await window.ZippeCloudSync.confirmDriverPayoutReceipt(id);await window.ZippeFleetModule.refreshPayoutState();window.renderPayoutAdminArea();const receipt=receipts().find(x=>x.id===id),token=drivers().find(d=>d.id===receipt?.driverId)?.token;if(token&&currentToken()===token)await window.renderPayoutDriverArea(token);alert('Pagamento confirmado. O status será atualizado na área do motorista.')}
 catch(e){alert(e.message||'Não foi possível confirmar o pagamento.')}
};
window.renderPayoutDriverArea=async function(token){
 const schedule=$('payoutDriverSchedule'),history=$('payoutDriverHistory');if(!schedule||!window.ZippeFleetModule)return;
 if(window.ZippeCloudSync?.ready){try{await window.ZippeFleetModule.refreshPayoutState()}catch(e){console.warn('Não foi possível atualizar as liberações de repasse:',e)}}
 const cfg=settings(),now=new Date(),month=new Date(now.getFullYear(),now.getMonth(),1),previousMonth=new Date(now.getFullYear(),now.getMonth()-1,1),previousSecond=cycleInfo(previousMonth,2,cfg),deadline=Math.max(1,Number(cfg.deadlineDays)||3),showPreviousSecond=!!(driver&&(cfg.payoutClosures||{})[driver.id+'|'+previousSecond.period])&&now>=previousSecond.at&&now.getTime()<=previousSecond.at.getTime()+deadline*DAY,cycles=[cycleInfo(month,1,cfg),cycleInfo(month,2,cfg),...(showPreviousSecond?[previousSecond]:[])],driver=window.ZippeFleetModule.getDriverByToken(token);
 const list=receipts().filter(r=>driver&&r.driverId===driver.id);
 schedule.innerHTML=cycles.map(c=>{
  const r=list.find(x=>x.period===c.period),manualReleased=!!(cfg.manualReleases&&cfg.manualReleases[driver?.id+'|'+c.period]),previewReleased=c.number===2&&!!(cfg.previewReleases&&cfg.previewReleases[driver?.id+'|'+c.period]),st=statusFor(r,c.at,cfg,manualReleased),released=now>=c.at||manualReleased||previewReleased,shownStatus=previewReleased?'Liberado para conferência':st.label;
  const deadlineNotice=payoutDeadlineNotice(c,r,cfg,now);
  const buttons=released?'<button type="button" onclick="downloadPayoutPdf(\''+esc(token)+'\',\''+esc(c.period)+'\')" class="rounded-lg bg-[#0066CC] px-3 py-2 text-[11px] font-extrabold text-white">'+(previewReleased?'Gerar PDF para conferência':'Gerar PDF')+'</button>':'<span class="text-[11px] font-bold text-slate-500">Liberação em '+brDate(c.at)+'</span>';
  return '<div class="rounded-2xl border border-blue-100 bg-[#F0F5FF] p-3 space-y-2"><div class="flex items-center justify-between gap-2"><b class="text-sm text-[#002366]">'+c.number+'º repasse</b><span class="rounded-full border px-2 py-1 text-[10px] font-black '+(previewReleased?'bg-blue-100 text-blue-800 border-blue-200':st.key==='approved'?'bg-emerald-100 text-emerald-800 border-emerald-200 payout-approved-pulse':colorClass(st.elapsed))+'">'+esc(shownStatus)+'</span></div><p class="text-[11px] text-slate-500">'+esc(monthLabel(c.monthDate||month))+' • '+brDate(c.at)+'</p>'+deadlineNotice+'<div class="flex flex-wrap gap-2">'+buttons+'</div>'+(r?'<p class="text-[11px] font-bold '+(r.status==='confirmed'?'text-emerald-700':'text-amber-700')+'">'+(r.status==='confirmed'?'Pagamento confirmado':'Comprovante enviado • aguardando conferência')+'</p>':'')+'</div>';
 }).join('');
 history.innerHTML=list.length?list.sort((a,b)=>String(b.submittedAt||'').localeCompare(String(a.submittedAt||''))).map(r=>'<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"><div><b class="text-[#002366]">'+esc(r.period)+'</b><p class="text-slate-500">'+(r.submittedAt?brDate(r.submittedAt):'Data não informada')+'</p></div><span class="rounded-full px-2 py-1 font-black '+(r.status==='confirmed'?'bg-emerald-100 text-emerald-800':'bg-amber-100 text-amber-800')+'">'+(r.status==='confirmed'?'Confirmado':'Pendente de confirmação')+'</span></div>').join(''):'<p class="text-xs text-slate-400">Nenhum comprovante enviado.</p>';
};
let payoutDeadlineTicker=null;
function refreshPayoutDeadlineNotices(){
 document.querySelectorAll('[data-payout-deadline]').forEach(node=>{
  const remaining=Number(node.getAttribute('data-payout-deadline'))-Date.now();
  node.textContent=remaining<=0?'Prazo de confirmação encerrado':'Faltam '+Math.ceil(remaining/DAY)+' dia(s) para confirmar o pagamento';
  node.classList.toggle('text-rose-700',remaining<=0);
  node.classList.toggle('text-blue-800',remaining>0);
 });
}
if(!payoutDeadlineTicker)payoutDeadlineTicker=setInterval(refreshPayoutDeadlineNotices,60000);
window.downloadPayoutCsv=(token,period)=>{try{csvDownload(token,period)}catch(e){alert(e.message)}};
window.downloadPayoutPdf=async (token,period)=>{try{await pdfDownload(token,period)}catch(e){alert(e.message)}};
window.submitDriverPayoutProof=async function(){
 const token=currentToken(),input=$('payoutDriverReceiptFile'),status=$('payoutDriverUploadStatus'),file=input&&input.files&&input.files[0];
 if(!token||!file){if(status)status.textContent='Selecione um comprovante antes de enviar.';return}
 if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type)){status.textContent='Formato não permitido. Envie PDF, JPG, PNG ou WEBP.';return}
 if(file.size>260*1024){status.textContent='O arquivo deve ter no máximo 260 KB.';return}
 status.textContent='Enviando comprovante…';
 try{
  const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file)});
  const result=await window.ZippeCloudSync.submitDriverPayoutReceipt(token,file.name,file.type,dataUrl.split(',')[1]||'');
  status.textContent='Comprovante enviado para '+result.period+'. Aguardando confirmação da administração.';input.value='';
  await window.ZippeFleetModule.lookupDriverByToken(token);
 }catch(e){status.textContent=e.message||'Falha ao enviar comprovante.'}
};
const style=document.createElement('style');style.textContent='@keyframes payoutDeepPulse{0%,100%{box-shadow:0 0 0 0 rgba(30,58,138,.18)}50%{box-shadow:0 0 0 5px rgba(30,58,138,.2)}}.payout-deep-pulse{animation:payoutDeepPulse 1.6s ease-in-out infinite}@keyframes payoutApprovedPulse{0%,100%{box-shadow:0 0 0 0 rgba(5,150,105,.18)}50%{box-shadow:0 0 0 5px rgba(5,150,105,.22)}}.payout-approved-pulse{animation:payoutApprovedPulse 1.6s ease-in-out infinite}';document.head.appendChild(style);
window.addEventListener('load',()=>setTimeout(()=>{if(window.ZippeFleetModule?.getDrivers?.().length)window.renderPayoutAdminArea();const t=currentToken();if(t)window.renderPayoutDriverArea(t)},900));
})();