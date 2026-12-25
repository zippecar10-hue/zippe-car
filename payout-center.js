/* Zippê Car — Central de Repasse */
(function () {
  'use strict';
  const defaults = {releaseDay1:15,releaseTime1:'08:00',releaseDay2:30,releaseTime2:'08:00',deadlineDays:3,deadlineStart:'release',pixKey:'64.600.972/0001-08',beneficiary:'Zippê Car'};
  const api = () => window.ZippeFleetPayoutAPI;
  const cfg = () => Object.assign({}, defaults, api() && api().getSettings ? api().getSettings() : {});
  const money = v => Number(v || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pad = n => String(n).padStart(2,'0');
  function dateAt(y,m,day,hour) { const d=new Date(y,m,Math.min(+day||1,new Date(y,m+1,0).getDate())); const t=String(hour||'08:00').split(':'); d.setHours(+t[0]||8,+t[1]||0,0,0); return d; }
  function getPeriod(s,now=new Date()) {
    const slots=[];
    [-1,0].forEach(off=>{const d=new Date(now.getFullYear(),now.getMonth()+off,1),y=d.getFullYear(),m=d.getMonth();slots.push({date:dateAt(y,m,s.releaseDay1,s.releaseTime1),half:1,y,m});slots.push({date:dateAt(y,m,s.releaseDay2,s.releaseTime2),half:2,y,m});});
    const eligible=slots.filter(x=>x.date<=now).sort((a,b)=>b.date-a.date),x=eligible[0]||slots.sort((a,b)=>b.date-a.date)[0];
    const startDay=x.half===1?1:16,endDay=x.half===1?15:new Date(x.y,x.m+1,0).getDate(),releaseAt=x.date;
    const countFrom=new Date(releaseAt); if(s.deadlineStart==='next_day'){countFrom.setDate(countFrom.getDate()+1);countFrom.setHours(0,0,0,0);}
    const deadline=new Date(countFrom);deadline.setDate(deadline.getDate()+Math.max(1,+s.deadlineDays||3));
    return {period:x.y+'-'+pad(x.m+1)+'-P'+x.half,releaseAt:releaseAt,released:releaseAt<=now,day:Math.max(0,Math.floor((now-countFrom)/86400000)+1),overdue:now>deadline,label:pad(startDay)+'/'+pad(x.m+1)+'/'+x.y+' a '+pad(endDay)+'/'+pad(x.m+1)+'/'+x.y};
  }
  function getStatus(receipts,p) { const r=(receipts||[]).find(x=>x.period===p.period); if(r&&r.status==='confirmed')return{kind:'paid',label:'Pagamento confirmado',receipt:r};if(r)return{kind:'sent',label:'Comprovante enviado — aguardando conferência',receipt:r};if(!p.released)return{kind:'locked',label:'Aguardando liberação'};if(p.overdue)return{kind:'overdue',label:'Pagamento em atraso'};if(p.day>=3)return{kind:'day3',label:'3º dia — prazo final para pagamento'};return{kind:'pending',label:'Pagamento pendente'}; }
  function notify(msg,type){if(window.showToast)window.showToast(msg,type||'success');else alert(msg);}
  function ensureAdminCard() {
    const host=document.getElementById('adminFleetSubPanel'); if(!host)return null;
    let el=document.getElementById('zippePayoutAdminCard');if(el)return el;
    el=document.createElement('section');el.id='zippePayoutAdminCard';el.className='rounded-2xl border border-blue-100 bg-white p-4 sm:p-5 shadow-sm space-y-4';
    el.innerHTML='<div><h3 class="text-base font-extrabold text-[#002366]">Central de Repasse dos Motoristas</h3><p class="text-xs text-slate-500 mt-1">Configure as liberações e confira os comprovantes. Só a administração confirma o pagamento.</p></div>'+
    '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">'+
    '<label class="text-xs font-bold">1º repasse — dia<input id="zpcDay1" type="number" min="1" max="31" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">Horário 1º repasse<input id="zpcTime1" type="time" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">2º repasse — dia<input id="zpcDay2" type="number" min="1" max="31" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">Horário 2º repasse<input id="zpcTime2" type="time" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">Prazo (dias)<input id="zpcDays" type="number" min="1" max="15" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">Contagem começa<select id="zpcStart" class="mt-1 w-full rounded-lg border p-2"><option value="release">Na liberação</option><option value="next_day">No dia seguinte</option></select></label>'+
    '<label class="text-xs font-bold">PIX / CNPJ<input id="zpcPix" class="mt-1 w-full rounded-lg border p-2"></label>'+
    '<label class="text-xs font-bold">Beneficiário<input id="zpcBeneficiary" class="mt-1 w-full rounded-lg border p-2"></label></div>'+
    '<div class="flex flex-wrap items-center gap-2"><button onclick="ZippePayoutCenter.saveSettings()" class="rounded-xl bg-[#0066CC] px-4 py-2 text-xs font-extrabold text-white">Salvar programação</button><span id="zpcInfo" class="text-xs text-slate-500"></span></div>'+
    '<div class="border-t pt-4"><h4 class="text-sm font-extrabold text-[#002366]">Controle dos pagamentos</h4><p class="text-[11px] text-slate-500">Abra o comprovante e confirme somente após conferir o recebimento.</p><button onclick="ZippePayoutCenter.refreshAdmin()" class="mt-2 rounded-lg border px-3 py-2 text-[11px] font-bold">Atualizar lista</button><div id="zpcAdminList" class="mt-3 overflow-x-auto rounded-xl border"></div><h4 class="mt-4 text-sm font-extrabold text-[#002366]">Histórico de comprovantes</h4><div id="zpcReceiptHistory" class="mt-2 overflow-x-auto rounded-xl border"></div></div>';
    const history=document.getElementById('fleetCsvImportHistory');if(history&&history.parentElement)host.insertBefore(el,history.parentElement);else host.insertBefore(el,host.children[1]||null);
    return el;
  }
  function renderAdmin() {
    const a=api();if(!a||!a.isAdminReady||!a.isAdminReady())return;
    ensureAdminCard();const s=cfg(),values={zpcDay1:s.releaseDay1,zpcTime1:s.releaseTime1,zpcDay2:s.releaseDay2,zpcTime2:s.releaseTime2,zpcDays:s.deadlineDays,zpcStart:s.deadlineStart,zpcPix:s.pixKey,zpcBeneficiary:s.beneficiary};
    Object.keys(values).forEach(id=>{const e=document.getElementById(id);if(e&&document.activeElement!==e)e.value=values[id];});
    const p=getPeriod(s),drivers=a.getDrivers?a.getDrivers():[],receipts=a.getReceipts?a.getReceipts():[],list=document.getElementById('zpcAdminList');
    if(!list)return;if(!drivers.length){list.innerHTML='<p class="p-4 text-xs text-slate-500">Nenhum motorista cadastrado.</p>';return;}
    list.innerHTML='<table class="w-full min-w-[720px] text-left text-xs"><thead class="bg-slate-50"><tr><th class="p-3">Motorista</th><th class="p-3">Período</th><th class="p-3">Repasse mensal</th><th class="p-3">Situação</th><th class="p-3">Ações</th></tr></thead><tbody>'+
    drivers.map(d=>{const f=a.getDriverFinancials(d)||{},st=getStatus(receipts.filter(r=>r.driverId===d.id),p),r=st.receipt,b=st.kind==='paid'?'bg-emerald-100 text-emerald-800':st.kind==='sent'?'bg-blue-100 text-blue-800':st.kind==='overdue'?'bg-rose-200 text-rose-900':st.kind==='day3'?'bg-rose-100 text-rose-900 animate-pulse':st.kind==='locked'?'bg-slate-100 text-slate-600':'bg-amber-100 text-amber-800';
    const actions=r?'<button onclick="ZippePayoutCenter.viewReceipt(\''+esc(r.id)+'\')" class="rounded-lg border bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700">Ver comprovante</button> '+(r.status==='confirmed'?'':'<button onclick="ZippePayoutCenter.confirmReceipt(\''+esc(r.id)+'\')" class="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">Confirmar pagamento</button>'):'—';
    return '<tr class="border-t"><td class="p-3 font-bold">'+esc(d.name)+'</td><td class="p-3">'+p.label+'</td><td class="p-3 font-extrabold">'+money(f.repasse)+'</td><td class="p-3"><span class="rounded-full px-2 py-1 text-[10px] font-bold '+b+'">'+esc(st.label)+'</span></td><td class="p-3 whitespace-nowrap">'+actions+'</td></tr>';
    }).join('')+'</tbody></table>';
    const info=document.getElementById('zpcInfo');if(info)info.textContent='Período: '+p.label+' • Liberação: '+p.releaseAt.toLocaleString('pt-BR');
    const historyBox=document.getElementById('zpcReceiptHistory');
    if(historyBox){
      const historyRows=receipts.slice().sort((x,y)=>new Date(y.submittedAt||0)-new Date(x.submittedAt||0)).map(r=>{
        const when=r.submittedAt?new Date(r.submittedAt).toLocaleString('pt-BR'):'—';
        const paid=r.status==='confirmed';
        const actions='<button onclick="ZippePayoutCenter.viewReceipt(&quot;'+esc(r.id)+'&quot;)" class="rounded-lg border bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700">Abrir</button> '+(paid?'':'<button onclick="ZippePayoutCenter.confirmReceipt(&quot;'+esc(r.id)+'&quot;)" class="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">Confirmar</button>');
        return '<tr class="border-t"><td class="p-2">'+esc(r.driverName||'Motorista')+'</td><td class="p-2">'+esc(r.period||'—')+'</td><td class="p-2">'+esc(r.fileName||'Comprovante')+'</td><td class="p-2">'+when+'</td><td class="p-2 font-bold '+(paid?'text-emerald-700':'text-amber-700')+'">'+(paid?'Confirmado':'Pendente de conferência')+'</td><td class="p-2 whitespace-nowrap">'+actions+'</td></tr>';
      }).join('');
      historyBox.innerHTML=historyRows?'<table class="w-full min-w-[780px] text-left text-xs"><thead class="bg-slate-50"><tr><th class="p-2">Motorista</th><th class="p-2">Período</th><th class="p-2">Arquivo</th><th class="p-2">Enviado em</th><th class="p-2">Situação</th><th class="p-2">Ações</th></tr></thead><tbody>'+historyRows+'</tbody></table>':'<p class="p-3 text-xs text-slate-500">Nenhum comprovante recebido até agora.</p>';
    }
  }
  async function refreshAdmin() {
    const a=api();if(!a||!a.isAdminReady||!a.isAdminReady())return;
    try{await a.refreshReceipts();renderAdmin();}catch(e){notify(e.message||'Não foi possível atualizar os comprovantes.','error');}
  }
  async function saveSettings() {
    const a=api(),s={releaseDay1:Math.max(1,Math.min(31,+document.getElementById('zpcDay1').value||15)),releaseTime1:document.getElementById('zpcTime1').value||'08:00',releaseDay2:Math.max(1,Math.min(31,+document.getElementById('zpcDay2').value||30)),releaseTime2:document.getElementById('zpcTime2').value||'08:00',deadlineDays:Math.max(1,Math.min(15,+document.getElementById('zpcDays').value||3)),deadlineStart:document.getElementById('zpcStart').value==='next_day'?'next_day':'release',pixKey:document.getElementById('zpcPix').value.trim(),beneficiary:document.getElementById('zpcBeneficiary').value.trim()};
    if(s.releaseDay2<=s.releaseDay1){notify('O 2º repasse precisa ocorrer depois do 1º.','error');return;}
    try{await a.saveSettings(s);notify('Programação de repasse salva.');renderAdmin();}catch(e){notify(e.message||'Falha ao salvar.','error');}
  }
  function ensureDriverCard() {
    const root=document.getElementById('driverResultCard');if(!root)return null;let el=document.getElementById('zpcDriverCard');if(el)return el;
    el=document.createElement('section');el.id='zpcDriverCard';el.className='rounded-2xl border border-blue-100 bg-white p-4 shadow-sm space-y-3';
    el.innerHTML='<div class="flex flex-wrap justify-between gap-2"><div><h3 class="font-extrabold text-[#002366]">Meu Repasse à Zippê Car</h3><p id="zpcPeriod" class="text-xs text-slate-500"></p></div><span id="zpcBadge" class="rounded-full px-3 py-1 text-xs font-bold"></span></div><div id="zpcAlert" class="rounded-xl p-3 text-xs font-bold"></div><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><div class="rounded-xl bg-blue-50 p-3"><p class="text-[10px] font-bold uppercase">Repasse calculado no painel</p><p id="zpcAmount" class="text-xl font-black text-[#002366]"></p></div><div class="rounded-xl bg-slate-50 p-3"><p class="text-[10px] font-bold uppercase">PIX / CNPJ</p><p id="zpcPixPublic" class="font-extrabold text-[#002366]"></p><p id="zpcBeneficiaryPublic" class="text-xs text-slate-500"></p></div></div><div class="flex flex-wrap gap-2"><button id="zpcDownload" onclick="ZippePayoutCenter.downloadPdf()" class="rounded-xl bg-[#0066CC] px-4 py-2.5 text-xs font-bold text-white">Gerar PDF do repasse</button><label id="zpcProofLabel" class="cursor-pointer rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700">Enviar comprovante<input id="zpcProofInput" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" class="hidden" onchange="ZippePayoutCenter.uploadProof(this.files[0])"></label></div><p class="text-[10px] text-slate-500">PDF, JPG, PNG ou WEBP até 260 KB. Enviar o comprovante não confirma o pagamento.</p><p id="zpcReceiptStatus" class="text-xs font-bold text-slate-600"></p>';
    const before=document.getElementById('drvProgressSection');if(before&&before.parentElement===root)root.insertBefore(el,before);else root.appendChild(el);return el;
  }
  function renderDriver() {
    const a=api(),token=a&&a.getActiveToken?a.getActiveToken():null,snap=a&&a.getDriverPayoutSnapshot?a.getDriverPayoutSnapshot(token):null;if(!snap||!snap.driver)return;
    ensureDriverCard();const s=Object.assign({},defaults,snap.settings||{}),p=getPeriod(s),st=getStatus(snap.receipts||[],p),f=snap.financials||{};
    const set=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
    set('zpcPeriod','Período: '+p.label+' • Liberação: '+p.releaseAt.toLocaleString('pt-BR'));set('zpcAmount',money(f.repasse));set('zpcPixPublic',s.pixKey||'Consulte a administração');set('zpcBeneficiaryPublic',s.beneficiary||'Zippê Car');
    const badge=document.getElementById('zpcBadge');if(badge){badge.textContent=st.label;badge.className='rounded-full px-3 py-1 text-xs font-bold '+(st.kind==='paid'?'bg-emerald-100 text-emerald-800':st.kind==='sent'?'bg-blue-100 text-blue-800':st.kind==='overdue'?'bg-rose-200 text-rose-900':st.kind==='locked'?'bg-slate-100 text-slate-600':'bg-amber-100 text-amber-800');}
    const alert=document.getElementById('zpcAlert');if(alert){alert.className='rounded-xl p-3 text-xs font-bold';if(st.kind==='paid'){alert.classList.add('bg-emerald-50','text-emerald-800');alert.textContent='Pagamento conferido e confirmado pela Zippê Car.';}else if(st.kind==='sent'){alert.classList.add('bg-blue-50','text-blue-800');alert.textContent='Comprovante recebido. Aguardando conferência; pagamento ainda não confirmado.';}else if(st.kind==='locked'){alert.classList.add('bg-slate-100','text-slate-700');alert.textContent='Relatório será liberado em '+p.releaseAt.toLocaleString('pt-BR')+'.';}else{const day=Math.min(3,Math.max(1,p.day));alert.classList.add(day===1?'bg-rose-50':day===2?'bg-rose-200':'bg-rose-800',day===3?'text-white':'text-rose-900');if(day===3)alert.classList.add('animate-pulse');alert.textContent=st.kind==='overdue'?'ATENÇÃO: prazo de pagamento encerrado.':'Atenção: pagamento pendente — '+day+'º dia do prazo.';}}
    const dl=document.getElementById('zpcDownload'),proof=document.getElementById('zpcProofLabel');if(dl){dl.disabled=!p.released;dl.classList.toggle('opacity-40',!p.released);}if(proof){const block=!p.released||st.kind==='paid'||st.kind==='sent';proof.classList.toggle('opacity-40',block);proof.classList.toggle('pointer-events-none',block);}
    set('zpcReceiptStatus',st.receipt?'Comprovante: '+(st.receipt.fileName||'arquivo enviado')+' • '+(st.receipt.status==='confirmed'?'Confirmado':'Aguardando conferência'):'Nenhum comprovante enviado neste período.');
  }
  function downloadPdf() {
    const a=api(),token=a&&a.getActiveToken?a.getActiveToken():null,snap=a&&a.getDriverPayoutSnapshot?a.getDriverPayoutSnapshot(token):null;if(!snap||!snap.driver)return;
    const s=Object.assign({},defaults,snap.settings||{}),p=getPeriod(s);if(!p.released){notify('Relatório ainda não liberado.','error');return;}const f=snap.financials||{};
    const html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Relatório Zippê Car</title><style>body{font-family:Arial;padding:32px;color:#123}h1{color:#002366}.row{display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding:12px 0}.total{font-size:20px;color:#06c;font-weight:bold}</style><h1>🚗 Zippê Car – Relatório de Repasse</h1><p><b>Motorista:</b> '+esc(snap.driver.name)+'</p><p><b>Período:</b> '+esc(p.label)+'</p><h3>RESUMO FINANCEIRO</h3><div class="row"><span>Faturamento registrado</span><b>'+money(f.curr)+'</b></div><div class="row"><span>Taxa da plataforma</span><b>'+Number(f.rate||0)+'%</b></div><div class="row total"><span>REPASSE À ZIPPÊ CAR</span><span>'+money(f.repasse)+'</span></div><h3>DADOS PARA PAGAMENTO</h3><div class="row"><span>PIX / CNPJ</span><b>'+esc(s.pixKey)+'</b></div><div class="row"><span>Beneficiário</span><b>'+esc(s.beneficiary)+'</b></div><p>Prazo: '+(+s.deadlineDays||3)+' dias a partir de '+(s.deadlineStart==='next_day'?'o dia seguinte à liberação':'a liberação do relatório')+'. O pagamento só será confirmado após conferência da Zippê Car.</p><p><b>Observação:</b> o valor exibido é calculado sobre o faturamento acumulado do mês pelas regras atuais do painel. A base atual ainda não separa o faturamento em valores independentes para cada quinzena.</p><button onclick="window.print()">Imprimir / Salvar como PDF</button></html>';
    const w=window.open('','_blank');if(!w){notify('Permita pop-ups para gerar o PDF.','error');return;}w.document.open();w.document.write(html);w.document.close();w.focus();setTimeout(()=>w.print(),300);
  }
  async function uploadProof(file) {
    if(!file)return;
    if(['application/pdf','image/jpeg','image/png','image/webp'].indexOf(file.type)<0){notify('Formato não permitido.','error');return;}
    const a=api(),token=a&&a.getActiveToken?a.getActiveToken():null;
    try{
      let uploadFile=file,uploadName=file.name,uploadType=file.type;
      if(file.type.indexOf('image/')===0 && file.size>260*1024){
        if(typeof window.createImageBitmap!=='function')throw new Error('A imagem é grande. Reduza o tamanho para até 260 KB e tente novamente.');
        const bitmap=await window.createImageBitmap(file),canvas=document.createElement('canvas');
        const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
        let compressed=null;
        for(const quality of [0.82,0.72,0.62,0.52,0.42]){
          compressed=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
          if(compressed&&compressed.size<=260*1024)break;
        }
        if(!compressed||compressed.size>260*1024)throw new Error('Não foi possível reduzir a imagem para o limite de 260 KB.');
        uploadFile=compressed;uploadType='image/jpeg';uploadName=file.name.replace(/\.[^.]+$/,'')+'.jpg';
      }
      if(uploadFile.size>260*1024)throw new Error('PDF acima de 260 KB. Comprima o arquivo PDF e envie novamente.');
      const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result||'').split(',')[1]||'');r.onerror=()=>no(new Error('Não foi possível ler o arquivo.'));r.readAsDataURL(uploadFile);});
      await a.submitReceipt(token,uploadName,uploadType,data);notify('Comprovante enviado. Aguarde a conferência.');
      if(a.refreshPublicDriver)await a.refreshPublicDriver(token);renderDriver();
    }catch(e){notify(e.message||'Falha ao enviar comprovante.','error');}
    finally{const i=document.getElementById('zpcProofInput');if(i)i.value='';}
  }
  async function viewReceipt(id) {
    try{
      const r=await api().getReceiptFile(id);
      if(!r||!r.fileData){notify('Comprovante não encontrado.','error');return;}
      const bytes=Uint8Array.from(atob(r.fileData),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:r.mimeType||'application/octet-stream'}));
      const w=window.open(url,'_blank');
      if(!w)notify('Permita pop-ups para abrir o comprovante.','error');
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){notify(e.message||'Não foi possível abrir o comprovante.','error');}
  }
  async function confirmReceipt(id) { if(!confirm('Confirma que recebeu o pagamento deste motorista?'))return;try{await api().confirmReceipt(id);notify('Pagamento confirmado.');renderAdmin();}catch(e){notify(e.message||'Não foi possível confirmar.','error');} }
  window.ZippePayoutCenter={renderAdmin:renderAdmin,refreshAdmin:refreshAdmin,renderDriver:renderDriver,saveSettings:saveSettings,downloadPdf:downloadPdf,uploadProof:uploadProof,viewReceipt:viewReceipt,confirmReceipt:confirmReceipt,getPeriod:getPeriod};
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(()=>{if(new URLSearchParams(location.search).has('token'))renderDriver();else renderAdmin();},900);setInterval(()=>{if(!new URLSearchParams(location.search).has('token')&&document.visibilityState!=='hidden'&&api()?.isAdminReady?.())refreshAdmin();},60000);});
})();