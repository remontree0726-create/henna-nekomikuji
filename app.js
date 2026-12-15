(function () {
  "use strict";

  var DATA = window.NEKO_DATA;

  /* スタンプ販売開始後に true にすると、LINEスタンプのボタンが出るにゃ
     ※ 2026-12-10 第1弾「ヘンな猫みくじ」販売開始にて true にしたにゃ */
  var LINE_STICKER_RELEASED = true;

  /* LINEスタンプのストアURLにゃ。
     ※ 49936279 は「スタンプ制作者ページ」の番号で、LINE STORE の商品ページでは 404 になる。
     ※ 販売が始まったら、LINE STORE の商品ページ
        https://line.me/S/sticker/【ストア番号】 の数字（ストア番号）を確認して、
        下のURLの番号をそのストア番号に差し替えるにゃ。
     ※ 差し替えるまでは LINE_STICKER_RELEASED = false のままにして、ボタンを出さないにゃ。
     ※ 例: 犬の2弾は 制作者 49926307 / ストア 38598534 で、番号が別だったにゃ。
     ※ 猫みくじ 第1弾: 制作者 49936279 / ストア 38617542（2026-12-10 販売開始・確認済み） */
  var LINE_STICKER_URL = "https://line.me/S/sticker/38617542";
  var LINE_STICKER_LABEL = "このネコのLINEスタンプ";

  /* ---------- 初みくじ（新春版）の設定にゃ ----------
     ※ 2027-01-01 00:00 〜 2027-01-07 23:59（日本時間）のあいだだけ新春版にするにゃ。
     ※ 1/8 00:00 からは、だれも何もしなくても、このままいつもの版に戻るにゃ。
     ※ 日本時間は夏時間がないので、+09:00 固定の時刻で比べるにゃ（端末の時間帯に左右されない）。
     ※ データは fortunes-shinshun.js（いつもの fortunes.js には手を入れないにゃ）。 */
  var SHINSHUN = window.NEKO_SHINSHUN || null;
  var SHINSHUN_START = Date.parse("2027-01-01T00:00:00+09:00");
  var SHINSHUN_END = Date.parse("2027-01-08T00:00:00+09:00"); /* 1/8 00:00 から通常版 */
  var STORAGE_KEY_SHINSHUN = "henna-nekomikuji.result.shinshun.v1";

  var MODE = "normal";   /* "normal" か "shinshun" */
  var PREVIEW = false;   /* ?preview=shinshun で見ているか */

  var STORAGE_KEY = "henna-nekomikuji.result.v1";
  var CARD_SIZES = { feed: { w: 1080, h: 1350 }, story: { w: 1080, h: 1920 } };
  var FONT_STACK = '"Zen Maru Gothic", "M PLUS Rounded 1c", sans-serif';

  var state = null;
  var imageCache = {};
  var cardCache = null;
  var activeKind = "feed";

  var el = {
    home: document.getElementById("screen-home"),
    result: document.getElementById("screen-result"),
    topics: document.getElementById("topics"),
    draw: document.getElementById("draw"),
    drawLabel: document.getElementById("draw-label"),
    homeAgain: document.getElementById("home-again"),
    back: document.getElementById("back"),
    resultAgain: document.getElementById("result-again"),
    resultCat: document.getElementById("result-cat"),
    resultTopic: document.getElementById("result-topic"),
    resultGrade: document.getElementById("result-grade"),
    resultFortune: document.getElementById("result-fortune"),
    resultItem: document.getElementById("result-item"),
    resultAction: document.getElementById("result-action"),
    resultDate: document.getElementById("result-date"),
    share: document.getElementById("share"),
    line: document.getElementById("line"),
    modal: document.getElementById("card-modal"),
    modalClose: document.getElementById("card-close"),
    tabFeed: document.getElementById("tab-feed"),
    tabStory: document.getElementById("tab-story"),
    preview: document.getElementById("card-preview"),
    status: document.getElementById("card-status"),
    download: document.getElementById("card-download"),
    brandSub: document.getElementById("brand-sub"),
    brandTitle: document.getElementById("brand-title"),
    homeCat: document.getElementById("home-cat"),
    lead: document.getElementById("lead"),
    bandSmall: document.getElementById("band-small"),
    bandTitle: document.getElementById("band-title")
  };

  /* ---------- 日付・保存 ---------- */

  function jstDateKey(date) {
    var d = date || new Date();
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(d);
    } catch (e) {
      var y = d.getFullYear();
      var m = String(d.getMonth() + 1).padStart(2, "0");
      var dd = String(d.getDate()).padStart(2, "0");
      return y + "-" + m + "-" + dd;
    }
  }

  function dateLabel(key) {
    return key.replace(/-/g, ".");
  }

  function storageKey() {
    return MODE === "shinshun" ? STORAGE_KEY_SHINSHUN : STORAGE_KEY;
  }

  function loadSaved() {
    /* プレビューで見ているときは「今日もう引いた」にしないにゃ */
    if (PREVIEW) return null;
    try {
      var raw = window.localStorage.getItem(storageKey());
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || obj.date !== jstDateKey()) return null;
      if (!obj.topic || !obj.grade || !obj.fortune) return null;
      if (!DATA.topics[obj.topic] || !DATA.grades[obj.grade]) return null;
      if (obj.mode && obj.mode !== MODE) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function saveResult(obj) {
    /* プレビューで引いた結果は記録に残さないにゃ（通常版の「今日もう引いた」も動かさない） */
    if (PREVIEW) return;
    try {
      window.localStorage.setItem(storageKey(), JSON.stringify(obj));
    } catch (e) {
      /* 保存できない環境でも、その回だけは結果を見せにゃ */
    }
  }

  /* ---------- 新春版の判定 ---------- */

  function hasPreviewFlag() {
    try {
      var q = window.location.search || "";
      return /(?:^|[?&])preview=shinshun(?:&|$)/.test(q);
    } catch (e) {
      return false;
    }
  }

  function inShinshunPeriod(nowMs) {
    var t = typeof nowMs === "number" ? nowMs : Date.now();
    return t >= SHINSHUN_START && t < SHINSHUN_END;
  }

  function setupMode() {
    PREVIEW = hasPreviewFlag();
    MODE = ((PREVIEW || inShinshunPeriod()) && SHINSHUN) ? "shinshun" : "normal";
  }

  /* ---------- おみくじ ---------- */

  function pickGrade() {
    var order = DATA.gradeOrder;
    var total = 0;
    order.forEach(function (g) { total += DATA.grades[g].weight; });
    var r = Math.random() * total;
    for (var i = 0; i < order.length; i++) {
      r -= DATA.grades[order[i]].weight;
      if (r < 0) return order[i];
    }
    return order[order.length - 1];
  }

  function pickOne(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function isShinshun() {
    return MODE === "shinshun" && !!SHINSHUN;
  }

  /* 等級の絵と色にゃ。新春版のあいだだけ、着物とこたつの絵に差し替えるにゃ */
  function gradeInfo(grade) {
    var base = DATA.grades[grade];
    if (!base) return null;
    if (isShinshun() && SHINSHUN.grades && SHINSHUN.grades[grade]) {
      var over = SHINSHUN.grades[grade];
      return { name: base.name, weight: base.weight, image: over.image, color: over.color };
    }
    return base;
  }

  function fortunePool(topic, grade) {
    var table = isShinshun() ? SHINSHUN.fortunes : DATA.fortunes;
    if (table && table[topic] && table[topic][grade]) return table[topic][grade];
    return DATA.fortunes[topic][grade];
  }

  function poolFor(kind, topic, grade) {
    if (isShinshun() && SHINSHUN[kind]) return SHINSHUN[kind];
    var table = DATA[kind + "ByTopicGrade"];
    if (table && table[topic] && table[topic][grade]) return table[topic][grade];
    return DATA[kind];
  }

  function drawMikuji(topic) {
    /* プレビューは「今日もう引いた」にしないので、押すたびに引き直せるにゃ */
    if (state && !PREVIEW) {
      showResult(true);
      return;
    }
    var grade = pickGrade();
    var item = pickOne(poolFor("items", topic, grade));
    /* 「こたつ」と「こたつで昼寝」みたいに同じものが並ばないように、かぶるアクションは候補から外すにゃ */
    var actionPool = poolFor("actions", topic, grade).filter(function (a) {
      return a.indexOf(item) === -1;
    });
    var action = pickOne(actionPool.length ? actionPool : poolFor("actions", topic, grade));
    state = {
      date: jstDateKey(),
      topic: topic,
      grade: grade,
      fortune: pickOne(fortunePool(topic, grade)),
      item: item,
      action: action,
      mode: MODE
    };
    saveResult(state);
    showResult(false);
  }

  /* ---------- 画面 ---------- */

  function selectTopic(topic) {
    Array.prototype.forEach.call(el.topics.children, function (btn) {
      var on = btn.getAttribute("data-topic") === topic;
      btn.classList.toggle("is-selected", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  /* 今日もう引いた日は、お悩みボタンを選び直せないにゃ */
  function setTopicsLocked(locked) {
    Array.prototype.forEach.call(el.topics.children, function (btn) {
      if (locked) {
        btn.disabled = true;
        btn.setAttribute("aria-disabled", "true");
      } else {
        btn.disabled = false;
        btn.removeAttribute("aria-disabled");
      }
    });
    el.topics.classList.toggle("is-locked", locked);
  }

  function showHome() {
    el.home.hidden = false;
    el.result.hidden = true;
    if (state && !PREVIEW) {
      el.homeAgain.hidden = false;
      el.drawLabel.textContent = "今日のおみくじを見る";
      selectTopic(state.topic);
      setTopicsLocked(true);
    } else {
      el.homeAgain.hidden = true;
      el.drawLabel.textContent = "みくじを引く";
      setTopicsLocked(false);
    }
    window.scrollTo(0, 0);
  }

  function showResult(isRepeat) {
    if (!state) return;
    var grade = gradeInfo(state.grade);
    el.home.hidden = true;
    el.result.hidden = false;
    el.resultCat.src = "assets/" + grade.image;
    el.resultCat.alt = "今日の茶トラ猫（" + grade.name + "）";
    el.resultTopic.textContent = DATA.topics[state.topic].label;
    el.resultGrade.textContent = grade.name;
    el.resultGrade.style.color = grade.color;
    el.resultFortune.innerHTML = jpBreakHtml(state.fortune);
    el.resultItem.textContent = state.item;
    el.resultAction.textContent = state.action;
    el.resultDate.textContent = dateLabel(state.date);
    el.resultAgain.hidden = !isRepeat;
    el.result.setAttribute("data-grade", state.grade);
    window.scrollTo(0, 0);
  }

  /* ---------- カード ---------- */

  function ensureFonts(texts) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var sample = texts && texts.length ? texts.join("") : "あいうえおにゃ";
    var specs = [
      '500 40px "Zen Maru Gothic"',
      '700 40px "Zen Maru Gothic"',
      '900 40px "Zen Maru Gothic"',
      '700 40px "M PLUS Rounded 1c"',
      '800 40px "M PLUS Rounded 1c"'
    ];
    return Promise.all(specs.map(function (spec) {
      return document.fonts.load(spec, sample).catch(function () {});
    })).then(function () {
      return document.fonts.ready;
    }).catch(function () {});
  }

  function cardTexts() {
    var grade = gradeInfo(state.grade);
    var bandTitle = isShinshun() ? SHINSHUN.bandTitle : "ヘンな猫みくじ";
    var bandSmall = isShinshun() ? SHINSHUN.bandSmall : "今日のおみくじ";
    return [
      grade.name, DATA.topics[state.topic].label, state.fortune, state.item, state.action,
      bandSmall, bandTitle, "ラッキーアイテム", "ラッキーアクション",
      dateLabel(state.date), "#ヘンな猫みくじ", "lala time", "0123456789.✦"
    ];
  }

  /* カードの色にゃ。新春版は赤と金にするにゃ（文字と大きさはいつもの版と同じ） */
  var CARD_THEMES = {
    normal: {
      bgTop: "#fffaf0", bgMid: "#fff3e2", bgBottom: "#ffeacc",
      decor1: "rgba(255, 214, 165, 0.35)", decor2: "rgba(252, 224, 228, 0.55)",
      band: "#d8392f", bandDot: "#cf3329",
      bandSmall: "今日のおみくじ", bandSmallColor: "rgba(255, 255, 255, 0.92)",
      bandTitle: "ヘンな猫みくじ", bandTitleColor: "#ffffff",
      frame: null,
      catBg: "#fffdf8", catShadow: "rgba(184, 118, 48, 0.28)", catRing: "#f3cc96",
      star: "#f5a03c",
      pillBg: "#fffdf8", pillBorder: "#f0cfa6", pillText: "#8a6e58",
      fortune: "#4a3526",
      luckBg: "#fff4e4", luckBorder: "#eecfa4",
      luckChipBg: "#fce0e4", luckChipFg: "#b4505e", luckText: "#4a3526"
    },
    shinshun: {
      bgTop: "#fffdf5", bgMid: "#fff3dc", bgBottom: "#fbe2ba",
      decor1: "rgba(217, 164, 65, 0.26)", decor2: "rgba(179, 20, 26, 0.10)",
      band: "#b3141a", bandDot: "#c2181f",
      bandSmall: "初みくじ 2027", bandSmallColor: "rgba(255, 223, 140, 0.96)",
      bandTitle: "ヘンな猫みくじ", bandTitleColor: "#fffdf5",
      frame: "rgba(217, 164, 65, 0.75)",
      catBg: "#fffdf6", catShadow: "rgba(179, 20, 26, 0.20)", catRing: "#d9a441",
      star: "#d9a441",
      pillBg: "#fffaf0", pillBorder: "#e0bf76", pillText: "#8a5a2b",
      fortune: "#5b2418",
      luckBg: "#fffaea", luckBorder: "#e6c983",
      luckChipBg: "#f7dcd8", luckChipFg: "#a8252b", luckText: "#4a2417"
    }
  };

  function cardTheme() {
    return isShinshun() ? CARD_THEMES.shinshun : CARD_THEMES.normal;
  }

  function loadImage(src) {
    if (imageCache[src]) return imageCache[src];
    imageCache[src] = new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error("image failed: " + src)); };
      img.src = src;
    });
    return imageCache[src];
  }

  function rounded(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function setFont(ctx, size, weight, family) {
    ctx.font = weight + " " + size + 'px ' + (family || FONT_STACK);
  }

  function measure(ctx, text) {
    return ctx.measureText(text).width;
  }

  /* ---------- 日本語の改行（単語の途中で切らない） ---------- */

  var JA_NO_LINE_START = "、。，．！？）」』】〕ー」』】ゝゞ々～・：；ぁぃぅぇぉっゃゅょゎんァィゥェォッャュョヵヶ";
  var JA_ATTACH = ["の", "は", "が", "を", "に", "で", "と", "へ", "や", "か", "も", "ね", "よ", "な", "わ", "ぞ", "さ", "て", "た", "だ", "です", "ます", "から", "まで", "より", "ほど", "だけ", "しか", "でも", "には", "では", "との", "って", "ばかり", "くらい", "ぐらい", "にゃ", "にゃん", "にゃあ", "にゃー"];

  function scriptOf(ch) {
    if (/[\u3040-\u309F]/.test(ch)) return "hira";
    if (/[\u30A0-\u30FF\u31F0-\u31FF]/.test(ch)) return "kata";
    if (/[\u4E00-\u9FFF\u3005\u3006]/.test(ch)) return "kanji";
    if (/[A-Za-zＡ-Ｚａ-ｚ]/.test(ch)) return "latin";
    if (/[0-9０-９]/.test(ch)) return "digit";
    if (/[、。，．！？!?]/.test(ch)) return "punct";
    return "other";
  }

  /* Intl.Segmenter が使えないときの代替: 文字種（ひらがな・カタカナ・漢字…）の変わり目で区切る */
  function fallbackSegmentJa(text) {
    var tokens = [];
    var buf = "";
    var prev = "";
    Array.from(text).forEach(function (ch) {
      var kind = scriptOf(ch);
      if (buf && kind === "punct") {
        tokens.push(buf + ch);
        buf = "";
        prev = "";
        return;
      }
      if (buf && kind !== prev) {
        tokens.push(buf);
        buf = ch;
        prev = kind;
        return;
      }
      buf += ch;
      prev = kind;
    });
    if (buf) tokens.push(buf);
    return tokens;
  }

  /* 行頭に来られない語（句読点・助詞など）は前の語にくっつける */
  function mergeAttachJa(tokens) {
    var out = [];
    tokens.forEach(function (tok) {
      if (!tok) return;
      var first = tok.charAt(0);
      var attach = JA_NO_LINE_START.indexOf(first) !== -1 || JA_ATTACH.indexOf(tok) !== -1;
      if (attach && out.length) out[out.length - 1] += tok;
      else out.push(tok);
    });
    return out;
  }

  function segmentJa(text) {
    var tokens = [];
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      try {
        var seg = new Intl.Segmenter("ja", { granularity: "word" });
        Array.from(seg.segment(text)).forEach(function (part) {
          if (part && part.segment) tokens.push(part.segment);
        });
      } catch (e) {
        tokens = [];
      }
    }
    if (!tokens.length) tokens = fallbackSegmentJa(text);
    return mergeAttachJa(tokens);
  }

  function splitSentencesJa(text) {
    var out = [];
    var buf = "";
    Array.from(text).forEach(function (ch) {
      buf += ch;
      if ("。？！".indexOf(ch) !== -1) {
        out.push(buf);
        buf = "";
      }
    });
    if (buf) out.push(buf);
    return out;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ウェブ画面用: 文の切れ目と単語の切れ目にだけ <wbr> を入れる */
  function jpBreakHtml(text) {
    var html = "";
    splitSentencesJa(text).forEach(function (sentence, si) {
      if (si > 0) html += "<wbr>";
      segmentJa(sentence).forEach(function (token, ti) {
        if (ti > 0) html += "<wbr>";
        html += escapeHtml(token);
      });
    });
    return html;
  }

  /* 1語が長すぎるときだけ、最後の手段として文字単位で割る */
  function hardSplitJa(ctx, token, maxWidth) {
    var out = [];
    var line = "";
    Array.from(token).forEach(function (ch) {
      var test = line + ch;
      if (line && measure(ctx, test) > maxWidth) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    });
    if (line) out.push(line);
    return out;
  }

  /* カード用: まず「。」「？」「！」で行を分け、1行に入りきらないときだけ単語の切れ目で折る */
  function wrapJa(ctx, text, maxWidth) {
    var lines = [];
    splitSentencesJa(text).forEach(function (sentence) {
      var s = sentence.trim();
      if (!s) return;
      if (measure(ctx, s) <= maxWidth) {
        lines.push(s);
        return;
      }
      var line = "";
      segmentJa(s).forEach(function (token) {
        if (!line && measure(ctx, token) > maxWidth) {
          var chunks = hardSplitJa(ctx, token, maxWidth);
          for (var i = 0; i < chunks.length - 1; i++) lines.push(chunks[i]);
          line = chunks[chunks.length - 1];
          return;
        }
        var test = line + token;
        if (line && measure(ctx, test) > maxWidth) {
          if (JA_NO_LINE_START.indexOf(token.charAt(0)) !== -1) {
            /* 行頭に来られない文字は、少しはみ出しても前の行にぶら下げる */
            lines.push(test);
            line = "";
          } else {
            lines.push(line);
            line = token;
          }
        } else {
          line = test;
        }
      });
      if (line) lines.push(line);
    });
    return lines.length ? lines : [text];
  }

  /* 1行だけ極端に短くならないように、行数を変えずに幅を詰めてバランスを取る */
  function lineMinWidth(ctx, lines) {
    var min = Infinity;
    lines.forEach(function (l) { min = Math.min(min, measure(ctx, l)); });
    return min;
  }

  function wrapJaBalanced(ctx, text, maxWidth) {
    var best = wrapJa(ctx, text, maxWidth);
    if (best.length < 2) return best;
    var bestMin = lineMinWidth(ctx, best);
    for (var w = maxWidth - 10; w >= maxWidth * 0.6; w -= 10) {
      var trial = wrapJa(ctx, text, w);
      if (trial.length !== best.length) continue;
      var m = lineMinWidth(ctx, trial);
      if (m > bestMin + 2) {
        best = trial;
        bestMin = m;
      }
    }
    return best;
  }

  function spacedText(ctx, text, x, y, spacing, align) {
    var chars = Array.from(text);
    var widths = chars.map(function (ch) { return measure(ctx, ch); });
    var total = widths.reduce(function (a, b) { return a + b; }, 0) + spacing * (chars.length - 1);
    var start = align === "center" ? x - total / 2 : x;
    var cursor = start;
    var prev = ctx.textAlign;
    ctx.textAlign = "left";
    chars.forEach(function (ch, i) {
      ctx.fillText(ch, cursor, y);
      cursor += widths[i] + spacing;
    });
    ctx.textAlign = prev;
    return total;
  }

  function chip(ctx, x, y, h, text, bg, fg, font) {
    setFont(ctx, font, 800);
    var w = measure(ctx, text) + h * 0.95;
    rounded(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + w / 2, y + h / 2 + 1);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    return w;
  }

  function cardLayout(kind) {
    if (kind === "story") {
      return {
        bandH: 252, bandSmall: 34, bandTitle: 82,
        catCX: 540, catCY: 600, catR: 250,
        gradeY: 1105, gradeSize: 236, gradeCaption: 32,
        pillY: 1148, pillH: 62, pillFont: 40,
        fortuneTop: 1252, fortuneSize: 58, fortuneLH: 88, fortuneMaxW: 880,
        luckGap: 44, luckPad: 22, luckRowH: 46, luckValue: 44, luckChip: 28,
        footerY: 1858, footerSize: 32
      };
    }
    return {
      bandH: 158, bandSmall: 26, bandTitle: 60,
      catCX: 540, catCY: 400, catR: 198,
      gradeY: 748, gradeSize: 158, gradeCaption: 26,
      pillY: 776, pillH: 52, pillFont: 32,
      fortuneTop: 858, fortuneSize: 46, fortuneLH: 70, fortuneMaxW: 880,
      luckGap: 40, luckPad: 18, luckRowH: 38, luckValue: 38, luckChip: 24,
      footerY: 1312, footerSize: 28
    };
  }

  async function renderCard(kind) {
    await ensureFonts(cardTexts());
    var size = CARD_SIZES[kind];
    var L = cardLayout(kind);
    var W = size.w;
    var H = size.h;
    var T = cardTheme();
    var grade = gradeInfo(state.grade);
    var topicLabel = DATA.topics[state.topic].label;

    var canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext("2d");

    var img = await loadImage("assets/" + grade.image);

    /* 背景 */
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, T.bgTop);
    bg.addColorStop(0.55, T.bgMid);
    bg.addColorStop(1, T.bgBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = T.decor1;
    ctx.beginPath(); ctx.arc(W - 40, H * 0.72, 210, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T.decor2;
    ctx.beginPath(); ctx.arc(60, H * 0.38, 170, 0, Math.PI * 2); ctx.fill();

    /* 上の赤い帯 */
    ctx.fillStyle = T.band;
    ctx.fillRect(0, 0, W, L.bandH);
    ctx.fillStyle = T.bandDot;
    for (var bx = 0; bx < W; bx += 54) {
      ctx.beginPath();
      ctx.arc(bx + 27, L.bandH - 12, 27, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = T.bandSmallColor;
    setFont(ctx, L.bandSmall, 700);
    spacedText(ctx, T.bandSmall, W / 2, L.bandH * 0.42, L.bandSmall * 0.34, "center");

    ctx.fillStyle = T.bandTitleColor;
    setFont(ctx, L.bandTitle, 900);
    spacedText(ctx, T.bandTitle, W / 2, L.bandH * 0.42 + L.bandTitle * 0.95, L.bandTitle * 0.1, "center");

    /* ネコ */
    ctx.save();
    ctx.shadowColor = T.catShadow;
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = T.catBg;
    ctx.beginPath();
    ctx.arc(L.catCX, L.catCY, L.catR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(L.catCX, L.catCY, L.catR - 4, 0, Math.PI * 2);
    ctx.clip();
    var box = (L.catR - 4) * 2 * 1.06;
    var scale = Math.min(box / img.width, box / img.height);
    var dw = img.width * scale;
    var dh = img.height * scale;
    ctx.drawImage(img, L.catCX - dw / 2, L.catCY - dh / 2, dw, dh);
    ctx.restore();

    ctx.strokeStyle = T.catRing;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(L.catCX, L.catCY, L.catR, 0, Math.PI * 2);
    ctx.stroke();

    /* 等級 */
    var gradeText = grade.name;
    setFont(ctx, L.gradeSize, 900);
    var gradeW = measure(ctx, gradeText);
    var step = L.gradeSize * 0.1;
    var totalGradeW = gradeW + step * (Array.from(gradeText).length - 1);
    var half = totalGradeW / 2 + L.gradeSize * 0.3;

    ctx.fillStyle = T.star;
    setFont(ctx, L.gradeSize * 0.34, 700);
    ctx.textAlign = "center";
    ctx.fillText("✦", W / 2 - half, L.gradeY - L.gradeSize * 0.3);
    ctx.fillText("✦", W / 2 + half, L.gradeY - L.gradeSize * 0.3);

    ctx.fillStyle = grade.color;
    setFont(ctx, L.gradeSize, 900);
    spacedText(ctx, gradeText, W / 2, L.gradeY, step, "center");
    ctx.textAlign = "left";

    /* カテゴリ */
    ctx.textAlign = "center";
    setFont(ctx, L.pillFont, 700);
    var pillTextW = measure(ctx, topicLabel);
    var pillW = pillTextW + L.pillH * 1.5;
    rounded(ctx, W / 2 - pillW / 2, L.pillY, pillW, L.pillH, L.pillH / 2);
    ctx.fillStyle = T.pillBg;
    ctx.fill();
    ctx.strokeStyle = T.pillBorder;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = T.pillText;
    ctx.textBaseline = "middle";
    ctx.fillText(topicLabel, W / 2, L.pillY + L.pillH / 2 + 2);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";

    /* ひとこと */
    setFont(ctx, L.fortuneSize, 700);
    var lines = wrapJaBalanced(ctx, state.fortune, L.fortuneMaxW);
    ctx.fillStyle = T.fortune;
    ctx.textAlign = "center";
    lines.forEach(function (line, i) {
      ctx.fillText(line, W / 2, L.fortuneTop + L.fortuneSize + i * L.fortuneLH);
    });
    ctx.textAlign = "left";
    var fortuneBottom = L.fortuneTop + L.fortuneSize + (lines.length - 1) * L.fortuneLH;

    /* ラッキー */
    var boxY = fortuneBottom + L.luckGap;
    var boxH = L.luckPad * 2 + L.luckRowH * 2 + 14;
    var boxW = 900;
    rounded(ctx, W / 2 - boxW / 2, boxY, boxW, boxH, 28);
    ctx.fillStyle = T.luckBg;
    ctx.fill();
    ctx.setLineDash([12, 9]);
    ctx.strokeStyle = T.luckBorder;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);

    var rows = [
      ["ラッキーアイテム", state.item],
      ["ラッキーアクション", state.action]
    ];
    rows.forEach(function (row, i) {
      var rowY = boxY + L.luckPad + i * (L.luckRowH + 14);
      setFont(ctx, L.luckChip, 800);
      var cw = measure(ctx, row[0]) + L.luckRowH * 0.95;
      setFont(ctx, L.luckValue, 800);
      var vw = measure(ctx, row[1]);
      var gap = 18;
      var total = cw + gap + vw;
      var startX = W / 2 - total / 2;
      chip(ctx, startX, rowY, L.luckRowH, row[0], T.luckChipBg, T.luckChipFg, L.luckChip);
      ctx.fillStyle = T.luckText;
      setFont(ctx, L.luckValue, 800);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(row[1], startX + cw + gap, rowY + L.luckRowH / 2 + 2);
      ctx.textBaseline = "alphabetic";
    });

    /* 日付・ハッシュタグと、小さな「lala time」（URLとQRは入れないにゃ） */
    var footerMain = dateLabel(state.date) + "　#ヘンな猫みくじ";
    var footerBrand = "lala time";
    var brandSize = Math.round(L.footerSize * 0.82);
    setFont(ctx, L.footerSize, 700);
    var footerMainW = measure(ctx, footerMain);
    setFont(ctx, brandSize, 700);
    var footerBrandW = measure(ctx, footerBrand);
    var footerGap = L.footerSize * 0.55;
    var footerStart = W / 2 - (footerMainW + footerGap + footerBrandW) / 2;
    ctx.textAlign = "left";
    setFont(ctx, L.footerSize, 700);
    ctx.fillStyle = "#a88c74";
    ctx.fillText(footerMain, footerStart, L.footerY);
    setFont(ctx, brandSize, 700);
    ctx.fillStyle = "#bfa78f";
    ctx.fillText(footerBrand, footerStart + footerMainW + footerGap, L.footerY);

    /* 新春版だけ、内側に金の細い縁を入れるにゃ */
    if (T.frame) {
      ctx.strokeStyle = T.frame;
      ctx.lineWidth = 3;
      rounded(ctx, 22, 22, W - 44, H - 44, 26);
      ctx.stroke();
    }

    return canvas;
  }

  function cardFileName(kind) {
    return "nekomikuji-" + state.date + "-" + state.grade + "-" + kind + ".png";
  }

  function setTab(kind) {
    if (!cardCache || !cardCache[kind]) return;
    activeKind = kind;
    var url = cardCache[kind];
    el.preview.src = url;
    el.download.href = url;
    el.download.setAttribute("download", cardFileName(kind));
    var isFeed = kind === "feed";
    el.tabFeed.classList.toggle("is-active", isFeed);
    el.tabStory.classList.toggle("is-active", !isFeed);
    el.tabFeed.setAttribute("aria-selected", isFeed ? "true" : "false");
    el.tabStory.setAttribute("aria-selected", isFeed ? "false" : "true");
  }

  async function openCard() {
    if (!state) return;
    el.modal.hidden = false;
    document.body.style.overflow = "hidden";
    if (cardCache && cardCache.date === state.date && cardCache.grade === state.grade && cardCache.mode === MODE) {
      setTab(activeKind);
      el.status.textContent = "できたにゃ。保存してシェアしてね。";
      return;
    }
    el.status.textContent = "カードをつくっているにゃ…";
    el.preview.removeAttribute("src");
    try {
      await ensureFonts(cardTexts());
      var feed = await renderCard("feed");
      var story = await renderCard("story");
      cardCache = {
        date: state.date,
        grade: state.grade,
        mode: MODE,
        feed: feed.toDataURL("image/png"),
        story: story.toDataURL("image/png")
      };
      setTab("feed");
      el.status.textContent = "できたにゃ。保存してシェアしてね。";
    } catch (e) {
      el.status.textContent = "カードをつくれなかったにゃ。もう一度ためしてみて。";
    }
  }

  function closeCard() {
    el.modal.hidden = true;
    document.body.style.overflow = "";
  }

  /* ---------- 新春版の見た目 ---------- */

  function applyMode() {
    var shinshun = isShinshun();
    document.body.classList.toggle("is-shinshun", shinshun);
    if (!shinshun) {
      el.line.href = LINE_STICKER_URL;
      el.line.textContent = LINE_STICKER_LABEL;
      el.line.hidden = !LINE_STICKER_RELEASED;
      return;
    }
    if (SHINSHUN.docTitle) document.title = SHINSHUN.docTitle;
    if (el.brandSub && SHINSHUN.brandSub) el.brandSub.textContent = SHINSHUN.brandSub;
    if (el.brandTitle) el.brandTitle.textContent = SHINSHUN.title;
    if (el.lead && SHINSHUN.lead) el.lead.innerHTML = jpBreakHtml(SHINSHUN.lead);
    if (el.homeCat && SHINSHUN.homeCat) {
      el.homeCat.src = "assets/" + SHINSHUN.homeCat;
      el.homeCat.alt = "着物を着た茶トラ猫のイラスト";
    }
    if (el.bandSmall && SHINSHUN.bandSmall) el.bandSmall.textContent = SHINSHUN.bandSmall;
    if (el.bandTitle && SHINSHUN.bandTitle) el.bandTitle.textContent = SHINSHUN.bandTitle;
    el.line.href = SHINSHUN.line.url;
    el.line.textContent = SHINSHUN.line.label;
    el.line.hidden = !LINE_STICKER_RELEASED;
  }

  /* ---------- 起動 ---------- */

  function buildTopics() {
    Object.keys(DATA.topics).forEach(function (key) {
      var topic = DATA.topics[key];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic";
      btn.setAttribute("data-topic", key);
      btn.setAttribute("aria-pressed", "false");
      var icon = document.createElement("span");
      icon.className = "topic-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = topic.icon;
      btn.appendChild(icon);
      btn.appendChild(document.createTextNode(topic.label));
      btn.addEventListener("click", function () {
        selectTopic(key);
      });
      el.topics.appendChild(btn);
    });
  }

  function init() {
    setupMode();
    applyMode();
    buildTopics();

    state = loadSaved();

    el.draw.addEventListener("click", function () {
      var selected = el.topics.querySelector(".topic.is-selected");
      var topic = selected ? selected.getAttribute("data-topic") : "total";
      drawMikuji(topic);
    });

    el.back.addEventListener("click", showHome);
    el.share.addEventListener("click", openCard);
    el.modalClose.addEventListener("click", closeCard);
    el.modal.addEventListener("click", function (ev) {
      if (ev.target === el.modal) closeCard();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !el.modal.hidden) closeCard();
    });
    el.tabFeed.addEventListener("click", function () { setTab("feed"); });
    el.tabStory.addEventListener("click", function () { setTab("story"); });

    if (state) {
      selectTopic(state.topic);
      showResult(true);
    } else {
      selectTopic("total");
      showHome();
    }
  }

  /* 新春版の切り替えで想定外のことが起きても、いつもの版は動くようにしておくにゃ */
  try {
    init();
  } catch (e) {
    MODE = "normal";
    PREVIEW = false;
    try {
      applyMode();
      if (!el.topics.children.length) buildTopics();
      selectTopic("total");
      showHome();
    } catch (e2) {
      /* ここまで来たら、できることはないにゃ */
    }
  }
})();
