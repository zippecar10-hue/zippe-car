/* Zippê Car — Desempenho anual e demanda. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 4. MÓDULO ISOLADO DE DESEMPENHO ANUAL & DEMANDA (SÓCIOS)
    // =====================================================================
    const ZippeAnnualAnalyticsModule = (() => {
      const ANNUAL_STORAGE_KEY = 'zippe_car_company_annual_v2';
      let memoryAnnualState = null;
      let annualChartMetricMode = 'revenue';
      let selectedAnnualChartPeriod = null;
      let selectedAnnualDailyBarDay = null;

      function sanitizeConfidentialCompanyNote(note) {
        return String(note || '')
          .replace(/\(\s*R\$\s*[\d\.,]+\s*acumulados[^)]*\)/gi, '')
          .replace(/R\$\s*[\d\.,]+\s*acumulados[^.]*\.?/gi, '')
          .replace(/\s{2,}/g, ' ')
          .trim();
      }

      function sanitizeCanceledCount(rawVal, ridesCount = 0) {
        const str = String(rawVal ?? '').trim();
        if (!str) return 0;
        const beforeSep = str.split(/[,\.]/)[0];
        const digitsOnly = beforeSep.replace(/\D/g, '');
        const num = parseInt(digitsOnly, 10) || 0;
        const maxReasonable = Math.max(5000, Number(ridesCount || 0) * 5 + 500);
        if (num > maxReasonable) return 0;
        return num;
      }

      function createDefaultAnnualState() {
        return {
          selectedYear: '2026',
          years: {
            '2026': [
              { period: '2026-01', label: 'Jan/2026', revenue: 6057.94, rides: 365, cancelRate: 9.2, drivers: 4, discounts: 45.0, canceled: 37, ticketAvg: 16.6, perKm: 3.66 },
              { period: '2026-02', label: 'Fev/2026', revenue: 13544.74, rides: 862, cancelRate: 8.5, drivers: 5, discounts: 82.0, canceled: 80, ticketAvg: 15.71, perKm: 3.52 },
              { period: '2026-03', label: 'Mar/2026', revenue: 16360.65, rides: 1077, cancelRate: 8.5, drivers: 6, discounts: 110.0, canceled: 100, ticketAvg: 15.19, perKm: 3.52 },
              { period: '2026-04', label: 'Abr/2026', revenue: 21735.08, rides: 1384, cancelRate: 9.8, drivers: 6, discounts: 145.0, canceled: 150, ticketAvg: 15.7, perKm: 3.68 },
              { period: '2026-05', label: 'Mai/2026', revenue: 22973.48, rides: 1441, cancelRate: 10.4, drivers: 7, discounts: 160.0, canceled: 167, ticketAvg: 15.94, perKm: 3.67 },
              { period: '2026-06', label: 'Jun/2026', revenue: 24736.95, rides: 1540, cancelRate: 10.9, drivers: 7, discounts: 185.0, canceled: 188, ticketAvg: 16.06, perKm: 3.63 },
              { period: '2026-07', label: 'Jul/2026', revenue: 20303.99, rides: 1326, cancelRate: 11.2, drivers: 7, discounts: 150.0, canceled: 167, ticketAvg: 15.31, perKm: 3.47 },
              { period: '2026-08', label: 'Ago/2026', revenue: 21044.64, rides: 1358, cancelRate: 11.5, drivers: 7, discounts: 158.0, canceled: 176, ticketAvg: 15.5, perKm: 3.53 },
              { period: '2026-09', label: 'Set/2026', revenue: 19138.01, rides: 1164, cancelRate: 11.8, drivers: 6, discounts: 140.0, canceled: 156, ticketAvg: 16.44, perKm: 3.6 },
              { period: '2026-10', label: 'Out/2026', revenue: 22545.56, rides: 1502, cancelRate: 12.6, drivers: 7, discounts: 190.0, canceled: 217, ticketAvg: 15.01, perKm: 3.46 },
              { period: '2026-11', label: 'Nov/2026', revenue: 12927.68, rides: 872, cancelRate: 11.9, drivers: 7, discounts: 98.0, canceled: 118, ticketAvg: 14.83, perKm: 3.48 }
            ]
          },
          hourlyStats: {},
          demandSlots: [],
          demandCalculationSummary: '',
          companyFinance: {}
        };
      }

      function loadAnnualState() {
        if (memoryAnnualState) return memoryAnnualState;
        memoryAnnualState = createDefaultAnnualState();
        return memoryAnnualState;
      }

      function saveAnnualState(target = annualState) {
        memoryAnnualState = target;
        ZippeCloudSync.save('annual_analytics', target);
      }

      let annualState = loadAnnualState();
      let selectedAnnualMonth = String(new Date().getMonth() + 1).padStart(2, '0');

      function hydrateRemoteState(data) {
        if (!data || typeof data !== 'object') return;
        annualState = { ...createDefaultAnnualState(), ...data, years: data.years && typeof data.years === 'object' ? data.years : {}, hourlyStats: data.hourlyStats && typeof data.hourlyStats === 'object' ? data.hourlyStats : {}, demandSlots: Array.isArray(data.demandSlots) ? data.demandSlots : [], companyFinance: data.companyFinance && typeof data.companyFinance === 'object' ? data.companyFinance : {} };
        memoryAnnualState = annualState;
      }

      function ensureInitialized() {
        if (!annualState.demandSlots || annualState.demandSlots.length === 0) {
          recalculatePeakHoursFromHistory(true);
        }
      }

      function getCurrentYearMonths() {
        const yr = annualState.selectedYear || '2026';
        if (!Array.isArray(annualState.years[yr])) {
          annualState.years[yr] = [];
        }
        return annualState.years[yr];
      }

      function selectAnnualYear(yearStr) {
        const clean = String(yearStr || '').trim();
        if (!clean) return;
        if (!annualState.years[clean]) annualState.years[clean] = [];
        annualState.selectedYear = clean;
        selectedAnnualChartPeriod = null;
        selectedAnnualDailyBarDay = null;
        saveAnnualState();
        renderAnnualAdminSection();
      }

      function selectAnnualMonth(monthStr) {
        const clean = String(monthStr || '').trim();
        if (!/^(0[1-9]|1[0-2])$/.test(clean)) return;
        selectedAnnualMonth = clean;
        renderAnnualAdminSection();
      }

      function promptAddNewAnnualYear() {
        const modal = getElementSafe('addYearModal');
        const input = getElementSafe('newAnnualYearInput');
        if (input) {
          const existingYears = Object.keys(annualState.years).map((y) => parseInt(y, 10)).filter(Boolean);
          const nextYear = existingYears.length > 0 ? Math.max(...existingYears) + 1 : 2027;
          input.value = String(nextYear);
        }
        if (modal) modal.classList.remove('hidden');
      }

      function closeAddYearModal() {
        const modal = getElementSafe('addYearModal');
        if (modal) modal.classList.add('hidden');
      }

      function handleConfirmAddYear(event) {
        event.preventDefault();
        const raw = String(getElementSafe('newAnnualYearInput')?.value || '').trim();
        if (!/^\d{4}$/.test(raw)) {
          showToast('Informe um ano válido com 4 dígitos (ex.: 2027).', 'error');
          return;
        }
        if (!annualState.years[raw]) {
          annualState.years[raw] = [];
        }
        annualState.selectedYear = raw;
        selectedAnnualChartPeriod = null;
        selectedAnnualDailyBarDay = null;
        saveAnnualState();
        closeAddYearModal();
        renderAnnualAdminSection();
        showToast(`Ano ${raw} adicionado e selecionado!`);
      }

      function extractMonthKeyFromPeriod(periodRaw) {
        const clean = String(periodRaw || '').replace(/\uFEFF/g, '').trim();
        const monthMap = {
          jan: '01', janeiro: '01',
          fev: '02', fevereiro: '02',
          mar: '03', marco: '03',
          abr: '04', abril: '04',
          mai: '05', maio: '05',
          jun: '06', junho: '06',
          jul: '07', julho: '07',
          ago: '08', agosto: '08',
          set: '09', setembro: '09',
          out: '10', outubro: '10',
          nov: '11', novembro: '11',
          dez: '12', dezembro: '12'
        };

        const isoMatch = clean.match(/(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?/);
        if (isoMatch) {
          const yr = isoMatch[1];
          const mo = isoMatch[2].padStart(2, '0');
          if (Number(mo) >= 1 && Number(mo) <= 12) return `${yr}-${mo}`;
        }

        const brDateMatch = clean.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
        if (brDateMatch) {
          const mo = brDateMatch[2].padStart(2, '0');
          const yr = brDateMatch[3];
          if (Number(mo) >= 1 && Number(mo) <= 12) return `${yr}-${mo}`;
        }

        const brMonthMatch = clean.match(/\b(\d{1,2})\/(\d{4})\b/);
        if (brMonthMatch) {
          const mo = brMonthMatch[1].padStart(2, '0');
          const yr = brMonthMatch[2];
          if (Number(mo) >= 1 && Number(mo) <= 12) return `${yr}-${mo}`;
        }

        const norm = normalizeText(clean);
        const nameMatch = norm.match(/\b(jan|janeiro|fev|fevereiro|mar|marco|abr|abril|mai|maio|jun|junho|jul|julho|ago|agosto|set|setembro|out|outubro|nov|novembro|dez|dezembro)\s*(\d{4})\b/);
        if (nameMatch) {
          const mo = monthMap[nameMatch[1]];
          const yr = nameMatch[2];
          if (mo) return `${yr}-${mo}`;
        }

        return clean;
      }

      function formatMonthLabelFromPeriod(periodRaw) {
        const monthKey = extractMonthKeyFromPeriod(periodRaw);
        const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        const ymMatch = monthKey.match(/^(\d{4})-(\d{2})$/);
        if (ymMatch) {
          const year = ymMatch[1];
          const mIdx = parseInt(ymMatch[2], 10) - 1;
          if (mIdx >= 0 && mIdx < 12) return `${monthNames[mIdx]}/${year}`;
        }
        return String(periodRaw || '').trim() || 'Período';
      }

      function parseFlexibleDecimal(raw) {
        const str = String(raw || '').replace(/R\$/gi, '').replace(/%/g, '').trim();
        if (!str) return 0;
        if (str.includes(',')) {
          return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
        }
        return parseFloat(str) || 0;
      }

      function parseAnnualCsvText(rawText) {
        const lines = String(rawText || '')
          .replace(/\uFEFF/g, '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        const monthlyMap = new Map();
        const detectedHourlyCounts = {};

        lines.forEach((line) => {
          const lower = normalizeText(line);
          if (
            lower.startsWith('periodo') ||
            lower.startsWith('data') ||
            lower.includes('corridas finalizadas') ||
            lower.includes('sistema de mobilidade') ||
            (lower.includes('situacao') && lower.includes('motorista') && lower.includes('passageiro'))
          ) {
            return;
          }

          const timeMatch = line.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
          if (timeMatch) {
            const hourKey = timeMatch[1].padStart(2, '0');
            detectedHourlyCounts[hourKey] = (detectedHourlyCounts[hourKey] || 0) + 1;
          }

          let cols = [];
          if (line.includes(';')) {
            cols = line.split(';').map((c) => c.replace(/^"|"$/g, '').trim());
          } else if (line.includes('\t')) {
            cols = line.split('\t').map((c) => c.replace(/^"|"$/g, '').trim());
          } else {
            const dateMatch = line.match(/^(\d{4}-\d{1,2}(?:-\d{1,2})?|\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\/\d{4}|[A-Za-zÀ-ÖØ-öø-ÿ]{3,10}[\/\s-]\d{4})/);
            const moneyMatch = line.match(/R\$\s*[\d\.]+,\d{2}/i);
            if (dateMatch && moneyMatch) {
              const rest = line.slice(dateMatch[0].length).replace(moneyMatch[0], '').trim();
              const restParts = rest.split(/\s+/).filter(Boolean);
              cols = [dateMatch[1], moneyMatch[0], ...restParts];
            } else {
              cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
            }
          }

          if (cols.length < 2) return;

          const periodRaw = cols[0];
          const monthKey = extractMonthKeyFromPeriod(periodRaw);
          if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;

          let dayNum = null;
          const isoDayMatch = periodRaw.match(/^\d{4}-\d{1,2}-(\d{1,2})$/);
          const brDayMatch = periodRaw.match(/^(\d{1,2})\/\d{1,2}\/\d{4}$/);
          if (isoDayMatch) {
            dayNum = parseInt(isoDayMatch[1], 10);
          } else if (brDayMatch) {
            dayNum = parseInt(brDayMatch[1], 10);
          }

          const isRideByRideRow =
            cols.length >= 6 &&
            (/^([01]?\d|2[0-3]):[0-5]\d/.test(cols[1]) ||
              /(concluid|finaliz|cancelad|andament|recusad)/i.test(normalizeText(cols[2] || '')));

          let revenue = 0;
          let rides = 0;
          let cancelRate = 0;
          let drivers = 0;
          let discounts = 0;
          let canceled = 0;
          let ticketAvg = 0;
          let perKm = 0;

          if (isRideByRideRow) {
            const statusNorm = normalizeText(cols[2] || '');
            const isCanceledRide =
              statusNorm.includes('cancelad') ||
              statusNorm.includes('recusad') ||
              statusNorm.includes('nao atendid');

            let rideKm = 0;
            let rideVal = 0;
            let rideDiscount = 0;

            if (cols.length >= 10) {
              rideKm = parseFlexibleDecimal(cols[7]);
              rideVal = round2(parseFlexibleDecimal(cols[9]));
              if (cols[11] !== undefined) rideDiscount = round2(parseFlexibleDecimal(cols[11]));
            } else {
              const moneyTokens = line.match(/R\$\s*[\d\.]+,\d{2}/gi);
              if (moneyTokens && moneyTokens.length > 0) {
                rideVal = round2(parseFlexibleDecimal(moneyTokens[0]));
                if (moneyTokens.length > 1) rideDiscount = round2(parseFlexibleDecimal(moneyTokens[1]));
              } else {
                const decimalTokens = line.match(/\b\d{1,3}(?:\.\d{3})*,\d{2}\b/g);
                if (decimalTokens && decimalTokens.length > 0) {
                  rideVal = round2(parseFlexibleDecimal(decimalTokens[decimalTokens.length - 1]));
                  if (decimalTokens.length >= 3) rideKm = parseFlexibleDecimal(decimalTokens[0]);
                }
              }
            }

            if (isCanceledRide) {
              canceled = 1;
              rides = 0;
              revenue = 0;
            } else {
              rides = 1;
              revenue = rideVal;
              discounts = rideDiscount;
              ticketAvg = rideVal;
              perKm = rideKm > 0 && rideVal > 0 ? round2(rideVal / rideKm) : 0;
            }
          } else {
            revenue = round2(parseFlexibleDecimal(cols[1]));
            rides = cols[2] !== undefined ? (parseInt(String(cols[2]).replace(/\D/g, ''), 10) || (revenue > 0 ? 1 : 0)) : 0;
            cancelRate = cols[3] !== undefined ? round2(parseFlexibleDecimal(cols[3])) : 0;
            drivers = cols[4] !== undefined ? (parseInt(String(cols[4]).replace(/\D/g, ''), 10) || 0) : 0;
            discounts = cols[5] !== undefined ? round2(parseFlexibleDecimal(cols[5])) : 0;
            canceled = cols[6] !== undefined ? sanitizeCanceledCount(cols[6], rides) : 0;
            if (canceled === 0 && cancelRate > 0 && cancelRate < 100 && rides > 0) {
              canceled = Math.round((rides * cancelRate) / (100 - cancelRate));
            }
            ticketAvg =
              cols[7] !== undefined && parseFlexibleDecimal(cols[7]) > 0
                ? round2(parseFlexibleDecimal(cols[7]))
                : rides > 0
                ? round2(revenue / rides)
                : 0;
            perKm = cols[8] !== undefined ? round2(parseFlexibleDecimal(cols[8])) : 0;
          }

          if (revenue <= 0 && rides <= 0 && canceled <= 0) return;

          if (!monthlyMap.has(monthKey)) {
            monthlyMap.set(monthKey, {
              period: monthKey,
              label: formatMonthLabelFromPeriod(monthKey),
              revenue,
              rides,
              cancelRateSum: cancelRate,
              cancelRateCount: cancelRate > 0 ? 1 : 0,
              drivers,
              discounts,
              canceled,
              ticketAvg,
              perKmWeightedSum: perKm > 0 && rides > 0 ? perKm * rides : 0,
              perKmWeightTotal: perKm > 0 && rides > 0 ? rides : 0,
              daysCount: 1,
              dailyMap: new Map()
            });
          } else {
            const acc = monthlyMap.get(monthKey);
            acc.revenue = round2(acc.revenue + revenue);
            acc.rides += rides;
            if (cancelRate > 0) {
              acc.cancelRateSum += cancelRate;
              acc.cancelRateCount += 1;
            }
            acc.drivers = Math.max(acc.drivers, drivers);
            acc.discounts = round2(acc.discounts + discounts);
            acc.canceled += canceled;
            if (perKm > 0 && rides > 0) {
              acc.perKmWeightedSum += perKm * rides;
              acc.perKmWeightTotal += rides;
            }
            acc.daysCount += 1;
          }

          const currentAcc = monthlyMap.get(monthKey);
          if (dayNum && dayNum >= 1 && dayNum <= 31) {
            if (!currentAcc.dailyMap.has(dayNum)) {
              currentAcc.dailyMap.set(dayNum, { day: dayNum, revenue, rides });
            } else {
              const dEntry = currentAcc.dailyMap.get(dayNum);
              dEntry.revenue = round2(dEntry.revenue + revenue);
              dEntry.rides += rides;
            }
          }
        });

        const consolidatedRows = Array.from(monthlyMap.values()).map((acc) => {
          const totalAttempts = acc.rides + acc.canceled;
          const computedCancelRate =
            acc.canceled > 0 && totalAttempts > 0
              ? round2((acc.canceled / totalAttempts) * 100)
              : acc.cancelRateCount > 0
              ? round2(acc.cancelRateSum / acc.cancelRateCount)
              : 0;
          const computedCanceled =
            acc.canceled > 0
              ? acc.canceled
              : computedCancelRate > 0 && computedCancelRate < 100 && acc.rides > 0
              ? Math.round((acc.rides * computedCancelRate) / (100 - computedCancelRate))
              : 0;

          const hasDailyRecords = acc.dailyMap && acc.dailyMap.size > 0;
          let dailyData = [];
          if (hasDailyRecords) {
            const maxDayImported = Math.max(...Array.from(acc.dailyMap.keys()));
            for (let d = 1; d <= maxDayImported; d++) {
              const item = acc.dailyMap.get(d);
              dailyData.push({
                day: d,
                revenue: item ? round2(item.revenue) : 0,
                rides: item ? Number(item.rides || 0) : 0
              });
            }
          }

          return {
            period: acc.period,
            label: acc.label,
            revenue: acc.revenue,
            rides: acc.rides,
            cancelRate: computedCancelRate,
            drivers: acc.drivers,
            discounts: acc.discounts,
            canceled: computedCanceled,
            ticketAvg: acc.rides > 0 ? round2(acc.revenue / acc.rides) : acc.ticketAvg,
            perKm: acc.perKmWeightTotal > 0 ? round2(acc.perKmWeightedSum / acc.perKmWeightTotal) : 0,
            dailyData
          };
        });

        return { rows: consolidatedRows, hourlyCounts: detectedHourlyCounts };
      }

      async function handleAnnualCsvFileSelect(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;

        const statusEl = getElementSafe('annualFileStatus');
        if (file.name.toLowerCase().endsWith('.pdf')) {
          if (statusEl) statusEl.textContent = `Lendo PDF anual "${file.name}"...`;
          try {
            const fullText = await extractRowsTextFromPdfFile(file);
            setValueSafe('annualRawTextarea', fullText);
            if (statusEl) statusEl.textContent = `PDF "${file.name}" lido! Clique em Consolidar Mês Fechado.`;
            showToast(`PDF "${file.name}" extraído! Clique em Consolidar Mês Fechado.`, 'info');
          } catch (err) {
            if (statusEl) statusEl.textContent = 'Cole o texto do PDF na caixa abaixo para consolidar por mês.';
            showToast('Cole o texto do PDF na caixa abaixo para importar.', 'info');
          }
          return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
          setValueSafe('annualRawTextarea', String(e.target.result || ''));
          if (statusEl) statusEl.textContent = `Arquivo "${file.name}" carregado! Clique em Consolidar Mês Fechado.`;
          showToast(`Arquivo "${file.name}" carregado! Clique em Consolidar Mês Fechado.`, 'info');
        };
        reader.readAsText(file, 'UTF-8');
      }

      function importAnnualReportFromTextarea() {
        const raw = getElementSafe('annualRawTextarea')?.value || '';
        const { rows, hourlyCounts } = parseAnnualCsvText(raw);

        if (rows.length === 0) {
          showToast('Nenhuma data ou mês válido encontrado. Verifique o formato (Ex: 2026-11 ou 15/11/2026).', 'error');
          return;
        }

        if (Object.keys(hourlyCounts).length > 0) {
          Object.entries(hourlyCounts).forEach(([hr, count]) => {
            annualState.hourlyStats[hr] = (annualState.hourlyStats[hr] || 0) + count;
          });
        }

        rows.forEach((newRow) => {
          const rowYear = newRow.period.slice(0, 4);
          if (!annualState.years[rowYear]) {
            annualState.years[rowYear] = [];
          }
          const yearList = annualState.years[rowYear];
          const idx = yearList.findIndex((m) => m.period === newRow.period);
          if (idx >= 0) {
            yearList[idx] = { ...yearList[idx], ...newRow };
          } else {
            yearList.push(newRow);
          }
          yearList.sort((a, b) => String(a.period).localeCompare(String(b.period)));
          annualState.selectedYear = rowYear;
        });

        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
        showToast(`${rows.length} mês(es) fechado(s) consolidado(s) e horários de demanda atualizados!`);
      }

      function recalculatePeakHoursFromHistory(silent = false) {
        const yr = annualState.selectedYear || '2026';
        const months = getCurrentYearMonths();
        const firstLabel = months.length > 0 ? months[0].label : `Jan/${yr}`;
        const lastLabel = months.length > 0 ? months[months.length - 1].label : `Hoje`;
        const totalRidesPeriod = months.reduce((acc, m) => acc + Number(m.rides || 0), 0);
        const avgMonthlyRides = months.length > 0 ? Math.round(totalRidesPeriod / months.length) : 0;

        const hourlyEntries = Object.entries(annualState.hourlyStats || {}).filter(([, c]) => Number(c) > 0);

        if (hourlyEntries.length >= 3) {
          hourlyEntries.sort((a, b) => Number(b[1]) - Number(a[1]));
          const top4 = hourlyEntries.slice(0, 4).sort((a, b) => Number(a[0]) - Number(b[0]));

          annualState.demandSlots = top4.map(([hr], idx) => {
            const startH = hr.padStart(2, '0');
            const endH = String((Number(hr) + 2) % 24).padStart(2, '0');
            return {
              id: `slot-calc-${idx}-${startH}`,
              title: `Pico #${idx + 1} (Alta Demanda)`,
              hours: `${startH}:00 às ${endH}:00`,
              discountPct: idx === 0 ? 6 : 5,
              note: 'Horário de maior concentração de chamadas no aplicativo.',
              active: true
            };
          });

          annualState.demandCalculationSummary = `Horários exatos calculados sobre registros reais de ${firstLabel} até ${lastLabel} (${totalRidesPeriod.toLocaleString('pt-BR')} corridas).`;
        } else {
          const intensityBoost = avgMonthlyRides >= 1200 ? 6 : avgMonthlyRides >= 800 ? 5 : 4;
          annualState.demandSlots = [
            {
              id: 'slot-manha',
              title: 'Pico Manhã (Trabalho & Escola)',
              hours: '06:40 às 08:50',
              discountPct: intensityBoost,
              note: 'Alta procura de passageiros saindo para trabalho e escola.',
              active: true
            },
            {
              id: 'slot-almoco',
              title: 'Pico Almoço & Comércio',
              hours: '11:30 às 13:20',
              discountPct: Math.max(3, intensityBoost - 1),
              note: 'Alta rotatividade no centro comercial e restaurantes.',
              active: true
            },
            {
              id: 'slot-tarde',
              title: 'Pico Fim de Tarde (Horário Nobre)',
              hours: '17:10 às 19:20',
              discountPct: intensityBoost + 1,
              note: 'Maior volume de chamadas do dia — fique online para maximizar ganhos.',
              active: true
            },
            {
              id: 'slot-noite',
              title: 'Pico Noturno & Lazer',
              hours: '21:00 às 00:40',
              discountPct: intensityBoost,
              note: 'Retorno de eventos, restaurantes e turnos noturnos.',
              active: true
            }
          ];

          annualState.demandCalculationSummary = `Cálculo atualizado de ${firstLabel} até ${lastLabel} (${months.length} mês(es) fechado(s) • ${totalRidesPeriod.toLocaleString('pt-BR')} corridas) e sincronizado com o Portal do Motorista.`;
        }

        saveAnnualState();
        renderAnnualAdminSection();
        renderDriverDemandNotification();

        if (!silent) {
          showToast(`Horários exatos calculados (${firstLabel} até ${lastLabel}) e enviados aos motoristas!`);
        }
      }

      function handleManualAnnualMonthSubmit(event) {
        event.preventDefault();
        const periodRaw = getElementSafe('manualAnnualPeriodInput')?.value || '';
        const monthKey = extractMonthKeyFromPeriod(periodRaw);
        if (!/^\d{4}-\d{2}$/.test(monthKey)) {
          showToast('Informe o mês no formato AAAA-MM (ex.: 2026-12) ou MM/AAAA (ex.: 12/2026).', 'error');
          return;
        }

        const revenue = round2(parseFloat(getElementSafe('manualAnnualRevenueInput')?.value || '0'));
        const rides = parseInt(getElementSafe('manualAnnualRidesInput')?.value || '0', 10) || 0;
        const cancelRate = round2(parseFloat(getElementSafe('manualAnnualCancelInput')?.value || '0'));
        const perKm = round2(parseFloat(getElementSafe('manualAnnualPerKmInput')?.value || '0'));
        const ticketAvg = rides > 0 ? round2(revenue / rides) : 0;

        const yr = monthKey.slice(0, 4);
        if (!annualState.years[yr]) annualState.years[yr] = [];
        const yearList = annualState.years[yr];

        const rowObj = {
          period: monthKey,
          label: formatMonthLabelFromPeriod(monthKey),
          revenue,
          rides,
          cancelRate,
          drivers: ZippeFleetModule.getDrivers().length || 6,
          discounts: 0,
          canceled: cancelRate > 0 && cancelRate < 100 && rides > 0 ? Math.round((rides * cancelRate) / (100 - cancelRate)) : 0,
          ticketAvg,
          perKm
        };

        const idx = yearList.findIndex((m) => m.period === monthKey);
        if (idx >= 0) {
          yearList[idx] = { ...yearList[idx], ...rowObj };
        } else {
          yearList.push(rowObj);
        }
        yearList.sort((a, b) => String(a.period).localeCompare(String(b.period)));
        annualState.selectedYear = yr;

        setValueSafe('manualAnnualPeriodInput', '');
        setValueSafe('manualAnnualRevenueInput', '');
        setValueSafe('manualAnnualRidesInput', '');
        setValueSafe('manualAnnualCancelInput', '');
        setValueSafe('manualAnnualPerKmInput', '');

        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
        showToast(`Mês fechado ${rowObj.label} salvo com sucesso!`);
      }

      function updateAnnualMonthInline(periodKey, field, rawVal) {
        const months = getCurrentYearMonths();
        const row = months.find((m) => m.period === periodKey);
        if (!row) return;

        if (field === 'revenue') {
          row.revenue = round2(parseFlexibleDecimal(rawVal));
        } else if (field === 'rides') {
          row.rides = parseInt(String(rawVal).replace(/\D/g, ''), 10) || 0;
        }
        row.ticketAvg = row.rides > 0 ? round2(row.revenue / row.rides) : 0;

        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
      }

      function deleteAnnualMonthRow(periodKey) {
        const yr = annualState.selectedYear || '2026';
        annualState.years[yr] = (annualState.years[yr] || []).filter((m) => m.period !== periodKey);
        if (selectedAnnualChartPeriod === periodKey) {
          selectedAnnualChartPeriod = null;
          selectedAnnualDailyBarDay = null;
        }
        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
        showToast('Mês removido e horários recalculados automaticamente.', 'info');
      }

      function openResetAnnualYearModal() {
        const yr = annualState.selectedYear || '2026';
        openConfirmDialog(
          `Zerar / Resetar Desempenho de ${yr}`,
          `Esta ação apagará todos os meses fechados, registros horários e o histórico acumulado do ano de ${yr} para você importar um novo relatório limpo. Os dados dos motoristas na aba da frota não serão afetados. Confirmar?`,
          () => {
            annualState.years[yr] = [];
            annualState.hourlyStats = {};
            selectedAnnualChartPeriod = null;
            selectedAnnualDailyBarDay = null;
            recalculatePeakHoursFromHistory(true);
            saveAnnualState();
            renderAnnualAdminSection();
            showToast(`Histórico anual de ${yr} zerado e horários de demanda resetados!`, 'info');
          }
        );
      }

      function restoreDefaultAnnualData() {
        const def = createDefaultAnnualState();
        annualState.years['2026'] = def.years['2026'];
        annualState.selectedYear = '2026';
        selectedAnnualChartPeriod = null;
        selectedAnnualDailyBarDay = null;
        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
        showToast('Histórico anual Jan–Nov/2026 restaurado com sucesso!', 'info');
      }

      function exportAnnualCsv() {
        const yr = annualState.selectedYear || '2026';
        const months = getCurrentYearMonths();
        const header = 'Periodo;Mes;Faturamento;Corridas_Finalizadas;Cancelamento_Pct;Motoristas;Ticket_Medio;Valor_KM\n';
        const body = months
          .map((m) =>
            [
              m.period,
              m.label,
              round2(m.revenue).toFixed(2).replace('.', ','),
              m.rides,
              round2(m.cancelRate).toFixed(1).replace('.', ','),
              m.drivers || 0,
              round2(m.ticketAvg).toFixed(2).replace('.', ','),
              round2(m.perKm).toFixed(2).replace('.', ',')
            ].join(';')
          )
          .join('\n');

        const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `zippe-car-desempenho-${yr}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast(`CSV anual de ${yr} exportado!`);
      }

      function updateDemandSlotField(slotId, field, value) {
        const slot = annualState.demandSlots.find((s) => s.id === slotId);
        if (!slot) return;
        if (field === 'active') {
          slot.active = Boolean(value);
        } else if (field === 'discountPct') {
          const parsed = parseFloat(value);
          slot.discountPct = !Number.isNaN(parsed) && parsed >= 0 ? parsed : 0;
        } else if (field === 'note') {
          slot.note = sanitizeConfidentialCompanyNote(value);
        } else {
          slot[field] = String(value || '');
        }
        saveAnnualState();
        renderDemandSlotsAdmin();
        renderDriverDemandNotification();
      }

      function addNewDemandSlot() {
        annualState.demandSlots.push({
          id: `slot-${Date.now()}`,
          title: 'Nova Janela de Pico',
          hours: '18:00 às 20:00',
          discountPct: 5,
          note: 'Alta demanda prevista na região.',
          active: true
        });
        saveAnnualState();
        renderDemandSlotsAdmin();
        renderDriverDemandNotification();
        showToast('Nova faixa de horário adicionada e enviada aos motoristas!');
      }

      function removeDemandSlot(slotId) {
        annualState.demandSlots = annualState.demandSlots.filter((s) => s.id !== slotId);
        saveAnnualState();
        renderDemandSlotsAdmin();
        renderDriverDemandNotification();
        showToast('Faixa horária removida.', 'info');
      }

      function renderDemandSlotsAdmin() {
        const container = getElementSafe('demandSlotsAdminList');
        if (!container) return;

        if (!annualState.demandSlots || annualState.demandSlots.length === 0) {
          container.innerHTML = `<p class="text-xs text-slate-400 italic">Nenhuma faixa de horário cadastrada. Clique em "⚡ Recalcular Agora" ou "+ Nova Faixa".</p>`;
          return;
        }

        container.innerHTML = annualState.demandSlots
          .map(
            (slot) => `
            <div class="rounded-2xl p-3.5 border ${slot.active ? 'bg-[#F0F5FF]/80 border-blue-200' : 'bg-slate-50 border-slate-200 opacity-75'} space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label class="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    ${slot.active ? 'checked' : ''}
                    onchange="updateDemandSlotField('${slot.id}', 'active', this.checked)"
                    class="w-4 h-4 rounded border-blue-300 text-[#0066CC] focus:ring-[#0066CC]"
                  />
                  <span class="text-xs font-extrabold ${slot.active ? 'text-[#002366]' : 'text-slate-500'}">
                    ${slot.active ? 'Notificando no Portal do Motorista' : 'Pausado'}
                  </span>
                </label>

                <button
                  type="button"
                  onclick="removeDemandSlot('${slot.id}')"
                  class="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Remover
                </button>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value="${slot.title.replace(/"/g, '&quot;')}"
                  onchange="updateDemandSlotField('${slot.id}', 'title', this.value)"
                  placeholder="Nome do turno (Ex: Pico Manhã)"
                  class="sm:col-span-5 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-[#002366] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
                />
                <input
                  type="text"
                  value="${slot.hours.replace(/"/g, '&quot;')}"
                  onchange="updateDemandSlotField('${slot.id}', 'hours', this.value)"
                  placeholder="Horário (Ex: 06:40 às 08:50)"
                  class="sm:col-span-4 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
                />
                <div class="sm:col-span-3 flex items-center gap-1 bg-white rounded-xl border border-emerald-300 px-2.5 py-1.5">
                  <span class="text-[11px] font-bold text-emerald-700">Deságio:</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value="${slot.discountPct}"
                    onchange="updateDemandSlotField('${slot.id}', 'discountPct', this.value)"
                    class="w-full text-right text-xs font-black text-emerald-700 focus:outline-none"
                  />
                  <span class="text-xs font-black text-emerald-700">%</span>
                </div>
              </div>

              <input
                type="text"
                value="${sanitizeConfidentialCompanyNote(slot.note).replace(/"/g, '&quot;')}"
                onchange="updateDemandSlotField('${slot.id}', 'note', this.value)"
                placeholder="Orientação curta exibida para o motorista..."
                class="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
              />
            </div>
          `
          )
          .join('');
      }

      // ETAPA 1: Renderizador do Mapa Visual de Horários de Pico & Ociosos (00h às 23h)
      function renderHourlyPeakAndIdleChart() {
        const chartEl = getElementSafe('hourlyDemandChartContainer');
        const peakChipsEl = getElementSafe('topPeakHoursChips');
        const idleChipsEl = getElementSafe('topIdleHoursChips');
        const sourceBadgeEl = getElementSafe('hourlySourceBadge');
        if (!chartEl || !peakChipsEl || !idleChipsEl) return;

        const months = getCurrentYearMonths();
        const totalYearRides = months.reduce((acc, m) => acc + Number(m.rides || 0), 0);

        const rawStats = annualState.hourlyStats || {};
        const realCountTotal = Object.values(rawStats).reduce((acc, v) => acc + Number(v || 0), 0);
        const hasRealHourlyLogs = realCountTotal >= 5;

        if (sourceBadgeEl) {
          sourceBadgeEl.textContent = hasRealHourlyLogs
            ? `Dados Reais (${realCountTotal.toLocaleString('pt-BR')} registros horários)`
            : 'Perfil Estimado (Importe PDF/CSV com horários para refinar)';
        }

        const defaultWeights24h = [
          0.012, 0.007, 0.004, 0.004, 0.006, 0.015,
          0.048, 0.082, 0.068, 0.044, 0.046, 0.064,
          0.072, 0.056, 0.041, 0.043, 0.058, 0.088,
          0.094, 0.069, 0.049, 0.042, 0.022, 0.016
        ];

        const baseVolume = Math.max(totalYearRides, 1200);
        const hourlyData = Array.from({ length: 24 }, (_, hr) => {
          const hrKey = String(hr).padStart(2, '0');
          const count = hasRealHourlyLogs
            ? Number(rawStats[hrKey] || 0)
            : Math.round(baseVolume * defaultWeights24h[hr]);
          return {
            hour: hr,
            label: `${hrKey}h`,
            rangeLabel: `${hrKey}:00 às ${String((hr + 1) % 24).padStart(2, '0')}:00`,
            count
          };
        });

        const totalHourlyVolume = hourlyData.reduce((acc, item) => acc + item.count, 0) || 1;
        const maxHourlyCount = Math.max(...hourlyData.map((d) => d.count), 1);

        const sortedDesc = [...hourlyData].sort((a, b) => b.count - a.count);
        const topPeaks = sortedDesc.slice(0, 4);
        const topIdles = [...hourlyData].sort((a, b) => a.count - b.count).slice(0, 4);

        const peakSet = new Set(topPeaks.map((p) => p.hour));
        const idleSet = new Set(topIdles.map((i) => i.hour));

        peakChipsEl.innerHTML = topPeaks
          .map((p) => {
            const sharePct = ((p.count / totalHourlyVolume) * 100).toFixed(1).replace('.', ',');
            return `
              <div class="px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs flex items-center gap-1.5 shadow-2xs">
                <span class="font-black text-emerald-700">${p.rangeLabel}</span>
                <span class="text-[11px] font-bold text-slate-500">(${sharePct}%)</span>
              </div>
            `;
          })
          .join('');

        idleChipsEl.innerHTML = topIdles
          .map((item) => {
            const sharePct = ((item.count / totalHourlyVolume) * 100).toFixed(1).replace('.', ',');
            return `
              <div class="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs flex items-center gap-1.5 shadow-2xs">
                <span class="font-black text-amber-700">${item.rangeLabel}</span>
                <span class="text-[11px] font-bold text-slate-500">(${sharePct}%)</span>
              </div>
            `;
          })
          .join('');

        chartEl.innerHTML = `
          <div class="min-w-[760px] space-y-2">
            <div class="grid gap-1 items-end pt-3" style="grid-template-columns: repeat(24, minmax(26px, 1fr));">
              ${hourlyData
                .map((d) => {
                  const barHeight = Math.max(10, Math.round((d.count / maxHourlyCount) * 116));
                  const isPeak = peakSet.has(d.hour);
                  const isIdle = idleSet.has(d.hour);
                  const sharePct = ((d.count / totalHourlyVolume) * 100).toFixed(1).replace('.', ',');

                  const barGradient = isPeak
                    ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                    : isIdle
                    ? 'bg-gradient-to-t from-amber-500 to-amber-300'
                    : 'bg-gradient-to-t from-[#002366] to-[#0066CC]';

                  const labelColor = isPeak
                    ? 'text-emerald-700 font-black'
                    : isIdle
                    ? 'text-amber-700 font-extrabold'
                    : 'text-slate-600 font-bold';

                  return `
                    <div
                      class="flex flex-col items-center gap-1.5 group"
                      title="${d.rangeLabel} — ${d.count.toLocaleString('pt-BR')} corridas (${sharePct}% do dia)"
                    >
                      <span class="text-[9px] font-bold text-slate-500 group-hover:text-[#002366]">
                        ${sharePct}%
                      </span>
                      <div class="w-full h-[120px] flex items-end justify-center bg-white/80 rounded-lg border border-blue-100/80 p-0.5">
                        <div
                          class="w-full rounded-md transition-all duration-300 group-hover:brightness-110 ${barGradient}"
                          style="height: ${barHeight}px"
                        ></div>
                      </div>
                      <span class="text-[10px] ${labelColor}">${d.label}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `;
      }

      function setAnnualChartMetricMode(mode) {
        annualChartMetricMode = mode === 'rides' ? 'rides' : 'revenue';
        const revBtn = getElementSafe('annualChartModeRevBtn');
        const ridesBtn = getElementSafe('annualChartModeRidesBtn');
        if (revBtn && ridesBtn) {
          if (annualChartMetricMode === 'revenue') {
            revBtn.className = 'px-2.5 py-1 rounded-lg bg-[#002366] text-white transition-colors cursor-pointer';
            ridesBtn.className = 'px-2.5 py-1 rounded-lg text-[#002366] hover:bg-white transition-colors cursor-pointer';
          } else {
            ridesBtn.className = 'px-2.5 py-1 rounded-lg bg-[#002366] text-white transition-colors cursor-pointer';
            revBtn.className = 'px-2.5 py-1 rounded-lg text-[#002366] hover:bg-white transition-colors cursor-pointer';
          }
        }
        renderAnnualAdminSection();
      }

      function selectAnnualChartMonth(periodKey) {
        selectedAnnualChartPeriod = selectedAnnualChartPeriod === periodKey ? null : periodKey;
        selectedAnnualDailyBarDay = null;
        renderAnnualAdminSection();
      }

      function selectAnnualDailyBar(dayNum) {
        selectedAnnualDailyBarDay = selectedAnnualDailyBarDay === dayNum ? null : dayNum;
        renderAnnualAdminSection();
      }

      function updateAnnualSingleDayInline(periodKey, dayNum, field, rawVal) {
        const months = getCurrentYearMonths();
        const monthObj = months.find((m) => m.period === periodKey);
        if (!monthObj) return;

        const totalDays = getDaysInMonthPeriod(periodKey);
        const currentCompleted = getCompletedDaysCountForMonth(monthObj, months);
        const targetCount = Math.max(currentCompleted, dayNum);

        if (!Array.isArray(monthObj.dailyData) || monthObj.dailyData.length === 0) {
          const revSeries = buildDailyEvolutionSeries(monthObj, false, months);
          const ridesSeries = buildDailyEvolutionSeries(monthObj, true, months);
          monthObj.dailyData = Array.from({ length: totalDays }, (_, idx) => ({
            day: idx + 1,
            revenue: idx < revSeries.length ? round2(revSeries[idx]) : 0,
            rides: idx < ridesSeries.length ? Number(ridesSeries[idx] || 0) : 0
          }));
        } else if (monthObj.dailyData.length < totalDays) {
          for (let d = monthObj.dailyData.length + 1; d <= totalDays; d++) {
            monthObj.dailyData.push({ day: d, revenue: 0, rides: 0 });
          }
        }

        const dayEntry = monthObj.dailyData.find((item) => Number(item.day) === Number(dayNum));
        if (!dayEntry) return;

        if (field === 'revenue') {
          dayEntry.revenue = Math.max(0, round2(parseFlexibleDecimal(rawVal)));
        } else if (field === 'rides') {
          dayEntry.rides = Math.max(0, parseInt(String(rawVal).replace(/\D/g, ''), 10) || 0);
        }

        monthObj.revenue = round2(monthObj.dailyData.reduce((acc, d) => acc + Number(d.revenue || 0), 0));
        monthObj.rides = monthObj.dailyData.reduce((acc, d) => acc + Number(d.rides || 0), 0);
        monthObj.ticketAvg = monthObj.rides > 0 ? round2(monthObj.revenue / monthObj.rides) : 0;

        recalculatePeakHoursFromHistory(true);
        saveAnnualState();
        renderAnnualAdminSection();
        showToast(`Dia ${dayNum} (${monthObj.label}) atualizado com sucesso!`);
      }

      function getDaysInMonthPeriod(periodStr) {
        const m = String(periodStr || '').match(/^(\d{4})-(\d{2})$/);
        if (!m) return 30;
        const year = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        return new Date(year, month, 0).getDate();
      }

      function getCompletedDaysCountForMonth(monthObj, allMonths = []) {
        const totalDays = getDaysInMonthPeriod(monthObj.period);
        if (Array.isArray(monthObj.dailyData) && monthObj.dailyData.length > 0) {
          return totalDays;
        }
        const m = String(monthObj.period || '').match(/^(\d{4})-(\d{2})$/);
        if (!m) return totalDays;
        const year = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);

        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth() + 1;

        if (year > curYear || (year === curYear && month > curMonth)) {
          return totalDays;
        }
        if (year === curYear && month === curMonth) {
          return Math.max(1, Math.min(totalDays, now.getDate()));
        }

        const isLastInSeries =
          allMonths.length > 0 && allMonths[allMonths.length - 1].period === monthObj.period;
        if (isLastInSeries && allMonths.length >= 2) {
          const prevMonth = allMonths[allMonths.length - 2];
          const prevRev = Number(prevMonth.revenue || 0);
          const curRev = Number(monthObj.revenue || 0);
          if (prevRev > 0 && curRev > 0 && curRev < prevRev * 0.8) {
            const estimatedDays = Math.round((curRev / prevRev) * totalDays);
            return Math.max(1, Math.min(totalDays - 1, estimatedDays));
          }
        }
        return totalDays;
      }

      function buildDailyEvolutionSeries(monthObj, isRidesMode, allMonths = []) {
        const totalDays = getDaysInMonthPeriod(monthObj.period);
        const completedDays = getCompletedDaysCountForMonth(monthObj, allMonths);
        if (completedDays <= 0) return [];

        if (Array.isArray(monthObj.dailyData) && monthObj.dailyData.length > 0) {
          const realSeries = [];
          for (let d = 0; d < totalDays; d++) {
            const entry = monthObj.dailyData[d];
            if (!entry) {
              realSeries.push(0);
            } else {
              realSeries.push(isRidesMode ? Number(entry.rides || 0) : round2(Number(entry.revenue || 0)));
            }
          }
          return realSeries;
        }

        const totalMetric = isRidesMode ? Number(monthObj.rides || 0) : Number(monthObj.revenue || 0);
        if (totalMetric <= 0) return Array.from({ length: totalDays }, () => 0);

        const ym = String(monthObj.period || '2026-01').match(/^(\d{4})-(\d{2})$/);
        const year = ym ? parseInt(ym[1], 10) : 2026;
        const monthIdx = ym ? parseInt(ym[2], 10) - 1 : 0;

        const dayWeights = [];
        for (let d = 1; d <= completedDays; d++) {
          const dow = new Date(year, monthIdx, d).getDay();
          const dowWeight = dow === 5 ? 1.24 : dow === 6 ? 1.28 : dow === 0 ? 0.84 : dow === 1 ? 0.92 : 1.0;
          const wave = 1 + 0.08 * Math.sin((d / totalDays) * Math.PI * 3);
          dayWeights.push(dowWeight * wave);
        }

        const weightSum = dayWeights.reduce((acc, w) => acc + w, 0) || 1;
        const series = dayWeights.map((w) =>
          isRidesMode ? Math.max(1, Math.round((totalMetric * w) / weightSum)) : round2((totalMetric * w) / weightSum)
        );

        const currentSum = series.reduce((acc, v) => acc + v, 0);
        const diff = isRidesMode ? Math.round(totalMetric - currentSum) : round2(totalMetric - currentSum);
        if (series.length > 0) {
          series[series.length - 1] = isRidesMode
            ? Math.max(0, series[series.length - 1] + diff)
            : round2(Math.max(0, series[series.length - 1] + diff));
        }
        while (series.length < totalDays) {
          series.push(0);
        }
        return series;
      }

      function getPartnerFinancePeriod() {
        return `${annualState.selectedYear || '2026'}-${selectedAnnualMonth || '01'}`;
      }
      function getPartnerFinanceRecord() {
        if (!annualState.companyFinance || typeof annualState.companyFinance !== 'object') annualState.companyFinance = {};
        const period = getPartnerFinancePeriod();
        if (!annualState.companyFinance[period]) annualState.companyFinance[period] = {
          taxPct: 6, reservePct: 0, costs: [], partners: [{ name: 'Caique', share: 70 }, { name: 'Henrique', share: 30 }]
        };
        const record = annualState.companyFinance[period];
        if (!Array.isArray(record.costs)) record.costs = [];
        if (!Array.isArray(record.partners) || !record.partners.length) record.partners = [{ name: 'Sócio 1', share: 50 }, { name: 'Sócio 2', share: 50 }];
        return record;
      }
      function calculatePartnerFinance() {
        const period = getPartnerFinancePeriod();
        const row = (annualState.years[String(annualState.selectedYear)] || []).find((item) => String(item.period) === period);
        const gross = Math.max(0, Number(row?.revenue || 0));
        const record = getPartnerFinanceRecord();
        const companyPct = 13;
        const companyRevenue = round2(gross * companyPct / 100);
        const tax = round2(companyRevenue * Math.max(0, Number(record.taxPct || 0)) / 100);
        const costs = round2(record.costs.reduce((sum, item) => sum + Math.max(0, Number(item.value || 0)), 0));
        const reserve = round2(companyRevenue * Math.max(0, Number(record.reservePct || 0)) / 100);
        const profit = round2(Math.max(0, companyRevenue - tax - costs - reserve));
        const shareTotal = record.partners.reduce((sum, item) => sum + Math.max(0, Number(item.share || 0)), 0);
        return { period, gross, companyPct, companyRevenue, tax, costs, reserve, profit, shareTotal, record };
      }
      function renderPartnerFinance() {
        const data = calculatePartnerFinance();
        const monthNames = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
        setTextSafe('partnerFinancePeriodLabel', `${monthNames[Number(selectedAnnualMonth)-1]}/${annualState.selectedYear}`);
        setTextSafe('partnerGrossRevenue', formatBRL(data.gross));
        setTextSafe('partnerCompanyRevenue', formatBRL(data.companyRevenue));
        setTextSafe('partnerTaxAmount', formatBRL(data.tax));
        setTextSafe('partnerCostsAmount', formatBRL(data.costs));
        setTextSafe('partnerReserveAmount', formatBRL(data.reserve));
        setTextSafe('partnerDistributableProfit', formatBRL(data.profit));
        const taxInput = getElementSafe('partnerTaxPct'); if (taxInput && document.activeElement !== taxInput) taxInput.value = data.record.taxPct;
        const reserveInput = getElementSafe('partnerReservePct'); if (reserveInput && document.activeElement !== reserveInput) reserveInput.value = data.record.reservePct;
        const costsList = getElementSafe('partnerCompanyCostsList');
        if (costsList) costsList.innerHTML = data.record.costs.length ? data.record.costs.map((item, index) => `<div class="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2"><span class="min-w-0 truncate font-semibold text-slate-700">${escapePartnerHtml(item.description)}</span><span class="font-extrabold text-[#002366]">${formatBRL(item.value)}</span><button type="button" onclick="removePartnerCompanyCost(${index})" class="text-rose-600 font-black" aria-label="Remover custo">×</button></div>`).join('') : 'Nenhum custo registrado.';
        const shares = getElementSafe('partnerSharesList');
        if (shares) shares.innerHTML = data.record.partners.map((partner, index) => `<div class="rounded-lg border border-slate-200 p-2"><label class="block text-[10px] font-bold text-slate-500">Sócio ${index+1} — Nome</label><input value="${escapePartnerHtml(partner.name)}" onchange="updatePartnerShare(${index}, 'name', this.value)" class="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-bold"><label class="block text-[10px] font-bold text-slate-500 mt-1">Participação (%)</label><input type="number" min="0" max="100" step="0.01" value="${Number(partner.share)||0}" onchange="updatePartnerShare(${index}, 'share', this.value)" class="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-bold"></div>`).join('');
        const validation = getElementSafe('partnerSharesValidation');
        if (validation) { validation.textContent = `Participações somam ${data.shareTotal.toFixed(2).replace('.', ',')}%. ${Math.abs(data.shareTotal-100)<0.001?'Participações somam 100%.':'Ajuste para totalizar 100%.'}`; validation.className = `text-[10px] font-bold ${Math.abs(data.shareTotal-100)<0.001?'text-emerald-700':'text-rose-700'}`; }
        const payouts = getElementSafe('partnerPayoutsList');
        if (payouts) payouts.innerHTML = data.record.partners.map((partner) => `<div class="rounded-lg bg-emerald-50 p-2"><p class="text-[10px] font-bold text-emerald-700">${escapePartnerHtml(partner.name || 'Sócio')} · ${Number(partner.share)||0}%</p><p class="text-sm font-black text-emerald-800">${formatBRL(Math.abs(data.shareTotal-100)<0.001 ? data.profit * Number(partner.share||0)/100 : 0)}</p></div>`).join('');
      }
      function escapePartnerHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
      function updatePartnerFinanceSetting(field, value) { const record=getPartnerFinanceRecord(); record[field]=Math.min(100,Math.max(0,Number(value)||0)); saveAnnualState(); renderPartnerFinance(); }
      function addPartnerCompanyCost() { const desc=getElementSafe('partnerCostDescription')?.value.trim(); const value=Number(getElementSafe('partnerCostValue')?.value||0); if(!desc||value<=0){ alert('Informe a descrição e um valor maior que zero.'); return; } getPartnerFinanceRecord().costs.push({description:desc,value:round2(value)}); saveAnnualState(); getElementSafe('partnerCostDescription').value=''; getElementSafe('partnerCostValue').value=''; renderPartnerFinance(); }
      function removePartnerCompanyCost(index) { const record=getPartnerFinanceRecord(); record.costs.splice(index,1); saveAnnualState(); renderPartnerFinance(); }
      function updatePartnerShare(index, field, value) { const record=getPartnerFinanceRecord(); if(!record.partners[index]) return; record.partners[index][field]=field==='share'?Math.min(100,Math.max(0,Number(value)||0)):String(value).slice(0,60); saveAnnualState(); renderPartnerFinance(); }
      function printPartnerFinancialReport() { document.body.classList.add('partner-finance-print'); window.addEventListener('afterprint', () => document.body.classList.remove('partner-finance-print'), { once: true }); window.print(); }

      function renderAnnualAdminSection() {
        renderBonusBudgetManager();
        renderPartnerFinance();
        const yearSelect = getElementSafe('annualYearSelect');
        const allYears = Object.keys(annualState.years).sort();
        if (yearSelect) {
          yearSelect.innerHTML = allYears
            .map((yr) => `<option value="${yr}" ${yr === annualState.selectedYear ? 'selected' : ''}>${yr}</option>`)
            .join('');
        }
        const monthSelect = getElementSafe('annualMonthSelect');
        if (monthSelect) {
          const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
          monthSelect.innerHTML = monthNames.map((name, index) => {
            const value = String(index + 1).padStart(2, '0');
            return `<option value="${value}" ${value === selectedAnnualMonth ? 'selected' : ''}>${name}</option>`;
          }).join('');
        }
        setTextSafe('importAnnualYearLabel', annualState.selectedYear || '2026');
        setTextSafe('exportAnnualYearLabel', annualState.selectedYear || '2026');
        setTextSafe('resetAnnualYearLabel', annualState.selectedYear || '2026');

        const insightBox = getElementSafe('demandCalculationInsightBox');
        if (insightBox) {
          insightBox.innerHTML = `<div class="font-extrabold">📊 Base de Demanda (Jan até Hoje):</div><div class="text-slate-600">${annualState.demandCalculationSummary}</div>`;
        }

        const months = getCurrentYearMonths();
        let totalRev = 0;
        let totalRides = 0;
        let totalCanceled = 0;
        let sumCancel = 0;
        let sumPerKm = 0;
        let countPerKm = 0;
        let peakMonth = null;

        months.forEach((m) => {
          totalRev += Number(m.revenue || 0);
          totalRides += Number(m.rides || 0);
          const mCanceled = sanitizeCanceledCount(m.canceled, m.rides);
          totalCanceled += mCanceled;
          sumCancel += Number(m.cancelRate || 0);
          if (Number(m.perKm || 0) > 0) {
            sumPerKm += Number(m.perKm);
            countPerKm++;
          }
          if (!peakMonth || Number(m.revenue || 0) > Number(peakMonth.revenue || 0)) {
            peakMonth = m;
          }
        });

        const count = months.length || 1;
        const avgRev = months.length > 0 ? totalRev / count : 0;
        const avgRides = months.length > 0 ? Math.round(totalRides / count) : 0;
        const overallTicket = totalRides > 0 ? totalRev / totalRides : 0;
        const avgPerKm = countPerKm > 0 ? sumPerKm / countPerKm : 0;
        const avgCancel =
          totalCanceled > 0 && totalRides + totalCanceled > 0
            ? (totalCanceled / (totalRides + totalCanceled)) * 100
            : months.length > 0
            ? sumCancel / count
            : 0;

        setTextSafe('annualKpiTotalRevenue', formatBRL(totalRev));
        setTextSafe('annualKpiAvgRevenueSub', `Média mensal: ${formatBRL(avgRev)}`);
        setTextSafe('annualKpiTotalRides', totalRides.toLocaleString('pt-BR'));
        setTextSafe('annualKpiAvgRidesSub', `Média mensal: ${avgRides.toLocaleString('pt-BR')} corridas`);
        setTextSafe('annualKpiTicketAvg', formatBRL(overallTicket));
        setTextSafe('annualKpiPerKmSub', `Média por km: ${formatBRL(avgPerKm)}/km`);
        setTextSafe('annualKpiPeakMonth', peakMonth ? `${peakMonth.label} (${formatBRL(peakMonth.revenue)})` : '—');
        setTextSafe(
          'annualKpiCancelRateSub',
          `Cancelamentos recolhidos: ${totalCanceled.toLocaleString('pt-BR')} (${avgCancel.toFixed(1).replace('.', ',')}%)`
        );

        const chartContainer = getElementSafe('annualBarChartContainer');
        if (chartContainer) {
          if (months.length === 0) {
            chartContainer.innerHTML = `<p class="text-xs text-slate-400 italic py-6 text-center">Nenhum mês fechado lançado para ${annualState.selectedYear}. Importe um relatório ou lance um mês abaixo.</p>`;
          } else {
            const isRidesMode = annualChartMetricMode === 'rides';
            const values = months.map((m) => (isRidesMode ? Number(m.rides || 0) : Number(m.revenue || 0)));
            const maxVal = Math.max(...values, 1);
            const avgVal = values.reduce((acc, v) => acc + v, 0) / values.length;
            const chartHeightPx = 176;
            const avgLineBottomPx = Math.min(chartHeightPx - 8, Math.max(8, Math.round((avgVal / maxVal) * chartHeightPx)));

            let bestIdx = 0;
            values.forEach((v, idx) => {
              if (v > values[bestIdx]) bestIdx = idx;
            });

            const formatMetricCompact = (v) =>
              isRidesMode
                ? `${Math.round(v).toLocaleString('pt-BR')}`
                : formatBRL(v).replace(',00', '');

            if (!selectedAnnualChartPeriod || !months.some((m) => m.period === selectedAnnualChartPeriod)) {
              selectedAnnualChartPeriod = months[bestIdx].period;
            }
            const activeDetailIdx = months.findIndex((m) => m.period === selectedAnnualChartPeriod);
            const activeDetailMonth = months[activeDetailIdx >= 0 ? activeDetailIdx : bestIdx];
            const prevDetailMonth = activeDetailIdx > 0 ? months[activeDetailIdx - 1] : null;

            const detailVarPct =
              prevDetailMonth && Number(prevDetailMonth.revenue) > 0
                ? ((Number(activeDetailMonth.revenue) - Number(prevDetailMonth.revenue)) / Number(prevDetailMonth.revenue)) * 100
                : null;
            const detailVarDiff = prevDetailMonth
              ? round2(Number(activeDetailMonth.revenue) - Number(prevDetailMonth.revenue))
              : null;

            const totalDaysInSelectedMonth = getDaysInMonthPeriod(activeDetailMonth.period);
            const dailySeries = buildDailyEvolutionSeries(activeDetailMonth, isRidesMode, months);
            const dailyRidesSeries = buildDailyEvolutionSeries(activeDetailMonth, true, months);
            const dailyRevenueSeries = buildDailyEvolutionSeries(activeDetailMonth, false, months);
            const filledDaysList = dailyRevenueSeries.filter((v, i) => Number(v || 0) > 0 || Number(dailyRidesSeries[i] || 0) > 0);
            const completedDaysCount = filledDaysList.length;
            const maxDailyVal = dailySeries.length > 0 ? Math.max(...dailySeries, 1) : 1;
            const activeDailyVals = dailySeries.filter((v, i) => Number(dailyRevenueSeries[i] || 0) > 0 || Number(dailyRidesSeries[i] || 0) > 0);
            const avgDailyVal = activeDailyVals.length > 0
              ? activeDailyVals.reduce((acc, v) => acc + v, 0) / activeDailyVals.length
              : 0;
            let bestDayNum = null;
            if (completedDaysCount > 0) {
              let bestDayIdx = 0;
              dailyRidesSeries.forEach((v, idx) => {
                if (Number(v || 0) > Number(dailyRidesSeries[bestDayIdx] || 0)) {
                  bestDayIdx = idx;
                }
              });
              bestDayNum = bestDayIdx + 1;
            }
            if (selectedAnnualDailyBarDay !== null && (selectedAnnualDailyBarDay < 1 || selectedAnnualDailyBarDay > totalDaysInSelectedMonth)) {
              selectedAnnualDailyBarDay = null;
            }
            const activeDayIdx = selectedAnnualDailyBarDay !== null ? selectedAnnualDailyBarDay - 1 : null;
            const activeDayRides =
              activeDayIdx !== null ? Number(dailyRidesSeries[activeDayIdx] || 0) : 0;
            const activeDayRevenue =
              activeDayIdx !== null ? Number(dailyRevenueSeries[activeDayIdx] || 0) : 0;
            const activeDayTicket = activeDayRides > 0 ? round2(activeDayRevenue / activeDayRides) : 0;

            const ymParts = String(activeDetailMonth.period || '2026-01').match(/^(\d{4})-(\d{2})$/);
            const selYearNum = ymParts ? parseInt(ymParts[1], 10) : 2026;
            const selMonthZeroIdx = ymParts ? parseInt(ymParts[2], 10) - 1 : 0;
            const weekdayShortLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
            const activeDayWeekday =
              selectedAnnualDailyBarDay !== null
                ? weekdayShortLabels[new Date(selYearNum, selMonthZeroIdx, selectedAnnualDailyBarDay).getDay()]
                : '';

            const defaultFocusDayNum =
              selectedAnnualDailyBarDay !== null
                ? selectedAnnualDailyBarDay
                : bestDayNum !== null
                ? bestDayNum
                : 1;
            const focusIdx = defaultFocusDayNum - 1;
            const focusDayRides = Number(dailyRidesSeries[focusIdx] || 0);
            const focusDayRevenue = Number(dailyRevenueSeries[focusIdx] || 0);
            const focusDayTicket = focusDayRides > 0 ? round2(focusDayRevenue / focusDayRides) : 0;
            const focusDayWeekday =
              weekdayShortLabels[new Date(selYearNum, selMonthZeroIdx, defaultFocusDayNum).getDay()];
            const hasFocusValues = focusDayRevenue > 0 || focusDayRides > 0;
            const focusStatusLabel =
              selectedAnnualDailyBarDay !== null
                ? hasFocusValues
                  ? 'Dia Selecionado • Lançado'
                  : 'Dia Selecionado • Pronto para lançamento'
                : 'Dia Destaque (Maior Movimento)';

            chartContainer.innerHTML = `
              <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Média mensal (${annualState.selectedYear}): <strong class="text-[#002366]">${formatMetricCompact(avgVal)}${isRidesMode ? ' corridas' : ''}</strong>
                  </span>
                  <span class="text-slate-500 font-semibold">Clique em qualquer coluna mensal para abrir o gráfico de 30/31 dias</span>
                </div>

                <div class="overflow-x-auto pb-1">
                  <div class="min-w-[740px] relative pt-7 pb-2 pl-20 pr-2">
                    <div class="absolute left-20 right-2 top-7 pointer-events-none" style="height: ${chartHeightPx}px;">
                      <div class="absolute inset-x-0 top-0 border-t border-dashed border-blue-200/80 flex items-center">
                        <span class="-ml-20 w-18 text-right pr-2 text-[10px] font-bold text-slate-400">${formatMetricCompact(maxVal)}</span>
                      </div>
                      <div class="absolute inset-x-0 top-1/2 border-t border-dashed border-blue-200/80 flex items-center">
                        <span class="-ml-20 w-18 text-right pr-2 text-[10px] font-bold text-slate-400">${formatMetricCompact(maxVal / 2)}</span>
                      </div>
                      <div class="absolute inset-x-0 bottom-0 border-t border-blue-200 flex items-center">
                        <span class="-ml-20 w-18 text-right pr-2 text-[10px] font-bold text-slate-400">0</span>
                      </div>
                      <div
                        class="absolute inset-x-0 border-t-2 border-dashed border-amber-500/90 z-10 flex justify-end"
                        style="bottom: ${avgLineBottomPx}px;"
                      >
                        <span class="-mt-4 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-black shadow-xs">
                          Média: ${formatMetricCompact(avgVal)}
                        </span>
                      </div>
                    </div>

                    <div
                      class="relative grid gap-2 items-end"
                      style="grid-template-columns: repeat(${Math.max(months.length, 1)}, minmax(60px, 1fr));"
                    >
                      ${months
                        .map((m, idx) => {
                          const val = values[idx];
                          const prevVal = idx > 0 ? values[idx - 1] : null;
                          const momPct = prevVal && prevVal > 0 ? ((val - prevVal) / prevVal) * 100 : null;
                          const barHeight = Math.max(12, Math.round((val / maxVal) * chartHeightPx));
                          const isPeak = idx === bestIdx;
                          const isSelected = activeDetailMonth && m.period === activeDetailMonth.period;

                          const momBadge =
                            momPct === null
                              ? `<span class="text-[9px] font-bold text-slate-400">Base</span>`
                              : momPct >= 0
                              ? `<span class="text-[9px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md">+${momPct.toFixed(0)}%</span>`
                              : `<span class="text-[9px] font-black text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-md">${momPct.toFixed(0)}%</span>`;

                          return `
                            <button
                              type="button"
                              onclick="selectAnnualChartMonth('${m.period}')"
                              class="group flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
                              title="${m.label}: ${formatBRL(m.revenue)} • ${m.rides} corridas"
                            >
                              <span class="text-[10px] font-black text-[#002366] text-center leading-tight group-hover:text-[#0066CC]">
                                ${formatMetricCompact(val)}
                              </span>

                              <div
                                class="w-full max-w-[46px] rounded-xl flex items-end p-1 transition-all ${
                                  isSelected
                                    ? 'bg-blue-100/90 ring-2 ring-[#0066CC]'
                                    : 'bg-white/90 border border-blue-100 group-hover:border-blue-300'
                                }"
                                style="height: ${chartHeightPx + 8}px;"
                              >
                                <div
                                  class="w-full rounded-lg transition-all duration-500 ${
                                    isPeak
                                      ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                                      : 'bg-gradient-to-t from-[#002366] to-[#0066CC]'
                                  }"
                                  style="height: ${barHeight}px"
                                ></div>
                              </div>

                              ${momBadge}
                              <span class="text-[10px] font-extrabold text-slate-700 text-center leading-tight">${m.label}</span>
                              <span class="text-[9px] font-semibold text-slate-400">${m.rides} cor.</span>
                            </button>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>
                </div>

                <div class="bg-white rounded-2xl border border-blue-200/90 p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shadow-xs">
                  <div class="space-y-0.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="px-2 py-0.5 rounded-md bg-[#002366] text-white text-[10px] font-black uppercase">Raio-X do Mês</span>
                      <span class="text-sm font-black text-[#002366]">${activeDetailMonth.label}</span>
                      ${
                        activeDetailIdx === bestIdx
                          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">🏆 Melhor Mês</span>`
                          : ''
                      }
                    </div>
                    <p class="text-xs text-slate-500">
                      ${
                        detailVarPct === null
                          ? 'Primeiro mês de referência consolidado no período.'
                          : detailVarPct >= 0
                          ? `<strong class="text-emerald-700">▲ +${detailVarPct.toFixed(1).replace('.', ',')}%</strong> (+${formatBRL(detailVarDiff)} vs ${prevDetailMonth.label.split('/')[0]})`
                          : `<strong class="text-rose-700">▼ ${detailVarPct.toFixed(1).replace('.', ',')}%</strong> (${formatBRL(detailVarDiff)} vs ${prevDetailMonth.label.split('/')[0]})`
                      }
                    </p>
                  </div>

                  <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div class="rounded-xl bg-[#F0F5FF] px-3 py-2 border border-blue-100">
                      <span class="block text-[10px] font-bold text-slate-500">Faturamento</span>
                      <strong class="font-black text-[#002366]">${formatBRL(activeDetailMonth.revenue)}</strong>
                    </div>
                    <div class="rounded-xl bg-[#F0F5FF] px-3 py-2 border border-blue-100">
                      <span class="block text-[10px] font-bold text-slate-500">Corridas</span>
                      <strong class="font-black text-[#0066CC]">${Number(activeDetailMonth.rides || 0).toLocaleString('pt-BR')}</strong>
                    </div>
                    <div class="rounded-xl bg-[#F0F5FF] px-3 py-2 border border-blue-100">
                      <span class="block text-[10px] font-bold text-slate-500">Ticket Médio</span>
                      <strong class="font-black text-slate-800">${formatBRL(activeDetailMonth.ticketAvg)}</strong>
                    </div>
                    <div class="rounded-xl bg-[#F0F5FF] px-3 py-2 border border-blue-100">
                      <span class="block text-[10px] font-bold text-slate-500">Cancelamentos</span>
                      <strong class="font-black ${Number(activeDetailMonth.cancelRate) >= 12 ? 'text-amber-700' : 'text-slate-800'}">
                        ${sanitizeCanceledCount(activeDetailMonth.canceled, activeDetailMonth.rides).toLocaleString('pt-BR')} (${Number(activeDetailMonth.cancelRate || 0).toFixed(1).replace('.', ',')}%)
                      </strong>
                    </div>
                  </div>
                </div>

                <div class="bg-white rounded-2xl border border-blue-200/90 p-3.5 sm:p-4 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span class="text-[10px] font-black uppercase tracking-wider text-[#0066CC]">
                        Evolução Diária (${completedDaysCount} ${completedDaysCount === 1 ? 'dia concluído' : 'dias concluídos'} de ${totalDaysInSelectedMonth}) • ${activeDetailMonth.label}
                      </span>
                      <h4 class="text-xs sm:text-sm font-black text-[#002366]">
                        Distribuição Dia a Dia (Faturamento &amp; Corridas) — Média diária: ${completedDaysCount > 0 ? formatBRL(dailyRevenueSeries.reduce((a, b) => a + b, 0) / completedDaysCount) : 'R$ 0,00'}
                      </h4>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                      ${
                        bestDayNum !== null
                          ? `<button
                              type="button"
                              onclick="selectAnnualDailyBar(${bestDayNum})"
                              class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-extrabold border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                            >
                              🏆 Melhor dia: Dia ${bestDayNum} (${formatBRL(dailyRevenueSeries[bestDayNum - 1])} • ${dailyRidesSeries[bestDayNum - 1]} cor.)
                            </button>`
                          : ''
                      }
                      <span class="px-2.5 py-1 rounded-lg bg-[#F0F5FF] text-[#002366] text-[11px] font-extrabold border border-blue-200">
                        ${completedDaysCount}/${totalDaysInSelectedMonth} dias fechados • Clique na barra para editar
                      </span>
                    </div>
                  </div>

                  <div class="rounded-2xl bg-gradient-to-r from-[#F0F5FF] via-white to-[#F0F5FF] border border-blue-200 p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs shadow-2xs">
                    <div class="space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="px-2.5 py-0.5 rounded-md bg-[#002366] text-white text-[10px] font-black uppercase">
                          Dia ${defaultFocusDayNum}/${activeDetailMonth.label} (${focusDayWeekday})
                        </span>
                        <span class="text-[11px] font-extrabold text-[#0066CC]">
                          ${focusStatusLabel}
                        </span>
                      </div>
                      <div class="flex flex-wrap items-center gap-3 pt-0.5">
                        <span class="text-slate-600 font-bold">
                          Faturamento do Dia: <strong class="text-sm sm:text-base font-black text-emerald-700">${formatBRL(focusDayRevenue)}</strong>
                        </span>
                        <span class="text-slate-300">•</span>
                        <span class="text-slate-600 font-bold">
                          Corridas: <strong class="font-black text-[#002366]">${focusDayRides}</strong>
                        </span>
                        <span class="text-slate-300">•</span>
                        <span class="text-slate-600 font-bold">
                          Ticket Médio: <strong class="font-black text-[#0066CC]">${formatBRL(focusDayTicket)}</strong>
                        </span>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-2.5 font-bold bg-white/90 px-3 py-2 rounded-xl border border-blue-100">
                      <label class="inline-flex items-center gap-1.5 text-slate-700">
                        <span>Faturamento (R$):</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value="${round2(focusDayRevenue).toFixed(2)}"
                          onchange="updateAnnualSingleDayInline('${activeDetailMonth.period}', ${defaultFocusDayNum}, 'revenue', this.value)"
                          class="w-24 rounded-lg border border-emerald-300 bg-emerald-50/40 px-2 py-1 text-xs font-black text-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </label>
                      <label class="inline-flex items-center gap-1.5 text-slate-700">
                        <span>Corridas:</span>
                        <input
                          type="number"
                          min="0"
                          value="${focusDayRides}"
                          onchange="updateAnnualSingleDayInline('${activeDetailMonth.period}', ${defaultFocusDayNum}, 'rides', this.value)"
                          class="w-16 rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-black text-[#0066CC] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
                        />
                      </label>
                    </div>
                  </div>

                  ${
                    completedDaysCount === 0
                      ? `<div class="bg-[#F0F5FF]/60 rounded-xl border border-blue-100 p-4 text-xs text-slate-500 italic text-center">Nenhum dia concluído até o momento para ${activeDetailMonth.label}.</div>`
                      : `<div class="overflow-x-auto pb-2">
                    <div
                      class="min-w-[920px] grid gap-1.5 items-end bg-[#F0F5FF]/60 rounded-xl border border-blue-100 p-3 pt-6"
                      style="grid-template-columns: repeat(${totalDaysInSelectedMonth}, minmax(26px, 1fr));"
                    >
                      ${Array.from({ length: totalDaysInSelectedMonth }, (_, dIdx) => {
                        const dayNum = dIdx + 1;
                        const dowShort = weekdayShortLabels[new Date(selYearNum, selMonthZeroIdx, dayNum).getDay()];
                        const dayVal = Number(dailySeries[dIdx] || 0);
                        const dayRides = Number(dailyRidesSeries[dIdx] || 0);
                        const dayRev = Number(dailyRevenueSeries[dIdx] || 0);
                        const hasDayData = dayRev > 0 || dayRides > 0;
                        const isDaySelected = defaultFocusDayNum === dayNum;
                        if (!hasDayData) {
                          return `
                            <button
                              type="button"
                              onclick="selectAnnualDailyBar(${dayNum})"
                              class="group flex flex-col items-center gap-1 focus:outline-none cursor-pointer"
                              title="Dia ${dayNum} (${dowShort}): sem lançamento — clique para lançar"
                            >
                              <span class="text-[9px] font-bold text-slate-400 leading-none">0</span>
                              <div class="w-full h-[108px] flex items-end justify-center">
                                <div class="w-full max-w-[24px] h-[24px] rounded-t-md bg-blue-100/70 border border-dashed border-blue-300 group-hover:border-[#0066CC] ${
                                  isDaySelected ? 'ring-2 ring-amber-400 ring-offset-1' : ''
                                }"></div>
                              </div>
                              <span class="text-[10px] font-bold leading-none ${isDaySelected ? 'text-[#0066CC] underline' : 'text-slate-500'}">${dayNum}</span>
                              <span class="text-[8px] font-semibold text-slate-400 leading-none">${dowShort}</span>
                            </button>
                          `;
                        }
                        const topLabel = isRidesMode ? `${dayRides}` : `${Math.round(dayRev)}`;
                        const hPx = Math.max(20, Math.round((dayVal / maxDailyVal) * 104));
                        const isHighDay = dayVal >= avgDailyVal * 1.15;
                        const barColor = isHighDay
                          ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                          : 'bg-gradient-to-t from-[#002366] to-[#0066CC]';
                        return `
                          <button
                            type="button"
                            onclick="selectAnnualDailyBar(${dayNum})"
                            class="group flex flex-col items-center gap-1 focus:outline-none cursor-pointer"
                            title="Dia ${dayNum} (${dowShort}): ${formatBRL(dayRev)} • ${dayRides} corridas"
                          >
                            <span class="text-[9px] font-extrabold leading-none ${isDaySelected ? 'text-[#0066CC] scale-110' : 'text-slate-600 group-hover:text-[#002366]'}">
                              ${topLabel}
                            </span>
                            <div class="w-full h-[108px] flex items-end justify-center">
                              <div
                                class="w-full max-w-[24px] rounded-t-md transition-all duration-300 group-hover:brightness-110 ${barColor} ${
                                  isDaySelected ? 'ring-2 ring-amber-400 ring-offset-1' : ''
                                }"
                                style="height: ${hPx}px"
                              ></div>
                            </div>
                            <span class="text-[10px] font-bold leading-none ${isDaySelected ? 'text-[#0066CC] underline' : 'text-slate-700'}">${dayNum}</span>
                            <span class="text-[8px] font-semibold leading-none ${dowShort === 'Sex' || dowShort === 'Sáb' ? 'text-emerald-700' : 'text-slate-400'}">${dowShort}</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </div>`
                  }
                </div>
              </div>
            `;
          }
        }

        const tbody = getElementSafe('annualHistoryTableBody');
        if (tbody) {
          if (months.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="py-8 px-4 text-center text-xs text-slate-400">Nenhum mês fechado registrado para o ano de ${annualState.selectedYear}.</td></tr>`;
          } else {
            tbody.innerHTML = months
              .map((m, idx) => {
                const prev = idx > 0 ? months[idx - 1] : null;
                let diffHtml = `<span class="text-xs text-slate-400">Mês base</span>`;
                if (prev && Number(prev.revenue) > 0) {
                  const pct = ((Number(m.revenue) - Number(prev.revenue)) / Number(prev.revenue)) * 100;
                  diffHtml =
                    pct >= 0
                      ? `<span class="font-extrabold text-emerald-600">+${pct.toFixed(1).replace('.', ',')}%</span>`
                      : `<span class="font-extrabold text-rose-600">${pct.toFixed(1).replace('.', ',')}%</span>`;
                }

                return `
                  <tr class="hover:bg-[#F0F5FF]/50 transition-colors">
                    <td class="py-3 px-4 font-extrabold text-[#002366]">${m.label}</td>
                    <td class="py-3 px-4">
                      <div class="flex items-center gap-1">
                        <span class="text-xs text-slate-400">R$</span>
                        <input
                          type="number"
                          step="0.01"
                          value="${round2(m.revenue).toFixed(2)}"
                          onchange="updateAnnualMonthInline('${m.period}', 'revenue', this.value)"
                          class="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-extrabold text-[#002366] focus:outline-none focus:ring-2 focus:ring-[#0066CC] focus:bg-white"
                        />
                      </div>
                    </td>
                    <td class="py-3 px-4">${diffHtml}</td>
                    <td class="py-3 px-4">
                      <input
                        type="number"
                        min="0"
                        value="${m.rides}"
                        onchange="updateAnnualMonthInline('${m.period}', 'rides', this.value)"
                        class="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-[#0066CC] focus:outline-none focus:ring-2 focus:ring-[#0066CC] focus:bg-white"
                      />
                    </td>
                    <td class="py-3 px-4 text-xs font-semibold ${Number(m.cancelRate) >= 12 ? 'text-amber-700' : 'text-slate-600'}">
                      ${round2(m.cancelRate).toFixed(1).replace('.', ',')}% (${sanitizeCanceledCount(m.canceled, m.rides)})
                    </td>
                    <td class="py-3 px-4 text-xs font-bold text-slate-700">${m.drivers || 0}</td>
                    <td class="py-3 px-4 text-xs font-bold text-slate-800">${formatBRL(m.ticketAvg)}</td>
                    <td class="py-3 px-4 text-xs font-bold text-emerald-700">${formatBRL(m.perKm)}/km</td>
                    <td class="py-3 px-4 text-right">
                      <button
                        type="button"
                        onclick="deleteAnnualMonthRow('${m.period}')"
                        class="px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        Remover
                      </button>
                    </td>
                  </tr>
                `;
              })
              .join('');
          }
        }

        renderHourlyPeakAndIdleChart();
        renderDemandSlotsAdmin();
      }

      function renderDriverDemandNotification() {
        const card = getElementSafe('drvDemandAlertCard');
        const list = getElementSafe('drvDemandSlotsList');
        if (!card || !list) return;

        // Somente apresentação: identifica demanda vigente e avisos antecipados.
        const getDemandVisualState = (slot) => {
          const match = String(slot.hours || '').match(/(\d{1,2}):(\d{2})\s*às\s*(\d{1,2}):(\d{2})/i);
          if (!match) return { now: false, minutesUntil: null };
          const start = Number(match[1]) * 60 + Number(match[2]);
          const end = Number(match[3]) * 60 + Number(match[4]);
          const now = new Date();
          const current = now.getHours() * 60 + now.getMinutes();
          const inProgress = end > start
            ? current >= start && current < end
            : current >= start || current < end;
          const minutesUntil = (start - current + 1440) % 1440;
          return { now: inProgress, minutesUntil: inProgress ? null : minutesUntil };
        };

        if (!window.zippeDemandGlowTimer) {
          window.zippeDemandGlowTimer = window.setInterval(() => {
            if (!document.hidden) renderDriverDemandNotification();
          }, 30000);
        }

        const activeSlots = (annualState.demandSlots || []).filter((s) => s.active);
        if (activeSlots.length === 0) {
          card.classList.add('hidden');
          return;
        }

        list.innerHTML = activeSlots
          .map((slot) => {
            const visual = getDemandVisualState(slot);
            const glowingNow = visual.now;
            const upcomingMinutes = !glowingNow && visual.minutesUntil !== null && visual.minutesUntil <= 30
              ? (visual.minutesUntil <= 15 ? 15 : 30)
              : null;
            const visualClass = glowingNow ? 'drv-demand-slot-active'
              : upcomingMinutes === 15 ? 'drv-demand-slot-upcoming-15'
              : upcomingMinutes === 30 ? 'drv-demand-slot-upcoming-30' : '';
            const visualBadge = glowingNow
              ? '<span class="drv-demand-now-badge">DEMANDA AGORA</span>'
              : upcomingMinutes === 15
                ? '<span class="drv-demand-upcoming-badge">ATENÇÃO • COMEÇA EM ATÉ 15 MIN</span>'
                : upcomingMinutes === 30
                  ? '<span class="drv-demand-upcoming-badge">PREPARE-SE • EM ATÉ 30 MIN</span>' : '';
            return `
            <div class="rounded-2xl bg-[#F0F5FF] border border-blue-200 p-3.5 flex flex-col justify-between gap-1.5 ${visualClass}">
              <div class="flex items-center justify-between gap-2">
                <span class="drv-demand-title text-xs font-black text-[#002366]">${slot.title}</span>
                <div class="flex items-center gap-1.5 flex-wrap justify-end">
                  ${visualBadge}
                  ${
                    Number(slot.discountPct) > 0
                      ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black shrink-0">Deságio ${slot.discountPct}%</span>`
                      : `<span class="px-2 py-0.5 rounded-lg bg-[#0066CC] text-white text-[10px] font-black shrink-0">Alta Demanda</span>`
                  }
                </div>
              </div>
              <div class="drv-demand-hours text-sm font-black text-[#0066CC] tracking-tight">⏰ ${slot.hours}</div>
              ${slot.note ? `<p class="drv-demand-note text-[11px] text-slate-600 leading-snug">${sanitizeConfidentialCompanyNote(slot.note)}</p>` : ''}
            </div>
          `;
          })
          .join('');

        card.classList.remove('hidden');
      }

      function checkBonusBudgetCapacity(additionalAmount, targetPeriod = '') {
        const now = new Date();
        const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const yearMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(targetPeriod || '')) ? String(targetPeriod) : `${annualState.selectedYear || now.getFullYear()}-${selectedAnnualMonth}`;
        const [targetYearText, targetMonth] = yearMonth.split('-');
        const targetYear = Number(targetYearText);
        const targetRow = (annualState.years[targetYearText] || []).find((item) => String(item.period) === yearMonth);
        const targetRevenue = Math.max(0, Number(targetRow?.revenue || 0));
        let revenue = targetRevenue;
        let referencePeriod = yearMonth;
        let usedHistoricalReference = false;
        if (revenue <= 0 && yearMonth > currentPeriod) {
          const previousYear = String(targetYear - 1);
          referencePeriod = `${previousYear}-${targetMonth}`;
          const historicalRow = (annualState.years[previousYear] || []).find((item) => String(item.period) === referencePeriod);
          revenue = Math.max(0, Number(historicalRow?.revenue || 0));
          usedHistoricalReference = revenue > 0;
        }
        const limit = round2(revenue * 0.03);
        const drivers = typeof ZippeDriverBonusModule?.getMonthlyBudgetUsage === 'function' ? ZippeDriverBonusModule.getMonthlyBudgetUsage(yearMonth) : 0;
        const passengers = typeof ZippePassengerLoyaltyModule?.getMonthlyBudgetUsage === 'function' ? ZippePassengerLoyaltyModule.getMonthlyBudgetUsage(yearMonth) : 0;
        const used = round2(drivers + passengers);
        const requested = round2(Math.max(0, Number(additionalAmount || 0)));
        const allowed = revenue > 0 && round2(used + requested) <= limit;
        let reason = '';
        if (revenue <= 0) reason = `Não há faturamento lançado para ${yearMonth} nem histórico correspondente em ${Number(targetYear) - 1}. Lance o histórico na Evolução Anual antes de programar esta campanha.`;
        else reason = `${usedHistoricalReference ? `Previsão baseada em ${referencePeriod} (${formatBRL(revenue)} de faturamento). ` : `Faturamento de ${referencePeriod}: ${formatBRL(revenue)}. `}Disponível: ${formatBRL(Math.max(0, limit - used))}. Compromisso desta campanha: ${formatBRL(requested)}; teto de 3%: ${formatBRL(limit)}.`;
        return { allowed, revenue, limit, used, requested, remaining: round2(limit - used), referencePeriod, usedHistoricalReference, reason };
      }

      function renderBonusBudgetManager() {
        const selectedYear = String(annualState.selectedYear || new Date().getFullYear());
        const monthIndex = Math.max(0, Number(selectedAnnualMonth) - 1);
        const yearMonth = `${selectedYear}-${selectedAnnualMonth}`;
        const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        const row = (annualState.years[selectedYear] || []).find((item) => String(item.period) === yearMonth);
        const actualRevenue = Math.max(0, Number(row?.revenue || 0));
        const now = new Date();
        const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        let revenue = actualRevenue;
        let referencePeriod = yearMonth;
        let isForecast = false;

        // Para períodos futuros sem faturamento real, usa o mesmo mês do ano anterior.
        if (revenue <= 0 && yearMonth > currentPeriod) {
          const previousYear = String(Number(selectedYear) - 1);
          referencePeriod = `${previousYear}-${selectedAnnualMonth}`;
          const historicalRow = (annualState.years[previousYear] || []).find((item) => String(item.period) === referencePeriod);
          revenue = Math.max(0, Number(historicalRow?.revenue || 0));
          isForecast = revenue > 0;
        }

        const companyRevenue = round2(revenue * 0.13);
        const limit = round2(revenue * 0.03);
        const companyRetained = round2(revenue * 0.10);
        const drivers = typeof ZippeDriverBonusModule?.getMonthlyBudgetUsage === 'function' ? ZippeDriverBonusModule.getMonthlyBudgetUsage(yearMonth) : 0;
        const passengers = typeof ZippePassengerLoyaltyModule?.getMonthlyBudgetUsage === 'function' ? ZippePassengerLoyaltyModule.getMonthlyBudgetUsage(yearMonth) : 0;
        const used = round2(drivers + passengers);
        const remaining = round2(limit - used);
        const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
        setTextSafe('bonusBudgetMonthLabel', `${monthNames[monthIndex]}/${selectedYear}`);
        setTextSafe('bonusBudgetRevenue', formatBRL(revenue));
        setTextSafe('bonusBudgetCompanyRevenue', formatBRL(companyRevenue));
        setTextSafe('bonusBudgetCompanyRetained', formatBRL(companyRetained));
        setTextSafe('bonusBudgetLimit', formatBRL(limit));
        setTextSafe('bonusBudgetDrivers', formatBRL(drivers));
        setTextSafe('bonusBudgetPassengers', formatBRL(passengers));
        setTextSafe('bonusBudgetUsedPct', `${Math.max(0, pct)}%`);
        setTextSafe('bonusBudgetRemaining', `${remaining >= 0 ? 'Disponível' : 'Excedido'}: ${formatBRL(Math.abs(remaining))}`);

        const description = isForecast
          ? `PREVISÃO para ${monthNames[monthIndex]}/${selectedYear}, baseada no faturamento real de ${monthNames[monthIndex]}/${Number(selectedYear) - 1}. Quando o faturamento de ${selectedYear} for lançado, o painel passará automaticamente a usar o valor real.`
          : `Faturamento ${revenue > 0 ? 'real' : 'não lançado'} de ${monthNames[monthIndex]}/${selectedYear}. Para meses futuros, o sistema consulta o mesmo mês do ano anterior como referência de planejamento.`;
        setTextSafe('bonusBudgetDescription', description);

        const status = isForecast ? 'PREVISÃO HISTÓRICA' : revenue <= 0 ? 'Faturamento do mês não lançado' : used > limit ? 'ORÇAMENTO ULTRAPASSADO' : pct >= 80 ? 'Atenção: limite próximo' : 'Dentro do orçamento';
        setTextSafe('bonusBudgetStatus', status);
        const progress = getElementSafe('bonusBudgetProgress');
        if (progress) {
          progress.style.width = `${Math.min(100, Math.max(0, pct))}%`;
          progress.className = `h-full rounded-full ${pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`;
        }
        const insight = revenue <= 0
          ? `Não encontrei faturamento para ${monthNames[monthIndex]}/${selectedYear} nem para o mesmo mês do ano anterior. Lance esse histórico na Evolução Anual para calcular a previsão e liberar o planejamento.`
          : used > limit
          ? `Atenção: as bonificações registradas ultrapassaram o teto em ${formatBRL(used - limit)}. Suspenda novas campanhas ou resgates até reequilibrar o orçamento.`
          : isForecast
          ? `Planejamento antecipado: usando ${formatBRL(revenue)} de faturamento de referência (${referencePeriod}). O limite previsto de bônus é ${formatBRL(limit)} (3%); a parcela prevista da Zippê é ${formatBRL(companyRevenue)}, sendo ${formatBRL(companyRetained)} para a empresa (10%). Orçamento ainda sujeito ao faturamento real de ${selectedYear}.`
          : pct >= 80
          ? `O orçamento já consumiu ${pct}% do limite. Restam ${formatBRL(remaining)}. Recomendo reduzir novas premiações para evitar ultrapassar o teto.`
          : `O orçamento está saudável. Foram utilizados ${formatBRL(used)} de ${formatBRL(limit)}, restando ${formatBRL(remaining)} para o mês.`;
        setTextSafe('bonusBudgetInsight', insight);
      }

return {
        hydrateRemoteState,
        renderBonusBudgetManager,
        checkBonusBudgetCapacity,
        ensureInitialized,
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
        renderAnnualAdminSection,
        renderDriverDemandNotification,
        updatePartnerFinanceSetting,
        addPartnerCompanyCost,
        removePartnerCompanyCost,
        updatePartnerShare,
        printPartnerFinancialReport
      };
    })();

    // =====================================================================