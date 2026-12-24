/* Zippê Car — Navegação entre áreas e subabas. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 7. ORQUESTRADOR DE NAVEGAÇÃO ENTRE VISÕES E SUB-ABAS
    // =====================================================================
    function switchAdminSubTab(tabKey) {
      const fleetPanel = getElementSafe('adminFleetSubPanel');
      const bonusPanel = getElementSafe('adminBonusSubPanel');
      const paxBonusPanel = getElementSafe('adminPassengerBonusSubPanel');
      const annualPanel = getElementSafe('adminAnnualSubPanel');
      const adsPanel = getElementSafe('adminAdsSubPanel');
      const fleetBtn = getElementSafe('adminSubTabFleetBtn');
      const bonusBtn = getElementSafe('adminSubTabBonusBtn');
      const paxBonusBtn = getElementSafe('adminSubTabPassengerBonusBtn');
      const annualBtn = getElementSafe('adminSubTabAnnualBtn');
      const adsBtn = getElementSafe('adminSubTabAdsBtn');

      if (!fleetPanel || !annualPanel) return;

      const activeBtnClass = 'flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all bg-[#002366] text-white shadow-sm cursor-pointer';
      const inactiveBtnClass = 'flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all text-[#002366] hover:bg-[#F0F5FF] cursor-pointer';

      fleetPanel.classList.add('hidden');
      fleetPanel.style.display = 'none';
      if (bonusPanel) {
        bonusPanel.classList.add('hidden');
        bonusPanel.style.display = 'none';
      }
      if (paxBonusPanel) {
        paxBonusPanel.classList.add('hidden');
        paxBonusPanel.style.display = 'none';
      }
      annualPanel.classList.add('hidden');
      annualPanel.style.display = 'none';
      if (adsPanel) { adsPanel.classList.add('hidden'); adsPanel.style.display = 'none'; }

      if (fleetBtn) fleetBtn.className = inactiveBtnClass;
      if (bonusBtn) bonusBtn.className = inactiveBtnClass;
      if (paxBonusBtn) paxBonusBtn.className = inactiveBtnClass;
      if (annualBtn) annualBtn.className = inactiveBtnClass;
      if (adsBtn) adsBtn.className = inactiveBtnClass;

      if (tabKey === 'ads' && adsPanel) {
        adsPanel.classList.remove('hidden'); adsPanel.style.display = '';
        if (adsBtn) adsBtn.className = activeBtnClass;
        zippeAdsLoadCloud();
      } else if (tabKey === 'annual') {
        annualPanel.classList.remove('hidden');
        annualPanel.style.display = '';
        if (annualBtn) annualBtn.className = activeBtnClass;
        ZippeAnnualAnalyticsModule.renderAnnualAdminSection();
      } else if (tabKey === 'bonus' && bonusPanel) {
        bonusPanel.classList.remove('hidden');
        bonusPanel.style.display = '';
        if (bonusBtn) bonusBtn.className = activeBtnClass;
        ZippeDriverBonusModule.renderBonusAdminSection();
      } else if (tabKey === 'passengerBonus' && paxBonusPanel) {
        paxBonusPanel.classList.remove('hidden');
        paxBonusPanel.style.display = '';
        if (paxBonusBtn) paxBonusBtn.className = activeBtnClass;
        ZippePassengerLoyaltyModule.renderPassengerAdminSection();
      } else {
        fleetPanel.classList.remove('hidden');
        fleetPanel.style.display = '';
        if (fleetBtn) fleetBtn.className = activeBtnClass;
        ZippeFleetModule.renderKPIs();
        ZippeFleetModule.renderAdminTable();
      }
    }
