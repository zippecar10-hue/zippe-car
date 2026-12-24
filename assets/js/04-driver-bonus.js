/* Zippê Car — Bonificação dos motoristas. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 3. MÓDULO ISOLADO DE BONIFICAÇÃO DE MOTORISTAS
    // =====================================================================
    const ZippeDriverBonusModule = (() => {
      const BONUS_STORAGE_KEY = 'zippe_car_driver_bonuses_v1';
      let memoryBonusState = null;

      function formatIsoDateBrLocal(isoDate) {
        const clean = String(isoDate || '').trim();
        const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return '';
        return `${m[3]}/${m[2]}/${m[1]}`;
      }

      function getTodayIsoLocal() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }

      function evaluateBonusCampaignPeriod(camp) {
        const todayIso = getTodayIsoLocal();
        const startIso = String(camp?.startDate || '').trim();
        const endIso = String(camp?.endDate || '').trim();
        const startBr = formatIsoDateBrLocal(startIso);
        const endBr = formatIsoDateBrLocal(endIso);

        let periodLabel = '';
        if (startBr && endBr) {
          periodLabel = `De ${startBr} até ${endBr}`;
        } else if (startBr) {
          periodLabel = `A partir de ${startBr}`;
        } else if (endBr) {
          periodLabel = `Até ${endBr}`;
        }

        if (startIso && todayIso < startIso) {
          return {
            status: 'upcoming',
            isWithinPeriod: false,
            startBr,
            endBr,
            periodLabel,
            badgeText: `Agendada (inicia em ${startBr})`
          };
        }

        if (endIso && todayIso > endIso) {
          return {
            status: 'expired',
            isWithinPeriod: false,
            startBr,
            endBr,
            periodLabel,
            badgeText: `Encerrada em ${endBr}`
          };
        }

        return {
          status: 'active',
          isWithinPeriod: true,
          startBr,
          endBr,
          periodLabel,
          badgeText: periodLabel || 'Vigência contínua'
        };
      }

      function createDefaultBonusState() {
        return {
          campaigns: [
            {
              id: 'camp-bronze',
              title: 'Meta Bronze • R$ 3.000 no Mês',
              metric: 'gross',
              target: 3000,
              reward: 80,
              description: 'Bônus extra ao atingir R$ 3.000,00 de faturamento mensal.',
              startDate: '',
              endDate: '',
              targetMode: 'all',
              targetDriverIds: [],
              active: true
            },
            {
              id: 'camp-ouro',
              title: 'Meta Ouro • R$ 5.000 no Mês',
              metric: 'gross',
              target: 5000,
              reward: 180,
              description: 'Premiação especial para alta produtividade mensal.',
              startDate: '',
              endDate: '',
              targetMode: 'all',
              targetDriverIds: [],
              active: true
            },
            {
              id: 'camp-corridas',
              title: 'Desafio 250 Corridas no Mês',
              metric: 'rides',
              target: 250,
              reward: 120,
              description: 'Conclua 250 viagens ou mais no mês para ganhar este bônus.',
              startDate: '',
              endDate: '',
              targetMode: 'all',
              targetDriverIds: [],
              active: true
            }
          ],
          driverExtras: {},
          bonusHistory: [],
          payoutRequests: []
        };
      }

      function loadBonusState() {
        if (memoryBonusState) return memoryBonusState;
        memoryBonusState = createDefaultBonusState();
        return memoryBonusState;
      }

      function saveBonusState(target = bonusState) {
        memoryBonusState = target;
        ZippeCloudSync.save('driver_bonus', target);
      }

      let bonusState = loadBonusState();

      function hydrateRemoteState(data) {
        if (!data || typeof data !== 'object') return;
        bonusState = { ...createDefaultBonusState(), ...data, campaigns: Array.isArray(data.campaigns) ? data.campaigns : [], driverExtras: data.driverExtras && typeof data.driverExtras === 'object' ? data.driverExtras : {}, bonusHistory: Array.isArray(data.bonusHistory) ? data.bonusHistory : [], payoutRequests: Array.isArray(data.payoutRequests) ? data.payoutRequests : [] };
        memoryBonusState = bonusState;
      }

      function isCampaignAssignedToDriver(camp, driverId) {
        if (!camp || camp.targetMode !== 'selected') return true;
        const list = Array.isArray(camp.targetDriverIds) ? camp.targetDriverIds : [];
        return list.includes(driverId);
      }

      function toggleNewCampaignDriverSelector() {
        const mode = getElementSafe('bonusCampAudienceSelect')?.value === 'selected' ? 'selected' : 'all';
        const pickerBox = getElementSafe('bonusCampDriversPickerBox');
        if (!pickerBox) return;
        if (mode === 'selected') {
          pickerBox.classList.remove('hidden');
          renderNewCampaignDriversCheckboxes();
        } else {
          pickerBox.classList.add('hidden');
        }
        previewDriverCampaignBudget();
      }

      function renderNewCampaignDriversCheckboxes() {
        const container = getElementSafe('bonusCampDriversCheckboxes');
        if (!container) return;
        const drivers = ZippeFleetModule.getDrivers();
        if (drivers.length === 0) {
          container.innerHTML = `<p class="text-[11px] text-slate-400 italic col-span-2">Nenhum motorista ativo cadastrado.</p>`;
          return;
        }
        const previouslyChecked = new Set(
          Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
        );
        container.innerHTML = drivers
          .map(
            (drv) => `
            <label class="flex items-center gap-2 bg-white rounded-xl border border-blue-100 px-2.5 py-1.5 text-[11px] font-bold text-[#002366] cursor-pointer hover:bg-blue-50/60">
              <input
                type="checkbox"
                name="bonusNewCampDriver"
                value="${drv.id}"
                ${previouslyChecked.has(drv.id) ? 'checked' : ''}
                onchange="previewDriverCampaignBudget()"
                class="w-3.5 h-3.5 rounded border-blue-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span class="truncate">${drv.name}</span>
            </label>
          `
          )
          .join('');
      }

      function toggleCampaignDriverAssignment(campId, driverId, isChecked) {
        const camp = bonusState.campaigns.find((c) => c.id === campId);
        if (!camp) return;
        camp.targetMode = 'selected';
        camp.targetDriverIds = Array.isArray(camp.targetDriverIds) ? camp.targetDriverIds : [];
        if (isChecked) {
          if (!camp.targetDriverIds.includes(driverId)) {
            camp.targetDriverIds.push(driverId);
          }
        } else {
          camp.targetDriverIds = camp.targetDriverIds.filter((id) => id !== driverId);
        }
        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) {
          ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        }
      }

      function getDriverBonusRecord(driverId) {
        if (!bonusState.driverExtras[driverId]) {
          bonusState.driverExtras[driverId] = { rides: 0, extraAmount: 0, note: '', yearMonth: getCurrentBonusMonth() };
        }
        const rec = bonusState.driverExtras[driverId];
        if (!rec.yearMonth && Number(rec.extraAmount || 0) > 0) rec.yearMonth = getCurrentBonusMonth();
        return rec;
      }

      function evaluateDriverBonuses(driver) {
        const rec = getDriverBonusRecord(driver.id);
        const currGross = Number(driver.currGross || 0);
        // No link público, o histórico detalhado de corridas não é exposto.
        // Usa somente o resumo calculado pelo painel administrativo e salvo junto
        // aos dados de bonificação deste motorista.
        const hasRideLedger = typeof ZippePassengerLoyaltyModule?.hasDriverRideLedger === 'function'
          ? ZippePassengerLoyaltyModule.hasDriverRideLedger()
          : false;
        const publicRideCounts = rec.publicRideCounts && typeof rec.publicRideCounts === 'object'
          ? rec.publicRideCounts
          : {};
        const currRides = hasRideLedger && typeof ZippePassengerLoyaltyModule?.getDriverRideCount === 'function'
          ? ZippePassengerLoyaltyModule.getDriverRideCount(driver.id)
          : Number(publicRideCounts.rides || 0);
        const extraAmount = round2(Number(rec.extraAmount || 0));
        const activeCampaigns = (bonusState.campaigns || []).filter(
          (c) => c.active && isCampaignAssignedToDriver(c, driver.id)
        );

        let campaignsTotal = 0;
        const campaignResults = activeCampaigns.map((camp) => {
          const periodInfo = evaluateBonusCampaignPeriod(camp);
          const target = Math.max(1, Number(camp.target || 0));
          const currentVal = camp.metric === 'rides'
            ? (hasRideLedger && typeof ZippePassengerLoyaltyModule?.getDriverRideCount === 'function'
                ? ZippePassengerLoyaltyModule.getDriverRideCount(driver.id, camp.startDate, camp.endDate)
                : Number(publicRideCounts.campaigns?.[String(camp.id)] || 0))
            : currGross;
          const achieved = periodInfo.isWithinPeriod && currentVal >= target;
          const progressPct = Math.min(100, Math.max(0, (currentVal / target) * 100));
          const missing = Math.max(0, target - currentVal);
          const reward = round2(Number(camp.reward || 0));
          if (achieved) campaignsTotal = round2(campaignsTotal + reward);
          return {
            ...camp,
            periodInfo,
            currentVal,
            achieved,
            progressPct,
            missing,
            reward
          };
        });

        const totalBonus = round2(campaignsTotal + extraAmount);
        return {
          rides: currRides,
          extraAmount,
          note: String(rec.note || '').trim(),
          campaignsTotal,
          totalBonus,
          campaignResults
        };
      }

      function syncPublicRideCounts() {
        if (typeof ZippePassengerLoyaltyModule?.getDriverRideCount !== 'function') return;
        const drivers = ZippeFleetModule.getDrivers();
        drivers.forEach((driver) => {
          const rec = getDriverBonusRecord(driver.id);
          const campaigns = {};
          (bonusState.campaigns || []).forEach((camp) => {
            if (camp && camp.metric === 'rides') {
              campaigns[String(camp.id)] = ZippePassengerLoyaltyModule.getDriverRideCount(
                driver.id, camp.startDate || '', camp.endDate || ''
              );
            }
          });
          rec.publicRideCounts = {
            rides: ZippePassengerLoyaltyModule.getDriverRideCount(driver.id),
            campaigns
          };
        });
        saveBonusState();
        renderBonusAdminSection();
      }

      function getDriverCampaignBudgetPeriods() {
        const today = new Date();
        const currentPeriod = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
        const startDate = String(getElementSafe('bonusCampStartDateInput')?.value || '').trim();
        const endDate = String(getElementSafe('bonusCampEndDateInput')?.value || '').trim();
        const firstPeriod = (startDate || endDate || `${currentPeriod}-01`).slice(0, 7);
        const lastPeriod = (endDate || startDate || `${currentPeriod}-01`).slice(0, 7);
        const [firstYear, firstMonth] = firstPeriod.split('-').map(Number);
        const [lastYear, lastMonth] = lastPeriod.split('-').map(Number);
        if (!firstYear || !firstMonth || !lastYear || !lastMonth) return [];
        const periods = [];
        for (
          let cursor = new Date(firstYear, firstMonth - 1, 1),
              finish = new Date(lastYear, lastMonth - 1, 1);
          cursor <= finish;
          cursor.setMonth(cursor.getMonth() + 1)
        ) {
          periods.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
        }
        return periods;
      }

      function previewDriverCampaignBudget() {
        const reward = round2(Math.max(0, Number(getElementSafe('bonusCampRewardInput')?.value || 0)));
        const targetMode = getElementSafe('bonusCampAudienceSelect')?.value === 'selected' ? 'selected' : 'all';
        const drivers = ZippeFleetModule.getDrivers();
        const pickerBox = getElementSafe('bonusCampDriversCheckboxes');
        const selectedIds = targetMode === 'selected' && pickerBox
          ? Array.from(pickerBox.querySelectorAll('input[name="bonusNewCampDriver"]:checked')).map((el) => el.value)
          : [];
        const eligibleCount = targetMode === 'selected' ? selectedIds.length : drivers.length;
        const periods = getDriverCampaignBudgetPeriods();

        setTextSafe('bonusCampBudgetDrivers', String(eligibleCount));
        setTextSafe('bonusCampBudgetRequested', formatBRL(reward * eligibleCount));

        const status = getElementSafe('bonusCampBudgetStatus');
        const explanation = getElementSafe('bonusCampBudgetExplanation');
        const availableEl = getElementSafe('bonusCampBudgetAvailable');
        const maxRewardEl = getElementSafe('bonusCampBudgetMaxReward');
        const applyButton = getElementSafe('bonusCampBudgetPreview')?.querySelector('button');

        const showState = (label, css, message, available = 0, maxReward = 0, canApply = false) => {
          if (status) {
            status.textContent = label;
            status.className = `rounded-full px-2.5 py-1 text-[10px] font-black ${css}`;
          }
          if (explanation) explanation.textContent = message;
          if (availableEl) availableEl.textContent = formatBRL(available);
          if (maxRewardEl) maxRewardEl.textContent = formatBRL(maxReward);
          if (applyButton) applyButton.disabled = !canApply;
        };

        if (targetMode === 'selected' && eligibleCount === 0) {
          showState('SELECIONE MOTORISTAS', 'bg-amber-100 text-amber-800', 'Marque pelo menos um motorista para calcular o compromisso desta campanha.');
          return null;
        }
        if (!eligibleCount) {
          showState('FROTA VAZIA', 'bg-rose-100 text-rose-700', 'Não há motoristas cadastrados para receber esta campanha.');
          return null;
        }
        if (!periods.length) {
          showState('PERÍODO INVÁLIDO', 'bg-rose-100 text-rose-700', 'Confira as datas de início e fim da campanha.');
          return null;
        }
        // O teto seguro deve poder ser calculado mesmo antes de o usuário
        // informar um prêmio; assim o botão de ajuste não fica bloqueado.
        let minRemaining = Infinity;
        let limitingPeriod = '';
        let missingRevenuePeriod = '';
        let limitingBudget = null;
        for (const period of periods) {
          const budget = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(0, period);
          if (!(Number(budget.revenue) > 0)) {
            missingRevenuePeriod = period;
            break;
          }
          if (Number(budget.remaining) < minRemaining) {
            minRemaining = Number(budget.remaining);
            limitingPeriod = period;
            limitingBudget = budget;
          }
        }

        if (missingRevenuePeriod) {
          showState('SEM FATURAMENTO', 'bg-rose-100 text-rose-700',
            `Não há faturamento real nem referência histórica para ${missingRevenuePeriod}. A campanha não pode ser liberada até lançar a base na Evolução Anual.`);
          return null;
        }

        const safeAvailable = Math.max(0, round2(minRemaining));
        const maxPerDriver = eligibleCount > 0 ? round2(safeAvailable / eligibleCount) : 0;
        const requested = round2(reward * eligibleCount);
        const hasReward = reward > 0;
        const allowed = hasReward && minRemaining >= 0 && requested <= minRemaining;
        const msg = !hasReward
          ? `Há ${formatBRL(safeAvailable)} disponíveis no mês mais restritivo (${limitingPeriod}), após descontar as campanhas de motoristas e passageiros. O prêmio máximo seguro é ${formatBRL(maxPerDriver)} por motorista. Você pode clicar em “Ajustar prêmio ao máximo seguro” mesmo sem preencher o prêmio antes.`
          : allowed
            ? `Dentro do limite em todos os meses. No mês mais restritivo (${limitingPeriod}), o teto total disponível é ${formatBRL(safeAvailable)} para esta campanha. Os demais incentivos de motoristas e passageiros já estão descontados.`
            : `Este prêmio comprometeria ${formatBRL(requested)} e ultrapassaria o saldo de ${formatBRL(safeAvailable)} no mês ${limitingPeriod}. O valor máximo seguro por motorista é ${formatBRL(maxPerDriver)}.`;
        showState(
          !hasReward ? 'PRÊMIO A CALCULAR' : allowed ? 'DENTRO DO LIMITE' : 'ACIMA DO LIMITE',
          !hasReward ? 'bg-blue-100 text-blue-800' : allowed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700',
          msg,
          safeAvailable,
          maxPerDriver,
          maxPerDriver > 0
        );
        return { allowed, maxPerDriver, available: safeAvailable, eligibleCount, limitingPeriod };
      }

      function applySafeDriverCampaignReward() {
        const result = previewDriverCampaignBudget();
        if (!result || result.maxPerDriver <= 0) {
          showToast('Não há saldo seguro disponível para ajustar esta campanha.', 'error');
          return;
        }
        setValueSafe('bonusCampRewardInput', result.maxPerDriver.toFixed(2));
        previewDriverCampaignBudget();
        showToast(`Prêmio ajustado para ${formatBRL(result.maxPerDriver)} por motorista, respeitando o mês mais restritivo.`);
      }

      function handleAddBonusCampaign(event) {
        event.preventDefault();
        const title = String(getElementSafe('bonusCampTitleInput')?.value || '').trim();
        const metric = getElementSafe('bonusCampMetricSelect')?.value === 'rides' ? 'rides' : 'gross';
        const target = round2(parseFloat(getElementSafe('bonusCampTargetInput')?.value || '0'));
        const reward = round2(parseFloat(getElementSafe('bonusCampRewardInput')?.value || '0'));
        const description = String(getElementSafe('bonusCampDescInput')?.value || '').trim();
        const startDate = String(getElementSafe('bonusCampStartDateInput')?.value || '').trim();
        const endDate = String(getElementSafe('bonusCampEndDateInput')?.value || '').trim();
        const targetMode = getElementSafe('bonusCampAudienceSelect')?.value === 'selected' ? 'selected' : 'all';

        let targetDriverIds = [];
        if (targetMode === 'selected') {
          const pickerBox = getElementSafe('bonusCampDriversCheckboxes');
          targetDriverIds = pickerBox
            ? Array.from(pickerBox.querySelectorAll('input[name="bonusNewCampDriver"]:checked')).map((el) => el.value)
            : [];
          if (targetDriverIds.length === 0) {
            showToast('Selecione pelo menos 1 motorista para esta campanha personalizada.', 'error');
            return;
          }
        }

        if (!title || target <= 0 || reward <= 0) {
          showToast('Preencha o nome, a meta e o valor do bônus corretamente.', 'error');
          return;
        }

        if (startDate && endDate && startDate > endDate) {
          showToast('A data de início não pode ser maior que a data final da campanha.', 'error');
          return;
        }

        if (typeof ZippeAnnualAnalyticsModule?.checkBonusBudgetCapacity === 'function') {
          const eligibleCount = targetMode === 'selected' ? targetDriverIds.length : ZippeFleetModule.getDrivers().length;
          const estimatedExposure = round2(reward * Math.max(1, eligibleCount));
          const today = new Date();
          const currentPeriod = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
          const firstPeriod = (startDate || endDate || `${currentPeriod}-01`).slice(0, 7);
          const lastPeriod = (endDate || startDate || `${currentPeriod}-01`).slice(0, 7);
          const [firstYear, firstMonth] = firstPeriod.split('-').map(Number);
          const [lastYear, lastMonth] = lastPeriod.split('-').map(Number);
          const periods = [];
          for (let cursor = new Date(firstYear, firstMonth - 1, 1), finish = new Date(lastYear, lastMonth - 1, 1); cursor <= finish; cursor.setMonth(cursor.getMonth() + 1)) {
            periods.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
          }
          for (const campaignPeriod of periods) {
            const budgetCheck = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(estimatedExposure, campaignPeriod);
            if (!budgetCheck.allowed) {
              showToast(`Campanha não cadastrada para ${campaignPeriod}. ${budgetCheck.reason}`, 'error');
              return;
            }
          }
        }

        bonusState.campaigns.push({
          id: `camp-${Date.now()}`,
          title,
          metric,
          target,
          reward,
          description: description || 'Meta promocional ativa da central Zippê Car.',
          startDate,
          endDate,
          targetMode,
          targetDriverIds,
          active: true
        });

        setValueSafe('bonusCampTitleInput', '');
        setValueSafe('bonusCampTargetInput', '');
        setValueSafe('bonusCampRewardInput', '');
        setValueSafe('bonusCampDescInput', '');
        setValueSafe('bonusCampStartDateInput', '');
        setValueSafe('bonusCampEndDateInput', '');
        setValueSafe('bonusCampAudienceSelect', 'all');
        toggleNewCampaignDriverSelector();
        previewDriverCampaignBudget();

        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) {
          ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        }
        showToast(
          targetMode === 'selected'
            ? `Campanha "${title}" ativada exclusivamente para ${targetDriverIds.length} motorista(s)!`
            : `Campanha "${title}" ativada para toda a frota!`
        );
      }

      function updateBonusCampaignField(campId, field, rawVal) {
        const camp = bonusState.campaigns.find((c) => c.id === campId);
        if (!camp) return;
        if (field === 'active') {
          camp.active = Boolean(rawVal);
        } else if (field === 'targetMode') {
          camp.targetMode = rawVal === 'selected' ? 'selected' : 'all';
          if (camp.targetMode === 'selected' && (!Array.isArray(camp.targetDriverIds) || camp.targetDriverIds.length === 0)) {
            const drivers = ZippeFleetModule.getDrivers();
            camp.targetDriverIds = drivers.length > 0 ? [drivers[0].id] : [];
          }
        } else if (field === 'target' || field === 'reward') {
          const num = round2(parseFloat(rawVal));
          if (!Number.isNaN(num) && num >= 0) camp[field] = num;
        } else if (field === 'startDate' || field === 'endDate') {
          const val = String(rawVal || '').trim();
          const nextStart = field === 'startDate' ? val : String(camp.startDate || '');
          const nextEnd = field === 'endDate' ? val : String(camp.endDate || '');
          if (nextStart && nextEnd && nextStart > nextEnd) {
            showToast('A data de início não pode ser posterior à data final.', 'error');
            renderBonusAdminSection();
            return;
          }
          camp[field] = val;
        } else {
          camp[field] = String(rawVal || '').trim();
        }
        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) {
          ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        }
      }

      function removeBonusCampaign(campId) {
        bonusState.campaigns = bonusState.campaigns.filter((c) => c.id !== campId);
        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) {
          ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        }
        showToast('Campanha de bonificação removida.', 'info');
      }

      function updateDriverBonusField(driverId, field, rawVal) {
        const rec = getDriverBonusRecord(driverId);
        if (field === 'rides') {
          rec.rides = Math.max(0, parseInt(String(rawVal).replace(/\D/g, ''), 10) || 0);
        } else if (field === 'extraAmount') {
          const parsed = parseFloat(String(rawVal).replace(',', '.'));
          const nextAmount = !Number.isNaN(parsed) && parsed >= 0 ? round2(parsed) : 0;
          const increase = round2(Math.max(0, nextAmount - Number(rec.extraAmount || 0)));
          if (increase > 0 && typeof ZippeAnnualAnalyticsModule?.checkBonusBudgetCapacity === 'function') {
            const budgetCheck = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(increase);
            if (!budgetCheck.allowed) {
              showToast(budgetCheck.reason, 'error');
              renderBonusAdminSection();
              return;
            }
          }
          rec.extraAmount = nextAmount;
          rec.yearMonth = getCurrentBonusMonth();
        } else if (field === 'note') {
          rec.note = String(rawVal || '').trim();
        }
        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) {
          ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        }
      }

      function openResetBonusModal() {
        openConfirmDialog(
          'Zerar Bônus Extras Manuais',
          'Esta ação zerará somente os bônus extras manuais dos motoristas. O histórico individual de corridas importado da área de passageiros será preservado. As campanhas cadastradas serão mantidas. Confirmar?',
          () => {
            bonusState.driverExtras = {};
            saveBonusState();
            renderBonusAdminSection();
            if (ZippeFleetModule.getActiveDriverToken()) {
              ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
            }
            showToast('Bônus extras manuais zerados. O histórico de corridas foi preservado.', 'info');
          }
        );
      }

      function exportBonusSummaryCsv() {
        const drivers = ZippeFleetModule.getDrivers();
        const header = 'Motorista;Token;Faturamento_Atual;Corridas_Mes;Bonus_Campanhas;Bonus_Extra;Total_Bonificacao;Observacao\n';
        const rows = drivers
          .map((drv) => {
            const b = evaluateDriverBonuses(drv);
            return [
              drv.name,
              drv.token,
              round2(drv.currGross).toFixed(2).replace('.', ','),
              b.rides,
              b.campaignsTotal.toFixed(2).replace('.', ','),
              b.extraAmount.toFixed(2).replace('.', ','),
              b.totalBonus.toFixed(2).replace('.', ','),
              b.note || ''
            ].join(';');
          })
          .join('\n');

        const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'zippe-car-bonificacao-motoristas.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('CSV de bonificações exportado com sucesso!');
      }

      function getBonusMonthRange(yearMonth) {
        const [year, month] = String(yearMonth || '').split('-').map(Number);
        if (!year || !month) return null;
        const lastDay = new Date(year, month, 0).getDate();
        return {
          start: `${year}-${String(month).padStart(2, '0')}-01`,
          end: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
        };
      }

      function getCurrentBonusMonth() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      }

      function formatBonusMonthLabel(yearMonth) {
        const [year, month] = String(yearMonth || '').split('-').map(Number);
        if (!year || !month) return String(yearMonth || '');
        return new Date(year, month - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      }

      function closeBonusMonth() {
        const yearMonth = getCurrentBonusMonth();
        const range = getBonusMonthRange(yearMonth);
        if (!range) return;
        const drivers = ZippeFleetModule.getDrivers();
        if (!drivers.length) {
          showToast('Não há motoristas cadastrados para fechar a bonificação.', 'error');
          return;
        }

        const records = drivers.map((drv) => {
          const b = evaluateDriverBonuses(drv);
          const rideCount = typeof ZippePassengerLoyaltyModule?.getDriverRideCount === 'function'
            ? ZippePassengerLoyaltyModule.getDriverRideCount(drv.id, range.start, range.end)
            : b.rides;
          const achieved = b.campaignResults.filter((c) => c.achieved).map((c) => ({
            id: String(c.id || ''),
            title: String(c.title || ''),
            reward: round2(Number(c.reward || 0))
          }));
          return {
            driverId: String(drv.id),
            driverName: String(drv.name || ''),
            token: String(drv.token || ''),
            gross: round2(Number(drv.currGross || 0)),
            rides: Number(rideCount || 0),
            campaigns: achieved,
            campaignBonus: round2(achieved.reduce((sum, c) => sum + c.reward, 0)),
            extraBonus: round2(b.extraAmount),
            note: String(b.note || ''),
            totalBonus: round2(achieved.reduce((sum, c) => sum + c.reward, 0) + b.extraAmount)
          };
        });

        const existingIndex = (bonusState.bonusHistory || []).findIndex((item) => item.yearMonth === yearMonth);
        const existing = existingIndex >= 0 ? bonusState.bonusHistory[existingIndex] : null;
        const actionText = existing ? 'Este mês já possui um fechamento. Deseja substituir o registro salvo pelos valores atuais?' : `Confirma salvar o fechamento de ${formatBonusMonthLabel(yearMonth)}?`;
        openConfirmDialog('Fechar bonificações do mês', `${actionText} O histórico salvo ficará separado das campanhas e dos bônus extras atuais.`, () => {
          const snapshot = {
            id: existing?.id || `bonus-${yearMonth}`,
            yearMonth,
            periodStart: range.start,
            periodEnd: range.end,
            savedAt: new Date().toISOString(),
            drivers: records,
            totalBonus: round2(records.reduce((sum, item) => sum + item.totalBonus, 0)),
            totalRides: records.reduce((sum, item) => sum + item.rides, 0)
          };
          if (!Array.isArray(bonusState.bonusHistory)) bonusState.bonusHistory = [];
          if (existingIndex >= 0) bonusState.bonusHistory[existingIndex] = snapshot;
          else bonusState.bonusHistory.push(snapshot);
          bonusState.bonusHistory.sort((a, b) => String(b.yearMonth).localeCompare(String(a.yearMonth)));
          saveBonusState();
          renderBonusHistory();
          showToast(`Fechamento de ${formatBonusMonthLabel(yearMonth)} salvo no histórico!`);
        });
      }

      function renderBonusHistory() {
        const monthSelect = getElementSafe('bonusHistoryMonthSelect');
        const driverSelect = getElementSafe('bonusHistoryDriverSelect');
        const tbody = getElementSafe('bonusHistoryTableBody');
        const totalEl = getElementSafe('bonusHistoryTotal');
        const ridesEl = getElementSafe('bonusHistoryRides');
        const savedEl = getElementSafe('bonusHistorySavedAt');
        if (!monthSelect || !driverSelect || !tbody) return;

        const history = Array.isArray(bonusState.bonusHistory) ? bonusState.bonusHistory : [];
        const previousMonth = monthSelect.value;
        const months = history.map((item) => item.yearMonth).filter(Boolean).sort().reverse();
        monthSelect.innerHTML = months.length
          ? months.map((month) => `<option value="${month}">${formatBonusMonthLabel(month)}</option>`).join('')
          : '<option value="">Nenhum mês fechado</option>';
        if (months.includes(previousMonth)) monthSelect.value = previousMonth;

        const selectedMonth = monthSelect.value;
        const record = history.find((item) => item.yearMonth === selectedMonth);
        const previousDriver = driverSelect.value;
        const driverRows = record && Array.isArray(record.drivers) ? record.drivers : [];
        const driverOptions = [...new Map(driverRows.map((item) => [String(item.driverId), item])).values()];
        driverSelect.innerHTML = '<option value="all">Todos os motoristas</option>' + driverOptions.map((item) => `<option value="${String(item.driverId).replace(/"/g, '&quot;')}">${String(item.driverName || '').replace(/</g, '&lt;')}</option>`).join('');
        if (driverOptions.some((item) => String(item.driverId) === previousDriver)) driverSelect.value = previousDriver;

        const filtered = driverRows.filter((item) => driverSelect.value === 'all' || String(item.driverId) === driverSelect.value);
        const total = round2(filtered.reduce((sum, item) => sum + Number(item.totalBonus || 0), 0));
        const rides = filtered.reduce((sum, item) => sum + Number(item.rides || 0), 0);
        if (totalEl) totalEl.textContent = formatBRL(total);
        if (ridesEl) ridesEl.textContent = String(rides);
        if (savedEl) savedEl.textContent = record?.savedAt ? `Salvo em ${new Date(record.savedAt).toLocaleString('pt-BR')}` : 'Ainda não há fechamento salvo.';

        if (!record) {
          tbody.innerHTML = '<tr><td colspan="7" class="py-8 px-4 text-center text-xs text-slate-400">Nenhum fechamento mensal salvo. Use “Fechar mês e salvar histórico” para registrar os valores.</td></tr>';
          return;
        }
        if (!filtered.length) {
          tbody.innerHTML = '<tr><td colspan="7" class="py-8 px-4 text-center text-xs text-slate-400">Nenhum motorista encontrado neste filtro.</td></tr>';
          return;
        }
        tbody.innerHTML = filtered.map((item) => {
          const campaigns = Array.isArray(item.campaigns) && item.campaigns.length
            ? item.campaigns.map((camp) => `${String(camp.title || '').replace(/</g, '&lt;')} (${formatBRL(camp.reward)})`).join('<br>')
            : 'Nenhuma';
          return `<tr class="border-b border-slate-100 hover:bg-[#F0F5FF]/50">
            <td class="px-4 py-3"><div class="font-bold text-[#002366]">${String(item.driverName || '').replace(/</g, '&lt;')}</div><span class="text-[10px] text-slate-400">${String(item.token || '')}</span></td>
            <td class="px-4 py-3">${formatBRL(item.gross)}</td>
            <td class="px-4 py-3">${Number(item.rides || 0)}</td>
            <td class="px-4 py-3 text-xs">${campaigns}</td>
            <td class="px-4 py-3">${formatBRL(item.extraBonus)}</td>
            <td class="px-4 py-3 text-xs">${String(item.note || '—').replace(/</g, '&lt;')}</td>
            <td class="px-4 py-3 text-right font-black text-emerald-700">${formatBRL(item.totalBonus)}</td>
          </tr>`;
        }).join('');
      }

      function exportBonusHistoryCsv() {
        const month = getElementSafe('bonusHistoryMonthSelect')?.value || '';
        const driverId = getElementSafe('bonusHistoryDriverSelect')?.value || 'all';
        const record = (bonusState.bonusHistory || []).find((item) => item.yearMonth === month);
        if (!record) {
          showToast('Não há histórico salvo para exportar.', 'error');
          return;
        }
        const rows = (record.drivers || []).filter((item) => driverId === 'all' || String(item.driverId) === driverId);
        const header = 'Mes;Motorista;Token;Faturamento;Corridas;Bonus_Campanhas;Campanhas_Atingidas;Bonus_Extra;Observacao;Total_Bonificacao\n';
        const csvRows = rows.map((item) => [
          record.yearMonth, item.driverName, item.token,
          Number(item.gross || 0).toFixed(2).replace('.', ','), item.rides || 0,
          Number(item.campaignBonus || 0).toFixed(2).replace('.', ','),
          (item.campaigns || []).map((camp) => camp.title).join(' | '),
          Number(item.extraBonus || 0).toFixed(2).replace('.', ','), item.note || '',
          Number(item.totalBonus || 0).toFixed(2).replace('.', ',')
        ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(';')).join('\n');
        const blob = new Blob(['\uFEFF' + header + csvRows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `zippe-car-historico-bonificacoes-${month}.csv`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
        showToast('Histórico de bonificações exportado!');
      }

      function renderBonusProtectionInAdmin() {
        const now = new Date();
        const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const check = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(0, period);
        const gross = Math.max(0, Number(check.revenue || 0));
        const company = round2(gross * 0.13);
        const floor = round2(gross * 0.10);
        const limit = round2(gross * 0.03);
        const used = round2(Number(check.used || 0));
        const remaining = round2(limit - used);
        const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
        setTextSafe('bonusProtectionGross', formatBRL(gross));
        setTextSafe('bonusProtectionCompany', formatBRL(company));
        setTextSafe('bonusProtectionFloor', formatBRL(floor));
        setTextSafe('bonusProtectionLimit', formatBRL(limit));
        setTextSafe('bonusProtectionRemaining', `${remaining < 0 ? '−' : ''}${formatBRL(Math.abs(remaining))}`);
        setTextSafe('bonusProtectionDrivers', formatBRL(ZippeDriverBonusModule.getMonthlyBudgetUsage(period)));
        setTextSafe('bonusProtectionPassengers', formatBRL(ZippePassengerLoyaltyModule.getMonthlyBudgetUsage(period)));
        setTextSafe('bonusProtectionUsed', `${Math.max(0, pct)}%`);
        const progress = getElementSafe('bonusProtectionProgress');
        if (progress) {
          progress.style.width = `${Math.min(100, Math.max(0, pct))}%`;
          progress.className = `h-full rounded-full ${pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`;
        }
        const status = getElementSafe('bonusProtectionStatus');
        if (status) {
          status.textContent = gross <= 0 ? 'FATURAMENTO NÃO LANÇADO' : remaining < 0 ? 'LIMITE ULTRAPASSADO' : pct >= 80 ? 'ATENÇÃO AO LIMITE' : 'MARGEM PROTEGIDA';
          status.className = `rounded-full px-3 py-1 text-[10px] font-black ${gross <= 0 || remaining < 0 ? 'bg-rose-100 text-rose-700' : pct >= 80 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`;
        }
        setTextSafe('bonusProtectionExplanation', gross <= 0
          ? `Não há faturamento registrado para ${period}. O sistema bloqueia novos compromissos até que o faturamento do mês seja lançado.`
          : `De cada R$ 100,00 brutos, R$ 13,00 são receita da Zippê: R$ 10,00 ficam protegidos e até R$ 3,00 podem financiar incentivos. Já comprometido: ${formatBRL(used)} de ${formatBRL(limit)}. ${remaining >= 0 ? `Ainda disponível: ${formatBRL(remaining)}.` : `O orçamento excedeu ${formatBRL(Math.abs(remaining))}; novas premiações serão bloqueadas.`}`);
      }

      function escapeBonusHtml(value) {
        return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      }

      function requestDriverBonusPayout(driverId, campaignId) {
        const driver = ZippeFleetModule.getDrivers().find((item) => String(item.id) === String(driverId));
        if (!driver) {
          showToast('Não foi possível identificar o motorista deste pedido.', 'error');
          return;
        }
        const result = evaluateDriverBonuses(driver).campaignResults.find((item) => String(item.id) === String(campaignId));
        if (!result || !result.achieved) {
          showToast('O pedido só pode ser feito depois que a meta for conquistada.', 'error');
          return;
        }
        const existing = (bonusState.payoutRequests || []).find((item) => String(item.driverId) === String(driverId) && String(item.campaignId) === String(campaignId) && item.status !== 'rejected');
        if (existing) {
          showToast(existing.status === 'paid' ? 'Este prêmio já foi marcado como pago.' : 'Seu pedido desta meta já foi enviado.', 'info');
          return;
        }
        const payoutButton = Array.from(document.querySelectorAll('[data-bonus-payout-button]')).find((button) =>
          String(button.dataset.driverId) === String(driverId) && String(button.dataset.campaignId) === String(campaignId)
        );
        const campaignCard = payoutButton?.closest('.rounded-2xl');
        if (campaignCard) {
          campaignCard.classList.remove('bg-emerald-50/80', 'border-emerald-300');
          campaignCard.classList.add('bg-blue-50', 'border-blue-400');
        }
        const oldModal = getElementSafe('driverBonusPayoutPixModal');
        if (oldModal) oldModal.remove();
        const modal = document.createElement('div');
        modal.id = 'driverBonusPayoutPixModal';
        modal.className = 'fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-4';
        modal.innerHTML = `
          <div class="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-blue-200">
            <div class="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 class="text-lg font-black text-[#002366]">Solicitar saque da bonificação</h3>
                <p class="text-xs text-slate-500 mt-1">${escapeBonusHtml(result.title || 'Meta conquistada')} · ${formatBRL(result.reward)}</p>
              </div>
              <button type="button" onclick="closeDriverBonusPayoutPixModal()" class="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Fechar">✕</button>
            </div>
            <form onsubmit="submitDriverBonusPayout('${escapeBonusHtml(driver.id)}','${escapeBonusHtml(result.id)}'); return false;" class="space-y-3">
              <label class="block text-xs font-extrabold text-[#002366]" for="driverBonusPayoutPixKey">Chave PIX do motorista</label>
              <input id="driverBonusPayoutPixKey" type="text" required maxlength="120" autocomplete="off" placeholder="Digite CPF, e-mail, telefone ou chave aleatória" class="w-full rounded-xl border border-blue-200 px-3 py-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-blue-500" />
              <p class="text-[11px] text-slate-500">Confira a chave antes de enviar. Ela será exibida para a administração junto com o pedido.</p>
              <div class="flex gap-2 pt-1">
                <button type="button" onclick="closeDriverBonusPayoutPixModal()" class="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-extrabold text-slate-600 hover:bg-slate-50">Cancelar</button>
                <button type="submit" class="flex-1 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700">Enviar pedido</button>
              </div>
            </form>
          </div>`;
        document.body.appendChild(modal);
        setTimeout(() => getElementSafe('driverBonusPayoutPixKey')?.focus(), 30);
      }

      function closeDriverBonusPayoutPixModal() {
        const modal = getElementSafe('driverBonusPayoutPixModal');
        if (modal) modal.remove();
      }

      let payoutSubmissionInProgress = false;
      async function submitDriverBonusPayout(driverId, campaignId) {
        if (payoutSubmissionInProgress) return;
        const driver = ZippeFleetModule.getDrivers().find((item) => String(item.id) === String(driverId));
        if (!driver) {
          showToast('Não foi possível identificar o motorista deste pedido.', 'error');
          return;
        }
        const result = evaluateDriverBonuses(driver).campaignResults.find((item) => String(item.id) === String(campaignId));
        const pixKey = String(getElementSafe('driverBonusPayoutPixKey')?.value || '').trim();
        const token = String(ZippeFleetModule.getActiveDriverToken() || '').trim();
        if (!result || !result.achieved || !pixKey || !token) {
          showToast('Não foi possível validar o pedido. Confira a meta, a chave PIX e seu acesso.', 'error');
          return;
        }
        const existing = (bonusState.payoutRequests || []).find((item) => String(item.driverId) === String(driverId) && String(item.campaignId) === String(campaignId) && item.status !== 'rejected');
        if (existing) {
          closeDriverBonusPayoutPixModal();
          showToast('Seu pedido desta meta já foi enviado.', 'info');
          return;
        }
        payoutSubmissionInProgress = true;
        try {
          const response = await ZippeCloudSync.submitDriverPayout(token, result.id, pixKey);
          if (!response || !['submitted', 'already_submitted'].includes(String(response.status || ''))) {
            throw new Error('O Supabase não confirmou o registro do pedido.');
          }
          closeDriverBonusPayoutPixModal();
          await ZippeFleetModule.lookupDriverByToken(token);
          renderBonusAdminSection();
          showToast(response.status === 'already_submitted' ? 'Seu pedido desta meta já está registrado.' : 'Pedido de saque registrado e enviado para a administração!', 'success');
        } catch (error) {
          console.error('Falha ao registrar pedido de saque:', error);
          showToast(error?.message || 'Não foi possível enviar o pedido. Tente novamente quando a conexão estiver estável.', 'error');
        } finally {
          payoutSubmissionInProgress = false;
        }
      }

      function updateDriverBonusPayoutRequest(requestId, status) {
        if (!['paid', 'rejected', 'pending'].includes(status)) return;
        const request = (bonusState.payoutRequests || []).find((item) => String(item.id) === String(requestId));
        if (!request) return;
        request.status = status;
        request.updatedAt = new Date().toISOString();
        saveBonusState();
        renderBonusAdminSection();
        if (ZippeFleetModule.getActiveDriverToken()) ZippeFleetModule.lookupDriverByToken(ZippeFleetModule.getActiveDriverToken());
        showToast(status === 'paid' ? 'Pedido marcado como pago.' : status === 'rejected' ? 'Pedido recusado.' : 'Pedido reaberto.', 'success');
      }

      function renderBonusPayoutRequestsAdmin() {
        const container = getElementSafe('bonusPayoutRequestsAdminList');
        const badge = getElementSafe('bonusPayoutPendingCount');
        if (!container) return;
        const requests = Array.isArray(bonusState.payoutRequests) ? bonusState.payoutRequests.slice().sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))) : [];
        const pending = requests.filter((item) => item.status === 'pending').length;
        if (badge) badge.textContent = `${pending} pendente${pending === 1 ? '' : 's'}`;
        if (!requests.length) {
          container.innerHTML = '<p class="text-xs text-slate-400">Nenhum pedido de saque recebido.</p>';
          return;
        }
        const statusInfo = {
          pending: { label: 'Aguardando análise', cls: 'bg-amber-100 text-amber-800' },
          paid: { label: 'Pago', cls: 'bg-emerald-100 text-emerald-800' },
          rejected: { label: 'Recusado', cls: 'bg-rose-100 text-rose-700' }
        };
        container.innerHTML = requests.map((item) => {
          const info = statusInfo[item.status] || statusInfo.pending;
          const requestedAt = item.requestedAt ? new Date(item.requestedAt).toLocaleString('pt-BR') : 'Data não informada';
          const actions = item.status === 'pending'
            ? `<div class="flex flex-wrap gap-2"><button type="button" onclick="updateDriverBonusPayoutRequest('${escapeBonusHtml(item.id)}','paid')" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">Marcar como pago</button><button type="button" onclick="updateDriverBonusPayoutRequest('${escapeBonusHtml(item.id)}','rejected')" class="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">Recusar</button></div>`
            : `<button type="button" onclick="updateDriverBonusPayoutRequest('${escapeBonusHtml(item.id)}','pending')" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold">Reabrir pedido</button>`;
          return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><strong class="text-sm text-[#002366]">${escapeBonusHtml(item.driverName)}</strong><span class="px-2 py-0.5 rounded-md text-[10px] font-black ${info.cls}">${info.label}</span></div><p class="text-xs text-slate-600 mt-1">${escapeBonusHtml(item.campaignTitle)} · <strong>${formatBRL(item.amount)}</strong></p><p class="text-xs text-blue-800 mt-1"><strong>PIX:</strong> ${escapeBonusHtml(item.pixKey || 'Não informado')}</p><p class="text-[10px] text-slate-400 mt-1">Solicitado em ${requestedAt}${item.updatedAt ? ` · Atualizado em ${new Date(item.updatedAt).toLocaleString('pt-BR')}` : ''}</p></div>${actions}</div>`;
        }).join('');
      }

      function renderBonusAdminSection() {
        renderBonusProtectionInAdmin();
        renderBonusPayoutRequestsAdmin();
        const drivers = ZippeFleetModule.getDrivers();
        renderNewCampaignDriversCheckboxes();
        let totalPayout = 0;
        let winnersCount = 0;

        drivers.forEach((drv) => {
          const b = evaluateDriverBonuses(drv);
          totalPayout = round2(totalPayout + b.totalBonus);
          if (b.totalBonus > 0) winnersCount++;
        });

        const activeCampaignsCount = (bonusState.campaigns || []).filter((c) => c.active).length;
        const avgWinner = winnersCount > 0 ? round2(totalPayout / winnersCount) : 0;

        setTextSafe('bonusKpiTotalPayout', formatBRL(totalPayout));
        setTextSafe('bonusKpiWinnersCount', String(winnersCount));
        setTextSafe('bonusKpiActiveRules', String(activeCampaignsCount));
        setTextSafe('bonusKpiAvgPerWinner', formatBRL(avgWinner));

        const campListEl = getElementSafe('bonusCampaignsAdminList');
        if (campListEl) {
          if (!bonusState.campaigns || bonusState.campaigns.length === 0) {
            campListEl.innerHTML = `<p class="text-xs text-slate-400 italic">Nenhuma campanha cadastrada. Crie uma campanha ao lado.</p>`;
          } else {
            campListEl.innerHTML = bonusState.campaigns
              .map((camp) => {
                const pInfo = evaluateBonusCampaignPeriod(camp);
                const isSelectedMode = camp.targetMode === 'selected';
                const assignedIds = Array.isArray(camp.targetDriverIds) ? camp.targetDriverIds : [];
                const statusBadge = !camp.active
                  ? `<span class="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 text-[10px] font-black">Pausada</span>`
                  : pInfo.status === 'upcoming'
                  ? `<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black">${pInfo.badgeText}</span>`
                  : pInfo.status === 'expired'
                  ? `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-black">${pInfo.badgeText}</span>`
                  : `<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black">${pInfo.badgeText}</span>`;

                const audienceBadge = isSelectedMode
                  ? `<span class="px-2 py-0.5 rounded-md bg-[#002366] text-white text-[10px] font-black">🎯 Exclusiva (${assignedIds.length} mot.)</span>`
                  : `<span class="px-2 py-0.5 rounded-md bg-blue-100 text-[#0066CC] text-[10px] font-black">👥 Toda a Frota</span>`;

                const driversSelectorHtml = isSelectedMode
                  ? `<div class="pt-2 border-t border-blue-200/70 space-y-1.5">
                      <span class="block text-[10px] font-extrabold uppercase text-slate-500">Motoristas que visualizam esta meta:</span>
                      <div class="flex flex-wrap gap-1.5">
                        ${drivers
                          .map((drv) => {
                            const checked = assignedIds.includes(drv.id);
                            return `
                              <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-[#002366] text-white border-[#002366]'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
                              }">
                                <input
                                  type="checkbox"
                                  ${checked ? 'checked' : ''}
                                  onchange="toggleCampaignDriverAssignment('${camp.id}', '${drv.id}', this.checked)"
                                  class="w-3 h-3 rounded"
                                />
                                <span>${drv.name}</span>
                              </label>
                            `;
                          })
                          .join('')}
                      </div>
                    </div>`
                  : '';

                return `
                <div class="rounded-2xl p-3.5 border ${camp.active ? 'bg-[#F0F5FF]/80 border-blue-200' : 'bg-slate-50 border-slate-200 opacity-75'} space-y-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <label class="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          ${camp.active ? 'checked' : ''}
                          onchange="updateBonusCampaignField('${camp.id}', 'active', this.checked)"
                          class="w-4 h-4 rounded border-blue-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span class="text-xs font-extrabold ${camp.active ? 'text-[#002366]' : 'text-slate-500'}">
                          ${camp.active ? 'Ativa' : 'Pausada'}
                        </span>
                      </label>
                      ${audienceBadge}
                      ${statusBadge}
                    </div>
                    <div class="flex items-center gap-2">
                      <select
                        onchange="updateBonusCampaignField('${camp.id}', 'targetMode', this.value)"
                        class="rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-extrabold text-[#002366] cursor-pointer"
                      >
                        <option value="all" ${!isSelectedMode ? 'selected' : ''}>Todos os motoristas</option>
                        <option value="selected" ${isSelectedMode ? 'selected' : ''}>Motorista(s) específico(s)</option>
                      </select>
                      <button
                        type="button"
                        onclick="removeBonusCampaign('${camp.id}')"
                        class="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      value="${String(camp.title || '').replace(/"/g, '&quot;')}"
                      onchange="updateBonusCampaignField('${camp.id}', 'title', this.value)"
                      class="sm:col-span-5 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-[#002366]"
                    />
                    <div class="sm:col-span-4 flex items-center gap-1 bg-white rounded-xl border border-blue-200 px-2.5 py-1.5">
                      <span class="text-[10px] font-bold text-slate-500">${camp.metric === 'rides' ? 'Meta cor.:' : 'Meta R$:'}</span>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        value="${camp.target}"
                        onchange="updateBonusCampaignField('${camp.id}', 'target', this.value)"
                        class="w-full text-right text-xs font-extrabold text-[#002366] focus:outline-none"
                      />
                    </div>
                    <div class="sm:col-span-3 flex items-center gap-1 bg-white rounded-xl border border-emerald-300 px-2.5 py-1.5">
                      <span class="text-[10px] font-bold text-emerald-700">Bônus R$:</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value="${Number(camp.reward || 0).toFixed(2)}"
                        onchange="updateBonusCampaignField('${camp.id}', 'reward', this.value)"
                        class="w-full text-right text-xs font-black text-emerald-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-blue-200/70">
                    <div class="flex items-center justify-between gap-2 bg-white rounded-xl border border-blue-200 px-2.5 py-1.5">
                      <label class="text-[10px] font-extrabold uppercase text-slate-500 shrink-0">Início:</label>
                      <input
                        type="date"
                        value="${String(camp.startDate || '')}"
                        onchange="updateBonusCampaignField('${camp.id}', 'startDate', this.value)"
                        class="text-xs font-bold text-[#002366] focus:outline-none"
                      />
                    </div>
                    <div class="flex items-center justify-between gap-2 bg-white rounded-xl border border-blue-200 px-2.5 py-1.5">
                      <label class="text-[10px] font-extrabold uppercase text-slate-500 shrink-0">Final:</label>
                      <input
                        type="date"
                        value="${String(camp.endDate || '')}"
                        onchange="updateBonusCampaignField('${camp.id}', 'endDate', this.value)"
                        class="text-xs font-bold text-[#002366] focus:outline-none"
                      />
                    </div>
                  </div>

                  ${driversSelectorHtml}
                </div>
              `;
              })
              .join('');
          }
        }

        const tbody = getElementSafe('adminBonusDriversTableBody');
        if (tbody) {
          if (drivers.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="py-8 px-4 text-center text-xs text-slate-400">Nenhum motorista ativo na frota.</td></tr>`;
          } else {
            tbody.innerHTML = drivers
              .map((drv) => {
                const b = evaluateDriverBonuses(drv);
                const achievedList = b.campaignResults.filter((c) => c.achieved);
                const badgesHtml =
                  achievedList.length > 0
                    ? achievedList
                        .map(
                          (c) =>
                            `<span class="inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 mr-1 mb-1">🏆 ${c.title} (+${formatBRL(c.reward)})</span>`
                        )
                        .join('')
                    : `<span class="text-[11px] text-slate-400">Nenhuma meta atingida ainda</span>`;

                return `
                  <tr class="hover:bg-[#F0F5FF]/50 transition-colors">
                    <td class="py-3.5 px-4">
                      <div class="font-extrabold text-[#002366]">${drv.name}</div>
                      <span class="font-mono text-[11px] font-bold text-[#0066CC]">${drv.token}</span>
                    </td>
                    <td class="py-3.5 px-4 font-extrabold text-slate-800">${formatBRL(drv.currGross)}</td>
                    <td class="py-3.5 px-4">
                      <span class="inline-flex items-center rounded-lg bg-blue-50 border border-blue-100 px-3 py-1.5 text-xs font-black text-[#0066CC]">${b.rides}</span>
                    </td>
                    <td class="py-3.5 px-4 max-w-xs">${badgesHtml}</td>
                    <td class="py-3.5 px-4">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value="${b.extraAmount > 0 ? b.extraAmount.toFixed(2) : ''}"
                        placeholder="0,00"
                        onchange="updateDriverBonusField('${drv.id}', 'extraAmount', this.value)"
                        class="w-24 rounded-lg border border-emerald-200 bg-emerald-50/40 px-2.5 py-1.5 text-xs font-extrabold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                      />
                    </td>
                    <td class="py-3.5 px-4">
                      <input
                        type="text"
                        value="${b.note.replace(/"/g, '&quot;')}"
                        placeholder="Ex: Zero cancelamentos"
                        onchange="updateDriverBonusField('${drv.id}', 'note', this.value)"
                        class="w-40 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0066CC] focus:bg-white"
                      />
                    </td>
                    <td class="py-3.5 px-4 text-right">
                      <span class="inline-block px-3 py-1 rounded-xl text-xs sm:text-sm font-black ${
                        b.totalBonus > 0 ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-100 text-slate-500'
                      }">
                        ${formatBRL(b.totalBonus)}
                      </span>
                    </td>
                  </tr>
                `;
              })
              .join('');
          }
        }
        renderBonusHistory();
      }

      function renderDriverBonusCard(driver) {
        const card = getElementSafe('drvBonusProgramCard');
        const listEl = getElementSafe('drvBonusCampaignsList');
        const extraBanner = getElementSafe('drvExtraBonusBanner');
        if (!card || !listEl) return;

        const b = evaluateDriverBonuses(driver);
        if (b.campaignResults.length === 0 && b.extraAmount <= 0) {
          card.classList.add('hidden');
          return;
        }

        setTextSafe('drvBonusTotalBadge', `Bônus Acumulado: ${formatBRL(b.totalBonus)}`);

        if (extraBanner) {
          if (b.extraAmount > 0) {
            setTextSafe('drvExtraBonusNoteText', b.note || 'Bonificação especial concedida pela central Zippê Car');
            setTextSafe('drvExtraBonusValueText', `+ ${formatBRL(b.extraAmount)}`);
            extraBanner.classList.remove('hidden');
          } else {
            extraBanner.classList.add('hidden');
          }
        }

        listEl.innerHTML = b.campaignResults
          .map((c) => {
            const pInfo = c.periodInfo || evaluateBonusCampaignPeriod(c);
            const currentLabel =
              c.metric === 'rides'
                ? `${c.currentVal} / ${c.target} corridas`
                : `${formatBRL(c.currentVal)} / ${formatBRL(c.target)}`;

            let missingLabel = c.achieved
              ? 'Meta conquistada!'
              : c.metric === 'rides'
              ? `Faltam ${Math.ceil(c.missing)} corridas`
              : `Falta ${formatBRL(c.missing)}`;

            if (pInfo.status === 'upcoming') {
              missingLabel = `Inicia em ${pInfo.startBr}`;
            } else if (pInfo.status === 'expired' && !c.achieved) {
              missingLabel = `Campanha encerrada em ${pInfo.endBr}`;
            }

            const periodTagHtml = pInfo.periodLabel
              ? `<span class="inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  pInfo.status === 'upcoming'
                    ? 'bg-amber-100 text-amber-800'
                    : pInfo.status === 'expired'
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-white text-[#0066CC] border border-blue-200'
                }">📅 Período: ${pInfo.periodLabel}</span>`
              : '';

            const exclusiveTagHtml =
              c.targetMode === 'selected'
                ? `<span class="inline-block mt-1 ml-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-[#002366] text-white">🎯 Meta Exclusiva</span>`
                : '';
            const payoutRequest = (bonusState.payoutRequests || []).find((item) => String(item.driverId) === String(driver.id) && String(item.campaignId) === String(c.id) && item.status !== 'rejected');
            const payoutActionHtml = c.achieved
              ? payoutRequest
                ? `<div class="mt-2 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] font-extrabold ${payoutRequest.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}">${payoutRequest.status === 'paid' ? '✓ Prêmio pago' : '✓ Pedido de saque enviado'}</div>`
                : `<button type="button" onclick="requestDriverBonusPayout('${escapeBonusHtml(driver.id)}','${escapeBonusHtml(c.id)}')" data-bonus-payout-button="1" data-driver-id="${escapeBonusHtml(driver.id)}" data-campaign-id="${escapeBonusHtml(c.id)}" class="mt-2 inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-[11px] font-extrabold text-white shadow-sm">Solicitar saque</button>`
              : '';

            return `
              <div class="rounded-2xl p-3.5 border ${
                c.achieved && payoutRequest && payoutRequest.status !== 'paid'
                  ? 'bg-blue-50 border-blue-400'
                  : c.achieved
                  ? 'bg-emerald-50/80 border-emerald-300'
                  : pInfo.status === 'expired'
                  ? 'bg-slate-50 border-slate-200 opacity-80'
                  : 'bg-[#F0F5FF]/70 border-blue-200'
              } space-y-2">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span class="text-xs font-black text-[#002366]">${c.title}</span>
                    <p class="text-[11px] text-slate-600">${c.description || ''}</p>
                    ${periodTagHtml}${exclusiveTagHtml}
                  </div>
                  <span class="px-2.5 py-1 rounded-lg text-xs font-black ${
                    c.achieved ? 'bg-emerald-600 text-white' : 'bg-white text-[#0066CC] border border-blue-200'
                  }">
                    ${c.achieved ? `✅ Ganhou ${formatBRL(c.reward)}` : `Prêmio: ${formatBRL(c.reward)}`}
                  </span>
                </div>

                <div class="w-full h-2.5 bg-white rounded-full overflow-hidden border border-slate-200">
                  <div
                    class="h-full rounded-full transition-all duration-500 ${c.achieved && payoutRequest && payoutRequest.status !== 'paid' ? 'bg-blue-600' : c.achieved ? 'bg-emerald-600' : 'bg-[#0066CC]'}"
                    style="width: ${c.progressPct.toFixed(1)}%"
                  ></div>
                </div>

                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span class="text-slate-600">${currentLabel}</span>
                  <span class="${
                    c.achieved
                      ? 'text-emerald-700'
                      : pInfo.status === 'expired'
                      ? 'text-rose-600'
                      : pInfo.status === 'upcoming'
                      ? 'text-amber-700'
                      : 'text-[#0066CC]'
                  }">${missingLabel}</span>
                </div>
                ${payoutActionHtml}
              </div>
            `;
          })
          .join('');

        card.classList.remove('hidden');
      }

      function createCampaignFromAI({ title, target = 20, reward = 1, description = '', startDate = '', endDate = '' } = {}) {
        const drivers = ZippeFleetModule.getDrivers();
        if (!drivers.length) return { ok: false, reason: 'Não há motoristas cadastrados para receber a campanha.' };
        const safeReward = round2(Math.max(0, Number(reward || 0)));
        const exposure = round2(safeReward * drivers.length);
        const budgetCheck = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(exposure);
        if (!budgetCheck.allowed) return { ok: false, reason: budgetCheck.reason };
        const campaign = {
          id: `camp-ai-${Date.now()}`, title: String(title || 'Campanha Inteligente Zippê'),
          metric: 'rides', target: Math.max(1, Math.floor(Number(target || 20))), reward: safeReward,
          description: String(description || 'Campanha criada pelo gestor.'),
          startDate, endDate, targetMode: 'all', targetDriverIds: [], active: true, createdBy: 'zippe-ai'
        };
        bonusState.campaigns.push(campaign);
        saveBonusState();
        renderBonusAdminSection();
        const token = ZippeFleetModule.getActiveDriverToken();
        if (token) ZippeFleetModule.lookupDriverByToken(token);
        return { ok: true, campaign, exposure };
      }

      function getMonthlyBudgetUsage(yearMonth = '') {
        const drivers = ZippeFleetModule.getDrivers();
        const period = String(yearMonth || '');
        const campaigns = (bonusState.campaigns || []).filter((camp) => {
          if (!camp || !camp.active) return false;
          if (!period) return true;
          const start = String(camp.startDate || '').slice(0, 7);
          const end = String(camp.endDate || '').slice(0, 7);
          return (!start || start <= period) && (!end || end >= period);
        });
        const reserved = campaigns.reduce((sum, camp) => {
          const eligible = camp.targetMode === 'selected'
            ? (Array.isArray(camp.targetDriverIds) ? camp.targetDriverIds.length : 0)
            : drivers.length;
          return sum + round2(Number(camp.reward || 0) * Math.max(0, eligible));
        }, 0);
        const earned = drivers.reduce((sum, driver) => sum + evaluateDriverBonuses(driver).campaignsTotal, 0);
        const currentPeriod = getCurrentBonusMonth();
        const extras = Object.values(bonusState.driverExtras || {}).reduce((sum, rec) => {
          if (!rec || !Number.isFinite(Number(rec.extraAmount))) return sum;
          const extraPeriod = String(rec.yearMonth || currentPeriod);
          return extraPeriod === (period || currentPeriod) ? sum + Math.max(0, Number(rec.extraAmount || 0)) : sum;
        }, 0);
        return round2(Math.max(reserved, earned) + extras);
      }

      return {
        hydrateRemoteState,
        getBonusHistory: () => Array.isArray(bonusState.bonusHistory) ? bonusState.bonusHistory : [],
        syncPublicRideCounts,
        createCampaignFromAI,
        getMonthlyBudgetUsage,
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
        renderBonusAdminSection,
        renderDriverBonusCard,
        requestDriverBonusPayout,
        updateDriverBonusPayoutRequest,
        closeDriverBonusPayoutPixModal,
        submitDriverBonusPayout
      };
    })();
