/* Zippê Car — Handlers de interface. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 6. EXPOSIÇÃO GLOBAL CONTROLADA DOS HANDLERS INLINE DO HTML
    // =====================================================================
    const {
      debouncedRenderPdfPreview,
      loadSampleReport,
      clearPdfTextarea,
      processParsedReport,
      handleDragOver,
      handleDragLeave,
      handleFileDrop,
      handlePdfFileSelect,
      selectTierTab,
      updateTierThresholds,
      handleManualDriverSubmit,
      updateDriverGrossInline,
      toggleAllTokensVisibility,
      toggleSingleTokenVisibility,
      regenerateDriverToken,
      copyDriverToken,
      updateOfficialPortalUrl,
      copyDriverPublicLink,
      exportFleetSummaryCsv,
      confirmRemoveDriver,
      openRolloverConfirmModal,
      openResetConfirmModal,
      debouncedRenderAdminTable,
      logoutDriverSession,
      copyDriverStatementSummary,
      handleDriverLogin,
      lookupDriverByToken
    } = ZippeFleetModule;

    const {
      toggleNewCampaignDriverSelector,
      toggleCampaignDriverAssignment,
      previewDriverCampaignBudget,
      applySafeDriverCampaignReward,
      handleAddBonusCampaign,
      updateBonusCampaignField,
      removeBonusCampaign,
      updateDriverBonusField,
      openResetBonusModal,
      exportBonusSummaryCsv,
      closeBonusMonth,
      renderBonusHistory,
      exportBonusHistoryCsv,
      requestDriverBonusPayout,
      updateDriverBonusPayoutRequest,
      closeDriverBonusPayoutPixModal,
      submitDriverBonusPayout
    } = ZippeDriverBonusModule;

    const {
      selectAnnualYear,
      selectAnnualMonth,
      promptAddNewAnnualYear,
      closeAddYearModal,
      handleConfirmAddYear,
      handleAnnualCsvFileSelect,
      importAnnualReportFromTextarea,
      recalculatePeakHoursFromHistory,
      handleManualAnnualMonthSubmit,
      updateAnnualMonthInline,
      deleteAnnualMonthRow,
      openResetAnnualYearModal,
      restoreDefaultAnnualData,
      exportAnnualCsv,
      updateDemandSlotField,
      addNewDemandSlot,
      removeDemandSlot,
      setAnnualChartMetricMode,
      selectAnnualChartMonth,
      selectAnnualDailyBar,
      updateAnnualSingleDayInline,
      updatePartnerFinanceSetting,
      addPartnerCompanyCost,
      removePartnerCompanyCost,
      updatePartnerShare,
      printPartnerFinancialReport
    } = ZippeAnnualAnalyticsModule;

    const {
      switchPassengerBaseSubTab,
      debouncedRenderPassengerClientsPreview,
      handlePassengerClientsFileSelect,
      clearPassengerClientsTextarea,
      processPassengerClientsImport,
      resolveHomonymRideRow,
      debouncedRenderPassengerRidesPreview,
      handlePassengerRidesFileSelect,
      clearPassengerRidesTextarea,
      autoRegisterUnregisteredPassengersFromReport,
      processPassengerRidesReport,
      updatePassengerProgramRules,
      addPassengerValueTier,
      updatePassengerTierRow,
      removePassengerValueTier,
      handlePreviewSmartRewardCost,
      handleAddPassengerReward,
      autoCalibrateAllRewardsToSafeMargin,
      updatePassengerRewardDates,
      removePassengerReward,
      removeRegisteredPassenger,
      clearPassengerSimulationHistory,
      copyPassengerPortalLink,
      exportPassengerLoyaltyCsv,
      clearPassengerRegisterError,
      handlePassengerRegister,
      handlePassengerLogin,
      logoutPassengerSession,
      redeemPassengerReward,
      approvePassengerRedemption,
      rejectPassengerRedemption,
      clearDriverRideHistory
    } = ZippePassengerLoyaltyModule;

    window.requestDriverBonusPayout = requestDriverBonusPayout;
    window.closeDriverBonusPayoutPixModal = closeDriverBonusPayoutPixModal;
    window.submitDriverBonusPayout = submitDriverBonusPayout;
    window.updateDriverBonusPayoutRequest = updateDriverBonusPayoutRequest;

    let zippeAdsDraft={type:'youtube',youtubeUrl:'',imageData:'',imageUrl:'',imageFile:null};
    let zippeAdsSchedule=[];
    let zippeAdsEditingIndex=-1;
    let zippeAdsSoundEnabled=false;
    let zippeAdsCurrentId=null;
    function zippeAdsEscape(v){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
    function zippeAdsSetType(type){zippeAdsDraft.type=type==='image'?'image':'youtube';const y=getElementSafe('zippeAdsYoutubeFields'),i=getElementSafe('zippeAdsImageFields');if(y)y.classList.toggle('hidden',zippeAdsDraft.type!=='youtube');if(i)i.classList.toggle('hidden',zippeAdsDraft.type!=='image');const s=getElementSafe('zippeAdsNewType');if(s)s.value=zippeAdsDraft.type;zippeAdsRenderPreview();}
    function zippeAdsLoadImage(event){const file=event?.target?.files?.[0];if(!file)return;if(!file.type.startsWith('image/')){alert('Selecione um arquivo de imagem.');event.target.value='';return;}if(file.size>4*1024*1024){alert('Escolha uma imagem de até 4 MB.');event.target.value='';return;}const reader=new FileReader();reader.onload=()=>{zippeAdsDraft.imageData=String(reader.result||'');zippeAdsDraft.imageFile=file;zippeAdsDraft.imageUrl='';zippeAdsRenderPreview();};reader.readAsDataURL(file);}
    function zippeAdsYouTubeEmbed(url,autoplay=false,sound=false){try{const u=new URL(url);let id='';if(u.hostname.includes('youtu.be'))id=u.pathname.slice(1);else if(u.hostname.includes('youtube.com'))id=u.searchParams.get('v')||(u.pathname.includes('/embed/')?u.pathname.split('/embed/')[1]:'');if(!/^[A-Za-z0-9_-]{6,}$/.test(id))return '';const p=new URLSearchParams({playsinline:'1',rel:'0',autoplay:autoplay?'1':'0',mute:sound?'0':'1',controls:'1'});return 'https://www.youtube-nocookie.com/embed/'+id+'?'+p.toString();}catch(_){return '';}}
    function zippeAdsRenderPreview(){const p=getElementSafe('zippeAdsPreview'),s=getElementSafe('zippeAdsPreviewStatus');if(!p)return;const type=getElementSafe('zippeAdsNewType')?.value||zippeAdsDraft.type;zippeAdsDraft.type=type;const u=getElementSafe('zippeAdsYoutubeUrl');if(u)zippeAdsDraft.youtubeUrl=u.value.trim();if(type==='image'){const src=zippeAdsDraft.imageData||zippeAdsDraft.imageUrl;p.innerHTML=src?'<img src="'+src+'" alt="Prévia do banner" class="max-h-64 w-full object-contain rounded-lg">':'<span>Escolha uma imagem para visualizar o banner.</span>';if(s)s.textContent=src?'Banner pronto':'Aguardando imagem';}else{const e=zippeAdsYouTubeEmbed(zippeAdsDraft.youtubeUrl);p.innerHTML=e?'<iframe class="w-full aspect-video rounded-lg" src="'+e+'" title="Prévia do vídeo" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>':'<span>Cole um link válido do YouTube para ver a prévia.</span>';if(s)s.textContent=e?'Vídeo pronto para prévia':'Link pendente ou inválido';}}
    function zippeAdsRenderSchedule(){const list=getElementSafe('zippeAdsScheduleList'),count=getElementSafe('zippeAdsScheduleCount');if(!list)return;if(count)count.textContent=zippeAdsSchedule.length+(zippeAdsSchedule.length===1?' anúncio':' anúncios');if(!zippeAdsSchedule.length){list.innerHTML='<p class="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400">Nenhum anúncio cadastrado ainda.</p>';return;}list.innerHTML=zippeAdsSchedule.map((ad,n)=>'<div class="rounded-xl border '+(ad.active?'border-blue-100 bg-white':'border-slate-200 bg-slate-50 opacity-70')+' p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><strong class="text-sm text-[#002366]">'+(ad.type==='youtube'?'Vídeo do YouTube':'Banner')+'</strong><span class="rounded-full px-2 py-0.5 text-[10px] font-bold '+(ad.active?'bg-emerald-50 text-emerald-700':'bg-slate-200 text-slate-600')+'">'+(ad.active?'Ativo':'Pausado')+'</span></div><p class="mt-1 text-xs font-bold text-slate-600">'+zippeAdsEscape(ad.startTime)+' às '+zippeAdsEscape(ad.endTime)+' • todos os dias</p><p class="mt-1 truncate text-[11px] text-slate-400">'+zippeAdsEscape(ad.type==='youtube'?ad.youtubeUrl:ad.imageUrl)+'</p></div><div class="flex flex-wrap gap-1.5"><button type="button" onclick="zippeAdsEdit('+n+')" class="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">Editar</button><button type="button" onclick="zippeAdsToggle('+n+')" class="rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700">'+(ad.active?'Pausar':'Ativar')+'</button><button type="button" onclick="zippeAdsRemove('+n+')" class="rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">Excluir</button></div></div>').join('');}
    function zippeAdsResetForm(){zippeAdsEditingIndex=-1;zippeAdsDraft={type:'youtube',youtubeUrl:'',imageData:'',imageUrl:'',imageFile:null};['zippeAdsYoutubeUrl','zippeAdsImageFile'].forEach(id=>{const e=getElementSafe(id);if(e)e.value='';});const s=getElementSafe('zippeAdsStartTime'),e=getElementSafe('zippeAdsEndTime');if(s)s.value='06:00';if(e)e.value='10:00';const l=getElementSafe('zippeAdsEditStatus');if(l)l.textContent='Novo anúncio';const b=getElementSafe('zippeAdsAddButton');if(b)b.textContent='Adicionar à programação';getElementSafe('zippeAdsCancelEditButton')?.classList.add('hidden');zippeAdsSetType('youtube');}
    function zippeAdsCancelEdit(){zippeAdsResetForm();}
    function zippeAdsEdit(n){const ad=zippeAdsSchedule[n];if(!ad)return;zippeAdsEditingIndex=n;zippeAdsDraft={type:ad.type,youtubeUrl:ad.youtubeUrl||'',imageData:'',imageUrl:ad.imageUrl||'',imageFile:null};const t=getElementSafe('zippeAdsNewType'),u=getElementSafe('zippeAdsYoutubeUrl'),s=getElementSafe('zippeAdsStartTime'),e=getElementSafe('zippeAdsEndTime');if(t)t.value=ad.type;if(u)u.value=ad.youtubeUrl||'';if(s)s.value=ad.startTime;if(e)e.value=ad.endTime;const l=getElementSafe('zippeAdsEditStatus');if(l)l.textContent='Editando anúncio '+(n+1);const b=getElementSafe('zippeAdsAddButton');if(b)b.textContent='Salvar edição';getElementSafe('zippeAdsCancelEditButton')?.classList.remove('hidden');zippeAdsSetType(ad.type);zippeAdsRenderPreview();getElementSafe('adminAdsSubPanel')?.scrollIntoView({behavior:'smooth',block:'start'});}
    async function zippeAdsAddToSchedule(){const type=getElementSafe('zippeAdsNewType')?.value||'youtube',url=getElementSafe('zippeAdsYoutubeUrl')?.value.trim()||'',startTime=getElementSafe('zippeAdsStartTime')?.value||'',endTime=getElementSafe('zippeAdsEndTime')?.value||'';if(!startTime||!endTime||startTime===endTime){alert('Informe um horário inicial e final diferentes.');return;}if(type==='youtube'&&!zippeAdsYouTubeEmbed(url)){alert('Informe um link válido do YouTube.');return;}let imageUrl=zippeAdsDraft.imageUrl||'';if(type==='image'&&zippeAdsDraft.imageFile){try{imageUrl=await ZippeCloudSync.uploadPublicAdImage(zippeAdsDraft.imageFile);}catch(error){alert('Não foi possível enviar o banner: '+(error.message||'erro de conexão'));return;}}if(type==='image'&&!imageUrl){alert('Escolha uma imagem antes de adicionar.');return;}const old=zippeAdsEditingIndex>=0?zippeAdsSchedule[zippeAdsEditingIndex]:null;const ad={id:old?.id||(window.crypto?.randomUUID?.()||('ad-'+Date.now())),type,youtubeUrl:type==='youtube'?url:'',imageUrl:type==='image'?imageUrl:'',startTime,endTime,active:old?old.active!==false:true,createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};if(zippeAdsEditingIndex>=0)zippeAdsSchedule[zippeAdsEditingIndex]=ad;else zippeAdsSchedule.push(ad);zippeAdsSchedule.sort((a,b)=>String(a.startTime).localeCompare(String(b.startTime)));zippeAdsRenderSchedule();zippeAdsResetForm();const fdb=getElementSafe('zippeAdsFeedback');if(fdb)fdb.textContent='Anúncio incluído. Clique em “Salvar programação e publicar” para disponibilizar aos passageiros.';}
    function zippeAdsToggle(n){if(!zippeAdsSchedule[n])return;zippeAdsSchedule[n].active=zippeAdsSchedule[n].active===false;zippeAdsRenderSchedule();}
    function zippeAdsRemove(n){if(!zippeAdsSchedule[n]||!confirm('Excluir este anúncio da programação?'))return;zippeAdsSchedule.splice(n,1);if(zippeAdsEditingIndex===n)zippeAdsResetForm();zippeAdsRenderSchedule();}
    function zippeAdsDisableAll(){zippeAdsSchedule.forEach(ad=>ad.active=false);zippeAdsRenderSchedule();}
    async function zippeAdsPublish(){const b=getElementSafe('zippeAdsPublishButton'),fdb=getElementSafe('zippeAdsFeedback');if(b){b.disabled=true;b.textContent='Salvando programação...';}if(fdb)fdb.textContent='Salvando a programação no Supabase...';try{const config={type:'schedule',timezone:'America/Sao_Paulo',ads:zippeAdsSchedule};const saved=await ZippeCloudSync.publishPublicAd(config);zippeAdsSchedule=Array.isArray(saved.ads)?saved.ads:[];zippeAdsRenderSchedule();zippeAdsApplyToPassenger();if(fdb)fdb.textContent='Programação salva e confirmada na nuvem. Os horários se repetem diariamente.';alert('Programação de publicidade publicada para todos os passageiros.');}catch(error){console.error('Falha ao publicar programação de publicidade:',error);if(fdb)fdb.textContent='Não foi possível salvar: '+(error?.message||'verifique a conexão e o acesso administrativo.');alert('Não foi possível salvar a programação. Confira o acesso administrativo e tente novamente.');}finally{if(b){b.disabled=false;b.textContent='Salvar programação e publicar';}}}
    async function zippeAdsLoadCloud(){const fdb=getElementSafe('zippeAdsFeedback');try{const saved=await ZippeCloudSync.loadPublicAd();if(saved?.type==='schedule'&&Array.isArray(saved.ads))zippeAdsSchedule=saved.ads;else if(saved?.type==='youtube'&&saved.youtubeUrl)zippeAdsSchedule=[{id:'legacy-youtube',type:'youtube',youtubeUrl:saved.youtubeUrl,imageUrl:'',startTime:'00:00',endTime:'23:59',active:true}];else if(saved?.type==='image'&&saved.imageUrl)zippeAdsSchedule=[{id:'legacy-image',type:'image',youtubeUrl:'',imageUrl:saved.imageUrl,startTime:'00:00',endTime:'23:59',active:true}];else zippeAdsSchedule=[];zippeAdsRenderSchedule();zippeAdsApplyToPassenger();if(fdb&&ZippeCloudSync.ready)fdb.textContent='Programação carregada do Supabase. Os anúncios ativos seguem os horários de Brasília.';}catch(error){console.error('Falha ao carregar publicidade do Supabase:',error);const slot=getElementSafe('passengerAdvertisementSlot');if(slot){slot.classList.add('hidden');slot.innerHTML='';}if(fdb&&ZippeCloudSync.ready)fdb.textContent='Não foi possível carregar a publicidade compartilhada. Verifique a conexão.';}}
    function zippeAdsApplyToPassenger(force=false){const slot=getElementSafe('passengerAdvertisementSlot');if(!slot)return;const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const now=Number(parts.find(p=>p.type==='hour')?.value||0)*60+Number(parts.find(p=>p.type==='minute')?.value||0);const ad=zippeAdsSchedule.find(item=>{if(item.active===false)return false;const [sh,sm]=String(item.startTime||'00:00').split(':').map(Number),[eh,em]=String(item.endTime||'23:59').split(':').map(Number),start=sh*60+sm,end=eh*60+em;return start<end?now>=start&&now<end:now>=start||now<end;});if(!ad){slot.classList.add('hidden');slot.innerHTML='';zippeAdsSoundEnabled=false;zippeAdsCurrentId=null;return;}const currentId=String(ad.id||ad.type+ad.startTime+ad.endTime);const isNewAd=zippeAdsCurrentId!==currentId;if(!force&&!isNewAd&&slot.innerHTML)return;zippeAdsCurrentId=currentId;if(isNewAd)zippeAdsSoundEnabled=false;if(ad.type==='image'&&ad.imageUrl){slot.innerHTML='<img src="'+zippeAdsEscape(ad.imageUrl)+'" alt="Publicidade Zippê Car" class="block w-full max-h-96 object-contain bg-white">';}else if(ad.type==='youtube'){const embed=zippeAdsYouTubeEmbed(ad.youtubeUrl,true,zippeAdsSoundEnabled);if(!embed){slot.classList.add('hidden');slot.innerHTML='';return;}slot.innerHTML='<div class="relative aspect-video bg-black"><iframe class="w-full h-full" src="'+embed+'" title="Publicidade Zippê Car" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe><button type="button" onclick="zippeAdsEnableSound()" class="absolute bottom-3 left-3 rounded-full bg-[#002366]/95 px-4 py-2 text-xs font-extrabold text-white shadow-lg">'+(zippeAdsSoundEnabled?'Som ativado':'Ativar som')+'</button></div>';}else{slot.classList.add('hidden');slot.innerHTML='';return;}slot.classList.remove('hidden');}
    function zippeAdsEnableSound(){zippeAdsSoundEnabled=true;zippeAdsApplyToPassenger(true);}
    window.zippeAdsSetType=zippeAdsSetType;window.zippeAdsLoadImage=zippeAdsLoadImage;window.zippeAdsRenderPreview=zippeAdsRenderPreview;window.zippeAdsAddToSchedule=zippeAdsAddToSchedule;window.zippeAdsCancelEdit=zippeAdsCancelEdit;window.zippeAdsEdit=zippeAdsEdit;window.zippeAdsToggle=zippeAdsToggle;window.zippeAdsRemove=zippeAdsRemove;window.zippeAdsDisableAll=zippeAdsDisableAll;window.zippeAdsPublish=zippeAdsPublish;window.zippeAdsLoadCloud=zippeAdsLoadCloud;window.zippeAdsApplyToPassenger=zippeAdsApplyToPassenger;window.zippeAdsEnableSound=zippeAdsEnableSound;
    if(!window.zippeAdsScheduleTimer)window.zippeAdsScheduleTimer=window.setInterval(()=>{const v=getElementSafe('passengerView');if(!document.hidden&&v&&!v.classList.contains('hidden'))zippeAdsApplyToPassenger();},15000);
