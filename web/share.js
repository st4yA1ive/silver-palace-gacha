/* 白银之城 · 破幕卷宗 — 本机离线 2× Retina 长图海报渲染引擎（零外链、零 inline style、严格 CSP） */
(() => {
  "use strict";

  const FONT_SANS = '"Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const FONT_SERIF = '"Songti SC", "Noto Serif SC", "STSong", Georgia, serif';
  const FONT_MONO = '"Cascadia Mono", "Consolas", monospace';

  const OFFICIAL = {
    bg2: "/assets/official/bg-2.jpg",
    goldFrame: "/assets/official/frame-9slice.png",
    motiveFrame: "/assets/official/motive-frame-9slice.png",
    avatarFrame: "/assets/official/avatar-frame-9slice.png",
    titleDeco: "/assets/official/title-deco.png",
    logo: "/assets/official/logo-zh-cn.png",
    cycleStar: "/assets/official/cycle-star.png",
  };

  const IMG_CACHE = new Map();

  function loadImg(src) {
    if (!src) return Promise.resolve(null);
    if (IMG_CACHE.has(src)) return IMG_CACHE.get(src);
    const p = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });
    IMG_CACHE.set(src, p);
    return p;
  }

  function themePalette(theme) {
    if (theme === "paper") {
      return {
        isPaper: true,
        bg: "#ebe9e4",
        bgTop: "#e6e4df",
        bgBot: "#ece9e2",
        card: "#fcfbf8",
        cardAlt: "#f3efe6",
        cardSoft: "rgba(198, 152, 72, 0.08)",
        border: "rgba(34, 42, 64, 0.13)",
        poolGoldBorder: "rgba(158, 121, 56, 0.44)",
        poolSilverBorder: "rgba(110, 124, 146, 0.46)",
        ink: "#1a2030",
        muted: "#5f687b",
        faint: "#8790a3",
        accent: "#9a6e28",
        accentSoft: "rgba(198, 152, 72, 0.14)",
        accentBorder: "rgba(154, 110, 40, 0.34)",
        track: "rgba(26, 32, 48, 0.08)",
        badgeBg: "#2b365c",
        badgeText: "#f2f4ff",
        tileBg: "#f5f1e8",
        tileCostBg: "#ece6d9",
        tileCostInk: "#1d2233",
        upBg: "rgba(57, 75, 140, 0.16)",
        upBorder: "rgba(57, 75, 140, 0.44)",
        upText: "#283c82",
        offRed: "#c6394c",
        green: "#349464",
        greenLight: "#55bd86",
        goldBar: "#c59440",
        goldBarLight: "#e3bf76",
        redBar: "#bd4959",
        redBarLight: "#df707e",
      };
    }
    return {
      isPaper: false,
      bg: "#0e121f",
      bgTop: "#0b0f1b",
      bgBot: "#111627",
      card: "#151b2b",
      cardAlt: "#1b2236",
      cardSoft: "rgba(223, 196, 141, 0.06)",
      border: "rgba(216, 198, 160, 0.20)",
      poolGoldBorder: "rgba(197, 165, 108, 0.46)",
      poolSilverBorder: "rgba(188, 200, 218, 0.50)",
      ink: "#eef1f7",
      muted: "#98a2ba",
      faint: "#6e7891",
      accent: "#e4c686",
      accentSoft: "rgba(223, 196, 141, 0.12)",
      accentBorder: "rgba(223, 196, 141, 0.38)",
      track: "rgba(255, 255, 255, 0.09)",
      badgeBg: "rgba(65, 84, 146, 0.50)",
      badgeText: "#dce5ff",
      tileBg: "#1a2135",
      tileCostBg: "#121726",
      tileCostInk: "#f3efe5",
      upBg: "rgba(79, 112, 214, 0.35)",
      upBorder: "rgba(121, 150, 240, 0.58)",
      upText: "#d2dfff",
      offRed: "#e25567",
      green: "#3b9f6e",
      greenLight: "#5dc48e",
      goldBar: "#c69644",
      goldBarLight: "#e4c17a",
      redBar: "#b84a5a",
      redBarLight: "#df707e",
    };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Array.isArray(r) ? r : [r, r, r, r];
    const [tl, tr, br, bl] = rr.map((v) => Math.max(0, Math.min(v, Math.min(w, h) / 2)));
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    ctx.lineTo(x, y + tl);
    ctx.quadraticCurveTo(x, y, x + tl, y);
    ctx.closePath();
  }

  function fillRoundRect(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
    roundRectPath(ctx, x, y, w, h, r);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function drawCover(ctx, img, x, y, w, h, posY = 0.5, radius = 0, adj = null) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    ctx.save();
    if (radius) {
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    }
    const px = typeof adj?.px === "number" && Number.isFinite(adj.px) ? adj.px / 100 : 0.5;
    const py = typeof adj?.py === "number" && Number.isFinite(adj.py) ? adj.py / 100 : posY;
    const ox = typeof adj?.ox === "number" && Number.isFinite(adj.ox) ? adj.ox / 100 : 0.5;
    const oy = typeof adj?.oy === "number" && Number.isFinite(adj.oy) ? adj.oy / 100 : posY;
    const tx = typeof adj?.tx === "number" && Number.isFinite(adj.tx) ? (adj.tx / 100) * w : 0;
    const ty = typeof adj?.ty === "number" && Number.isFinite(adj.ty) ? (adj.ty / 100) * h : 0;
    const zoom = typeof adj?.scale === "number" && Number.isFinite(adj.scale) ? adj.scale : 1;

    if (tx !== 0 || ty !== 0 || zoom !== 1) {
      const pivotX = x + ox * w;
      const pivotY = y + oy * h;
      ctx.translate(pivotX + tx, pivotY + ty);
      ctx.scale(zoom, zoom);
      ctx.translate(-pivotX, -pivotY);
    }

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = x + (w - dw) * px;
    const dy = y + (h - dh) * py;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  function drawNineSlice(ctx, img, slices, x, y, w, h, scale, overhang = [0, 0, 0, 0], opacity = 1) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const [st, sr, sb, sl] = slices;
    const [ot, or_, ob, ol] = overhang.map((v) => v * scale);
    const rx = x - ol;
    const ry = y - ot;
    const rw = w + ol + or_;
    const rh = h + ot + ob;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scw = iw - sl - sr;
    const sch = ih - st - sb;

    let dt = st * scale;
    let dr = sr * scale;
    let db = sb * scale;
    let dl = sl * scale;
    if (dl + dr > rw) {
      const k = rw / (dl + dr);
      dl *= k;
      dr *= k;
    }
    if (dt + db > rh) {
      const k = rh / (dt + db);
      dt *= k;
      db *= k;
    }
    const dcw = Math.max(0, rw - dl - dr);
    const dch = Math.max(0, rh - dt - db);

    ctx.save();
    ctx.globalAlpha = opacity;
    // 4 corners
    ctx.drawImage(img, 0, 0, sl, st, rx, ry, dl, dt);
    ctx.drawImage(img, iw - sr, 0, sr, st, rx + dl + dcw, ry, dr, dt);
    ctx.drawImage(img, 0, ih - sb, sl, sb, rx, ry + dt + dch, dl, db);
    ctx.drawImage(img, iw - sr, ih - sb, sr, sb, rx + dl + dcw, ry + dt + dch, dr, db);
    // 4 stretched sides
    if (dcw > 0) {
      ctx.drawImage(img, sl, 0, scw, st, rx + dl, ry, dcw, dt);
      ctx.drawImage(img, sl, ih - sb, scw, sb, rx + dl, ry + dt + dch, dcw, db);
    }
    if (dch > 0) {
      ctx.drawImage(img, 0, st, sl, sch, rx, ry + dt, dl, dch);
      ctx.drawImage(img, iw - sr, st, sr, sch, rx + dl + dcw, ry + dt, dr, dch);
    }
    ctx.restore();
  }

  function truncateText(ctx, text, maxW) {
    const s = String(text || "");
    if (ctx.measureText(s).width <= maxW) return s;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid) + "…").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return s.slice(0, Math.max(1, lo)) + "…";
  }

  function drawOffSeal(ctx, cx, cy, r, pal) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = pal.isPaper ? "rgba(252, 246, 246, 0.94)" : "rgba(26, 12, 18, 0.90)";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = pal.offRed;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 2.6, 0, Math.PI * 2);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = pal.offRed;
    ctx.stroke();

    ctx.fillStyle = pal.offRed;
    ctx.font = `700 ${Math.round(r * 1.1)}px ${FONT_SERIF}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("歪", cx, cy + 0.5);
    ctx.restore();
  }

  function tintHollowStar(image, color) {
    if (!image) return null;
    const star = document.createElement("canvas");
    star.width = star.height = 128;
    const ctx = star.getContext("2d");
    ctx.drawImage(image, 7.5, 8, 113, 113, 0, 0, 128, 128);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 128);
    return star;
  }

  function drawCycleStar(ctx, imgs, x, y, size, key = OFFICIAL.cycleStar) {
    const star = imgs.get(key);
    if (star) ctx.drawImage(star, x - size / 2, y - size / 2, size, size);
  }

  function sameCycle(a, b) {
    return Boolean(a.cycleGroupId && a.cycleGroupId === b?.cycleGroupId);
  }

  function drawGapBar(ctx, pal, item, x, y, width, fontSize) {
    const fill = item.isOff ? "#d5dbe4" : item.isCurrent ? "#536aa5" : luckBarGradient(ctx, x, width, item.pity, pal);
    fillRoundRect(ctx, x, y, width, 22, 5, fill);
    ctx.fillStyle = item.isOff ? "#354051" : item.isCurrent || item.pity >= 70 ? "#ffffff" : "#18150f";
    ctx.font = `700 ${fontSize}px ${FONT_MONO}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${item.gapText} 抽`, x + 8, y + 11.5);
  }

  function drawOffLegendItem(ctx, imgs, lx, y, pal) {
    drawCycleStar(ctx, imgs, lx + 6, y + 7, 12);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("同轮保底 · 数字为出金间隔，UP 按本轮总抽数评级", lx + 19, y + 1);
  }

  function drawMedallionCost(ctx, pal, it, centerX, cyCost, opts = {}) {
    const fontSize = opts.fontSize || 11;
    const offSize = opts.offSize || Math.max(10, fontSize - 1);
    const dotR = opts.dotR || 3;
    const hasDot = !it.isCurrent && !it.isOff;

    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    ctx.font = `600 ${fontSize}px ${FONT_MONO}`;
    const numM = ctx.measureText(it.gapText);
    const numW = numM.width;
    const numAsc = numM.actualBoundingBoxAscent || fontSize * 0.72;
    const numDesc = numM.actualBoundingBoxDescent || 0;
    const numBaseY = cyCost + (numAsc - numDesc) / 2;

    let offW = 0;
    let offBaseY = numBaseY;
    const offGap = 3;
    if (it.isOff) {
      ctx.font = `700 ${offSize}px ${FONT_SANS}`;
      const offM = ctx.measureText("歪");
      offW = offM.width;
      const offAsc = offM.actualBoundingBoxAscent || offSize * 0.8;
      const offDesc = offM.actualBoundingBoxDescent || offSize * 0.12;
      offBaseY = cyCost + (offAsc - offDesc) / 2;
    }

    const dotGap = 4;
    const dotSpan = hasDot ? dotR * 2 + dotGap : 0;
    const totalW = dotSpan + numW + (it.isOff ? offGap + offW : 0);
    const startX = centerX - totalW / 2;

    if (hasDot) {
      ctx.fillStyle = luckSolidColor(it.pity, pal);
      ctx.beginPath();
      ctx.arc(startX + dotR, cyCost, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    const numX = startX + dotSpan;
    ctx.font = `600 ${fontSize}px ${FONT_MONO}`;
    ctx.fillStyle = it.isCurrent || it.isOff ? pal.muted : pal.ink;
    ctx.fillText(it.gapText, numX, numBaseY);

    if (it.isOff) {
      ctx.font = `700 ${offSize}px ${FONT_SANS}`;
      ctx.fillStyle = pal.offRed;
      ctx.fillText("歪", numX + numW + offGap, offBaseY);
    }
    ctx.restore();
  }

  function drawSquareLilyAvatar(ctx, avFrame, img, opts) {
    const {
      x,
      y,
      w,
      isMotive = false,
      isCurrent = false,
      currentText = "?",
      fallbackChar = "?",
      badgeText = "",
      offSeal = false,
      upTag = false,
      lowerBound = false,
      artAdjust = null,
      pal,
    } = opts;
    const h = w * (820 / 866);
    const sc = w / 866;
    const wx = x + 74 * sc;
    const wy = y + 24 * sc;
    const ww = w - (74 + 22) * sc;
    const wh = h - (24 + 26) * sc;

    ctx.save();
    const grad = ctx.createRadialGradient(wx + ww * 0.5, wy + wh * 0.35, 2, wx + ww * 0.5, wy + wh * 0.5, Math.max(ww, wh) * 0.72);
    grad.addColorStop(0, "#2b3554");
    grad.addColorStop(1, "#131828");
    fillRoundRect(ctx, wx, wy, ww, wh, 2, grad);

    if (isCurrent) {
      ctx.fillStyle = "#b5bfd6";
      ctx.font = `700 ${Math.max(11, Math.round(w * 0.25))}px ${FONT_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(currentText, wx + ww / 2, wy + wh / 2 + 1, ww - 3);
    } else if (img) {
      drawCover(ctx, img, wx, wy, ww, wh, isMotive ? 0.5 : 0.08, 2, artAdjust);
    } else {
      ctx.fillStyle = "#e9d9b4";
      ctx.font = `700 ${Math.max(12, Math.round(w * 0.28))}px ${FONT_SERIF}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(fallbackChar || "?").slice(0, 1), wx + ww / 2, wy + wh / 2 + 1);
    }

    if (avFrame) {
      drawNineSlice(ctx, avFrame, [574, 129, 119, 235], x, y, w, h, sc, [0, 0, 0, 0], 1);
    }

    if (badgeText) {
      ctx.font = `700 10px ${FONT_MONO}`;
      const tw = ctx.measureText(badgeText).width + 10;
      fillRoundRect(ctx, x + w - tw - 2, y + h - 18, tw, 15, 4, "rgba(15, 20, 34, 0.92)", "rgba(223, 196, 141, 0.55)", 1);
      ctx.fillStyle = "#f3e2ba";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, x + w - tw / 2 - 2, y + h - 10);
    }

    if (lowerBound) {
      fillRoundRect(ctx, wx + 2, wy + wh - 15, 14, 13, 3, "rgba(15, 20, 34, 0.88)", "rgba(223, 196, 141, 0.45)", 1);
      ctx.fillStyle = "#f0d9a3";
      ctx.font = `700 9px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("补", wx + 9, wy + wh - 8.5);
    }

    if (offSeal) {
      const sealR = Math.max(8.5, Math.min(11, w * 0.175));
      drawOffSeal(ctx, x + w - 5, y + 6, sealR, pal);
    } else if (upTag) {
      fillRoundRect(ctx, x + w - 25, y - 2, 26, 15, 7.5, "rgba(223, 196, 141, 0.95)", "#1a1710", 1);
      ctx.fillStyle = "#191610";
      ctx.font = `700 9px ${FONT_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("UP", x + w - 12, y + 5.8);
    }
    ctx.restore();
    return h;
  }

  function luckBarGradient(ctx, x, w, cost, pal) {
    const g = ctx.createLinearGradient(x, 0, x + Math.max(w, 20), 0);
    if (cost <= 30) {
      g.addColorStop(0, pal.green);
      g.addColorStop(1, pal.greenLight);
    } else if (cost <= 69) {
      g.addColorStop(0, pal.goldBar);
      g.addColorStop(1, pal.goldBarLight);
    } else {
      g.addColorStop(0, pal.redBar);
      g.addColorStop(1, pal.redBarLight);
    }
    return g;
  }

  function luckSolidColor(cost, pal) {
    if (cost <= 30) return pal.greenLight;
    if (cost <= 69) return pal.goldBarLight;
    return pal.redBarLight;
  }

  /* 全局炼金四色体系：赤日真金(金) / 白月纯银(白银) / 黑鸦沉铅(钢青蓝灰) / 绿狮原汞(墨翠绿) */
  function alchemyTierPalette(tone, pal) {
    const isPaper = Boolean(pal?.isPaper);
    switch (tone) {
      case "alchemy-rubedo":
        return {
          heroTitle: "#fae7b5",
          pillStart: "#faecc4",
          pillEnd: "#dfb860",
          pillText: "#1c160b",
          railActive: "#e8c470",
          railDiamond: "#fae7b5",
          summaryTitle: isPaper ? "#8c5d10" : "#f5d889",
          badgeFill: isPaper ? "rgba(206, 158, 58, 0.16)" : "rgba(226, 189, 106, 0.16)",
          badgeStroke: isPaper ? "rgba(168, 120, 32, 0.48)" : "rgba(226, 189, 106, 0.56)",
          badgeText: isPaper ? "#8c5d10" : "#f5d889",
        };
      case "alchemy-albedo":
        return {
          heroTitle: "#eef3fc",
          pillStart: "#f3f6fc",
          pillEnd: "#c6d1e3",
          pillText: "#171d29",
          railActive: "#cbd6e8",
          railDiamond: "#f1f5fc",
          summaryTitle: isPaper ? "#4d5563" : "#edf1f8",
          badgeFill: isPaper ? "rgba(234, 238, 245, 0.92)" : "rgba(226, 232, 242, 0.14)",
          badgeStroke: isPaper ? "rgba(154, 162, 176, 0.58)" : "rgba(214, 222, 236, 0.56)",
          badgeText: isPaper ? "#4a5260" : "#edf1f8",
        };
      case "alchemy-nigredo":
        return {
          heroTitle: "#9fb2df",
          pillStart: "#8498cf",
          pillEnd: "#4e6098",
          pillText: "#f4f7ff",
          railActive: "#7a8ec7",
          railDiamond: "#bac9ed",
          summaryTitle: isPaper ? "#344780" : "#a7b9e6",
          badgeFill: isPaper ? "rgba(75, 93, 150, 0.17)" : "rgba(75, 93, 150, 0.28)",
          badgeStroke: isPaper ? "rgba(75, 93, 150, 0.48)" : "rgba(122, 142, 199, 0.54)",
          badgeText: isPaper ? "#344780" : "#a7b9e6",
        };
      case "alchemy-prima":
        return {
          heroTitle: "#9cd1b8",
          pillStart: "#569479",
          pillEnd: "#2d624b",
          pillText: "#edf8f2",
          railActive: "#5d9c7f",
          railDiamond: "#8ecaa9",
          summaryTitle: isPaper ? "#215d44" : "#7cc2a2",
          badgeFill: isPaper ? "rgba(42, 110, 82, 0.15)" : "rgba(38, 92, 70, 0.30)",
          badgeStroke: isPaper ? "rgba(42, 110, 82, 0.44)" : "rgba(74, 146, 114, 0.52)",
          badgeText: isPaper ? "#215d44" : "#7cc2a2",
        };
      default:
        return {
          heroTitle: "#eef1f7",
          pillStart: "rgba(255, 255, 255, 0.16)",
          pillEnd: "rgba(255, 255, 255, 0.10)",
          pillText: "#cfd6e8",
          railActive: "#9da6bd",
          railDiamond: "#cfd6e8",
          summaryTitle: isPaper ? "#5f687b" : "#9da6bd",
          badgeFill: isPaper ? "rgba(110, 120, 142, 0.10)" : "rgba(156, 166, 190, 0.11)",
          badgeStroke: isPaper ? "rgba(110, 120, 142, 0.30)" : "rgba(156, 166, 190, 0.34)",
          badgeText: isPaper ? "#5f687b" : "#9da6bd",
        };
    }
  }

  function maskUidText(account, hideUid) {
    if (!account) return "本机离线档案";
    const raw = String(account.uid || "local");
    const uidShown = hideUid && raw.length >= 4
      ? `${raw.slice(0, 3)}****${raw.slice(-2)}`
      : (hideUid ? "已隐藏" : raw);
    const region = account.region ? ` (${account.region})` : "";
    return `${account.note ? `${account.note} · ` : ""}UID ${uidShown}${region}`;
  }

  function formatToday() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  async function preloadImages(payload, { mode, hideBeginner, theme }) {
    const urls = new Set([OFFICIAL.logo, OFFICIAL.goldFrame, OFFICIAL.avatarFrame, OFFICIAL.titleDeco, OFFICIAL.cycleStar]);
    const visible = (pool) => !hideBeginner || pool.poolId !== "4001";
    if (mode === "revelation") {
      urls.add(OFFICIAL.bg2).add(OFFICIAL.motiveFrame).add(payload.heroImageSrc);
    } else if (mode === "standard") {
      for (const group of payload.rosterGroups) {
        for (const item of group.items) urls.add(item.avatarSrc);
      }
    }
    if (mode === "calendar") {
      urls.add(OFFICIAL.motiveFrame);
      for (const pool of payload.calendarPools.filter(visible)) {
        for (const block of pool.blocks) {
          urls.add(block.artSrc);
          for (const row of block.rows) urls.add(row.avatarSrc);
        }
      }
    } else {
      for (const pool of payload.pools.filter(visible)) {
        if (mode === "revelation") urls.add(pool.bannerSrc);
        for (const ev of pool.items) if (ev.avatarSrc) urls.add(ev.avatarSrc);
      }
    }
    const entries = await Promise.all([...urls].map(async (u) => [u, await loadImg(u)]));
    const imgs = new Map(entries);
    const rawStar = imgs.get(OFFICIAL.cycleStar);
    imgs.set(OFFICIAL.cycleStar, tintHollowStar(rawStar, theme === "paper" ? "#657187" : "#f3f6ff"));
    imgs.set("pairStar", tintHollowStar(rawStar, theme === "paper" ? "#b58328" : "#ebd08c"));
    return imgs;
  }

  function drawSectionHeader(ctx, imgs, pal, x, y, title, enText, rightText) {
    const deco = imgs.get(OFFICIAL.titleDeco);
    if (deco) {
      const dh = 62;
      const dw = (deco.naturalWidth / deco.naturalHeight) * dh;
      ctx.save();
      ctx.globalAlpha = pal.isPaper ? 0.88 : 0.94;
      ctx.drawImage(deco, x - 10, y - 8, dw, dh);
      ctx.restore();
    }
    ctx.save();
    ctx.font = `600 30px ${FONT_SERIF}`;
    ctx.fillStyle = "#f6efe0";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.shadowColor = "rgba(7, 10, 20, 0.55)";
    ctx.shadowBlur = 10;
    ctx.fillText(title, x + 46, y + 32);
    ctx.shadowBlur = 0;

    const tw = ctx.measureText(title).width;
    ctx.font = `600 11px ${FONT_SANS}`;
    ctx.fillStyle = pal.isPaper ? pal.muted : "rgba(235, 224, 198, 0.78)";
    ctx.fillText(enText, x + 58 + tw, y + 30);

    if (rightText) {
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.fillStyle = pal.muted;
      ctx.textAlign = "right";
      ctx.fillText(rightText, x + 992, y + 29);
    }
    ctx.restore();
  }

  function drawAchievementPills(ctx, badges, x, y, maxW, pal, darkBg = false) {
    if (!badges || !badges.length) return 0;
    let cx = x;
    let cy = y;
    const h = 24;
    const gap = 8;
    ctx.save();
    ctx.font = `600 11px ${FONT_SANS}`;
    for (const b of badges) {
      const tw = ctx.measureText(b.text).width + 20;
      if (cx + tw > x + maxW && cx > x) {
        cx = x;
        cy += h + 6;
      }
      const fill = b.tone === "gold"
        ? (darkBg ? "rgba(223, 196, 141, 0.18)" : pal.accentSoft)
        : (darkBg ? "rgba(255, 255, 255, 0.08)" : pal.track);
      const stroke = b.tone === "gold"
        ? (darkBg ? "rgba(223, 196, 141, 0.55)" : pal.accentBorder)
        : (darkBg ? "rgba(255, 255, 255, 0.18)" : pal.border);
      fillRoundRect(ctx, cx, cy, tw, h, 12, fill, stroke, 1);
      ctx.fillStyle = b.tone === "gold" ? (darkBg ? "#f5e3b8" : pal.accent) : (darkBg ? "#d4dced" : pal.muted);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.text, cx + tw / 2, cy + h / 2 + 0.5);
      cx += tw + gap;
    }
    ctx.restore();
    return cy - y + h;
  }

  function drawFooter(ctx, imgs, pal, W, y, { compact = false } = {}) {
    ctx.save();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(44, y);
    ctx.lineTo(W - 44, y);
    ctx.stroke();

    if (compact) {
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11.5px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("本机离线记录", 44, y + 29);
    } else {
      const logo = imgs.get(OFFICIAL.logo);
      let lx = 44;
      if (logo) {
        const lh = 22;
        const lw = (logo.naturalWidth / logo.naturalHeight) * lh;
        if (pal.isPaper) {
          fillRoundRect(ctx, lx - 6, y + 14, lw + 12, lh + 8, 6, "#171d2f");
          ctx.drawImage(logo, lx, y + 18, lw, lh);
          lx += lw + 18;
        } else {
          ctx.drawImage(logo, lx, y + 18, lw, lh);
          lx += lw + 14;
        }
      }
      ctx.fillStyle = pal.muted;
      ctx.font = `500 12px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(logo ? "破幕卷宗" : "白银之城 · 破幕卷宗", lx, y + 29);
    }

    ctx.textAlign = "right";
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillText(formatToday(), W - 44, y + 29);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 1. 「破幕」海报长图（Hero + 3 保底桥接卡 + 上 2 旗舰大框 + 下排完整画框卡：5池=2+3，隐藏首演4池=2×2）
  // -------------------------------------------------------------------------
  function partitionRevelationRows(pools) {
    const rows = [];
    if (!pools.length) return rows;
    // 首行固定展示前 2 个核心限定池（限时剧目 + 限时独白）；若总池数 ≤ 2 则单行展示
    if (pools.length <= 2) {
      rows.push({ pools, cols: pools.length, isPrimary: true });
      return rows;
    }
    rows.push({ pools: pools.slice(0, 2), cols: 2, isPrimary: true });
    const rest = pools.slice(2);
    // 剩余池全部使用完整官方九宫格画框：偶数按 2 列工整对齐（如 4 池 = 2×2、6 池 = 2×3），奇数最后一行 3 列（如 5 池 = 2+3）
    let idx = 0;
    while (idx < rest.length) {
      const rem = rest.length - idx;
      if (rem === 3) {
        rows.push({ pools: rest.slice(idx, idx + 3), cols: 3, isPrimary: false });
        break;
      }
      if (rem === 1) {
        rows.push({ pools: rest.slice(idx, idx + 1), cols: 1, isPrimary: false });
        break;
      }
      rows.push({ pools: rest.slice(idx, idx + 2), cols: 2, isPrimary: false });
      idx += 2;
    }
    return rows;
  }

  // 测高和绘制共用分行结果。能放进一行的同轮记录整组换行。
  function tileGrid(items, width, tileW) {
    const minGap = tileW >= 54 ? 23 : 20;
    const cols = Math.max(1, Math.floor((width + minGap) / (tileW + minGap)));
    const gap = Math.min(26, (width - cols * tileW) / Math.max(1, cols - 1));
    const cells = [];
    let slot = 0;
    for (let i = 0; i < items.length;) {
      let end = i + 1;
      while (sameCycle(items[i], items[end])) end++;
      const remaining = cols - slot % cols;
      if (remaining < cols && end - i > remaining) slot += remaining;
      const first = i;
      for (; i < end; i++, slot++) {
        const col = slot % cols;
        cells.push({ it: items[i], x: col * (tileW + gap), row: Math.floor(slot / cols), linked: col > 0 && i > first });
      }
    }
    return { cells, gap, rows: Math.max(1, Math.ceil(slot / cols)) };
  }

  function renderRevelationPoster(canvas, payload, options, imgs) {
    const pal = themePalette(options.theme);
    const W = 1080;
    const DPR = 2;
    const PAD = 44;
    const INNER_W = W - PAD * 2; // 992
    const uidLine = maskUidText(payload.account, options.hideUid);

    const rawPools = payload.pools || [];
    const pools = options.hideBeginner
      ? rawPools.filter((p) => p.poolId !== "4001")
      : rawPools;

    // 全部卡池统一使用完整官方九宫格画框（无简化条）：2 列间距 36px / 3 列间距 32px，保证相邻金藤与银星零重叠
    const rowSpecs = partitionRevelationRows(pools).map((r) => {
      const gap = r.cols === 3 ? 32 : 36;
      const cw = r.cols === 1 ? INNER_W : (INNER_W - gap * (r.cols - 1)) / r.cols;
      const banH = r.isPrimary ? 178 : (r.cols === 3 ? 132 : 154);
      const tileW = r.cols === 3 ? 50 : 54;
      const motiveSc = r.cols === 3 ? 0.185 : 0.22;
      const goldSc = r.cols === 3 ? 0.20 : 0.23;
      const padX = cw >= 420 ? 18 : 16;
      const grids = r.pools.map((p) => tileGrid(p.items, cw - 2 * padX, tileW));
      const stepY = Math.round(tileW * 820 / 866) + 24;
      const rowH = banH + 116 + Math.max(...grids.map((g) => g.rows)) * stepY + 16;
      return { ...r, gap, cw, banH, tileW, motiveSc, goldSc, rowH, grids, padX, stepY };
    });

    const rowGap = 32;
    const rowsTotalH = rowSpecs.reduce((acc, r, i) => acc + r.rowH + (i < rowSpecs.length - 1 ? rowGap : 0), 0);

    const heroH = 382;
    const bridgeH = 112;
    const poolsTitleH = 66;
    const footerH = 68;
    const totalH =
      heroH +
      20 +
      bridgeH +
      32 +
      poolsTitleH +
      (rowsTotalH ? rowsTotalH + 26 : 0) +
      footerH +
      20;

    canvas.width = W * DPR;
    canvas.height = Math.ceil(totalH) * DPR;
    const ctx = canvas.getContext("2d");
    ctx.scale(DPR, DPR);

    // Base background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, totalH);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, totalH);

    // Hero backdrop (always atmospheric midnight theater top)
    ctx.save();
    ctx.fillStyle = "#0b0f1b";
    ctx.fillRect(0, 0, W, heroH + 64);
    const bg2 = imgs.get(OFFICIAL.bg2);
    if (bg2) drawCover(ctx, bg2, 0, 0, W, heroH + 64, 0.15);
    const ovGrad = ctx.createLinearGradient(0, 0, W, 0);
    ovGrad.addColorStop(0, "rgba(10, 14, 26, 0.92)");
    ovGrad.addColorStop(0.55, "rgba(12, 17, 32, 0.74)");
    ovGrad.addColorStop(1, "rgba(12, 17, 32, 0.36)");
    ctx.fillStyle = ovGrad;
    ctx.fillRect(0, 0, W, heroH + 64);

    // Right-side Hero artwork（实时跟随页面：角色普通立绘 / 卡池大立绘 / 动机正面或绽放背面）
    const heroImg = imgs.get(payload.heroImageSrc);
    if (heroImg && heroImg.naturalWidth) {
      const heroKind = payload.heroArt?.kind || "normal";
      const drawFeatheredHero = (dx, dy, dw, dh, hStops, vStops, alpha) => {
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.ceil(dw * DPR));
        off.height = Math.max(1, Math.ceil(dh * DPR));
        const octx = off.getContext("2d");
        octx.scale(DPR, DPR);
        octx.drawImage(heroImg, 0, 0, dw, dh);
        if (hStops) {
          octx.globalCompositeOperation = "destination-in";
          const hg = octx.createLinearGradient(0, 0, dw, 0);
          for (const [pos, a] of hStops) hg.addColorStop(pos, `rgba(0,0,0,${a})`);
          octx.fillStyle = hg;
          octx.fillRect(0, 0, dw, dh);
        }
        if (vStops) {
          octx.globalCompositeOperation = "destination-in";
          const vg = octx.createLinearGradient(0, 0, 0, dh);
          for (const [pos, a] of vStops) vg.addColorStop(pos, `rgba(0,0,0,${a})`);
          octx.fillStyle = vg;
          octx.fillRect(0, 0, dw, dh);
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, heroH + 64);
        ctx.clip();
        ctx.globalAlpha = alpha;
        ctx.drawImage(off, dx, dy, dw, dh);
        ctx.restore();
      };

      if (heroKind === "motive-front" || heroKind === "motive-back") {
        const mW = 740;
        const mH = (heroImg.naturalHeight / heroImg.naturalWidth) * mW;
        drawFeatheredHero(
          W - mW,
          0,
          mW,
          mH,
          [[0, 0], [0.16, 0.04], [0.30, 0.20], [0.46, 0.68], [0.60, 1], [1, 1]],
          [[0, 1], [0.54, 1], [0.69, 0.72], [0.83, 0.28], [0.93, 0.06], [1, 0]],
          heroKind === "motive-back" ? 0.92 : 0.95
        );
      } else if (heroKind === "portrait") {
        const pH = 470;
        const pW = (heroImg.naturalWidth / heroImg.naturalHeight) * pH;
        const dx = W - pW * 0.86;
        drawFeatheredHero(
          dx,
          -34,
          pW,
          pH,
          [[0.04, 0], [0.22, 1], [0.86, 1], [0.99, 0.25]],
          [[0, 0.2], [0.12, 1], [0.72, 1], [0.96, 0]],
          0.94
        );
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.rect(500, 0, W - 500, heroH + 40);
        ctx.clip();
        const targetH = 520;
        const targetW = (heroImg.naturalWidth / heroImg.naturalHeight) * targetH;
        ctx.globalAlpha = 0.94;
        ctx.drawImage(heroImg, W - targetW * 0.84, -18, targetW, targetH);
        ctx.restore();
      }
    }

    // Bottom hero mist blend into body theme
    const mist = ctx.createLinearGradient(0, heroH - 90, 0, heroH + 64);
    mist.addColorStop(0, "rgba(11, 15, 27, 0)");
    mist.addColorStop(1, pal.bgTop);
    ctx.fillStyle = mist;
    ctx.fillRect(0, heroH - 90, W, 154);

    // Hero Top Brand Row
    const logo = imgs.get(OFFICIAL.logo);
    ctx.fillStyle = "rgba(228, 222, 208, 0.78)";
    ctx.font = `500 13px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (logo) {
      const lh = 28;
      const lw = (logo.naturalWidth / logo.naturalHeight) * lh;
      ctx.drawImage(logo, PAD, 28, lw, lh);
      ctx.fillText("破幕卷宗", PAD + lw + 16, 42);
    } else {
      ctx.fillText("白银之城 · 破幕卷宗", PAD, 42);
    }
    ctx.font = `500 12px ${FONT_MONO}`;
    const uidTxtW = ctx.measureText(uidLine).width;
    fillRoundRect(ctx, W - PAD - uidTxtW - 22, 29, uidTxtW + 22, 26, 13, "rgba(11, 15, 27, 0.62)", "rgba(223, 196, 141, 0.30)", 1);
    ctx.fillStyle = "#e6ebf6";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(uidLine, W - PAD - 11, 42);

    // Verdict Title + Watermark（全局炼金四色）
    const heroAlc = alchemyTierPalette(payload.tier.tone, { isPaper: false });
    ctx.font = `600 44px ${FONT_SERIF}`;
    ctx.fillStyle = "rgba(235, 224, 198, 0.075)";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(payload.tier.water, PAD + 2, 110);

    ctx.font = `600 48px ${FONT_SERIF}`;
    ctx.fillStyle = heroAlc.heroTitle;
    ctx.fillText(payload.tier.title, PAD, 134);

    const titleW = ctx.measureText(payload.tier.title).width;
    const pillTxt = `✦ ${payload.tier.pill} ✦`;
    ctx.font = `600 12px ${FONT_SANS}`;
    const pillW = ctx.measureText(pillTxt).width + 24;
    const pillGrad = ctx.createLinearGradient(PAD + titleW + 16, 0, PAD + titleW + 16 + pillW, 0);
    pillGrad.addColorStop(0, heroAlc.pillStart);
    pillGrad.addColorStop(1, heroAlc.pillEnd);
    fillRoundRect(ctx, PAD + titleW + 16, 107, pillW, 26, 13, pillGrad);
    ctx.fillStyle = heroAlc.pillText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pillTxt, PAD + titleW + 16 + pillW / 2, 120.5);

    if (payload.dateSpan) {
      ctx.fillStyle = "#9da6bd";
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.textAlign = "left";
      ctx.fillText(payload.dateSpan, PAD, 158);
    }

    // Tier Rail（与页面 B2 一致：逐格居中）
    const railW = 580;
    const segW = railW / payload.tiers.length;
    payload.tiers.forEach(({ min, title }, idx) => {
      const rx = PAD + idx * segW;
      const segCx = rx + (segW - 6) / 2;
      const active = min === payload.tier.min;
      ctx.fillStyle = active ? heroAlc.railActive : "rgba(255, 255, 255, 0.22)";
      ctx.fillRect(rx, 182, segW - 6, 2);
      if (active) {
        ctx.save();
        ctx.translate(segCx, 183);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = heroAlc.railDiamond;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
      }
      ctx.fillStyle = active ? heroAlc.railDiamond : "#9da6bd";
      ctx.font = `500 12px ${FONT_SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(title, segCx, 192);
    });

    // 6 Hero Metrics
    const mW = 580 / 6;
    payload.heroMetrics.forEach((m, idx) => {
      const mx = PAD + idx * mW;
      if (idx > 0) {
        ctx.fillStyle = "rgba(232, 232, 248, 0.14)";
        ctx.fillRect(mx - 8, 228, 1, 46);
      }
      ctx.fillStyle = "#9da6bd";
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(m.k, mx, 228);

      ctx.fillStyle = "#f3f1ec";
      ctx.font = `700 24px ${FONT_MONO}`;
      ctx.fillText(String(m.v), mx, 248);
      if (m.u) {
        const vw = ctx.measureText(String(m.v)).width;
        ctx.fillStyle = "#9da6bd";
        ctx.font = `400 11px ${FONT_SANS}`;
        ctx.fillText(m.u, mx + vw + 2, 258);
      }
    });

    // Achievement Pills on Hero
    drawAchievementPills(ctx, payload.badges, PAD, 294, 580, pal, true);
    ctx.restore();

    // 3 Pity Bridge Cards
    const bridgeY = heroH - 18;
    const bGap = 18;
    const bW = (INNER_W - bGap * 2) / 3;
    (payload.bridge || []).forEach((b, idx) => {
      const bx = PAD + idx * (bW + bGap);
      const isPrimary = idx === 0;
      const fill = isPrimary
        ? (() => {
            const g = ctx.createLinearGradient(bx, bridgeY, bx + bW, bridgeY + bridgeH);
            g.addColorStop(0, "#f6edd7");
            g.addColorStop(1, "#e6d4ad");
            return g;
          })()
        : "#171e31";
      const stroke = isPrimary ? "rgba(185, 146, 74, 0.55)" : "rgba(223, 196, 141, 0.24)";
      fillRoundRect(ctx, bx, bridgeY, bW, bridgeH, 10, fill, stroke, 1);

      const fg = isPrimary ? "#1c1a15" : "#eef1f7";
      const fgMute = isPrimary ? "rgba(28, 26, 21, 0.72)" : "rgba(238, 241, 247, 0.72)";
      ctx.fillStyle = fg;
      ctx.font = `700 15px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(b.name, bx + 20, bridgeY + 18);

      ctx.fillStyle = fgMute;
      ctx.font = `500 11px ${FONT_MONO}`;
      ctx.fillText(b.sub, bx + 20, bridgeY + 40);

      ctx.textAlign = "right";
      ctx.fillStyle = fg;
      ctx.font = `700 30px ${FONT_MONO}`;
      ctx.textBaseline = "alphabetic";
      const remainStr = String(b.remain);
      const rw = ctx.measureText(remainStr).width;
      ctx.fillText(remainStr, bx + bW - 36, bridgeY + 48);
      ctx.fillStyle = fgMute;
      ctx.font = `500 11px ${FONT_SANS}`;
      if (b.remain !== "—") ctx.fillText("抽", bx + bW - 20, bridgeY + 46);
      ctx.fillText(b.remainLabel, bx + bW - 44 - rw, bridgeY + 46);

      // Progress track
      const ty = bridgeY + 66;
      const tw = bW - 40;
      ctx.fillStyle = isPrimary ? "rgba(34, 41, 61, 0.20)" : "rgba(155, 162, 185, 0.32)";
      ctx.fillRect(bx + 20, ty, tw, 2);
      const fw = Math.max(4, (Math.min(100, b.progress) / 100) * tw);
      ctx.fillStyle = isPrimary ? "#22293d" : "#ebd096";
      ctx.fillRect(bx + 20, ty, fw, 2);
      ctx.save();
      ctx.translate(bx + 20 + fw, ty + 1);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();

      ctx.fillStyle = fgMute;
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(b.footLeft, bx + 20, bridgeY + 80);
      ctx.textAlign = "right";
      ctx.font = `500 11px ${FONT_MONO}`;
      ctx.fillText(b.footRight, bx + bW - 20, bridgeY + 80);
    });

    // Section Heading: 破幕
    let curY = bridgeY + bridgeH + 34;
    const anyPoolOff = pools.some((p) => p.hasAnyOff);
    const poolsRightBase = options.hideBeginner && pools.length < rawPools.length
      ? `核心 ${pools.length} 个卡池（已隐藏首演）`
      : `全部 ${pools.length} 个卡池`;
    const poolsRightText = anyPoolOff ? `${poolsRightBase} · 银星为同轮保底，UP 按本轮总抽数评级` : poolsRightBase;
    drawSectionHeader(ctx, imgs, pal, PAD, curY, "破幕", "REVELATION POOLS", poolsRightText);
    curY += poolsTitleH;

    const goldFrame = imgs.get(OFFICIAL.goldFrame);
    const motiveFrame = imgs.get(OFFICIAL.motiveFrame);
    const avFrame = imgs.get(OFFICIAL.avatarFrame);

    const drawPoolCard = (pool, cx, cy, cw, ch, cfg, grid) => {
      const { banH, tileW, motiveSc, goldSc, padX, stepY } = cfg;
      // 动机池下卡左右内收至银框外细边与内雕花之间的暗槽中心（距外沿 6.5px × scale）
      const lowerInset = pool.isMotive ? 6.5 * motiveSc : 0;
      const lowerBorder = pool.isMotive ? pal.poolSilverBorder : pal.poolGoldBorder;
      fillRoundRect(
        ctx,
        cx + lowerInset,
        cy + banH - 4,
        cw - lowerInset * 2,
        ch - banH + 4,
        [0, 0, 10, 10],
        pal.card,
        lowerBorder,
        1.5
      );

      // Upper banner artwork + official 9-slice frame
      if (pool.isMotive) {
        const sc = motiveSc;
        const bx = cx + 46 * sc;
        const by = cy + 20 * sc;
        const bw = cw - (46 + 45) * sc;
        const bh = banH - (20 + 48) * sc;
        fillRoundRect(ctx, bx, by, bw, bh, 2, "#141928");
        const bImg = imgs.get(pool.bannerSrc) || bg2;
        if (bImg) drawCover(ctx, bImg, bx, by, bw, bh, 0.5, 2, pool.bannerAdjust);
        if (motiveFrame) {
          drawNineSlice(ctx, motiveFrame, [225, 101, 342, 268], cx, cy, cw, banH, sc, [70, 16, 0, 115], 1);
        }
      } else {
        const sc = goldSc;
        fillRoundRect(ctx, cx, cy, cw, banH, [5, 5, 2, 2], "#141928");
        const bImg = imgs.get(pool.bannerSrc) || bg2;
        if (bImg) drawCover(ctx, bImg, cx, cy, cw, banH, 0.36, [5, 5, 2, 2], pool.bannerAdjust);
        if (goldFrame) {
          drawNineSlice(ctx, goldFrame, [352, 292, 319, 214], cx, cy, cw, banH, sc, [40, 39, 15, 38], 0.96);
        }
      }

      // H2 简洁头栏：去眉标重复行，单池炼金评级直挂标题右侧
      const bx = cx + padX;
      const innerW = cw - padX * 2;
      let y = cy + banH + 16;
      ctx.fillStyle = pal.ink;
      ctx.font = `600 20px ${FONT_SERIF}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(pool.name, bx, y + 12);
      const nameW = ctx.measureText(pool.name).width;

      if (pool.tier?.title) {
        const pAlc = alchemyTierPalette(pool.tier.tone, pal);
        ctx.font = `600 10.5px ${FONT_SANS}`;
        const gw = ctx.measureText(pool.tier.title).width + 18;
        fillRoundRect(ctx, bx + nameW + 9, y + 1.5, gw, 21, 10.5, pAlc.badgeFill, pAlc.badgeStroke, 1);
        ctx.fillStyle = pAlc.badgeText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(pool.tier.title, bx + nameW + 9 + gw / 2, y + 12);
      }

      ctx.textAlign = "right";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = pal.ink;
      ctx.font = `700 18px ${FONT_MONO}`;
      ctx.fillText(String(pool.total), cx + cw - padX - 16, y + 19);
      ctx.fillStyle = pal.muted;
      ctx.font = `400 11px ${FONT_SANS}`;
      ctx.fillText("抽", cx + cw - padX, y + 18);

      // 2x2 Stats Grid
      y += 32;
      const statsGap = cw >= 420 ? 28 : 14;
      const halfW = (innerW - statsGap) / 2;
      pool.statsRows.forEach(([k, v], i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const sx = bx + col * (halfW + statsGap);
        const sy = y + row * 22;
        ctx.fillStyle = pal.muted;
        ctx.font = `500 11px ${FONT_SANS}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(k, sx, sy);
        ctx.fillStyle = pal.ink;
        ctx.font = `600 11px ${FONT_MONO}`;
        ctx.textAlign = "right";
        ctx.fillText(String(v), sx + halfW, sy);
      });

      y += 50;
      ctx.fillStyle = pal.border;
      ctx.fillRect(bx, y, innerW, 1);
      y += 14;

      for (const { it, x, row, linked } of grid.cells) {
        const ax = bx + x;
        const ay = y + row * stepY;
        const ah = drawSquareLilyAvatar(ctx, avFrame, imgs.get(it.avatarSrc), {
          x: ax, y: ay, w: tileW, isMotive: it.isMotive, isCurrent: it.isCurrent,
          currentText: it.currentText, fallbackChar: it.name, lowerBound: it.gapIsLowerBound,
          artAdjust: it.avatarAdjust, pal,
        });
        if (linked) drawCycleStar(ctx, imgs, ax - grid.gap / 2, ay + ah / 2, Math.min(16, grid.gap - 8));
        drawMedallionCost(ctx, pal, it, ax + tileW / 2, ay + ah + 11, { fontSize: 11, offSize: 10, dotR: 3 });
      }
    };

    rowSpecs.forEach((row, rIdx) => {
      row.pools.forEach((pool, cIdx) => {
        const cx = PAD + cIdx * (row.cw + row.gap);
        drawPoolCard(pool, cx, curY, row.cw, row.rowH, row, row.grids[cIdx]);
      });
      curY += row.rowH + (rIdx < rowSpecs.length - 1 ? rowGap : 26);
    });

    drawFooter(ctx, imgs, pal, W, curY + 6, { compact: true });
  }

  // -------------------------------------------------------------------------
  // 2. 「常规统计」长图（单层金藤九宫格整框 + 成就标签 + 6 KPI + 成对总览 + 卡片/列表）
  // -------------------------------------------------------------------------
  function renderStandardPoster(canvas, payload, options, imgs) {
    const pal = themePalette(options.theme);
    const layout = options.stdLayout === "list" ? "list" : "card";
    const W = 1080;
    const DPR = 2;
    const PAD = 44;
    const FOLIO_W = W - PAD * 2; // 992
    const INNER_X = PAD + 48;
    const INNER_W = FOLIO_W - 96; // 896
    const uidLine = maskUidText(payload.account, options.hideUid);

    // Pre-calculate exact heights so the outer 9-slice gold frame fits with zero wasted gap
    const topBarH = 82;
    const summaryH = 248 + (payload.badges?.length ? 34 : 0);

    // Roster layout
    const rosterEntries = payload.rosterGroups || [];
    const rosterPairGap = 24;
    const rosterItemGap = 18;
    const rosterRows = (() => {
      let cx = 0;
      let rows = 1;
      for (const g of rosterEntries) {
        const gw = g.paired ? 62 * 2 + rosterPairGap : 62;
        if (cx > 0 && cx + gw > INNER_W) {
          rows += 1;
          cx = 0;
        }
        cx += gw + rosterItemGap;
      }
      return rosterEntries.length ? rows : 0;
    })();
    const rosterH = 44 + (rosterRows ? rosterRows * 92 + 12 : 24);

    // Pool breakdown height
    const stdSourcePools = (payload.pools || []).filter((p) => !(options.hideBeginner && p.poolId === "4001"));
    const activePools = stdSourcePools.filter((p) => p.total > 0);
    const displayPools = activePools.length ? activePools : stdSourcePools.slice(0, 1);

    const cardTileW = 64;
    const cardStep = Math.round(cardTileW * 820 / 866) + 28;
    const listStep = 68;
    const grids = layout === "card" ? displayPools.map((p) => tileGrid(p.items, INNER_W - 36, cardTileW)) : [];

    let poolsBlockH = 0;
    const poolHeights = displayPools.map((p, i) => layout === "card"
      ? 62 + grids[i].rows * cardStep + 10
      : 58 + Math.max(1, p.items.length) * listStep + 16);
    for (const h of poolHeights) poolsBlockH += h + 18;
    const legendH = 32;
    const folioH = summaryH + rosterH + poolsBlockH + legendH + 34;
    const footerH = 68;
    const totalH = topBarH + folioH + footerH + 28;

    canvas.width = W * DPR;
    canvas.height = Math.ceil(totalH) * DPR;
    const ctx = canvas.getContext("2d");
    ctx.scale(DPR, DPR);

    // Page backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, totalH);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, totalH);

    // Top section header
    drawSectionHeader(ctx, imgs, pal, PAD, 22, "常规统计", "STANDARD SUMMARY", uidLine);

    // Unified single-frame 3B Gold Folio
    const folioY = topBarH;
    fillRoundRect(ctx, PAD, folioY, FOLIO_W, folioH, 6, pal.card);

    // Subtle upper warm tint (3B seamless no-divider transition)
    const upperGrad = ctx.createLinearGradient(0, folioY, 0, folioY + summaryH);
    if (pal.isPaper) {
      upperGrad.addColorStop(0, "rgba(198, 152, 72, 0.085)");
      upperGrad.addColorStop(0.76, "rgba(198, 152, 72, 0.02)");
      upperGrad.addColorStop(1, "rgba(198, 152, 72, 0)");
    } else {
      upperGrad.addColorStop(0, "rgba(223, 196, 141, 0.055)");
      upperGrad.addColorStop(0.76, "rgba(223, 196, 141, 0.015)");
      upperGrad.addColorStop(1, "rgba(223, 196, 141, 0)");
    }
    fillRoundRect(ctx, PAD, folioY, FOLIO_W, summaryH, [6, 6, 0, 0], upperGrad);

    let y = folioY + 38;
    ctx.fillStyle = pal.accent;
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("抽卡总结", INNER_X, y);

    ctx.fillStyle = pal.muted;
    ctx.font = `400 13px ${FONT_SANS}`;
    ctx.fillText(payload.tier.pill, INNER_X, y + 22);

    const stdAlc = alchemyTierPalette(payload.tier.tone, pal);
    ctx.fillStyle = stdAlc.summaryTitle;
    ctx.font = `700 44px ${FONT_SERIF}`;
    ctx.fillText(payload.tier.title, INNER_X, y + 46);

    const badgeTop = y + 104;
    if (payload.badges?.length) {
      drawAchievementPills(ctx, payload.badges, INNER_X, badgeTop, INNER_W, pal, false);
    }

    // 6-KPI Strip
    const kpiY = badgeTop + (payload.badges?.length ? 42 : 12);
    ctx.fillStyle = pal.border;
    ctx.fillRect(INNER_X, kpiY, INNER_W, 1);

    const kpis = payload.stdKpis || [];
    const kW = INNER_W / Math.max(1, kpis.length);
    kpis.forEach(([lbl, val, unit], idx) => {
      const kx = INNER_X + idx * kW;
      if (idx > 0) {
        ctx.fillStyle = pal.border;
        ctx.fillRect(kx, kpiY + 18, 1, 46);
      }
      const padL = idx > 0 ? 16 : 0;
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(lbl, kx + padL, kpiY + 18);

      ctx.fillStyle = pal.accent;
      ctx.font = `700 26px ${FONT_MONO}`;
      ctx.fillText(String(val), kx + padL, kpiY + 37);
      if (unit) {
        const vw = ctx.measureText(String(val)).width;
        ctx.fillStyle = pal.muted;
        ctx.font = `400 12px ${FONT_SANS}`;
        ctx.fillText(unit, kx + padL + vw + 2, kpiY + 48);
      }
    });

    // Five-Star Roster with Verified Pair Capsules
    y = folioY + summaryH + 6;
    ctx.fillStyle = pal.ink;
    ctx.font = `600 19px ${FONT_SERIF}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("五星记录", INNER_X, y + 18);
    const rw = ctx.measureText("五星记录").width;
    ctx.fillStyle = pal.muted;
    ctx.font = `400 12px ${FONT_SANS}`;
    ctx.fillText(payload.rosterSummary || "", INNER_X + rw + 14, y + 17);

    const avFrame = imgs.get(OFFICIAL.avatarFrame);
    let rx = INNER_X;
    let ry = y + 36;
    for (const g of rosterEntries) {
      const gw = g.paired ? 62 * 2 + rosterPairGap : 62;
      if (rx > INNER_X && rx + gw > INNER_X + INNER_W) {
        rx = INNER_X;
        ry += 92;
      }
      if (g.paired) {
        g.items.forEach((it, idx) => {
          const ix = rx + idx * (62 + rosterPairGap);
          const ah = drawSquareLilyAvatar(ctx, avFrame, imgs.get(it.avatarSrc), {
            x: ix,
            y: ry,
            w: 62,
            isMotive: Boolean(it.isMotive),
            fallbackChar: it.name,
            badgeText: `×${it.count}`,
            artAdjust: it.avatarAdjust || null,
            pal,
          });
          ctx.fillStyle = pal.muted;
          ctx.font = `500 10px ${FONT_SANS}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(truncateText(ctx, it.name, 64), ix + 31, ry + ah + 5);
        });
        drawCycleStar(ctx, imgs, rx + 62 + rosterPairGap / 2, ry + 62 * 410 / 866, 16, "pairStar");
      } else {
        const it = g.items[0];
        const ah = drawSquareLilyAvatar(ctx, avFrame, imgs.get(it.avatarSrc), {
          x: rx,
          y: ry,
          w: 62,
          isMotive: Boolean(it.isMotive),
          fallbackChar: it.name,
          badgeText: `×${it.count}`,
          artAdjust: it.avatarAdjust || null,
          pal,
        });
        ctx.fillStyle = pal.muted;
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(truncateText(ctx, it.name, 64), rx + 31, ry + ah + 5);
      }
      rx += gw + rosterItemGap;
    }

    // Pool Breakdown (Card View OR List View)
    y = folioY + summaryH + rosterH + 8;
    displayPools.forEach((pool, pIdx) => {
      const ph = poolHeights[pIdx];
      fillRoundRect(ctx, INNER_X, y, INNER_W, ph, 10, pal.cardAlt, pal.border, 1);

      // Pool sub-card header
      const hx = INNER_X + 18;
      const hy = y + 14;
      ctx.fillStyle = pal.ink;
      ctx.font = `600 16px ${FONT_SERIF}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(pool.name, hx, hy + 13);
      const nw = ctx.measureText(pool.name).width;

      // Grade pill（同步全局炼金四色体系）
      ctx.font = `600 11px ${FONT_SANS}`;
      const gw = ctx.measureText(pool.tier.title).width + 18;
      const pAlc = alchemyTierPalette(pool.tier.tone, pal);
      fillRoundRect(ctx, hx + nw + 10, hy + 2, gw, 22, 11, pAlc.badgeFill, pAlc.badgeStroke, 1);
      ctx.fillStyle = pAlc.badgeText;
      ctx.textAlign = "center";
      ctx.fillText(pool.tier.title, hx + nw + 10 + gw / 2, hy + 13.5);

      // Right 3 KPIs
      let kx = INNER_X + INNER_W - 18;
      for (const [val, lbl] of [...pool.cardKpis].reverse()) {
        ctx.textAlign = "right";
        ctx.fillStyle = pal.muted;
        ctx.font = `500 10px ${FONT_SANS}`;
        ctx.fillText(lbl, kx, hy + 24);
        ctx.fillStyle = pal.accent;
        ctx.font = `700 15px ${FONT_MONO}`;
        ctx.fillText(val, kx, hy + 8);
        kx -= 114;
      }

      ctx.fillStyle = pal.border;
      ctx.fillRect(INNER_X + 18, y + 48, INNER_W - 36, 1);

      const items = pool.items;
      if (layout === "card") {
        const grid = grids[pIdx];
        grid.cells.forEach(({ it, x, row, linked }) => {
          const tx = INNER_X + 18 + x;
          const ty = y + 62 + row * cardStep;
          const ah = drawSquareLilyAvatar(ctx, avFrame, imgs.get(it.avatarSrc), {
            x: tx, y: ty, w: cardTileW, isMotive: it.isMotive,
            isCurrent: it.isCurrent, currentText: it.currentText, fallbackChar: it.name,
            lowerBound: it.gapIsLowerBound, artAdjust: it.avatarAdjust, pal,
          });
          if (linked) drawCycleStar(ctx, imgs, tx - grid.gap / 2, ty + ah / 2, Math.min(16, grid.gap - 8));
          drawMedallionCost(ctx, pal, it, tx + cardTileW / 2, ty + ah + 12, { fontSize: 12, offSize: 11, dotR: 3.3 });
        });
      } else {
        let ly = y + 58;
        const barMaxW = 540;
        items.forEach((it, idx) => {
          const linked = sameCycle(it, items[idx - 1]);
          if (idx > 0) {
            ctx.fillStyle = pal.border;
            const start = linked ? 78 : 18;
            ctx.fillRect(INNER_X + start, ly - 9, INNER_W - 18 - start, 1);
            if (linked) drawCycleStar(ctx, imgs, INNER_X + 42, ly + 2 + 48 * 410 / 866 - listStep / 2, 14);
          }
          drawSquareLilyAvatar(ctx, avFrame, imgs.get(it.avatarSrc), {
            x: INNER_X + 18,
            y: ly + 2,
            w: 48,
            isMotive: Boolean(it.isMotive),
            isCurrent: Boolean(it.isCurrent),
            currentText: it.currentText,
            fallbackChar: it.name,
            lowerBound: it.gapIsLowerBound,
            artAdjust: it.avatarAdjust || null,
            pal,
          });

          const mx = INNER_X + 78;
          ctx.fillStyle = pal.ink;
          ctx.font = `600 13px ${FONT_SANS}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(it.name, mx, ly + 4);
          const nmW = ctx.measureText(it.name).width;
          if (!it.isCurrent && it.tagText) {
            ctx.fillStyle = it.isOff ? pal.offRed : pal.muted;
            ctx.font = `600 11px ${FONT_SANS}`;
            ctx.fillText(it.tagText, mx + nmW + 8, ly + 6);
          }

          const by = ly + 25;
          const fw = Math.max(66, Math.round(it.progress / 100 * barMaxW));
          drawGapBar(ctx, pal, it, mx, by, fw, 12);
          if (pool.hasUp && it.isUp) {
            const tagX = mx + fw + 8;
            fillRoundRect(ctx, tagX, by + 3, 30, 16, 8, pal.upBg, pal.upBorder, 1);
            ctx.fillStyle = pal.upText;
            ctx.font = `700 10px ${FONT_MONO}`;
            ctx.textAlign = "center";
            ctx.fillText("UP", tagX + 15, by + 11.5);
          }

          ctx.fillStyle = pal.muted;
          ctx.font = `500 11px ${FONT_MONO}`;
          ctx.textAlign = "right";
          ctx.textBaseline = "middle";
          ctx.fillText(it.isCurrent ? (it.hint || "") : (it.dateShort || ""), INNER_X + INNER_W - 18, ly + 28);
          ly += listStep;
        });
      }
      y += ph + 18;
    });

    // Legend row
    const legY = y + 2;
    let lx = INNER_X;
    for (const [col, txt] of [[pal.greenLight, "≤30 抽 欧"], [pal.goldBarLight, "31–69 抽 平"], [pal.redBarLight, "≥70 抽 非"]]) {
      if (layout === "card") {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(lx + 4.5, legY + 7.5, 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        fillRoundRect(ctx, lx, legY + 3, 9, 9, 2, col);
      }
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(txt, lx + 14, legY + 1);
      lx += ctx.measureText(txt).width + 32;
    }
    drawOffLegendItem(ctx, imgs, lx, legY, pal);

    // Overlay single official 9-slice gold frame around the entire folio (Mode 3B)
    const goldFrame = imgs.get(OFFICIAL.goldFrame);
    if (goldFrame) {
      drawNineSlice(ctx, goldFrame, [352, 292, 319, 214], PAD, folioY, FOLIO_W, folioH, 0.42, [40, 39, 15, 38], pal.isPaper ? 0.90 : 0.94);
    }

    drawFooter(ctx, imgs, pal, W, folioY + folioH + 22);
  }

  function calendarBannerPalette(tone, isPaper) {
    if (isPaper) {
      switch (tone) {
        case "tone-rose": return ["#f5e8eb", "#ecd9df", "rgba(182, 74, 96, 0.24)"];
        case "tone-silver": return ["#eaeef5", "#dde4f0", "rgba(92, 114, 152, 0.24)"];
        case "tone-debut": return ["#f3efe4", "#e8e1ce", "rgba(154, 110, 40, 0.24)"];
        case "tone-mist": return ["#eeece8", "#e5e3de", "rgba(34, 42, 64, 0.14)"];
        default: return ["#f6efe0", "#ede1c8", "rgba(164, 122, 52, 0.26)"];
      }
    }
    switch (tone) {
      case "tone-rose": return ["#251520", "#191322", "rgba(217, 107, 120, 0.28)"];
      case "tone-silver": return ["#182136", "#141a2b", "rgba(168, 186, 214, 0.28)"];
      case "tone-debut": return ["#241f18", "#161a2a", "rgba(223, 196, 141, 0.26)"];
      case "tone-mist": return ["#151a2a", "#121624", "rgba(180, 190, 212, 0.16)"];
      default: return ["#251f18", "#171b2d", "rgba(223, 196, 141, 0.28)"];
    }
  }

  const CAL_ROW_STEP = 56;
  function measureCalendarBlockH(blk) {
    const headH = 78;
    if (!blk.totalInPeriod || blk.totalInPeriod <= 0) return headH;
    const rowCount = blk.rows && blk.rows.length > 0 ? blk.rows.length : 1;
    return headH + 10 + rowCount * CAL_ROW_STEP + 8;
  }

  function measureCalendarPoolH(cp) {
    const blocks = cp.blocks || [];
    let bodyH = 0;
    blocks.forEach((blk, idx) => {
      bodyH += measureCalendarBlockH(blk) + (idx < blocks.length - 1 ? 12 : 0);
    });
    return 54 + bodyH + 22;
  }

  function renderCalendarPoster(canvas, payload, options, imgs) {
    const pal = themePalette(options.theme);
    const W = 1080;
    const DPR = 2;
    const PAD = 44;
    const INNER_W = W - PAD * 2; // 992
    const COL_GAP = 38;
    const COL_W = (INNER_W - COL_GAP) / 2; // 477
    const uidLine = maskUidText(payload.account, options.hideUid);

    const allCalPools = (payload.calendarPools || []).filter(
      (cp) => !(options.hideBeginner && cp.poolId === "4001")
    );
    const visiblePools = allCalPools.filter((cp) => cp.hasUp || cp.total > 0);
    const displayPools = visiblePools.length ? visiblePools : allCalPools.slice(0, 2);

    const rows = [];
    for (let i = 0; i < displayPools.length; i += 2) {
      if (i + 1 < displayPools.length) rows.push([displayPools[i], displayPools[i + 1]]);
      else rows.push([displayPools[i]]);
    }

    const topBarH = 84;
    const summaryH = 82;
    let gridH = 0;
    const rowHeights = rows.map((pair) => {
      const h = Math.max(...pair.map((cp) => measureCalendarPoolH(cp)));
      gridH += h + 24;
      return h;
    });
    const legendH = 30;
    const footerH = 68;
    const totalH = topBarH + summaryH + 22 + gridH + legendH + footerH + 16;

    canvas.width = W * DPR;
    canvas.height = Math.ceil(totalH) * DPR;
    const ctx = canvas.getContext("2d");
    ctx.scale(DPR, DPR);

    // Page backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, totalH);
    bgGrad.addColorStop(0, pal.bgTop);
    bgGrad.addColorStop(1, pal.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, totalH);

    // Top section header
    drawSectionHeader(ctx, imgs, pal, PAD, 22, "剧目档期", "BANNER SCHEDULE", uidLine);

    // Compact summary ribbon
    const sumY = topBarH;
    fillRoundRect(ctx, PAD, sumY, INNER_W, summaryH, 10, pal.card, pal.border, 1);

    const calAlc = alchemyTierPalette(payload.tier.tone, pal);
    ctx.fillStyle = calAlc.summaryTitle;
    ctx.font = `700 26px ${FONT_SERIF}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(payload.tier.title, PAD + 22, sumY + 32);
    const titleW = ctx.measureText(payload.tier.title).width;

    if (payload.dateSpan) {
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT_MONO}`;
      ctx.fillText(payload.dateSpan, PAD + 22 + titleW + 14, sumY + 34);
    }

    ctx.fillStyle = pal.muted;
    ctx.font = `400 12px ${FONT_SANS}`;
    ctx.fillText(payload.tier.pill || "", PAD + 22, sumY + 60);

    // Right 4 compact KPIs
    const kpis = (payload.stdKpis || []).slice(0, 4);
    const kpiW = 118;
    const kpiStartX = PAD + INNER_W - 18 - kpis.length * kpiW;
    kpis.forEach((item, idx) => {
      const [label, val, unit] = Array.isArray(item) ? item : [item.label, item.val, item.unit];
      const kx = kpiStartX + idx * kpiW;
      if (idx > 0) {
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(kx, sumY + 18);
        ctx.lineTo(kx, sumY + summaryH - 18);
        ctx.stroke();
      }
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(String(label ?? ""), kx + 14, sumY + 18);

      ctx.fillStyle = pal.accent;
      ctx.font = `700 20px ${FONT_MONO}`;
      ctx.fillText(String(val ?? "—"), kx + 14, sumY + 38);
      if (unit) {
        const vw = ctx.measureText(String(val ?? "—")).width;
        ctx.fillStyle = pal.muted;
        ctx.font = `400 11px ${FONT_SANS}`;
        ctx.fillText(String(unit), kx + 14 + vw + 3, sumY + 46);
      }
    });

    const goldFrame = imgs.get(OFFICIAL.goldFrame);
    const motiveFrame = imgs.get(OFFICIAL.motiveFrame);
    const avFrame = imgs.get(OFFICIAL.avatarFrame);

    let y = sumY + summaryH + 22;
    rows.forEach((pair, rIdx) => {
      const rowH = rowHeights[rIdx];
      const isSolo = pair.length === 1;
      pair.forEach((cp, cIdx) => {
        const cw = isSolo ? INNER_W : COL_W;
        const cx = PAD + (isSolo ? 0 : cIdx * (COL_W + COL_GAP));
        const cy = y;

        fillRoundRect(
          ctx,
          cp.isMotive ? cx + 2 : cx,
          cp.isMotive ? cy + 2 : cy,
          cp.isMotive ? cw - 4 : cw,
          cp.isMotive ? rowH - 4 : rowH,
          6,
          pal.card
        );

        // Pool header bar
        const ix = cx + 22;
        const iw = cw - 44;
        let by = cy + 20;

        ctx.save();
        ctx.translate(ix + 5, by + 10);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = cp.isMotive ? (pal.isPaper ? "#6e7c92" : "#b8c7e0") : pal.accent;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();

        ctx.fillStyle = pal.ink;
        ctx.font = `700 16px ${FONT_SERIF}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(cp.name, ix + 18, by + 10);
        const nameW = ctx.measureText(cp.name).width;

        ctx.font = `500 10px ${FONT_SANS}`;
        const bw = ctx.measureText(cp.badge).width + 14;
        fillRoundRect(ctx, ix + 18 + nameW + 8, by + 1, bw, 18, 9, pal.track, pal.border, 1);
        ctx.fillStyle = pal.muted;
        ctx.textAlign = "center";
        ctx.fillText(cp.badge, ix + 18 + nameW + 8 + bw / 2, by + 10.5);

        ctx.fillStyle = pal.muted;
        ctx.font = `500 11px ${FONT_MONO}`;
        ctx.textAlign = "right";
        ctx.fillText(cp.summaryRight, ix + iw - 18, by + 10.5);

        by += 32;

        (cp.blocks || []).forEach((blk) => {
          const bh = measureCalendarBlockH(blk);
          const headH = 78;
          const [c1, c2, bdCol] = calendarBannerPalette(blk.tone, pal.isPaper);
          fillRoundRect(ctx, ix, by, iw, bh, 9, pal.cardAlt, bdCol, 1);

          const hGrad = ctx.createLinearGradient(ix, by, ix + iw, by);
          hGrad.addColorStop(0, c1);
          hGrad.addColorStop(1, c2);
          fillRoundRect(ctx, ix, by, iw, headH, blk.totalInPeriod > 0 ? [9, 9, 0, 0] : 9, hGrad);

          const artImg = blk.artSrc ? imgs.get(blk.artSrc) : null;
          if (artImg && artImg.naturalWidth) {
            const artW = Math.min(230, Math.round(iw * 0.52));
            const artX = ix + iw - artW;
            // 不扩大画幅与羽化距离，在离屏画布用高次幂 Alpha 蒙版（destination-in）压死左缘并快速过渡到清晰主体
            const artLayer = document.createElement("canvas");
            artLayer.width = artW * DPR;
            artLayer.height = headH * DPR;
            const actx = artLayer.getContext("2d");
            actx.scale(DPR, DPR);
            const calDefaultAdj = blk.isMotiveArt
              ? null
              : { py: 40, ox: 14, oy: 40, tx: 4, scale: 1.5 };
            drawCover(
              actx,
              artImg,
              0,
              0,
              artW,
              headH,
              blk.isMotiveArt ? 0.5 : 0.4,
              0,
              blk.artAdjust || calDefaultAdj
            );
            actx.globalCompositeOperation = "destination-in";
            const mask = actx.createLinearGradient(0, 0, artW, 0);
            if (blk.isMotiveArt) {
              // 动机 2:1 宽幅构图：前 20% 强压边防接缝，54% 即完全清晰以保留中左主体
              mask.addColorStop(0, "rgba(0, 0, 0, 0)");
              mask.addColorStop(0.04, "rgba(0, 0, 0, 0)");
              mask.addColorStop(0.12, "rgba(0, 0, 0, 0.015)");
              mask.addColorStop(0.20, "rgba(0, 0, 0, 0.08)");
              mask.addColorStop(0.30, "rgba(0, 0, 0, 0.28)");
              mask.addColorStop(0.40, "rgba(0, 0, 0, 0.62)");
              mask.addColorStop(0.48, "rgba(0, 0, 0, 0.90)");
              mask.addColorStop(0.54, "rgba(0, 0, 0, 1)");
              mask.addColorStop(1, "rgba(0, 0, 0, 1)");
            } else {
              // 角色构图：最左缘 0%–22% 完全压零并极缓起坡消除外缘痕迹，78% 收口保住右侧人物清晰度
              mask.addColorStop(0, "rgba(0, 0, 0, 0)");
              mask.addColorStop(0.22, "rgba(0, 0, 0, 0)");
              mask.addColorStop(0.30, "rgba(0, 0, 0, 0.008)");
              mask.addColorStop(0.38, "rgba(0, 0, 0, 0.04)");
              mask.addColorStop(0.46, "rgba(0, 0, 0, 0.15)");
              mask.addColorStop(0.54, "rgba(0, 0, 0, 0.38)");
              mask.addColorStop(0.62, "rgba(0, 0, 0, 0.68)");
              mask.addColorStop(0.70, "rgba(0, 0, 0, 0.92)");
              mask.addColorStop(0.78, "rgba(0, 0, 0, 1)");
              mask.addColorStop(1, "rgba(0, 0, 0, 1)");
            }
            actx.fillStyle = mask;
            actx.fillRect(0, 0, artW, headH);

            ctx.save();
            roundRectPath(ctx, ix + 1, by + 1, iw - 2, headH - 2, blk.totalInPeriod > 0 ? [8, 8, 0, 0] : 8);
            ctx.clip();
            ctx.globalAlpha = pal.isPaper ? 0.80 : 0.88;
            ctx.drawImage(artLayer, artX, by, artW, headH);
            ctx.restore();
          }

          const tx = ix + 14;
          ctx.fillStyle = pal.ink;
          ctx.font = `700 15px ${FONT_SERIF}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          const titleShown = truncateText(ctx, blk.title, iw - 140);
          ctx.fillText(titleShown, tx, by + 27);
          let curX = tx + ctx.measureText(titleShown).width + 8;

          if (blk.dateRange) {
            ctx.fillStyle = pal.muted;
            ctx.font = `500 11px ${FONT_MONO}`;
            ctx.fillText(blk.dateRange, curX, by + 28);
            curX += ctx.measureText(blk.dateRange).width + 8;
          }
          if (blk.statusLabel) {
            ctx.font = `600 10px ${FONT_SANS}`;
            const sw = ctx.measureText(blk.statusLabel).width + 12;
            if (curX + sw < ix + iw - 10) {
              const isNow = blk.statusKind === "now";
              fillRoundRect(
                ctx, curX, by + 18, sw, 18, 9,
                isNow ? pal.accentSoft : pal.track,
                isNow ? pal.accentBorder : pal.border,
                1
              );
              ctx.fillStyle = isNow ? pal.accent : pal.muted;
              ctx.textAlign = "center";
              ctx.fillText(blk.statusLabel, curX + sw / 2, by + 27.5);
            }
          }

          ctx.textAlign = "left";
          ctx.fillStyle = pal.ink;
          ctx.font = `600 12px ${FONT_SANS}`;
          ctx.fillText(blk.metaPrimary, tx, by + 54);
          let mx = tx + ctx.measureText(blk.metaPrimary).width + 12;
          ctx.fillStyle = pal.muted;
          ctx.font = `500 11px ${FONT_SANS}`;
          for (const mi of blk.metaItems || []) {
            if (mx + ctx.measureText(mi).width > ix + iw - 12) break;
            ctx.fillText(mi, mx, by + 54);
            mx += ctx.measureText(mi).width + 12;
          }

          if (blk.totalInPeriod > 0) {
            let ry = by + headH + 10;
            const barX = ix + 56;
            const barMaxW = iw - 70;
            const rowsToDraw = blk.rows && blk.rows.length > 0
              ? blk.rows
              : [{ isCurrent: true, gap: blk.totalInPeriod, gapText: String(blk.totalInPeriod) }];

            rowsToDraw.forEach((row, rRowIdx) => {
              const isLast = rRowIdx === rowsToDraw.length - 1;
              if (sameCycle(row, rowsToDraw[rRowIdx - 1])) {
                drawCycleStar(ctx, imgs, ix + 30, ry + 2 + 36 * 410 / 866 - CAL_ROW_STEP / 2, 14);
              }
              drawSquareLilyAvatar(ctx, avFrame, imgs.get(row.avatarSrc), {
                x: ix + 12, y: ry + 2, w: 36, isCurrent: row.isCurrent, currentText: "当前",
                isMotive: row.isMotive, fallbackChar: row.name, artAdjust: row.avatarAdjust, pal,
              });
              const carryTxt = isLast ? blk.carryText : "";
              ctx.font = `500 10px ${FONT_MONO}`;
              const carryW = carryTxt ? Math.ceil(ctx.measureText(carryTxt).width) + 14 : 0;
              const laneRight = barX + barMaxW - carryW - 6;
              const pct = Math.min(68, Math.max(18, (row.gap / cp.hardPity) * 68));
              const fw = Math.min(laneRight - barX - (row.isOff ? 29 : 0), Math.max(50, Math.round(pct / 100 * barMaxW)));
              const barY = ry + 9;
              drawGapBar(ctx, pal, row, barX, barY, fw, 11);
              const bx = barX + fw + 7;
              if (row.isOff) {
                drawOffSeal(ctx, bx + 10, barY + 11, 10, pal);
              } else if (row.luckBadge) {
                ctx.font = `600 10px ${FONT_SANS}`;
                const lw = ctx.measureText(row.luckBadge).width + 12;
                if (bx + lw <= laneRight) {
                  fillRoundRect(ctx, bx, barY + 2, lw, 18, 9, pal.accentSoft, pal.accentBorder, 1);
                  ctx.fillStyle = pal.accent;
                  ctx.textAlign = "center";
                  ctx.fillText(row.luckBadge, bx + lw / 2, barY + 11.5);
                }
              }

              if (carryTxt) {
                ctx.font = `500 10px ${FONT_MONO}`;
                const px = barX + barMaxW - carryW;
                fillRoundRect(ctx, px, barY + 2, carryW, 18, 9, pal.card, pal.border, 1);
                ctx.fillStyle = pal.muted;
                ctx.textAlign = "center";
                ctx.fillText(carryTxt, px + carryW / 2, barY + 11.5);
              }

              ry += CAL_ROW_STEP;
            });
          }

          by += bh + 12;
        });

        if (cp.isMotive && motiveFrame) {
          ctx.save();
          if (pal.isPaper) {
            ctx.shadowColor = "rgba(17, 23, 38, 0.36)";
            ctx.shadowBlur = 3;
            ctx.shadowOffsetY = 1;
          }
          drawNineSlice(ctx, motiveFrame, [225, 101, 342, 268], cx, cy, cw, rowH, 0.20, [70, 16, 0, 115], pal.isPaper ? 0.94 : 0.98);
          ctx.restore();
        } else if (goldFrame) {
          drawNineSlice(ctx, goldFrame, [352, 292, 319, 214], cx, cy, cw, rowH, 0.34, [40, 39, 15, 38], pal.isPaper ? 0.88 : 0.92);
        }
      });
      y += rowH + 24;
    });

    // Legend row
    let lx = PAD + 4;
    for (const [col, txt] of [[pal.greenLight, "≤30 抽 欧"], [pal.goldBarLight, "31–69 抽 平"], [pal.redBarLight, "≥70 抽 非"]]) {
      fillRoundRect(ctx, lx, y + 3, 9, 9, 2, col);
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT_SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(txt, lx + 14, y + 1);
      lx += ctx.measureText(txt).width + 32;
    }
    drawOffLegendItem(ctx, imgs, lx, y, pal);

    drawFooter(ctx, imgs, pal, W, y + legendH + 10);
  }

  async function renderPoster(canvas, payload, options = {}) {
    const mode = options.mode === "standard" || options.mode === "calendar" ? options.mode : "revelation";
    const opts = {
      mode,
      stdLayout: options.stdLayout === "list" ? "list" : "card",
      theme: options.theme === "paper" ? "paper" : "noir",
      hideUid: options.hideUid !== false,
      hideBeginner: Boolean(options.hideBeginner),
    };
    const imgs = await preloadImages(payload, opts);
    if (options.isCurrent && !options.isCurrent()) return;
    if (opts.mode === "standard") {
      renderStandardPoster(canvas, payload, opts, imgs);
    } else if (opts.mode === "calendar") {
      renderCalendarPoster(canvas, payload, opts, imgs);
    } else {
      renderRevelationPoster(canvas, payload, opts, imgs);
    }
    return { width: canvas.width, height: canvas.height };
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("无法导出 PNG 图像"));
      }, "image/png");
    });
  }

  window.SilverPalaceShare = { renderPoster, renderCalendarPoster, canvasToBlob };
})();
