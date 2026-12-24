/* Zippê Car — Fidelidade, pontos e resgates dos passageiros. Ordem de carregamento definida em index.html. */
    // 5. MÓDULO ISOLADO DE FIDELIDADE, METAS E RESGATES DOS PASSAGEIROS
    //    (Com Proteção Automática de Margem Líquida: Piso ≥10% sobre 13% Bruto)
    // =====================================================================
    const ZippePassengerLoyaltyModule = (() => {
      const PASSENGER_STORAGE_KEY = 'zippe_car_passengers_v4';
      let memoryPassengerState = null;
      let activePassengerToken = null;
      let manualCostOverride = false;

      function getMarginProtectionMetrics(stateObj = passengerState) {
        const grossFeePct = Math.max(1, Number(stateObj?.repasseMarginPct ?? 13));
        const minNetProfitPct = Math.min(grossFeePct - 0.5, Math.max(0.5, Number(stateObj?.minNetProfitPct ?? 10)));
        const safeRewardBudgetPct = round2(Math.max(0.5, grossFeePct - minNetProfitPct));
        const pointValueBrl = Math.max(0.01, Number(stateObj?.pointValueBrl ?? 0.03));

        const requiredGrossPerRewardBrl = round2(1 / (safeRewardBudgetPct / 100));
        const maxSafePointsPerGrossBrl = (safeRewardBudgetPct / 100) / pointValueBrl;
        const maxSafeMultiplierOnRepasse = maxSafePointsPerGrossBrl / (grossFeePct / 100);

        return {
          grossFeePct,
          minNetProfitPct,
          safeRewardBudgetPct,
          pointValueBrl,
          requiredGrossPerRewardBrl,
          maxSafePointsPerGrossBrl,
          maxSafeMultiplierOnRepasse
        };
      }

      function computeProtectedMinPointsForBenefit(benefitBrl, stateObj = passengerState) {
        const benefit = Math.max(0.5, Number(benefitBrl || 0));
        const m = getMarginProtectionMetrics(stateObj);
        const rawPoints = benefit / m.pointValueBrl;
        return Math.max(10, Math.ceil(rawPoints / 5) * 5);
      }

      function evaluateRewardFinancialHealth(reward, stateObj = passengerState) {
        const m = getMarginProtectionMetrics(stateObj);
        const benefitBrl = Math.max(0.5, Number(reward?.benefitBrl || 5));
        const costPts = Math.max(1, Number(reward?.cost || 100));
        const welcomePts = Math.max(0, Number(stateObj?.welcomePoints ?? 15));

        const ptsFromRides = Math.max(1, costPts - welcomePts);
        const effectivePointsPerGrossBrl = Math.min(
          m.maxSafePointsPerGrossBrl,
          ((m.grossFeePct / 100) * Math.min(Number(stateObj?.repasseMultiplier ?? 10), m.maxSafeMultiplierOnRepasse))
        );
        const estimatedGrossGenerated = effectivePointsPerGrossBrl > 0
          ? round2(ptsFromRides / effectivePointsPerGrossBrl)
          : round2(costPts * m.pointValueBrl * m.requiredGrossPerRewardBrl);

        const grossCompanyFee = round2(estimatedGrossGenerated * (m.grossFeePct / 100));
        const netCompanyProfit = round2(grossCompanyFee - benefitBrl);
        const realizedNetMarginPct = estimatedGrossGenerated > 0
          ? round2((netCompanyProfit / estimatedGrossGenerated) * 100)
          : 0;

        const minSafePoints = computeProtectedMinPointsForBenefit(benefitBrl, stateObj);
        const isSafe = costPts >= minSafePoints && realizedNetMarginPct >= m.minNetProfitPct - 0.1;

        return {
          benefitBrl,
          costPts,
          minSafePoints,
          estimatedGrossGenerated,
          grossCompanyFee,
          netCompanyProfit,
          realizedNetMarginPct,
          isSafe
        };
      }

      function createDefaultPassengerState() {
        return {
          officialAppUrl: 'https://wa.me/5518991598358?text=Ol%C3%A1!%20Quero%20o%20link%20para%20baixar%20o%20app%20da%20Zipp%C3%AA%20Car',
          welcomePoints: 15,
          pointValidityDays: 30,
          calcMode: 'tiers',
          repasseMarginPct: 13,
          minNetProfitPct: 10,
          pointValueBrl: 0.03,
          repasseMultiplier: 7.5,
          valueTiers: [
            { minVal: 10, points: 5 },
            { minVal: 15, points: 14 },
            { minVal: 25, points: 24 },
            { minVal: 40, points: 38 }
          ],
          participationRules:
            '1. Faça seu cadastro informando o mesmo Nome Completo utilizado no aplicativo Zippê Car.\n2. Baixe o aplicativo oficial no botão ao lado e realize suas corridas normalmente.\n3. A cada atualização da central, suas corridas finalizadas somam pontos proporcionais ao valor da viagem (corridas maiores geram mais pontos!).\n4. Troque seus pontos acumulados por descontos e corridas grátis.',
          processedRideIds: [],
          driverRideLedger: [],
          rewards: [
            { id: 'rew-5', title: 'R$ 5,00 de Desconto na Próxima Corrida', benefitBrl: 5, cost: 170, startDate: '', endDate: '', active: true },
            { id: 'rew-10', title: 'R$ 10,00 de Bônus em Viagem Zippê Car', benefitBrl: 10, cost: 335, startDate: '', endDate: '', active: true },
            { id: 'rew-free', title: '1 Corrida Grátis Urbana (até R$ 15,00)', benefitBrl: 15, cost: 500, startDate: '', endDate: '', active: true }
          ],
          redemptionRequests: [],
          passengers: []
        };
      }

      function loadPassengerState() {
        if (memoryPassengerState) return memoryPassengerState;
        memoryPassengerState = createDefaultPassengerState();
        return memoryPassengerState;
      }

      function hydrateRemoteState(data) {
        if (!data || typeof data !== 'object') return;
        const def = createDefaultPassengerState();
        passengerState = { ...def, ...data, passengers: Array.isArray(data.passengers) ? data.passengers : [], rewards: Array.isArray(data.rewards) ? data.rewards : def.rewards, redemptionRequests: Array.isArray(data.redemptionRequests) ? data.redemptionRequests : [], processedRideIds: Array.isArray(data.processedRideIds) ? data.processedRideIds : [], driverRideLedger: Array.isArray(data.driverRideLedger) ? data.driverRideLedger : [] };
        memoryPassengerState = passengerState;
      }

      function getPassengerPointValidityDays(stateObj = passengerState) {
        const n = Number(stateObj?.pointValidityDays || 30);
        return [30, 60, 90].includes(n) ? n : 30;
      }

      function addDaysIso(baseIso, days) {
        const d = baseIso ? new Date(`${baseIso}T12:00:00`) : new Date();
        d.setDate(d.getDate() + Number(days || 60));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }

      function ensurePassengerPointLots(pax) {
        if (!pax) return [];
        if (!Array.isArray(pax.pointLots)) {
          const legacyPoints = Math.max(0, Number(pax.points || 0));
          pax.pointLots = legacyPoints > 0 ? [{
            id: `legacy-${pax.id || Date.now()}`,
            points: legacyPoints,
            creditedAtISO: getTodayIsoLocal(),
            expiresAtISO: addDaysIso(getTodayIsoLocal(), getPassengerPointValidityDays()),
            source: 'Saldo anterior (migração)'
          }] : [];
        }
        const lotsTotal = pax.pointLots.reduce((sum, lot) => sum + Math.max(0, Number(lot.points || 0)), 0);
        const balance = Math.max(0, Number(pax.points || 0));
        if (balance > lotsTotal) {
          pax.pointLots.push({
            id: `legacy-adjust-${Date.now()}-${Math.floor(Math.random()*1000)}`,
            points: balance - lotsTotal,
            creditedAtISO: getTodayIsoLocal(),
            expiresAtISO: addDaysIso(getTodayIsoLocal(), getPassengerPointValidityDays()),
            source: 'Ajuste de saldo anterior'
          });
        } else if (lotsTotal > balance) {
          let excess = lotsTotal - balance;
          pax.pointLots.sort((a,b) => String(a.expiresAtISO || '').localeCompare(String(b.expiresAtISO || '')));
          for (const lot of pax.pointLots) {
            const take = Math.min(excess, Math.max(0, Number(lot.points || 0)));
            lot.points = Math.max(0, Number(lot.points || 0) - take);
            excess -= take;
            if (excess <= 0) break;
          }
        }
        return pax.pointLots;
      }

      function creditPassengerPoints(pax, points, source, creditedDateISO = getTodayIsoLocal()) {
        const amount = Math.max(0, Math.floor(Number(points || 0)));
        if (!pax || !amount) return null;
        ensurePassengerPointLots(pax);
        const validity = getPassengerPointValidityDays();
        const lot = {
          id: `pts-${Date.now()}-${Math.floor(Math.random()*10000)}`,
          points: amount,
          creditedAtISO: creditedDateISO || getTodayIsoLocal(),
          expiresAtISO: addDaysIso(creditedDateISO || getTodayIsoLocal(), validity),
          validityDays: validity,
          source: String(source || 'Crédito de pontos')
        };
        pax.pointLots.push(lot);
        pax.points = Number(pax.points || 0) + amount;
        return lot;
      }

      function expirePassengerPoints(pax, todayISO = getTodayIsoLocal()) {
        if (!pax) return 0;
        const lots = ensurePassengerPointLots(pax);
        let expired = 0;
        lots.forEach(lot => {
          if (Number(lot.points || 0) > 0 && lot.expiresAtISO && lot.expiresAtISO < todayISO) {
            expired += Number(lot.points || 0);
            lot.points = 0;
          }
        });
        if (expired > 0) {
          pax.points = Math.max(0, Number(pax.points || 0) - expired);
          pax.history = Array.isArray(pax.history) ? pax.history : [];
          pax.history.unshift({
            date: new Date().toLocaleDateString('pt-BR'),
            label: 'Pontos expirados por prazo de validade',
            delta: `-${expired} pts`
          });
        }
        return expired;
      }

      function spendPassengerPoints(pax, points) {
        const amount = Math.max(0, Math.floor(Number(points || 0)));
        if (!pax || Number(pax.points || 0) < amount) return false;
        const lots = ensurePassengerPointLots(pax);
        lots.sort((a,b) => String(a.expiresAtISO || '9999-12-31').localeCompare(String(b.expiresAtISO || '9999-12-31')));
        let remaining = amount;
        for (const lot of lots) {
          const available = Math.max(0, Number(lot.points || 0));
          const used = Math.min(available, remaining);
          lot.points = available - used;
          remaining -= used;
          if (remaining <= 0) break;
        }
        pax.points = Math.max(0, Number(pax.points || 0) - amount);
        return true;
      }

      function expireAllPassengerPoints() {
        let changed = false;
        (passengerState.passengers || []).forEach(pax => {
          if (!Array.isArray(pax.pointLots)) changed = true;
          if (expirePassengerPoints(pax) > 0) changed = true;
        });
        if (changed) savePassengerState();
      }

      function getPassengerNextPointExpiry(pax) {
        const lots = ensurePassengerPointLots(pax);
        const next = lots
          .filter(lot => Number(lot.points || 0) > 0 && lot.expiresAtISO)
          .sort((a, b) => String(a.expiresAtISO).localeCompare(String(b.expiresAtISO)))[0];
        return next || null;
      }

      async function clearPassengerSimulationHistory() {
        const confirmed = window.confirm(
          'Deseja apagar os passageiros cadastrados, saldos e históricos de pontos, solicitações de resgate e IDs de corridas já pontuadas?\n\nAs regras, campanhas, prêmios cadastrados e a contagem independente dos motoristas serão preservados.'
        );
        if (!confirmed) return false;

        try {
          await ZippeCloudSync.clearPassengerRegistry();
          passengerState.passengers = [];
          passengerState.redemptionRequests = [];
          passengerState.processedRideIds = [];
          savePassengerState();
        } catch (error) {
          console.error('Falha ao limpar cadastros de passageiros na nuvem:', error);
          showToast('Não foi possível confirmar a limpeza na nuvem. Nenhum cadastro foi removido da tela.', 'error');
          return false;
        }

        const ridesTextarea = getElementSafe('paxRidesRawTextarea');
        if (ridesTextarea) ridesTextarea.value = '';
        const clientsTextarea = getElementSafe('paxClientsRawTextarea');
        if (clientsTextarea) clientsTextarea.value = '';
        const ridesFileStatus = getElementSafe('paxRidesFileStatus');
        if (ridesFileStatus) ridesFileStatus.textContent = 'Nenhum arquivo selecionado.';
        const clientsFileStatus = getElementSafe('paxClientsFileStatus');
        if (clientsFileStatus) clientsFileStatus.textContent = 'Nenhum arquivo selecionado.';

        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast('Histórico dos passageiros apagado. Regras e prêmios foram preservados.');
        return true;
      }

      function savePassengerState(target = passengerState) {
        memoryPassengerState = target;
        ZippeCloudSync.save('passenger_loyalty', target);
      }

      function normalizeLedgerDriverName(value) {
        return normalizeText(String(value || ''))
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }

      function parseLedgerDateToIso(rawDate) {
        const value = String(rawDate || '').trim();
        let match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/);
        if (match) return `${match[1]}-${match[2]}-${match[3]}`;
        match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+.*)?$/);
        if (match) return `${match[3]}-${match[2]}-${match[1]}`;
        return '';
      }

      function findFleetDriverForRide(driverName) {
        const key = normalizeLedgerDriverName(driverName);
        if (!key) return null;
        const drivers = ZippeFleetModule.getDrivers();
        const exact = drivers.filter((driver) => normalizeLedgerDriverName(driver.name) === key);
        if (exact.length === 1) return exact[0];
        if (exact.length > 1) return null;

        // Mantém a correspondência por prefixo e também aceita nomes abreviados
        // (por exemplo, quando o relatório omite um nome do meio), desde que
        // todos os termos informados correspondam em ordem a um único motorista.
        const reportTokens = key.split(' ').filter(Boolean);
        const isOrderedTokenMatch = (shorter, longer) => {
          if (shorter.length < 2 || shorter[0] !== longer[0]) return false;
          let position = 0;
          for (const token of shorter) {
            const foundAt = longer.indexOf(token, position);
            if (foundAt < 0) return false;
            position = foundAt + 1;
          }
          return true;
        };
        const matches = drivers.filter((driver) => {
          const candidate = normalizeLedgerDriverName(driver.name);
          if (!candidate) return false;
          if (key.startsWith(candidate + ' ') || candidate.startsWith(key + ' ')) return true;
          const fleetTokens = candidate.split(' ').filter(Boolean);
          return reportTokens.length <= fleetTokens.length
            ? isOrderedTokenMatch(reportTokens, fleetTokens)
            : isOrderedTokenMatch(fleetTokens, reportTokens);
        });
        return matches.length === 1 ? matches[0] : null;
      }

      function recordDriverRidesFromReport(parsedRows) {
        passengerState.driverRideLedger = Array.isArray(passengerState.driverRideLedger)
          ? passengerState.driverRideLedger
          : [];
        let changed = 0;
        (Array.isArray(parsedRows) ? parsedRows : []).forEach((row) => {
          const rideId = String(row?.rideId || '').trim();
          if (!rideId) return;

          const status = normalizeText(row.statusRaw || '');
          const isCanceled = /cancelad|recusad|nao atendid|estornad/.test(status);
          const isCompleted = /finalizad|concluid/.test(status);
          if (isCanceled || !isCompleted) return;

          // A coluna Motorista identifica quem executou a corrida.
          // A contagem do motorista não depende do campo Passageiro.
          const driverNameFromReport = String(row.driverNameFromReport || row.driverName || '').trim();
          const driver = findFleetDriverForRide(driverNameFromReport);
          const rideDateISO = parseLedgerDateToIso(row.rideDate);
          if (!driver || !rideDateISO) return;

          const existingIndex = passengerState.driverRideLedger.findIndex(
            (ride) => String(ride.rideId || '').trim() === rideId
          );
          const nextRecord = {
            rideId,
            driverId: String(driver.id),
            driverName: String(driver.name || driverNameFromReport || ''),
            rideDateISO,
            rideValue: round2(Number(row.rideValue || 0)),
            source: 'bonus_passageiros',
            recordedAtISO: new Date().toISOString()
          };

          if (existingIndex >= 0) {
            const previous = passengerState.driverRideLedger[existingIndex];
            const needsRepair =
              String(previous.driverId || '') !== nextRecord.driverId ||
              normalizeLedgerDriverName(previous.driverName || '') !== normalizeLedgerDriverName(nextRecord.driverName) ||
              String(previous.rideDateISO || '') !== nextRecord.rideDateISO;
            if (needsRepair) {
              passengerState.driverRideLedger[existingIndex] = { ...previous, ...nextRecord };
              changed++;
            }
            return;
          }

          passengerState.driverRideLedger.push(nextRecord);
          changed++;
        });
        if (changed > 0) {
          savePassengerState();
        }
        // Recalcula e publica os totais mesmo quando todas as corridas do CSV
        // já existem no histórico. Isso mantém driver_bonus sincronizado após
        // novas importações/atualizações sem duplicar registros de corridas.
        ZippeDriverBonusModule.syncPublicRideCounts();
        return changed;
      }

      function clearDriverRideHistory() {
        const currentLedger = Array.isArray(passengerState.driverRideLedger)
          ? passengerState.driverRideLedger
          : [];
        if (currentLedger.length === 0) {
          showToast('Não há histórico de corridas dos motoristas para apagar.', 'info');
          return;
        }
        const totalToDelete = currentLedger.length;
        openConfirmDialog(
          'Apagar histórico de corridas dos motoristas',
          `Esta ação apagará ${totalToDelete} registro(s) de corridas importadas usados na apuração de bonificação dos motoristas, permitindo importar o relatório novamente para simulação. Não apagará pontos ou histórico dos passageiros, bônus extras manuais, campanhas nem fechamentos mensais. Confirmar?`,
          () => {
            passengerState.driverRideLedger = [];
            savePassengerState();
            ZippeDriverBonusModule.syncPublicRideCounts();
            ZippeDriverBonusModule.renderBonusAdminSection();
            const activeToken = ZippeFleetModule.getActiveDriverToken();
            if (activeToken) ZippeFleetModule.lookupDriverByToken(activeToken);
            showToast('Histórico de corridas dos motoristas apagado. Você já pode importar o relatório novamente.', 'success');
          }
        );
      }

      function getDriverRideCount(driverId, startDate = '', endDate = '') {
        const ledger = Array.isArray(passengerState.driverRideLedger) ? passengerState.driverRideLedger : [];
        const today = new Date();
        const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
        const start = parseLedgerDateToIso(startDate) || monthStart;
        const end = parseLedgerDateToIso(endDate) || [
          today.getFullYear(),
          String(today.getMonth() + 1).padStart(2, '0'),
          String(today.getDate()).padStart(2, '0')
        ].join('-');
        const fleetDriver = ZippeFleetModule.getDrivers().find((driver) => String(driver.id) === String(driverId));
        const driverNameKey = normalizeLedgerDriverName(fleetDriver?.name || '');
        return ledger.filter((ride) => {
          const sameDriverId = String(ride.driverId) === String(driverId);
          const sameDriverName = driverNameKey &&
            normalizeLedgerDriverName(ride.driverName || '') === driverNameKey;
          const rideDate = parseLedgerDateToIso(ride.rideDateISO || '');
          return (sameDriverId || sameDriverName) && rideDate >= start && rideDate <= end;
        }).length;
      }

      function hasDriverRideLedger() {
        return Array.isArray(passengerState.driverRideLedger) && passengerState.driverRideLedger.length > 0;
      }

      function getDriverRideCounts(startDate = '', endDate = '') {
        return ZippeFleetModule.getDrivers().map((driver) => ({
          driverId: String(driver.id),
          driverName: String(driver.name || ''),
          rides: getDriverRideCount(driver.id, startDate, endDate)
        }));
      }

      let passengerState = loadPassengerState();

      function normalizePhoneDigits(rawPhone) {
        let digits = String(rawPhone || '').replace(/\D/g, '');
        if (digits.startsWith('55') && digits.length >= 12) {
          digits = digits.slice(2);
        }
        return digits;
      }

      function formatBrPhoneDisplay(rawPhone) {
        const digits = normalizePhoneDigits(rawPhone);
        if (digits.length === 11) {
          return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
        }
        if (digits.length === 10) {
          return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
        }
        return String(rawPhone || '').trim();
      }

      function parsePaxFlexibleDecimal(raw) {
        const str = String(raw || '').replace(/R\$/gi, '').replace(/%/g, '').trim();
        if (!str) return 0;
        if (str.includes(',')) {
          return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
        }
        return parseFloat(str) || 0;
      }

      function computePassengerToken(phoneDigits, existingPassengers = []) {
        const tail = phoneDigits.slice(-4).padStart(4, '0');
        let num = parseInt(tail, 10) || Math.floor(1000 + Math.random() * 9000);
        const used = new Set(existingPassengers.map((p) => String(p.token || '').toUpperCase()));
        let candidate = `PAS-${String(num).padStart(4, '0')}`;
        let guard = 0;
        while (used.has(candidate) && guard < 9000) {
          num = num >= 9999 ? 1000 : num + 1;
          candidate = `PAS-${String(num).padStart(4, '0')}`;
          guard++;
        }
        return candidate;
      }

      function calculatePointsForRideValue(rideValue) {
        const val = Math.max(0, Number(rideValue || 0));
        if (val <= 0) return 0;

        const m = getMarginProtectionMetrics(passengerState);
        const maxAllowedPointsForRide = Math.max(1, Math.floor(val * m.maxSafePointsPerGrossBrl));

        if (passengerState.calcMode === 'tiers') {
          const sortedTiers = [...(passengerState.valueTiers || [])].sort((a, b) => Number(b.minVal) - Number(a.minVal));
          const matched = sortedTiers.find((t) => val >= Number(t.minVal || 0));
          const tierPts = matched ? Math.max(1, Math.round(Number(matched.points || 0))) : 1;
          return Math.min(tierPts, maxAllowedPointsForRide);
        }

        const effectiveMultiplier = Math.min(
          Math.max(0.1, Number(passengerState.repasseMultiplier || 7.5)),
          m.maxSafeMultiplierOnRepasse
        );
        const companyRepasse = val * (m.grossFeePct / 100);
        return Math.max(1, Math.round(companyRepasse * effectiveMultiplier));
      }

      function isOperationalCentralPassenger(nameRaw) {
        const norm = normalizeText(nameRaw);
        if (!norm) return true;
        return (
          norm.includes('central zip') ||
          norm.includes('corrida aberta') ||
          norm.includes('zipper car') ||
          norm.includes('zippe car')
        );
      }

      function findAllMatchingRegisteredPassengers(nameRaw, phoneRaw = '') {
        const targetKey = getCanonicalDriverKey(nameRaw);
        const targetPhoneDigits = normalizePhoneDigits(phoneRaw);

        if ((!targetKey || targetKey.length < 2) && targetPhoneDigits.length < 8) {
          return { matches: [], matchedByPhone: false, isHomonymConflict: false };
        }

        const stopWords = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
        const getSignificantTokens = (str) =>
          getCanonicalDriverKey(str)
            .split(' ')
            .filter((t) => t.length > 1 && !stopWords.has(t));

        let candidates = [];

        if (targetKey && targetKey.length >= 2) {
          const exactMatches = passengerState.passengers.filter(
            (p) => getCanonicalDriverKey(p.name) === targetKey
          );
          if (exactMatches.length > 0) {
            candidates = exactMatches;
          } else {
            const targetTokens = getSignificantTokens(nameRaw);

            if (targetTokens.length >= 2) {
              const subsetMatches = passengerState.passengers.filter((p) => {
                const pTokens = getSignificantTokens(p.name);
                if (pTokens.length < 2) return false;
                const [shorter, longer] =
                  targetTokens.length <= pTokens.length ? [targetTokens, pTokens] : [pTokens, targetTokens];
                return shorter.every((tok) => longer.includes(tok));
              });
              if (subsetMatches.length > 0) {
                candidates = subsetMatches;
              }
            }

            if (candidates.length === 0 && targetTokens.length >= 2) {
              const targetFirst = targetTokens[0];
              const targetLast = targetTokens[targetTokens.length - 1];

              const firstAndLastMatches = passengerState.passengers.filter((p) => {
                const pTokens = getSignificantTokens(p.name);
                if (pTokens.length < 2) return false;
                return pTokens[0] === targetFirst && pTokens[pTokens.length - 1] === targetLast;
              });

              if (firstAndLastMatches.length > 0) {
                candidates = firstAndLastMatches;
              }
            }

            if (candidates.length === 0 && targetTokens.length >= 1) {
              candidates = passengerState.passengers.filter((p) => {
                const pKey = getCanonicalDriverKey(p.name);
                const pTokens = getSignificantTokens(p.name);
                if (pKey.includes(targetKey) || targetKey.includes(pKey)) return true;
                if (targetTokens.length >= 2 && pTokens.length >= 2) {
                  return pTokens[0] === targetTokens[0] && pTokens[1] === targetTokens[1];
                }
                return false;
              });
            }
          }
        }

        if (candidates.length === 0 && targetPhoneDigits.length >= 8) {
          const phoneOnlyMatches = passengerState.passengers.filter(
            (p) => normalizePhoneDigits(p.phone) === targetPhoneDigits
          );
          if (phoneOnlyMatches.length > 0) {
            return {
              matches: phoneOnlyMatches,
              matchedByPhone: true,
              isHomonymConflict: false
            };
          }
        }

        if (candidates.length > 1) {
          if (targetPhoneDigits.length >= 8) {
            const phoneFiltered = candidates.filter(
              (p) => normalizePhoneDigits(p.phone) === targetPhoneDigits
            );
            if (phoneFiltered.length === 1) {
              return {
                matches: phoneFiltered,
                matchedByPhone: true,
                isHomonymConflict: false
              };
            }
          }
          return {
            matches: candidates,
            matchedByPhone: false,
            isHomonymConflict: true
          };
        }

        if (candidates.length === 1) {
          const single = candidates[0];
          const registeredDigits = normalizePhoneDigits(single.phone);
          if (
            targetPhoneDigits.length >= 8 &&
            registeredDigits.length >= 8 &&
            registeredDigits !== targetPhoneDigits
          ) {
            const phoneOwner = passengerState.passengers.find(
              (p) => normalizePhoneDigits(p.phone) === targetPhoneDigits
            );
            if (phoneOwner) {
              return {
                matches: [phoneOwner],
                matchedByPhone: true,
                isHomonymConflict: false
              };
            }
            return {
              matches: [],
              matchedByPhone: false,
              isHomonymConflict: false,
              phoneMismatchWithName: single
            };
          }

          return {
            matches: [single],
            matchedByPhone: targetPhoneDigits.length >= 8 && registeredDigits === targetPhoneDigits,
            isHomonymConflict: false
          };
        }

        return { matches: [], matchedByPhone: false, isHomonymConflict: false };
      }

      function findRegisteredPassengerByName(nameRaw, phoneRaw = '') {
        const res = findAllMatchingRegisteredPassengers(nameRaw, phoneRaw);
        return res.matches.length === 1 && !res.isHomonymConflict ? res.matches[0] : null;
      }

      function splitDelimitedRowClean(line, sep) {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
              current += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === sep && !inQuotes) {
            result.push(current.replace(/\uFEFF/g, '').trim());
            current = '';
          } else {
            current += ch;
          }
        }
        result.push(current.replace(/\uFEFF/g, '').trim());
        return result;
      }

      function splitDriverAndPassengerFromJoinedCell(combinedRaw) {
        const clean = String(combinedRaw || '')
          .replace(/^(Motorista|Passageiro|Sistema|Central|Admin|Cliente)\b\s*/i, '')
          .trim();
        if (!clean) return { driverName: '', passengerName: '' };

        const multiSpaceParts = clean.split(/\t+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
        if (multiSpaceParts.length >= 2) {
          return {
            driverName: multiSpaceParts[0],
            passengerName: multiSpaceParts.slice(1).join(' ').trim()
          };
        }

        const cleanNorm = getCanonicalDriverKey(clean);

        const sortedPax = [...(passengerState.passengers || [])]
          .filter((p) => p.name)
          .sort((a, b) => getCanonicalDriverKey(b.name).length - getCanonicalDriverKey(a.name).length);

        for (const pax of sortedPax) {
          const paxKey = getCanonicalDriverKey(pax.name);
          if (!paxKey) continue;
          if (cleanNorm === paxKey) {
            return { driverName: '', passengerName: pax.name };
          }
          if (cleanNorm.endsWith(' ' + paxKey)) {
            const words = clean.split(/\s+/);
            const paxWordCount = pax.name.trim().split(/\s+/).length;
            if (words.length > paxWordCount) {
              return {
                driverName: words.slice(0, words.length - paxWordCount).join(' '),
                passengerName: words.slice(words.length - paxWordCount).join(' ')
              };
            }
          }
        }

        const sortedDrivers = [...ZippeFleetModule.getDrivers()]
          .filter((d) => d.name)
          .sort((a, b) => getCanonicalDriverKey(b.name).length - getCanonicalDriverKey(a.name).length);

        for (const drv of sortedDrivers) {
          const drvKey = getCanonicalDriverKey(drv.name);
          if (drvKey && cleanNorm.startsWith(drvKey + ' ')) {
            const words = clean.split(/\s+/);
            const drvWordCount = drv.name.trim().split(/\s+/).length;
            if (words.length > drvWordCount) {
              return {
                driverName: words.slice(0, drvWordCount).join(' '),
                passengerName: words.slice(drvWordCount).join(' ')
              };
            }
          }
        }

        const centralMatch = clean.match(/^(.*?)\s+((?:Central\s+Z[ií]pp?er\s+Car|Central\s+Z[ií]pp?e\s+Car|Corrida\s+aberta).*)$/i);
        if (centralMatch) {
          return {
            driverName: centralMatch[1].trim(),
            passengerName: centralMatch[2].trim()
          };
        }

        const words = clean.split(/\s+/);
        if (words.length >= 4) {
          return {
            driverName: words.slice(0, 2).join(' '),
            passengerName: words.slice(2).join(' ')
          };
        }
        if (words.length === 3) {
          return {
            driverName: words.slice(0, 2).join(' '),
            passengerName: words[2]
          };
        }
        return { driverName: '', passengerName: clean };
      }

      function switchPassengerBaseSubTab(tabKey) {
        const listPanel = getElementSafe('paxBaseListSubPanel');
        const importPanel = getElementSafe('paxBaseImportSubPanel');
        const listBtn = getElementSafe('paxBaseSubTabListBtn');
        const importBtn = getElementSafe('paxBaseSubTabImportBtn');
        if (!listPanel || !importPanel) return;

        const activeClass = 'py-2 px-3 rounded-lg text-xs font-extrabold transition-all bg-[#002366] text-white shadow-xs cursor-pointer';
        const inactiveClass = 'py-2 px-3 rounded-lg text-xs font-extrabold transition-all text-[#002366] hover:bg-white cursor-pointer';

        if (tabKey === 'import') {
          listPanel.classList.add('hidden');
          importPanel.classList.remove('hidden');
          if (listBtn) listBtn.className = inactiveClass;
          if (importBtn) importBtn.className = activeClass;
          renderPassengerClientsPreview();
        } else {
          importPanel.classList.add('hidden');
          listPanel.classList.remove('hidden');
          if (importBtn) importBtn.className = inactiveClass;
          if (listBtn) listBtn.className = activeClass;
          renderPassengerAdminSection();
        }
      }

      function parsePassengerClientsText(rawText) {
        const lines = String(rawText || '')
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .map((l) => l.replace(/\uFEFF/g, '').trim())
          .filter(Boolean);

        let nameColIdx = 0;
        let phoneColIdx = 2;
        const seenPhonesInBatch = new Set();
        const seenNamesInBatch = new Set();
        const results = [];

        lines.forEach((line) => {
          const lower = normalizeText(line.replace(/"/g, ''));
          if (
            (lower.includes('nome') && (lower.includes('celular') || lower.includes('telefone'))) ||
            lower.startsWith('nome;') ||
            lower.startsWith('nome\t') ||
            lower.startsWith('nome,')
          ) {
            const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : line.includes('|') ? '|' : ',';
            const headers = splitDelimitedRowClean(line, sep).map((h) => normalizeText(h));
            const foundName = headers.findIndex((h) => h === 'nome' || h.includes('nome'));
            const foundPhone = headers.findIndex((h) => h.includes('celular') || h.includes('telefone') || h.includes('whatsapp'));
            if (foundName >= 0) nameColIdx = foundName;
            if (foundPhone >= 0) phoneColIdx = foundPhone;
            return;
          }

          let name = '';
          let phoneRaw = '';

          if (line.includes(';') || line.includes('\t') || line.includes('|')) {
            const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : '|';
            const cols = splitDelimitedRowClean(line, sep);
            name = String(cols[nameColIdx] ?? cols[0] ?? '').trim();
            phoneRaw = String(cols[phoneColIdx] ?? '').trim();

            if (normalizePhoneDigits(phoneRaw).length < 8) {
              const foundPhoneCol = cols.find((c, idx) => {
                if (idx === nameColIdx) return false;
                const digits = normalizePhoneDigits(c);
                return digits.length >= 10 && digits.length <= 13 && !String(c).includes('@') && !String(c).includes('/');
              });
              if (foundPhoneCol) phoneRaw = foundPhoneCol;
            }
          } else {
            const cleanLine = line.replace(/"/g, '').replace(/\s+/g, ' ').trim();
            const phoneMatch = cleanLine.match(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\d{4}|\d{4})[-\s]?\d{4}\b/);
            if (phoneMatch) {
              phoneRaw = phoneMatch[0].trim();
              const beforePhone = cleanLine.slice(0, phoneMatch.index).trim();
              name = beforePhone.replace(/\S+@\S+\.\S+/g, '').trim();
            }
          }

          name = name.replace(/\s+/g, ' ').trim();
          const phoneDigits = normalizePhoneDigits(phoneRaw);
          const nameKey = getCanonicalDriverKey(name);

          if (!name || name.length < 2 || nameKey === 'nome' || isOperationalCentralPassenger(name)) return;
          if (phoneDigits.length < 8) return;

          if (seenPhonesInBatch.has(phoneDigits) || seenNamesInBatch.has(nameKey)) return;
          seenPhonesInBatch.add(phoneDigits);
          seenNamesInBatch.add(nameKey);

          const existingByPhone = passengerState.passengers.find(
            (p) => normalizePhoneDigits(p.phone) === phoneDigits
          );
          const existingByName = findRegisteredPassengerByName(name);
          const alreadyRegistered = existingByPhone || existingByName;

          results.push({
            name,
            phoneDigits,
            phoneFormatted: formatBrPhoneDisplay(phoneDigits),
            isNew: !alreadyRegistered,
            existingMatch: alreadyRegistered || null
          });
        });

        return results;
      }

      function renderPassengerClientsPreview() {
        const raw = getElementSafe('paxClientsRawTextarea')?.value || '';
        const parsedClients = parsePassengerClientsText(raw);
        const newClients = parsedClients.filter((c) => c.isNew);

        setTextSafe(
          'paxClientsPreviewBadge',
          `${newClients.length} novo(s) de ${parsedClients.length} cliente(s) lido(s)`
        );

        const container = getElementSafe('paxClientsPreviewList');
        if (!container) return;

        if (parsedClients.length === 0) {
          container.innerHTML = `<p class="p-3 text-slate-400 italic">Envie o PDF/CSV ou cole a lista acima para identificar os novos clientes.</p>`;
          return;
        }

        container.innerHTML = `
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-blue-50/90 text-[#002366] text-[10px] font-extrabold uppercase tracking-wider border-b border-blue-100">
                <th class="py-2 px-3">Nome Extraído</th>
                <th class="py-2 px-3">Celular</th>
                <th class="py-2 px-3">Situação na Base</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-[11px]">
              ${parsedClients
                .slice(0, 120)
                .map(
                  (c) => `
                <tr>
                  <td class="py-1.5 px-3 font-bold text-[#002366]">${c.name}</td>
                  <td class="py-1.5 px-3 font-mono font-semibold text-slate-700">${c.phoneFormatted}</td>
                  <td class="py-1.5 px-3">
                    ${
                      c.isNew
                        ? `<span class="inline-block px-2 py-0.5 rounded border bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-extrabold">Novo cliente (será adicionado)</span>`
                        : `<span class="inline-block px-2 py-0.5 rounded border bg-slate-100 text-slate-500 border-slate-200 text-[10px] font-bold">Já cadastrado (${c.existingMatch.token})</span>`
                    }
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      }

      const debouncedRenderPassengerClientsPreview = debounce(renderPassengerClientsPreview, 150);

      async function handlePassengerClientsFileSelect(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        const statusEl = getElementSafe('paxClientsFileStatus');

        if (file.name.toLowerCase().endsWith('.pdf')) {
          if (statusEl) statusEl.textContent = `Lendo PDF de clientes "${file.name}"...`;
          try {
            const fullText = await extractRowsTextFromPdfFile(file);
            setValueSafe('paxClientsRawTextarea', fullText);
            renderPassengerClientsPreview();
            if (statusEl) statusEl.textContent = `PDF "${file.name}" lido! Confira os novos clientes e clique em Salvar.`;
            showToast(`PDF "${file.name}" extraído (somente Nome e Celular)!`, 'info');
          } catch (err) {
            console.error(err);
            if (statusEl) statusEl.textContent = 'Não foi possível ler automaticamente este PDF. Cole o texto abaixo.';
            showToast('Cole o texto do PDF na caixa abaixo para importar.', 'info');
          }
          event.target.value = '';
          return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
          const cleanContent = String(e.target.result || '').replace(/^\uFEFF/, '');
          setValueSafe('paxClientsRawTextarea', cleanContent);
          renderPassengerClientsPreview();
          if (statusEl) statusEl.textContent = `Arquivo "${file.name}" carregado! Confira os novos clientes abaixo.`;
          showToast(`Arquivo "${file.name}" carregado (somente Nome e Celular)!`, 'info');
        };
        reader.readAsText(file, 'UTF-8');
        event.target.value = '';
      }

      function clearPassengerClientsTextarea() {
        setValueSafe('paxClientsRawTextarea', '');
        setTextSafe('paxClientsFileStatus', 'Selecione o arquivo .PDF ou .CSV de clientes cadastrados ou cole o texto abaixo');
        renderPassengerClientsPreview();
      }

      function processPassengerClientsImport() {
        const raw = getElementSafe('paxClientsRawTextarea')?.value || '';
        const parsedClients = parsePassengerClientsText(raw);

        if (parsedClients.length === 0) {
          showToast('Nenhum cliente válido (com Nome e Celular) foi identificado no texto.', 'error');
          return;
        }

        const newClients = parsedClients.filter((c) => c.isNew);
        if (newClients.length === 0) {
          showToast('Nenhum cliente novo: todos os clientes deste arquivo já estão cadastrados na base!', 'info');
          return;
        }

        const welcomePts = Number(passengerState.welcomePoints ?? 15);
        const nowStr = new Date().toLocaleDateString('pt-BR');
        let addedCount = 0;

        newClients.forEach((client) => {
          const token = computePassengerToken(client.phoneDigits, passengerState.passengers);
          passengerState.passengers.unshift({
            id: `pax-${Date.now()}-${addedCount}`,
            name: client.name,
            phone: client.phoneFormatted,
            token,
            welcomeBonusGranted: true,
            points: welcomePts,
            pointLots: welcomePts > 0 ? [{ id: `welcome-${Date.now()}-${Math.floor(Math.random()*10000)}`, points: welcomePts, creditedAtISO: getTodayIsoLocal(), expiresAtISO: addDaysIso(getTodayIsoLocal(), getPassengerPointValidityDays()), validityDays: getPassengerPointValidityDays(), source: 'Bônus de 1º cadastro' }] : [],
            ridesCount: 0,
            totalSpent: 0,
            vouchers: [],
            history:
              welcomePts > 0
                ? [{ date: nowStr, label: 'Bônus Único de 1º Cadastro', delta: `+${welcomePts} pts` }]
                : []
          });
          addedCount++;
        });

        savePassengerState();
        renderPassengerClientsPreview();
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        switchPassengerBaseSubTab('list');
        showToast(`${addedCount} novo(s) cliente(s) cadastrado(s) com sucesso! (${parsedClients.length - addedCount} repetido(s) ignorado(s))`);
      }

      function parsePassengerRidesReportText(rawText) {
        const cleanedText = String(rawText || '').replace(/^\uFEFF/, '');
        const rawLines = cleanedText
          .split(/\r?\n/)
          .map((l) => l.replace(/\uFEFF/g, '').trim())
          .filter(Boolean);

        const mergedLines = [];
        const rowStartRegex = /^["'#\s]*-?[A-Za-z0-9_-]{3,40}["']?\s*(?:[;\t|,:]|\s+)\s*["']?(?:\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/;
        rawLines.forEach((line) => {
          const normLine = normalizeText(line.replace(/["']/g, ''));
          if (
            mergedLines.length > 0 &&
            !rowStartRegex.test(line) &&
            !/^(id|situacao|motorista|passageiro|encerrada|cancelada|relatorio|pagina|total)\b/.test(normLine)
          ) {
            mergedLines[mergedLines.length - 1] += ' ' + line;
          } else {
            mergedLines.push(line);
          }
        });

        const processedSet = new Set((passengerState.processedRideIds || []).map((id) => String(id).trim()));
        const seenInBatch = new Set();
        const rows = [];

        let colIndexMap = {
          id: 0,
          endedAt: 1,
          date: 1,
          time: -1,
          status: 2,
          canceledBy: 3,
          driver: 4,
          passenger: 5,
          passengerPhone: -1,
          distance: -1,
          value: 6,
          calculatedValue: 7,
          discount: -1,
          payment: 8,
          origin: 9,
          destination: 10,
          city: 11,
          delivery: 12,
          rating: 13
        };
        let hasExplicitHeader = false;

        mergedLines.forEach((line) => {
          const lower = normalizeText(line.replace(/["']/g, ''));
          if (
            (lower.includes('situacao') && (lower.includes('passageiro') || lower.includes('motorista'))) ||
            lower.startsWith('id;') ||
            lower.startsWith('id\t') ||
            lower.startsWith('id,') ||
            lower.startsWith('id da corrida')
          ) {
            const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : line.includes('|') ? '|' : ',';
            const headerCols = splitDelimitedRowClean(line, sep).map((c) => normalizeText(c.replace(/^['"]+|['"]+$/g, '')));
            const findCol = (keywords, fallback) => {
              const idx = headerCols.findIndex((h) => keywords.some((kw) => h === kw || h.includes(kw)));
              return idx >= 0 ? idx : fallback;
            };
            const findExactOrPrefixCol = (keywords, excludedWords, fallback) => {
              const idx = headerCols.findIndex(
                (h) =>
                  keywords.some((kw) => h === kw || h.includes(kw)) &&
                  !excludedWords.some((ex) => h.includes(ex))
              );
              return idx >= 0 ? idx : fallback;
            };

            colIndexMap = {
              id: findCol(['id da corrida', 'id', 'codigo'], 0),
              endedAt: findCol(['encerrada', 'data'], 1),
              date: findCol(['encerrada', 'data'], 1),
              time: findCol(['hora'], -1),
              status: findCol(['situacao', 'status'], 2),
              canceledBy: findCol(['cancelada por'], 3),
              driver: findCol(['motorista'], 4),
              passenger: findCol(['passageiro', 'cliente'], 5),
              passengerPhone: findCol(['celular', 'telefone', 'whatsapp', 'fone'], -1),
              distance: findCol(['distancia', 'km'], -1),
              value: findExactOrPrefixCol(['valor'], ['calculado'], 6),
              calculatedValue: findCol(['valor calculado'], 7),
              discount: findCol(['desconto'], -1),
              payment: findCol(['pagamento', 'tipo'], 8),
              origin: findCol(['origem'], 9),
              destination: findCol(['destino'], 10),
              city: findCol(['cidade'], 11),
              delivery: findCol(['entrega'], 12),
              rating: findCol(['avaliacao', 'estrelas'], 13)
            };
            hasExplicitHeader = true;
            return;
          }

          const normalizedDelimiterLine = line.replace(
            /^(['"]?-?[A-Za-z0-9_-]{3,40}['"]?):(['"]?\d{2}\/\d{2}\/\d{4}[^:;\n]*['"]?):([^:;\n]*):([^:;\n]*):/g,
            '$1;$2;$3;$4;'
          );

          let cols = [];
          if (normalizedDelimiterLine.includes(';')) {
            cols = splitDelimitedRowClean(normalizedDelimiterLine, ';').map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());
          } else if (normalizedDelimiterLine.includes('\t')) {
            cols = splitDelimitedRowClean(normalizedDelimiterLine, '\t').map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());
          } else if (normalizedDelimiterLine.includes('|')) {
            cols = splitDelimitedRowClean(normalizedDelimiterLine, '|').map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());
          } else if (normalizedDelimiterLine.includes(',')) {
            if (normalizedDelimiterLine.includes('"')) {
              cols = splitDelimitedRowClean(normalizedDelimiterLine, ',').map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());
            } else {
              const protectedLine = normalizedDelimiterLine.replace(/(\d),(\d)/g, '$1__DEC__$2');
              if (protectedLine.includes(',')) {
                cols = protectedLine.split(',').map((c) => c.replace(/__DEC__/g, ',').replace(/^['"]+|['"]+$/g, '').trim());
              }
            }
          }

          if (cols.length >= 6 && /^\d{2}\/\d{2}\/\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(cols[1]) && /^\d{2}:\d{2}(?::\d{2})?$/.test(cols[2])) {
            cols = [cols[0], `${cols[1]} ${cols[2]}`, ...cols.slice(3)];
          }

          if (cols.length < 6) {
            const flatLine = line.replace(/"/g, '').replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim();
            const pdfMatch14 = flatLine.match(
              /^#?([A-Za-z0-9_-]+)\s+(\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?|\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?)\s+(Finalizada|Finalizado|Concluída|Concluida|Cancelada|Cancelado|Em andamento|Recusada)\s+(?:(Motorista|Passageiro|Sistema|Central|Admin)\s+)?(.+?)\s+(?:R\$\s*)?([\d\.]+,\d{2})\s+(?:R\$\s*)?([\d\.]+,\d{2})\s*(.*)$/i
            );
            if (pdfMatch14) {
              const { driverName, passengerName } = splitDriverAndPassengerFromJoinedCell(pdfMatch14[5].trim());
              cols = [pdfMatch14[1], pdfMatch14[2], pdfMatch14[3], pdfMatch14[4] || '', driverName, passengerName, pdfMatch14[6], pdfMatch14[7], pdfMatch14[8] || ''];
              if (!hasExplicitHeader) {
                colIndexMap = {
                  id: 0,
                  endedAt: 1,
                  date: 1,
                  time: -1,
                  status: 2,
                  canceledBy: 3,
                  driver: 4,
                  passenger: 5,
                  distance: -1,
                  value: 6,
                  calculatedValue: 7,
                  discount: -1,
                  payment: 8
                };
              }
            } else {
              const pdfMatch10 = flatLine.match(
                /^#?([A-Za-z0-9_-]+)\s+(\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?|\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?)\s+(Finalizada|Finalizado|Concluída|Concluida|Cancelada|Cancelado|Em andamento|Recusada)\s+(.+?)\s+(?:R\$\s*)?([\d\.]+,\d{2})\s*(?:R\$\s*)?([\d\.]+,\d{2})?\s*(.*)$/i
              );
              if (pdfMatch10) {
                const middleText = pdfMatch10[4].trim();
                const distMatch = middleText.match(/(\d+(?:[,\.]\d+)?\s*(?:km|m))\s*$/i);
                const distStr = distMatch ? distMatch[1] : '';
                const namesPart = distMatch ? middleText.slice(0, distMatch.index).trim() : middleText;
                const { driverName, passengerName } = splitDriverAndPassengerFromJoinedCell(namesPart);

                cols = [pdfMatch10[1], pdfMatch10[2], pdfMatch10[3], '', driverName, passengerName, pdfMatch10[5], pdfMatch10[6] || '0,00', pdfMatch10[7] || '', distStr];
                if (!hasExplicitHeader) {
                  colIndexMap = {
                    id: 0,
                    endedAt: 1,
                    date: 1,
                    time: -1,
                    status: 2,
                    canceledBy: 3,
                    driver: 4,
                    passenger: 5,
                    distance: 9,
                    value: 6,
                    calculatedValue: 7,
                    discount: 8,
                    payment: 8
                  };
                }
              }
            }
          }

          if (cols.length < 6) return;

          if (!hasExplicitHeader && cols.length >= 7) {
            const col2Norm = normalizeText(cols[2] || '');
            const col3Norm = normalizeText(cols[3] || '');
            const statusRegexCheck = /^(finalizada|finalizado|concluida|concluido|cancelada|cancelado|recusada|em andamento)$/;
            if (statusRegexCheck.test(col2Norm)) {
              colIndexMap = {
                id: 0,
                endedAt: 1,
                date: 1,
                time: -1,
                status: 2,
                canceledBy: 3,
                driver: 4,
                passenger: 5,
                distance: -1,
                value: 6,
                calculatedValue: 7,
                discount: -1,
                payment: 8
              };
            } else if (statusRegexCheck.test(col3Norm)) {
              colIndexMap = {
                id: 0,
                endedAt: 1,
                date: 1,
                time: 2,
                status: 3,
                canceledBy: -1,
                driver: 4,
                passenger: 5,
                distance: 6,
                value: 7,
                calculatedValue: -1,
                discount: 8,
                payment: 9
              };
            }
          }

          const rideId = String(cols[colIndexMap.id] ?? cols[0] ?? '').replace(/^#/, '').trim();
          const endedRaw = String(cols[colIndexMap.endedAt] ?? cols[colIndexMap.date] ?? cols[1] ?? '').trim();
          const rideDate = endedRaw.split(/\s+/)[0] || endedRaw;
          const rideTime =
            colIndexMap.time >= 0 && cols[colIndexMap.time] !== undefined
              ? String(cols[colIndexMap.time]).trim()
              : endedRaw.split(/\s+/)[1] || '';
          let statusRaw = String(cols[colIndexMap.status] ?? cols[2] ?? '').trim();
          let driverName = String(cols[colIndexMap.driver] ?? cols[4] ?? '').trim();
          let passengerName = String(cols[colIndexMap.passenger] ?? cols[5] ?? '').trim();
          let passengerPhone =
            colIndexMap.passengerPhone >= 0 && cols[colIndexMap.passengerPhone] !== undefined
              ? String(cols[colIndexMap.passengerPhone]).trim()
              : '';

          passengerName = passengerName.replace(/^#?\d+\s*[-–]\s*/, '').trim();
          driverName = driverName.replace(/^#?\d+\s*[-–]\s*/, '').trim();

          if (!passengerPhone) {
            const inlinePhoneMatch = passengerName.match(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\d{4}|\d{4})[-\s]?\d{4}\b/);
            if (inlinePhoneMatch) {
              passengerPhone = inlinePhoneMatch[0].trim();
              passengerName = passengerName.replace(inlinePhoneMatch[0], '').replace(/[()\-–]+$/g, '').trim();
            } else {
              const extraPhoneCol = cols.find((c, idx) => {
                if (idx <= 1 || idx === colIndexMap.value || idx === colIndexMap.calculatedValue) return false;
                const digits = normalizePhoneDigits(c);
                return digits.length >= 10 && digits.length <= 13 && !String(c).includes('/') && !String(c).includes(',');
              });
              if (extraPhoneCol) passengerPhone = String(extraPhoneCol).trim();
            }
          }

          if (
            cols[5] &&
            /^(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}$/.test(String(cols[5]).trim()) &&
            driverName &&
            !/^(?:R\$\s*)?\d/.test(driverName)
          ) {
            const splitNames = splitDriverAndPassengerFromJoinedCell(driverName);
            if (splitNames.passengerName) {
              driverName = splitNames.driverName;
              passengerName = splitNames.passengerName;
            }
          }

          let rideValue =
            colIndexMap.value >= 0 && cols[colIndexMap.value] !== undefined
              ? round2(parsePaxFlexibleDecimal(cols[colIndexMap.value]))
              : 0;
          const calculatedValue =
            colIndexMap.calculatedValue >= 0 && cols[colIndexMap.calculatedValue] !== undefined
              ? round2(parsePaxFlexibleDecimal(cols[colIndexMap.calculatedValue]))
              : 0;
          if (rideValue <= 0 && calculatedValue > 0) {
            rideValue = calculatedValue;
          }
          const paymentType =
            colIndexMap.payment >= 0 && cols[colIndexMap.payment] !== undefined
              ? String(cols[colIndexMap.payment]).trim()
              : '';

          const statusRegex = /^(finalizada|finalizado|concluida|concluido|cancelada|cancelado|recusada|em andamento)$/i;
          if (!statusRegex.test(normalizeText(statusRaw))) {
            const foundStatusIdx = cols.findIndex((c, i) => i >= 1 && statusRegex.test(normalizeText(c)));
            if (foundStatusIdx >= 0) {
              statusRaw = cols[foundStatusIdx];
            }
          }

          if (rideValue <= 0) {
            for (let i = 4; i < cols.length; i++) {
              const candidate = cols[i];
              if (!/\b(km|m)\b/i.test(candidate) && /(?:R\$\s*)?\d+(?:[\.,]\d{1,2})/.test(candidate)) {
                const parsed = round2(parsePaxFlexibleDecimal(candidate));
                if (parsed > 0) {
                  rideValue = parsed;
                  break;
                }
              }
            }
          }

          if (!rideId) return;

          const statusNorm = normalizeText(statusRaw);
          const isCanceledStatus =
            statusNorm.includes('cancelad') ||
            statusNorm.includes('recusad') ||
            statusNorm.includes('nao atendid') ||
            statusNorm.includes('estornad');
          const isFinalized =
            !isCanceledStatus &&
            (statusNorm.includes('finalizad') || statusNorm.includes('concluid'));
          const isOperational = isOperationalCentralPassenger(passengerName);
          const isDuplicateId = processedSet.has(rideId) || seenInBatch.has(rideId);

          let matchLookup = !isOperational
            ? findAllMatchingRegisteredPassengers(passengerName, passengerPhone)
            : { matches: [], matchedByPhone: false, isHomonymConflict: false };

          // As colunas do relatório são a fonte de verdade:
          // Motorista identifica quem executou a corrida; Passageiro identifica quem solicitou.
          // Não inverter os papéis mesmo quando o motorista também estiver cadastrado como passageiro.
          const registeredPax =
            matchLookup.matches.length === 1 && !matchLookup.isHomonymConflict
              ? matchLookup.matches[0]
              : null;

          let eligibility = 'eligible';
          let reasonLabel = matchLookup.matchedByPhone
            ? 'Confirmado pelo Nome + Celular'
            : 'Conferido na Base Cadastrada';
          let points = 0;

          if (isDuplicateId) {
            eligibility = 'duplicate';
            reasonLabel = 'ID já processado (ignorado)';
          } else if (isCanceledStatus) {
            eligibility = 'canceled';
            reasonLabel = `Corrida Cancelada ("${statusRaw || 'Cancelada'}") — não contabiliza pontos`;
            points = 0;
          } else if (!isFinalized) {
            eligibility = 'not_finalized';
            reasonLabel = `Situação "${statusRaw || 'Desconhecida'}" (não pontua)`;
            points = 0;
          } else if (isOperational) {
            eligibility = 'operational';
            reasonLabel = 'Corrida operacional / Central (ignorada)';
            points = 0;
          } else if (matchLookup.isHomonymConflict) {
            eligibility = 'homonym_conflict';
            const phonesHint = matchLookup.matches.map((m) => m.phone).join(' ou ');
            reasonLabel = `Nome repetido na base (${matchLookup.matches.length} cadastros: ${phonesHint}) — informe o celular`;
          } else if (matchLookup.phoneMismatchWithName) {
            eligibility = 'unregistered';
            reasonLabel = `Mesmo nome de ${matchLookup.phoneMismatchWithName.name}, mas celular diferente`;
          } else if (!registeredPax) {
            eligibility = 'unregistered';
            reasonLabel =
              passengerState.passengers.length === 0
                ? 'Cadastre o passageiro antes de importar'
                : 'Passageiro não cadastrado';
          } else {
            points = calculatePointsForRideValue(rideValue);
            seenInBatch.add(rideId);
          }

          rows.push({
            rideId,
            rideDate,
            rideTime,
            statusRaw,
            driverName,
            driverNameFromReport: driverName,
            passengerName,
            passengerPhone,
            rideValue,
            paymentType,
            eligibility,
            reasonLabel,
            registeredPax,
            homonymCandidates: matchLookup.isHomonymConflict ? matchLookup.matches : [],
            points
          });
        });

        return rows;
      }

      function resolveHomonymRideRow(rideId, selectedPaxId) {
        const pax = passengerState.passengers.find((p) => p.id === selectedPaxId);
        const textarea = getElementSafe('paxRidesRawTextarea');
        if (!pax || !textarea) return;

        const phoneDigits = normalizePhoneDigits(pax.phone);
        if (!phoneDigits || phoneDigits.length < 8) {
          showToast(`O cadastro de ${pax.name} não possui um celular válido para vincular.`, 'error');
          return;
        }

        const lines = textarea.value.split(/\r?\n/);
        let updated = false;
        const updatedLines = lines.map((line) => {
          const cleanStart = line.replace(/^["'#\s]+/, '');
          if (!updated && (cleanStart.startsWith(rideId + '"') || cleanStart.startsWith(rideId + ';') || cleanStart.startsWith(rideId + '\t') || cleanStart.startsWith(rideId + ',') || cleanStart.startsWith(rideId + ' '))) {
            updated = true;
            if (line.includes(';')) return `${line};"${pax.phone}"`;
            if (line.includes('\t')) return `${line}\t${pax.phone}`;
            if (line.includes('|')) return `${line}|${pax.phone}`;
            return `${line} ${pax.phone}`;
          }
          return line;
        });

        if (updated) {
          textarea.value = updatedLines.join('\n');
          renderPassengerRidesPreview();
          showToast(`Corrida #${rideId} confirmada pelo celular ${pax.phone} (${pax.name})!`);
        }
      }

      function renderPassengerRidesPreview() {
        const raw = getElementSafe('paxRidesRawTextarea')?.value || '';
        const parsedRows = parsePassengerRidesReportText(raw);

        // A importação na área de passageiros também atualiza automaticamente
        // o histórico dos motoristas, usando exclusivamente a coluna Motorista.
        // A função é idempotente por ID da corrida: não duplica registros quando
        // o usuário depois clica em "Processar Relatório & Creditar Pontos".
        const robotPreviewOnly = window.__zippeRobotPreviewOnly === true;
        const driverRidesAddedAutomatically = robotPreviewOnly ? 0 : recordDriverRidesFromReport(parsedRows);
        if (!robotPreviewOnly && driverRidesAddedAutomatically > 0 && typeof ZippeDriverBonusModule?.renderBonusAdminSection === 'function') {
          ZippeDriverBonusModule.renderBonusAdminSection();
        }

        const eligibleRows = parsedRows.filter((r) => r.eligibility === 'eligible');
        const unregisteredRows = parsedRows.filter((r) => r.eligibility === 'unregistered');
        const homonymRows = parsedRows.filter((r) => r.eligibility === 'homonym_conflict');

        setTextSafe(
          'paxRidesPreviewBadge',
          `${eligibleRows.length} elegível(is) de ${parsedRows.length} linha(s)`
        );

        const container = getElementSafe('paxRidesPreviewList');
        if (!container) return;

        if (parsedRows.length === 0) {
          container.innerHTML = `<p class="p-3 text-slate-400 italic">Carregue um CSV/PDF ou cole as linhas de corridas para visualizar quem vai pontuar.</p>`;
          return;
        }

        const homonymBanner =
          homonymRows.length > 0
            ? `<div class="p-2.5 bg-rose-50 border-b border-rose-200 text-[11px] text-rose-900 font-bold">
                🔎 ${homonymRows.length} corrida(s) com <strong>nome repetido</strong> na base cadastrada: selecione o celular correspondente abaixo para confirmar quem é o cliente.
              </div>`
            : '';

        const unregisteredBanner =
          unregisteredRows.length > 0
            ? `<div class="p-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="font-bold text-amber-900">
                  ⚠️ ${unregisteredRows.length} corrida(s) finalizada(s) de passageiro(s) ainda não cadastrado(s) na base.
                </span>
                <button
                  type="button"
                  onclick="autoRegisterUnregisteredPassengersFromReport()"
                  class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-extrabold transition-colors cursor-pointer"
                >
                  + Cadastrar Passageiros deste Relatório Agora
                </button>
              </div>`
            : '';

        const rowsToRender = [
          ...homonymRows,
          ...eligibleRows,
          ...parsedRows.filter((r) => r.eligibility !== 'eligible' && r.eligibility !== 'homonym_conflict').slice(0, 80)
        ];

        container.innerHTML = `
          ${homonymBanner}
          ${unregisteredBanner}
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-blue-50/90 text-[#002366] text-[10px] font-extrabold uppercase tracking-wider border-b border-blue-100">
                <th class="py-2 px-2.5">ID</th>
                <th class="py-2 px-2.5">Passageiro (Base Cadastrada)</th>
                <th class="py-2 px-2.5">Situação</th>
                <th class="py-2 px-2.5 text-right">Valor</th>
                <th class="py-2 px-2.5">Status Conferência (Nome / Celular)</th>
                <th class="py-2 px-2.5 text-right">Pontos</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-[11px]">
              ${rowsToRender
                .map((r) => {
                  const badgeClass =
                    r.eligibility === 'eligible'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : r.eligibility === 'canceled'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : r.eligibility === 'homonym_conflict'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : r.eligibility === 'duplicate'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200';

                  const homonymSelectorHtml =
                    r.eligibility === 'homonym_conflict' && Array.isArray(r.homonymCandidates)
                      ? `<div class="mt-1 flex flex-wrap gap-1">
                          ${r.homonymCandidates
                            .map(
                              (cand) => `
                              <button
                                type="button"
                                onclick="resolveHomonymRideRow('${r.rideId}', '${cand.id}')"
                                class="px-2 py-0.5 rounded bg-[#002366] hover:bg-[#0066CC] text-white text-[10px] font-extrabold cursor-pointer"
                              >
                                Confirmar ${cand.phone} (${cand.token})
                              </button>
                            `
                            )
                            .join('')}
                        </div>`
                      : '';

                  return `
                    <tr>
                      <td class="py-1.5 px-2.5 font-mono font-bold text-slate-700">#${r.rideId}</td>
                      <td class="py-1.5 px-2.5">
                        <div class="font-bold text-[#002366]">${r.passengerName}</div>
                        ${
                          r.registeredPax
                            ? `<span class="text-[10px] font-semibold ${r.eligibility === 'canceled' ? 'text-rose-600' : 'text-emerald-700'}">${r.eligibility === 'canceled' ? '✖' : '✔'} ${r.registeredPax.name} • 📱 ${r.registeredPax.phone} (${r.registeredPax.token})</span>`
                            : r.passengerPhone
                            ? `<span class="text-[10px] font-semibold text-slate-500">📱 ${r.passengerPhone}</span>`
                            : ''
                        }
                      </td>
                      <td class="py-1.5 px-2.5 ${r.eligibility === 'canceled' ? 'font-bold text-rose-600' : 'text-slate-600'}">${r.statusRaw}</td>
                      <td class="py-1.5 px-2.5 text-right font-semibold">${formatBRL(r.rideValue)}</td>
                      <td class="py-1.5 px-2.5">
                        <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${badgeClass}">
                          ${r.reasonLabel}
                        </span>
                        ${homonymSelectorHtml}
                      </td>
                      <td class="py-1.5 px-2.5 text-right font-black ${r.points > 0 ? 'text-emerald-600' : 'text-slate-400'}">
                        ${r.points > 0 ? `+${r.points} pts` : '0'}
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        `;
      }

      const debouncedRenderPassengerRidesPreview = debounce(renderPassengerRidesPreview, 150);

      async function handlePassengerRidesFileSelect(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        const statusEl = getElementSafe('paxRidesFileStatus');

        if (file.name.toLowerCase().endsWith('.pdf')) {
          if (statusEl) statusEl.textContent = `Lendo PDF de corridas "${file.name}"...`;
          try {
            const fullText = await extractRowsTextFromPdfFile(file);
            setValueSafe('paxRidesRawTextarea', fullText);
            renderPassengerRidesPreview();
            if (statusEl) statusEl.textContent = `PDF "${file.name}" lido! Confira as corridas abaixo e clique em Processar Relatório.`;
            showToast(`PDF "${file.name}" extraído com sucesso!`, 'info');
          } catch (err) {
            console.error(err);
            if (statusEl) statusEl.textContent = 'Não foi possível ler automaticamente este PDF. Cole o texto na caixa abaixo.';
            showToast('Não foi possível ler este PDF automaticamente. Cole o texto na caixa abaixo.', 'error');
          }
          event.target.value = '';
          return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
          const cleanContent = String(e.target.result || '').replace(/^\uFEFF/, '');
          setValueSafe('paxRidesRawTextarea', cleanContent);
          renderPassengerRidesPreview();
          if (statusEl) statusEl.textContent = `Arquivo "${file.name}" carregado! Confira as corridas elegíveis abaixo.`;
          showToast(`Arquivo "${file.name}" carregado com sucesso!`, 'info');
        };
        reader.readAsText(file, 'UTF-8');
        event.target.value = '';
      }

      function clearPassengerRidesTextarea() {
        setValueSafe('paxRidesRawTextarea', '');
        setTextSafe('paxRidesFileStatus', 'Importe o CSV/PDF de corridas: o histórico também alimenta automaticamente a contagem individual dos motoristas');
        renderPassengerRidesPreview();
      }

      function autoRegisterUnregisteredPassengersFromReport() {
        const raw = getElementSafe('paxRidesRawTextarea')?.value || '';
        const parsedRows = parsePassengerRidesReportText(raw);
        const unregisteredRows = parsedRows.filter((r) => r.eligibility === 'unregistered');

        if (unregisteredRows.length === 0) {
          showToast('Nenhum passageiro pendente de cadastro encontrado neste relatório.', 'info');
          return;
        }

        const welcomePts = Number(passengerState.welcomePoints ?? 15);
        const nowStr = new Date().toLocaleDateString('pt-BR');
        const seenNames = new Set();
        let createdCount = 0;

        unregisteredRows.forEach((r) => {
          const key = getCanonicalDriverKey(r.passengerName);
          if (!key || seenNames.has(key) || isOperationalCentralPassenger(r.passengerName)) return;
          if (findRegisteredPassengerByName(r.passengerName, r.passengerPhone)) return;

          seenNames.add(key);
          const phoneDigits = normalizePhoneDigits(r.passengerPhone) || String(Math.floor(10000000 + Math.random() * 90000000));
          const token = computePassengerToken(phoneDigits, passengerState.passengers);

          passengerState.passengers.unshift({
            id: `pax-${Date.now()}-${createdCount}`,
            name: r.passengerName,
            phone: r.passengerPhone ? formatBrPhoneDisplay(r.passengerPhone) : 'Não informado',
            token,
            welcomeBonusGranted: true,
            points: welcomePts,
            pointLots: welcomePts > 0 ? [{ id: `welcome-${Date.now()}-${Math.floor(Math.random()*10000)}`, points: welcomePts, creditedAtISO: getTodayIsoLocal(), expiresAtISO: addDaysIso(getTodayIsoLocal(), getPassengerPointValidityDays()), validityDays: getPassengerPointValidityDays(), source: 'Bônus de 1º cadastro' }] : [],
            ridesCount: 0,
            totalSpent: 0,
            vouchers: [],
            history:
              welcomePts > 0
                ? [{ date: nowStr, label: 'Bônus Único de 1º Cadastro', delta: `+${welcomePts} pts` }]
                : []
          });
          createdCount++;
        });

        savePassengerState();
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast(`${createdCount} passageiro(s) cadastrado(s)! Agora clique em "Processar Relatório & Creditar Pontos".`);
      }

      function processPassengerRidesReport() {
        const raw = getElementSafe('paxRidesRawTextarea')?.value || '';
        const parsedRows = parsePassengerRidesReportText(raw);
        const driverRidesAdded = recordDriverRidesFromReport(parsedRows);
        const eligibleRows = parsedRows.filter((r) => r.eligibility === 'eligible' && r.registeredPax);

        if (typeof ZippeDriverBonusModule?.renderBonusAdminSection === 'function') {
          ZippeDriverBonusModule.renderBonusAdminSection();
        }

        if (parsedRows.length === 0) {
          showToast('Nenhuma linha de corrida válida encontrada. Selecione o PDF/CSV ou cole o texto.', 'error');
          return;
        }

        if (eligibleRows.length === 0) {
          const dupCount = parsedRows.filter((r) => r.eligibility === 'duplicate').length;
          if (dupCount > 0) {
            showToast(`Nenhuma corrida nova para pontuar (${dupCount} ID(s) já haviam sido processados anteriormente).`, 'info');
          } else if (driverRidesAdded > 0) {
            showToast(`${driverRidesAdded} corrida(s) finalizada(s) registrada(s) para a bonificação dos motoristas. Nenhum ponto de passageiro foi creditado.`);
          } else {
            showToast('Nenhuma corrida elegível encontrada. Confira se o relatório contém corridas finalizadas e nomes de motoristas cadastrados na frota.', 'error');
          }
          return;
        }

        const processedSet = new Set((passengerState.processedRideIds || []).map((id) => String(id).trim()));
        const nowStr = new Date().toLocaleDateString('pt-BR');
        let creditedRides = 0;
        let totalPointsAdded = 0;

        eligibleRows.forEach((r) => {
          if (processedSet.has(r.rideId)) return;
          const pax = passengerState.passengers.find((p) => p.id === r.registeredPax.id);
          if (!pax) return;

          processedSet.add(r.rideId);
          const creditedLot = creditPassengerPoints(pax, r.points, `Corrida #${r.rideId}`, r.rideDate ? (() => { const m = String(r.rideDate).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : getTodayIsoLocal(); })() : getTodayIsoLocal());
          pax.ridesCount = Number(pax.ridesCount || 0) + 1;
          pax.totalSpent = round2(Number(pax.totalSpent || 0) + Number(r.rideValue || 0));
          pax.history = Array.isArray(pax.history) ? pax.history : [];
          pax.history.unshift({
            date: r.rideDate || nowStr,
            label: `Corrida #${r.rideId} (${formatBRL(r.rideValue)})`,
            delta: `+${r.points} pts`,
            expiresAtISO: creditedLot?.expiresAtISO || ''
          });

          creditedRides++;
          totalPointsAdded += Number(r.points || 0);
        });

        passengerState.processedRideIds = Array.from(processedSet);
        savePassengerState();
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        if (typeof ZippeDriverBonusModule?.renderBonusAdminSection === 'function') {
          ZippeDriverBonusModule.renderBonusAdminSection();
        }
        showToast(`${creditedRides} corrida(s) processada(s), ${driverRidesAdded} corrida(s) registrada(s) para os motoristas e +${totalPointsAdded} pontos creditados!`);
      }

      function updatePassengerProgramRules() {
        const welcomePts = parseInt(getElementSafe('paxWelcomePointsInput')?.value || '15', 10);
        const pointValidityDays = Number(getElementSafe('paxPointValidityDaysInput')?.value || 60);
        const appUrl = String(getElementSafe('paxOfficialAppUrlInput')?.value || '').trim();
        const calcMode = getElementSafe('paxCalcModeSelect')?.value === 'tiers' ? 'tiers' : 'repasse';
        const marginPct = parseFloat(getElementSafe('paxRepasseMarginInput')?.value || '13');
        const minNetPct = parseFloat(getElementSafe('paxMinNetProfitPctInput')?.value || '10');
        const ptValueBrl = parseFloat(getElementSafe('paxPointValueBrlInput')?.value || '0.03');
        const multiplier = parseFloat(getElementSafe('paxRepasseMultiplierInput')?.value || '7.5');
        const rulesText = String(getElementSafe('paxParticipationRulesInput')?.value || '');

        if (!Number.isNaN(welcomePts) && welcomePts >= 0) passengerState.welcomePoints = welcomePts;
        if ([30, 60, 90].includes(pointValidityDays)) passengerState.pointValidityDays = pointValidityDays;
        if (appUrl) passengerState.officialAppUrl = appUrl;
        passengerState.calcMode = calcMode;
        if (!Number.isNaN(marginPct) && marginPct >= 1) passengerState.repasseMarginPct = marginPct;
        if (!Number.isNaN(minNetPct) && minNetPct >= 0.5 && minNetPct < passengerState.repasseMarginPct) {
          passengerState.minNetProfitPct = minNetPct;
        } else if (!Number.isNaN(minNetPct) && minNetPct >= passengerState.repasseMarginPct) {
          passengerState.minNetProfitPct = Math.max(0.5, passengerState.repasseMarginPct - 1);
          showToast(`O piso líquido foi ajustado para ${passengerState.minNetProfitPct}% (deve ser menor que os ${passengerState.repasseMarginPct}% de receita bruta).`, 'info');
        }
        if (!Number.isNaN(ptValueBrl) && ptValueBrl > 0) passengerState.pointValueBrl = round2(ptValueBrl);
        if (!Number.isNaN(multiplier) && multiplier > 0) passengerState.repasseMultiplier = multiplier;
        passengerState.participationRules = rulesText;

        savePassengerState();
        handlePreviewSmartRewardCost(manualCostOverride);
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
      }

      function addPassengerValueTier() {
        passengerState.valueTiers = Array.isArray(passengerState.valueTiers) ? passengerState.valueTiers : [];
        const last = passengerState.valueTiers[passengerState.valueTiers.length - 1];
        passengerState.valueTiers.push({
          minVal: last ? Number(last.minVal || 0) + 15 : 10,
          points: last ? Number(last.points || 0) + 10 : 10
        });
        savePassengerState();
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
      }

      function updatePassengerTierRow(idx, field, rawVal) {
        if (!Array.isArray(passengerState.valueTiers) || !passengerState.valueTiers[idx]) return;
        const num = parseFloat(rawVal);
        if (!Number.isNaN(num) && num >= 0) {
          passengerState.valueTiers[idx][field] = num;
          savePassengerState();
          renderPassengerRidesPreview();
          renderPassengerAdminSection();
          renderPassengerPublicView();
        }
      }

      function removePassengerValueTier(idx) {
        if (!Array.isArray(passengerState.valueTiers) || passengerState.valueTiers.length <= 1) return;
        passengerState.valueTiers.splice(idx, 1);
        savePassengerState();
        renderPassengerRidesPreview();
        renderPassengerAdminSection();
        renderPassengerPublicView();
      }

      function handlePreviewSmartRewardCost(fromManualCostInput = false) {
        if (fromManualCostInput) manualCostOverride = true;
        const benefitInput = getElementSafe('paxRewardBenefitBrlInput');
        const costInput = getElementSafe('paxRewardCostInput');
        const hintEl = getElementSafe('paxSmartRewardCalcHint');
        if (!benefitInput || !costInput || !hintEl) return;

        const benefitVal = parseFloat(benefitInput.value || '0');
        if (Number.isNaN(benefitVal) || benefitVal <= 0) {
          manualCostOverride = false;
          hintEl.innerHTML = 'Digite o valor em R$ do prêmio acima para calcular automaticamente os pontos mínimos que garantem 10% de lucro líquido.';
          return;
        }

        const minSafePts = computeProtectedMinPointsForBenefit(benefitVal, passengerState);
        if (!fromManualCostInput && !manualCostOverride) {
          costInput.value = String(minSafePts);
        }

        const typedPts = parseInt(costInput.value || String(minSafePts), 10) || minSafePts;
        const health = evaluateRewardFinancialHealth({ benefitBrl: benefitVal, cost: typedPts }, passengerState);
        const m = getMarginProtectionMetrics(passengerState);

        if (typedPts < minSafePts) {
          hintEl.innerHTML = `<span class="text-rose-700 font-extrabold">⚠️ Risco de margem:</span> Com ${typedPts} pts, o lucro líquido cairia para <strong>${health.realizedNetMarginPct.toFixed(1).replace('.', ',')}%</strong> (abaixo do piso de ${m.minNetProfitPct}%). Ao salvar, o sistema travará no mínimo seguro de <strong>${minSafePts} pts</strong>.`;
        } else {
          hintEl.innerHTML = `<span class="text-emerald-700 font-extrabold">🛡️ Lucro Protegido (${health.realizedNetMarginPct.toFixed(1).replace('.', ',')}% líquido):</span> Exige ~<strong>${formatBRL(health.estimatedGrossGenerated)}</strong> em corridas (receita de ${formatBRL(health.grossCompanyFee)} − ${formatBRL(benefitVal)} prêmio = <strong>${formatBRL(health.netCompanyProfit)} lucro líquido</strong>).`;
        }
      }

      function handleAddPassengerReward(event) {
        event.preventDefault();
        const title = String(getElementSafe('paxRewardTitleInput')?.value || '').trim();
        const benefitBrl = round2(parseFloat(getElementSafe('paxRewardBenefitBrlInput')?.value || '0'));
        let cost = parseInt(getElementSafe('paxRewardCostInput')?.value || '0', 10);
        const startDate = String(getElementSafe('paxRewardStartDateInput')?.value || '').trim();
        const endDate = String(getElementSafe('paxRewardEndDateInput')?.value || '').trim();

        if (!title || benefitBrl <= 0) {
          showToast('Preencha o título e o valor em R$ do benefício do prêmio.', 'error');
          return;
        }

        const minSafePts = computeProtectedMinPointsForBenefit(benefitBrl, passengerState);
        let autoAdjusted = false;
        if (cost < minSafePts) {
          cost = minSafePts;
          autoAdjusted = true;
        }

        if (startDate && endDate && startDate > endDate) {
          showToast('A data de início não pode ser maior que a data de fim.', 'error');
          return;
        }

        passengerState.rewards.push({
          id: `rew-${Date.now()}`,
          title,
          benefitBrl,
          cost,
          startDate,
          endDate,
          active: true
        });
        manualCostOverride = false;
        setValueSafe('paxRewardTitleInput', '');
        setValueSafe('paxRewardBenefitBrlInput', '');
        setValueSafe('paxRewardCostInput', '');
        setValueSafe('paxRewardStartDateInput', '');
        setValueSafe('paxRewardEndDateInput', '');
        handlePreviewSmartRewardCost(false);

        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();

        if (autoAdjusted) {
          showToast(`Prêmio "${title}" travado automaticamente em ${cost} pts para proteger seu piso de ${passengerState.minNetProfitPct}% de lucro!`, 'info');
        } else {
          showToast(`Prêmio "${title}" adicionado com margem líquida protegida!`);
        }
      }

      function autoCalibrateAllRewardsToSafeMargin() {
        let adjustedCount = 0;
        passengerState.rewards = (passengerState.rewards || []).map((r) => {
          const benefitBrl = Math.max(0.5, Number(r.benefitBrl || round2(Number(r.cost || 100) * 0.03)));
          const minSafePts = computeProtectedMinPointsForBenefit(benefitBrl, passengerState);
          if (Number(r.cost || 0) < minSafePts) {
            adjustedCount++;
            return { ...r, benefitBrl, cost: minSafePts };
          }
          return { ...r, benefitBrl };
        });

        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();

        if (adjustedCount > 0) {
          showToast(`${adjustedCount} prêmio(s) recalibrado(s) para garantir o mínimo de ${passengerState.minNetProfitPct}% de receita líquida!`);
        } else {
          showToast(`Todos os prêmios do catálogo já respeitam o lucro líquido mínimo de ${passengerState.minNetProfitPct}%!`);
        }
      }

      function updatePassengerRewardDates(rewardId, field, rawVal) {
        const reward = (passengerState.rewards || []).find((r) => r.id === rewardId);
        if (!reward) return;
        const val = String(rawVal || '').trim();
        const nextStart = field === 'startDate' ? val : String(reward.startDate || '');
        const nextEnd = field === 'endDate' ? val : String(reward.endDate || '');
        if (nextStart && nextEnd && nextStart > nextEnd) {
          showToast('A data de início não pode ser posterior à data de fim.', 'error');
          renderPassengerAdminSection();
          return;
        }
        reward[field] = val;
        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast('Período de validade do prêmio atualizado!');
      }

      function formatIsoDateBr(isoDate) {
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

      function evaluatePassengerRewardAvailability(reward) {
        const todayIso = getTodayIsoLocal();
        const startIso = String(reward?.startDate || '').trim();
        const endIso = String(reward?.endDate || '').trim();
        const startBr = formatIsoDateBr(startIso);
        const endBr = formatIsoDateBr(endIso);

        let periodLabel = '';
        if (startBr && endBr) {
          periodLabel = `Válido de ${startBr} até ${endBr}`;
        } else if (startBr) {
          periodLabel = `Libera em ${startBr}`;
        } else if (endBr) {
          periodLabel = `Válido até ${endBr}`;
        }

        if (startIso && todayIso < startIso) {
          return {
            status: 'upcoming',
            isOpen: false,
            startBr,
            endBr,
            periodLabel,
            statusText: `🔒 Libera em ${startBr}`
          };
        }
        if (endIso && todayIso > endIso) {
          return {
            status: 'expired',
            isOpen: false,
            startBr,
            endBr,
            periodLabel,
            statusText: `⏰ Encerrado em ${endBr}`
          };
        }
        return {
          status: 'open',
          isOpen: true,
          startBr,
          endBr,
          periodLabel,
          statusText: periodLabel ? `📅 ${periodLabel}` : ''
        };
      }

      function removePassengerReward(rewardId) {
        passengerState.rewards = passengerState.rewards.filter((r) => r.id !== rewardId);
        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast('Prêmio removido.', 'info');
      }

      async function removeRegisteredPassenger(paxId) {
        const pax = passengerState.passengers.find((p) => p.id === paxId);
        if (!pax) return;
        try {
          await ZippeCloudSync.deletePassenger(paxId);
          passengerState.passengers = passengerState.passengers.filter((p) => p.id !== paxId);
          if (activePassengerToken === pax.token) {
            activePassengerToken = null;
          }
          savePassengerState();
          renderPassengerAdminSection();
          renderPassengerPublicView();
          showToast(`Passageiro "${pax.name}" removido do clube.`, 'info');
        } catch (error) {
          console.error('Falha ao remover passageiro na nuvem:', error);
          showToast('Não foi possível confirmar a remoção na nuvem. O cadastro foi mantido.', 'error');
        }
      }

      async function copyPassengerPortalLink() {
        // Link público fixo da Área do Passageiro no GitHub Pages.
        const passengerUrl = 'https://zippecar10-hue.github.io/zippe-car/passageiro.html';
        const message = [
          '🎉 Participe do Clube Zippê Pass!',
          '',
          'Acesse a Área do Passageiro Zippê Car, cadastre seu Nome e WhatsApp e ganhe pontos em suas corridas!',
          '',
          '👉 Entre aqui:',
          passengerUrl
        ].join('\n');

        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(message);
          } else {
            const temp = document.createElement('textarea');
            temp.value = message;
            temp.setAttribute('readonly', '');
            temp.style.position = 'fixed';
            temp.style.left = '-9999px';
            temp.style.top = '0';
            document.body.appendChild(temp);
            temp.focus();
            temp.select();
            temp.setSelectionRange(0, temp.value.length);
            const copied = document.execCommand('copy');
            document.body.removeChild(temp);
            if (!copied) throw new Error('O navegador não autorizou a cópia.');
          }

          showToast('Convite completo com o link da Área do Passageiro copiado!');
        } catch (error) {
          console.error('Falha ao copiar convite do passageiro:', error);
          showToast('Não foi possível copiar. Tente novamente ou copie o link exibido no convite.', 'error');
        }
      }

      function exportPassengerLoyaltyCsv() {
        const header = 'Passageiro;Codigo;Telefone;Corridas_Pontuadas;Valor_Acumulado;Saldo_Pontos\n';
        const rows = passengerState.passengers
          .map((p) =>
            [
              p.name,
              p.token,
              p.phone,
              Number(p.ridesCount || 0),
              round2(p.totalSpent || 0).toFixed(2).replace('.', ','),
              Number(p.points || 0)
            ].join(';')
          )
          .join('\n');

        const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'zippe-car-fidelidade-passageiros.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('CSV de fidelidade dos passageiros exportado!');
      }

      function clearPassengerRegisterError() {
        const errBox = getElementSafe('paxRegErrorBox');
        if (errBox) errBox.classList.add('hidden');
      }

      async function handlePassengerRegister(event) {
        event.preventDefault();
        const name = String(getElementSafe('paxRegNameInput')?.value || '').trim();
        const phoneRaw = String(getElementSafe('paxRegPhoneInput')?.value || '').trim();
        const phoneDigits = normalizePhoneDigits(phoneRaw);
        const regErrorBox = getElementSafe('paxRegErrorBox');
        const phoneInput = getElementSafe('paxRegPhoneInput');

        if (regErrorBox) regErrorBox.classList.add('hidden');

        if (name.length < 3 || phoneDigits.length < 8) {
          showToast('Informe seu Nome Completo e Telefone/WhatsApp com DDD.', 'error');
          return;
        }

        try {
          const remote = await ZippeCloudSync.registerPassenger(name, phoneRaw);
          if (!remote || !remote.passenger) throw new Error('O Supabase não confirmou o cadastro. Tente novamente.');
          const defaults = createDefaultPassengerState();
          const settings = remote.settings || {};
          hydrateRemoteState({
            ...defaults,
            ...settings,
            passengers: [remote.passenger],
            rewards: Array.isArray(settings.rewards) ? settings.rewards : defaults.rewards,
            redemptionRequests: []
          });
          activePassengerToken = remote.passenger.token;
          setValueSafe('paxRegNameInput', '');
          setValueSafe('paxRegPhoneInput', '');
          renderPassengerAdminSection();
          renderPassengerPublicView();
          showToast(`Cadastro concluído! +${Number(remote.passenger.points || 0)} pts creditados. Confira abaixo as regras e o link do aplicativo!`);
        } catch (error) {
          console.error('Falha ao cadastrar passageiro no Supabase:', error);
          const message = String(error?.message || '');
          if (/telefone.*cadastrad|já.*cadastrad|duplicate/i.test(message)) {
            if (regErrorBox) {
              regErrorBox.textContent = `⚠️ O número ${formatBrPhoneDisplay(phoneDigits)} já está sendo usado por outro cadastro! Consulte sua conta existente ao lado.`;
              regErrorBox.classList.remove('hidden');
            }
            if (phoneInput) { phoneInput.focus(); phoneInput.select(); }
            showToast('Este número já está em uso! Consulte sua conta existente.', 'error');
          } else {
            showToast(`Não foi possível concluir o cadastro na nuvem: ${message || 'verifique sua conexão e tente novamente.'}`, 'error');
          }
        }
      }

      async function handlePassengerLogin(event) {
        event.preventDefault();
        const query = String(getElementSafe('paxLoginQueryInput')?.value || '').trim();
        const errBox = getElementSafe('paxLoginErrorBox');
        if (!query) return;

        try {
          const remote = await ZippeCloudSync.lookupPassenger(query);
          if (remote && remote.passenger) {
            const current = passengerState;
            const settings = remote.settings || {};
            hydrateRemoteState({ ...current, ...settings, passengers: [remote.passenger] });
            activePassengerToken = remote.passenger.token;
            if (errBox) errBox.classList.add('hidden');
            renderPassengerPublicView();
            return;
          }
        } catch (error) { console.error('Consulta do passageiro no Supabase:', error); }

        const upper = query.toUpperCase().replace(/\s+/g, '');
        const digits = normalizePhoneDigits(query);

        let found = passengerState.passengers.find((p) => {
          if (String(p.token).toUpperCase() === upper) return true;
          if (digits.length >= 8 && normalizePhoneDigits(p.phone) === digits) return true;
          return false;
        });

        if (!found) {
          found = findRegisteredPassengerByName(query);
        }

        if (!found) {
          if (errBox) errBox.classList.remove('hidden');
          return;
        }

        if (errBox) errBox.classList.add('hidden');
        activePassengerToken = found.token;
        renderPassengerPublicView();
      }

      function logoutPassengerSession() {
        activePassengerToken = null;
        setValueSafe('paxLoginQueryInput', '');
        renderPassengerPublicView();
      }

      async function redeemPassengerReward(rewardId) {
        if (!activePassengerToken) return;
        const pax = passengerState.passengers.find((p) => p.token === activePassengerToken);
        const reward = (passengerState.rewards || []).find((r) => r.id === rewardId);
        if (!pax || !reward) return;

        const availability = evaluatePassengerRewardAvailability(reward);
        if (!availability.isOpen) {
          showToast(
            availability.status === 'upcoming'
              ? `Este prêmio será liberado apenas a partir de ${availability.startBr}.`
              : `O prazo de resgate deste prêmio encerrou em ${availability.endBr}.`,
            'error'
          );
          return;
        }

        const alreadyClaimed =
          (Array.isArray(pax.vouchers) &&
            pax.vouchers.some((v) => (v.rewardId === rewardId || v.title === reward.title) && v.status !== 'rejected')) ||
          (Array.isArray(passengerState.redemptionRequests) &&
            passengerState.redemptionRequests.some(
              (req) => req.passengerId === pax.id && req.rewardId === rewardId && req.status !== 'rejected'
            ));

        if (alreadyClaimed) {
          showToast('Este prêmio já foi solicitado por você e está bloqueado para novo resgate.', 'info');
          return;
        }

        if (Number(pax.points || 0) < Number(reward.cost || 0)) {
          showToast('Saldo de pontos insuficiente para este prêmio.', 'error');
          return;
        }

        const benefitCost = Math.max(0, Number(reward.benefitBrl || (Number(reward.cost || 0) * Number(passengerState.pointValueBrl || 0.03))));
        if (typeof ZippeAnnualAnalyticsModule?.checkBonusBudgetCapacity === 'function') {
          const budgetCheck = ZippeAnnualAnalyticsModule.checkBonusBudgetCapacity(benefitCost);
          if (!budgetCheck.allowed) {
            showToast(`Resgate bloqueado para proteger o orçamento da Zippê. ${budgetCheck.reason}`, 'error');
            return;
          }
        }

        // O portal público solicita o resgate ao Supabase; o servidor desconta os pontos
        // e grava o pedido de forma atômica, sem depender do armazenamento do navegador.
        try {
          const remote = await ZippeCloudSync.redeemPassenger(activePassengerToken, rewardId);
          if (!remote || !remote.passenger) throw new Error('O Supabase não confirmou o resgate.');
          passengerState.passengers = (passengerState.passengers || []).filter((p) => p.token !== activePassengerToken);
          passengerState.passengers.push(remote.passenger);
          passengerState.redemptionRequests = Array.isArray(remote.redemptionRequests) ? remote.redemptionRequests : passengerState.redemptionRequests;
          memoryPassengerState = passengerState;
          renderPassengerAdminSection();
          renderPassengerPublicView();
          showToast(`Pedido ${remote.voucherCode || ''} enviado para análise! O prêmio será liberado em até 24 horas.`, 'info');
        } catch (error) {
          console.error('Falha ao gravar resgate no Supabase:', error);
          showToast(`Não foi possível registrar o resgate na nuvem: ${error?.message || 'tente novamente.'}`, 'error');
        }
        return;

        const now = new Date();
        const deadlineDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const requestedAtStr = `${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        const deadlineStr = `${deadlineDate.toLocaleDateString('pt-BR')} às ${deadlineDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        const voucherCode = `VCH-${Math.floor(10000 + Math.random() * 90000)}`;
        const requestId = `req-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

        if (!spendPassengerPoints(pax, reward.cost)) { showToast('Saldo de pontos insuficiente ou expirado.', 'error'); return; }
        pax.vouchers = Array.isArray(pax.vouchers) ? pax.vouchers : [];
        pax.vouchers.unshift({
          requestId,
          rewardId: reward.id,
          code: voucherCode,
          title: reward.title,
          cost: Number(reward.cost || 0),
          status: 'pending',
          date: requestedAtStr,
          deadline: deadlineStr
        });

        pax.history = Array.isArray(pax.history) ? pax.history : [];
        pax.history.unshift({
          date: now.toLocaleDateString('pt-BR'),
          label: `Solicitação de Resgate (Análise 24h): ${reward.title}`,
          delta: `-${reward.cost} pts`
        });

        passengerState.redemptionRequests = Array.isArray(passengerState.redemptionRequests)
          ? passengerState.redemptionRequests
          : [];
        passengerState.redemptionRequests.unshift({
          id: requestId,
          voucherCode,
          passengerId: pax.id,
          passengerName: pax.name,
          passengerPhone: pax.phone,
          passengerToken: pax.token,
          rewardId: reward.id,
          rewardTitle: reward.title,
          cost: Number(reward.cost || 0),
          benefitBrl: benefitCost,
          status: 'pending',
          requestedAt: requestedAtStr,
          requestedAtISO: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
          deadlineAt: deadlineStr
        });

        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast(`Pedido ${voucherCode} enviado para análise! O prêmio será liberado em até 24 horas (${deadlineStr}).`, 'info');
      }

      function approvePassengerRedemption(requestId) {
        const req = (passengerState.redemptionRequests || []).find((r) => r.id === requestId);
        if (!req || req.status !== 'pending') return;

        const now = new Date();
        const resolvedStr = `${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        req.status = 'approved';
        req.resolvedAt = resolvedStr;

        const pax = passengerState.passengers.find((p) => p.id === req.passengerId);
        if (pax) {
          const voucher = (pax.vouchers || []).find((v) => v.requestId === requestId || v.code === req.voucherCode);
          if (voucher) {
            voucher.status = 'approved';
            voucher.resolvedAt = resolvedStr;
          }
          pax.history = Array.isArray(pax.history) ? pax.history : [];
          pax.history.unshift({
            date: now.toLocaleDateString('pt-BR'),
            label: `Prêmio Aprovado e Liberado: ${req.rewardTitle} (${req.voucherCode})`,
            delta: 'Liberado'
          });
        }

        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast(`Resgate ${req.voucherCode} de ${req.passengerName} aprovado e liberado!`);
      }

      function rejectPassengerRedemption(requestId) {
        const req = (passengerState.redemptionRequests || []).find((r) => r.id === requestId);
        if (!req || req.status !== 'pending') return;

        const now = new Date();
        const resolvedStr = `${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        req.status = 'rejected';
        req.resolvedAt = resolvedStr;

        const pax = passengerState.passengers.find((p) => p.id === req.passengerId);
        if (pax) {
          creditPassengerPoints(pax, req.cost, `Estorno de resgate ${req.voucherCode || ''}`);
          const voucher = (pax.vouchers || []).find((v) => v.requestId === requestId || v.code === req.voucherCode);
          if (voucher) {
            voucher.status = 'rejected';
            voucher.resolvedAt = resolvedStr;
          }
          pax.history = Array.isArray(pax.history) ? pax.history : [];
          pax.history.unshift({
            date: now.toLocaleDateString('pt-BR'),
            label: `Estorno de Pontos (Resgate não aprovado): ${req.rewardTitle}`,
            delta: `+${req.cost} pts`
          });
        }

        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        showToast(`Solicitação ${req.voucherCode} recusada e ${req.cost} pts estornados para ${req.passengerName}.`, 'info');
      }

      function renderPassengerAdminSection() {
        const m = getMarginProtectionMetrics(passengerState);
        setValueSafe('paxWelcomePointsInput', passengerState.welcomePoints ?? 15);
        setValueSafe('paxPointValidityDaysInput', getPassengerPointValidityDays());
        const validityHint = getElementSafe('paxPointValiditySuggestion');
        if (validityHint) validityHint.textContent = getPassengerPointValidityDays() === 30 ? 'Sugestão aplicada: 30 dias para campanha rápida ou ação pontual.' : getPassengerPointValidityDays() === 90 ? 'Sugestão aplicada: 90 dias para campanhas longas e fidelização contínua.' : 'Sugestão aplicada: 60 dias para campanhas mensais, equilibrando prazo para acumular e uso dos pontos.';
        setValueSafe('paxOfficialAppUrlInput', passengerState.officialAppUrl || '');
        setValueSafe('paxCalcModeSelect', passengerState.calcMode === 'tiers' ? 'tiers' : 'repasse');
        setValueSafe('paxRepasseMarginInput', m.grossFeePct);
        setValueSafe('paxMinNetProfitPctInput', m.minNetProfitPct);
        setValueSafe('paxPointValueBrlInput', m.pointValueBrl.toFixed(2));
        setValueSafe('paxRepasseMultiplierInput', passengerState.repasseMultiplier ?? 7.5);
        setValueSafe('paxParticipationRulesInput', passengerState.participationRules || '');

        const shareOfRepasse = round2((m.safeRewardBudgetPct / m.grossFeePct) * 100);
        setTextSafe(
          'paxSafeRewardBudgetPctBadge',
          `Máx. ${m.safeRewardBudgetPct.toFixed(1).replace('.', ',')}% do Bruto (${shareOfRepasse.toFixed(1).replace('.', ',')}% do Repasse)`
        );
        const marginHealthEl = getElementSafe('paxMarginHealthText');
        if (marginHealthEl) {
          marginHealthEl.innerHTML = `A cada R$ 100,00 faturados: ${formatBRL(m.grossFeePct)} são receita da Zippê Car, <strong>${formatBRL(m.minNetProfitPct)} ficam protegidos</strong> e até <strong>${formatBRL(m.safeRewardBudgetPct)}</strong> financiam pontos e prêmios.`;
        }

        const repasseBox = getElementSafe('paxCalcRepasseBox');
        const tiersBox = getElementSafe('paxCalcTiersBox');
        if (repasseBox && tiersBox) {
          if (passengerState.calcMode === 'tiers') {
            repasseBox.classList.add('hidden');
            tiersBox.classList.remove('hidden');
          } else {
            tiersBox.classList.add('hidden');
            repasseBox.classList.remove('hidden');
          }
        }

        const exPts15 = calculatePointsForRideValue(15);
        const exPts40 = calculatePointsForRideValue(40);
        setTextSafe(
          'paxRepasseExampleText',
          `Simulação protegida: Corrida de R$ 15,00 → ${exPts15} pts (${formatBRL(exPts15 * m.pointValueBrl)} custo) • Corrida de R$ 40,00 → ${exPts40} pts (${formatBRL(exPts40 * m.pointValueBrl)} custo).`
        );

        const tiersListEl = getElementSafe('paxValueTiersList');
        if (tiersListEl) {
          tiersListEl.innerHTML = (passengerState.valueTiers || [])
            .map(
              (t, idx) => `
              <div class="flex items-center gap-2 bg-white rounded-xl p-2 border border-blue-100 text-xs">
                <span class="text-slate-500 font-bold">A partir de R$</span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value="${t.minVal}"
                  onchange="updatePassengerTierRow(${idx}, 'minVal', this.value)"
                  class="w-16 rounded-lg border border-slate-200 px-2 py-1 font-extrabold text-[#002366]"
                />
                <span class="text-slate-500 font-bold">→</span>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value="${t.points}"
                  onchange="updatePassengerTierRow(${idx}, 'points', this.value)"
                  class="w-16 rounded-lg border border-emerald-200 px-2 py-1 font-black text-emerald-700"
                />
                <span class="text-slate-500 font-bold">pts</span>
                <button
                  type="button"
                  onclick="removePassengerValueTier(${idx})"
                  class="ml-auto text-rose-500 font-bold hover:underline cursor-pointer"
                >
                  ×
                </button>
              </div>
            `
            )
            .join('');
        }

        const totalPax = passengerState.passengers.length;
        const totalRides = passengerState.passengers.reduce((acc, p) => acc + Number(p.ridesCount || 0), 0);
        const totalPts = passengerState.passengers.reduce((acc, p) => acc + Number(p.points || 0), 0);
        const totalSpentAllPax = passengerState.passengers.reduce((acc, p) => acc + Number(p.totalSpent || 0), 0);
        const processedIdsCount = (passengerState.processedRideIds || []).length;

        const grossRevenueFromPax = round2(totalSpentAllPax * (m.grossFeePct / 100));
        const accruedPointsLiabilityBrl = round2(totalPts * m.pointValueBrl);
        const realizedNetProfitBrl = round2(grossRevenueFromPax - accruedPointsLiabilityBrl);
        const realizedNetPct = totalSpentAllPax > 0 ? round2((realizedNetProfitBrl / totalSpentAllPax) * 100) : m.minNetProfitPct;

        setTextSafe('paxKpiTotalCount', String(totalPax));
        setTextSafe('paxBaseCountTabBadge', String(totalPax));
        setTextSafe('paxRidesLinkedBaseCount', String(totalPax));
        setTextSafe('paxKpiTotalRides', totalRides.toLocaleString('pt-BR'));
        setTextSafe('paxKpiProcessedIdsSub', `${processedIdsCount} ID(s) únicos bloqueados contra repetição`);
        setTextSafe('paxKpiTotalPoints', `${totalPts.toLocaleString('pt-BR')} pts`);

        setTextSafe(
          'paxKpiFormulaSummary',
          `${m.grossFeePct.toFixed(1).replace('.', ',')}% Bruto → ${m.minNetProfitPct.toFixed(1).replace('.', ',')}% Min.`
        );
        setTextSafe(
          'paxKpiFormulaSub',
          totalSpentAllPax > 0
            ? `Margem real: ${realizedNetPct.toFixed(1).replace('.', ',')}% (${formatBRL(realizedNetProfitBrl)} líq.)`
            : `Teto prêmio: ${m.safeRewardBudgetPct.toFixed(1).replace('.', ',')}% do faturado`
        );

        const allRequests = Array.isArray(passengerState.redemptionRequests) ? passengerState.redemptionRequests : [];
        const pendingRequests = allRequests.filter((r) => r.status === 'pending');

        const tabBadge = getElementSafe('adminPendingRedemptionsTabBadge');
        if (tabBadge) {
          if (pendingRequests.length > 0) {
            tabBadge.textContent = String(pendingRequests.length);
            tabBadge.classList.remove('hidden');
          } else {
            tabBadge.classList.add('hidden');
          }
        }

        setTextSafe('adminPendingRedemptionsCountBadge', `${pendingRequests.length} pendente(s) de análise`);

        const reqListEl = getElementSafe('adminRedemptionRequestsList');
        if (reqListEl) {
          if (allRequests.length === 0) {
            reqListEl.innerHTML = `<p class="text-xs text-slate-400 italic">Nenhuma solicitação de resgate pendente de análise no momento.</p>`;
          } else {
            reqListEl.innerHTML = allRequests
              .slice(0, 25)
              .map((req) => {
                const isPending = req.status === 'pending';
                const isApproved = req.status === 'approved';
                const cardStyle = isPending
                  ? 'bg-amber-50/80 border-amber-300'
                  : isApproved
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-slate-50 border-slate-200';

                const statusBadge = isPending
                  ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-white">⏳ Em Análise (Prazo até ${req.deadlineAt})</span>`
                  : isApproved
                  ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-600 text-white">✅ Liberado em ${req.resolvedAt || ''}</span>`
                  : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-600 text-white">❌ Recusado (Pontos estornados)</span>`;

                const actionsHtml = isPending
                  ? `<div class="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onclick="approvePassengerRedemption('${req.id}')"
                        class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition-colors cursor-pointer"
                      >
                        ✅ Aprovar &amp; Liberar Prêmio
                      </button>
                      <button
                        type="button"
                        onclick="rejectPassengerRedemption('${req.id}')"
                        class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Recusar &amp; Estornar
                      </button>
                    </div>`
                  : '';

                return `
                  <div class="rounded-2xl p-3.5 border ${cardStyle} flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div class="space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        ${statusBadge}
                        <span class="font-mono text-xs font-black text-[#002366]">${req.voucherCode}</span>
                        <span class="text-[11px] font-bold text-slate-500">• Pedido em ${req.requestedAt}</span>
                      </div>
                      <div class="text-xs sm:text-sm font-black text-[#002366]">
                        ${req.passengerName} <span class="font-semibold text-slate-600">(${req.passengerPhone} • ${req.passengerToken})</span>
                      </div>
                      <div class="text-xs font-bold text-[#0066CC]">
                        Prêmio solicitado: <strong>${req.rewardTitle}</strong> (${req.cost} pts debitados)
                      </div>
                    </div>
                    ${actionsHtml}
                  </div>
                `;
              })
              .join('');
          }
        }

        const rewardsListEl = getElementSafe('adminPassengerRewardsList');
        if (rewardsListEl) {
          if (!passengerState.rewards || passengerState.rewards.length === 0) {
            rewardsListEl.innerHTML = `<p class="text-xs text-slate-400 italic">Nenhum prêmio cadastrado.</p>`;
          } else {
            rewardsListEl.innerHTML = passengerState.rewards
              .map((r) => {
                const av = evaluatePassengerRewardAvailability(r);
                const health = evaluateRewardFinancialHealth(r, passengerState);

                const statusPill =
                  av.status === 'upcoming'
                    ? `<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black">Agendado (${av.startBr})</span>`
                    : av.status === 'expired'
                    ? `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-black">Encerrado (${av.endBr})</span>`
                    : `<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black">Liberado</span>`;

                const marginPill = health.isSafe
                  ? `<span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">🛡️ Lucro ${health.realizedNetMarginPct.toFixed(1).replace('.', ',')}% líq.</span>`
                  : `<span class="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">⚠️ Abaixo de ${m.minNetProfitPct}% (Min: ${health.minSafePoints} pts)</span>`;

                return `
                <div class="rounded-2xl bg-[#F0F5FF]/80 border ${health.isSafe ? 'border-blue-200' : 'border-rose-300'} p-3 space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-xs font-extrabold text-[#002366]">${r.title}</span>
                        ${statusPill}
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span class="font-black text-amber-700">${r.cost} pts</span>
                        <span class="text-slate-400">•</span>
                        <span class="font-bold text-slate-600">Benefício: ${formatBRL(health.benefitBrl)}</span>
                        ${marginPill}
                      </div>
                      <p class="text-[10px] text-slate-500">
                        Exige ~${formatBRL(health.estimatedGrossGenerated)} em corridas → Lucro líquido: <strong class="text-emerald-700">${formatBRL(health.netCompanyProfit)}</strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onclick="removePassengerReward('${r.id}')"
                      class="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer shrink-0"
                    >
                      Remover
                    </button>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5 pt-1 border-t border-blue-200/70">
                    <div>
                      <label class="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Início</label>
                      <input
                        type="date"
                        value="${String(r.startDate || '')}"
                        onchange="updatePassengerRewardDates('${r.id}', 'startDate', this.value)"
                        class="w-full rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-bold text-[#002366]"
                      />
                    </div>
                    <div>
                      <label class="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Fim</label>
                      <input
                        type="date"
                        value="${String(r.endDate || '')}"
                        onchange="updatePassengerRewardDates('${r.id}', 'endDate', this.value)"
                        class="w-full rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-bold text-[#002366]"
                      />
                    </div>
                  </div>
                </div>
              `;
              })
              .join('');
          }
        }

        const paxTbody = getElementSafe('adminPassengersTableBody');
        if (paxTbody) {
          const searchQ = normalizeText(getElementSafe('adminPassengerSearchInput')?.value || '');
          const filteredPax = passengerState.passengers.filter((p) => {
            if (!searchQ) return true;
            return (
              normalizeText(p.name).includes(searchQ) ||
              normalizeText(p.phone).includes(searchQ) ||
              normalizeText(p.token).includes(searchQ)
            );
          });

          if (filteredPax.length === 0) {
            paxTbody.innerHTML = `<tr><td colspan="6" class="py-8 px-4 text-center text-xs text-slate-400">Nenhum passageiro cadastrado encontrado.</td></tr>`;
          } else {
            paxTbody.innerHTML = filteredPax
              .map(
                (p) => `
                <tr class="hover:bg-[#F0F5FF]/50 transition-colors">
                  <td class="py-3 px-4">
                    <div class="font-extrabold text-[#002366]">${p.name}</div>
                    <span class="font-mono text-[11px] font-bold text-[#0066CC]">${p.token}</span>
                  </td>
                  <td class="py-3 px-4 text-xs font-semibold text-slate-700">${p.phone || '—'}</td>
                  <td class="py-3 px-4 text-xs font-extrabold text-[#002366]">${Number(p.ridesCount || 0)}</td>
                  <td class="py-3 px-4 text-xs font-bold text-slate-700">${formatBRL(p.totalSpent || 0)}</td>
                  <td class="py-3 px-4">
                    <span class="inline-block px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-black">
                      ${Number(p.points || 0)} pts
                    </span>
                  </td>
                  <td class="py-3 px-4 text-right">
                    <button
                      type="button"
                      onclick="removeRegisteredPassenger('${p.id}')"
                      class="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      Remover
                    </button>
                  </td>
                </tr>
              `
              )
              .join('');
          }
        }
      }

      function renderPassengerPublicView() {
        const welcomePts = Number(passengerState.welcomePoints ?? 15);
        setTextSafe(
          'paxWelcomeRegisterHint',
          `Informe seu Nome Completo (igual ao do aplicativo) e seu Telefone/WhatsApp para ganhar +${welcomePts} pontos de boas-vindas na hora!`
        );

        const authContainer = getElementSafe('passengerAuthContainer');
        const dashCard = getElementSafe('passengerDashboardCard');
        if (!authContainer || !dashCard) return;

        const pax = activePassengerToken
          ? passengerState.passengers.find((p) => p.token === activePassengerToken)
          : null;

        if (!pax) {
          activePassengerToken = null;
          dashCard.classList.add('hidden');
          authContainer.classList.remove('hidden');
          return;
        }

        authContainer.classList.add('hidden');
        dashCard.classList.remove('hidden');

        setTextSafe('paxCardName', pax.name);
        setTextSafe('paxCardToken', `Código: ${pax.token}`);
        setTextSafe('paxCardPhone', `WhatsApp: ${pax.phone || '—'}`);
        const currentPoints = Number(pax.points || 0);
        setTextSafe('paxCardPoints', `${currentPoints} pts`);
        const nextExpiry = getPassengerNextPointExpiry(pax);
        const expiryNotice = getElementSafe('paxPointsExpiryNotice');
        if (expiryNotice) {
          expiryNotice.textContent = nextExpiry
            ? `${Number(nextExpiry.points || 0)} pontos do seu saldo vencem em ${formatIsoDateBr(nextExpiry.expiresAtISO)}. Os pontos mais próximos do vencimento são usados primeiro.`
            : 'Você não tem pontos com vencimento pendente.';
        }
        setTextSafe('paxRuleMatchNameHint', pax.name);
        setTextSafe('paxPublicRulesText', passengerState.participationRules || '');

        const appLinkEl = getElementSafe('paxPublicDownloadAppLink');
        if (appLinkEl && passengerState.officialAppUrl) {
          appLinkEl.href = passengerState.officialAppUrl;
        }

        const activeRewards = (passengerState.rewards || []).filter((r) => r.active !== false);
        const maxRewardCost =
          activeRewards.length > 0 ? Math.max(...activeRewards.map((r) => Number(r.cost || 0)), 100) : 100;
        const barPct = Math.min(100, Math.max(0, (currentPoints / maxRewardCost) * 100));

        const barFill = getElementSafe('paxPointsProgressBarFill');
        if (barFill) barFill.style.width = `${barPct.toFixed(1)}%`;
        setTextSafe('paxPointsBarEndLabel', `${currentPoints} / ${maxRewardCost} pts`);
        setTextSafe('paxPointsBarTargetHint', `Meta máxima do catálogo: ${maxRewardCost} pts`);

        const availableCount = activeRewards.filter((r) => {
          const av = evaluatePassengerRewardAvailability(r);
          return av.isOpen && currentPoints >= Number(r.cost || 0);
        }).length;

        setTextSafe(
          'paxUnlockedRewardBanner',
          availableCount > 0
            ? `🎉 Você já pode resgatar ${availableCount} prêmio(s) agora!`
            : 'Acumule pontos em suas corridas para liberar prêmios!'
        );

        const rewardsGrid = getElementSafe('paxPublicRewardsGrid');
        const nextGoalPill = getElementSafe('paxRewardsNextGoalPill');
        if (nextGoalPill) {
          const nextLockedReward = activeRewards
            .filter((r) => {
              const av = evaluatePassengerRewardAvailability(r);
              const claimed =
                (Array.isArray(pax.vouchers) &&
                  pax.vouchers.some((v) => (v.rewardId === r.id || v.title === r.title) && v.status !== 'rejected')) ||
                (Array.isArray(passengerState.redemptionRequests) &&
                  passengerState.redemptionRequests.some(
                    (req) => req.passengerId === pax.id && req.rewardId === r.id && req.status !== 'rejected'
                  ));
              return !claimed && av.isOpen && currentPoints < Number(r.cost || 0);
            })
            .sort((a, b) => Number(a.cost || 0) - Number(b.cost || 0))[0];

          if (nextLockedReward) {
            const diffPts = Math.max(1, Number(nextLockedReward.cost || 0) - currentPoints);
            const avgRidePts = Math.max(1, calculatePointsForRideValue(16));
            const estRides = Math.max(1, Math.ceil(diffPts / avgRidePts));
            nextGoalPill.textContent = `🎯 Faltam ${diffPts} pts (~${estRides} corrida${estRides > 1 ? 's' : ''}) para o próximo prêmio`;
          } else if (availableCount > 0) {
            nextGoalPill.textContent = `✨ ${availableCount} prêmio(s) pronto(s) para resgate!`;
          } else {
            nextGoalPill.textContent = '⭐ Continue viajando para acumular pontos';
          }
        }

        if (rewardsGrid) {
          if (activeRewards.length === 0) {
            rewardsGrid.innerHTML = `<p class="text-xs text-slate-400 italic col-span-2">Nenhum prêmio disponível no momento.</p>`;
          } else {
            rewardsGrid.innerHTML = activeRewards
              .map((r) => {
                const cost = Math.max(1, Number(r.cost || 0));
                const availability = evaluatePassengerRewardAvailability(r);
                const existingVoucher = (Array.isArray(pax.vouchers) ? pax.vouchers : []).find(
                  (v) => (v.rewardId === r.id || v.title === r.title) && v.status !== 'rejected'
                );
                const existingReq = (Array.isArray(passengerState.redemptionRequests) ? passengerState.redemptionRequests : []).find(
                  (req) => req.passengerId === pax.id && req.rewardId === r.id && req.status !== 'rejected'
                );
                const isLockedClaimed = Boolean(existingVoucher || existingReq);
                const claimStatus = (existingVoucher && existingVoucher.status) || (existingReq && existingReq.status) || '';
                const voucherCodeDisplay = (existingVoucher && existingVoucher.code) || (existingReq && existingReq.voucherCode) || '';
                const canRedeem = !isLockedClaimed && availability.isOpen && currentPoints >= cost;
                const missing = Math.max(0, cost - currentPoints);
                const rewardProgressPct = isLockedClaimed ? 100 : Math.min(100, Math.max(0, (currentPoints / cost) * 100));

                const avgRidePts = Math.max(1, calculatePointsForRideValue(16));
                const estRidesMissing = missing > 0 ? Math.max(1, Math.ceil(missing / avgRidePts)) : 0;

                const cardStyle = isLockedClaimed
                  ? 'bg-gradient-to-br from-blue-50 via-white to-blue-100/80 border-2 border-[#0066CC] shadow-sm'
                  : !availability.isOpen
                  ? 'bg-slate-100/90 border border-slate-300 opacity-90'
                  : canRedeem
                  ? 'bg-gradient-to-br from-emerald-50 via-white to-emerald-100/60 border-2 border-emerald-400 shadow-sm hover:shadow-md'
                  : 'bg-[#F0F5FF]/70 border border-blue-200 hover:border-blue-300';

                const badgeStyle = isLockedClaimed
                  ? 'bg-[#002366] text-white'
                  : !availability.isOpen
                  ? 'bg-slate-500 text-white'
                  : canRedeem
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-[#0066CC] border border-blue-200';

                const progressBarColor = isLockedClaimed
                  ? 'bg-[#0066CC]'
                  : canRedeem
                  ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
                  : 'bg-gradient-to-r from-[#002366] to-[#0066CC]';

                const periodInfoHtml = availability.periodLabel
                  ? `<p class="text-[11px] font-bold ${
                      availability.status === 'upcoming'
                        ? 'text-amber-700'
                        : availability.status === 'expired'
                        ? 'text-rose-600'
                        : 'text-[#0066CC]'
                    }">📅 ${availability.periodLabel}</p>`
                  : '';

                let disabledButtonLabel = `Faltam ${missing} pts (~${estRidesMissing} corrida${estRidesMissing > 1 ? 's' : ''})`;
                if (availability.status === 'upcoming') {
                  disabledButtonLabel = `🔒 Libera em ${availability.startBr}`;
                } else if (availability.status === 'expired') {
                  disabledButtonLabel = `⏰ Encerrado em ${availability.endBr}`;
                }

                const actionElementHtml = isLockedClaimed
                  ? `<div class="space-y-2">
                      <div
                        class="w-full py-2.5 px-3 rounded-xl text-xs font-extrabold bg-[#002366] text-white flex items-center justify-center gap-2 select-none shadow-xs"
                        title="Prêmio exclusivo de resgate único por cliente"
                      >
                        <svg class="w-4 h-4 text-blue-200 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24" aria-hidden="true">
                          <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                        </svg>
                        <span>${claimStatus === 'approved' ? '✅ Prêmio Liberado' : '⏳ Em Análise (até 24h)'}</span>
                      </div>
                      ${
                        voucherCodeDisplay
                          ? `<button
                              type="button"
                              onclick="copyTextToClipboard('${voucherCodeDisplay}', 'Código ${voucherCodeDisplay} copiado!')"
                              class="w-full py-2 px-3 rounded-xl text-[11px] font-black bg-white hover:bg-blue-50 text-[#0066CC] border border-blue-200 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <span>📋 Copiar Voucher: ${voucherCodeDisplay}</span>
                            </button>`
                          : ''
                      }
                    </div>`
                  : `<button
                      type="button"
                      ${canRedeem ? '' : 'disabled'}
                      onclick="redeemPassengerReward('${r.id}')"
                      class="w-full py-3 px-3 rounded-xl text-xs font-black transition-all ${
                        canRedeem
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm hover:shadow-md cursor-pointer'
                          : 'bg-slate-200/90 text-slate-600 cursor-not-allowed'
                      }"
                    >
                      ${canRedeem ? '🎁 Resgatar Agora (Liberação em 24h)' : disabledButtonLabel}
                    </button>`;

                return `
                  <div class="rounded-2xl p-4 sm:p-5 ${cardStyle} flex flex-col justify-between gap-3.5 transition-all">
                    <div class="space-y-2.5">
                      <div class="flex items-center justify-between gap-2">
                        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black uppercase ${badgeStyle}">
                          <span>${canRedeem && !isLockedClaimed ? '🏆' : '⭐'}</span>
                          <span>${cost} pontos</span>
                        </span>
                        <span class="text-[11px] font-extrabold ${
                          isLockedClaimed
                            ? 'text-[#002366]'
                            : canRedeem
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }">
                          ${isLockedClaimed ? 'Resgate único (1x)' : `${Math.round(rewardProgressPct)}% concluído`}
                        </span>
                      </div>

                      <h4 class="text-sm sm:text-base font-black text-[#002366] leading-snug">${r.title}</h4>
                      ${periodInfoHtml}

                      <!-- Barra Individual de Progresso do Prêmio -->
                      <div class="space-y-1 pt-0.5">
                        <div class="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
                          <div
                            class="h-full rounded-full transition-all duration-500 ${progressBarColor}"
                            style="width: ${rewardProgressPct.toFixed(1)}%"
                          ></div>
                        </div>
                        <div class="flex items-center justify-between text-[10px] font-bold text-slate-500">
                          <span>Seu saldo: ${Math.min(currentPoints, cost)} / ${cost} pts</span>
                          <span>${
                            isLockedClaimed
                              ? 'Concluído'
                              : canRedeem
                              ? 'Pronto para resgate!'
                              : `Faltam ${missing} pts`
                          }</span>
                        </div>
                      </div>
                    </div>
                    ${actionElementHtml}
                  </div>
                `;
              })
              .join('');
          }
        }

        const vouchersList = getElementSafe('paxVouchersList');
        if (vouchersList) {
          const vouchers = Array.isArray(pax.vouchers) ? pax.vouchers : [];
          if (vouchers.length === 0) {
            vouchersList.innerHTML = `<p class="text-slate-500 italic">Nenhum prêmio solicitado ainda.</p>`;
          } else {
            vouchersList.innerHTML = vouchers
              .map((v) => {
                const stLabel =
                  v.status === 'approved'
                    ? `<span class="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black">✅ Liberado</span>`
                    : v.status === 'rejected'
                    ? `<span class="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black">❌ Recusado</span>`
                    : `<span class="px-2 py-0.5 rounded bg-amber-500 text-white text-[10px] font-black">⏳ Em Análise (24h)</span>`;
                return `
                  <div class="rounded-xl bg-white border border-emerald-200 p-3 space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-mono font-black text-[#002366]">${v.code}</span>
                      ${stLabel}
                    </div>
                    <p class="font-bold text-slate-800">${v.title}</p>
                    <p class="text-[10px] text-slate-500">Solicitado em ${v.date || ''}</p>
                  </div>
                `;
              })
              .join('');
          }
        }

        const historyList = getElementSafe('paxHistoryList');
        if (historyList) {
          const history = Array.isArray(pax.history) ? pax.history : [];
          if (history.length === 0) {
            historyList.innerHTML = `<p class="text-slate-400 italic">Nenhuma movimentação registrada.</p>`;
          } else {
            historyList.innerHTML = history
              .map(
                (h) => `
                <div class="rounded-xl bg-white border border-slate-200/80 px-3 py-2 flex items-center justify-between gap-2">
                  <div>
                    <span class="font-bold text-[#002366] block">${h.label}</span>
                    <span class="text-[10px] text-slate-400">${h.date || ''}</span>
                  </div>
                  <span class="font-black ${
                    String(h.delta || '').startsWith('-') ? 'text-rose-600' : 'text-emerald-600'
                  }">${h.delta || ''}</span>
                </div>
              `
              )
              .join('');
          }
        }
      }

      function getMonthlyBudgetUsage(yearMonth) {
        const requests = Array.isArray(passengerState.redemptionRequests) ? passengerState.redemptionRequests : [];
        const monthKey = String(yearMonth || '');
        return round2(requests.reduce((sum, req) => {
          if (!req || !['pending', 'approved'].includes(String(req.status || '').toLowerCase())) return sum;
          let requestMonth = String(req.requestedAtISO || '').slice(0, 7);
          if (!requestMonth) {
            const dateMatch = String(req.requestedAt || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
            if (dateMatch) requestMonth = `${dateMatch[3]}-${dateMatch[2]}`;
          }
          if (requestMonth !== monthKey) return sum;
          const reward = (passengerState.rewards || []).find((item) => item.id === req.rewardId);
          const cost = Number(req.benefitBrl || reward?.benefitBrl || (Number(req.cost || 0) * Number(passengerState.pointValueBrl || 0.03)) || 0);
          return sum + Math.max(0, cost);
        }, 0));
      }

      function createRewardFromAI({ title, benefitBrl = 1, startDate = '', endDate = '' } = {}) {
        const benefit = round2(Math.max(0.5, Number(benefitBrl || 1)));
        const minSafePts = computeProtectedMinPointsForBenefit(benefit, passengerState);
        const reward = {
          id: `rew-ai-${Date.now()}`,
          title: String(title || 'Bônus especial Zippê'),
          benefitBrl: benefit,
          cost: minSafePts,
          startDate,
          endDate,
          active: true,
          createdBy: 'zippe-ai'
        };
        const health = evaluateRewardFinancialHealth(reward, passengerState);
        if (!health.isSafe) return { ok: false, reason: 'A proteção de margem não aprovou este benefício.' };
        passengerState.rewards.push(reward);
        savePassengerState();
        renderPassengerAdminSection();
        renderPassengerPublicView();
        return { ok: true, reward };
      }

      return {
        hydrateRemoteState,
        createRewardFromAI,
        getMonthlyBudgetUsage,
        getDriverRideCount,
        hasDriverRideLedger,
        getDriverRideCounts,
        clearDriverRideHistory,
        switchPassengerBaseSubTab,
        renderPassengerClientsPreview,
        debouncedRenderPassengerClientsPreview,
        handlePassengerClientsFileSelect,
        clearPassengerClientsTextarea,
        processPassengerClientsImport,
        resolveHomonymRideRow,
        renderPassengerRidesPreview,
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
        renderPassengerAdminSection,
        renderPassengerPublicView
      };
    })();
