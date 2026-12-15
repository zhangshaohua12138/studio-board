/* 实时数据大屏 · 逻辑 */
(function(){
  "use strict";

  var STORE_KEY = "state";
  var MIN_KPI = 4, MAX_KPI = 6, MAX_HIST = 40, TICK_MS = 2200;
  /* 场次码 sYYYYMMDD（旧版本自动生成）只展示成人能读的日期，不再把原始 id 甩到界面上 */
  function sessionLabel(sid){
    var m = /^s(\d{4})(\d{2})(\d{2})$/.exec(String(sid || ""));
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    return String(sid || "").slice(0, 20) || "默认场次";
  }
  var $ = function(id){ return document.getElementById(id); };
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function rand(a, b){ return a + Math.random() * (b - a); }
  function clamp(v, lo, hi){ return Math.min(hi, Math.max(lo, v)); }
  function r1(v){ return Math.round(v * 10) / 10; }
  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function fmt(n, dec){
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    var fixed = dec > 0 ? v.toFixed(dec) : String(Math.round(v));
    var parts = fixed.split(".");
    var s = parts[0], out = "", c = 0;
    for (var i = s.length - 1; i >= 0; i--){
      out = s.charAt(i) + out;
      if (++c % 3 === 0 && i > 0) out = "," + out;
    }
    return out + (parts[1] ? "." + parts[1] : "");
  }
  function pad2(n){ return n < 10 ? "0" + n : "" + n; }
  function hhmmss(d){ return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()); }

  /* ---------- 数据 ---------- */
  function defaults(){
    return {
      mode: "demo",
      title: "某知识竞赛 · 现场数据",
      kpis: [
        { id: "people",  label: "参与人数",   value: 48213,  unit: "",  dec: 0 },
        { id: "answers", label: "答题人次",   value: 132806, unit: "",  dec: 0 },
        { id: "rate",    label: "平均正确率", value: 86.4,   unit: "%", dec: 1 },
        { id: "prizes",  label: "奖品发放",   value: 18420,  unit: "件", dec: 0 },
        { id: "units",   label: "覆盖站点",   value: 14,     unit: "个", dec: 0 }
      ],
      rows: [
        { name: "第一组", value: 9860 },
        { name: "第二组", value: 7420 },
        { name: "第三组", value: 6150 },
        { name: "第四组", value: 5480 },
        { name: "第五组", value: 4230 },
        { name: "第六组", value: 3870 },
        { name: "第七组", value: 3620 },
        { name: "第八组", value: 3140 },
        { name: "第九组", value: 2760 },
        { name: "第十组", value: 2410 },
        { name: "第十一组", value: 2180 },
        { name: "第十二组", value: 1950 },
        { name: "第十三组", value: 1720 }
      ],
      history: []
    };
  }

  function normalize(o){
    var d = defaults();
    o = o && typeof o === "object" ? o : {};
    var out = {
      mode: o.mode === "real" ? "real" : "demo",
      title: typeof o.title === "string" && o.title.trim() ? o.title.slice(0, 40) : d.title,
      kpis: [],
      rows: [],
      history: []
    };
    if (Array.isArray(o.kpis)){
      o.kpis.forEach(function(k, i){
        if (!k || typeof k !== "object") return;
        var v = Number(k.value);
        out.kpis.push({
          id: typeof k.id === "string" && k.id ? k.id : "k" + i,
          label: String(k.label || "指标" + (i + 1)).slice(0, 12),
          value: isFinite(v) ? v : 0,
          unit: String(k.unit || "").slice(0, 4),
          dec: clamp(parseInt(k.dec, 10) || 0, 0, 2)
        });
      });
    }
    if (out.kpis.length < MIN_KPI) out.kpis = d.kpis;
    out.kpis = out.kpis.slice(0, MAX_KPI);

    if (Array.isArray(o.rows)){
      o.rows.forEach(function(r){
        if (!r || !r.name) return;
        out.rows.push({ name: String(r.name).slice(0, 14), value: Math.max(0, Number(r.value) || 0) });
      });
    }
    if (!out.rows.length) out.rows = d.rows;

    if (Array.isArray(o.history)){
      out.history = o.history.filter(function(v){ return isFinite(Number(v)); })
        .map(Number).slice(-MAX_HIST);
    }
    return out;
  }

  /* 状态文档只放配置与数值；人次历史走 store 的 history 集合，便于多端汇总 */
  var state = normalize(defaults());
  state.history = [];
  state.editing = false;
  state.paused = false;
  state.prevRank = {};

  var saveTimer = null;
  function persistNow(){
    BoardStore.set(STORE_KEY, {
      mode: state.mode, title: state.title, kpis: state.kpis, rows: state.rows
    });
  }
  // 200ms 合并连续输入；标签页切走或关闭时立刻落盘
  function save(){
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNow, 200);
  }
  function flushSave(){
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    persistNow();
  }

  function historyValues(){
    return state.history.map(function(h){ return Number(h.value) || 0; });
  }

  function kpiById(id){
    for (var i = 0; i < state.kpis.length; i++) if (state.kpis[i].id === id) return state.kpis[i];
    return null;
  }

  /* ---------- 指标卡 ---------- */
  function renderKpis(){
    var wrap = $("kpiWrap");
    if (!wrap) return;
    if (state.editing){
      wrap.innerHTML = state.kpis.map(function(k, i){
        return '<div class="bk">' +
          '<input class="lb-in" data-i="' + i + '" data-f="label" value="' + esc(k.label) + '" maxlength="12" aria-label="指标名称">' +
          '<div class="v">' +
            '<input class="num-in" data-i="' + i + '" data-f="value" inputmode="decimal" value="' + esc(String(k.value)) + '" aria-label="指标数值">' +
            '<input class="unit-in" data-i="' + i + '" data-f="unit" value="' + esc(k.unit) + '" maxlength="4" aria-label="单位">' +
          '</div>' +
          (state.kpis.length > MIN_KPI ? '<button class="bk-del" type="button" data-del="' + i + '" aria-label="删除该指标">×</button>' : '') +
          '</div>';
      }).join("");
      return;
    }
    wrap.innerHTML = state.kpis.map(function(k){
      return '<div class="bk">' +
        '<div class="lb">' + esc(k.label) + '</div>' +
        '<div class="v"><span class="num">' + fmt(k.value, k.dec) + '</span>' +
        (k.unit ? '<small>' + esc(k.unit) + '</small>' : '') + '</div>' +
        '<span class="bump" aria-hidden="true"></span></div>';
    }).join("");
  }

  /* ---------- 排行榜 ---------- */
  function renderRank(animate){
    var list = $("rankList");
    if (!list) return;
    var editing = state.editing;
    var rows = editing
      ? state.rows.slice()
      : state.rows.slice().sort(function(a, b){ return (b.value || 0) - (a.value || 0); });

    var prevTop = {};
    if (animate && !reduce){
      [].slice.call(list.children).forEach(function(el){
        var n = el.getAttribute("data-name");
        if (n) prevTop[n] = el.getBoundingClientRect().top;
      });
    }
    var emptyEl = list.querySelector(".rank-empty");
    if (emptyEl && rows.length) list.removeChild(emptyEl);

    var nodes = {};
    [].slice.call(list.children).forEach(function(el){
      var n = el.getAttribute("data-name");
      if (n) nodes[n] = el;
    });

    var maxVal = 1;
    rows.forEach(function(r){ maxVal = Math.max(maxVal, Math.abs(r.value) || 0); });

    rows.forEach(function(row, i){
      var el = nodes[row.name];
      if (!el){
        el = document.createElement("div");
        el.className = "rk-row";
        el.setAttribute("data-name", row.name);
        el.innerHTML = '<span class="rk"></span><span class="nm"></span><span class="bar"><i></i></span><span class="val"></span><span class="mv"></span>';
        if (!reduce){
          el.style.opacity = "0";
          el.style.transition = "opacity .4s";
          setTimeout(function(){ el.style.opacity = "1"; }, 20);
        }
      }
      el.classList.toggle("top1", i === 0);

      var rk = el.querySelector(".rk"), nm = el.querySelector(".nm"), valEl = el.querySelector(".val"),
          bar = el.querySelector(".bar i"), mv = el.querySelector(".mv");

      rk.textContent = i + 1;

      if (editing){
        if (!nm.firstChild || nm.firstChild.nodeName !== "INPUT"){
          nm.textContent = "";
          var nameIn = document.createElement("input");
          nameIn.className = "nm-in";
          nameIn.setAttribute("aria-label", "排行项名称");
          nm.appendChild(nameIn);
        }
        var ni = nm.querySelector("input");
        ni.value = row.name;
        ni.setAttribute("data-i", i);
        ni.setAttribute("data-f", "name");

        if (valEl.firstChild && valEl.firstChild.nodeName === "INPUT"){
          var vi = valEl.firstChild;
        } else {
          valEl.textContent = "";
          vi = document.createElement("input");
          vi.className = "val-in";
          vi.inputMode = "numeric";
          vi.setAttribute("aria-label", "排行项数值");
          valEl.appendChild(vi);
        }
        vi.value = String(row.value);
        vi.setAttribute("data-i", i);
        vi.setAttribute("data-f", "value");
        bar.style.width = (Math.abs(row.value) / maxVal * 100).toFixed(1) + "%";
        mv.textContent = "";
        mv.className = "mv";
      } else {
        if (nm.firstChild && nm.firstChild.nodeName === "INPUT") nm.textContent = row.name;
        else nm.textContent = row.name;
        if (valEl.firstChild && valEl.firstChild.nodeName === "INPUT"){
          valEl.textContent = fmt(row.value, 0);
        } else valEl.textContent = fmt(row.value, 0);
        bar.style.width = (Math.abs(row.value) / maxVal * 100).toFixed(1) + "%";

        var prev = state.prevRank[row.name];
        var delta = (prev == null || !animate) ? 0 : prev - (i + 1);
        mv.textContent = delta > 0 ? "↑" + delta : (delta < 0 ? "↓" + (-delta) : "");
        mv.className = "mv" + (delta > 0 ? " up" : delta < 0 ? " down" : "");
        if (delta && animate && !reduce){
          el.classList.add("flash");
          setTimeout(function(){ el.classList.remove("flash"); }, 1300);
        }
      }

      list.appendChild(el);
    });

    // 删除已不存在的行
    [].slice.call(list.children).forEach(function(el){
      var n = el.getAttribute("data-name");
      if (n && !rows.some(function(r){ return r.name === n; })) list.removeChild(el);
    });

    if (!rows.length){
      list.innerHTML = '<div class="rank-empty">还没有排行项，点「编辑数据」添加</div>';
    }

    // FLIP 位移动画
    if (animate && !reduce){
      [].slice.call(list.children).forEach(function(el){
        var n = el.getAttribute("data-name");
        var old = prevTop[n];
        if (old == null) return;
        var now = el.getBoundingClientRect().top;
        var dy = old - now;
        if (Math.abs(dy) < 1) return;
        el.style.transition = "none";
        el.style.transform = "translateY(" + dy + "px)";
        requestAnimationFrame(function(){
          el.style.transition = "";
          el.style.transform = "";
        });
      });
    }

    // 记录本轮名次，供下次比较高亮
    state.prevRank = {};
    rows.forEach(function(r, i){ state.prevRank[r.name] = i + 1; });

    var meta = $("rankMeta");
    if (meta) meta.textContent = "共 " + rows.length + " 项";
  }

  /* ---------- 趋势曲线 ---------- */
  function sparkKpi(){
    return kpiById("answers") || state.kpis[0];
  }

  function drawSpark(){
    var cv = $("spark");
    if (!cv || !cv.getContext) return;
    var rect = cv.getBoundingClientRect();
    var w = Math.max(120, Math.round(rect.width));
    var h = Math.max(60, Math.round(rect.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)){
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var padT = 16, padB = 18, padL = 4;
    var data = historyValues().slice(-MAX_HIST);
    if (data.length < 2){
      ctx.strokeStyle = "rgba(160,157,150,.22)";
      ctx.lineWidth = 1;
      for (var g = 0; g <= 3; g++){
        var gy0 = Math.round(padT + (h - padT - padB) * g / 3) + .5;
        ctx.beginPath(); ctx.moveTo(padL, gy0); ctx.lineTo(w - 4, gy0); ctx.stroke();
      }
      ctx.fillStyle = "#8C877D";
      ctx.font = "11px ui-monospace, Menlo, Consolas, monospace";
      ctx.fillText("再刷新一次就开始画曲线", 6, Math.round(h / 2));
      var cv0 = $("spark");
      if (cv0) cv0.setAttribute("aria-label", "人次趋势曲线：等待更多刷新数据");
      return;
    }

    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = (max - min) || 1;
    /* 极值标签放右侧：先按最宽那条（含千分位）量文字宽度，再给 padR 留够，避免数字被右边裁掉 */
    var fMax = "高 " + fmt(max, 0), fMin = "低 " + fmt(min, 0);
    ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    var labelW = Math.ceil(Math.max(ctx.measureText(fMax).width, ctx.measureText(fMin).width)) + 12;
    var padR = Math.min(Math.max(46, labelW), Math.floor(w * 0.36));
    var top = padT, bottom = h - padB;

    ctx.strokeStyle = "rgba(160,157,150,.22)";
    ctx.lineWidth = 1;
    for (var g = 0; g <= 3; g++){
      var gy = Math.round(padT + (h - padT - padB) * g / 3) + .5;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR + 6, gy); ctx.stroke();
    }

    function xAt(i){ return padL + (w - padL - padR) * i / (data.length - 1); }
    function yAt(v){ return bottom - (v - min) / span * (bottom - top); }

    var grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, "rgba(224,141,114,.30)");
    grad.addColorStop(1, "rgba(224,141,114,0)");
    ctx.beginPath();
    ctx.moveTo(xAt(0), bottom);
    data.forEach(function(v, i){ ctx.lineTo(xAt(i), yAt(v)); });
    ctx.lineTo(xAt(data.length - 1), bottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    data.forEach(function(v, i){ if (i) ctx.lineTo(xAt(i), yAt(v)); else ctx.moveTo(xAt(i), yAt(v)); });
    ctx.strokeStyle = "#E08D72";
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    ctx.stroke();

    var lx = xAt(data.length - 1), ly = yAt(data[data.length - 1]);
    ctx.beginPath();
    ctx.arc(lx, ly, 3, 0, Math.PI * 2);
    ctx.fillStyle = "#E08D72";
    ctx.fill();

    /* 标签贴右内缘右对齐：无论数字多长都落在 canvas 内，不会被描边裁掉 */
    var labelX = w - 6;
    ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    var maxY = clamp(top + 2, 10, h - 22);
    var minY = clamp(h - 10, maxY + 12, h - 8);
    ctx.fillStyle = "#D5CFC4";
    ctx.fillText(fMax, labelX, maxY);
    ctx.fillStyle = "#A8A399";
    ctx.fillText(fMin, labelX, minY);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    var meta = $("sparkMeta"), range = $("sparkRange");
    if (meta) meta.textContent = "近 " + data.length + " 次刷新";
    if (range) range.textContent = fmt(data[0], 0) + " → " + fmt(data[data.length - 1], 0);
    var cv = $("spark");
    if (cv){
      cv.setAttribute("role", "img");
      cv.setAttribute("aria-label", "人次趋势曲线：近 " + data.length + " 次刷新，从 " + fmt(data[0], 0) + " 到 " + fmt(data[data.length - 1], 0));
    }
  }

  /* ---------- 结构概览 ---------- */
  /* 每一项都按「名称 → 指标」的语义匹配来算，匹配不到就隐藏该项，不再按固定 id 硬算。
     改指标名之后旧含义的算式会自然消失，不会出现名字与算式对不上的情况。 */
  function findKpi(test){
    for (var i = 0; i < state.kpis.length; i++){ if (test(state.kpis[i])) return state.kpis[i]; }
    return null;
  }
  function has(label, re){ return re.test(String(label || "")); }

  function renderSide(){
    var box = $("sideStats");
    if (!box) return;
    var rows = [];
    var people = findKpi(function(k){ return has(k.label, /参与人数|参与/); });
    var ans = findKpi(function(k){ return has(k.label, /答题人次|人次/); });
    var prizes = findKpi(function(k){ return has(k.label, /奖品/); });
    var rate = findKpi(function(k){ return has(k.label, /正确率|准确率/); });

    /* 人均答题 = 答题人次 ÷ 参与人数（名称与算式一致） */
    if (ans && people && people.value) rows.push(["人均答题", (ans.value / people.value).toFixed(2) + " 次"]);
    /* 奖品覆盖率 = 奖品发放 ÷ 参与人数 */
    if (people && prizes && people.value) rows.push(["奖品覆盖率", (prizes.value / people.value * 100).toFixed(1) + "%"]);
    if (rate && isFinite(rate.value)) rows.push(["平均正确率", Number(rate.value).toFixed(1) + "%"]);

    var sorted = state.rows.slice().sort(function(a, b){ return b.value - a.value; });
    if (sorted.length){
      rows.push(["榜首", sorted[0].name]);
      rows.push(["末位", sorted[sorted.length - 1].name]);
      rows.push(["首末差", fmt(sorted[0].value - sorted[sorted.length - 1].value, 0)]);
    }
    if (!rows.length){
      box.innerHTML = '<div class="side-empty"><span>指标名称未匹配</span><b>按名称自动隐藏</b></div>';
      return;
    }
    box.innerHTML = rows.map(function(r){
      return "<div><span>" + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>";
    }).join("");
  }

  /* ---------- 演示跳动 ---------- */
  /* 演示模式的数量类指标分两种：
     - 覆盖范围类（覆盖/站点/场地/社区/学校…，单位 个/件/人）：有固定的合理区间 [1,14]。
       上限是常量而不是「当前值」——把当前值当上限时，用户改成 22 就永远 22（越界不封顶），
       改成 3 就永远 3（永不增长），而 A3 要的是「缓慢进入合理区间」。
     - 其余数量类（人次、参与人数）：上限 = 当前值 × 1.25，保持原有行为不变。
     - 百分数由 tick 单独处理，不走这里。 */
  var DEMO_RANGE_CAP = 14, DEMO_RANGE_FLOOR = 1;
  var DEMO_RANGE_RE = /覆盖|站点|场地|区域|社区|学校|街道|乡镇|村|队|组|单位|部门|旗市区/;

  function demoRange(k){
    if (!k) return false;
    var u = String(k.unit || "").replace(/\s/g, "");
    if (u !== "个" && u !== "件" && u !== "人") return false;
    return DEMO_RANGE_RE.test(k.label || "");
  }

  function demoCap(k){
    if (!k) return null;
    var u = String(k.unit || "").replace(/\s/g, "");
    if (u !== "个" && u !== "件" && u !== "人") return null;
    var base = Number(k.value) || 0;
    if (base <= 0) return null;
    if (demoRange(k)) return DEMO_RANGE_CAP;
    return Math.round(base * 1.25);
  }

  /* 覆盖类：编辑越界、载入旧数据时都夹回 [1,14]；tick 每轮也夹一次，所以不需要在别处再补。 */
  function clampRange(k){
    if (demoRange(k)) k.value = clamp(Math.round(Number(k.value) || 0), DEMO_RANGE_FLOOR, DEMO_RANGE_CAP);
    return k;
  }

  function pushHistory(){
    var k = sparkKpi();
    if (!k) return Promise.resolve(null);
    var val = Number(k.value) || 0;
    state.history.push({ id: "", value: val });
    var local = state.history[state.history.length - 1];
    return BoardStore.push("history", { value: val, at: new Date().toISOString() }).then(function(item){
      local.id = item && item.id ? item.id : "";
      while (state.history.length > MAX_HIST){
        var old = state.history.shift();
        if (old.id) BoardStore.remove("history", old.id);
      }
      return local;
    });
  }

  function wipeHistory(){
    state.history = [];
    return BoardStore.list("history").then(function(items){
      return Promise.all((items || []).map(function(it){ return BoardStore.remove("history", it.id); }));
    }).catch(function(){});
  }

  function stamp(){
    var el = $("updAt");
    if (el) el.textContent = "更新于 " + hhmmss(new Date());
  }

  function tick(){
    /* A4：只有页面可见时才跳；标签页隐藏、切走、窗口最小化都停，回来继续 */
    if (document.hidden) return;
    if (state.mode !== "demo" || state.paused || state.editing) return;
    /* 覆盖类先夹回 [1,14]（兼容旧数据 / 任何绕过编辑的写入），再记录 before 供 +N 提示比对 */
    state.kpis.forEach(clampRange);
    var before = state.kpis.map(function(k){ return k.value; });

    state.kpis.forEach(function(k){
      var cap = demoCap(k);
      if (k.unit === "%"){
        k.value = clamp(r1(k.value + rand(-0.18, 0.18)), 55, 99);
      } else if (demoRange(k)){
        /* 覆盖范围类：一次最多 +1，慢步走向上限；先夹紧再走，越界值（22）当轮就被压回 ≤14 */
        k.value = clamp(k.value + 1, DEMO_RANGE_FLOOR, DEMO_RANGE_CAP);
      } else if (typeof cap === "number" && cap <= 60){
        if (k.value < cap) k.value = Math.min(cap, Math.round(k.value + Math.min(1, Math.max(0, cap - k.value) * 0.3)));
      } else {
        k.value = Math.round(k.value + Math.max(1, Math.round(k.value * 0.0005 * rand(0.4, 1.6))));
        if (typeof cap === "number") k.value = Math.min(cap, k.value);
      }
    });
    state.rows.forEach(function(r){
      r.value = Math.round(r.value + r.value * 0.0004 + rand(0, 3));
    });
    if (state.rows.length && Math.random() < 0.3){
      var pick = state.rows[Math.floor(Math.random() * state.rows.length)];
      pick.value += Math.round(rand(20, 90));
    }

    pushHistory();
    renderKpis();

    var nodes = $("kpiWrap").children;
    for (var i = 0; i < nodes.length && i < state.kpis.length; i++){
      var diff = state.kpis[i].value - before[i];
      if (diff > 0){
        var b = nodes[i].querySelector(".bump");
        if (b){
          b.textContent = "+" + fmt(diff, state.kpis[i].dec);
          b.classList.add("on");
        }
      }
    }

    renderRank(true);
    renderSide();
    drawSpark();
    stamp();
    save();
  }

  /* ---------- 排行自动滚动 ---------- */
  var mq = { wait: 0, hover: false };
  function scrollLoop(){
    if (!state.paused && !state.editing && !mq.hover && !document.hidden && !reduce){
      var el = $("rankList");
      if (el){
        var max = el.scrollHeight - el.clientHeight;
        if (max > 4){
          if (mq.wait > 0){
            mq.wait--;
            if (mq.wait === 0) el.scrollTop = 0;
          } else {
            el.scrollTop += 0.4;
            if (el.scrollTop >= max - 0.5) mq.wait = 100;
          }
        }
      }
    }
    requestAnimationFrame(scrollLoop);
  }

  /* ---------- 交互 ---------- */
  var timer = null;

  function syncToolbar(){
    $$mode().forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-mode") === state.mode ? "true" : "false");
    });
    var m = state.mode === "demo" ? "演示模式" : "真实录入";
    var bm = $("boardMode");
    if (bm) bm.textContent = m;
    var dot = $("liveDot");
    if (dot) dot.classList.toggle("real", state.mode !== "demo");
    var src = $("srcNote");
    if (src) src.textContent = state.mode === "demo" ? "演示脚本模拟生成 · 非真实参与记录" : "真实录入 · 手动填写的数据";
    /* A8：大屏正文内要能直接看到当前是演示数据还是真实录入 */
    var flag = $("boardDemoFlag");
    if (flag){
      flag.textContent = state.mode === "demo" ? "演示数据 · 模拟生成，非真实参与记录" : "真实录入 · 手动填写的数据";
      flag.hidden = false;
      flag.classList.toggle("is-real", state.mode !== "demo");
    }
    var board = $("boardPanel");
    if (board) board.setAttribute("data-mode", state.mode);
    var pause = $("pauseBtn");
    if (pause){
      pause.textContent = state.paused ? "继续" : "暂停";
      pause.setAttribute("aria-pressed", state.paused ? "true" : "false");
    }
    var edit = $("editBtn");
    if (edit) edit.setAttribute("aria-pressed", state.editing ? "true" : "false");
    var bar = $("editBar");
    if (bar) bar.hidden = !state.editing;
  }

  function $$mode(){
    return [].slice.call(document.querySelectorAll(".bd-seg [data-mode]"));
  }

  function setMode(mode){
    state.mode = mode === "real" ? "real" : "demo";
    /* 切回演示模式时，把编辑期留下的越界值一并夹回合理区间 */
    if (state.mode === "demo") state.kpis.forEach(clampRange);
    if (state.mode === "demo" && !state.history.length) pushHistory();
    save();
    syncToolbar();
    renderKpis();
    renderRank(false);
    renderSide();
    drawSpark();
  }

  /* 退出编辑时统一夹紧：编辑期输入框里的字符串原样保留，这样删字重输不会被「清空→夹成 1」打断；
     退出编辑这一刻再把数值收进 [1,14]，界面立刻显示夹紧后的读数。 */
  function closeEditing(){
    if (state.mode === "demo") state.kpis.forEach(clampRange);
    state.editing = false;
    state.prevRank = {};
    save();
    syncToolbar();
    renderKpis();
    renderRank(false);
    renderSide();
    drawSpark();
  }

  function setEditing(on){
    if (!on){ closeEditing(); return; }
    state.editing = true;
    mq.wait = 0;
    syncToolbar();
    renderKpis();
    renderRank(false);
    var t = $("titleIn");
    if (t) t.value = state.title;
    drawSpark();
  }

  function bind(){
    var editBtn = $("editBtn");
    if (editBtn) editBtn.addEventListener("click", function(){ setEditing(!state.editing); });

    var pauseBtn = $("pauseBtn");
    if (pauseBtn) pauseBtn.addEventListener("click", function(){
      state.paused = !state.paused;
      syncToolbar();
    });

    var fullBtn = $("fullBtn");
    if (fullBtn) fullBtn.addEventListener("click", function(){
      var panel = $("boardPanel");
      if (!document.fullscreenElement){
        if (panel.requestFullscreen) panel.requestFullscreen().catch(function(){});
        else if (panel.webkitRequestFullscreen) panel.webkitRequestFullscreen();
      } else if (document.exitFullscreen){
        document.exitFullscreen();
      }
    });

    document.addEventListener("fullscreenchange", function(){
      fullBtn && (fullBtn.textContent = document.fullscreenElement ? "退出全屏" : "全屏");
      setTimeout(drawSpark, 260);
    });

    var resetBtn = $("resetBtn");
    if (resetBtn) resetBtn.addEventListener("click", function(){
      if (!confirm("恢复到初始演示数据？当前修改会被覆盖。")) return;
      var d = normalize(defaults());
      state.title = d.title;
      state.kpis = d.kpis;
      state.rows = d.rows;
      state.prevRank = {};
      state.mode = "demo";
      wipeHistory().then(pushHistory);
      save();
      syncToolbar();
      renderKpis();
      renderRank(false);
      renderSide();
      drawSpark();
    });

    var clearBtn = $("clearBtn");
    if (clearBtn) clearBtn.addEventListener("click", function(){
      if (!confirm("把指标和排行的数值清零？标题与结构保留。")) return;
      state.kpis.forEach(function(k){ k.value = 0; });
      state.rows.forEach(function(r){ r.value = 0; });
      state.prevRank = {};
      wipeHistory();
      save();
      renderKpis();
      renderRank(false);
      renderSide();
      drawSpark();
    });

    $$mode().forEach(function(b){
      b.addEventListener("click", function(){ setMode(b.getAttribute("data-mode")); });
    });

    var titleIn = $("titleIn");
    if (titleIn) titleIn.addEventListener("input", function(){
      state.title = titleIn.value.slice(0, 40) || "实时数据大屏";
      var t = $("boardTitle");
      if (t) t.textContent = state.title;
      save();
    });

    var addKpi = $("addKpi");
    if (addKpi) addKpi.addEventListener("click", function(){
      if (state.kpis.length >= MAX_KPI) return;
      state.kpis.push({ id: "k" + Date.now(), label: "新指标", value: 0, unit: "", dec: 0 });
      save();
      renderKpis();
      var inputs = $("kpiWrap").querySelectorAll(".lb-in");
      var last = inputs[inputs.length - 1];
      if (last){ last.focus(); last.select(); }
    });

    var addRow = $("addRow");
    if (addRow) addRow.addEventListener("click", function(){
      var n = state.rows.length + 1, name = "新项目 " + n;
      while (state.rows.some(function(r){ return r.name === name; })) name = "新项目 " + (++n);
      state.rows.push({ name: name, value: 0 });
      save();
      renderRank(false);
    });

    var kpiWrap = $("kpiWrap");
    if (kpiWrap){
      kpiWrap.addEventListener("input", function(e){
        var t = e.target;
        var i = parseInt(t.getAttribute("data-i"), 10);
        var f = t.getAttribute("data-f");
        if (isNaN(i) || !f || !state.kpis[i]) return;
        if (f === "label") state.kpis[i].label = t.value.slice(0, 12) || "指标";
        else if (f === "unit") state.kpis[i].unit = t.value.slice(0, 4);
        else if (f === "value"){
          var raw = t.value.replace(/[,，\s]/g, "");
          var v = parseFloat(raw);
          /* 输入过程中不改用户正在敲的字符串：清空输入框会得到 NaN，若当场夹成 1 就没法删字重输了。
             越界值先照原样收下，退出编辑时统一夹紧（见 closeEditing），tick 每轮也会夹一次兜底。 */
          state.kpis[i].value = isFinite(v) ? v : 0;
          var dot = raw.indexOf(".");
          state.kpis[i].dec = dot === -1 ? 0 : clamp(raw.length - dot - 1, 0, 2);
        }
        save();
        renderSide();
      });
      kpiWrap.addEventListener("click", function(e){
        var btn = e.target.closest ? e.target.closest("[data-del]") : null;
        if (!btn) return;
        var i = parseInt(btn.getAttribute("data-del"), 10);
        if (isNaN(i) || state.kpis.length <= MIN_KPI) return;
        state.kpis.splice(i, 1);
        save();
        renderKpis();
        renderSide();
        drawSpark();
      });
    }

    var list = $("rankList");
    if (list){
      list.addEventListener("input", function(e){
        var t = e.target;
        var i = parseInt(t.getAttribute("data-i"), 10);
        var f = t.getAttribute("data-f");
        if (isNaN(i) || !f || !state.rows[i]) return;
        if (f === "name") state.rows[i].name = t.value.slice(0, 14) || "未命名";
        else if (f === "value"){
          var v = parseFloat(t.value.replace(/[,，\s]/g, ""));
          state.rows[i].value = isFinite(v) ? Math.max(0, v) : 0;
        }
        save();
      });
      list.addEventListener("mouseenter", function(){ mq.hover = true; });
      list.addEventListener("mouseleave", function(){ mq.hover = false; });
      list.addEventListener("focusin", function(){ mq.hover = true; });
      list.addEventListener("focusout", function(){ mq.hover = false; });
    }

    window.addEventListener("resize", function(){ drawSpark(); });
    document.addEventListener("visibilitychange", function(){ if (document.hidden) flushSave(); });
    window.addEventListener("pagehide", flushSave);

    // 首次渲染时把所有名次登记下来，避免首屏全是绿色箭头
    syncToolbar();
  }

  /* ---------- 启动 ---------- */
  function applySaved(saved){
    if (saved && typeof saved === "object"){
      var n = normalize(saved);
      state.mode = n.mode;
      state.title = n.title;
      state.kpis = n.kpis;
      state.rows = n.rows;
    }
    /* 旧版本可能把 22 这类越界值存进了本机；载入时就夹回 [1,14]，别等第一次 tick */
    if (state.mode === "demo") state.kpis.forEach(clampRange);
  }

  function paintAll(){
    var t = $("boardTitle");
    if (t) t.textContent = state.title;
    syncToolbar();
    renderKpis();
    renderRank(false);
    renderSide();
    drawSpark();
    stamp();
  }

  function startLoop(){
    clearInterval(timer);
    timer = setInterval(tick, TICK_MS);
    if (!reduce) requestAnimationFrame(scrollLoop);
  }

  function bindStatus(){
    var badge = $("storeBadge");
    var note = $("sessionNote");
    BoardStore.onStatus(function(s){
      if (badge){
        badge.textContent = s.label;
        badge.classList.toggle("is-online", s.connected);
        badge.title = "数据存储：" + (s.connected ? "服务端" : "本机浏览器") + " · 场次 " + s.sessionId;
      }
      if (note) note.textContent = "场次 " + sessionLabel(s.sessionId);
    });
  }

  function init(){
    bindStatus();

    var clock = $("boardClock");
    if (clock) clock.textContent = hhmmss(new Date());
    setInterval(function(){
      if (clock) clock.textContent = hhmmss(new Date());
    }, 1000);

    BoardStore.get(STORE_KEY).then(applySaved).then(function(){
      return BoardStore.list("history");
    }).then(function(items){
      state.history = (items || []).map(function(it){
        return { id: it.id, value: Number(it.value) || 0 };
      }).slice(-MAX_HIST);
    }).catch(function(){
      state.history = [];
    }).then(function(){
      paintAll();
      bind();
      if (!state.history.length) pushHistory();
      save();
      startLoop();

      // 全屏或窗口变化后 canvas 的 CSS 尺寸会变，需要重画
      if ("ResizeObserver" in window){
        var ro = new ResizeObserver(function(){ drawSpark(); });
        var wrap = document.querySelector(".spark-wrap");
        if (wrap) ro.observe(wrap);
      }

      if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0){
        addEventListener("load", function(){
          navigator.serviceWorker.register("sw.js").catch(function(){});
        });
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
