(() => {
  "use strict";

  const STORAGE_SAVED = "opscheck_saved_v2";
  const STORAGE_ACTIVE = "opscheck_active_v2";
  const STORAGE_LANG = "opscheck_ui_lang_v2";
  const STORAGE_LOGGED_REST = "lnc_logged_restaurant_v1";
  const STORAGE_HIDDEN_PRESETS = "lc_hidden_presets_v1";
  const STORAGE_DONE_TODAY = "lc_done_today_v1";

  function getTodayDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function normalizeStationName(st) {
    return st === "Housekeeping" ? "Cleaning" : (st || "");
  }

  function makeDoneSlotKey(rest, station, shift) {
    return `${getTodayDateStr()}|${rest || ""}|${normalizeStationName(station)}|${shift || ""}`;
  }

  const KNOWN_RESTAURANTS = [
    "Le Garage El Gouna",
    "Le Garage Cairo",
    "BOHO Cafe & Restaurant",
    "Saigon Restaurant & Bar",
  ];

  const REPORT_DISPATCH_URL = "https://saigongouna.com/api/checklist-report";
  const REPORT_PDF_URL = "https://saigongouna.com/api/checklist-pdf";
  const CHECKLISTS_SYNC_URL = "https://saigongouna.com/api/lc-checklists";
  const REPORT_DISPATCH_KEY = "lc-checklist-2026-gouna";

  const RESTAURANT_PINS = {
    "Le Garage El Gouna": "1001",
    "Le Garage Cairo": "1002",
    "BOHO Cafe & Restaurant": "1003",
    "Saigon Restaurant & Bar": "1004",
  };

  const STANDARD_SLOTS = [
    { station: "Terrace", shift: "Opening", label: "Terrace · Opening" },
    { station: "Terrace", shift: "Closing", label: "Terrace · Closing" },
    { station: "Restaurant Inside", shift: "Opening", label: "Restaurant Inside · Opening" },
    { station: "Restaurant Inside", shift: "Closing", label: "Restaurant Inside · Closing" },
    { station: "Bar", shift: "Opening", label: "Bar · Opening" },
    { station: "Bar", shift: "Closing", label: "Bar · Closing" },
    { station: "Kitchen", shift: "Opening", label: "Kitchen · Opening" },
    { station: "Kitchen", shift: "Closing", label: "Kitchen · Closing" },
    { station: "Cleaning", shift: "Daily", label: "Cleaning (Housekeeping)" },
    { station: "Laundry", shift: "Daily", label: "Laundry" },
  ];

  function isLeGarageRestaurant(restName) {
    return /le\s*garage/i.test(restName || "");
  }

  function getReportSendConfig(restName) {
    if (isLeGarageRestaurant(restName)) {
      return {
        mode: "email",
        labelKey: "btnSendReportLudmila",
        toastKey: "msgSentEmail",
      };
    }
    return {
      mode: "dual",
      labelKey: "btnSendReportWa",
      toastKey: "msgSentDual",
    };
  }

  const RESTAURANT_META = {
    "Le Garage El Gouna": "Abu Tig Marina · El Gouna",
    "Le Garage Cairo": "New Cairo",
    "BOHO Cafe & Restaurant": "Abu Tig Marina · El Gouna",
    "Saigon Restaurant & Bar": "Abu Tig Marina · El Gouna",
  };

  const STATION_AR = {
    "Terrace": "التراس",
    "Restaurant Inside": "الصالة جوه",
    "Bar": "البار",
    "Kitchen": "المطبخ",
    "Cleaning": "النظافة",
    "Housekeeping": "النظافة",
    "Laundry": "الغسيل (اللوندري)",
  };

  const SHIFT_AR = {
    "Opening": "الفتح",
    "Closing": "القفل",
    "Daily": "يومي",
  };

  const META_AR = {
    "Abu Tig Marina · El Gouna": "أبو تيج مارينا · الجونة",
    "New Cairo": "القاهرة الجديدة",
  };

  function stationLabelFor(st, isAr = state.lang === "ar") {
    const norm = normalizeStationName(st);
    return isAr ? (STATION_AR[norm] || STATION_AR[st] || norm) : norm;
  }

  function shiftLabelFor(sh, isAr = state.lang === "ar") {
    const val = sh || "Daily";
    return isAr ? (SHIFT_AR[val] || val) : val;
  }

  function slotLabel(slot, isAr = state.lang === "ar") {
    return isAr ? `${stationLabelFor(slot.station, true)} · ${shiftLabelFor(slot.shift, true)}` : slot.label;
  }

  function getStepTitle(s, lang = state.lang) {
    return lang === "ar" ? (s?.titleAr || s?.title || "") : (s?.title || "");
  }

  function getStepRule(s, lang = state.lang) {
    return lang === "ar" ? (s?.ruleAr || s?.rule || "") : (s?.rule || "");
  }

  function hydratePresetTranslations(c) {
    if (!c || !c.sourcePresetId || !Array.isArray(c.steps) || !state.presets.length) return;
    const p = state.presets.find((x) => x.id === c.sourcePresetId);
    if (!p) return;
    const presetItems = (p.rows || []).filter((r) => r.type === "item");
    c.steps.forEach((s, idx) => {
      const match = presetItems.find((r) => r.num === s.num) || presetItems[idx];
      if (!match) return;
      if (match.titleAr && !s.titleAr) s.titleAr = match.titleAr;
      if (!s.ruleAr && Array.isArray(match.tasks)) {
        const ruleAr = match.tasks
          .map((tk) => (tk.bodyAr || [tk.lead, tk.body].filter(Boolean).join(" ")).trim())
          .filter(Boolean)
          .join("\n");
        if (ruleAr) s.ruleAr = ruleAr;
      }
    });
  }

  const state = {
    lang: localStorage.getItem(STORAGE_LANG) || "en",
    activeTab: "home",
    createStage: "add", // "add" (Steps 1-2) | "edit" (Step 3 Draft Editor)
    createMode: null, // null | "create" | "existing"
    createPickedRestaurant: false,
    walkPickedRestaurant: false,
    walkPickedStation: false,
    doneToday: {},
    presets: [],
    hiddenPresets: [],
    savedChecklists: [],
    loggedInRestaurant: "",
    pendingLoginRestaurant: "",
    walkRestaurant: "Le Garage El Gouna",
    walkStepIdx: 0,
    queuePhotos: [], // [{ id, name, dataUrl }]
    checklist: {
      id: "draft_" + Date.now().toString(36),
      status: "draft", // "draft" | "ready"
      restaurant: "Le Garage El Gouna",
      station: "Housekeeping",
      shiftType: "Opening",
      outputLang: "en",
      preparedBy: "",
      steps: [], // [{ num, title, rule, photoUrl, needsTemp }]
    },
    walk: {
      inspector: "",
      completedAt: "",
      sent: false,
      savedPdf: false,
      signatureDataUrl: "",
      items: {}, // { [stepIdx]: { status: 'ok'|'issue'|'', temp: '', note: '', issuePhoto: '' } }
    },
    deferredInstallPrompt: null,
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function t(key) {
    return (window.I18N[state.lang] && window.I18N[state.lang][key]) || window.I18N.en[key] || key;
  }

  function showToast(msg, isError = false) {
    const el = $("#toast");
    el.textContent = msg;
    el.style.background = isError ? "#b91c1c" : "#0f172a";
    el.classList.remove("hidden");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isPrintReviewLocked() {
    return Boolean(
      state.activeTab === "print" &&
      state.checklist.steps.length > 0 &&
      Object.keys(state.walk.items || {}).length > 0 &&
      !state.walk.sent &&
      !state.walk.savedPdf
    );
  }

  function syncPrintLockUI() {
    const locked = isPrintReviewLocked();
    const sent = Boolean(state.walk.sent);
    const savedPdf = Boolean(state.walk.savedPdf);
    $("#printLockNotice")?.classList.toggle("hidden", !locked);
    if ($("#btnPrintBackToStations")) $("#btnPrintBackToStations").disabled = locked;
    if ($("#btnPrintBackBottom")) $("#btnPrintBackBottom").disabled = locked;
    const pill = $("#printSentPill");
    if (pill) {
      if (sent) {
        pill.textContent = t("badgeSentControl");
        pill.classList.remove("hidden");
      } else if (savedPdf) {
        pill.textContent = t("badgePdfSaved");
        pill.classList.remove("hidden");
      } else {
        pill.classList.add("hidden");
      }
    }
  }

  function warnPrintReviewLocked() {
    showToast(t("msgMustSendOrSavePdf"), true);
    const bar = $("#viewPrintBottomBar");
    if (bar) {
      bar.scrollIntoView({ behavior: "smooth", block: "center" });
      bar.classList.add("panel-highlight-pulse");
      setTimeout(() => bar.classList.remove("panel-highlight-pulse"), 1400);
    }
  }

  function persistActive() {
    try {
      const pendingPrintReview = isPrintReviewLocked();
      localStorage.setItem(
        STORAGE_ACTIVE,
        JSON.stringify({ checklist: state.checklist, walk: state.walk, pendingPrintReview })
      );
    } catch (_) {}
  }

  function renumberSteps() {
    state.checklist.steps.forEach((s, idx) => {
      s.num = String(idx + 1).padStart(2, "0");
    });
  }

  function countChecklistsForRestaurant(restName) {
    const saved = state.savedChecklists.filter((c) => c.restaurant === restName);
    const savedPresetIds = new Set(saved.map((c) => c.sourcePresetId).filter(Boolean));
    const presets = getVisiblePresets().filter((p) => p.restaurant === restName && !savedPresetIds.has(p.id));
    return saved.length + presets.length;
  }

  function renderRestaurantCardsGrid(containerId, activeName, onPick) {
    const container = $(containerId);
    if (!container) return;
    const list = getAllRestaurants();
    container.innerHTML = list
      .map((name) => {
        const cnt = countChecklistsForRestaurant(name);
        const rawMeta = RESTAURANT_META[name];
        const meta = state.lang === "ar" ? (META_AR[rawMeta] || "مطعم") : (rawMeta || "Restaurant");
        const countLbl = `${cnt} ${t("lblChecklistsCount")}`;
        return `
          <button type="button" class="rest-card ${name === activeName ? "selected" : ""}" data-pick-rest="${escapeHtml(name)}">
            <div>
              <div class="rest-card-name">${escapeHtml(name)}</div>
              <div class="rest-card-meta">${escapeHtml(meta)}</div>
            </div>
            <span class="rest-card-count">${escapeHtml(countLbl)}</span>
          </button>`;
      })
      .join("");
    container.querySelectorAll("[data-pick-rest]").forEach((btn) => {
      btn.addEventListener("click", () => onPick(btn.dataset.pickRest));
    });
  }

  function renderCreateRestaurantCards() {
    renderRestaurantCardsGrid("#createRestaurantCards", state.createPickedRestaurant ? state.checklist.restaurant : "", (name) => {
      state.checklist.restaurant = name;
      state.createPickedRestaurant = true;
      hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
      syncCreateStage();
      persistActive();
    });
  }

  function renderLoginRestaurantCards() {
    renderRestaurantCardsGrid("#loginRestaurantCards", "", (name) => {
      openPinModal(name);
    });
  }

  function switchTab(tabName) {
    const isLoggedIn = Boolean(state.loggedInRestaurant);
    const targetTab = isLoggedIn ? (tabName === "login" ? "home" : tabName) : "login";
    state.activeTab = targetTab;

    $("#btnLogout")?.classList.toggle("hidden", !isLoggedIn);
    if ($("#homeVenuePill") && $("#homeVenueName")) {
      $("#homeVenuePill").classList.toggle("hidden", !isLoggedIn);
      $("#homeVenueName").textContent = state.loggedInRestaurant || "";
    }

    $("#viewLogin")?.classList.toggle("hidden", targetTab !== "login");
    $("#viewHome")?.classList.toggle("hidden", targetTab !== "home");
    $("#viewCreate")?.classList.toggle("hidden", targetTab !== "create");
    $("#viewWalk")?.classList.toggle("hidden", targetTab !== "walk");
    $("#viewPrint")?.classList.toggle("hidden", targetTab !== "print");

    if (targetTab === "login") {
      renderLoginRestaurantCards();
    }
    if (targetTab === "create") {
      if (state.loggedInRestaurant) {
        state.checklist.restaurant = state.loggedInRestaurant;
        state.createPickedRestaurant = true;
      }
      renderCreateRestaurantCards();
      syncCreateStage();
    }
    if (targetTab === "walk") {
      if (state.loggedInRestaurant) {
        state.walkRestaurant = state.loggedInRestaurant;
        state.walkPickedRestaurant = true;
      }
      renderWalkCards();
    }
    if (targetTab === "print") renderPrintSheet();
  }

  function syncCreateStage() {
    const isEdit = state.createStage === "edit";
    const addPanel = $("#addStagePanel");
    const step3Panel = $("#step3Panel");
    if (addPanel) addPanel.classList.toggle("hidden", isEdit);
    if (step3Panel) step3Panel.classList.toggle("hidden", !isEdit);

    if (!isEdit) {
      const lockedRest = state.loggedInRestaurant || state.checklist.restaurant || "Le Garage El Gouna";
      if (state.loggedInRestaurant) {
        state.checklist.restaurant = state.loggedInRestaurant;
        state.createPickedRestaurant = true;
      }
      $("#createRestPickerPanel")?.classList.toggle("hidden", state.createPickedRestaurant);
      $("#createWorkspacePanel")?.classList.toggle("hidden", !state.createPickedRestaurant);
      $("#btnCreateChangeRest")?.classList.toggle("hidden", Boolean(state.loggedInRestaurant));
      if ($("#createSelectedRestName")) {
        $("#createSelectedRestName").textContent = lockedRest;
      }
      renderCreateRestaurantCards();
    }

    const btnCreate = $("#btnModeCreate");
    const btnExisting = $("#btnModeExisting");
    if (btnCreate) btnCreate.classList.toggle("active", state.createMode === "create");
    if (btnExisting) btnExisting.classList.toggle("active", state.createMode === "existing");

    const showDetails = state.createPickedRestaurant && state.createMode === "create";
    const showExisting = state.createPickedRestaurant && state.createMode === "existing";
    $("#createDetailsWrap")?.classList.toggle("hidden", !showDetails);
    $("#existingPanel")?.classList.toggle("hidden", !showExisting);

    if (showExisting) {
      renderExistingList();
    }
  }

  function applyLang() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
    $$(".lang-btn").forEach((b) => b.classList.toggle("active", b.dataset.lang === state.lang));
    $$("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    $$("[data-i18n-ph]").forEach((el) => {
      el.placeholder = t(el.getAttribute("data-i18n-ph"));
    });
    if ($("#btnLogout")) {
      $("#btnLogout").title = t("tipLogout");
      $("#btnLogout").setAttribute("aria-label", t("tipLogout"));
    }
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();
    renderQueue();
    renderBulkPreview();
    renderSavedDropdowns();
    renderDraftList();
    switchTab(state.activeTab);
  }

  function matchStandardSlot(itemStation, itemShift, slot) {
    if (slot.station === "Cleaning") return itemStation === "Cleaning" || itemStation === "Housekeeping";
    return itemStation === slot.station && itemShift === slot.shift;
  }

  function getSlotCoverageForRestaurant(restName) {
    const savedForRest = state.savedChecklists.filter((c) => c.restaurant === restName);
    const savedPresetIds = new Set(savedForRest.map((c) => c.sourcePresetId).filter(Boolean));
    const presetsForRest = getVisiblePresets().filter((p) => p.restaurant === restName && !savedPresetIds.has(p.id));
    return STANDARD_SLOTS.map((slot) => {
      const hasSaved = savedForRest.some((c) => matchStandardSlot(c.station, c.shiftType, slot));
      const hasPreset = presetsForRest.some((p) => matchStandardSlot(p.department, p.shiftType, slot));
      return { ...slot, exists: hasSaved || hasPreset };
    });
  }

  function renderCreateSlotDropdown() {
    const sel = $("#selCreateSlot");
    if (!sel) return;

    const coverage = getSlotCoverageForRestaurant(state.checklist.restaurant || KNOWN_RESTAURANTS[0]);
    const missing = coverage.filter((s) => !s.exists);

    if (!missing.length) {
      sel.innerHTML = `<option value="">${escapeHtml(t("lblAllSlotsReady"))}</option>`;
      sel.value = "";
      sel.disabled = true;
      return;
    }

    sel.disabled = false;
    sel.innerHTML = missing
      .map(
        (s) =>
          `<option value="${escapeHtml(s.station)}|${escapeHtml(s.shift)}">+ ${escapeHtml(slotLabel(s))} ${escapeHtml(t("optMissingSuffix"))}</option>`
      )
      .join("");

    const curNormStation = state.checklist.station === "Housekeeping" ? "Cleaning" : state.checklist.station;
    const curVal = `${curNormStation}|${state.checklist.shiftType}`;
    const hasMatch = missing.some((s) => `${s.station}|${s.shift}` === curVal);
    if (hasMatch) {
      sel.value = curVal;
    } else if (state.createMode === "create" && state.createStage === "add" && state.activeTab === "create") {
      state.checklist.station = missing[0].station;
      state.checklist.shiftType = missing[0].shift;
      sel.value = `${missing[0].station}|${missing[0].shift}`;
    }
  }

  function syncFormFromChecklist() {
    const c = state.checklist;
    const isKnown = KNOWN_RESTAURANTS.includes(c.restaurant);
    if (!isKnown) c.restaurant = KNOWN_RESTAURANTS[0];
    $("#selRestaurant").value = c.restaurant;

    renderCreateSlotDropdown();

    const stationSel = $("#selStation");
    const validStations = Array.from(stationSel.options).map((o) => o.value);
    stationSel.value = validStations.includes(c.station) ? c.station : validStations[0];
    const shiftSel = $("#selShift");
    const validShifts = Array.from(shiftSel.options).map((o) => o.value);
    shiftSel.value = validShifts.includes(c.shiftType) ? c.shiftType : validShifts[0];
    $("#selChecklistLang").value = c.outputLang || "en";
    $("#inpPreparedBy").value = c.preparedBy || "";

    const badge = $("#draftStatusBadge");
    const isReady = c.status === "ready";
    badge.className = `status-pill ${isReady ? "ready" : "draft"}`;
    badge.textContent = isReady ? t("badgeReady") : t("badgeDraft");

    const accent = c.shiftType === "Closing" ? "#1d4ed8" : "#0e7490";
    document.documentElement.style.setProperty("--accent", accent);
  }

  function bindFormInputs() {
    $("#selRestaurant").addEventListener("change", () => {
      state.checklist.restaurant = $("#selRestaurant").value;
      persistActive();
      if (state.createMode === "existing") renderExistingList();
    });

    $("#selCreateSlot")?.addEventListener("change", () => {
      const [st, sh] = ($("#selCreateSlot").value || "").split("|");
      if (st && sh) {
        state.checklist.station = st;
        state.checklist.shiftType = sh;
        hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
        persistActive();
      }
    });

    $("#selStation").addEventListener("change", () => {
      state.checklist.station = $("#selStation").value;
      persistActive();
    });

    $("#selShift").addEventListener("change", () => {
      state.checklist.shiftType = $("#selShift").value;
      hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
      persistActive();
    });

    $("#selChecklistLang").addEventListener("change", () => {
      state.checklist.outputLang = $("#selChecklistLang").value;
      persistActive();
    });

    $("#inpPreparedBy").addEventListener("input", () => {
      state.checklist.preparedBy = $("#inpPreparedBy").value;
      persistActive();
    });
  }

  // ==================== IMAGE COMPRESSION ====================
  async function fileToCompressedDataUrl(file) {
    const lower = (file.name || "").toLowerCase();
    if (lower.endsWith(".heic") || lower.endsWith(".heif") || file.type === "image/heic") {
      const rawB64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/convert-heic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base64: rawB64 }),
      });
      if (!res.ok) throw new Error("HEIC conversion failed");
      const json = await res.json();
      return json.dataUrl;
    }

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 720;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.72));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleQueuedFiles(fileList) {
    for (const file of Array.from(fileList || [])) {
      try {
        const dataUrl = await fileToCompressedDataUrl(file);
        state.queuePhotos.push({ id: "q_" + Math.random().toString(36).slice(2, 8), name: file.name, dataUrl });
      } catch (e) {
        showToast(`${file.name}: ${e.message}`, true);
      }
    }
    renderQueue();
  }

  function renderQueue() {
    const wrap = $("#queueThumbs");
    const clearBtn = $("#btnClearQueue");
    const logBox = $("#addedLogBox");
    const logList = $("#addedLogList");

    const rawLines = ($("#rawInstructions")?.value || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (!state.queuePhotos.length) {
      wrap.classList.add("hidden");
      clearBtn.classList.add("hidden");
      wrap.innerHTML = "";
    } else {
      wrap.classList.remove("hidden");
      clearBtn.classList.remove("hidden");
      wrap.innerHTML = state.queuePhotos
        .map(
          (p, i) => `
        <div class="thumb-item">
          <img src="${p.dataUrl}" alt="" />
          <button class="thumb-remove" data-qidx="${i}">&times;</button>
          <span class="thumb-badge">#${i + 1}</span>
        </div>`
        )
        .join("");
      wrap.querySelectorAll(".thumb-remove").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          state.queuePhotos.splice(Number(btn.dataset.qidx), 1);
          renderQueue();
        });
      });
    }

    const totalQueued = Math.max(state.queuePhotos.length, rawLines.length);
    if (!totalQueued) {
      logBox.classList.add("hidden");
      logList.innerHTML = "";
      return;
    }

    logBox.classList.remove("hidden");
    const rowsHtml = [];
    for (let i = 0; i < totalQueued; i++) {
      const p = state.queuePhotos[i];
      const line = rawLines[i];
      const parts = [];
      if (p) parts.push(`${t("addedPhotoLabel")} (${escapeHtml(p.name)})`);
      if (line) parts.push(`${t("addedLineLabel")}: ${escapeHtml(line.slice(0, 48))}`);
      rowsHtml.push(`
        <div class="added-log-row">
          <span><strong>#${i + 1}</strong> · ${parts.join(" + ")}</span>
          <span class="added-badge">${escapeHtml(t("badgeAdded"))}</span>
        </div>`);
    }
    logList.innerHTML = rowsHtml.join("");
  }

    // ==================== CREATE DRAFT ====================
  const TEMP_DETECT_RE = /temp|fridge|freezer|chiller|cooler|°c|حرارة|ثلاجة|فريزر|مبرد|темпер|холодиль|морозил/i;

  function cleanBulletPrefix(line) {
    return String(line || "")
      .replace(/^\s*(?:[-–—•*☐✓□●▪]+)\s*/, "")
      .replace(/^\s*(?:#?\d{1,3}[.)\]:\-]\s+|Step\s+\d+[:.\-]?\s+)/i, "")
      .trim();
  }

  function splitInlineTitleAndBullets(cleanLine) {
    const line = String(cleanLine || "").trim();
    if (!line) return null;

    // 1) Tab-separated (Excel / Google Sheets copy-paste)
    const tabIdx = line.indexOf("\t");
    if (tabIdx > 0) {
      const lhs = cleanBulletPrefix(line.slice(0, tabIdx));
      const rhs = line.slice(tabIdx + 1).trim();
      if (lhs && rhs) {
        return {
          title: lhs,
          bullets: rhs.split(/\t|\s*[;•|]\s*/).map(cleanBulletPrefix).filter(Boolean),
        };
      }
    }

    // 2) Pipe-separated ("Title | action 1; action 2")
    const pipeIdx = line.indexOf("|");
    if (pipeIdx > 1 && pipeIdx < 65) {
      const lhs = cleanBulletPrefix(line.slice(0, pipeIdx));
      const rhs = line.slice(pipeIdx + 1).trim();
      if (lhs && rhs) {
        return {
          title: lhs,
          bullets: rhs.split(/\s*[;•|]\s*/).map(cleanBulletPrefix).filter(Boolean),
        };
      }
    }

    // 3) Colon ("Title: action 1; action 2") - guard against times like "10:00"
    const colonMatch = line.match(/^([^\d:\n]{2}[^:\n]{0,58}?):\s+(.+)$/);
    if (colonMatch) {
      const lhs = cleanBulletPrefix(colonMatch[1]);
      const rhs = colonMatch[2].trim();
      if (lhs && rhs) {
        return {
          title: lhs,
          bullets: rhs.split(/\s*[;•]\s*/).map(cleanBulletPrefix).filter(Boolean),
        };
      }
    }

    // 4) Spaced dash ("Title - action 1; action 2" or "Title — action")
    const dashMatch = line.match(/^([^:\n]{2,55}?)\s+[–—-]\s+(.+)$/);
    if (dashMatch && dashMatch[1].trim().split(/\s+/).length <= 7) {
      const lhs = cleanBulletPrefix(dashMatch[1]);
      const rhs = dashMatch[2].trim();
      if (lhs && rhs) {
        return {
          title: lhs,
          bullets: rhs.split(/\s*[;•]\s*/).map(cleanBulletPrefix).filter(Boolean),
        };
      }
    }

    return null;
  }

  function makeStepFromParsed(rawTitle, rawBullets, defaultRule) {
    const inline = !rawBullets.length ? splitInlineTitleAndBullets(cleanBulletPrefix(rawTitle)) : null;
    let title = "";
    let bullets = [];

    if (inline) {
      title = inline.title;
      bullets = inline.bullets;
    } else if (rawBullets.length) {
      title = cleanBulletPrefix(rawTitle).replace(/:$/, "");
      bullets = rawBullets.map(cleanBulletPrefix).filter(Boolean);
    } else {
      const single = cleanBulletPrefix(rawTitle);
      const semicolonParts = single.split(/\s*[;•]\s*/).map((s) => s.trim()).filter(Boolean);
      if (semicolonParts.length >= 2) {
        title = semicolonParts[0].slice(0, 58);
        bullets = semicolonParts;
      } else if (single.length > 62) {
        const commaIdx = single.indexOf(",");
        title = commaIdx > 8 && commaIdx < 54 ? single.slice(0, commaIdx).trim() : single.slice(0, 52).replace(/\s+\S*$/, "").trim();
        bullets = single.split(/\.\s+|\s*[;•]\s*/).map((s) => s.trim().replace(/\.$/, "")).filter(Boolean);
      } else {
        title = single;
        bullets = [single];
      }
    }

    const rule = (bullets.length ? bullets : [defaultRule]).join("\n");
    return {
      num: "00",
      title: title || "Station",
      rule,
      photoUrl: "",
      needsTemp: TEMP_DETECT_RE.test(title + " " + rule),
    };
  }

  function parseBulkChecklistText(rawText) {
    const text = String(rawText || "").replace(/\r\n?/g, "\n").trim();
    if (!text) return [];

    const defaultRule = state.checklist.outputLang === "ar" ? "تأكد من النظافة والجاهزية." : "Check clean, arranged, and working properly.";
    const isBullet = (l) => /^\s*(?:[-–—•*☐✓□●▪])\s+/.test(l);
    const isNumbered = (l) => /^\s*(?:#?\d{1,3}[.)\]]\s+|Step\s+\d+[:.\-]?\s+)/i.test(l);

    const blocks = text
      .split(/\n\s*\n+/)
      .map((blk) => blk.split("\n").map((l) => l.trim()).filter(Boolean))
      .filter((blk) => blk.length > 0);

    const parsed = [];
    blocks.forEach((lines) => {
      const hasAnyBullet = lines.some(isBullet);
      if (hasAnyBullet) {
        let curTitle = "";
        let curBullets = [];
        lines.forEach((l) => {
          if (isBullet(l)) {
            if (!curTitle && curBullets.length === 0) {
              parsed.push(makeStepFromParsed(l, [], defaultRule));
            } else {
              curBullets.push(l);
            }
          } else {
            if (curTitle) parsed.push(makeStepFromParsed(curTitle, curBullets, defaultRule));
            curTitle = l;
            curBullets = [];
          }
        });
        if (curTitle) parsed.push(makeStepFromParsed(curTitle, curBullets, defaultRule));
        return;
      }

      if (lines.length === 1) {
        parsed.push(makeStepFromParsed(lines[0], [], defaultRule));
        return;
      }

      const numberedCount = lines.filter(isNumbered).length;
      const inlineCount = lines.filter((l) => Boolean(splitInlineTitleAndBullets(cleanBulletPrefix(l)))).length;
      const allNumbered = numberedCount >= Math.max(2, lines.length - 1);
      const allInline = inlineCount >= Math.max(2, lines.length - 1);

      if (allNumbered || allInline) {
        lines.forEach((l) => parsed.push(makeStepFromParsed(l, [], defaultRule)));
      } else if (blocks.length >= 2 || isNumbered(lines[0]) || /:\s*$/.test(lines[0])) {
        parsed.push(makeStepFromParsed(lines[0], lines.slice(1), defaultRule));
      } else {
        lines.forEach((l) => parsed.push(makeStepFromParsed(l, [], defaultRule)));
      }
    });

    return parsed;
  }

  function setStep2Mode(mode) {
    const isBulk = mode === "bulk";
    $("#btnTabCreatePhotos")?.classList.toggle("active", !isBulk);
    $("#btnTabCreateBulk")?.classList.toggle("active", isBulk);
    $("#createPhotosMode")?.classList.toggle("hidden", isBulk);
    $("#createBulkMode")?.classList.toggle("hidden", !isBulk);
  }

  function renderBulkPreview() {
    const raw = $("#bulkListInput")?.value || "";
    const steps = parseBulkChecklistText(raw);
    const box = $("#bulkPreviewBox");
    const list = $("#bulkPreviewList");
    const countEl = $("#bulkPreviewCount");
    const buildBtn = $("#btnBuildFromBulk");
    if (!box || !list || !buildBtn) return;

    if (!steps.length) {
      box.classList.add("hidden");
      list.innerHTML = "";
      buildBtn.disabled = true;
      buildBtn.textContent = t("btnBuildBulk");
      return;
    }

    box.classList.remove("hidden");
    countEl.textContent = t("bulkCountFmt").replace("{n}", String(steps.length));
    buildBtn.disabled = false;
    buildBtn.textContent = t("btnBuildBulkCount").replace("{n}", String(steps.length));

    list.innerHTML = steps
      .map(
        (st, idx) => `
      <div class="bulk-preview-item">
        <div class="bulk-preview-head">
          <strong style="font-size:13px;color:#0f172a;">${String(idx + 1).padStart(2, "0")} · ${escapeHtml(st.title)}</strong>
          ${st.needsTemp ? `<span class="bulk-temp-tag">🌡️ °C</span>` : ""}
        </div>
        ${renderRuleListHtml(st.rule, "a4-rule-list")}
      </div>`
      )
      .join("");
  }

  function buildDraftFromBulkText() {
    const steps = parseBulkChecklistText($("#bulkListInput")?.value || "");
    if (!steps.length) {
      showToast(t("msgBulkEmpty"), true);
      return;
    }
    state.checklist.steps.push(...steps);
    state.checklist.status = "draft";
    state.createStage = "edit";
    renumberSteps();
    $("#bulkListInput").value = "";
    renderBulkPreview();
    hydratePresetTranslations(state.checklist);
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();
    persistActive();
    renderDraftList();
    showToast(t("msgBulkBuilt").replace("{n}", String(steps.length)));
  }

  function createDraftFromInputs() {
    const lines = ($("#rawInstructions").value || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (!state.queuePhotos.length && !lines.length) {
      showToast(state.lang === "ar" ? "أضف صوراً أو تعليمات أولاً" : "Add your pictures or instructions first", true);
      return;
    }

    const count = Math.max(state.queuePhotos.length, lines.length);
    for (let i = 0; i < count; i++) {
      const p = state.queuePhotos[i];
      const line = lines[i] || "";
      const cleanName = p ? p.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") : "";
      const title = line ? line.slice(0, 58) : cleanName || `Step ${state.checklist.steps.length + 1}`;
      const needsTemp = /temp|fridge|freezer|chiller|°c|حرارة|ثلاجة|فريزر/i.test(line + " " + cleanName);

      state.checklist.steps.push({
        num: "00",
        title,
        rule: line || (state.checklist.outputLang === "ar" ? "تأكد من النظافة والجاهزية." : "Check clean, arranged, and working properly."),
        photoUrl: p ? p.dataUrl : "",
        needsTemp,
      });
    }

    state.checklist.status = "draft";
    state.createStage = "edit";
    renumberSteps();
    state.queuePhotos = [];
    $("#rawInstructions").value = "";
    renderQueue();
    hydratePresetTranslations(state.checklist);
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();
    persistActive();
    renderDraftList();
    showToast(t("msgDraftCreated"));
  }

  function renderDraftList() {
    const container = $("#draftList");
    if (!state.checklist.steps.length) {
      container.innerHTML = `<p style="color:var(--muted);font-size:13.5px;margin:0;">${escapeHtml(t("emptyDraftHint"))}</p>`;
      return;
    }

    container.innerHTML = state.checklist.steps
      .map(
        (s, idx) => `
      <div class="station-card">
        <label class="station-photo-box ${s.photoUrl ? "has-photo" : ""}">
          ${
            s.photoUrl
              ? `<img src="${s.photoUrl}" alt="" /><span class="swap-photo-pill">${escapeHtml(t("lblSwapPhoto"))}</span>`
              : `<span style="font-size:24px;">📷</span><strong style="font-size:12px;color:#0f172a;margin-top:4px;">${escapeHtml(t("lblAddPhotoSlot"))}</strong>`
          }
          <input type="file" accept="image/*,.heic,.HEIC" class="hidden draft-photo-input" data-idx="${idx}" />
        </label>
        <div>
          <div class="row-flex" style="justify-content: space-between; margin-bottom: 8px;">
            <div class="row-flex" style="flex:1;">
              <span style="background:#e2e8f0;padding:4px 9px;border-radius:6px;font-weight:800;font-size:12px;">${escapeHtml(s.num)}</span>
              <input type="text" value="${escapeHtml(s.title)}" placeholder="${escapeHtml(t("phStepTitle"))}" data-sfield="title" data-idx="${idx}" style="flex:1;font-weight:700;" />
            </div>
            <div class="row-flex">
              <button type="button" class="btn btn-sm" data-move="${idx}" data-dir="-1" title="${escapeHtml(t("tipMoveUp"))}" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="btn btn-sm" data-move="${idx}" data-dir="1" title="${escapeHtml(t("tipMoveDown"))}" ${idx === state.checklist.steps.length - 1 ? "disabled" : ""}>↓</button>
              <button type="button" class="btn btn-sm btn-danger" data-del="${idx}" title="${escapeHtml(t("tipDelete"))}">✕</button>
            </div>
          </div>
          <textarea rows="2" placeholder="${escapeHtml(t("phStepRule"))}" data-sfield="rule" data-idx="${idx}">${escapeHtml(s.rule)}</textarea>
          <div style="margin-top:8px;">
            <label class="checkbox-lbl" style="font-size:12px;">
              <input type="checkbox" ${s.needsTemp ? "checked" : ""} data-stemp="${idx}" />
              <span>${escapeHtml(t("lblNeedsTemp"))}</span>
            </label>
          </div>
        </div>
      </div>`
      )
      .join("");

    container.querySelectorAll("[data-sfield]").forEach((inp) => {
      inp.addEventListener("input", () => {
        state.checklist.steps[Number(inp.dataset.idx)][inp.dataset.sfield] = inp.value;
        persistActive();
      });
    });

    container.querySelectorAll("[data-stemp]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.checklist.steps[Number(cb.dataset.stemp)].needsTemp = cb.checked;
        persistActive();
      });
    });

    container.querySelectorAll("[data-move]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.move);
        const j = i + Number(btn.dataset.dir);
        if (j < 0 || j >= state.checklist.steps.length) return;
        const tmp = state.checklist.steps[i];
        state.checklist.steps[i] = state.checklist.steps[j];
        state.checklist.steps[j] = tmp;
        renumberSteps();
        persistActive();
        renderDraftList();
      });
    });

    container.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.checklist.steps.splice(Number(btn.dataset.del), 1);
        renumberSteps();
        persistActive();
        renderDraftList();
      });
    });

    container.querySelectorAll(".draft-photo-input").forEach((inp) => {
      inp.addEventListener("change", async () => {
        if (!inp.files || !inp.files[0]) return;
        try {
          const url = await fileToCompressedDataUrl(inp.files[0]);
          state.checklist.steps[Number(inp.dataset.idx)].photoUrl = url;
          persistActive();
          renderDraftList();
        } catch (e) {
          showToast(e.message, true);
        }
      });
    });
  }

  // ==================== RESTAURANT ACCESS (1 TABLET = 1 VENUE + PASSWORD) ====================
  function isRestaurantUnlocked(name) {
    if (!state.loggedInRestaurant) return false;
    return name === state.loggedInRestaurant;
  }

  function openPinModal(restName) {
    state.pendingLoginRestaurant = restName;
    const rawMeta = RESTAURANT_META[restName];
    const meta = state.lang === "ar" ? (META_AR[rawMeta] || "مطعم") : (rawMeta || "Restaurant");
    if ($("#pinRestName")) $("#pinRestName").textContent = restName;
    if ($("#pinRestMeta")) $("#pinRestMeta").textContent = meta;
    if ($("#pinInput")) $("#pinInput").value = "";
    $("#pinErrorMsg")?.classList.add("hidden");
    $("#pinModal")?.classList.remove("hidden");
    setTimeout(() => $("#pinInput")?.focus(), 40);
  }

  function closePinModal() {
    state.pendingLoginRestaurant = "";
    if ($("#pinInput")) $("#pinInput").value = "";
    $("#pinErrorMsg")?.classList.add("hidden");
    $("#pinModal")?.classList.add("hidden");
  }

  function submitPinModal() {
    const rest = state.pendingLoginRestaurant;
    if (!rest) return;
    const entered = ($("#pinInput")?.value || "").trim();
    const expected = RESTAURANT_PINS[rest] || "0000";
    if (!entered || entered !== expected) {
      const errEl = $("#pinErrorMsg");
      if (errEl) {
        errEl.textContent = t("msgWrongPin");
        errEl.classList.remove("hidden");
      }
      showToast(t("msgWrongPin"), true);
      if ($("#pinInput")) {
        $("#pinInput").select();
        $("#pinInput").focus();
      }
      return;
    }

    state.loggedInRestaurant = rest;
    try {
      localStorage.setItem(STORAGE_LOGGED_REST, rest);
    } catch (_) {}

    state.walkRestaurant = rest;
    state.createPickedRestaurant = true;
    state.createStage = "add";
    state.createMode = null;
    state.walkPickedRestaurant = true;
    state.walkPickedStation = false;
    state.walkStepIdx = 0;
    state.checklist = {
      id: "draft_" + Date.now().toString(36),
      status: "draft",
      restaurant: rest,
      station: "Terrace",
      shiftType: "Opening",
      outputLang: state.lang,
      preparedBy: "",
      steps: [],
    };
    state.walk = { inspector: "", completedAt: "", sent: false, savedPdf: false, signatureDataUrl: "", items: {} };
    if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
    persistActive();
    syncFormFromChecklist();
    closePinModal();
    showToast(t("msgUnlocked").replace("{rest}", rest));
    switchTab("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function logoutRestaurant() {
    if (isPrintReviewLocked()) {
      warnPrintReviewLocked();
      return;
    }
    state.loggedInRestaurant = "";
    try {
      localStorage.removeItem(STORAGE_LOGGED_REST);
    } catch (_) {}
    state.createPickedRestaurant = false;
    state.createStage = "add";
    state.createMode = null;
    state.walkPickedRestaurant = false;
    state.walkPickedStation = false;
    state.walkStepIdx = 0;
    state.walk = { inspector: "", completedAt: "", sent: false, savedPdf: false, signatureDataUrl: "", items: {} };
    if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
    clearSignatureCanvas();
    persistActive();
    switchTab("login");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function getVisiblePresets() {
    return state.presets.filter((p) => !state.hiddenPresets.includes(p.id));
  }

  function getAllRestaurants() {
    const set = new Set(KNOWN_RESTAURANTS);
    getVisiblePresets().forEach((p) => { if (p.restaurant) set.add(p.restaurant); });
    state.savedChecklists.forEach((c) => { if (c.restaurant) set.add(c.restaurant); });
    return Array.from(set);
  }

  function openChecklistsIdb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no_idb"));
      const req = indexedDB.open("opscheck_idb_v1", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb_open_failed"));
    });
  }

  async function idbLoadSavedChecklists() {
    try {
      const db = await openChecklistsIdb();
      return await new Promise((resolve) => {
        const tx = db.transaction("kv", "readonly");
        const getReq = tx.objectStore("kv").get(STORAGE_SAVED);
        getReq.onsuccess = () => resolve(Array.isArray(getReq.result) ? getReq.result : []);
        getReq.onerror = () => resolve([]);
      });
    } catch (_) {
      return [];
    }
  }

  async function idbSaveSavedChecklists(list) {
    try {
      const db = await openChecklistsIdb();
      return await new Promise((resolve) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(list, STORAGE_SAVED);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) {
      return false;
    }
  }

  async function persistSavedChecklists(list) {
    let lsOk = false;
    try {
      localStorage.setItem(STORAGE_SAVED, JSON.stringify(list));
      lsOk = true;
    } catch (_) {}
    const idbOk = await idbSaveSavedChecklists(list);
    return lsOk || idbOk;
  }

  async function deleteChecklistRecord({ savedId = "", presetId = "" }) {
    if (!window.confirm(t("confirmDeleteChecklist"))) return;
    if (savedId) {
      state.savedChecklists = state.savedChecklists.filter((c) => c.id !== savedId);
      await persistSavedChecklists(state.savedChecklists);
      try {
        await fetch(`${CHECKLISTS_SYNC_URL}/${encodeURIComponent(savedId)}`, {
          method: "DELETE",
          headers: { "X-Checklist-Key": REPORT_DISPATCH_KEY },
        });
      } catch (_) {}
      try {
        await fetch(`/api/checklists/${encodeURIComponent(savedId)}`, { method: "DELETE" });
      } catch (_) {}
    }
    if (presetId && !state.hiddenPresets.includes(presetId)) {
      state.hiddenPresets.push(presetId);
      try {
        localStorage.setItem(STORAGE_HIDDEN_PRESETS, JSON.stringify(state.hiddenPresets));
      } catch (_) {}
    }
    if ((savedId && state.checklist.id === savedId) || (presetId && state.checklist.sourcePresetId === presetId)) {
      state.checklist.id = "draft_" + Date.now().toString(36);
      delete state.checklist.sourcePresetId;
      state.checklist.status = "draft";
      state.checklist.steps = [];
      state.walk.items = {};
      state.walkStepIdx = 0;
      state.createStage = "add";
    }
    hydratePresetTranslations(state.checklist);
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();
    renderSavedDropdowns();
    renderDraftList();
    persistActive();
    showToast(t("msgChecklistDeleted"));
  }

  // ==================== SAVE DRAFTS & LOAD EXISTING ====================
  function resetChecklistForCreate(station = "", shiftType = "") {
    const rest = state.checklist?.restaurant || state.loggedInRestaurant || RESTAURANTS[0];
    const coverage = getSlotCoverageForRestaurant(rest);
    const firstMissing = coverage.find((s) => !s.exists);
    const validStations = $("#selStation") ? Array.from($("#selStation").options).map((o) => o.value) : [];
    const validShifts = $("#selShift") ? Array.from($("#selShift").options).map((o) => o.value) : [];
    const fallbackStation = validStations.includes(state.checklist?.station)
      ? state.checklist.station
      : (validStations[0] || "Terrace");
    const fallbackShift = validShifts.includes(state.checklist?.shiftType)
      ? state.checklist.shiftType
      : (validShifts[0] || "Opening");

    state.checklist = {
      id: "cl_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      status: "draft",
      restaurant: rest,
      station: station || (firstMissing ? firstMissing.station : fallbackStation),
      shiftType: shiftType || (firstMissing ? firstMissing.shift : fallbackShift),
      outputLang: state.lang,
      preparedBy: "",
      steps: [],
    };
    state.walk.items = {};
    state.walk.signatureDataUrl = "";
    state.walk.sent = false;
    state.walk.savedPdf = false;
    state.walkStepIdx = 0;
    state.createMode = "create";
    state.createStage = "add";
    state.queuePhotos = [];
    if ($("#rawInstructions")) $("#rawInstructions").value = "";
    if ($("#bulkListInput")) $("#bulkListInput").value = "";
    renderQueue();
    renderBulkPreview();
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();
    persistActive();
  }

  function renderExistingList() {
    const container = $("#existingList");
    if (!container) return;
    const restName = state.checklist.restaurant || "Le Garage El Gouna";
    const savedForRest = state.savedChecklists.filter((c) => c.restaurant === restName);
    const savedPresetIds = new Set(savedForRest.map((c) => c.sourcePresetId).filter(Boolean));
    const presetsForRest = getVisiblePresets().filter((p) => p.restaurant === restName && !savedPresetIds.has(p.id));

    const matchSlot = (itemStation, itemShift, slot) => {
      if (slot.station === "Cleaning") return itemStation === "Cleaning" || itemStation === "Housekeeping";
      return itemStation === slot.station && itemShift === slot.shift;
    };

    const usedSaved = new Set();
    const usedPresets = new Set();

    const slotRowsHtml = STANDARD_SLOTS.map((slot) => {
      const savedMatches = savedForRest.filter((c) => !usedSaved.has(c.id) && matchSlot(c.station, c.shiftType, slot));
      const presetMatches = presetsForRest.filter((p) => !usedPresets.has(p.id) && matchSlot(p.department, p.shiftType, slot));

      if (!savedMatches.length && !presetMatches.length) {
        return `
          <div class="existing-row">
            <div class="existing-item-btn" style="cursor:default;background:#fff5f5;border-color:#fecaca;">
              <span>
                <span class="status-pill missing" style="margin-inline-end:6px;">${escapeHtml(t("badgeMissing"))}</span>
                <strong>${escapeHtml(slotLabel(slot))}</strong>
              </span>
              <button type="button" class="btn btn-sm btn-dark" data-create-slot-st="${escapeHtml(slot.station)}" data-create-slot-sh="${escapeHtml(slot.shift)}">${escapeHtml(t("btnCreateSlot"))}</button>
            </div>
          </div>`;
      }

      const chunks = [];
      savedMatches.forEach((c) => {
        usedSaved.add(c.id);
        const isReady = c.status === "ready";
        const badge = isReady ? t("badgeReady") : t("badgeDraft");
        chunks.push(`
          <div class="existing-row">
            <button type="button" class="existing-item-btn" data-open-saved="${escapeHtml(c.id)}">
              <span>
                <span class="status-pill ${isReady ? "ready" : "draft"}" style="margin-inline-end:6px;">${escapeHtml(badge)}</span>
                <strong>${escapeHtml(slotLabel(slot))}</strong> (${c.steps.length})
              </span>
              <span style="color:var(--accent);font-weight:800;">→</span>
            </button>
            <button type="button" class="btn btn-sm btn-danger" data-del-saved="${escapeHtml(c.id)}" title="${escapeHtml(t("tipDelete"))}">🗑</button>
          </div>`);
      });
      presetMatches.forEach((p) => {
        usedPresets.add(p.id);
        chunks.push(`
          <div class="existing-row">
            <button type="button" class="existing-item-btn" data-open-preset="${escapeHtml(p.id)}">
              <span>
                <strong>${escapeHtml(slotLabel(slot))}</strong> (${p.itemCount})
              </span>
              <span style="color:var(--accent);font-weight:800;">→</span>
            </button>
            <button type="button" class="btn btn-sm btn-danger" data-del-preset="${escapeHtml(p.id)}" title="${escapeHtml(t("tipDelete"))}">🗑</button>
          </div>`);
      });
      return chunks.join("");
    }).join("");

    // Any extra custom checklists not matching the 7 standard slots
    const extraSavedHtml = savedForRest
      .filter((c) => !usedSaved.has(c.id))
      .map((c) => {
        const isReady = c.status === "ready";
        const badge = isReady ? t("badgeReady") : t("badgeDraft");
        return `
          <div class="existing-row">
            <button type="button" class="existing-item-btn" data-open-saved="${escapeHtml(c.id)}">
              <span>
                <span class="status-pill ${isReady ? "ready" : "draft"}" style="margin-inline-end:6px;">${escapeHtml(badge)}</span>
                <strong>${escapeHtml(stationLabelFor(c.station))}</strong> · ${escapeHtml(shiftLabelFor(c.shiftType))} (${c.steps.length})
              </span>
              <span style="color:var(--accent);font-weight:800;">→</span>
            </button>
            <button type="button" class="btn btn-sm btn-danger" data-del-saved="${escapeHtml(c.id)}" title="${escapeHtml(t("tipDelete"))}">🗑</button>
          </div>`;
      })
      .join("");

    container.innerHTML = slotRowsHtml + extraSavedHtml;

    container.querySelectorAll("[data-create-slot-st]").forEach((btn) => {
      btn.addEventListener("click", () => {
        resetChecklistForCreate(btn.dataset.createSlotSt, btn.dataset.createSlotSh);
      });
    });

    container.querySelectorAll("[data-open-saved]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = state.savedChecklists.find((x) => x.id === btn.dataset.openSaved);
        if (!found) return;
        state.checklist = JSON.parse(JSON.stringify(found));
        state.walkRestaurant = found.restaurant;
        state.walk.items = {};
        state.walk.signatureDataUrl = "";
        state.walkStepIdx = 0;
        state.createStage = "edit";
        hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
        syncCreateStage();
        renderSavedDropdowns();
        persistActive();
        renderDraftList();
      });
    });

    container.querySelectorAll("[data-open-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = getVisiblePresets().find((x) => x.id === btn.dataset.openPreset);
        if (!p) return;
        state.checklist = convertPresetToSimpleChecklist(p);
        state.walkRestaurant = p.restaurant;
        state.walk.items = {};
        state.walk.signatureDataUrl = "";
        state.walkStepIdx = 0;
        state.createStage = "edit";
        hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
        syncCreateStage();
        renderSavedDropdowns();
        persistActive();
        renderDraftList();
      });
    });

    container.querySelectorAll("[data-del-saved]").forEach((btn) => {
      btn.addEventListener("click", () => deleteChecklistRecord({ savedId: btn.dataset.delSaved }));
    });

    container.querySelectorAll("[data-del-preset]").forEach((btn) => {
      btn.addEventListener("click", () => deleteChecklistRecord({ presetId: btn.dataset.delPreset }));
    });
  }

  function renderSavedDropdowns() {
    renderExistingList();
    renderWalkSelectors();
  }

  function getStationsForRestaurant(restName) {
    const options = [];
    const seenIds = new Set();

    const isBackedByPreset = Boolean(
      state.checklist?.sourcePresetId &&
      getVisiblePresets().some((p) => p.id === state.checklist.sourcePresetId && p.restaurant === restName)
    );
    const isInSaved = Boolean(
      state.checklist?.id &&
      state.savedChecklists.some((c) => c.id === state.checklist.id && c.restaurant === restName)
    );

    if (
      state.checklist &&
      state.checklist.restaurant === restName &&
      Array.isArray(state.checklist.steps) &&
      state.checklist.steps.length > 0 &&
      !isBackedByPreset &&
      !isInSaved
    ) {
      seenIds.add(state.checklist.id);
      options.push({
        key: "active",
        station: state.checklist.station,
        shift: state.checklist.shiftType,
        count: state.checklist.steps.length,
        label: `${state.checklist.station} (${state.checklist.shiftType}) · ${state.checklist.steps.length}`,
      });
    }

    state.savedChecklists.forEach((c) => {
      if (c.restaurant !== restName || seenIds.has(c.id)) return;
      seenIds.add(c.id);
      const badge = c.status === "ready" ? t("badgeReady") : t("badgeDraft");
      options.push({
        key: `saved:${c.id}`,
        station: c.station,
        shift: c.shiftType,
        count: c.steps.length,
        statusBadge: badge,
        label: `[${badge}] ${c.station} (${c.shiftType}) · ${c.steps.length}`,
      });
    });

    const savedPresetIds = new Set(state.savedChecklists.filter((c) => c.restaurant === restName).map((c) => c.sourcePresetId).filter(Boolean));
    getVisiblePresets().forEach((p) => {
      if (p.restaurant !== restName || savedPresetIds.has(p.id)) return;
      options.push({
        key: `preset:${p.id}`,
        station: p.department,
        shift: p.shiftType,
        count: p.itemCount,
        label: `${p.department} (${p.shiftType}) · ${p.itemCount}`,
      });
    });

    const matchSlot = (st, sh, slot) => (slot.station === "Cleaning" ? st === "Cleaning" || st === "Housekeeping" : st === slot.station && sh === slot.shift);
    STANDARD_SLOTS.forEach((slot) => {
      const hasSaved = state.savedChecklists.some((c) => c.restaurant === restName && matchSlot(c.station, c.shiftType, slot));
      const hasPreset = getVisiblePresets().some((p) => p.restaurant === restName && matchSlot(p.department, p.shiftType, slot));
      if (!hasSaved && !hasPreset) {
        options.push({
          key: `missing:${slot.station}:${slot.shift}`,
          station: slot.station,
          shift: slot.shift,
          count: 0,
          label: `[${t("badgeMissing")}] ${slot.label}`,
          disabled: true,
        });
      }
    });

    return options;
  }

  function getStationIcon(station) {
    const s = normalizeStationName(station);
    if (s === "Terrace") return "🌴";
    if (s === "Restaurant Inside") return "🍽️";
    if (s === "Bar") return "🍹";
    if (s === "Kitchen") return "🔥";
    if (s === "Cleaning") return "🧼";
    if (s === "Laundry") return "🧺";
    return "📋";
  }

  function isValidInspectorName(name) {
    const clean = String(name || "").trim();
    if (clean.length < 3) return false;
    const letters = clean.replace(/[\s\d._-]+/g, "");
    if (letters.length < 2) return false;
    if (new Set(letters.toLowerCase()).size < 2) return false;
    if (/^(test|demo|asdf|qwerty|xxx|zzz|none|admin)$/i.test(clean) || /\btest\b/i.test(clean)) return false;
    return true;
  }

  function getDoneTodayInfo(rest, st) {
    const today = getTodayDateStr();
    const rec =
      (st.key && !st.disabled && state.doneToday[`${today}|${rest}|${st.key}`]) ||
      state.doneToday[makeDoneSlotKey(rest, st.station, st.shift)] ||
      null;
    if (!rec || (rec.sent !== true && rec.savedPdf !== true) || !isValidInspectorName(rec.inspector)) return null;
    return rec;
  }

  function markChecklistDoneToday(c, inspectorName, flags = { sent: true }) {
    if (!isValidInspectorName(inspectorName)) return;
    const today = getTodayDateStr();
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const steps = Array.isArray(c.steps) ? c.steps : [];
    const okCount = steps.filter((_, idx) => state.walk.items[idx]?.status === "ok").length;
    const record = {
      inspector: String(inspectorName).trim(),
      time: nowTime,
      okCount,
      totalCount: steps.length,
      sent: Boolean(flags.sent),
      savedPdf: Boolean(flags.savedPdf),
      completedAt: new Date().toISOString(),
    };
    state.doneToday[makeDoneSlotKey(c.restaurant, c.station, c.shiftType)] = record;
    if (c.sourcePresetId) state.doneToday[`${today}|${c.restaurant}|preset:${c.sourcePresetId}`] = record;
    if (c.id) state.doneToday[`${today}|${c.restaurant}|saved:${c.id}`] = record;
    try {
      localStorage.setItem(STORAGE_DONE_TODAY, JSON.stringify(state.doneToday));
    } catch (_) {}
  }

  function renderWalkStationCards() {
    const rest = state.loggedInRestaurant || state.walkRestaurant;
    state.walkRestaurant = rest;
    $("#walkPickerRestName").textContent = rest;
    $("#btnWalkChangeRest")?.classList.toggle("hidden", Boolean(state.loggedInRestaurant));
    const stations = getStationsForRestaurant(rest);
    const available = stations.filter((st) => !st.disabled);
    const doneCount = available.filter((st) => Boolean(getDoneTodayInfo(rest, st))).length;
    $("#walkPickerTodayMeta").textContent = `${t("lblDoneSummary")} ${doneCount} / ${available.length}`;

    const container = $("#walkStationCards");
    if (!container) return;
    container.innerHTML = stations
      .map((st) => {
        const done = !st.disabled ? getDoneTodayInfo(rest, st) : null;
        const shiftLower = (st.shift || "").toLowerCase();
        const shiftCls = shiftLower.includes("open") ? "opening" : shiftLower.includes("clos") ? "closing" : "daily";
        const displayStation = normalizeStationName(st.station);
        const cls = ["station-pick-card", done ? "done-today" : "", st.disabled ? "is-missing" : ""].filter(Boolean).join(" ");
        const statusPill = st.disabled
          ? `<span class="badge-missing">${escapeHtml(t("badgeMissing"))}</span>`
          : done
            ? `<span class="done-today-pill">${escapeHtml(t("badgeDoneToday"))}</span>`
            : `<span class="station-start-pill">${escapeHtml(t("lblStartCard"))}</span>`;
        const doneMetaHtml = done
          ? `<div class="station-done-meta">${escapeHtml(done.inspector)} · ${escapeHtml(done.time)}</div>`
          : "";
        return `
          <button type="button" class="${cls}" data-pick-station="${escapeHtml(st.key)}" ${st.disabled ? "disabled" : ""}>
            <div class="station-card-top">
              <span class="station-card-icon">${getStationIcon(displayStation)}</span>
              <span class="station-shift-pill ${shiftCls}">${escapeHtml(shiftLabelFor(st.shift || "Daily"))}</span>
            </div>
            <div class="station-card-title">${escapeHtml(stationLabelFor(displayStation))}</div>
            ${doneMetaHtml}
            <div class="station-card-bottom">
              <span class="station-card-count">${st.disabled ? "—" : `${st.count} ${escapeHtml(t("lblItemsShort"))}`}</span>
              ${statusPill}
            </div>
          </button>`;
      })
      .join("");

    container.querySelectorAll("[data-pick-station]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.pickStation;
        if (!key || key.startsWith("missing:")) return;
        loadWalkStationByKey(key, false);
        state.walkPickedStation = true;
        state.walkStepIdx = 0;
        renderWalkCards();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }

  function renderWalkSelectors() {
    const restSel = $("#walkRestaurantSelect");
    if (!restSel) return;
    const allRests = getAllRestaurants();
    if (!state.walkRestaurant || !allRests.includes(state.walkRestaurant)) {
      state.walkRestaurant = allRests[0] || "Le Garage El Gouna";
    }
    restSel.innerHTML = allRests
      .map((r) => `<option value="${escapeHtml(r)}" ${r === state.walkRestaurant ? "selected" : ""}>${escapeHtml(r)}</option>`)
      .join("");

    $("#walkCards")?.classList.remove("hidden");
    $("#walkFooterPanel")?.classList.remove("hidden");

    const stations = getStationsForRestaurant(state.walkRestaurant);
    const stationSel = $("#walkStationSelect");
    const firstValid = stations.find((st) => !st.disabled);
    if (!firstValid) {
      stationSel.innerHTML = `<option value="">—</option>`;
      return;
    }

    // If current checklist is not for this restaurant (or empty), auto-load first station
    const activeMatch =
      state.checklist.restaurant === state.walkRestaurant && state.checklist.steps.length > 0;
    if (!activeMatch) {
      loadWalkStationByKey(firstValid.key, false);
    }

    const updatedStations = getStationsForRestaurant(state.walkRestaurant);
    stationSel.innerHTML = updatedStations
      .map((st) => `<option value="${escapeHtml(st.key)}" ${st.disabled ? "disabled" : ""}>${escapeHtml(st.label)}</option>`)
      .join("");

    const savedKey = state.checklist?.id ? `saved:${state.checklist.id}` : "";
    const presetKey = state.checklist?.sourcePresetId ? `preset:${state.checklist.sourcePresetId}` : "";
    if (updatedStations.some((st) => st.key === savedKey)) {
      stationSel.value = savedKey;
    } else if (updatedStations.some((st) => st.key === presetKey)) {
      stationSel.value = presetKey;
    } else if (updatedStations.some((st) => st.key === "active")) {
      stationSel.value = "active";
    }
  }

  function loadWalkStationByKey(val, shouldRender = true) {
    if (!val || val === "active") return;
    if (val.startsWith("saved:")) {
      const found = state.savedChecklists.find((x) => x.id === val.slice(6));
      if (found) state.checklist = JSON.parse(JSON.stringify(found));
    } else if (val.startsWith("preset:")) {
      const p = state.presets.find((x) => x.id === val.slice(7));
      if (p) state.checklist = convertPresetToSimpleChecklist(p);
    }
    state.walk.inspector = "";
    state.walk.completedAt = "";
    state.walk.sent = false;
    state.walk.savedPdf = false;
    state.walk.items = {};
    state.walk.signatureDataUrl = "";
    state.walkStepIdx = 0;
    if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
    clearSignatureCanvas();
    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    persistActive();
    if (shouldRender) {
      renderWalkSelectors();
      renderWalkCards();
    }
  }

  async function saveChecklistWithStatus(status) {
    state.checklist.status = status;
    if (!state.checklist.id) state.checklist.id = "cl_" + Date.now().toString(36);
    state.checklist.updatedAt = new Date().toISOString();
    const copy = JSON.parse(JSON.stringify(state.checklist));

    const idx = state.savedChecklists.findIndex((x) => x.id === copy.id);
    if (idx >= 0) state.savedChecklists[idx] = copy;
    else state.savedChecklists.unshift(copy);

    const savedLocallyOk = await persistSavedChecklists(state.savedChecklists);

    let savedServerOk = false;
    try {
      const res = await fetch(CHECKLISTS_SYNC_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Checklist-Key": REPORT_DISPATCH_KEY,
        },
        body: JSON.stringify(copy),
      });
      savedServerOk = res.ok;
    } catch (_) {}
    try {
      const resLocal = await fetch("/api/checklists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(copy),
      });
      if (resLocal.ok) savedServerOk = true;
    } catch (_) {}

    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    persistActive();
    renderSavedDropdowns();
    if (!savedLocallyOk && !savedServerOk) {
      showToast("Storage full! Please reduce photo count or delete old drafts.", true);
      return;
    }
    showToast(status === "ready" ? t("msgMarkedReady") : t("msgSavedDraft"));
  }

  function splitRuleLines(ruleText) {
    const raw = String(ruleText || "").trim();
    if (!raw) return [];
    return raw
      .split(/\r?\n|\s*[·•]\s*/)
      .map((line) => line.replace(/^[\s\-–•·☐✓]+/, "").trim())
      .filter(Boolean);
  }

  function renderRuleListHtml(ruleText, cls) {
    const lines = splitRuleLines(ruleText);
    if (!lines.length) return "";
    return `<ul class="${cls}">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;
  }

  function convertPresetToSimpleChecklist(p) {
    const steps = [];
    (p.rows || []).forEach((r) => {
      if (r.type !== "item") return;
      const ruleText = (r.tasks || [])
        .map((tk) => [tk.lead, tk.body].filter(Boolean).join(" ").trim())
        .filter(Boolean)
        .join("\n");
      const ruleArText = (r.tasks || [])
        .map((tk) => (tk.bodyAr || [tk.lead, tk.body].filter(Boolean).join(" ")).trim())
        .filter(Boolean)
        .join("\n");
      steps.push({
        num: r.num || String(steps.length + 1).padStart(2, "0"),
        title: r.title || "Station",
        titleAr: r.titleAr || r.title || "Station",
        rule: ruleText,
        ruleAr: ruleArText || ruleText,
        photoUrl: r.photoUrl || "",
        needsTemp: r.logType === "TEMP",
      });
    });
    return {
      id: "cl_" + Date.now().toString(36),
      sourcePresetId: p.id,
      status: "ready",
      restaurant: p.restaurant,
      station: p.department,
      shiftType: p.shiftType,
      outputLang: state.lang,
      preparedBy: "",
      steps,
    };
  }

  // ==================== TABLET WALK MODE ====================
  function updateWalkStats() {
    if (!$("#statOk")) return;
    let ok = 0;
    let issues = 0;
    state.checklist.steps.forEach((_, idx) => {
      const w = state.walk.items[idx];
      if (w?.status === "ok") ok += 1;
      else if (w?.status === "issue") issues += 1;
    });
    $("#statOk").textContent = String(ok);
    $("#statIssues").textContent = String(issues);
    $("#statLeft").textContent = String(Math.max(0, state.checklist.steps.length - ok - issues));
  }

  function buildIssueMessage(s, w) {
    const inspector = (state.walk.inspector || $("#walkInspectorBottom")?.value || state.checklist.preparedBy || "Staff").trim();
    const tempLine = s.needsTemp && w.temp ? `\nTemp: ${w.temp}°C` : "";
    return (
      `${t("alertHeader")}\n` +
      `${state.checklist.restaurant} — ${state.checklist.station} (${state.checklist.shiftType})\n` +
      `#${s.num}: ${s.title}${tempLine}\n` +
      `Checked By: ${inspector}\n` +
      `Note: ${w.note || "Marked Not Done"}`
    );
  }

  function renderWalkCards() {
    const pickerPanel = $("#walkRestPickerPanel");
    const stationPickerPanel = $("#walkStationPickerPanel");
    const activeWrap = $("#walkActiveWrap");
    if (!state.walkPickedRestaurant) {
      pickerPanel?.classList.remove("hidden");
      stationPickerPanel?.classList.add("hidden");
      activeWrap?.classList.add("hidden");
      renderRestaurantCardsGrid("#walkRestaurantCards", "", (name) => {
        state.walkRestaurant = name;
        state.walkPickedRestaurant = true;
        state.walkPickedStation = false;
        state.walkStepIdx = 0;
        renderWalkCards();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      return;
    }
    pickerPanel?.classList.add("hidden");
    if (!state.walkPickedStation) {
      stationPickerPanel?.classList.remove("hidden");
      activeWrap?.classList.add("hidden");
      renderWalkStationCards();
      return;
    }
    stationPickerPanel?.classList.add("hidden");
    activeWrap?.classList.remove("hidden");

    renderWalkSelectors();
    if (!isRestaurantUnlocked(state.walkRestaurant)) return;

    const total = state.checklist.steps.length;
    $("#walkTitleDisplay").textContent = `${state.checklist.restaurant} — ${stationLabelFor(state.checklist.station)} (${shiftLabelFor(state.checklist.shiftType)})`;
    $("#walkMetaDisplay").textContent = `${total} ${t("lblStationsCount")}`;
    if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = state.walk.inspector || "";
    restoreSignatureCanvas();

    const container = $("#walkCards");
    const footerPanel = $("#walkFooterPanel");
    const prevDotsScroll = container.querySelector(".walk-step-dots")?.scrollLeft ?? null;
    if (!total) {
      container.innerHTML = `<div class="panel"><p style="color:var(--muted);margin:0;">${escapeHtml(t("emptyDraftHint"))}</p></div>`;
      footerPanel?.classList.add("hidden");
      updateWalkStats();
      return;
    }

    const doneCount = state.checklist.steps.filter((_, i) => state.walk.items[i]?.status).length;
    const allChecked = total > 0 && doneCount === total;
    if (state.walkStepIdx < 0) state.walkStepIdx = 0;
    if (!allChecked && state.walkStepIdx >= total) state.walkStepIdx = total - 1;
    if (state.walkStepIdx > total) state.walkStepIdx = total;

    const pct = Math.round((doneCount / total) * 100);
    const isSignOff = allChecked && state.walkStepIdx >= total;
    footerPanel?.classList.toggle("hidden", !isSignOff);

    const dotsHtml =
      state.checklist.steps
        .map((st, i) => {
          const stStatus = state.walk.items[i]?.status || "";
          const cls = [
            "walk-step-dot",
            i === state.walkStepIdx ? "active" : "",
            stStatus === "ok" ? "ok" : stStatus === "issue" ? "issue" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `<button type="button" class="${cls}" data-jump="${i}">${i + 1}</button>`;
        })
        .join("") +
      (allChecked ? `<button type="button" class="walk-step-dot ${isSignOff ? "active" : ""}" data-jump="${total}">✓</button>` : "");

    const progressHtml = `
      <div class="walk-progress-wrap">
        <div class="walk-progress-top">
          <span>${isSignOff ? escapeHtml(t("signOffHeading")) : `${state.walkStepIdx + 1} / ${total}`}</span>
          ${isSignOff ? `<button type="button" class="btn btn-sm" id="btnWalkBackSteps">${escapeHtml(t("btnBackToSteps"))}</button>` : ""}
        </div>
        <div class="walk-progress-track"><div class="walk-progress-fill" style="width:${pct}%"></div></div>
        <div class="walk-step-dots">${dotsHtml}</div>
      </div>`;

    if (isSignOff) {
      container.innerHTML = progressHtml;
      updateWalkStats();
      bindWalkEvents(container, total);
      return;
    }

    const idx = state.walkStepIdx;
    const s = state.checklist.steps[idx];
    const w = state.walk.items[idx] || { status: "", temp: "", note: "", issuePhoto: "" };
    const cardCls = w.status === "ok" ? "status-ok" : w.status === "issue" ? "status-issue" : "";

    const tempHtml = s.needsTemp
      ? `<div class="field" style="max-width:220px;margin:0 auto 12px;">
           <label>${escapeHtml(t("lblActualTemp"))}</label>
           <input type="number" step="0.1" value="${escapeHtml(w.temp)}" placeholder="°C" data-wtemp="${idx}" />
         </div>`
      : "";

    const isIssueScreen = w.status === "issue";

    const actionButtonsHtml = isIssueScreen
      ? ""
      : `<div class="walk-focus-buttons">
          <button type="button" class="walk-big-btn ok ${w.status === "ok" ? "selected" : ""}" data-status="${idx}" data-val="ok">✓ ${escapeHtml(t("btnOk"))}</button>
          <button type="button" class="walk-big-btn issue" data-status="${idx}" data-val="issue">✕ ${escapeHtml(t("btnNotDone"))}</button>
        </div>`;

    const drawerHtml = isIssueScreen
      ? `<div class="issue-drawer" style="text-align:left;">
          <label style="display:block;font-size:12px;font-weight:800;color:#991b1b;margin-bottom:6px;">
            ${escapeHtml(t("lblIssueNote"))} <span style="color:#dc2626;">*</span>
          </label>
          <textarea rows="2" class="walk-issue-note" data-issue-note="${idx}" placeholder="${escapeHtml(t("phIssueNote"))}" style="width:100%;margin-bottom:10px;border:1.5px solid #fca5a5;border-radius:10px;padding:8px 10px;font-size:13.5px;background:#fff;">${escapeHtml(w.note || "")}</textarea>
          <div style="text-align:center;">
            ${w.issuePhoto ? `<img src="${w.issuePhoto}" class="evidence-preview" style="margin:0 auto 10px;" alt="Issue Photo" />` : ""}
            <label class="btn btn-dark">
              📷 ${escapeHtml(w.issuePhoto ? t("btnRetakeIssuePhoto") : t("btnTakeIssuePhoto"))}
              <input type="file" accept="image/*" capture="environment" class="hidden walk-cam-input" data-idx="${idx}" />
            </label>
          </div>
        </div>`
      : `<div class="walk-photo-hint" style="cursor:default;">
          <span>📷</span>
          <span>${escapeHtml(t("photoHint"))}</span>
        </div>`;

    const bottomNavHtml = isIssueScreen
      ? `<div class="walk-bottom-nav">
          <button type="button" class="btn" id="btnWalkIssueCancel" data-cancel-issue="${idx}">✕ ${escapeHtml(t("btnCancelIssue"))}</button>
          <div class="row-flex" style="gap:8px;">
            ${idx < total - 1 ? `<button type="button" class="btn btn-dark" id="btnWalkNext">${escapeHtml(t("btnNextStep"))}</button>` : ""}
            ${allChecked && idx === total - 1 ? `<button type="button" class="btn btn-ok" id="btnWalkFinish">${escapeHtml(t("btnFinishSign"))}</button>` : ""}
          </div>
        </div>`
      : `<div class="walk-bottom-nav">
          <button type="button" class="btn" id="btnWalkPrev" ${idx === 0 ? "disabled" : ""}>${escapeHtml(t("btnPrevStep"))}</button>
          <div class="row-flex" style="gap:8px;">
            ${idx < total - 1 ? `<button type="button" class="btn btn-dark" id="btnWalkNext">${escapeHtml(t("btnNextStep"))}</button>` : ""}
            ${allChecked ? `<button type="button" class="btn btn-ok" id="btnWalkFinish">${escapeHtml(t("btnFinishSign"))}</button>` : ""}
          </div>
        </div>`;

    container.innerHTML =
      progressHtml +
      `<div class="walk-focus-card ${cardCls}">
        <div class="walk-focus-eyebrow">${escapeHtml(t("correctStandard"))}</div>
        <div class="walk-focus-title">${escapeHtml(s.num)} · ${escapeHtml(getStepTitle(s))}</div>
        <div class="walk-focus-photo" data-zoom="${escapeHtml(s.photoUrl)}">
          ${s.photoUrl ? `<img src="${s.photoUrl}" alt="" />` : `<span style="color:#64748b;font-size:13px;">${escapeHtml(t("lblNoPhoto"))}</span>`}
        </div>
        ${renderRuleListHtml(getStepRule(s), "walk-rule-list")}
        ${tempHtml}
        ${actionButtonsHtml}
        ${drawerHtml}
        ${bottomNavHtml}
      </div>`;

    updateWalkStats();
    bindWalkEvents(container, total);
    syncWalkDotsScroll(container, prevDotsScroll);
  }

  function syncWalkDotsScroll(container, prevScrollLeft) {
    const dotsWrap = container.querySelector(".walk-step-dots");
    const activeDot = container.querySelector(".walk-step-dot.active");
    if (!dotsWrap || !activeDot) return;
    if (prevScrollLeft !== null) {
      dotsWrap.scrollLeft = prevScrollLeft;
    }
    const left = activeDot.offsetLeft;
    const right = left + activeDot.offsetWidth;
    const viewLeft = dotsWrap.scrollLeft;
    const viewRight = viewLeft + dotsWrap.clientWidth;
    if (left < viewLeft || right > viewRight) {
      dotsWrap.scrollLeft = Math.max(0, left - dotsWrap.clientWidth / 2 + activeDot.offsetWidth / 2);
    }
  }

  function bindWalkEvents(container, total) {
    container.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.walkStepIdx = Number(btn.dataset.jump);
        renderWalkCards();
      });
    });

    $("#btnWalkPrev")?.addEventListener("click", () => {
      if (state.walkStepIdx > 0) state.walkStepIdx -= 1;
      renderWalkCards();
    });

    $("#btnWalkIssueCancel")?.addEventListener("click", (e) => {
      const i = Number(e.currentTarget.dataset.cancelIssue);
      const prev = state.walk.items[i] || {};
      if (prev.temp) {
        state.walk.items[i] = { status: "", temp: prev.temp, note: "", issuePhoto: "" };
      } else {
        delete state.walk.items[i];
      }
      persistActive();
      renderWalkCards();
    });

    const validateAllIssueNotes = () => {
      const missingIdx = state.checklist.steps.findIndex((_, i) => {
        const item = state.walk.items[i];
        return item?.status === "issue" && !(item.note || "").trim();
      });
      if (missingIdx >= 0) {
        state.walkStepIdx = missingIdx;
        renderWalkCards();
        setTimeout(() => container.querySelector(".walk-issue-note")?.focus(), 20);
        showToast(t("msgNeedIssueNote"), true);
        return false;
      }
      return true;
    };

    $("#btnWalkNext")?.addEventListener("click", () => {
      const curItem = state.walk.items[state.walkStepIdx];
      if (curItem?.status === "issue" && !(curItem.note || "").trim()) {
        container.querySelector(".walk-issue-note")?.focus();
        showToast(t("msgNeedIssueNote"), true);
        return;
      }
      if (state.walkStepIdx < total - 1) state.walkStepIdx += 1;
      renderWalkCards();
    });

    $("#btnWalkFinish")?.addEventListener("click", () => {
      const doneCount = state.checklist.steps.filter((_, i) => state.walk.items[i]?.status).length;
      if (doneCount < total) return;
      if (!validateAllIssueNotes()) return;
      state.walkStepIdx = total;
      renderWalkCards();
    });

    container.querySelectorAll(".walk-issue-note").forEach((ta) => {
      ta.addEventListener("input", () => {
        const i = Number(ta.dataset.issueNote);
        const cur = state.walk.items[i] || { status: "issue", temp: "", note: "", issuePhoto: "" };
        cur.note = ta.value;
        state.walk.items[i] = cur;
        persistActive();
      });
    });

    $("#btnWalkBackSteps")?.addEventListener("click", () => {
      state.walkStepIdx = Math.max(0, total - 1);
      renderWalkCards();
    });

    container.querySelectorAll("[data-zoom]").forEach((el) => {
      el.addEventListener("click", () => {
        if (!el.dataset.zoom) return;
        $("#lightboxImg").src = el.dataset.zoom;
        $("#photoLightbox").classList.remove("hidden");
      });
    });

    container.querySelectorAll("[data-status]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.status);
        const val = btn.dataset.val;
        const cur = state.walk.items[i] || { status: "", temp: "", note: "", issuePhoto: "" };
        cur.status = val;
        state.walk.items[i] = cur;
        persistActive();
        const doneCount = state.checklist.steps.filter((_, idx) => state.walk.items[idx]?.status).length;
        if (val === "ok") {
          if (i < total - 1) state.walkStepIdx = i + 1;
          else if (doneCount === total) state.walkStepIdx = total;
        }
        renderWalkCards();
      });
    });

    container.querySelectorAll("[data-wtemp]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const i = Number(inp.dataset.wtemp);
        const cur = state.walk.items[i] || { status: "", temp: "", note: "", issuePhoto: "" };
        cur.temp = inp.value;
        state.walk.items[i] = cur;
        persistActive();
      });
    });

    container.querySelectorAll(".walk-cam-input").forEach((inp) => {
      inp.addEventListener("change", async () => {
        if (!inp.files || !inp.files[0]) return;
        try {
          const url = await fileToCompressedDataUrl(inp.files[0]);
          const i = Number(inp.dataset.idx);
          const cur = state.walk.items[i] || { status: "issue", temp: "", note: "", issuePhoto: "" };
          cur.status = "issue";
          cur.issuePhoto = url;
          state.walk.items[i] = cur;
          inp.value = "";
          persistActive();
          renderWalkCards();
        } catch (e) {
          showToast(e.message, true);
        }
      });
    });
  }

  // ==================== A4 PRINT / PDF ====================
  function buildPrintSheetHtml(forceLang = null) {
    const c = state.checklist;
    const includeWalk = true;
    const isAr = forceLang ? forceLang === "ar" : (c.sourcePresetId ? state.lang : c.outputLang) === "ar";
    const lbl = window.I18N[isAr ? "ar" : "en"];

    const rowsHtml = c.steps
      .map((s, idx) => {
        const w = state.walk.items[idx] || {};
        let boxCls = "a4-log-box";
        let boxText = s.needsTemp ? "°C" : "";
        if (includeWalk && w.status) {
          if (w.status === "ok") {
            boxCls += " ok";
            boxText = s.needsTemp && w.temp ? `${w.temp}°C ✓` : lbl.badgeOkWord;
          } else if (w.status === "issue") {
            boxCls += " issue";
            boxText = s.needsTemp && w.temp ? `${w.temp}°C ✕` : lbl.badgeNotDoneWord;
          }
        }
        const issueNote =
          includeWalk && w.status === "issue"
            ? `<div class="a4-issue-box">
                <div class="a4-issue-badge">${escapeHtml(lbl.badgeNotDoneWord)}</div>
                ${w.note ? `<div style="font-size:8px;color:#991b1b;font-weight:700;margin-top:3px;">${escapeHtml(w.note)}</div>` : ""}
                ${w.issuePhoto ? `<img src="${w.issuePhoto}" class="a4-issue-photo" alt="Issue Photo" />` : ""}
              </div>`
            : "";

        return `
          <tr class="a4-item">
            <td style="width:22%;">
              <div style="display:flex;align-items:flex-start;gap:5px;">
                <span style="background:#e2e8f0;padding:1px 5px;border-radius:3px;font-weight:800;font-size:7.6px;">${escapeHtml(s.num)}</span>
                <strong style="font-size:8.6px;line-height:1.25;">${escapeHtml(getStepTitle(s, isAr ? "ar" : "en"))}</strong>
              </div>
            </td>
            <td style="width:21%;">
              <div class="a4-photo">
                ${s.photoUrl ? `<img src="${s.photoUrl}" alt="" />` : ""}
              </div>
            </td>
            <td style="width:44%;" class="a4-rules-cell">
              ${renderRuleListHtml(getStepRule(s, isAr ? "ar" : "en"), "a4-rule-list")}
              ${issueNote}
            </td>
            <td style="width:13%;text-align:center;vertical-align:middle;">
              <div style="font-size:6.9px;font-weight:700;color:#64748b;">${escapeHtml(s.needsTemp ? lbl.printTemp : lbl.printOk)}</div>
              <div class="${boxCls}">${boxText}</div>
            </td>
          </tr>`;
      })
      .join("");

    const stLbl = stationLabelFor(c.station, isAr);
    const shLbl = shiftLabelFor(c.shiftType, isAr);
    const okCount = c.steps.filter((_, i) => state.walk.items[i]?.status === "ok").length;
    const issCount = c.steps.filter((_, i) => state.walk.items[i]?.status === "issue").length;
    const hasWalkData =
      includeWalk &&
      (Object.keys(state.walk.items || {}).length > 0 ||
        Boolean(state.walk.inspector) ||
        Boolean(state.walk.signatureDataUrl) ||
        Boolean(state.walk.completedAt));
    const checkDt = state.walk.completedAt ? new Date(state.walk.completedAt) : new Date();
    const locale = isAr ? undefined : "en-GB";
    const formattedDate = hasWalkData ? checkDt.toLocaleDateString(locale) : "";
    const formattedTime = hasWalkData ? checkDt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: !isAr ? false : undefined }) : "";
    const staffStampHtml = hasWalkData
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
           <strong>${escapeHtml(state.walk.inspector || "")}</strong>
           ${formattedDate || formattedTime ? `<span style="font-size:7.6px;color:#475569;">${escapeHtml([formattedDate, formattedTime].filter(Boolean).join(" · "))}</span>` : ""}
         </div>
         ${state.walk.signatureDataUrl ? `<img src="${state.walk.signatureDataUrl}" alt="Signature" style="max-height:38px;max-width:170px;object-fit:contain;display:block;margin-top:3px;" />` : ""}`
      : "";
    const html = `
      <div class="a4-header">
        <div class="a4-header-top">
          <div>
            <div class="a4-eyebrow">${escapeHtml(c.restaurant)} — ${escapeHtml(stLbl)}</div>
            <h1 class="a4-title">${isAr ? `${escapeHtml(lbl.lblChecklistWord)} ${escapeHtml(stLbl)} (${escapeHtml(shLbl)})` : `${escapeHtml(stLbl)} ${escapeHtml(shLbl)} Checklist`}</h1>
          </div>
          <div class="a4-pill">${escapeHtml(isAr ? shLbl : (c.shiftType || "Daily").toUpperCase())}</div>
        </div>
        <div class="a4-meta-grid">
          <div><div class="a4-meta-lbl">${escapeHtml(lbl.printDate)}</div><div class="a4-meta-line">${escapeHtml(formattedDate)}</div></div>
          <div><div class="a4-meta-lbl">${escapeHtml(lbl.printTime)}</div><div class="a4-meta-line">${escapeHtml(formattedTime)}</div></div>
          <div><div class="a4-meta-lbl">${escapeHtml(lbl.printStaff)}</div><div class="a4-meta-line">${escapeHtml(c.preparedBy || "")}</div></div>
          <div><div class="a4-meta-lbl">${escapeHtml(lbl.printMod)}</div><div class="a4-meta-line">${hasWalkData ? escapeHtml(state.walk.inspector || "") : ""}</div></div>
        </div>
      </div>

      <table class="a4-table">
        <thead>
          <tr>
            <th style="width:22%;">${escapeHtml(lbl.printColStation)}</th>
            <th style="width:21%;">${escapeHtml(lbl.printColPhoto)}</th>
            <th style="width:44%;">${escapeHtml(lbl.printColRules)}</th>
            <th style="width:13%;text-align:center;">${escapeHtml(lbl.printColCheck)}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="a4-section-heading">${escapeHtml(lbl.printSignoff)}</div>
      <table class="a4-signoff">
        <tr><td class="lbl">${escapeHtml(lbl.printSignNotes)}</td><td colspan="3" style="height:24px;">${
          includeWalk
            ? escapeHtml(
                lbl.lblSummaryLine
                  .replace("{ok}", String(okCount))
                  .replace("{total}", String(c.steps.length))
                  .replace("{issues}", String(issCount))
              )
            : ""
        }</td></tr>
        <tr>
          <td class="lbl">${escapeHtml(lbl.printSignStaff)}</td><td style="width:28%;height:46px;vertical-align:top;">${staffStampHtml}</td>
          <td class="lbl">${escapeHtml(lbl.printSignMod)}</td><td style="width:28%;height:46px;vertical-align:top;"></td>
        </tr>
      </table>
    `;
    return { html, isAr };
  }

  function renderPrintSheet() {
    const c = state.checklist;
    const waBtn = $("#btnSendReportWa");
    if (waBtn) {
      waBtn.textContent = t(getReportSendConfig(c.restaurant).labelKey);
    }
    syncPrintLockUI();
    const { html, isAr } = buildPrintSheetHtml();
    const sheet = $("#printSheet");
    sheet.setAttribute("dir", isAr ? "rtl" : "ltr");
    sheet.innerHTML = html;
  }

  function buildFullReportMessage() {
    const c = state.checklist;
    const total = c.steps.length;
    const okCount = c.steps.filter((_, i) => state.walk.items[i]?.status === "ok").length;
    const issues = [];
    c.steps.forEach((s, i) => {
      const w = state.walk.items[i];
      if (w?.status === "issue") {
        issues.push(`- #${s.num} ${getStepTitle(s, "en")}: ${w.note || "Not Done"}${s.needsTemp && w.temp ? ` (${w.temp}°C)` : ""}`);
      }
    });
    const checkDt = state.walk.completedAt ? new Date(state.walk.completedAt) : new Date();
    const lines = [
      `📋 L&C Checklist Report`,
      `${c.restaurant} — ${normalizeStationName(c.station)} (${c.shiftType})`,
      `Checked By: ${state.walk.inspector || c.preparedBy || "Staff"}`,
      `Date: ${checkDt.toLocaleDateString("en-GB")} ${checkDt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}`,
      `Result: OK ${okCount}/${total} · Issues: ${issues.length}`,
    ];
    if (issues.length) {
      lines.push("", "Issues / Not Done:", ...issues);
    }
    return lines.join("\n");
  }

  // ==================== SIGNATURE PAD ====================
  function clearSignatureCanvas() {
    const canvas = $("#walkSignatureCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    state.walk.signatureDataUrl = "";
  }

  function restoreSignatureCanvas() {
    const canvas = $("#walkSignatureCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!state.walk.signatureDataUrl) return;
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = state.walk.signatureDataUrl;
  }

  function bindSignaturePad() {
    const canvas = $("#walkSignatureCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let drawing = false;

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) * canvas.width) / rect.width,
        y: ((e.clientY - rect.top) * canvas.height) / rect.height,
      };
    };

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#0f172a";
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });

    const endStroke = () => {
      if (!drawing) return;
      drawing = false;
      state.walk.signatureDataUrl = canvas.toDataURL("image/png");
      persistActive();
    };
    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointercancel", endStroke);
  }

  async function buildServerPrintHtml() {
    // Always generate the dispatched A4 PDF report in English (even if completed on tablet in Arabic)
    const { html: inner } = buildPrintSheetHtml("en");
    if (!window.__cachedReportCss) {
      try {
        window.__cachedReportCss = await (await fetch("./styles.css?v=46")).text();
      } catch (_) {
        window.__cachedReportCss = "";
      }
    }
    return `<!DOCTYPE html><html lang="en" dir="ltr"><head><meta charset="UTF-8" /><title>${escapeHtml(state.checklist.restaurant)} — ${escapeHtml(normalizeStationName(state.checklist.station))}</title><style>${window.__cachedReportCss}\nbody{background:#fff;margin:0;}.print-sheet-wrapper{border:none;box-shadow:none;margin:0;padding:0;max-width:none;}</style></head><body><div class="print-sheet-wrapper" dir="ltr">${inner}</div></body></html>`;
  }

  async function buildStandaloneHtmlBlob() {
    renderPrintSheet();
    const clone = $("#printSheet").cloneNode(true);
    for (const img of Array.from(clone.querySelectorAll("img"))) {
      const src = img.getAttribute("src") || "";
      if (src.startsWith("/assets/") || src.startsWith("assets/") || src.startsWith("./assets/")) {
        try {
          const blob = await (await fetch(src)).blob();
          const dataUri = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.readAsDataURL(blob);
          });
          img.setAttribute("src", dataUri);
        } catch (_) {}
      }
    }
    const cssText = await (await fetch("./styles.css")).text();
    const htmlDoc = `<!DOCTYPE html><html lang="${state.checklist.outputLang === "ar" ? "ar" : "en"}" dir="${state.checklist.outputLang === "ar" ? "rtl" : "ltr"}"><head><meta charset="UTF-8" /><title>${escapeHtml(state.checklist.restaurant)} — ${escapeHtml(state.checklist.station)}</title><style>${cssText}\nbody{background:#fff;}.print-sheet-wrapper{border:none;box-shadow:none;}</style></head><body><div class="print-sheet-wrapper">${clone.innerHTML}</div></body></html>`;
    return new Blob([htmlDoc], { type: "text/html;charset=utf-8" });
  }

  async function downloadStandaloneHtml() {
    const blob = await buildStandaloneHtmlBlob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${state.checklist.restaurant}_${state.checklist.station}_${state.checklist.shiftType}.html`.replace(/[^a-zA-Z0-9_-]+/g, "_");
    a.click();
  }

  // ==================== INIT ====================
  async function init() {
    try {
      const todayPrefix = `${getTodayDateStr()}|`;
      const rawDone = JSON.parse(localStorage.getItem(STORAGE_DONE_TODAY) || "{}") || {};
      const prunedDone = {};
      Object.entries(rawDone).forEach(([k, v]) => {
        if (k.startsWith(todayPrefix) && v && (v.sent === true || v.savedPdf === true) && isValidInspectorName(v.inspector)) {
          prunedDone[k] = v;
        }
      });
      const bohoTerracePurgeFlag = "lc_cleared_boho_terrace_20261129_v2";
      if (!localStorage.getItem(bohoTerracePurgeFlag)) {
        Object.keys(prunedDone).forEach((k) => {
          if (k.startsWith("2026-11-29|BOHO Cafe & Restaurant|") && /terrace/i.test(k)) {
            delete prunedDone[k];
          }
        });
        localStorage.setItem(bohoTerracePurgeFlag, "1");
      }
      state.doneToday = prunedDone;
      localStorage.setItem(STORAGE_DONE_TODAY, JSON.stringify(prunedDone));
    } catch (_) {
      state.doneToday = {};
    }

    bindFormInputs();
    bindSignaturePad();

    try {
      state.hiddenPresets = JSON.parse(localStorage.getItem(STORAGE_HIDDEN_PRESETS) || "[]") || [];
    } catch (_) {
      state.hiddenPresets = [];
    }
    try {
      state.presets = await (await fetch("./presets.json")).json();
    } catch (_) {}

    let localSaved = [];
    try {
      localSaved = JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]");
    } catch (_) {}
    const idbSaved = await idbLoadSavedChecklists();
    const combinedLocalMap = new Map();
    [...localSaved, ...idbSaved].forEach((c) => {
      if (c && Array.isArray(c.steps) && c.steps.length > 0) combinedLocalMap.set(c.id, c);
    });
    const combinedLocal = Array.from(combinedLocalMap.values());

    let serverSaved = [];
    let serverDeleted = {};
    let remoteSyncOk = false;
    try {
      const remoteRes = await fetch(CHECKLISTS_SYNC_URL, {
        headers: { "X-Checklist-Key": REPORT_DISPATCH_KEY },
      });
      if (remoteRes.ok) {
        const remoteData = await remoteRes.json();
        serverSaved = Array.isArray(remoteData.checklists) ? remoteData.checklists : [];
        serverDeleted = remoteData.deletedIds && typeof remoteData.deletedIds === "object" ? remoteData.deletedIds : {};
        remoteSyncOk = true;

        const serverIds = new Set(serverSaved.map((c) => c.id));
        const toUpload = combinedLocal.filter((c) => c.id && !serverIds.has(c.id) && !serverDeleted[c.id]);
        if (toUpload.length > 0) {
          const mergeRes = await fetch(`${CHECKLISTS_SYNC_URL}/sync`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Checklist-Key": REPORT_DISPATCH_KEY,
            },
            body: JSON.stringify({ checklists: toUpload }),
          });
          if (mergeRes.ok) {
            const merged = await mergeRes.json();
            if (Array.isArray(merged.checklists)) serverSaved = merged.checklists;
            if (merged.deletedIds) serverDeleted = merged.deletedIds;
          }
        }
      }
    } catch (_) {}

    let localApiSaved = [];
    try {
      const s = await (await fetch("/api/checklists")).json();
      localApiSaved = s.checklists || [];
    } catch (_) {}

    const savedMap = new Map();
    if (remoteSyncOk) {
      combinedLocal.forEach((c) => {
        if (!serverDeleted[c.id]) savedMap.set(c.id, c);
      });
      localApiSaved.forEach((c) => {
        if (c && Array.isArray(c.steps) && !serverDeleted[c.id]) savedMap.set(c.id, c);
      });
      serverSaved.forEach((c) => {
        if (c && Array.isArray(c.steps)) savedMap.set(c.id, c);
      });
      state.savedChecklists = Array.from(savedMap.values());
      await persistSavedChecklists(state.savedChecklists);
    } else {
      [...combinedLocal, ...localApiSaved].forEach((c) => {
        if (c && Array.isArray(c.steps)) savedMap.set(c.id, c);
      });
      state.savedChecklists = Array.from(savedMap.values());
    }

    const allRests = getAllRestaurants();
    let savedRest = "";
    try {
      const rawRest = localStorage.getItem(STORAGE_LOGGED_REST) || "";
      if (rawRest && allRests.includes(rawRest)) savedRest = rawRest;
    } catch (_) {}

    if (savedRest) {
      state.loggedInRestaurant = savedRest;
      state.walkRestaurant = savedRest;
      state.checklist.restaurant = savedRest;
      state.createPickedRestaurant = true;
      state.walkPickedRestaurant = true;
    } else {
      state.loggedInRestaurant = "";
      state.createPickedRestaurant = false;
      state.walkPickedRestaurant = false;
    }

    let resumePrintReview = false;
    try {
      const active = JSON.parse(localStorage.getItem(STORAGE_ACTIVE) || "null");
      if (active && active.checklist && Array.isArray(active.checklist.steps)) {
        if (!savedRest || active.checklist.restaurant === savedRest) {
          state.checklist = active.checklist;
          state.walk = Object.assign({ inspector: "", completedAt: "", sent: false, savedPdf: false, signatureDataUrl: "", items: {} }, active.walk || {});
          if (savedRest) state.walkRestaurant = savedRest;
          else if (state.checklist.restaurant) state.walkRestaurant = state.checklist.restaurant;
          if (
            active.pendingPrintReview &&
            savedRest &&
            !state.walk.sent &&
            !state.walk.savedPdf &&
            Object.keys(state.walk.items || {}).length > 0 &&
            isValidInspectorName(state.walk.inspector)
          ) {
            resumePrintReview = true;
          }
        }
      }
    } catch (_) {}

    // One-time recovery: restore hidden Saigon/BOHO Terrace presets, prune empty drafts, and fix BOHO/Saigon Terrace stations
    try {
      const recoveryFlag = "lc_recover_saigon_boho_20261201_v2";
      if (!localStorage.getItem(recoveryFlag)) {
        const nextHidden = (state.hiddenPresets || []).filter(
          (id) => !/_saigon$/i.test(id) && !/^terrace_.*_boho$/i.test(id)
        );
        if (nextHidden.length !== (state.hiddenPresets || []).length) {
          state.hiddenPresets = nextHidden;
          localStorage.setItem(STORAGE_HIDDEN_PRESETS, JSON.stringify(state.hiddenPresets));
        }

        const looksLikeBohoTerrace = (c) => {
          if (!c || c.restaurant !== "BOHO Cafe & Restaurant" || c.station !== "Kitchen") return false;
          if (/^terrace_/i.test(String(c.sourcePresetId || ""))) return true;
          const text = (c.steps || []).map((s) => `${s.title || ""} ${s.rule || ""}`).join(" ");
          const hasKitchenWords = /(kitchen|fridge|freezer|chiller|grill|fryer|oven|salamander|bain|prep|sink|hood|cook)/i.test(text);
          const terraceHits = (text.match(/(pergola|patio heater|umbrella|marina|potted plant|bench cushion)/gi) || []).length;
          return !hasKitchenWords && terraceHits >= 2;
        };
        const looksLikeSaigonTerrace = (c) => {
          if (!c || c.restaurant !== "Saigon Restaurant & Bar" || c.station === "Terrace") return false;
          if (c.sourcePresetId === "terrace_closing_checklist_saigon") return true;
          const text = (c.steps || []).map((s) => `${s.title || ""} ${s.rule || ""}`).join(" ");
          return /(pergola|balustrade|lower deck|bench cushions|throw pillows)/i.test(text);
        };

        let savedChanged = false;
        const cleanedSaved = [];
        (state.savedChecklists || []).forEach((c) => {
          if (!c || !Array.isArray(c.steps) || c.steps.length === 0) {
            savedChanged = true;
            return;
          }
          if (looksLikeBohoTerrace(c)) {
            c.station = "Terrace";
            savedChanged = true;
          }
          if (looksLikeSaigonTerrace(c)) {
            c.station = "Terrace";
            if (!c.shiftType) c.shiftType = "Closing";
            savedChanged = true;
          }
          cleanedSaved.push(c);
        });
        if (savedChanged) {
          state.savedChecklists = cleanedSaved;
          await persistSavedChecklists(state.savedChecklists);
        }
        if (looksLikeBohoTerrace(state.checklist)) {
          state.checklist.station = "Terrace";
          persistActive();
        }
        if (looksLikeSaigonTerrace(state.checklist)) {
          state.checklist.station = "Terrace";
          persistActive();
        }
        localStorage.setItem(recoveryFlag, "1");
      }
    } catch (_) {}

    // Always start with an empty Checked By field unless a walk with checked items and valid name is actively resumed
    if (!Object.keys(state.walk.items || {}).length || !isValidInspectorName(state.walk.inspector)) {
      state.walk.inspector = "";
    }

    hydratePresetTranslations(state.checklist);
    syncFormFromChecklist();
    syncCreateStage();

    // Home Hub Cards, Brand Home Link, Login/Logout
    $("#brandHomeLink")?.addEventListener("click", () => {
      if (isPrintReviewLocked()) {
        warnPrintReviewLocked();
        return;
      }
      switchTab(state.loggedInRestaurant ? "home" : "login");
    });
    $("#btnLogout")?.addEventListener("click", logoutRestaurant);
    $("#btnClosePin")?.addEventListener("click", closePinModal);
    $("#btnCancelPin2")?.addEventListener("click", closePinModal);
    $("#pinModal")?.addEventListener("click", (e) => {
      if (e.target === $("#pinModal")) closePinModal();
    });
    $("#pinForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      submitPinModal();
    });
    const goPrintBackToStations = () => {
      if (isPrintReviewLocked()) {
        warnPrintReviewLocked();
        return;
      }
      state.walkPickedRestaurant = true;
      state.walkPickedStation = false;
      switchTab("walk");
    };
    window.addEventListener("beforeunload", (e) => {
      if (isPrintReviewLocked()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
    $("#btnPrintBackToStations")?.addEventListener("click", goPrintBackToStations);
    $("#btnPrintBackBottom")?.addEventListener("click", goPrintBackToStations);
    $("#homeCardCreate")?.addEventListener("click", () => {
      state.createStage = "add";
      state.createMode = null;
      state.createPickedRestaurant = Boolean(state.loggedInRestaurant);
      if (state.loggedInRestaurant) state.checklist.restaurant = state.loggedInRestaurant;
      switchTab("create");
    });
    $("#homeCardWalk")?.addEventListener("click", () => {
      state.walkPickedRestaurant = Boolean(state.loggedInRestaurant);
      state.walkPickedStation = false;
      if (state.loggedInRestaurant) state.walkRestaurant = state.loggedInRestaurant;
      switchTab("walk");
    });

    $("#btnCreateChangeRest")?.addEventListener("click", () => {
      state.createPickedRestaurant = false;
      state.createMode = null;
      syncCreateStage();
    });
    $("#btnWalkChangeRest")?.addEventListener("click", () => {
      state.walkPickedRestaurant = false;
      state.walkPickedStation = false;
      renderWalkCards();
    });
    $("#btnWalkBackToStations")?.addEventListener("click", () => {
      state.walkPickedStation = false;
      renderWalkCards();
    });

    // Language toggle
    $$(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lang = btn.dataset.lang === "ar" ? "ar" : "en";
        localStorage.setItem(STORAGE_LANG, state.lang);
        applyLang();
      });
    });

    // Step 1 Mode selection: Create new checklist vs Open existing for selected restaurant
    $("#btnModeCreate").addEventListener("click", () => {
      resetChecklistForCreate();
    });

    $("#btnModeExisting").addEventListener("click", () => {
      state.createMode = "existing";
      syncCreateStage();
    });

    // Tablet Walk Restaurant & Station selectors
    $("#walkRestaurantSelect").addEventListener("change", () => {
      state.walkRestaurant = $("#walkRestaurantSelect").value;
      renderWalkCards();
    });

    $("#walkStationSelect").addEventListener("change", () => {
      loadWalkStationByKey($("#walkStationSelect").value, true);
    });

    // Dropzone & Photo picker
    const dz = $("#dropzone");
    const fi = $("#fileInput");
    $("#btnPickPhotos").addEventListener("click", (e) => {
      e.stopPropagation();
      fi.click();
    });
    dz.addEventListener("click", () => fi.click());
    fi.addEventListener("change", () => {
      handleQueuedFiles(fi.files);
      fi.value = "";
    });
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      handleQueuedFiles(e.dataTransfer.files);
    });
    $("#btnClearQueue").addEventListener("click", () => {
      state.queuePhotos = [];
      renderQueue();
    });
    $("#rawInstructions").addEventListener("input", renderQueue);

    $("#btnTabCreatePhotos")?.addEventListener("click", () => setStep2Mode("photos"));
    $("#btnTabCreateBulk")?.addEventListener("click", () => setStep2Mode("bulk"));
    $("#bulkListInput")?.addEventListener("input", renderBulkPreview);
    $("#btnBuildFromBulk")?.addEventListener("click", buildDraftFromBulkText);
    $("#btnLoadBulkExample")?.addEventListener("click", () => {
      $("#bulkListInput").value = t("phBulkList");
      renderBulkPreview();
    });
    const bfi = $("#bulkFileInput");
    $("#btnLoadBulkFile")?.addEventListener("click", () => bfi?.click());
    bfi?.addEventListener("change", () => {
      const f = bfi.files && bfi.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        $("#bulkListInput").value = String(reader.result || "");
        renderBulkPreview();
        bfi.value = "";
      };
      reader.readAsText(f);
    });

    $("#btnCreateDraft").addEventListener("click", createDraftFromInputs);
    $("#btnBackToAdd").addEventListener("click", () => {
      state.createStage = "add";
      if (!state.createMode) state.createMode = "existing";
      syncCreateStage();
      renderQueue();
    });
    $("#btnAddEmptyRow").addEventListener("click", () => {
      state.checklist.steps.push({
        num: "00",
        title: "",
        rule: "",
        photoUrl: "",
        needsTemp: false,
      });
      renumberSteps();
      persistActive();
      renderDraftList();
    });

    $("#btnDeleteChecklist")?.addEventListener("click", () => {
      deleteChecklistRecord({
        savedId: state.savedChecklists.some((c) => c.id === state.checklist.id) ? state.checklist.id : "",
        presetId: state.checklist.sourcePresetId || "",
      });
    });
    $("#btnSaveDraft").addEventListener("click", () => saveChecklistWithStatus("draft"));
    $("#btnMarkReady").addEventListener("click", async () => {
      await saveChecklistWithStatus("ready");
      state.walkRestaurant = state.loggedInRestaurant || state.checklist.restaurant;
      state.walkPickedRestaurant = true;
      state.walkPickedStation = true;
      state.walkStepIdx = 0;
      state.walk.inspector = "";
      state.walk.completedAt = "";
      state.walk.sent = false;
      state.walk.savedPdf = false;
      state.walk.items = {};
      state.walk.signatureDataUrl = "";
      if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
      clearSignatureCanvas();
      persistActive();
      switchTab("walk");
    });

    // Walk events (Checked By inside sign-off card, signature, bottom Finish & Review -> Print/Send view)
    const syncInspectorName = (val) => {
      state.walk.inspector = val;
      if ($("#walkInspectorBottom") && $("#walkInspectorBottom").value !== val) $("#walkInspectorBottom").value = val;
      persistActive();
    };
    $("#walkInspectorBottom")?.addEventListener("input", () => syncInspectorName($("#walkInspectorBottom").value));
    $("#btnClearSig").addEventListener("click", () => {
      clearSignatureCanvas();
      persistActive();
    });
    $("#btnResetWalk").addEventListener("click", () => {
      state.walk.inspector = "";
      state.walk.completedAt = "";
      state.walk.sent = false;
      state.walk.savedPdf = false;
      state.walk.items = {};
      state.walkStepIdx = 0;
      if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
      clearSignatureCanvas();
      persistActive();
      renderWalkCards();
    });

    function finishAndReturnHome() {
      $("#afterSaveModal")?.classList.add("hidden");
      state.walkPickedStation = false;
      state.walkStepIdx = 0;
      state.walk = { inspector: "", completedAt: "", sent: false, savedPdf: false, signatureDataUrl: "", items: {} };
      if ($("#walkInspectorBottom")) $("#walkInspectorBottom").value = "";
      clearSignatureCanvas();
      persistActive();
      switchTab("home");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    async function dispatchReportToControl(btn, restoreLabelKey) {
      const inspectorName = (state.walk.inspector || "").trim();
      if (!inspectorName) {
        showToast(t("msgNeedSignatureOrName"), true);
        $("#walkInspectorBottom")?.focus();
        return false;
      }
      if (!isValidInspectorName(inspectorName)) {
        showToast(t("msgInvalidInspectorName"), true);
        $("#walkInspectorBottom")?.focus();
        return false;
      }
      if (!state.walk.completedAt) state.walk.completedAt = new Date().toISOString();
      const cfg = getReportSendConfig(state.checklist.restaurant);
      if (btn) {
        btn.disabled = true;
        btn.textContent = t("btnSendingReport");
      }
      try {
        const reportHtml = await buildServerPrintHtml();
        const c = state.checklist;
        const filenameBase = `${c.restaurant}_${c.station}_${c.shiftType}_${getTodayDateStr()}`;
        let okCount = 0;
        let issueCount = 0;
        const issues = [];
        (c.steps || []).forEach((s, idx) => {
          const w = state.walk.items?.[idx];
          if (w?.status === "ok") okCount += 1;
          else if (w?.status === "issue") {
            issueCount += 1;
            issues.push({
              num: s.num || String(idx + 1).padStart(2, "0"),
              title: s.title || "",
              note: (w.note || "").trim(),
              temp: s.needsTemp && w.temp ? String(w.temp) : "",
            });
          }
        });
        const res = await fetch(REPORT_DISPATCH_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Checklist-Key": REPORT_DISPATCH_KEY,
          },
          body: JSON.stringify({
            restaurant: c.restaurant,
            station: c.station,
            shiftType: c.shiftType,
            inspector: inspectorName,
            completedAt: state.walk.completedAt,
            okCount,
            issueCount,
            totalSteps: (c.steps || []).length,
            issues,
            summaryText: buildFullReportMessage(),
            reportHtml,
            filenameBase,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        state.walk.sent = true;
        markChecklistDoneToday(state.checklist, inspectorName, { sent: true, savedPdf: state.walk.savedPdf });
        showToast(t(cfg.toastKey));
        finishAndReturnHome();
        return true;
      } catch (_) {
        showToast(t("msgSendFailed"), true);
        return false;
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = t(restoreLabelKey || cfg.labelKey);
        }
      }
    }

    async function saveChecklistPdfToDevice() {
      const btn = $("#btnSavePdf");
      const inspectorName = (state.walk.inspector || "").trim();
      if (!inspectorName) {
        showToast(t("msgNeedSignatureOrName"), true);
        return false;
      }
      if (!isValidInspectorName(inspectorName)) {
        showToast(t("msgInvalidInspectorName"), true);
        return false;
      }
      if (!state.walk.completedAt) state.walk.completedAt = new Date().toISOString();
      if (btn) {
        btn.disabled = true;
        btn.textContent = t("btnSavingPdf");
      }
      try {
        const reportHtml = await buildServerPrintHtml();
        const c = state.checklist;
        const filenameBase = `${c.restaurant}_${c.station}_${c.shiftType}_${getTodayDateStr()}`;
        const safeName = filenameBase.replace(/[^a-zA-Z0-9_-]+/g, "_") + ".pdf";
        const res = await fetch(REPORT_PDF_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Checklist-Key": REPORT_DISPATCH_KEY,
          },
          body: JSON.stringify({
            restaurant: c.restaurant,
            station: c.station,
            shiftType: c.shiftType,
            reportHtml,
            filenameBase,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob || blob.size < 500) throw new Error("empty_pdf");
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
        state.walk.savedPdf = true;
        markChecklistDoneToday(state.checklist, inspectorName, { sent: state.walk.sent, savedPdf: true });
        persistActive();
        syncPrintLockUI();
        showToast(t("msgPdfSaved"));
        $("#afterSaveModal")?.classList.remove("hidden");
        return true;
      } catch (_) {
        showToast(t("msgSendFailed"), true);
        return false;
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = t("btnSavePdf");
        }
      }
    }

    $("#btnSaveWalk").addEventListener("click", async () => {
      const inspectorName = (state.walk.inspector || "").trim();
      if (!inspectorName) {
        showToast(t("msgNeedSignatureOrName"), true);
        $("#walkInspectorBottom").focus();
        return;
      }
      if (!isValidInspectorName(inspectorName)) {
        showToast(t("msgInvalidInspectorName"), true);
        $("#walkInspectorBottom").focus();
        return;
      }
      state.walk.completedAt = new Date().toISOString();
      state.walk.sent = false;
      state.walk.savedPdf = false;
      try {
        await fetch("/api/inspections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: "audit_" + Date.now().toString(36),
            restaurant: state.checklist.restaurant,
            station: state.checklist.station,
            shiftType: state.checklist.shiftType,
            inspector: inspectorName,
            signatureDataUrl: state.walk.signatureDataUrl || "",
            walk: state.walk,
          }),
        });
      } catch (_) {}
      switchTab("print");
      persistActive();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Save PDF & Send Completed Report
    $("#btnSavePdf")?.addEventListener("click", saveChecklistPdfToDevice);
    $("#btnAfterSaveReturn")?.addEventListener("click", finishAndReturnHome);
    $("#btnAfterSaveSend")?.addEventListener("click", async () => {
      await dispatchReportToControl($("#btnAfterSaveSend"), "btnSendReportWa");
    });

    $("#btnSendReportWa").addEventListener("click", async () => {
      await dispatchReportToControl($("#btnSendReportWa"), "btnSendReportWa");
    });

    $("#btnShareReport")?.addEventListener("click", async () => {
      const text = buildFullReportMessage();
      try {
        const blob = await buildStandaloneHtmlBlob();
        const fileName = `${state.checklist.restaurant}_${state.checklist.station}_report.html`.replace(/[^a-zA-Z0-9_-]+/g, "_");
        const file = new File([blob], fileName, { type: "text/html" });
        if (navigator.share) {
          const payload = { title: `L&C Checklist — ${state.checklist.restaurant}`, text };
          if (navigator.canShare && navigator.canShare({ files: [file] })) payload.files = [file];
          await navigator.share(payload);
          showToast(t("msgReportSent"));
          return;
        }
        await navigator.clipboard.writeText(text);
        showToast("Report summary copied! Use Download HTML or Print PDF to attach file.");
      } catch (e) {
        if (e.name !== "AbortError") showToast(e.message, true);
      }
    });

    // PWA Install
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      $("#btnInstallPwa").classList.remove("hidden");
    });
    $("#btnInstallPwa").addEventListener("click", async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $("#btnInstallPwa").classList.add("hidden");
    });
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    state.activeTab = resumePrintReview ? "print" : (state.loggedInRestaurant ? "home" : "login");
    applyLang();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
