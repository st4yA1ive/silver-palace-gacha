(() => {
  "use strict";

  const CRYSTALS_PER_PULL = 160;
  const MAJOR_POOLS = ["2001", "3001", "1001"];
  const ALL_POOLS = ["2001", "3001", "1001", "1002", "4001"];
  const LOCAL_ASSET_EXTS = [".avif", ".webp", ".png", ".jpg", ".jpeg"];
  const DEFAULT_POOL_CHAR_ID = { "2001": "1501", "1001": "1502", "4001": "1505" };
  const DEFAULT_POOL_MOTIVE_ID = { "3001": "12053001", "1002": "12052001" };

  const POOL_META = {
    "2001": { name: "限时剧目", badge: "限定角色", kind: "character", hard: 100, hasUp: true },
    "3001": { name: "限时独白", badge: "限定动机", kind: "motive", hard: 80, hasUp: true },
    "1001": { name: "固定剧目", badge: "常驻角色", kind: "character", hard: 80, hasUp: false },
    "1002": { name: "固定独白", badge: "常驻动机", kind: "motive", hard: 80, hasUp: false },
    "4001": { name: "首演剧目", badge: "新手 50 抽", kind: "character", hard: 50, hasUp: false },
  };

  const PERIOD_SCHEDULE = [
    { from: "2026-12-14 00:00:00", label: "12/14", current: true,
      "2001": { title: "蝼蚁的复仇", up: "灰姑娘" },
      "3001": { title: "她心、炉芯", up: "石中流火之谜" } },
    { from: "2027-01-04 12:00:00", label: "01/04", current: false,
      "2001": { title: "血色圣像枝头的玫瑰", up: "红蔷薇" },
      "3001": { title: "蔷薇战争", up: "血洗礼之谜" } },
    { from: "2027-01-25 06:00:00", label: "01/25", current: false,
      "2001": { title: "暮色晨星", up: "绊生" },
      "3001": { title: "无愿无回", up: "待定" } },
  ];

  /* 角色编号与美术资源映射，三层美术严格分离：
     1. 卡池立绘（场景超大立绘）：character_portrait/T_CharacterPortrait_<ID>.png -> 「破幕」角色卡池头图
     2. 普通立绘（透明全身立绘）：character_transparent/T_TransparentIllustration_<ID>.png -> Hero 右侧透明立绘
     3. 角色专属头像：character_bust/T_Character_Bust_<ID>.png -> 全站方形银百合头像框 */
  const CHAR_ID_BY_KEY = {
    cinderella: "1501", ashley: "1501", ashly: "1501",
    kuladi: "1502", gratia: "1502",
    leikesi: "1503", rex: "1503",
    hongqiangwei: "1504", rose: "1504", redrose: "1504",
    xinxia: "1505", xinxiaershi: "1505", cynthia: "1505",
    moge: "1507", morgane: "1507",
    tingsili: "1509", tinsley: "1509",
    wuning: "1001", haiji: "1002", fasuo: "1003", afu: "1004",
    gelin: "1005", laolun: "1006", erge: "1007", bianqin: "1008",
    gedeng: "1009", lanshe: "1010", kaodilai: "1011",
    suoshan: "1013", feisi: "1014", guke: "1016",
  };

  const CHAR_NAME_RULES = [
    [/灰姑娘|厄什栗|Cinderella|Ashley/i, "1501"],
    [/库拉蒂|Gratia/i, "1502"],
    [/雷可司|Rex/i, "1503"],
    [/红蔷薇|Red\s*Rose/i, "1504"],
    [/馨西亚|Cynthia/i, "1505"],
    [/摩戈|Morgane/i, "1507"],
    [/绊生|Bunsen/i, "1508"],
    [/汀思黎|Tinsley/i, "1509"],
    [/雾宁|Munin|侦探|Detective/i, "1001"],
    [/海基|Hugin/i, "1002"],
    [/法索/i, "1003"],
    [/阿芙|Alf/i, "1004"],
    [/格林/i, "1005"],
    [/劳伦/i, "1006"],
    [/尔阁/i, "1007"],
    [/边沁/i, "1008"],
    [/咯噔/i, "1009"],
    [/蓝舌/i, "1010"],
    [/考狄莱/i, "1011"],
    [/梭闪/i, "1013"],
    [/菲斯/i, "1014"],
    [/古科/i, "1016"],
  ];

  /* 动机名称兜底编号映射（当 item_key 缺失或旧数据时按动机名精准命中本地 2560x1280 原画） */
  const MOTIVE_FALLBACK_IDS = {
    "石中流火之谜": "12053001",
    "血洗礼之谜": "12055001",
    "灰姑娘之谜": "12052002",
    "镜中你我之谜": "12051001",
    "秩序与罚之谜": "12051002",
    "小飞侠之谜": "12051003",
    "骑士精神之谜": "12052001",
    "小红帽之谜": "12053002",
    "隐秘齿轮之谜": "12053003",
    "小美人鱼之谜": "12054001",
    "爱与死之谜": "12055002",
    "白雪公主之谜": "12055003",
    "午间梦之谜": "12056001",
    "睡美人之谜": "12056002",
    "焚尽灰姑娘之谜": "12044008",
    "焚尽灰姑娘": "12044008",
    "思维宫殿之谜": "12045005",
    "思维宫殿": "12045005",
  };

  /* 已确认的「限定角色 ↔ 专属动机」成对映射（来源：官方当期档期卡池） */
  const SIGNATURE_PAIRS = [
    { charId: "1501", motiveId: "12053001" }, // 灰姑娘 ↔ 石中流火之谜
    { charId: "1504", motiveId: "12055001" }, // 红蔷薇 ↔ 血洗礼之谜
  ];

  /* 外置 catalog.json 可热更的立绘/原画构图坐标微调表（纯 data-* 属性 + CSS attr()，严格满足零 inline style CSP） */
  const ART_ADJUST_KEYS = ["px", "py", "ox", "oy", "tx", "ty", "scale"];
  const ART_ADJUST = {};

  function getArtAdjust(slot, assetId) {
    const bucket = ART_ADJUST[slot];
    if (!bucket || typeof bucket !== "object") return null;
    const base = bucket["*"];
    const idKey = String(assetId || "").trim();
    const specific = idKey ? bucket[idKey] : null;
    if (!base && !specific) return null;
    return { ...(base || {}), ...(specific || {}) };
  }

  function applyArtAdjust(imgEl, slot, assetId) {
    if (!imgEl) return;
    const adj = getArtAdjust(slot, assetId);
    for (const key of ART_ADJUST_KEYS) {
      const val = adj?.[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        imgEl.dataset[key] = String(val);
      } else {
        delete imgEl.dataset[key];
      }
    }
  }

  const state = {
    accounts: [],
    activeId: null,
    view: null,
    accountReqId: 0,
    shareMode: "revelation",
    shareRevArtMode: "follow",
    shareMotiveLiveSides: {},
    shareStdLayout: "card",
    shareTheme: "noir",
    shareHideUid: true,
    hideUid: false,
    shareHideBeginner: false,
    shareRenderSeq: 0,
    poolSlide: 0,
    calSlide: 0,
    heroChar: null,
    heroPoolId: null,
    heroArtMode: "normal",
    heroActiveLayer: null,
    heroCleanupTimer: 0,
    heroReqId: 0,
    syncBusy: false,
    newRegion: "cn",
    importFile: null,
    updatePackFile: null,
    catalogUpdatedAt: "",
    dropdownOpen: false,
    dropdownFocusIdx: -1,
    backupBusy: false,
    backupReqId: 0,
    assets: { available: false, categories: {} },
    pulls: { page: 1, pageSize: 30, pool: "", rarity: "", isUp: "", search: "", scope: null },
    allPulls: [],
  };

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function applyRemoteCatalog(cat) {
    if (!cat || typeof cat !== "object") return;
    if (cat.updated_at) state.catalogUpdatedAt = String(cat.updated_at);
    if (Array.isArray(cat.periods) && cat.periods.length) {
      const nextPeriods = [];
      for (const entry of cat.periods) {
        if (!entry || !entry.from) continue;
        const banners = entry.banners || {};
        const hasBanners = Object.keys(banners).length > 0;
        const item = {
          from: String(entry.from),
          label: String(entry.label || String(entry.from).slice(5, 10).replace("-", "/")),
          current: false,
          boundaryOnly: !hasBanners,
        };
        for (const [pid, pair] of Object.entries(banners)) {
          if (Array.isArray(pair) && pair.length >= 2) {
            item[pid] = { title: String(pair[0] || ""), up: pair[1] ? String(pair[1]) : "待定" };
          }
        }
        nextPeriods.push(item);
      }
      if (nextPeriods.length) {
        PERIOD_SCHEDULE.splice(0, PERIOD_SCHEDULE.length, ...nextPeriods);
      }
    }
    if (Array.isArray(cat.roles)) {
      const existingIds = new Set(CHAR_NAME_RULES.map((r) => r[1]));
      for (const role of cat.roles) {
        const cid = String(role?.id || "").trim();
        if (!cid || existingIds.has(cid)) continue;
        const terms = [role.cn, role.en, ...(role.aliases || [])].filter(Boolean).map(escapeRegExp);
        if (terms.length) {
          CHAR_NAME_RULES.push([new RegExp(terms.join("|"), "i"), cid]);
          existingIds.add(cid);
        }
      }
    }
    if (Array.isArray(cat.motives)) {
      for (const m of cat.motives) {
        const mid = String(m?.id || "").trim();
        const cn = String(m?.cn || "").trim();
        if (mid && cn) {
          MOTIVE_FALLBACK_IDS[cn] = mid;
          if (cn.endsWith("之谜")) MOTIVE_FALLBACK_IDS[cn.slice(0, -2)] = mid;
        }
      }
    }
    if (Array.isArray(cat.signature_pairs)) {
      const seen = new Set(SIGNATURE_PAIRS.map((p) => `${p.charId}:${p.motiveId}`));
      for (const pair of cat.signature_pairs) {
        const cid = String(pair?.charId || "").trim();
        const mid = String(pair?.motiveId || "").trim();
        if (cid && mid && !seen.has(`${cid}:${mid}`)) {
          SIGNATURE_PAIRS.push({ charId: cid, motiveId: mid });
          seen.add(`${cid}:${mid}`);
        }
      }
    }
    if (cat.art_adjust && typeof cat.art_adjust === "object") {
      for (const key of Object.keys(ART_ADJUST)) delete ART_ADJUST[key];
      for (const [slot, mapping] of Object.entries(cat.art_adjust)) {
        if (!mapping || typeof mapping !== "object") continue;
        const cleanBucket = {};
        for (const [aid, adj] of Object.entries(mapping)) {
          if (!adj || typeof adj !== "object") continue;
          const cleanAdj = {};
          for (const k of ART_ADJUST_KEYS) {
            const raw = adj[k];
            if (raw === undefined || raw === null || raw === "" || typeof raw === "boolean") continue;
            const num = Number(raw);
            if (Number.isFinite(num)) cleanAdj[k] = num;
          }
          if (Object.keys(cleanAdj).length) cleanBucket[String(aid)] = cleanAdj;
        }
        if (Object.keys(cleanBucket).length) ART_ADJUST[slot] = cleanBucket;
      }
    }
  }

  async function refreshCatalog() {
    try {
      const cat = await api("/api/catalog");
      applyRemoteCatalog(cat);
    } catch {
      // 保留内置默认目录
    }
  }

  async function refreshUpdatePanel() {
    const metaEl = $("updateMetaText");
    if (!metaEl) return;
    try {
      const cfg = await api("/api/updates/config");
      const originsBox = $("updateOriginsInput");
      if (originsBox && document.activeElement !== originsBox) {
        originsBox.value = (cfg.origins || []).join("\n");
      }
      const rawVer = cfg.updated_at || state.catalogUpdatedAt || "";
      const ver = rawVer ? String(rawVer).slice(0, 10) : "当前内置";
      metaEl.textContent = `当前版本：${ver}`;
    } catch {
      metaEl.textContent = "当前版本：—";
    }
  }

  function updatePackFileUI(file) {
    state.updatePackFile = file || null;
    const label = $("updatePackFileName");
    const zone = $("updatePackDropZone");
    if (!label || !zone) return;
    if (state.updatePackFile) {
      label.textContent = state.updatePackFile.name;
      zone.classList.add("has-file");
    } else {
      label.textContent = "选择或拖入本地更新包";
      zone.classList.remove("has-file");
    }
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function parseOriginLines() {
    const raw = $("updateOriginsInput")?.value || "";
    return raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function showToast(msg) {
    const elNode = $("toast");
    elNode.textContent = msg;
    elNode.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => elNode.classList.remove("show"), 3200);
  }

  async function api(path, opts = {}) {
    const init = { method: opts.method || "GET", headers: {} };
    if (opts.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function findLocalAsset(category, basePath) {
    const list = state.assets?.categories?.[category];
    if (!Array.isArray(list)) return null;
    for (const ext of LOCAL_ASSET_EXTS) {
      const candidate = `${basePath}${ext}`;
      if (list.includes(candidate)) {
        return `/api/local-assets/${category}/${candidate}`;
      }
    }
    return null;
  }

  function preloadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(false);
      const probe = new Image();
      probe.onload = () => resolve(true);
      probe.onerror = () => resolve(false);
      probe.src = src;
    });
  }

  function isMotiveItem(item, poolId) {
    const t = String(item?.item_type || "");
    if (t === "动机" || t === "武器" || t.toLowerCase() === "motive") return true;
    if (t === "角色" || t.toLowerCase() === "character") return false;
    if (item?.item_key && /^\d{8}$/.test(String(item.item_key))) return true;
    return POOL_META[poolId]?.kind === "motive";
  }

  function resolveCharId(item) {
    const key = String(item?.item_key || "").trim();
    if (/^\d{4,5}$/.test(key)) return key;
    const byKey = CHAR_ID_BY_KEY[key.toLowerCase()];
    if (byKey) return byKey;
    const nm = String(item?.item_name || "").trim();
    for (const [re, cid] of CHAR_NAME_RULES) {
      if (re.test(nm)) return cid;
    }
    return "";
  }

  /* 普通立绘（纯人物透明全身立绘）：兼容 .webp 与 .png，无本地图时返回 null 优雅隐藏 */
  function resolveCharNormalIllustration(item) {
    const cid = resolveCharId(item) || "1501";
    return (
      findLocalAsset("character_transparent", `T_TransparentIllustration_${cid}`) ||
      findLocalAsset("character_transparent", "T_TransparentIllustration_1501") ||
      findLocalAsset("character_illustration", "T_GachaResultCharacter_illustration_Ashly") ||
      null
    );
  }

  /* 单角色卡池大立绘（含场景的超大立绘）：用于 Hero 花朵切换与角色卡池头图 */
  function resolveCharPortraitIllustration(item, fallbackCid = "1501") {
    const cid = resolveCharId(item) || fallbackCid;
    return (
      findLocalAsset("character_portrait", `T_CharacterPortrait_${cid}`) ||
      findLocalAsset("character_portrait", `T_CharacterPortrait_${fallbackCid}`) ||
      findLocalAsset("character_portrait", "T_CharacterPortrait_1501") ||
      null
    );
  }

  /* 卡池立绘（含场景的超大立绘）：用于「破幕」角色卡池头图与档期日历常驻/首演头图 */
  function resolveCharGachaPortraitInfo(poolId, pool) {
    const fives = pool?.five_stars || [];
    const featured = poolId === "2001"
      ? ([...fives].reverse().find((e) => e.is_up) || fives[fives.length - 1])
      : fives[fives.length - 1];
    const fallbackCid = DEFAULT_POOL_CHAR_ID[poolId] || "1501";
    const resolvedCid = resolveCharId(featured) || fallbackCid;
    const directSrc = findLocalAsset("character_portrait", `T_CharacterPortrait_${resolvedCid}`);
    if (directSrc) return { src: directSrc, id: resolvedCid };
    const fallbackSrc = findLocalAsset("character_portrait", `T_CharacterPortrait_${fallbackCid}`);
    if (fallbackSrc) return { src: fallbackSrc, id: fallbackCid };
    const defaultSrc =
      findLocalAsset("character_portrait", "T_CharacterPortrait_1501") ||
      resolveCharNormalIllustration(featured);
    return { src: defaultSrc, id: defaultSrc ? "1501" : "" };
  }

  /* 角色专属高清头像：兼容 .webp 与 .png，用于全站统一九宫格方形银百合头像框 */
  function resolveCharBust(item) {
    const cid = resolveCharId(item);
    if (!cid) return null;
    return (
      findLocalAsset("character_bust", `T_Character_Bust_${cid}`) ||
      findLocalAsset("character_head", `icon_character_head_${cid}`) ||
      null
    );
  }

  function resolveMotiveId(item) {
    const key = String(item?.item_key || "").trim();
    if (/^\d{8}$/.test(key)) return key;
    return MOTIVE_FALLBACK_IDS[String(item?.item_name || "").trim()] || "";
  }

  function resolveMotivePair(item, fallbackMid = "12053001") {
    const mid = resolveMotiveId(item);
    const candidates = [mid, fallbackMid, "12053001"].filter(Boolean);
    for (const id of candidates) {
      const frontSrc =
        findLocalAsset("motive_artwork", `full_artwork_2560x1280/T_Icon_CharacterWeapon_BG_${id}`) ||
        findLocalAsset("motive_artwork", `T_Icon_CharacterWeapon_BG_${id}`);
      if (frontSrc) {
        const backSrc =
          findLocalAsset("motive_artwork", `full_artwork_2560x1280/T_Icon_CharacterWeapon_BG_${id}_Back`) ||
          findLocalAsset("motive_artwork", `T_Icon_CharacterWeapon_BG_${id}_Back`) ||
          null;
        return { frontSrc, backSrc, id };
      }
    }
    return { frontSrc: null, backSrc: null, id: "" };
  }

  function resolveMotiveArtwork(item, fallbackMid = "12053001") {
    return resolveMotivePair(item, fallbackMid).frontSrc;
  }

  function resolveMotiveBackArtwork(item, fallbackMid = "") {
    const mid = resolveMotiveId(item) || fallbackMid;
    if (!mid) return null;
    return (
      findLocalAsset("motive_artwork", `full_artwork_2560x1280/T_Icon_CharacterWeapon_BG_${mid}_Back`) ||
      findLocalAsset("motive_artwork", `T_Icon_CharacterWeapon_BG_${mid}_Back`) ||
      null
    );
  }

  /* 官网原生方形银百合头像框组件（角色与动机严格分离，彻底告别圆形框） */
  function makeSquareAvatar(item, poolId, size = "md", badgeText = "") {
    const wrap = el("div", `sq-avatar sz-${size}`);
    const motive = isMotiveItem(item, poolId);

    if (!motive) {
      const bustSrc = resolveCharBust(item);
      const win = el("div", "sq-avatar-window");
      if (bustSrc) {
        const img = el("img", "crop-bust");
        img.src = bustSrc;
        img.alt = item?.item_name || "";
        applyArtAdjust(img, "avatar_char", resolveCharId(item));
        win.appendChild(img);
      } else {
        win.appendChild(el("span", "sq-avatar-fallback", String(item?.item_name || "?").slice(0, 1)));
      }
      wrap.appendChild(win);
    } else {
      // 动机：使用本地动机原画 + 银百合方形边框叠加，与角色头像分离
      const win = el("div", "sq-avatar-window");
      const mPair = resolveMotivePair(item);
      if (mPair.frontSrc) {
        const img = el("img", "crop-motive");
        img.src = mPair.frontSrc;
        img.alt = item?.item_name || "";
        applyArtAdjust(img, "avatar_motive", mPair.id);
        win.appendChild(img);
      } else {
        win.appendChild(el("span", "sq-avatar-fallback", String(item?.item_name || "动").slice(0, 1)));
      }
      wrap.appendChild(win);
    }

    wrap.classList.add("frame-avatar-9slice");
    if (badgeText) wrap.appendChild(el("span", "sq-count-badge", badgeText));
    return wrap;
  }

  /* Hero 右侧双缓冲交叉淡入淡出（参照 mock_platform WorkspaceBackdropStage / DepthBackdrop：
     入场图先在后台预定位加载完再显现，仅做透明度交叉与中心微缩放，零漂移且支持中途可逆） */
  function heroLayerEls() {
    return { A: $("heroLayerA"), B: $("heroLayerB") };
  }

  function setHeroLayerState(layer, stateClass) {
    if (!layer) return;
    layer.classList.remove("is-idle", "is-entering", "is-instant", "is-active", "is-retiring");
    if (stateClass === "is-idle" || stateClass === "is-instant") {
      layer.classList.remove("is-cross-kind");
    }
    layer.classList.add(stateClass);
  }

  async function setHeroIllustration(charItem, mode = state.heroArtMode, { animate = true, poolId = null } = {}) {
    const targetItem = charItem || state.heroChar || { item_key: "1501" };
    const effectivePoolId = charItem ? poolId : (poolId ?? state.heroPoolId);
    const isMotive = isMotiveItem(targetItem, effectivePoolId);
    const nextMode = mode === "portrait" ? "portrait" : "normal";
    state.heroChar = targetItem;
    state.heroPoolId = effectivePoolId;
    state.heroArtMode = nextMode;

    const normalSrc = isMotive
      ? resolveMotiveArtwork(targetItem, "")
      : resolveCharNormalIllustration(targetItem);
    const portraitSrc = isMotive
      ? resolveMotiveBackArtwork(targetItem)
      : resolveCharPortraitIllustration(targetItem, resolveCharId(targetItem) || "1501");
    const effectiveMode = nextMode === "portrait" && portraitSrc ? "portrait" : (normalSrc ? "normal" : (portraitSrc ? "portrait" : "normal"));
    state.heroArtMode = effectiveMode;
    const targetSrc = effectiveMode === "portrait" ? portraitSrc : normalSrc;

    const toggleBtn = $("heroArtToggle");
    const canSwitch = Boolean(normalSrc && portraitSrc && normalSrc !== portraitSrc);
    const isPortrait = effectiveMode === "portrait";
    const layerModeKey = isMotive ? (isPortrait ? "motive-back" : "motive-front") : effectiveMode;
    const heroSlot = isMotive ? "hero_motive" : (isPortrait ? "hero_portrait" : "hero_normal");
    const heroAssetId = isMotive ? (resolveMotiveId(targetItem) || "") : (resolveCharId(targetItem) || "1501");
    toggleBtn.classList.toggle("hidden", !canSwitch);
    toggleBtn.classList.toggle("is-portrait", isPortrait);
    toggleBtn.setAttribute("aria-pressed", String(isPortrait));
    const tipText = isMotive
      ? (isPortrait ? "当前：动机绽放反面（点击切回正面原画）" : "当前：动机正面原画（点击切换绽放反面）")
      : (isPortrait ? "当前：卡池立绘（点击切换普通立绘）" : "当前：普通立绘（点击切换卡池立绘）");
    toggleBtn.title = tipText;
    toggleBtn.setAttribute("aria-label", tipText);

    const layers = heroLayerEls();
    if (!layers.A || !layers.B) return;

    const clearLayers = () => {
      clearTimeout(state.heroCleanupTimer);
      state.heroActiveLayer = null;
      for (const node of [layers.A, layers.B]) {
        setHeroLayerState(node, "is-idle");
        node.dataset.src = "";
        node.dataset.mode = "";
        const im = node.querySelector("img");
        if (im) {
          im.removeAttribute("src");
          applyArtAdjust(im, "", "");
        }
      }
    };

    if (!targetSrc) {
      state.heroReqId += 1;
      clearLayers();
      return;
    }

    const activeKey = state.heroActiveLayer;
    const activeLayer = activeKey ? layers[activeKey] : null;
    if (activeLayer && activeLayer.dataset.src === targetSrc && activeLayer.dataset.mode === layerModeKey) {
      applyArtAdjust(activeLayer.querySelector("img"), heroSlot, heroAssetId);
      if (activeLayer.classList.contains("is-active") || activeLayer.classList.contains("is-instant")) return;
    }

    const reqId = ++state.heroReqId;
    const ok = await preloadImage(targetSrc);
    if (reqId !== state.heroReqId) return;
    if (!ok) {
      clearLayers();
      return;
    }

    clearTimeout(state.heroCleanupTimer);
    const nextKey = activeKey === "A" ? "B" : "A";
    const incoming = layers[nextKey];
    const outgoing = activeLayer;
    const inImg = incoming.querySelector("img");

    // 中途反转优化（同 WorkspaceBackdropStage.present）：若目标层正在退场且素材一致，直接就地反转不跳变
    const canReverseInPlace = Boolean(
      animate &&
      outgoing &&
      incoming.classList.contains("is-retiring") &&
      incoming.dataset.src === targetSrc &&
      incoming.dataset.mode === layerModeKey
    );

    const isCrossKind = Boolean(outgoing && outgoing.classList.contains("mode-motive") !== isMotive);

    if (canReverseInPlace) {
      applyArtAdjust(inImg, heroSlot, heroAssetId);
      outgoing.classList.toggle("is-cross-kind", isCrossKind);
      incoming.classList.toggle("is-cross-kind", isCrossKind);
      state.heroActiveLayer = nextKey;
      setHeroLayerState(outgoing, "is-retiring");
      setHeroLayerState(incoming, "is-active");
    } else {
      // 在不可见态下先静默完成模式定位与解码，再统一入场，彻底杜绝坐标漂移
      setHeroLayerState(incoming, "is-idle");
      incoming.classList.toggle("mode-motive", isMotive);
      incoming.classList.toggle("mode-motive-back", isMotive && isPortrait);
      incoming.classList.toggle("mode-portrait", !isMotive && isPortrait);
      incoming.classList.toggle("mode-normal", !isMotive && !isPortrait);
      incoming.dataset.src = targetSrc;
      incoming.dataset.mode = layerModeKey;
      applyArtAdjust(inImg, heroSlot, heroAssetId);
      if (inImg && inImg.getAttribute("src") !== targetSrc) {
        inImg.src = targetSrc;
        if (typeof inImg.decode === "function") {
          await inImg.decode().catch(() => {});
          if (reqId !== state.heroReqId) return;
        }
      }

      state.heroActiveLayer = nextKey;
      if (!animate || !outgoing) {
        if (outgoing) setHeroLayerState(outgoing, "is-idle");
        setHeroLayerState(incoming, "is-instant");
        return;
      }

      outgoing.classList.toggle("is-cross-kind", isCrossKind);
      incoming.classList.toggle("is-cross-kind", isCrossKind);
      setHeroLayerState(incoming, "is-entering");
      // 强制浏览器提交入场初始帧后再同步触发过渡
      void incoming.offsetWidth;
      requestAnimationFrame(() => {
        if (reqId !== state.heroReqId) return;
        setHeroLayerState(outgoing, "is-retiring");
        setHeroLayerState(incoming, "is-active");
      });
    }

    state.heroCleanupTimer = setTimeout(() => {
      if (reqId !== state.heroReqId) return;
      if (outgoing && outgoing !== layers[state.heroActiveLayer]) {
        setHeroLayerState(outgoing, "is-idle");
      }
    }, 520);
  }

  /* 方形银框占位（用于「当前进度 / ?」槽位） */
  function makeCurrentSquareAvatar(text = "当前", size = "md") {
    const wrap = el("div", `sq-avatar sz-${size} frame-avatar-9slice`);
    const win = el("div", "sq-avatar-window");
    win.appendChild(el("span", "sq-avatar-q", text));
    wrap.appendChild(win);
    return wrap;
  }

  function fmtNum(v, digits = 1) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return Number(v).toFixed(digits);
  }

  function stdBarColor(cost) {
    if (cost <= 30) return "green";
    if (cost <= 69) return "gold";
    return "red";
  }

  // 《哲人玫瑰园》：原质经黑化、白化、红化，取四个状态为评级（配色：红化金 / 白化银 / 黑化蓝灰 / 原质墨翠）。
  const LUCK_TIERS = [
    { min: 70, title: "赤日真金", water: "RUBEDO", tone: "alchemy-rubedo" },
    { min: 45, title: "白月纯银", water: "ALBEDO", tone: "alchemy-albedo" },
    { min: 20, title: "黑鸦沉铅", water: "NIGREDO", tone: "alchemy-nigredo" },
    { min: 0, title: "绿狮原汞", water: "PRIMA MATERIA", tone: "alchemy-prima" },
  ];

  function tierForLuck(stats) {
    const pct = stats.luck?.surpass_pct;
    if (!Number.isFinite(pct) || !stats.gold) {
      const pill = !Number.isFinite(pct) ? "记录不完整，暂不评级" : "暂无五星样本";
      return { title: "成色未定", water: "PENDING", tone: "alchemy-pending", pill };
    }
    const tier = LUCK_TIERS.find((t) => pct >= t.min);
    return { ...tier, pill: `五星多过 ${Math.floor(pct)}% 的侦探` };
  }

  function buildRosterGroups(allFives) {
    const rosterMap = new Map();
    let limCount = 0;
    let stdCount = 0;
    for (const { ev, pid } of allFives) {
      if (ev.is_up) limCount += 1;
      else stdCount += 1;
      const motive = isMotiveItem(ev, pid);
      const rk = `${motive ? "m" : "c"}:${ev.item_key || ev.item_name}`;
      if (!rosterMap.has(rk)) {
        rosterMap.set(rk, {
          rk,
          ev,
          pid,
          name: ev.item_name,
          avatarSrc: ev.avatarSrc,
          avatarAdjust: ev.avatarAdjust,
          isMotive: motive,
          charId: motive ? "" : resolveCharId(ev),
          motiveId: motive ? resolveMotiveId(ev) : "",
          history: [],
        });
      }
      rosterMap.get(rk).history.push({ ev, pid });
    }

    const entries = Array.from(rosterMap.values());
    for (const entry of entries) {
      entry.history.sort((a, b) => b.ev.date.localeCompare(a.ev.date) || b.ev.seq - a.ev.seq);
      entry.count = entry.history.length;
    }
    const used = new Set();
    const groups = [];

    for (const pair of SIGNATURE_PAIRS) {
      const cEnt = entries.find((e) => !e.isMotive && e.charId === pair.charId && !used.has(e.rk));
      const mEnt = entries.find((e) => e.isMotive && e.motiveId === pair.motiveId && !used.has(e.rk));
      if (cEnt && mEnt) {
        used.add(cEnt.rk);
        used.add(mEnt.rk);
        groups.push({ paired: true, items: [cEnt, mEnt] });
      }
    }
    for (const e of entries) {
      if (!used.has(e.rk)) groups.push({ paired: false, items: [e] });
    }
    return { groups, totalKinds: rosterMap.size, limCount, stdCount };
  }

  function computeAchievementBadges(pools, allFives, groups, maxBatch5) {
    const badges = [];

    // 1. 十连多金（同卡池同秒批次内五星数量 >= 2）
    if (maxBatch5 >= 2) {
      badges.push({ text: maxBatch5 === 2 ? "十连双金" : `十连 ${maxBatch5} 金`, tone: "gold" });
    }

    // 2. 限时池顺带常驻多金（白银之城歪常驻不重置 UP 保底，属于额外附赠五星）
    const bonusOff = (pools["2001"]?.off || 0) + (pools["3001"]?.off || 0);
    if (bonusOff >= 2) {
      badges.push({ text: `顺带多金 ×${bonusOff}`, tone: "gold" });
    }

    // 3. 角色 + 专属动机齐备
    const pairCount = groups.filter((g) => g.paired).length;
    if (pairCount >= 1) {
      badges.push({ text: pairCount > 1 ? `专武成对 ×${pairCount}` : "专武齐鸣", tone: "gold" });
    }

    // 4. 最欧单金（不含截断下界）
    const knownPities = allFives
      .filter(({ ev }) => !(ev.is_off ? ev.gapIsLowerBound : ev.pityIsLowerBound))
      .map(({ ev }) => ev.is_off ? ev.gap : ev.pity)
      .filter((v) => typeof v === "number" && v > 0);
    if (knownPities.length) {
      const minP = Math.min(...knownPities);
      if (minP === 1) badges.push({ text: "一发入魂", tone: "gold" });
      else if (minP <= 20) badges.push({ text: `欧气早出 · ${minP} 抽`, tone: "gold" });
      else if (badges.length < 2 && Math.max(...knownPities) >= 85) {
        badges.push({ text: "厚积薄发 · 深保底", tone: "neutral" });
      }
    }

    return badges.slice(0, 4);
  }

  function formatUidText(uid) {
    const raw = String(uid || "local");
    if (!state.hideUid) return `UID ${raw}`;
    const masked = raw.length >= 4 ? `${raw.slice(0, 3)}****${raw.slice(-2)}` : "已隐藏";
    return `UID ${masked}`;
  }

  function formatAccountLabel(a) {
    return `${a.note ? `${a.note} · ` : ""}${formatUidText(a.uid)} (${a.region})`;
  }

  function applyUidPrivacy(masked) {
    state.hideUid = Boolean(masked);
    localStorage.setItem("sp_archive_hide_uid", state.hideUid ? "1" : "0");
    const btn = $("uidPrivacyBtn");
    if (btn) {
      btn.classList.toggle("is-masked", state.hideUid);
      btn.setAttribute("aria-pressed", String(state.hideUid));
      const tip = state.hideUid ? "主界面 UID 已隐藏（点击显示）" : "隐藏主界面 UID";
      btn.title = tip;
      btn.setAttribute("aria-label", tip);
    }
    renderAccounts();
  }

  function updateDropdownFocus(idx) {
    const options = Array.from($("accountMenu").querySelectorAll(".dropdown-option"));
    if (!options.length) {
      state.dropdownFocusIdx = -1;
      return;
    }
    const clamped = ((idx % options.length) + options.length) % options.length;
    state.dropdownFocusIdx = clamped;
    options.forEach((opt, i) => {
      opt.classList.toggle("is-focused", i === clamped);
    });
    options[clamped].scrollIntoView({ block: "nearest" });
  }

  function openAccountDropdown() {
    const dropdown = $("accountDropdown");
    const trigger = $("accountTrigger");
    const menu = $("accountMenu");
    if (!dropdown || !trigger || !menu) return;
    state.dropdownOpen = true;
    dropdown.classList.add("is-open");
    menu.classList.remove("hidden");
    trigger.setAttribute("aria-expanded", "true");
    const activeIdx = state.accounts.findIndex((a) => a.id === state.activeId);
    updateDropdownFocus(activeIdx >= 0 ? activeIdx : 0);
  }

  function closeAccountDropdown(restoreFocus = false) {
    const dropdown = $("accountDropdown");
    const trigger = $("accountTrigger");
    const menu = $("accountMenu");
    if (!dropdown || !trigger || !menu) return;
    const wasOpen = state.dropdownOpen;
    state.dropdownOpen = false;
    state.dropdownFocusIdx = -1;
    dropdown.classList.remove("is-open");
    menu.classList.add("hidden");
    trigger.setAttribute("aria-expanded", "false");
    menu.querySelectorAll(".dropdown-option.is-focused").forEach((n) => n.classList.remove("is-focused"));
    if (restoreFocus && wasOpen) trigger.focus();
  }

  function selectAccountById(id) {
    const nextId = Number(id) || null;
    closeAccountDropdown(true);
    if (nextId === state.activeId) return;
    refreshActiveAccount(nextId).catch((err) => showToast(`切换档案失败：${err.message}`));
  }

  function renderAccounts() {
    const label = $("accountLabel");
    const menu = $("accountMenu");
    const trigger = $("accountTrigger");
    if (!label || !menu || !trigger) return;
    menu.innerHTML = "";
    if (!state.accounts.length) {
      label.textContent = "尚未创建档案";
      trigger.title = "尚未创建档案";
      menu.appendChild(el("div", "dropdown-empty", "暂无档案，请先同步或导入"));
      state.dropdownFocusIdx = -1;
      return;
    }
    const active = state.accounts.find((a) => a.id === state.activeId) || state.accounts[0];
    const activeText = formatAccountLabel(active);
    label.textContent = activeText;
    trigger.title = activeText;

    state.accounts.forEach((a, idx) => {
      const selected = a.id === state.activeId;
      const opt = el("button", `dropdown-option${selected ? " is-selected" : ""}`);
      opt.type = "button";
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", String(selected));
      opt.dataset.accountId = String(a.id);

      opt.appendChild(el("span", "dropdown-check"));

      const textBox = el("span", "dropdown-opt-text");
      textBox.appendChild(el("span", "dropdown-opt-title", a.note || formatUidText(a.uid)));
      if (a.note) textBox.appendChild(el("span", "dropdown-opt-meta", formatUidText(a.uid)));
      opt.appendChild(textBox);

      opt.appendChild(el("span", "dropdown-opt-region", a.region || "cn"));

      opt.addEventListener("mouseenter", () => updateDropdownFocus(idx));
      opt.addEventListener("click", () => selectAccountById(a.id));
      menu.appendChild(opt);
    });
    if (state.dropdownOpen) {
      const activeIdx = state.accounts.findIndex((a) => a.id === state.activeId);
      updateDropdownFocus(activeIdx >= 0 ? activeIdx : 0);
    }
  }

  function renderHero() {
    const { tier, dates, heroMetrics, latestChar } = state.view;
    const vBlock = $("verdictBlock");
    if (vBlock) vBlock.className = `verdict-block ${tier.tone || "alchemy-pending"}`;
    $("verdictWatermark").textContent = tier.water;
    $("verdictTitle").textContent = tier.title;
    $("verdictPill").textContent = tier.pill;

    $("verdictSpan").textContent = dates.map((d) => d.slice(5)).join(" ~ ");

    $("tierRail").replaceChildren(...LUCK_TIERS.map(({ min, title }) => {
      const item = el("div", min === tier.min ? "tier-item active" : "tier-item");
      item.append(el("span", "tier-bar"), el("span", "tier-name", title));
      return item;
    }));

    const mBox = $("heroMetrics");
    mBox.innerHTML = "";
    for (const m of heroMetrics) {
      const card = el("div", "h-metric");
      card.appendChild(el("div", "hm-label", m.k));
      const vRow = el("div", "hm-val", m.v);
      if (m.u) vRow.appendChild(el("span", "hm-unit", m.u));
      card.appendChild(vRow);
      mBox.appendChild(card);
    }

    // Hero 右侧展示当前角色立绘（默认普通透明全身立绘，支持花朵按钮切换卡池大立绘）
    setHeroIllustration(latestChar, state.heroArtMode, { animate: false });

    renderHeroRoster();
    renderPityBridge();
  }

  /* Hero 金藤画框：五星收集图鉴 + 专武成对金框 + 成就徽章（点击头像直接切换右侧 Hero 立绘） */
  function renderHeroRoster() {
    const { rosterGroups, totalKinds, limCount, stdCount, badges } = state.view;
    const metaBox = $("fivesPoolMeta");
    const badgesBox = $("heroBadges");
    const grid = $("heroRosterGrid");
    if (!grid) return;

    if (metaBox) {
      metaBox.innerHTML = "";
      metaBox.appendChild(el("span", "", `共 ${limCount + stdCount} 金`));
      metaBox.appendChild(el("span", "", `限定 ${limCount} · 常驻 ${stdCount}`));
      metaBox.appendChild(el("span", "", `已收录 ${totalKinds} 种`));
    }

    if (badgesBox) {
      badgesBox.innerHTML = "";
      badgesBox.classList.toggle("hidden", !badges.length);
      for (const b of badges) {
        badgesBox.appendChild(el("span", `std-badge tone-${b.tone}`, b.text));
      }
    }

    grid.innerHTML = "";
    if (!rosterGroups.length) {
      grid.appendChild(el("div", "muted-text", "暂未收录五星角色或动机"));
      return;
    }

    const makeRosterNode = (entry) => {
      const box = el("button", "std-roster-item");
      box.type = "button";
      box.setAttribute("aria-controls", "rosterHistory");
      box.setAttribute("aria-label", `${entry.ev.item_name} ×${entry.count}`);
      box.appendChild(makeSquareAvatar(entry.ev, entry.pid, "lg", `×${entry.count}`));
      box.appendChild(el("span", "std-roster-name", entry.ev.item_name));
      box.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "mouse") showRosterHistory(box, entry);
      });
      box.addEventListener("focus", () => {
        if (box.matches(":focus-visible")) showRosterHistory(box, entry);
      });
      box.addEventListener("click", (e) => {
        showRosterHistory(box, entry);
        if (e.detail === 0) $("rosterHistory").querySelector(".record-link").focus();
        setHeroIllustration(entry.ev, state.heroArtMode, { animate: true, poolId: entry.pid });
      });
      return box;
    };

    for (const grp of rosterGroups) {
      if (grp.paired) {
        const pairBox = el("div", "std-roster-pair");
        pairBox.title = "角色与专属动机已齐备";
        pairBox.appendChild(makeRosterNode(grp.items[0]));
        const star = el("span", "std-pair-link");
        star.setAttribute("aria-hidden", "true");
        pairBox.appendChild(star);
        pairBox.appendChild(makeRosterNode(grp.items[1]));
        grid.appendChild(pairBox);
      } else {
        grid.appendChild(makeRosterNode(grp.items[0]));
      }
    }
  }

  function showRosterHistory(box, entry) {
    const panel = $("rosterHistory");
    const rect = box.getBoundingClientRect();
    const frame = panel.parentElement.getBoundingClientRect();
    panel.dataset.x = Math.round(rect.left - frame.left + rect.width / 2);
    panel.dataset.bottom = Math.round(frame.bottom - rect.top);
    panel.dataset.top = Math.round(rect.bottom - frame.top);
    const head = el("div", "history-head");
    const name = entry.ev.item_name;
    const link = el("button", "record-link", "查看记录");
    link.type = "button";
    link.addEventListener("click", () => openRecords({ search: name, rarity: "5", itemKey: entry.ev.item_key }));
    head.append(el("strong", "", `${name} ×${entry.count}`), link);
    const list = el("div", "history-list");
    for (const { ev, pid } of entry.history) {
      const row = el("button", "history-row");
      row.type = "button";
      const costCell = el("strong", "mono");
      costCell.textContent = `${ev.gapText} 抽`;
      if (ev.cycleGroupId) costCell.appendChild(el("span", "history-sub", `本轮${ev.pityText}抽`));
      row.append(el("span", "mono", ev.date.slice(0, 10)), el("span", "", POOL_META[pid].name),
        el("span", ev.is_off ? "medallion-off" : "", ev.is_off ? "歪" : ev.is_up ? "UP" : ""),
        costCell);
      row.title = ev.hint;
      row.addEventListener("click", () => openPull(pid, ev));
      list.appendChild(row);
    }
    panel.replaceChildren(head, list);
    panel.hidden = false;
    panel.classList.toggle("below", rect.top - panel.offsetHeight < document.querySelector(".topbar").offsetHeight);
  }

  function renderPityBridge() {
    const box = $("pityBridge");
    box.innerHTML = "";
    state.view.bridge.forEach((p, idx) => {
      const card = el("article", `bridge-card${idx === 0 ? " primary-card" : ""}`);

      const top = el("div", "bridge-top");
      const left = el("div");
      left.appendChild(el("div", "bridge-pool", p.name));
      left.appendChild(el("div", "bridge-sub", p.sub));
      top.appendChild(left);

      const right = el("div", "bridge-remain");
      right.appendChild(el("small", "", p.remainLabel));
      right.appendChild(el("strong", "", p.remain));
      if (p.remain !== "—") right.appendChild(el("small", "", " 抽"));
      top.appendChild(right);
      card.appendChild(top);

      const track = el("div", "bridge-track");
      const fill = el("div", "bridge-fill");
      fill.dataset.progress = p.progress;
      track.appendChild(fill);
      card.appendChild(track);

      const foot = el("div", "bridge-foot");
      const rateSpan = el("span", "bridge-rate", p.footLeft);
      if (p.rateTip) rateSpan.title = p.rateTip;
      foot.appendChild(rateSpan);
      foot.appendChild(el("span", "mono", p.footRight));
      card.appendChild(foot);
      box.appendChild(card);
    });
  }

  function getPoolVisibleCount() {
    return window.innerWidth <= 960 ? 1 : 3;
  }

  function getPoolMaxSlide() {
    const total = $("poolTrack")?.children.length || ALL_POOLS.length;
    return Math.max(0, total - getPoolVisibleCount());
  }

  function updatePoolCarousel(targetSlide = state.poolSlide) {
    const track = $("poolTrack");
    if (!track) return;
    const maxSlide = getPoolMaxSlide();
    state.poolSlide = Math.max(0, Math.min(maxSlide, targetSlide));
    track.classList.remove("slide-0", "slide-1", "slide-2", "slide-3", "slide-4");
    track.classList.add(`slide-${state.poolSlide}`);

    const prevBtn = $("poolPrevBtn");
    const nextBtn = $("poolNextBtn");
    if (prevBtn) prevBtn.disabled = state.poolSlide <= 0;
    if (nextBtn) nextBtn.disabled = state.poolSlide >= maxSlide;

    const dotsBox = $("poolDots");
    if (dotsBox) {
      const needed = maxSlide + 1;
      if (dotsBox.children.length !== needed) {
        dotsBox.innerHTML = "";
        for (let i = 0; i < needed; i += 1) {
          const dot = el("button", "pool-dot");
          dot.type = "button";
          dot.setAttribute("role", "tab");
          dot.setAttribute("aria-label", `第 ${i + 1} 组卡池`);
          dot.addEventListener("click", () => updatePoolCarousel(i));
          dotsBox.appendChild(dot);
        }
      }
      Array.from(dotsBox.children).forEach((dot, idx) => {
        const active = idx === state.poolSlide;
        dot.classList.toggle("active", active);
        dot.setAttribute("aria-selected", String(active));
      });
    }
  }

  function triggerArrowBounce(btn) {
    if (!btn || btn.disabled) return;
    btn.classList.remove("is-clicked");
    requestAnimationFrame(() => btn.classList.add("is-clicked"));
  }

  /* 二、破幕：全部 5 池等高大卡 + 3 卡可视窗口左右官网箭头轮播（上框原生九宫格，H2 单行评级头栏 + M2 欧非圆点） */
  function renderPoolsSection() {
    const track = $("poolTrack");
    track.innerHTML = "";

    for (const p of state.view.pools) {
      const { poolId: pid, isMotive: isMotivePool, bannerSrc, bannerId, backSrc } = p;
      const card = el("article", isMotivePool ? "pool-card pool-card-motive" : "pool-card pool-card-char");
      card.dataset.poolId = pid;

      if (isMotivePool) {
        // 动机池（3001 / 1002）：五星银框头图 + 正反面（_Back）自动淡入淡出切换
        const stage = el("div", "motive-stage frame-motive-9slice");
        const win = el("div", "motive-stage-window");
        const mImg = el("img", "motive-layer-front");
        mImg.src = bannerSrc;
        mImg.alt = p.name;
        applyArtAdjust(mImg, "pool_motive", bannerId);
        win.appendChild(mImg);
        if (backSrc) {
          const bImg = el("img", "motive-layer-back");
          bImg.src = backSrc;
          bImg.alt = "";
          applyArtAdjust(bImg, "pool_motive", bannerId);
          win.appendChild(bImg);
        }
        stage.appendChild(win);
        card.appendChild(stage);
      } else {
        // 角色池（2001 / 1001 / 4001）：官方金藤九宫格头框 + 卡池超大立绘上半幅
        const banner = el("div", "pool-banner-char frame-gold-9slice");
        const win = el("div", "pool-banner-window");
        if (bannerSrc) {
          const cImg = el("img", "char-gacha-upper");
          cImg.src = bannerSrc;
          cImg.alt = p.name;
          applyArtAdjust(cImg, "pool_char", bannerId);
          win.appendChild(cImg);
        }
        banner.appendChild(win);
        card.appendChild(banner);
      }

      const body = el("div", "pool-body");

      // H2 简洁头栏：去掉重复的「限时开放 / 限定角色」眉标行，单池炼金评级直挂标题右侧
      const head = el("div", "pool-head-row");
      const headLeft = el("div", "pool-head-left");
      headLeft.appendChild(el("h3", "", p.name));
      const sg = p.tier;
      headLeft.appendChild(el("span", `pool-grade-badge ${sg.tone || "alchemy-pending"}`, sg.title));
      head.appendChild(headLeft);
      const tot = el("div", "pool-total", p.total);
      tot.appendChild(el("span", "", " 抽"));
      head.appendChild(tot);
      body.appendChild(head);

      const statsGrid = el("div", "pool-stats-grid");
      for (const [k, v] of p.statsRows) {
        const r = el("div", "ps-row");
        r.appendChild(el("span", "ps-k", k));
        r.appendChild(el("span", "ps-v", v));
        statsGrid.appendChild(r);
      }
      body.appendChild(statsGrid);

      const medEntries = p.items;
      const medWrap = el("div", medEntries.length === 6 ? "medallion-wrap six" : "medallion-wrap");
      if (p.finished && !medEntries.length) {
        const endMed = el("div", "medallion");
        endMed.appendChild(makeCurrentSquareAvatar("已落幕", "md"));
        endMed.appendChild(el("div", "medallion-cost is-current", `${p.total}/${p.limit || 50}`));
        medWrap.appendChild(endMed);
      }

      const buildMedNode = (ev) => {
        if (ev.isCurrent) {
          const curMed = el("div", "medallion");
          curMed.title = ev.hint;
          curMed.appendChild(makeCurrentSquareAvatar(ev.currentText, "md"));
          curMed.appendChild(el("div", "medallion-cost is-current", ev.gapText));
          return curMed;
        }
        const m = el("button", "medallion");
        m.type = "button";
        m.title = ev.hint;
        m.appendChild(makeSquareAvatar(ev, pid, "md"));
        const c = el("div", `medallion-cost${ev.is_off ? " is-off" : ""}`);
        if (!ev.is_off) c.appendChild(el("i", `med-luck-dot ${stdBarColor(ev.pity)}`));
        c.appendChild(document.createTextNode(ev.gapText));
        if (ev.is_off) c.appendChild(el("span", "medallion-off", "歪"));
        m.appendChild(c);
        m.addEventListener("click", () => openPull(pid, ev));
        return m;
      };

      for (let i = 0; i < medEntries.length; ) {
        const gid = medEntries[i].cycleGroupId;
        let j = i + 1;
        if (gid) {
          while (j < medEntries.length && medEntries[j].cycleGroupId === gid) j += 1;
        }
        const runLen = j - i;
        if (gid && runLen >= 2) {
          const spanCls = runLen > 5 ? "span-full" : `span-${runLen}`;
          const grp = el("div", `medallion-cycle-group ${spanCls}`);
          grp.title = "同轮 UP 保底周期：歪常驻不重置 UP 保底，计入本轮总抽数";
          for (let k = i; k < j; k += 1) grp.appendChild(buildMedNode(medEntries[k]));
          medWrap.appendChild(grp);
        } else {
          medWrap.appendChild(buildMedNode(medEntries[i]));
        }
        i = j;
      }
      body.appendChild(medWrap);
      card.appendChild(body);
      track.appendChild(card);
    }

    updatePoolCarousel(state.poolSlide);
  }

  function formatPeriodDateRange(fromStr, nextFromStr) {
    const fmt = (s) => {
      if (!s || s.length < 10) return "";
      return `${s.slice(5, 7)}月${s.slice(8, 10)}日`;
    };
    const start = fmt(fromStr);
    const end = fmt(nextFromStr);
    if (start && end) return `${start} ~ ${end}`;
    return start ? `${start} 起` : "";
  }

  function getCalVisibleCount() {
    return window.innerWidth <= 960 ? 1 : 2;
  }

  function getCalMaxSlide() {
    const total = $("calTrack")?.children.length || ALL_POOLS.length;
    return Math.max(0, total - getCalVisibleCount());
  }

  function updateCalCarousel(targetSlide = state.calSlide) {
    const track = $("calTrack");
    if (!track) return;
    const maxSlide = getCalMaxSlide();
    state.calSlide = Math.max(0, Math.min(maxSlide, targetSlide));
    track.classList.remove("slide-0", "slide-1", "slide-2", "slide-3", "slide-4");
    track.classList.add(`slide-${state.calSlide}`);

    const prevBtn = $("calPrevBtn");
    const nextBtn = $("calNextBtn");
    if (prevBtn) prevBtn.disabled = state.calSlide <= 0;
    if (nextBtn) nextBtn.disabled = state.calSlide >= maxSlide;

    const dotsBox = $("calDots");
    if (dotsBox) {
      const needed = maxSlide + 1;
      if (dotsBox.children.length !== needed) {
        dotsBox.innerHTML = "";
        for (let i = 0; i < needed; i += 1) {
          const dot = el("button", "pool-dot");
          dot.type = "button";
          dot.setAttribute("role", "tab");
          dot.setAttribute("aria-label", `第 ${i + 1} 组档期`);
          dot.addEventListener("click", () => updateCalCarousel(i));
          dotsBox.appendChild(dot);
        }
      }
      Array.from(dotsBox.children).forEach((d, idx) => {
        const active = idx === state.calSlide;
        d.classList.toggle("active", active);
        d.setAttribute("aria-selected", String(active));
      });
    }
  }

  function resolvePeriodArtwork(pid, upName) {
    const clean = String(upName || "").trim();
    if (!clean || clean === "待定") return { artSrc: null, backSrc: null, isMotive: pid === "3001" || pid === "1002", id: "" };
    if (pid === "3001" || pid === "1002") {
      const mid = MOTIVE_FALLBACK_IDS[clean] || "";
      if (!mid) return { artSrc: null, backSrc: null, isMotive: true, id: "" };
      const artSrc =
        findLocalAsset("motive_artwork", `full_artwork_2560x1280/T_Icon_CharacterWeapon_BG_${mid}`) ||
        findLocalAsset("motive_artwork", `T_Icon_CharacterWeapon_BG_${mid}`);
      const backSrc = artSrc
        ? (findLocalAsset("motive_artwork", `full_artwork_2560x1280/T_Icon_CharacterWeapon_BG_${mid}_Back`) ||
           findLocalAsset("motive_artwork", `T_Icon_CharacterWeapon_BG_${mid}_Back`) ||
           null)
        : null;
      return { artSrc, backSrc, isMotive: true, id: mid };
    }
    const cid = resolveCharId({ item_name: clean });
    // 角色头图统一采用卡池超大场景立绘（character_portrait）
    const artSrc = cid
      ? (findLocalAsset("character_portrait", `T_CharacterPortrait_${cid}`) ||
         findLocalAsset("character_transparent", `T_TransparentIllustration_${cid}`))
      : null;
    return { artSrc, backSrc: null, isMotive: false, id: cid };
  }

  function pickCalendarBannerTone(pid, upName, isUpcoming) {
    const name = String(upName || "");
    if (/红蔷薇|血洗礼|蔷薇/i.test(name)) return "tone-rose";
    if (pid === "4001") return "tone-debut";
    if (isUpcoming) return "tone-mist";
    return POOL_META[pid]?.kind === "motive" ? "tone-silver" : "tone-warm";
  }

  function appendCalPullRows(block, pid, hardPity, { totalInPeriod, rows: evs, carryText }) {
    if (totalInPeriod <= 0) return;
    const rowsWrap = el("div", "cal-pull-rows");
    if (evs.length > 0) {
      evs.forEach((ev, evIdx) => {
        const row = el("button", "cal-pull-row");
        if (ev.cycleGroupId && ev.cycleGroupId === evs[evIdx - 1]?.cycleGroupId) row.classList.add("same-cycle");
        row.title = ev.hint;
        row.type = "button";
        row.addEventListener("click", () => openPull(pid, ev));
        row.appendChild(makeSquareAvatar(ev, pid, "sm"));

        const pct = Math.min(72, Math.max(18, (ev.gap / hardPity) * 72));
        const trackWrap = el("div", "cal-pull-track-wrap");
        const lane = el("div", "cal-pull-bar-lane");
        const bar = el("div", `cal-pull-bar ${ev.is_off ? "is-off" : stdBarColor(ev.pity)}`);
        bar.dataset.progress = pct.toFixed(1);
        bar.appendChild(document.createTextNode(ev.gapText));
        bar.appendChild(el("span", "bar-unit", "抽"));
        lane.appendChild(bar);

        if (ev.is_off) lane.appendChild(el("span", "cal-off-seal", "歪"));
        if (ev.luckBadge) lane.appendChild(el("span", "cal-luck-badge", ev.luckBadge));
        if (carryText && evIdx === evs.length - 1) {
          lane.appendChild(el("span", "cal-carry-pill", carryText));
        }
        trackWrap.appendChild(lane);
        row.appendChild(trackWrap);
        rowsWrap.appendChild(row);
      });
    } else {
      const row = el("div", "cal-pull-row");
      row.appendChild(makeCurrentSquareAvatar("当前", "sm"));
      const trackWrap = el("div", "cal-pull-track-wrap");
      const lane = el("div", "cal-pull-bar-lane");
      const bar = el("div", "cal-pull-bar cur");
      bar.dataset.progress = Math.min(76, Math.max(22, (totalInPeriod / hardPity) * 76)).toFixed(1);
      bar.appendChild(document.createTextNode(`${totalInPeriod}`));
      bar.appendChild(el("span", "bar-unit", "抽"));
      lane.appendChild(bar);
      if (carryText) lane.appendChild(el("span", "cal-carry-pill", carryText));
      trackWrap.appendChild(lane);
      row.appendChild(trackWrap);
      rowsWrap.appendChild(row);
    }
    block.appendChild(rowsWrap);
  }

  function renderCalendarView() {
    const track = $("calTrack");
    track.replaceChildren();
    for (const pool of state.view.calendarPools) {
      const { poolId: pid, isMotive } = pool;
      const card = el("article", `cal-col-card ${isMotive ? "frame-motive-9slice is-motive" : "frame-gold-9slice"}`);
      const inner = el("div", "cal-col-inner");
      const bar = el("div", "cal-col-bar");
      const title = el("div", "cal-col-title-wrap");
      title.append(el("i", "cal-col-diamond"), el("span", "cal-col-title", pool.name), el("span", "cal-col-kind", pool.badge));
      bar.append(title, el("span", "cal-col-summary", pool.summaryRight));
      const list = el("div", "cal-period-list");
      for (const entry of pool.blocks) {
        const block = el("div", "cal-period-block");
        const head = el("div", `cal-banner-head ${entry.tone}`);
        if (entry.artSrc) {
          const art = el("div", `cal-banner-art${entry.isMotiveArt ? " is-motive-art" : ""}`);
          for (const src of [entry.artSrc, entry.backSrc]) {
            if (!src) continue;
            const img = el("img", entry.isMotiveArt
              ? `is-motive motive-layer-${src === entry.artSrc ? "front" : "back"}` : "is-char");
            img.src = src;
            img.alt = "";
            applyArtAdjust(img, entry.isMotiveArt ? "calendar_motive" : "calendar_char", entry.artId);
            art.appendChild(img);
          }
          head.appendChild(art);
        }
        const info = el("div", "cal-banner-info");
        const top = el("div", "cal-banner-top");
        top.appendChild(el("span", "cal-banner-title", entry.title));
        if (entry.dateRange) top.appendChild(el("span", "cal-banner-dates", entry.dateRange));
        if (entry.statusLabel) top.appendChild(el("span", `cal-status-tag ${entry.statusKind}`, entry.statusLabel));
        const meta = el("div", "cal-banner-meta");
        const primary = el("span");
        if (entry.totalInPeriod) primary.append("合计 ", el("strong", "", entry.totalInPeriod), " 抽");
        else if (pool.hasUp) primary.append("UP ", el("strong", "", entry.up));
        else primary.appendChild(el("span", "cal-meta-muted", entry.metaPrimary));
        meta.appendChild(primary);
        for (const text of entry.metaItems) meta.appendChild(el("span", "cal-meta-muted", text));
        if (entry.from && entry.totalInPeriod) {
          const log = el("button", "record-link", "查看记录");
          log.type = "button";
          log.addEventListener("click", () => openRecords({
            pool: pid, scope: { from: entry.from, until: entry.until, label: `${entry.title} · ${entry.dateRange}` },
          }));
          meta.appendChild(log);
        }
        info.append(top, meta);
        head.appendChild(info);
        block.appendChild(head);
        appendCalPullRows(block, pid, pool.hardPity, entry);
        list.appendChild(block);
      }
      inner.append(bar, list);
      card.appendChild(inner);
      track.appendChild(card);
    }
    updateCalCarousel(state.calSlide);
  }

  function resetRecords(filters = {}) {
    Object.assign(state.pulls, { page: 1, pool: "", rarity: "", isUp: "", search: "", itemKey: "", scope: null }, filters);
    $("recordSearch").value = state.pulls.search;
    $("rosterHistory").hidden = true;
  }

  function openRecords(filters) {
    resetRecords(filters);
    loadPullsPage();
    $("records").scrollIntoView({ behavior: "instant" });
  }

  function openPull(pid, ev) {
    setHeroIllustration(ev, state.heroArtMode, { animate: true, poolId: pid });
    openRecords({ pool: pid, scope: { seq: ev.seq, label: `${POOL_META[pid].name} · 第 ${ev.seq} 抽` } });
  }

  function initRecordFilters() {
    const pGroup = $("recordPoolChips");
    pGroup.innerHTML = "";
    for (const [val, lbl] of [["", "全部卡池"], ...ALL_POOLS.map((id) => [id, POOL_META[id].name])]) {
      const b = el("button", "chip", lbl);
      b.dataset.pool = val;
      b.type = "button";
      b.addEventListener("click", () => {
        Object.assign(state.pulls, { pool: val, page: 1, scope: null });
        loadPullsPage();
      });
      pGroup.appendChild(b);
    }

    const sGroup = $("recordStarChips");
    sGroup.innerHTML = "";
    for (const [rar, up, lbl] of [["", "", "全部星级"], ["5", "", "仅 5★"], ["5", "true", "仅 5★ UP"], ["4", "", "仅 4★"]]) {
      const b = el("button", "chip", lbl);
      b.dataset.rarity = rar;
      b.dataset.up = up;
      b.type = "button";
      b.addEventListener("click", () => {
        if (state.pulls.scope?.seq) state.pulls.scope = null;
        Object.assign(state.pulls, { rarity: rar, isUp: up, page: 1 });
        loadPullsPage();
      });
      sGroup.appendChild(b);
    }
  }

  function loadPullsPage() {
    const { page, pageSize, pool, rarity, isUp, search, scope, itemKey } = state.pulls;
    for (const b of $("recordPoolChips").children) b.classList.toggle("active", b.dataset.pool === pool);
    for (const b of $("recordStarChips").children) {
      b.classList.toggle("active", b.dataset.rarity === rarity && b.dataset.up === isUp);
    }
    const term = search.trim().toLowerCase();
    const filtered = Boolean(pool || rarity || term || scope);
    const rows = !filtered ? state.allPulls : state.allPulls.filter((r) => {
      if (pool && r.pool_id !== pool || rarity && String(r.rarity) !== rarity || isUp && !r.is_up) return false;
      if (scope?.seq && r.seq !== scope.seq) return false;
      if (scope?.from && (r.pulled_at < scope.from || r.pulled_at >= scope.until)) return false;
      if (itemKey) return r.item_key === itemKey;
      return !term || r.item_name.toLowerCase().includes(term);
    });
    const tbody = $("recordsBody");
    tbody.innerHTML = "";
    const items = rows.slice((page - 1) * pageSize, page * pageSize);
    const levelLabel = { 4: "5★ UP", 3: "5★ 常驻", 2: "4★ UP", 1: "4★", 0: "3★" };

    for (const r of items) {
      const tr = el("tr");
      tr.appendChild(el("td", "mono", r.pulled_at || "—"));
      tr.appendChild(el("td", "", POOL_META[r.pool_id]?.name || r.pool_id));
      tr.appendChild(el("td", `lv-${r.level}`, r.item_name));
      tr.appendChild(el("td", "", r.item_type || "—"));
      tr.appendChild(el("td", `lv-${r.level}`, levelLabel[r.level] || `${r.rarity}★`));
      const cnt = r.batch.count;
      const tdBatch = el("td");
      tdBatch.appendChild(el("span", "batch-tag", cnt >= 2 ? `同秒 ×${cnt}` : "单抽"));
      tr.appendChild(tdBatch);
      tbody.appendChild(tr);
    }

    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    $("recordsCount").textContent = filtered ? `${rows.length} / ${state.allPulls.length} 条` : `共 ${rows.length} 条记录`;
    $("resetRecords").hidden = !filtered;
    $("emptyRecords").hidden = items.length > 0;
    $("recordScope").hidden = !scope;
    $("recordScope").textContent = scope?.label || "";
    $("pagerInfo").textContent = `第 ${page} / ${totalPages} 页`;
    $("prevPageBtn").disabled = page <= 1;
    $("nextPageBtn").disabled = page >= totalPages;
  }

  async function loadArchive(id) {
    const rows = [];
    for (let page = 1; ; page++) {
      const data = await api(`/api/accounts/${id}/pulls?page=${page}&page_size=500`);
      rows.push(...data.items);
      if (rows.length >= data.total) break;
      if (!data.items.length) throw new Error("抽卡记录未加载完整");
    }
    // 明细接口为倒序，单池序号与统计引擎一致；同秒批次在筛选前计算。
    const totals = new Map(), batches = new Map();
    const fours = {};
    let maxBatch5 = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      r.seq = (totals.get(r.pool_id) || 0) + 1;
      totals.set(r.pool_id, r.seq);
      const key = `${r.pool_id}|${r.pulled_at}`;
      const batch = batches.get(key) || { count: 0, gold: 0 };
      batch.count++;
      if (r.rarity === 5) maxBatch5 = Math.max(maxBatch5, ++batch.gold);
      if (r.rarity === 4) fours[r.pool_id] = (fours[r.pool_id] || 0) + 1;
      batches.set(key, batch);
      r.batch = batch;
    }
    return { rows, fours, maxBatch5 };
  }

  async function refreshActiveAccount(id, accounts = state.accounts) {
    const request = ++state.accountReqId;
    $("openShareBtn").disabled = true;
    closeShareModal();
    try {
      const [stats, archive] = id
        ? await Promise.all([api(`/api/accounts/${id}/stats`), loadArchive(id)])
        : [null, { rows: [] }];
      if (request !== state.accountReqId) return;
      if (id && stats.overall.total !== archive.rows.length) throw new Error("统计与明细数量不一致，请重新加载");
      // 全部加载成功后再一起提交账号、明细和展示数据，失败时保留原档案。
      const view = archive.rows.length
        ? buildArchiveView(accounts.find((a) => a.id === id), stats, archive) : null;
      Object.assign(state, { accounts, activeId: id, view, allPulls: archive.rows });
      renderAccounts();
      resetRecords();
      $("emptyStage").classList.toggle("hidden", Boolean(view));
      $("appMain").classList.toggle("hidden", !view);
      if (view) {
        renderHero();
        renderPoolsSection();
        renderCalendarView();
        loadPullsPage();
      }
      refreshBackupStatus();
    } finally {
      if (request === state.accountReqId) $("openShareBtn").disabled = !state.view;
    }
  }

  async function loadAccounts(preferId = null) {
    const res = await api("/api/accounts");
    const accounts = res.accounts || [];
    const next = accounts.find((a) => a.id === preferId)
      || accounts.find((a) => a.id === state.activeId) || accounts[0];
    await refreshActiveAccount(next?.id ?? null, accounts);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("sp_archive_theme", theme);
  }

  function openSyncModal(tab = "hesdk") {
    closeAccountDropdown();
    $("syncModal").classList.remove("hidden");
    switchModalTab(tab);
    if (tab === "hesdk") refreshHesdkDirHint();
    if (tab === "pac") refreshPacStatus();
    if (tab === "io") refreshBackupStatus();
    if (tab === "update") refreshUpdatePanel();
  }
  function closeSyncModal() { $("syncModal").classList.add("hidden"); }
  function switchModalTab(tab) {
    document.querySelectorAll(".modal-tab").forEach((b) => b.classList.toggle("active", b.dataset.modalTab === tab));
    document.querySelectorAll(".modal-pane").forEach((p) => p.classList.toggle("hidden", p.dataset.modalPane !== tab));
  }

  function setRegion(region) {
    const val = region === "global" ? "global" : "cn";
    state.newRegion = val;
    const hiddenInput = $("newRegion");
    if (hiddenInput) hiddenInput.value = val;
    document.querySelectorAll(".region-btn").forEach((btn) => {
      const active = btn.dataset.region === val;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  function formatFileSize(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function updateImportFileUI(file) {
    state.importFile = file || null;
    const zone = $("importDropZone");
    const nameEl = $("importFileName");
    if (!zone || !nameEl) return;
    if (file) {
      zone.classList.add("has-file");
      const sizeStr = file.size ? `（${formatFileSize(file.size)}）` : "";
      nameEl.textContent = `${file.name}${sizeStr}`;
      nameEl.title = file.name;
    } else {
      zone.classList.remove("has-file");
      nameEl.textContent = "点击选择或拖入 JSON / CSV 文件";
      nameEl.removeAttribute("title");
    }
  }

  function formatBackupTime(raw) {
    if (!raw) return "";
    const str = String(raw).trim();
    const localMatch = str.match(/^\d{4}-(\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?$/);
    if (localMatch) return `${localMatch[1]} ${localMatch[2]}`;
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      const pad = (n) => String(n).padStart(2, "0");
      return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    return str.slice(5, 16).replace("T", " ");
  }

  function renderBackupStatus(data) {
    const card = $("backupStatusCard");
    const textEl = $("backupStatusText");
    const subEl = $("backupStatusSub");
    const linkEl = $("backupLatestLink");
    const nowBtn = $("backupNowBtn");
    if (!card || !textEl || !subEl || !linkEl || !nowBtn) return;

    if (!data) {
      card.classList.add("hidden");
      return;
    }

    card.classList.remove("hidden");
    const enabled = data.enabled !== false;
    const rawDir = String(data.dir || "data/backups");
    const normParts = rawDir.replace(/\\/g, "/").split("/").filter(Boolean);
    const dir = normParts.length > 2 ? normParts.slice(-2).join("/") : rawDir;
    const items = Array.isArray(data.items) ? data.items : (Array.isArray(data.backups) ? data.backups : []);
    const count = Number(data.count ?? items.length);
    const latest = data.latest || items[0] || null;
    card.classList.toggle("is-disabled", !enabled);

    if (!enabled) {
      textEl.textContent = "自动备份未开启";
      subEl.textContent = latest && count > 0
        ? `已有 ${count} 份历史备份 · 最近 ${formatBackupTime(latest.created_at)}`
        : `备份目录 ${dir}`;
    } else if (latest) {
      const timeTxt = formatBackupTime(latest.created_at);
      textEl.textContent = `自动备份已开启 · 最近 ${timeTxt || "刚刚"}（共 ${count} 份）`;
      const recPart = latest.records !== undefined && latest.records !== null ? ` · ${latest.records} 条` : "";
      subEl.textContent = `${dir}${recPart}`;
    } else {
      textEl.textContent = "自动备份已开启";
      subEl.textContent = `同步 / 导入后自动备份至 ${dir}`;
    }

    if (latest && latest.filename) {
      linkEl.href = `/api/backups/${encodeURIComponent(latest.filename)}`;
      linkEl.setAttribute("download", latest.filename);
      linkEl.title = `下载最新备份 ${latest.filename}`;
      linkEl.classList.remove("hidden");
    } else {
      linkEl.removeAttribute("href");
      linkEl.removeAttribute("download");
      linkEl.classList.add("hidden");
    }

    nowBtn.disabled = state.backupBusy || !state.activeId;
    nowBtn.textContent = state.backupBusy ? "备份中…" : "立即备份";
  }

  async function refreshBackupStatus() {
    const card = $("backupStatusCard");
    if (!card) return;
    const reqId = ++state.backupReqId;
    const query = state.activeId ? `?account_id=${encodeURIComponent(String(state.activeId))}` : "";
    try {
      const data = await api(`/api/backups${query}`);
      if (reqId !== state.backupReqId) return;
      renderBackupStatus(data);
    } catch (err) {
      if (reqId !== state.backupReqId) return;
      card.classList.add("hidden");
    }
  }

  async function triggerBackupNow() {
    if (state.backupBusy) return;
    if (!state.activeId) {
      showToast("请先选择或创建档案");
      return;
    }
    const nowBtn = $("backupNowBtn");
    state.backupBusy = true;
    if (nowBtn) {
      nowBtn.disabled = true;
      nowBtn.textContent = "备份中…";
    }
    try {
      const res = await api("/api/backups/now", { method: "POST", body: { account_id: state.activeId } });
      const recTxt = res?.records !== undefined && res?.records !== null ? `（${res.records} 条记录）` : "";
      showToast(`已生成本机备份${recTxt}`);
      await refreshBackupStatus();
    } catch (err) {
      if (err.status === 404) {
        $("backupStatusCard")?.classList.add("hidden");
        showToast("当前服务未开启自动备份接口");
      } else {
        showToast(`立即备份失败：${err.message}`);
      }
    } finally {
      state.backupBusy = false;
      if (nowBtn) {
        nowBtn.disabled = !state.activeId;
        nowBtn.textContent = "立即备份";
      }
    }
  }

  async function refreshPacStatus() {
    try {
      const st = await api("/api/pac/status");
      $("pacStatusText").textContent = st.active ? `运行中：${st.pac_url}（已仅分流抽卡域名）` : "未开启（系统代理干净）";
    } catch (e) {
      $("pacStatusText").textContent = `状态查询失败：${e.message}`;
    }
  }

  async function readImportFile() {
    const file = state.importFile || $("importFile").files?.[0];
    if (!file) throw new Error("请先选择 JSON 或 CSV 文件");
    return await file.text();
  }

  function setSyncBusy(busy) {
    state.syncBusy = busy;
    $("hesdkConsentCheck").disabled = busy;
    $("hesdkSyncBtn").disabled = busy || !$("hesdkConsentCheck").checked;
    $("urlSyncBtn").disabled = busy;
  }

  function renderSyncProgress(prefix, info) {
    const wrap = $(`${prefix}Progress`);
    const stageEl = $(`${prefix}ProgressStage`);
    const pctEl = $(`${prefix}ProgressPct`);
    const fillEl = $(`${prefix}ProgressFill`);
    const metaEl = $(`${prefix}ProgressMeta`);
    if (!wrap) return;

    wrap.classList.remove("hidden", "is-done", "is-error");
    if (info.status === "done") wrap.classList.add("is-done");
    else if (info.status === "error") wrap.classList.add("is-error");

    const pct = Math.max(0, Math.min(100, Math.round(Number(info.percent ?? 0))));
    stageEl.textContent = info.stage || "正在同步…";
    pctEl.textContent = `${pct}%`;
    fillEl.dataset.progress = String(pct);

    metaEl.innerHTML = "";
    const parts = [];
    const poolName = info.pool_name || (info.pool_id ? POOL_META[String(info.pool_id)]?.name : "") || "";
    if (info.pool_total > 0 && info.pool_index > 0) {
      parts.push(`卡池 ${info.pool_index}/${info.pool_total}${poolName ? ` · ${poolName}` : ""}`);
    } else if (poolName) {
      parts.push(`卡池 ${poolName}`);
    }
    if (info.page > 0) parts.push(`第 ${info.page} 页`);
    if (info.fetched > 0) parts.push(`已获取 ${info.fetched} 条`);
    if (info.detail && !parts.length) parts.push(info.detail);
    else if (info.detail && (info.status === "done" || info.status === "error")) parts.push(info.detail);

    for (const txt of parts) {
      metaEl.appendChild(el("span", "", txt));
    }
  }

  async function runSyncWithProgress({ prefix, startPath, fallbackPath, body, startStage, successToast, formatResult }) {
    if (state.syncBusy) return;
    const box = $(`${prefix}Result`);
    box.classList.add("hidden");
    box.textContent = "";
    setSyncBusy(true);
    renderSyncProgress(prefix, { status: "running", percent: 2, stage: startStage, detail: "正在连接本机服务…" });

    let lastPercent = 2;
    try {
      let res = null;
      let started = null;
      try {
        started = await api(startPath, { method: "POST", body });
      } catch (err) {
        if (err.status === 404) {
          started = null;
        } else {
          throw err;
        }
      }

      if (started?.job_id) {
        const jobId = encodeURIComponent(started.job_id);
        while (true) {
          const job = await api(`/api/sync/jobs/${jobId}`);
          lastPercent = Math.max(0, Math.min(100, Number(job.percent ?? lastPercent)));
          renderSyncProgress(prefix, job);
          if (job.status === "done") {
            res = job.result || {};
            break;
          }
          if (job.status === "error") {
            const msg = typeof job.error === "string"
              ? job.error
              : (job.error?.message || job.detail || "同步失败");
            throw new Error(msg);
          }
          await sleep(220);
        }
      } else {
        lastPercent = 35;
        renderSyncProgress(prefix, { status: "running", percent: 35, stage: startStage, detail: "正在同步记录…" });
        res = await api(fallbackPath, { method: "POST", body });
      }

      const added = res?.merge?.added ?? 0;
      const dupes = res?.merge?.duplicates ?? 0;
      const errCount = Array.isArray(res?.errors) ? res.errors.length : 0;
      const stageText = errCount > 0 ? `部分同步完成（${errCount} 项失败）` : "同步完成";
      renderSyncProgress(prefix, {
        status: "done",
        percent: 100,
        stage: stageText,
        detail: `新增 ${added} 条，跳过重复 ${dupes} 条${errCount > 0 ? `，另有 ${errCount} 项失败` : ""}`,
      });
      box.classList.remove("hidden");
      box.textContent = JSON.stringify(formatResult(res), null, 2);
      showToast(errCount > 0 ? `${successToast}（${errCount} 项失败）` : successToast);
      await loadAccounts(res?.account?.id);
    } catch (err) {
      renderSyncProgress(prefix, {
        status: "error",
        percent: lastPercent,
        stage: "同步失败",
        detail: err.message,
      });
      box.classList.remove("hidden");
      box.textContent = `同步失败：${err.message}`;
      showToast(`同步失败：${err.message}`);
    } finally {
      setSyncBusy(false);
    }
  }

  /* 页面和长图只在档案加载时计算一次，联动查询保留原始单池序号。 */
  function displayEvent(ev, pid, hardPity) {
    // 歪金不重置 UP 保底；保留本轮 UP 保底累计(pity)与距上一金净间隔(gap)双维度。
    const gap = ev.gap ?? ev.pity;
    const gapIsLowerBound = Boolean(ev.gap_is_lower_bound);
    const pity = ev.pity ?? gap;
    const pityIsLowerBound = Boolean(ev.is_lower_bound);
    const gapText = `${gapIsLowerBound ? "≥" : ""}${gap}`;
    const pityText = `${pityIsLowerBound ? "≥" : ""}${pity}`;
    const isMotive = isMotiveItem(ev, pid);
    const cycle = ev.is_off ? ` · 本轮第 ${pityText} 抽歪常驻，不重置 UP 保底`
      : ev.is_up ? ` · 本轮 UP 保底共 ${pityText} 抽` : "";
    return {
      ...ev, isMotive,
      gap, gapIsLowerBound, gapText, pity, pityIsLowerBound, pityText,
      name: ev.item_name,
      hint: `${ev.item_name} (${ev.date}) · 第 ${ev.seq} 抽 · 出金间隔 ${gapText} 抽${cycle}`,
      progress: Math.min(100, Math.max(12, gap / hardPity * 100)),
      isUp: ev.is_up, isOff: ev.is_off,
      luckBadge: ev.is_off || pityIsLowerBound || pity > 30 ? "" : pity <= 15 ? "超欧" : "欧气",
      tagText: ev.is_up ? "限定五星" : ev.is_off ? "常驻五星 · 歪" : "常驻五星",
      dateShort: ev.date.slice(5, 16),
      cycleGroupId: "",
      avatarSrc: isMotive ? resolveMotiveArtwork(ev) : resolveCharBust(ev),
      avatarAdjust: getArtAdjust(
        isMotive ? "avatar_motive" : "avatar_char",
        isMotive ? resolveMotiveId(ev) : resolveCharId(ev)
      ),
    };
  }

  function enrichPoolCycles(p, pid) {
    if (!POOL_META[pid]?.hasUp) return;
    // 正序从首个歪金开始，到下一次 UP（含）为同一轮。
    let group = "";
    for (const ev of p.five_stars) {
      if (ev.is_off && !group) group = `${pid}-${ev.seq}`;
      ev.cycleGroupId = group;
      if (ev.is_up) group = "";
    }
  }

  function buildArchiveView(account, s, { rows, fours, maxBatch5 }) {
    const dates = [rows[rows.length - 1], rows[0]].map((r) => r.pulled_at.slice(0, 10));
    const allFives = [];
    for (const pid of ALL_POOLS) {
      const p = s.pools[pid];
      if (!p) continue;
      p.five_stars = p.five_stars.map((ev) => displayEvent(ev, pid, p.hard_pity));
      enrichPoolCycles(p, pid);
      for (const ev of p.five_stars) allFives.push({ ev, pid });
    }
    const { groups, totalKinds, limCount, stdCount } = buildRosterGroups(allFives);
    return {
      account, dates, dateSpan: dates.join(" ~ "),
      tier: tierForLuck(s.overall), tiers: LUCK_TIERS,
      latestChar: s.pools["2001"]?.five_stars.at(-1) || s.pools["1001"]?.five_stars.at(-1)
        || s.pools["4001"]?.five_stars.at(-1) || { item_key: "1501" },
      ...overviewMetrics(s, Object.values(fours).reduce((a, n) => a + n, 0)),
      badges: computeAchievementBadges(s.pools, allFives, groups, maxBatch5),
      rosterGroups: groups, totalKinds, limCount, stdCount,
      rosterSummary: `共 ${allFives.length} 条，其中限定五星 ${limCount} 条、常驻五星 ${stdCount} 条，共 ${totalKinds} 种。`,
      bridge: MAJOR_POOLS.filter((pid) => s.pools[pid]).map((pid) => bridgeInfo(s.pools[pid], POOL_META[pid].hasUp)),
      pools: buildPoolViews(s, fours),
      calendarPools: buildCalendarPools(s),
    };
  }

  function averagePity(events) {
    return events.length ? fmtNum(events.reduce((sum, ev) => sum + ev.pity, 0) / events.length) : "—";
  }

  function overviewMetrics(s, fourCount) {
    const ov = s.overall;

    const avg5 = ov.gold ? fmtNum(ov.total / ov.gold, 1) : "—";
    const rate5Str = ov.total ? fmtNum((ov.gold / ov.total) * 100, 2) : "—";
    const [upCharEv, upMotEv] = ["2001", "3001"].map((pid) =>
      (s.pools[pid]?.five_stars || []).filter((e) => e.is_up && !e.pityIsLowerBound));
    const avgUp = averagePity([...upCharEv, ...upMotEv]);
    const avgLimChar = averagePity(upCharEv);
    const avgLimMot = averagePity(upMotEv);

    const heroMetrics = [
      { k: "五星平均", v: avg5, u: avg5 === "—" ? "" : "抽" },
      { k: "UP 平均", v: avgUp, u: avgUp === "—" ? "" : "抽" },
      { k: "五星出率", v: rate5Str, u: rate5Str === "—" ? "" : "%" },
      { k: "五星", v: ov.gold, u: "" },
      { k: "四星", v: fourCount, u: "" },
      { k: "累计破幕", v: ov.total, u: "" },
    ];

    const stdKpis = [
      ["总抽卡数", ov.total, "抽"],
      ["五星数", ov.gold, "金"],
      ["五星出率", rate5Str, rate5Str === "—" ? "" : "%"],
      ["平均出金", avg5, avg5 === "—" ? "" : "抽"],
      ["每限定角色需", avgLimChar, avgLimChar === "—" ? "" : "抽"],
      ["每限定动机需", avgLimMot, avgLimMot === "—" ? "" : "抽"],
    ];

    return { heroMetrics, stdKpis };
  }

  function missingPrediction(p) {
    if (p.history_error) return "记录异常";
    if (p.is_lower_bound) return "含窗口截断下界";
    return "暂无法计算";
  }

  function selectorProgress(selector, divider = " / ") {
    return `${selector.is_lower_bound ? "≥" : ""}${selector.current}${divider}${selector.target}`;
  }

  function bridgeInfo(p, hasUp) {
    const rem = p.remaining;
    const rate = hasUp ? p.next_ten_up : p.next_ten;
    const percent = (r) => `${(r * 100).toFixed(1)}%`;
    const chance = rate == null ? "" : rate >= 0.1 ? `${Math.round(rate * 100)}%` : percent(rate);
    let rateTip = "";
    if (rate != null && p.next_ten != null) {
      rateTip = hasUp
        ? `下 10 抽出当期 UP ${percent(rate)} / 出任意五星 ${percent(p.next_ten)}（基础 0.4% UP + 0.4% 歪常驻，66 抽起进软保底）`
        : `下 10 抽出五星 ${percent(rate)}（基础 0.8%，66 抽起进软保底）`;
    }
    const hasActiveOff = Boolean(hasUp && p.current_pity != null && p.since_any != null && p.current_pity > p.since_any);
    return {
      name: p.name,
      sub: `已垫 ${p.is_lower_bound ? "≥" : ""}${p.current_pity ?? "—"} / ${p.hard_pity}${hasActiveOff ? ` · 距上金 ${p.since_any}` : ""}`,
      remain: rem == null ? "—" : `${p.is_lower_bound ? "≤" : ""}${rem}`,
      remainLabel: hasUp ? "距 UP 保底" : "距五星保底",
      progress: Math.min(100, (p.current_pity ?? 0) / p.hard_pity * 100),
      rateTip,
      footLeft: rate == null ? missingPrediction(p) : `再 10 抽出${hasUp ? " UP" : "五星"} ${chance}`,
      footRight: p.selector ? `启幕自荐 ${selectorProgress(p.selector)}`
        : rem == null ? "" : `至多 ${(rem * CRYSTALS_PER_PULL).toLocaleString()} 水晶`,
    };
  }

  function buildPoolViews(s, fours) {
    return ALL_POOLS.map((pid) => {
      const p = s.pools[pid];
      if (!p) return null;
      const meta = POOL_META[pid];
      const isMotivePool = meta.kind === "motive";
      const fallbackMid = DEFAULT_POOL_MOTIVE_ID[pid] || "12053001";
      const featuredMotive =
        [...p.five_stars].reverse().find((e) => e.is_up) ||
        p.five_stars[p.five_stars.length - 1] ||
        { item_key: fallbackMid };
      const motiveBanner = isMotivePool ? resolveMotivePair(featuredMotive, fallbackMid) : null;
      const charBanner = isMotivePool ? null : resolveCharGachaPortraitInfo(pid, p);
      const bannerSrc = isMotivePool
        ? (motiveBanner.frontSrc || "/assets/official/bg-2.jpg")
        : (charBanner.src || "/assets/official/bg-2.jpg");
      const bannerAdjust = isMotivePool
        ? getArtAdjust("pool_motive", motiveBanner.id)
        : getArtAdjust("pool_char", charBanner.id);

      const upEv = p.five_stars.filter((e) => (!meta.hasUp || e.is_up) && !e.pityIsLowerBound);
      const avgMain = upEv.length ? `${averagePity(upEv)} 抽` : "—";
      const pAvg = p.gold ? p.total / p.gold : null;
      const rate5 = p.total ? `${((p.gold / p.total) * 100).toFixed(2)}%` : "—";
      const pool4 = fours[pid];
      const avg4 = pool4 ? `${(p.total / pool4).toFixed(1)} 抽` : "—";
      let fourthLabel = "UP / 歪";
      let fourthVal = `${p.up} UP / ${p.off} 歪`;
      if (p.selector) {
        fourthLabel = "启幕自荐";
        fourthVal = selectorProgress(p.selector);
      } else if (p.limit) {
        fourthLabel = p.finished ? "状态" : "累计进度";
        fourthVal = p.finished ? "已落幕" : `${p.total} / ${p.limit}`;
      } else if (!meta.hasUp) {
        fourthLabel = "当前垫抽";
        fourthVal = `${p.is_lower_bound ? "≥" : ""}${p.current_pity ?? "—"} / ${p.hard_pity}`;
      }

      const cardKpis = meta.hasUp
        ? [[`${p.total} 抽`, "总抽卡"], [avgMain, pid === "3001" ? "每 UP 动机" : "每 UP 角色"], [rate5, "五星出率"]]
        : [[`${p.total} 抽`, "总抽卡"], [pAvg !== null ? `${pAvg.toFixed(1)} 抽` : "—", "平均出金"], [`${p.gold} 金`, "五星数"]];

      const showCurrent = !p.finished && p.current_pity !== null && p.current_pity !== undefined;
      const items = [...p.five_stars].reverse();
      if (showCurrent) {
        const hasOff = meta.hasUp && p.since_any != null && p.current_pity > p.since_any;
        const pityText = `${p.is_lower_bound ? "≥" : ""}${p.current_pity}`;
        const gap = hasOff ? p.since_any : p.current_pity;
        const prediction = p.remaining == null ? missingPrediction(p) : `距保底至多还需 ${p.remaining} 抽`;
        items.unshift({
          isCurrent: true, currentText: hasOff ? "距上金" : "当前", name: "当前进度",
          gapText: hasOff ? String(gap) : pityText,
          progress: Math.min(100, Math.max(14, gap / p.hard_pity * 100)),
          hint: hasOff ? `本轮已垫 ${pityText} 抽 · ${prediction}` : prediction,
        });
      }
      return {
        poolId: pid,
        name: p.name,
        badge: meta.badge,
        hasUp: meta.hasUp,
        hasAnyOff: p.off > 0,
        isMotive: isMotivePool,
        finished: Boolean(p.finished),
        total: p.total,
        limit: p.limit,
        bannerSrc,
        bannerId: isMotivePool ? motiveBanner.id : charBanner.id,
        backSrc: motiveBanner?.backSrc,
        bannerAdjust,
        statsRows: [
          [meta.hasUp ? "UP 平均" : "五星平均", avgMain],
          ["五星出率", rate5],
          ["四星平均", avg4],
          [fourthLabel, fourthVal],
        ],
        tier: tierForLuck(p),
        cardKpis,
        items,
      };
    }).filter(Boolean);

  }

  function buildCalendarPools(s) {
    const periodMap = new Map();
    for (const grp of s.periods || []) periodMap.set(`${grp.from}|${grp.pool_id}`, grp);
    const nowObj = new Date();
    const pad2 = (n) => String(n).padStart(2, "0");
    const nowStamp = `${nowObj.getFullYear()}-${pad2(nowObj.getMonth() + 1)}-${pad2(nowObj.getDate())} ${pad2(nowObj.getHours())}:${pad2(nowObj.getMinutes())}:${pad2(nowObj.getSeconds())}`;
    let activePeriodIdx = PERIOD_SCHEDULE.findIndex((per) => per.current);
    if (activePeriodIdx < 0) {
      for (let i = PERIOD_SCHEDULE.length - 1; i >= 0; i -= 1) {
        if (PERIOD_SCHEDULE[i].from <= nowStamp) {
          activePeriodIdx = i;
          break;
        }
      }
    }

    return ALL_POOLS.map((pid) => {
      const meta = POOL_META[pid];
      const p = s.pools[pid];
      if (!meta || !p) return null;
      const hardPity = p.hard_pity || meta.hard || 80;
      const isMotive = meta.kind === "motive";
      const hasActiveOff = Boolean(meta.hasUp && !p.finished && p.current_pity != null && p.since_any != null && p.current_pity > p.since_any);
      const summaryRight = p.finished
        ? `共 ${p.total} 抽 · 已落幕`
        : (p.current_pity != null
          ? `共 ${p.total} 抽 · 当前垫 ${p.is_lower_bound ? "≥" : ""}${p.current_pity}${hasActiveOff ? `（距上金 ${p.since_any}）` : ""}`
          : `共 ${p.total} 抽`);

      const blocks = [];
      if (meta.hasUp) {
        let cumPulls = periodMap.get(`null|${pid}`)?.total || 0;
        let lastUpSeq = 0;
        let lastAnySeq = 0;
        let eventIdx = 0;
        const pityText = (value) => `${p.lower_bound && !lastUpSeq ? "≥" : ""}${value}`;
        // 统计接口的 seq 为单池累计序号；按时间顺序消费事件，跨档继承至下一次 UP。
        const periodEntries = PERIOD_SCHEDULE.map((per, idx) => {
          const nextFrom = PERIOD_SCHEDULE[idx + 1]?.from || "9999-12-31 23:59:59";
          const isCurrent = idx === activePeriodIdx;
          const isFuture = idx > activePeriodIdx && activePeriodIdx >= 0;
          const cfg = per[pid] || { title: "未公布", up: "待定" };
          const grp = periodMap.get(`${per.from}|${pid}`);
          const totalInPeriod = grp ? grp.total : 0;
          const evs = [];
          while (eventIdx < p.five_stars.length && p.five_stars[eventIdx].date < per.from) {
            const ev = p.five_stars[eventIdx++];
            lastAnySeq = ev.seq;
            if (ev.is_up) lastUpSeq = ev.seq;
          }
          const startPity = pityText(cumPulls - lastUpSeq);
          cumPulls += totalInPeriod;
          while (eventIdx < p.five_stars.length && p.five_stars[eventIdx].date < nextFrom) {
            const ev = p.five_stars[eventIdx++];
            evs.push(ev);
            lastAnySeq = ev.seq;
            if (ev.is_up) lastUpSeq = ev.seq;
          }
          const endPity = cumPulls - lastUpSeq;
          const endSinceAny = cumPulls - lastAnySeq;
          const carryHasOff = endPity > 0 && endPity > endSinceAny;
          return {
            isCurrent,
            isFuture,
            boundaryOnly: Boolean(per.boundaryOnly),
            cfg,
            from: per.from,
            until: nextFrom,
            dateRange: formatPeriodDateRange(per.from, PERIOD_SCHEDULE[idx + 1]?.from || ""),
            totalInPeriod,
            startPity,
            carryText: endPity > 0
              ? (carryHasOff ? `距上金 ${endSinceAny} · 已垫 ${pityText(endPity)}` : `已垫 ${pityText(endPity)} 抽`)
              : "",
            evs,
            upCount: grp?.up ?? 0,
            offCount: grp?.off ?? 0,
          };
        });
        const visiblePeriods = periodEntries.filter((e) => !e.boundaryOnly || e.totalInPeriod > 0);
        const activeOrPast = visiblePeriods.filter((e) => e.isCurrent || e.totalInPeriod > 0).reverse();
        const upcomingList = visiblePeriods.filter((e) => !e.isCurrent && e.totalInPeriod === 0);
        for (const entry of [...activeOrPast, ...upcomingList]) {
          const isUpcoming = entry.isFuture && entry.totalInPeriod === 0;
          const art = resolvePeriodArtwork(pid, entry.cfg.up);
          const metaItems = entry.totalInPeriod > 0
            ? [`起垫 ${entry.startPity}`, `出金 ${entry.offCount > 0 ? `${entry.upCount} UP · ${entry.offCount} 歪` : `${entry.upCount} UP`}`]
            : (entry.isCurrent ? ["本档期暂未破幕"] : []);
          blocks.push({
            title: entry.cfg.title,
            from: entry.from,
            until: entry.until,
            up: entry.cfg.up || "待定",
            dateRange: entry.dateRange,
            statusLabel: entry.isCurrent ? "当期" : (isUpcoming ? "预告" : ""),
            statusKind: entry.isCurrent ? "now" : (isUpcoming ? "upcoming" : ""),
            tone: pickCalendarBannerTone(pid, entry.cfg.up, isUpcoming),
            artSrc: art.artSrc,
            artId: art.id,
            backSrc: art.backSrc,
            artAdjust: getArtAdjust(art.isMotive ? "calendar_motive" : "calendar_char", art.id),
            isMotiveArt: art.isMotive,
            metaPrimary: entry.totalInPeriod > 0 ? `合计 ${entry.totalInPeriod} 抽` : `UP ${entry.cfg.up || "待定"}`,
            metaItems,
            totalInPeriod: entry.totalInPeriod,
            carryText: entry.carryText,
            rows: entry.evs,
          });
        }
      } else {
        const artInfo = isMotive
          ? (() => {
              const pair = resolveMotivePair(
                p.five_stars[p.five_stars.length - 1] || { item_key: DEFAULT_POOL_MOTIVE_ID[pid] },
                DEFAULT_POOL_MOTIVE_ID[pid]
              );
              return { src: pair.frontSrc, backSrc: pair.backSrc, id: pair.id };
            })()
          : resolveCharGachaPortraitInfo(pid, p);
        const artSrc = artInfo.src;
        const metaItems = [];
        if (p.total > 0) {
          if (p.selector) metaItems.push(`启幕自荐 ${selectorProgress(p.selector, "/")}`);
          metaItems.push(`出金 ${p.gold} 金`);
        }
        blocks.push({
          title: p.name,
          dateRange: p.limit ? `限 ${p.limit} 抽` : "常驻开放",
          statusLabel: p.finished ? "已落幕" : (p.limit ? "进行中" : ""),
          statusKind: p.finished ? "upcoming" : (p.limit ? "now" : ""),
          tone: pickCalendarBannerTone(pid, "", false),
          artSrc,
          artId: artInfo.id,
          backSrc: artInfo.backSrc,
          artAdjust: getArtAdjust(isMotive ? "calendar_motive" : "calendar_char", artInfo.id),
          isMotiveArt: isMotive,
          metaPrimary: p.total > 0 ? `合计 ${p.total} 抽` : "暂未破幕",
          metaItems,
          totalInPeriod: p.total,
          carryText: !p.finished && p.current_pity > 0 ? `已垫 ${p.is_lower_bound ? "≥" : ""}${p.current_pity} 抽` : "",
          rows: p.five_stars,
        });
      }
      return {
        poolId: pid,
        name: meta.name,
        badge: meta.badge,
        hasUp: meta.hasUp,
        isMotive,
        hardPity,
        total: p.total,
        finished: Boolean(p.finished),
        summaryRight,
        blocks,
      };
    }).filter(Boolean);

  }

  /* ---------- 离线长图分享 ---------- */
  function syncShareControlUI() {
    document.querySelectorAll("[data-share-mode]").forEach((b) => {
      const active = b.dataset.shareMode === state.shareMode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-share-rev-art]").forEach((b) => {
      const active = b.dataset.shareRevArt === state.shareRevArtMode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-share-layout]").forEach((b) => {
      const active = b.dataset.shareLayout === state.shareStdLayout;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-share-theme]").forEach((b) => {
      const active = b.dataset.shareTheme === state.shareTheme;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    $("shareRevArtGroup")?.classList.toggle("hidden", state.shareMode !== "revelation");
    $("shareStdLayoutGroup").classList.toggle("hidden", state.shareMode !== "standard");
    $("shareHideBeginner").checked = state.shareHideBeginner;
    $("shareMaskUid").checked = state.shareHideUid;
  }

  function setShareReady(ready) {
    $("shareCopyBtn").disabled = !ready;
    $("shareDownloadBtn").disabled = !ready;
    $("sharePreviewCanvas").classList.toggle("hidden", !ready);
  }

  function snapshotLiveMotiveSides() {
    const sides = {};
    document.querySelectorAll("#poolTrack .pool-card-motive[data-pool-id]").forEach((card) => {
      const pid = card.dataset.poolId;
      const backImg = card.querySelector(".motive-layer-back");
      if (!pid || !backImg) return;
      const op = Number.parseFloat(window.getComputedStyle(backImg).opacity);
      sides[pid] = Number.isFinite(op) && op >= 0.5 ? "back" : "front";
    });
    return sides;
  }

  function resolveShareHeroArt(revArtMode) {
    const targetItem = state.heroChar || { item_key: "1501" };
    const isMotive = isMotiveItem(targetItem, state.heroPoolId);
    const wantAlt = revArtMode === "back"
      ? true
      : (revArtMode === "front" ? false : state.heroArtMode === "portrait");
    const normalSrc = isMotive
      ? resolveMotiveArtwork(targetItem, "")
      : resolveCharNormalIllustration(targetItem);
    const altSrc = isMotive
      ? resolveMotiveBackArtwork(targetItem)
      : resolveCharPortraitIllustration(targetItem, resolveCharId(targetItem) || "1501");
    const useAlt = Boolean(wantAlt && altSrc);
    const src = useAlt ? altSrc : (normalSrc || altSrc || null);
    const kind = isMotive
      ? (useAlt ? "motive-back" : "motive-front")
      : (useAlt ? "portrait" : "normal");
    const slot = isMotive ? "hero_motive" : (useAlt ? "hero_portrait" : "hero_normal");
    const assetId = isMotive ? (resolveMotiveId(targetItem) || "") : (resolveCharId(targetItem) || "1501");
    return { src, kind, adjust: getArtAdjust(slot, assetId) };
  }

  async function renderSharePreview() {
    setShareReady(false);
    if (!state.view || !window.SilverPalaceShare) return;
    const seq = ++state.shareRenderSeq;
    const loading = $("shareLoadingNote");
    const meta = $("shareMetaText");
    loading.classList.remove("hidden");
    meta.textContent = "渲染中…";
    try {
      const revArtMode = state.shareRevArtMode || "follow";
      const heroArt = state.shareMode === "revelation" ? resolveShareHeroArt(revArtMode) : null;
      const heroImageSrc = heroArt?.src || null;
      const pools = state.shareMode === "revelation"
        ? (state.view.pools || []).map((p) => {
            if (!p.isMotive || !p.backSrc) return p;
            const liveSide = state.shareMotiveLiveSides?.[p.poolId] || "front";
            const useBack = revArtMode === "back" ? true : (revArtMode === "front" ? false : liveSide === "back");
            return useBack ? { ...p, bannerSrc: p.backSrc } : p;
          })
        : state.view.pools;
      const payload = { ...state.view, pools, heroImageSrc, heroArt };
      const canvas = $("sharePreviewCanvas");
      const dim = await window.SilverPalaceShare.renderPoster(canvas, payload, {
        mode: state.shareMode,
        stdLayout: state.shareStdLayout,
        theme: state.shareTheme,
        hideUid: state.shareHideUid,
        hideBeginner: state.shareHideBeginner,
        isCurrent: () => seq === state.shareRenderSeq,
      });
      if (seq !== state.shareRenderSeq) return;
      meta.textContent = `${dim.width} × ${dim.height} px · 2× PNG`;
      setShareReady(true);
    } catch (err) {
      if (seq !== state.shareRenderSeq) return;
      meta.textContent = "生成失败";
      showToast(`长图渲染失败：${err.message}`);
    } finally {
      if (seq === state.shareRenderSeq) loading.classList.add("hidden");
    }
  }

  function openShareModal() {
    if (!state.view) {
      showToast("请先同步或导入破幕记录后再生成分享长图");
      return;
    }
    closeAccountDropdown();
    state.shareTheme = document.documentElement.dataset.theme === "paper" ? "paper" : "noir";
    state.shareRevArtMode = "follow";
    state.shareMotiveLiveSides = snapshotLiveMotiveSides();
    syncShareControlUI();
    $("shareModal").classList.remove("hidden");
    renderSharePreview();
  }

  function closeShareModal() {
    state.shareRenderSeq++;
    setShareReady(false);
    $("shareModal").classList.add("hidden");
  }

  async function downloadSharePng() {
    const canvas = $("sharePreviewCanvas");
    if (!canvas || !canvas.width || !window.SilverPalaceShare) return;
    try {
      const blob = await window.SilverPalaceShare.canvasToBlob(canvas);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const modeSlug = state.shareMode === "standard"
        ? `standard-${state.shareStdLayout}`
        : (state.shareMode === "calendar" ? "calendar" : "revelation");
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      a.href = url;
      a.download = `silver-palace-${modeSlug}-${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast("高清分享长图已开始保存");
    } catch (err) {
      showToast(`保存失败：${err.message}`);
    }
  }

  async function copySharePng() {
    const canvas = $("sharePreviewCanvas");
    if (!canvas || !canvas.width || !window.SilverPalaceShare) return;
    if (!navigator.clipboard || typeof window.ClipboardItem === "undefined") {
      showToast("当前浏览器不支持剪贴板图片写入，请点击「保存长图 PNG」");
      return;
    }
    try {
      const blob = await window.SilverPalaceShare.canvasToBlob(canvas);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      showToast("长图已复制到剪贴板，可直接粘贴分享");
    } catch {
      showToast("剪贴板写入受限，请直接点击「保存长图 PNG」");
    }
  }

  function bindEvents() {
    initRecordFilters();
    const dropdown = $("accountDropdown");
    const trigger = $("accountTrigger");
    const menu = $("accountMenu");

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.dropdownOpen) closeAccountDropdown();
      else openAccountDropdown();
    });

    const handleDropdownKeydown = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!state.dropdownOpen) openAccountDropdown();
        else updateDropdownFocus(state.dropdownFocusIdx + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!state.dropdownOpen) openAccountDropdown();
        else updateDropdownFocus(state.dropdownFocusIdx - 1);
      } else if (e.key === "Home" && state.dropdownOpen) {
        e.preventDefault();
        updateDropdownFocus(0);
      } else if (e.key === "End" && state.dropdownOpen) {
        e.preventDefault();
        updateDropdownFocus(state.accounts.length - 1);
      } else if ((e.key === "Enter" || e.key === " ") && state.dropdownOpen) {
        const opts = menu.querySelectorAll(".dropdown-option");
        const focused = opts[state.dropdownFocusIdx];
        if (focused) {
          e.preventDefault();
          selectAccountById(focused.dataset.accountId);
        }
      } else if (e.key === "Escape" && state.dropdownOpen) {
        e.preventDefault();
        closeAccountDropdown(true);
      } else if (e.key === "Tab" && state.dropdownOpen) {
        closeAccountDropdown();
      }
    };
    trigger.addEventListener("keydown", handleDropdownKeydown);
    menu.addEventListener("keydown", handleDropdownKeydown);

    document.addEventListener("click", (e) => {
      if (state.dropdownOpen && dropdown && !dropdown.contains(e.target)) {
        closeAccountDropdown();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (state.dropdownOpen) {
        closeAccountDropdown(true);
      } else if ($("dirPickerModal") && !$("dirPickerModal").classList.contains("hidden")) {
        closeDirPickerModal();
      } else if ($("updatePromptModal") && !$("updatePromptModal").classList.contains("hidden")) {
        closeUpdatePromptModal(true);
      } else if (!$("shareModal").classList.contains("hidden")) {
        closeShareModal();
      } else if (!$("syncModal").classList.contains("hidden")) {
        closeSyncModal();
      }
    });

    $("uidPrivacyBtn")?.addEventListener("click", () => {
      applyUidPrivacy(!state.hideUid);
    });
    $("themeToggleBtn").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "paper" ? "noir" : "paper");
    });
    $("heroArtToggle").addEventListener("click", () => {
      const nextMode = state.heroArtMode === "portrait" ? "normal" : "portrait";
      setHeroIllustration(state.heroChar, nextMode, { animate: true, poolId: state.heroPoolId });
    });
    $("poolPrevBtn").addEventListener("click", () => {
      const btn = $("poolPrevBtn");
      triggerArrowBounce(btn);
      updatePoolCarousel(state.poolSlide - 1);
    });
    $("poolNextBtn").addEventListener("click", () => {
      const btn = $("poolNextBtn");
      triggerArrowBounce(btn);
      updatePoolCarousel(state.poolSlide + 1);
    });
    $("calPrevBtn").addEventListener("click", () => {
      const btn = $("calPrevBtn");
      triggerArrowBounce(btn);
      updateCalCarousel(state.calSlide - 1);
    });
    $("calNextBtn").addEventListener("click", () => {
      const btn = $("calNextBtn");
      triggerArrowBounce(btn);
      updateCalCarousel(state.calSlide + 1);
    });
    window.addEventListener("resize", () => {
      updatePoolCarousel(state.poolSlide);
      updateCalCarousel(state.calSlide);
    }, { passive: true });
    $("openSyncBtn").addEventListener("click", () => openSyncModal("hesdk"));
    $("openShareBtn").addEventListener("click", openShareModal);
    $("closeShareBtn").addEventListener("click", closeShareModal);
    $("shareModal").addEventListener("click", (e) => { if (e.target === $("shareModal")) closeShareModal(); });
    document.querySelectorAll("[data-share-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        state.shareMode = b.dataset.shareMode;
        syncShareControlUI();
        renderSharePreview();
      });
    });
    document.querySelectorAll("[data-share-rev-art]").forEach((b) => {
      b.addEventListener("click", () => {
        state.shareRevArtMode = b.dataset.shareRevArt;
        if (state.shareRevArtMode === "follow") {
          state.shareMotiveLiveSides = snapshotLiveMotiveSides();
        }
        syncShareControlUI();
        renderSharePreview();
      });
    });
    document.querySelectorAll("[data-share-layout]").forEach((b) => {
      b.addEventListener("click", () => {
        state.shareStdLayout = b.dataset.shareLayout;
        localStorage.setItem("sp_archive_std_layout", state.shareStdLayout);
        syncShareControlUI();
        renderSharePreview();
      });
    });
    document.querySelectorAll("[data-share-theme]").forEach((b) => {
      b.addEventListener("click", () => {
        state.shareTheme = b.dataset.shareTheme;
        syncShareControlUI();
        renderSharePreview();
      });
    });
    $("shareHideBeginner").addEventListener("change", (e) => {
      state.shareHideBeginner = Boolean(e.target.checked);
      localStorage.setItem("sp_archive_share_hide_beginner", state.shareHideBeginner ? "1" : "0");
      renderSharePreview();
    });
    $("shareMaskUid").addEventListener("change", (e) => {
      state.shareHideUid = Boolean(e.target.checked);
      renderSharePreview();
    });
    $("shareDownloadBtn").addEventListener("click", downloadSharePng);
    $("shareCopyBtn").addEventListener("click", copySharePng);
    $("emptyHesdkBtn").addEventListener("click", () => openSyncModal("hesdk"));
    $("emptyPacBtn").addEventListener("click", () => openSyncModal("pac"));
    $("emptyImportBtn").addEventListener("click", () => openSyncModal("io"));
    $("closeSyncBtn").addEventListener("click", closeSyncModal);
    $("syncModal").addEventListener("click", (e) => { if (e.target === $("syncModal")) closeSyncModal(); });
    document.querySelectorAll(".modal-tab").forEach((b) => {
      b.addEventListener("click", () => {
        switchModalTab(b.dataset.modalTab);
        if (b.dataset.modalTab === "hesdk") refreshHesdkDirHint();
        if (b.dataset.modalTab === "pac") refreshPacStatus();
        if (b.dataset.modalTab === "io") refreshBackupStatus();
        if (b.dataset.modalTab === "update") refreshUpdatePanel();
      });
    });

    const regionBtns = Array.from(document.querySelectorAll(".region-btn"));
    regionBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => setRegion(btn.dataset.region));
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const next = regionBtns[(idx + (e.key === "ArrowRight" ? 1 : -1) + regionBtns.length) % regionBtns.length];
          setRegion(next.dataset.region);
          next.focus();
        }
      });
    });

    const importFileInput = $("importFile");
    const importDropZone = $("importDropZone");
    importFileInput.addEventListener("change", () => {
      updateImportFileUI(importFileInput.files?.[0] || null);
    });
    ["dragenter", "dragover"].forEach((evt) => {
      importDropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        importDropZone.classList.add("is-dragover");
      });
    });
    importDropZone.addEventListener("dragleave", (e) => {
      if (!importDropZone.contains(e.relatedTarget)) {
        importDropZone.classList.remove("is-dragover");
      }
    });
    importDropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      importDropZone.classList.remove("is-dragover");
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!/\.(json|csv|txt)$/i.test(file.name)) {
        showToast("仅支持拖入 JSON / CSV / TXT 备份文件");
        return;
      }
      try {
        const dt = new DataTransfer();
        dt.items.add(file);
        importFileInput.files = dt.files;
      } catch {
        // 浏览器不允许写入 input.files 时仍由 state.importFile 持有文件对象
      }
      updateImportFileUI(file);
      showToast(`已选择：${file.name}（点击「预演去重」或「确认导入」）`);
    });

    $("backupNowBtn").addEventListener("click", triggerBackupNow);
    $("hesdkPickDirBtn")?.addEventListener("click", () => {
      openDirPickerModal($("hesdkGameRoot").value.trim() || null);
    });
    $("hesdkGameRoot")?.addEventListener("input", () => {
      if (!$("hesdkGameRoot").value.trim()) void refreshHesdkDirHint();
    });
    $("closeDirPickerBtn")?.addEventListener("click", closeDirPickerModal);
    $("dirPickerCancelBtn")?.addEventListener("click", closeDirPickerModal);
    $("dirPickerModal")?.addEventListener("click", (e) => {
      if (e.target === $("dirPickerModal")) closeDirPickerModal();
    });
    $("dirPickerUpBtn")?.addEventListener("click", () => {
      if (state.dirPicker?.parent) loadDirPicker(state.dirPicker.parent);
    });
    $("dirPickerConfirmBtn")?.addEventListener("click", () => {
      const info = state.dirPicker?.inspection;
      const chosen = info?.path || state.dirPicker?.current || "";
      if (!chosen) return;
      applyPickedGameDir(chosen, info);
      closeDirPickerModal();
    });
    $("hesdkConsentCheck").addEventListener("change", (e) => {
      $("hesdkSyncBtn").disabled = state.syncBusy || !e.target.checked;
    });
    $("hesdkSyncBtn").addEventListener("click", () => runSyncWithProgress({
      prefix: "hesdk",
      startPath: "/api/sync/hesdk/start",
      fallbackPath: "/api/sync/hesdk",
      body: { consent: true, account_id: null, game_root: $("hesdkGameRoot").value.trim() || null },
      startStage: "正在读取本地 HeSDK 登录态…",
      successToast: "HeSDK 同步完成",
      formatResult: (res) => ({ account: res.account, merge: res.merge, errors: res.errors }),
    }));
    $("pacStartBtn").addEventListener("click", async () => {
      try { await api("/api/pac/start", { method: "POST" }); await refreshPacStatus(); showToast("已开启单域名零证书 PAC 阻断"); }
      catch (err) { showToast(`开启失败：${err.message}`); }
    });
    $("pacStopBtn").addEventListener("click", async () => {
      try { await api("/api/pac/stop", { method: "POST" }); await refreshPacStatus(); showToast("已停止 PAC 并恢复系统代理"); }
      catch (err) { showToast(`停止失败：${err.message}`); }
    });
    $("urlSyncBtn").addEventListener("click", () => {
      const rawText = $("urlInput").value;
      const hasRoleId = /(?:[?&]|&amp;)role_id=[^&\s"']+/.test(rawText);
      runSyncWithProgress({
        prefix: "url",
        startPath: "/api/sync/url/start",
        fallbackPath: "/api/sync/url",
        body: { text: rawText, account_id: hasRoleId ? null : state.activeId },
        startStage: "正在解析链接并拉取记录…",
        successToast: "链接记录拉取完成",
        formatResult: (res) => ({ account: res.account, url_count: res.url_count, merge: res.merge, errors: res.errors }),
      });
    });
    const doImport = async (preview) => {
      const box = $("importResult");
      box.classList.remove("hidden");
      try {
        const raw = await readImportFile();
        const res = await api("/api/import", {
          method: "POST",
          body: { account_id: state.activeId || null, format: "auto", preview, data: raw },
        });
        box.textContent = JSON.stringify(res, null, 2);
        if (!preview) {
          if (res.account?.id) state.activeId = res.account.id;
          showToast(`导入成功：新增 ${res.added} 条，跳过重复 ${res.duplicates} 条`);
          await loadAccounts(state.activeId);
        }
      } catch (err) { box.textContent = `导入失败：${err.message}`; }
    };
    $("importPreviewBtn").addEventListener("click", () => doImport(true));
    $("importCommitBtn").addEventListener("click", () => doImport(false));
    const doExport = (fmt) => {
      if (!state.activeId) return showToast("请先选择或创建档案");
      window.location.href = `/api/export?account_id=${state.activeId}&format=${fmt}`;
    };
    $("expNativeBtn").addEventListener("click", () => doExport("native"));
    $("expToolkitBtn").addEventListener("click", () => doExport("toolkit_v1.1"));
    $("expCsvBtn").addEventListener("click", () => doExport("csv"));
    $("createAcctBtn").addEventListener("click", async () => {
      try {
        const region = $("newRegion")?.value || state.newRegion || "cn";
        const created = await api("/api/accounts", { method: "POST", body: { uid: $("newUid").value.trim(), region, note: $("newNote").value.trim() } });
        $("newUid").value = ""; $("newNote").value = ""; showToast("已创建新档案"); await loadAccounts(created.id);
      } catch (err) { showToast(`创建失败：${err.message}`); }
    });
    $("deleteAcctBtn").addEventListener("click", async () => {
      if (!state.activeId || !window.confirm("确认删除当前档案及所有本地记录？")) return;
      try {
        await api(`/api/accounts/${state.activeId}`, { method: "DELETE" });
        await refreshActiveAccount(null, state.accounts.filter((a) => a.id !== state.activeId));
        showToast("档案已删除");
        await loadAccounts();
      } catch (err) { showToast(`删除失败：${err.message}`); }
    });

    const reloadAfterUpdate = async () => {
      await refreshCatalog();
      try { state.assets = await api("/api/local-assets/index"); }
      catch { state.assets = { available: false, categories: {} }; }
      await refreshUpdatePanel();
      if (state.activeId) await loadAccounts(state.activeId);
    };
    state.reloadAfterUpdate = reloadAfterUpdate;

    $("closeUpdatePromptBtn")?.addEventListener("click", () => closeUpdatePromptModal(true));
    $("updatePromptCancelBtn")?.addEventListener("click", () => closeUpdatePromptModal(true));
    $("updatePromptModal")?.addEventListener("click", (e) => {
      if (e.target === $("updatePromptModal")) closeUpdatePromptModal(true);
    });
    $("updatePromptConfirmBtn")?.addEventListener("click", handleUpdatePromptConfirm);

    const packInput = $("updatePackFile");
    const packDropZone = $("updatePackDropZone");
    if (packInput && packDropZone) {
      packInput.addEventListener("change", () => updatePackFileUI(packInput.files?.[0] || null));
      ["dragenter", "dragover"].forEach((evt) => {
        packDropZone.addEventListener(evt, (e) => {
          e.preventDefault(); e.stopPropagation(); packDropZone.classList.add("is-dragover");
        });
      });
      packDropZone.addEventListener("dragleave", (e) => {
        if (!packDropZone.contains(e.relatedTarget)) packDropZone.classList.remove("is-dragover");
      });
      packDropZone.addEventListener("drop", (e) => {
        e.preventDefault(); e.stopPropagation(); packDropZone.classList.remove("is-dragover");
        const f = e.dataTransfer?.files?.[0];
        if (!f) return;
        if (!/\.(sppack|bin|zip|json)$/i.test(f.name)) {
          showToast("仅支持 .sppack / .bin / .zip / catalog.json 更新包");
          return;
        }
        updatePackFileUI(f);
        showToast(`已选择更新包：${f.name}`);
      });
    }

    $("updateSaveCfgBtn")?.addEventListener("click", async () => {
      const box = $("updateRemoteResult");
      box.classList.remove("hidden");
      try {
        const body = { origins: parseOriginLines() };
        const passVal = $("updatePassphraseInput")?.value;
        if (passVal !== undefined && passVal !== "") body.passphrase = passVal;
        await api("/api/updates/config", { method: "POST", body });
        if ($("updatePassphraseInput")) $("updatePassphraseInput").value = "";
        box.textContent = "设置已保存";
        await refreshUpdatePanel();
        showToast("设置已保存");
      } catch (err) { box.textContent = `保存失败：${err.message}`; }
    });

    $("updateCheckBtn")?.addEventListener("click", async () => {
      const box = $("updateRemoteResult");
      box.classList.remove("hidden");
      box.textContent = "正在检查更新…";
      try {
        const origins = parseOriginLines();
        const res = await api("/api/updates/check", { method: "POST", body: origins.length ? { origins } : {} });
        if (!res.has_update) {
          box.textContent = `已是最新版本（${String(res.updated_at || "").slice(0, 10) || "最新"}）`;
          showToast("已是最新版本");
        } else {
          const sizeText = res.pending_bytes
            ? (res.pending_bytes >= 1024 * 1024
                ? `，约 ${(res.pending_bytes / 1024 / 1024).toFixed(1)} MB`
                : `，约 ${Math.max(1, Math.round(res.pending_bytes / 1024))} KB`)
            : "";
          const parts = [];
          if (res.catalog_pending) parts.push("图鉴数据");
          if (res.pending_asset_count) parts.push(`素材 ${res.pending_asset_count} 项`);
          box.textContent = `发现可用更新：${parts.join("、") || "有新内容"}${sizeText}`;
          showToast("发现可用更新");
        }
      } catch (err) { box.textContent = `检查失败：${err.message}`; }
    });

    $("updateApplyBtn")?.addEventListener("click", async () => {
      const box = $("updateRemoteResult");
      box.classList.remove("hidden");
      box.textContent = "正在更新，请稍候…";
      try {
        const body = {};
        const origins = parseOriginLines();
        if (origins.length) body.origins = origins;
        const passVal = $("updatePassphraseInput")?.value;
        if (passVal) body.passphrase = passVal;
        const res = await api("/api/updates/apply", { method: "POST", body });
        const summary = res.catalog_updated || res.assets_updated
          ? `更新完成：图鉴${res.catalog_updated ? "已更新" : "无变化"}，素材 +${res.assets_updated}`
          : "已是最新版本，无需更新";
        box.textContent = summary;
        await reloadAfterUpdate();
        showToast(summary);
      } catch (err) { box.textContent = `更新失败：${err.message}`; }
    });

    $("updateImportBtn")?.addEventListener("click", async () => {
      const box = $("updateLocalResult");
      box.classList.remove("hidden");
      const file = state.updatePackFile || $("updatePackFile")?.files?.[0];
      if (!file) { box.textContent = "请先选择本地更新包"; return; }
      box.textContent = "正在导入…";
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const body = { data_b64: bytesToBase64(buf) };
        const passVal = $("updatePassphraseInput")?.value;
        if (passVal) body.passphrase = passVal;
        const res = await api("/api/updates/import", { method: "POST", body });
        const summary = `导入完成：素材 +${res.assets_updated}${res.upgraded_records ? `，补全记录 ${res.upgraded_records} 条` : ""}`;
        box.textContent = summary;
        await reloadAfterUpdate();
        showToast(summary);
      } catch (err) { box.textContent = `导入失败：${err.message}`; }
    });
    const showcase = $("heroRosterGrid").parentElement;
    showcase.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse") $("rosterHistory").hidden = true;
    });
    $("heroRosterGrid").addEventListener("scroll", () => { $("rosterHistory").hidden = true; });
    showcase.addEventListener("keydown", (e) => {
      if (e.key === "Escape") $("rosterHistory").hidden = true;
    });
    document.addEventListener("click", (e) => {
      if (!showcase.contains(e.target)) $("rosterHistory").hidden = true;
    });
    $("resetRecords").addEventListener("click", () => openRecords());
    $("recordSearch").addEventListener("input", (e) => {
      if (state.pulls.scope?.seq) state.pulls.scope = null;
      Object.assign(state.pulls, { search: e.target.value, itemKey: "", page: 1 });
      loadPullsPage();
    });
    function turnPage(delta) {
      state.pulls.page += delta;
      loadPullsPage();
      $("records").scrollIntoView({ behavior: "instant" });
    }
    $("prevPageBtn").addEventListener("click", () => turnPage(-1));
    $("nextPageBtn").addEventListener("click", () => turnPage(1));

    const sectionIds = ["overview", "revelation", "calendar", "records"];
    window.addEventListener("scroll", () => {
      let current = "overview";
      for (const id of sectionIds) {
        const node = $(id);
        if (node && node.getBoundingClientRect().top <= 160) current = id;
      }
      document.querySelectorAll("[data-section]").forEach((n) => n.classList.toggle("active", n.dataset.section === current));
    }, { passive: true });
  }

  async function refreshHesdkDirHint() {
    const input = $("hesdkGameRoot");
    const hintEl = $("hesdkDirHint");
    if (!hintEl || (input && input.value.trim())) return;
    try {
      const res = await api("/api/system/browse-dirs", { method: "POST", body: {} });
      if (input && input.value.trim()) return;
      const detected = Array.isArray(res.detected) ? res.detected : [];
      hintEl.classList.remove("hidden", "is-ok", "is-warn");
      if (!detected.length) {
        hintEl.textContent = "暂未自动识别到客户端目录，请点击右侧「选择目录」手动指定";
        hintEl.classList.add("is-warn");
        return;
      }
      const primary = detected[0];
      if (detected.length > 1) {
        hintEl.textContent = `已自动识别 ${detected.length} 个客户端（默认最近登录的${primary.label}：${primary.path}），点右侧「选择目录」可切换`;
      } else if (primary.has_hesdk) {
        hintEl.textContent = `已自动识别（${primary.label}）：${primary.path}（已检测到 HeSDK 登录数据）`;
      } else {
        hintEl.textContent = `已自动识别（${primary.label}）：${primary.path}（暂未检测到登录缓存，请先启动游戏登录一次）`;
      }
      hintEl.classList.add(primary.has_hesdk ? "is-ok" : "is-warn");
    } catch {
      // 探测异常时保持静默
    }
  }

  function applyPickedGameDir(path, inspection) {
    const input = $("hesdkGameRoot");
    const hintEl = $("hesdkDirHint");
    if (input) input.value = path;
    const hint = inspection?.hint || "";
    if (hintEl && hint) {
      hintEl.textContent = hint;
      hintEl.classList.remove("hidden", "is-ok", "is-warn");
      hintEl.classList.add(inspection?.has_hesdk ? "is-ok" : "is-warn");
    }
    showToast(hint || "已选择客户端目录");
  }

  function closeDirPickerModal() {
    $("dirPickerModal")?.classList.add("hidden");
  }

  function makeFolderSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("dir-folder-icon");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M1.8 4.2A1.4 1.4 0 0 1 3.2 2.8h3l1.4 1.5h5.2a1.4 1.4 0 0 1 1.4 1.4v6.1a1.4 1.4 0 0 1-1.4 1.4H3.2a1.4 1.4 0 0 1-1.4-1.4V4.2Z");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.35");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
  }

  async function loadDirPicker(path) {
    const listEl = $("dirPickerList");
    if (listEl) listEl.replaceChildren(el("div", "dir-picker-empty", "正在读取目录…"));
    try {
      const res = await api("/api/system/browse-dirs", {
        method: "POST",
        body: { path: path || null },
      });
      state.dirPicker = res;

      const detWrap = $("dirPickerDetectedWrap");
      const detList = $("dirPickerDetectedList");
      if (detWrap && detList) {
        detList.replaceChildren();
        const detected = Array.isArray(res.detected) ? res.detected : [];
        detWrap.classList.toggle("hidden", detected.length === 0);
        for (const item of detected) {
          const btn = el("button", "dir-detected-btn");
          btn.type = "button";
          btn.append(
            el("span", "dir-badge", item.label || "客户端"),
            el("span", "dir-detected-path mono", item.path),
          );
          btn.addEventListener("click", () => {
            applyPickedGameDir(item.path, {
              path: item.path,
              has_hesdk: item.has_hesdk,
              hint: item.has_hesdk
                ? `已定位${item.label || ""}客户端目录，检测到 HeSDK 登录数据`
                : "已定位客户端目录，但尚未检测到登录缓存（请先启动游戏登录一次）",
            });
            closeDirPickerModal();
          });
          detList.appendChild(btn);
        }
      }

      const drivesEl = $("dirPickerDrives");
      if (drivesEl) {
        drivesEl.replaceChildren();
        const curUpper = String(res.current || "").toUpperCase();
        for (const drv of res.drives || []) {
          const btn = el("button", "dir-drive-btn", drv.replace(/\\$/, ""));
          btn.type = "button";
          if (curUpper.startsWith(drv.toUpperCase())) btn.classList.add("active");
          btn.addEventListener("click", () => loadDirPicker(drv));
          drivesEl.appendChild(btn);
        }
      }

      if ($("dirPickerUpBtn")) $("dirPickerUpBtn").disabled = !res.parent;
      if ($("dirPickerCurrentPath")) $("dirPickerCurrentPath").textContent = res.current || "未选择目录";

      if (listEl) {
        listEl.replaceChildren();
        const dirs = Array.isArray(res.dirs) ? res.dirs : [];
        if (!dirs.length) {
          listEl.appendChild(el("div", "dir-picker-empty", "当前目录下没有子文件夹"));
        } else {
          for (const d of dirs) {
            const btn = el("button", "dir-item-btn");
            btn.type = "button";
            btn.setAttribute("role", "option");
            const main = el("span", "dir-item-main");
            main.append(makeFolderSvg(), el("span", "dir-item-name", d.name));
            btn.appendChild(main);
            if (d.is_game_root) btn.appendChild(el("span", "dir-badge", "游戏目录"));
            btn.addEventListener("click", () => loadDirPicker(d.path));
            listEl.appendChild(btn);
          }
        }
      }

      const insEl = $("dirPickerInspect");
      const ins = res.inspection;
      if (insEl) {
        if (ins?.hint) {
          insEl.textContent = ins.hint;
          insEl.classList.remove("hidden", "is-ok", "is-warn");
          insEl.classList.add(ins.has_hesdk ? "is-ok" : "is-warn");
        } else {
          insEl.classList.add("hidden");
        }
      }
      if ($("dirPickerConfirmBtn")) $("dirPickerConfirmBtn").disabled = !res.current;
    } catch (err) {
      if (listEl) listEl.replaceChildren(el("div", "dir-picker-empty", `读取目录失败：${err.message}`));
    }
  }

  function openDirPickerModal(initialPath) {
    const modal = $("dirPickerModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    void loadDirPicker(initialPath);
  }

  function countLocalAssets() {
    const cats = state.assets?.categories || {};
    let total = 0;
    for (const val of Object.values(cats)) {
      if (Array.isArray(val)) total += val.length;
    }
    return total;
  }

  function formatByteSize(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "";
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  function openUpdatePromptModal(opts) {
    const modal = $("updatePromptModal");
    if (!modal) return;
    state.updatePrompt = {
      mode: opts.mode || "apply",
      dismissKey: opts.dismissKey || "",
      busy: false,
    };
    $("updatePromptTitle").textContent = opts.title || "发现图鉴更新";
    $("updatePromptDesc").textContent = opts.desc || "";
    const detailEl = $("updatePromptDetail");
    if (opts.detail) {
      detailEl.textContent = opts.detail;
      detailEl.classList.remove("hidden");
    } else {
      detailEl.textContent = "";
      detailEl.classList.add("hidden");
    }
    const statusEl = $("updatePromptStatus");
    statusEl.textContent = "";
    statusEl.classList.add("hidden");
    $("updatePromptCancelBtn").textContent = opts.cancelLabel || "暂不更新";
    $("updatePromptConfirmBtn").textContent = opts.confirmLabel || "立即更新";
    $("updatePromptCancelBtn").disabled = false;
    $("updatePromptConfirmBtn").disabled = false;
    modal.classList.remove("hidden");
  }

  function closeUpdatePromptModal(rememberDismiss) {
    if (state.updatePrompt?.busy) return;
    const modal = $("updatePromptModal");
    if (modal) modal.classList.add("hidden");
    if (rememberDismiss && state.updatePrompt?.dismissKey) {
      try {
        sessionStorage.setItem("sp_archive_update_prompt_dismissed", state.updatePrompt.dismissKey);
      } catch {
        // 忽略受限存储环境
      }
    }
  }

  async function handleUpdatePromptConfirm() {
    const ctx = state.updatePrompt;
    if (!ctx || ctx.busy) return;
    if (ctx.mode === "configure") {
      closeUpdatePromptModal(false);
      openSyncModal("update");
      return;
    }
    const confirmBtn = $("updatePromptConfirmBtn");
    const cancelBtn = $("updatePromptCancelBtn");
    const statusEl = $("updatePromptStatus");
    ctx.busy = true;
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = "正在更新…";
    statusEl.classList.remove("hidden");
    statusEl.textContent = "正在从更新源拉取并校验图鉴与素材，请稍候…";
    try {
      const res = await api("/api/updates/apply", { method: "POST", body: {} });
      const summary = res.catalog_updated || res.assets_updated
        ? `更新完成：图鉴${res.catalog_updated ? "已更新" : "无变化"}，素材 +${res.assets_updated}`
        : "已是最新版本，无需更新";
      if (typeof state.reloadAfterUpdate === "function") {
        await state.reloadAfterUpdate();
      }
      ctx.busy = false;
      closeUpdatePromptModal(false);
      showToast(summary);
    } catch (err) {
      ctx.busy = false;
      statusEl.textContent = `更新失败：${err.message}`;
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBtn.textContent = "重试更新";
    }
  }

  async function autoCheckUpdatesOnBoot() {
    let cfg = null;
    try {
      cfg = await api("/api/updates/config");
    } catch {
      return;
    }
    const localCount = countLocalAssets();
    const remoteReady = Array.isArray(cfg?.origins) && cfg.origins.length > 0 && Boolean(cfg.has_passphrase);
    let dismissedKey = "";
    try {
      dismissedKey = sessionStorage.getItem("sp_archive_update_prompt_dismissed") || "";
    } catch {
      dismissedKey = "";
    }

    if (!remoteReady) {
      if (localCount === 0) {
        const key = "no-assets-unconfigured";
        if (dismissedKey === key) return;
        openUpdatePromptModal({
          mode: "configure",
          dismissKey: key,
          title: "本地暂无角色与动机素材",
          desc: "检测到当前程序目录尚未缓存角色立绘与动机素材，前往「图鉴更新」配置更新源或导入离线包即可补全。",
          detail: "未配置在线更新源 · 可在「图鉴更新 → 高级设置」填写源站与口令，或直接导入本地更新包。",
          confirmLabel: "前往图鉴更新",
          cancelLabel: "暂不处理",
        });
      }
      return;
    }

    let checkRes = null;
    try {
      checkRes = await api("/api/updates/check", { method: "POST", body: {} });
    } catch {
      // 离线或远端暂不可达时静默跳过，不打扰离线使用
      return;
    }

    const missingLocal = localCount === 0 && (checkRes.pending_asset_count > 0 || checkRes.has_update);
    const hasManifestChange = Boolean(checkRes.has_update);
    if (!missingLocal && !hasManifestChange) return;

    const dismissKey = `${checkRes.manifest_digest || checkRes.updated_at || ""}|${checkRes.pending_asset_count || 0}|${localCount === 0 ? 1 : 0}`;
    if (dismissedKey === dismissKey) return;

    const parts = [];
    if (checkRes.catalog_pending) parts.push("图鉴数据");
    if (checkRes.pending_asset_count > 0) parts.push(`素材 ${checkRes.pending_asset_count} 项`);
    const sizeLabel = formatByteSize(checkRes.pending_bytes);
    const verLabel = String(checkRes.updated_at || "").slice(0, 10);
    const detailPieces = [];
    if (parts.length) detailPieces.push(`待更新：${parts.join("、")}`);
    if (sizeLabel) detailPieces.push(`约 ${sizeLabel}`);
    if (verLabel) detailPieces.push(`清单版本 ${verLabel}`);

    openUpdatePromptModal({
      mode: "apply",
      dismissKey,
      title: missingLocal ? "补全本地角色与动机素材" : "发现图鉴与素材更新",
      desc: missingLocal
        ? "检测到当前本地尚未缓存角色立绘与动机素材，是否立即一键下载并补全？"
        : "检测到远端图鉴清单（manifest）已有新变动，是否立即增量更新？",
      detail: detailPieces.join(" · "),
      confirmLabel: "立即更新",
      cancelLabel: "暂不更新",
    });
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const savedTheme = params.get("theme") || localStorage.getItem("sp_archive_theme") || "noir";
    applyTheme(savedTheme === "paper" ? "paper" : "noir");
    const savedLayout = params.get("layout") || localStorage.getItem("sp_archive_std_layout") || "card";
    state.shareStdLayout = savedLayout === "list" ? "list" : "card";
    state.shareHideBeginner = localStorage.getItem("sp_archive_share_hide_beginner") === "1";
    applyUidPrivacy(localStorage.getItem("sp_archive_hide_uid") === "1");
    bindEvents();
    await refreshCatalog();
    try { state.assets = await api("/api/local-assets/index"); }
    catch { state.assets = { available: false, categories: {} }; }
    try { await loadAccounts(); }
    catch (err) { showToast(`连接本地服务失败：${err.message}`); }
    void autoCheckUpdatesOnBoot();
  }

  init();
})();
