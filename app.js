/* 수멕스 업무 웹앱 베타 0.1
   - 데이터는 이 기기 브라우저(localStorage + IndexedDB)에만 저장한다.
   - 이카운트·출고요청·팩스·보고서 같은 실제 처리는 「작업함」에 요청으로 쌓이고, 정식 버전에서 데스크톱 Aside가 가져가 처리한다. */
(function () {
  "use strict";
  var D = window.SW_DATA;
  var KEY = "sumex-works-v1";
  var CODE_HASH = "812a9e586a4204df36cf1c2f78ff206ccbb27c5922a5a4cb55e15af2eee4027e";
  var STEP = {
    ecount: { n: "버튼 1", t: "이카운트 주문서", d: "사용분 주문서 작성 요청" },
    ship: { n: "버튼 2", t: "곽주임 출고요청", d: "재고 출고 요청 방에 올릴 글" },
    stmt: { n: "버튼 3", t: "거래명세서", d: "PDF 만들기 / 간납 사이트 안내" },
    fax: { n: "팩스", t: "팩스 전송 요청", d: "거래명세서를 병원 팩스로" },
    done: { n: "버튼 4", t: "납품완료", d: "누르면 날짜·시간 기록" },
  };

  // ---------- 저장소 ----------
  function blank() {
    return { hospitals: D.hospitals.map(function (x) { return Object.assign({}, x); }), usages: [], orders: [], records: [], quotes: [], carry: {}, closings: {}, jobs: [], seeded: false, lastScan: "" };
  }
  var S = (function () {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "null"); return v ? Object.assign(blank(), v) : blank(); } catch (e) { return blank(); }
  })();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("저장 공간이 부족해요. 작업함을 내보낸 뒤 비워 주세요."); }
  }

  var idb = {
    p: null,
    open: function () {
      if (!this.p) this.p = new Promise(function (res, rej) {
        var r = indexedDB.open("sumex-works", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("files"); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      return this.p;
    },
    tx: function (mode, fn) {
      return this.open().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction("files", mode), st = t.objectStore("files"), out = fn(st);
          t.oncomplete = function () { res(out && out.result); };
          t.onerror = function () { rej(t.error); };
        });
      });
    },
    put: function (k, v) { return this.tx("readwrite", function (s) { s.put(v, k); }); },
    get: function (k) { return this.tx("readonly", function (s) { return s.get(k); }); },
    del: function (k) { return this.tx("readwrite", function (s) { s.delete(k); }); },
  };

  // ---------- 도구 ----------
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function h(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { d = d || new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function nowIso() { return new Date().toISOString(); }
  function when(iso) { if (!iso) return ""; var d = new Date(iso); return ymd(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function md(s) { return s ? Number(s.slice(5, 7)) + "." + pad(Number(s.slice(8, 10))) : ""; }
  function won(n) { return (Math.round(Number(n) || 0)).toLocaleString("ko-KR"); }
  function mask(n) { n = String(n || "").trim(); if (n.length < 2) return n; if (n.length === 2) return n[0] + "O"; return n[0] + "O".repeat(n.length - 2) + n.slice(-1); }
  function hosp(id) { return S.hospitals.find(function (x) { return x.id === id; }) || { id: id, name: "(거래처 없음)", group: "", stmt: "ours" }; }
  function gnap(id) { return D.gnaps.find(function (g) { return g.id === id; }); }
  function me() { return D.staff.find(function (s) { return s.id === sessionStorage.getItem("sw-user"); }) || D.staff[0]; }
  function monthOf(s) { return String(s || "").slice(0, 7); }
  function norm(s) { return String(s || "").replace(/\s|\(.*?\)|병원|정형외과|의료원|주식회사|\(주\)/g, "").toLowerCase(); }
  function findHid(name) {
    var n = norm(name); if (!n) return "";
    var m = S.hospitals.find(function (x) { var k = norm(x.name); return k && (k === n || k.indexOf(n) >= 0 || n.indexOf(k) >= 0); });
    return m ? m.id : "";
  }
  function groupTag(g) { return '<span class="tag ' + ({ "사용분": "t-use", "판매": "t-sale", "대학병원": "t-uni" }[g] || "") + '">' + h(g || "기타") + "</span>"; }
  function toast(msg) {
    var t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600);
  }
  function dlg(html, bind) {
    var d = $("#dlg"); $("#dlgBody").innerHTML = html + '<div class="row" style="margin-top:14px;justify-content:flex-end"><button class="bt-soft" data-close>닫기</button></div>';
    $$("[data-close]", d).forEach(function (b) { b.onclick = function () { d.close(); }; });
    if (bind) bind(d);
    if (!d.open) d.showModal();
    return d;
  }
  function addJob(type, label, ref, detail) {
    var j = { id: uid("j"), type: type, label: label, ref: ref || "", detail: detail || "", status: "대기", at: nowIso(), by: me().name };
    S.jobs.unshift(j); save(); return j;
  }
  function printDoc(html) { $("#printArea").innerHTML = html; window.print(); }
  function mergeItems(items) { // 같은 품목은 한 줄로 합치고 수량만 더한다 (이카운트 주문서 원칙)
    var m = {}, out = [];
    (items || []).forEach(function (it) {
      if (!it.name && !it.ref) return;
      var k = (it.ref || it.name).trim();
      if (!m[k]) { m[k] = Object.assign({}, it, { qty: 0, lot: "" }); out.push(m[k]); }
      m[k].qty += Number(it.qty) || 0;
      if (it.lot && (", " + m[k].lot + ", ").indexOf(", " + it.lot + ", ") < 0) m[k].lot = m[k].lot ? m[k].lot + ", " + it.lot : it.lot; // LOT는 모두 남긴다
    });
    return out;
  }
  function validItems(items) { return (items || []).some(function (it) { return (it.name || it.ref) && Number(it.qty) > 0; }); }

  // ---------- 접속 ----------
  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  function gate() {
    if (sessionStorage.getItem("sw-user")) return Promise.resolve();
    return new Promise(function (res) {
      $("#gate").classList.remove("hide");
      $("#gateUser").innerHTML = D.staff.map(function (s) { return '<option value="' + s.id + '"' + (s.beta ? "" : " disabled") + ">" + h(s.name) + " · " + h(s.role) + (s.beta ? "" : " (정식 출시 후)") + "</option>"; }).join("");
      $("#gateForm").onsubmit = function (e) {
        e.preventDefault();
        sha256("sumex-works|" + $("#gateCode").value.trim()).then(function (x) {
          if (x !== CODE_HASH) { $("#gateMsg").textContent = "코드가 맞지 않아요."; return; }
          sessionStorage.setItem("sw-user", $("#gateUser").value);
          $("#gate").classList.add("hide"); res();
        });
      };
      $("#gateCode").focus();
    });
  }

  // ---------- 예시 데이터 (처음 한 번) ----------
  function seed() {
    if (S.seeded) return;
    S.orders.push(
      { id: uid("o"), demo: true, hid: "kuansan", gnap: "smartm", orderNo: "예시-0001", date: ymd(), kind: "사용분", items: [{ name: "예시 품목 A (UDI 입력 연습)", code: "EX-0001", qty: 1, udi: "", lot: "", mfg: "", exp: "" }], steps: {} },
      { id: uid("o"), demo: true, hid: "snubh", gnap: "snuhls", orderNo: "예시-0002", date: ymd(), kind: "발주", items: [{ name: "예시 품목 B", code: "EX-0002", qty: 2 }], steps: {} }
    );
    S.seeded = true; save();
  }

  // ---------- 화면 틀 ----------
  var TABS = [
    ["", "⌂", "홈"], ["usage", "◫", "사용분"], ["gnap", "▦", "간납사"], ["quote", "₩", "견적"],
    ["close", "◷", "마감"], ["clients", "☰", "거래처"], ["survey", "✎", "설문"], ["jobs", "⇅", "작업함"],
  ];
  function header(sub) {
    var u = me();
    return '<header class="top"><a href="#" class="logo" aria-label="홈"><span>SX</span></a><div><h1>수멕스<span class="x">·</span>업무</h1><div class="sub">' + h(sub || "사용분 · 간납사 · 견적 · 마감 · " + D.version) +
      '</div></div><div class="who"><b>' + h(u.name) + '</b><br>' + h(u.role) + ' · <a href="#" id="logout">나가기</a></div></header>';
  }
  function footer() {
    return '<div class="lab"><span><i>AI</i> SUMEX <b style="color:#9fe3cf">AI SALES LAB</b></span></div><div class="foot">수멕스 업무 웹앱 ' + h(D.version) + " · 베타 데이터는 이 기기에만 저장돼요 · 환자명은 가운데 글자를 가려 보여 줘요</div>";
  }
  function route() {
    var hs = location.hash.replace(/^#\/?/, "").split("/");
    var r = hs[0] || "", a = decodeURIComponent(hs[1] || "");
    $("#tabs").innerHTML = TABS.map(function (t) {
      return '<a href="#' + t[0] + '" class="' + (t[0] === r ? "on" : "") + '"' + (t[0] === r ? ' aria-current="page"' : "") + "><i aria-hidden=\"true\">" + t[1] + "</i>" + t[2] + "</a>";
    }).join("");
    var view = { "": vHome, usage: a ? vUsage : vUsageList, gnap: a ? vGnapOwner : vGnap, quote: vQuote, close: vClose, clients: vClients, survey: vSurvey, jobs: vJobs }[r] || vHome;
    $("#app").innerHTML = "";
    view(a);
    var lo = $("#logout"); if (lo) lo.onclick = function (e) { e.preventDefault(); sessionStorage.removeItem("sw-user"); location.hash = ""; location.reload(); };
    window.scrollTo(0, 0);
  }
  function mount(html, bind) { $("#app").innerHTML = html + footer(); if (bind) bind($("#app")); }

  // ---------- 홈 ----------
  function vHome() {
    var open = S.usages.filter(function (u) { return !(u.steps && u.steps.done); }).length;
    var gopen = S.orders.filter(function (o) { return !(o.steps && o.steps.done); }).length;
    var curM = ymd().slice(0, 7), carry = (S.carry[curM] || []).filter(function (c) { return !c.cleared; }).length;
    var wait = S.jobs.filter(function (j) { return j.status === "대기"; }).length;
    var recent = S.jobs.slice(0, 6);
    mount(header() +
      '<div class="card flow"><b>진행 방식</b><div style="margin-top:2px">사진을 올리면 AI가 읽고, 사람이 고친 뒤 버튼으로 처리해요. 실제 처리는 데스크톱 AI가 작업함에서 가져가요.</div><div class="steps">' +
      ["사용분 업로드", "AI 판독·수정", "이카운트 주문서", "곽주임 출고요청", "거래명세서·팩스", "납품완료", "월 마감", "방혜진 대리 검토"].map(function (s) { return '<span class="step">' + s + "</span>"; }).join('<span class="arrow">›</span>') + "</div></div>" +
      '<div class="card"><div class="dl"><h2>오늘 할 일</h2><span class="note">' + ymd() + "</span></div><div class=\"sum\">" +
      '<a class="tile p" href="#usage"><b>' + open + "</b>진행 중 사용분</a>" +
      '<a class="tile g" href="#gnap"><b>' + gopen + "</b>간납사 미처리</a>" +
      '<a class="tile ' + (carry ? "r" : "y") + '" href="#close"><b>' + carry + "</b>이번 달 이월(필수 납품)</a>" +
      '<a class="tile y" href="#jobs"><b>' + wait + "</b>작업함 대기</a></div>" +
      '<div class="row" style="margin-top:12px"><button class="bt-green" id="newUse">+ 사용분 올리기</button><a class="btn bt-peri" href="#gnap/ces">내 간납사 보기</a><a class="btn bt-line" href="#close">월 마감</a></div></div>' +
      '<div class="card"><div class="dl"><h2>최근 요청</h2><a href="#jobs" class="note">작업함 전체</a></div>' +
      (recent.length ? '<div class="list">' + recent.map(jobRow).join("") + "</div>" : '<p class="note">아직 요청이 없어요.</p>') + "</div>" +
      '<div class="banner info">베타 0.1: 최은성 거래처 ' + S.hospitals.filter(function (x) { return x.owner === "ces"; }).length + "곳이 들어 있어요. 이카운트·출고요청·팩스·메일은 아직 실제로 보내지 않고 작업함에 요청으로만 쌓여요.</div>",
      function () { $("#newUse").onclick = newUsageDlg; });
  }
  function jobRow(j) {
    return '<div class="item"><span class="badge ' + (j.status === "완료" ? "b-done" : j.status === "취소" ? "b-gray" : "b-wait") + '">' + h(j.status) + '</span><div class="grow"><b>' + h(j.label) + '</b><div class="note">' + h(j.ref) + (j.detail ? " · " + h(String(j.detail).split("\n")[0]).slice(0, 80) : "") + '</div></div><span class="note">' + h(when(j.at).slice(5)) + "</span></div>";
  }

  // ---------- 사용분 ----------
  function newUsageDlg() {
    var opts = S.hospitals.filter(function (x) { return x.group === "사용분" || x.group === "대학병원"; });
    dlg('<h2>사용분 올리기</h2><p class="note">병원을 고르면 사진을 올리는 화면으로 가요.</p><label class="f">병원<select id="nuH">' +
      opts.map(function (x) { return '<option value="' + x.id + '">' + h(x.name) + " (" + h(x.group) + ")</option>"; }).join("") + "</select></label>" +
      '<label class="f" style="margin-top:8px">사용일<input id="nuD" type="date" value="' + ymd() + '"></label><div class="row" style="margin-top:12px"><button class="bt-green" id="nuGo">만들기</button></div>',
      function (d) {
        $("#nuGo", d).onclick = function () {
          var u = { id: uid("u"), hid: $("#nuH", d).value, useDate: $("#nuD", d).value || ymd(), patient: "", chart: "", photos: [], items: [{ name: "", ref: "", lot: "", qty: 1, price: "" }], ocr: "none", steps: {}, at: nowIso(), by: me().name, memo: "" };
          S.usages.unshift(u); save(); d.close(); location.hash = "usage/" + u.id;
        };
      });
  }
  function progress(steps, keys) {
    var n = keys.filter(function (k) { return steps && steps[k]; }).length;
    return '<span class="badge ' + (steps && steps.done ? "b-done" : n ? "b-req" : "b-wait") + '">' + (steps && steps.done ? "납품완료" : "진행 " + n + "/" + keys.length) + "</span>";
  }
  function usageKeys(hx) { return hx.fax ? ["ecount", "ship", "stmt", "fax", "done"] : ["ecount", "ship", "stmt", "done"]; }
  var uMonth = "";
  function vUsageList() {
    var months = Array.from(new Set(S.usages.map(function (u) { return monthOf(u.useDate); }).concat([ymd().slice(0, 7)]))).sort().reverse();
    if (!uMonth || months.indexOf(uMonth) < 0) uMonth = months[0];
    var list = S.usages.filter(function (u) { return monthOf(u.useDate) === uMonth; });
    mount(header("사용분 업로드 · 사진 보관 · AI 판독 · 버튼 처리") +
      '<div class="card"><div class="dl"><h2>사용분</h2><button class="bt-green" id="newUse">+ 사용분 올리기</button></div><div class="monthbar" style="margin-top:10px">' +
      months.map(function (m) { return '<button class="pill' + (m === uMonth ? " on" : "") + '" data-m="' + m + '">' + Number(m.slice(5)) + "월</button>"; }).join("") + "</div></div>" +
      (list.length ? list.map(function (u) {
        var hx = hosp(u.hid);
        return '<a class="card list" style="display:block;text-decoration:none;color:inherit" href="#usage/' + u.id + '"><div class="dl"><div><b style="font-size:16px">' + h(hx.name) + "</b> " + groupTag(hx.group) + (hx.fax ? '<span class="tag t-fax">팩스</span>' : "") +
          '<div class="note">사용일 ' + h(u.useDate) + (u.patient ? " · " + h(mask(u.patient)) : "") + " · 사진 " + u.photos.length + "장 · 품목 " + mergeItems(u.items).length + "종" + (u.ocr === "wait" ? " · AI 판독 대기" : "") + "</div></div>" + progress(u.steps, usageKeys(hx)) + "</div>" +
          (u.steps.done ? '<div class="note" style="margin-top:4px">납품완료 ' + h(when(u.steps.done.at)) + "</div>" : "") + "</a>";
      }).join("") : '<div class="card"><p class="note">' + Number(uMonth.slice(5)) + "월 사용분이 아직 없어요.</p></div>"),
      function (r) {
        $("#newUse", r).onclick = newUsageDlg;
        $$("[data-m]", r).forEach(function (b) { b.onclick = function () { uMonth = b.dataset.m; route(); }; });
      });
  }

  function vUsage(id) {
    var u = S.usages.find(function (x) { return x.id === id; });
    if (!u) { mount(header() + '<div class="card">사용분을 찾지 못했어요. <a href="#usage">목록으로</a></div>'); return; }
    var hx = hosp(u.hid), keys = usageKeys(hx);
    var stmtNote = D.stmtLabel[hx.stmt] || "";
    mount(header("사용분 상세") +
      '<div class="card"><div class="dl"><div><a href="#usage" class="note">← 사용분 목록</a><h2 style="margin-top:2px">' + h(hx.name) + " 사용분</h2><div class=\"note\">" + groupTag(hx.group) + " 명세서: " + h(stmtNote) + (hx.fax ? ' <span class="tag t-fax">팩스 전송 병원</span>' : "") + (hx.link ? ' · <a href="' + h(hx.link) + '" target="_blank" rel="noopener">납품 사이트</a>' : "") + "</div></div>" + progress(u.steps, keys) + "</div></div>" +

      '<div class="card"><div class="dl"><h3 style="margin:0">1. 사진 (원본 그대로 보관)</h3><span class="note">' + u.photos.length + '장</span></div><div class="thumbs" id="thumbs"></div>' +
      '<label class="drop" style="margin-top:10px"><input type="file" id="ph" accept="image/*" multiple hidden><b>사진 추가</b> · 휴대폰에서는 바로 촬영돼요</label>' +
      '<div class="row" style="margin-top:10px"><button class="bt-peri" id="ocr">AI 판독 요청</button><button class="bt-line" id="bc">사진 속 바코드 읽기</button><span class="note" id="ocrMsg">' +
      (u.ocr === "wait" ? "AI 판독 대기 중 (데스크톱 AI 연결 후 자동 채움)" : u.ocr === "done" ? "AI 판독 완료. 틀린 곳은 아래에서 고쳐 주세요." : "") + "</span></div></div>" +

      '<div class="card"><h3 style="margin-top:0">2. 판독 결과 확인·수정</h3><div class="grid2">' +
      '<label class="f">사용일<input id="fDate" type="date" value="' + h(u.useDate) + '"></label>' +
      '<label class="f">환자 (목록에는 ' + h(mask(u.patient || "홍길동")) + ' 처럼 가려져요)<input id="fPt" value="' + h(u.patient) + '" autocomplete="off"></label>' +
      '<label class="f">차트번호<input id="fChart" value="' + h(u.chart) + '" autocomplete="off"></label></div>' +
      '<div class="tbl"><table><thead><tr><th>품명</th><th>REF/품번</th><th>LOT</th><th class="n">수량</th><th class="n hide-s">단가(선택)</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>' +
      '<div class="row" style="margin-top:8px"><button class="bt-soft" id="addRow">+ 품목 줄</button><span class="note">같은 품목은 이카운트에 한 줄로 합쳐 들어가요.</span></div>' +
      '<label class="f" style="margin-top:10px">메모<textarea id="fMemo" placeholder="예: 환자별 사용 수량, 특이사항">' + h(u.memo) + "</textarea></label></div>" +

      '<div class="card"><h3 style="margin-top:0">3. 처리</h3><div class="actions">' + keys.map(function (k) {
        var st = u.steps[k];
        return '<button class="act' + (st ? (k === "done" ? " done" : " req") : "") + '" data-step="' + k + '"><span class="n">' + STEP[k].n + "</span>" + STEP[k].t +
          "<small>" + (st ? (k === "done" ? "납품완료 " : "요청됨 ") + h(when(st.at)) + (st.kind ? " · " + h(st.kind) : "") : h(k === "stmt" ? stmtNote : STEP[k].d)) + "</small></button>";
      }).join("") + '</div><div class="row" style="margin-top:10px"><button class="bt-line" id="undo">마지막 처리 되돌리기</button><button class="bt-red" id="delU">이 사용분 삭제</button></div></div>',
      function (r) {
        renderRows(u); renderThumbs(u);
        ["fDate", "fPt", "fChart", "fMemo"].forEach(function (f) {
          $("#" + f, r).onchange = function () { u.useDate = $("#fDate").value; u.patient = $("#fPt").value; u.chart = $("#fChart").value; u.memo = $("#fMemo").value; save(); };
        });
        $("#addRow", r).onclick = function () { u.items.push({ name: "", ref: "", lot: "", qty: 1, price: "" }); save(); renderRows(u); };
        $("#ph", r).onchange = function (e) { addPhotos(u, e.target.files); };
        $("#ocr", r).onclick = function () {
          if (!u.photos.length) { toast("먼저 사진을 올려 주세요."); return; }
          u.ocr = "wait"; addJob("ocr", "AI 판독", hosp(u.hid).name + " " + u.useDate, "사진 " + u.photos.length + "장 → 품명·REF·LOT·수량·환자·차트번호 추출"); save(); route(); toast("AI 판독을 요청했어요.");
        };
        $("#bc", r).onclick = function () { barcodeFill(u); };
        $$("[data-step]", r).forEach(function (b) { b.onclick = function () { usageStep(u, b.dataset.step); }; });
        $("#undo", r).onclick = function () {
          var last = keys.slice().reverse().find(function (k) { return u.steps[k]; });
          if (!last) return; if (!confirm(STEP[last].t + " 기록을 되돌릴까요? (이미 보낸 요청은 작업함에서 취소해 주세요)")) return;
          delete u.steps[last]; save(); route();
        };
        $("#delU", r).onclick = function () {
          if (!confirm("이 사용분과 사진을 이 기기에서 지울까요?")) return;
          u.photos.forEach(function (k) { idb.del(k); });
          S.usages = S.usages.filter(function (x) { return x !== u; }); save(); location.hash = "usage";
        };
      });
  }
  function renderRows(u) {
    $("#rows").innerHTML = u.items.map(function (it, i) {
      return '<tr><td><input data-i="' + i + '" data-k="name" value="' + h(it.name) + '" aria-label="품명"></td><td><input data-i="' + i + '" data-k="ref" value="' + h(it.ref) + '" aria-label="REF"></td><td><input data-i="' + i + '" data-k="lot" value="' + h(it.lot) + '" aria-label="LOT"></td>' +
        '<td class="n" style="width:70px"><input data-i="' + i + '" data-k="qty" type="number" min="0" value="' + h(it.qty) + '" aria-label="수량"></td><td class="n hide-s" style="width:100px"><input data-i="' + i + '" data-k="price" type="number" min="0" value="' + h(it.price) + '" aria-label="단가"></td>' +
        '<td><button class="bt-soft" style="padding:6px 9px" data-del="' + i + '" aria-label="줄 삭제">×</button></td></tr>';
    }).join("");
    $$("#rows input").forEach(function (inp) { inp.onchange = function () { var it = u.items[inp.dataset.i]; it[inp.dataset.k] = inp.type === "number" ? Number(inp.value) : inp.value; save(); }; });
    $$("#rows [data-del]").forEach(function (b) { b.onclick = function () { u.items.splice(Number(b.dataset.del), 1); if (!u.items.length) u.items.push({ name: "", ref: "", lot: "", qty: 1 }); save(); renderRows(u); }; });
  }
  function renderThumbs(u) {
    var box = $("#thumbs"); if (!box) return; box.innerHTML = "";
    u.photos.forEach(function (k, i) {
      idb.get(k).then(function (blob) {
        if (!blob) return;
        var url = URL.createObjectURL(blob), f = document.createElement("figure");
        f.innerHTML = '<img alt="사용분 사진 ' + (i + 1) + '" src="' + url + '"><button aria-label="사진 삭제">×</button>';
        f.querySelector("img").onclick = function () { window.open(url, "_blank"); };
        f.querySelector("button").onclick = function () { if (!confirm("사진을 지울까요?")) return; idb.del(k); u.photos.splice(u.photos.indexOf(k), 1); save(); route(); };
        box.appendChild(f);
      });
    });
  }
  function addPhotos(u, files) {
    var arr = Array.prototype.slice.call(files || []);
    Promise.all(arr.map(function (f) { var k = uid("p"); return idb.put(k, f).then(function () { u.photos.push(k); }); }))
      .then(function () { save(); route(); toast(arr.length + "장 저장했어요 (원본 그대로)."); })
      .catch(function () { toast("사진 저장에 실패했어요."); });
  }
  function detectCodes(blob) {
    if (!("BarcodeDetector" in window)) return Promise.reject(new Error("unsupported"));
    return BarcodeDetector.getSupportedFormats().then(function (fm) {
      var want = ["data_matrix", "qr_code", "code_128", "ean_13", "gs1_databar"].filter(function (x) { return fm.indexOf(x) >= 0; });
      var det = new BarcodeDetector({ formats: want });
      return createImageBitmap(blob).then(function (bmp) { return det.detect(bmp); });
    }).then(function (codes) { return codes.map(function (c) { return c.rawValue; }); });
  }
  function barcodeFill(u) {
    if (!u.photos.length) { toast("먼저 사진을 올려 주세요."); return; }
    if (!("BarcodeDetector" in window)) { toast("이 브라우저는 바코드 읽기를 지원하지 않아요 (안드로이드 크롬은 지원). AI 판독을 요청해 주세요."); return; }
    Promise.all(u.photos.map(function (k) { return idb.get(k).then(detectCodes).catch(function () { return []; }); })).then(function (all) {
      var found = [].concat.apply([], all).map(window.parseGS1).filter(function (p) { return p.ok; });
      if (!found.length) { toast("읽힌 UDI 바코드가 없어요."); return; }
      found.forEach(function (p) {
        var it = u.items.find(function (x) { return !x.lot && !x.ref; }) || (u.items.push({ name: "", ref: "", lot: "", qty: 1 }), u.items[u.items.length - 1]);
        it.lot = p.lot; it.udi = p.gtin; it.exp = p.exp; if (!it.ref) it.ref = p.gtin;
      });
      save(); route(); toast("바코드 " + found.length + "개를 읽어 LOT를 채웠어요. 품명은 확인해 주세요.");
    });
  }
  function itemsText(items) { return mergeItems(items).map(function (it) { return "- " + (it.name || "(품명 확인)") + (it.ref ? " / " + it.ref : "") + " × " + it.qty; }).join("\n"); }
  function usageStep(u, k) {
    var hx = hosp(u.hid), merged = mergeItems(u.items);
    if (u.steps[k]) { toast(STEP[k].t + "은(는) " + when(u.steps[k].at) + "에 이미 처리했어요."); return; }
    if (k !== "done" && !validItems(u.items)) { toast("품명과 수량을 먼저 넣어 주세요."); return; }
    var tag = md(u.useDate) + " 사용분" + (u.patient ? " " + mask(u.patient) : "");
    if (k === "ecount") {
      var txt = "거래처: " + hx.name + (hx.gnap ? " (간납사 " + (gnap(hx.gnap) || {}).name + ")" : "") + "\n병원명: " + hx.name + "\n구분: 사용분 · 분납 불가\n납품예정일·납기일자: " + ymd() + "\n적요: " + tag + "\n금액: 0원 (사용분)\n" + itemsText(u.items);
      confirmJob("이카운트 사용분 주문서 작성", txt, function () { u.steps.ecount = { at: nowIso(), by: me().name, kind: "사용분" }; addJob("ecount", "이카운트 사용분 주문서", hx.name + " " + u.useDate, txt); });
    } else if (k === "ship") {
      var t2 = "[재고 출고 요청] " + hx.name + " " + tag + "\n" + itemsText(u.items) + "\n출고일: " + ymd() + " (당일 오전 요청 원칙, 이미 요청한 수량은 다시 적지 않음)";
      confirmJob("곽주임 출고요청", t2, function () { u.steps.ship = { at: nowIso(), by: me().name }; addJob("ship", "곽주임 출고요청", hx.name + " " + u.useDate, t2); });
    } else if (k === "stmt") {
      stmtFlow(hx, u, merged, function (how) { u.steps.stmt = { at: nowIso(), by: me().name, kind: how }; save(); route(); });
    } else if (k === "fax") {
      if (!u.steps.stmt) { toast("거래명세서(버튼 3)를 먼저 만들어 주세요."); return; }
      var t3 = hx.name + " 사용분 거래명세서 팩스 전송\n" + tag + "\n받는 번호: 거래처 정보의 팩스번호 (정식 버전에서 입력)";
      confirmJob("팩스 전송 요청", t3, function () { u.steps.fax = { at: nowIso(), by: me().name }; addJob("fax", "팩스 전송", hx.name + " " + u.useDate, t3); });
    } else if (k === "done") {
      if (!confirm(hx.name + " " + u.useDate + " 사용분을 납품완료로 기록할까요?")) return;
      u.steps.done = { at: nowIso(), by: me().name }; save(); route(); toast("납품완료 " + when(u.steps.done.at));
    }
  }
  function confirmJob(title, text, ok) {
    dlg("<h2>" + h(title) + '</h2><p class="note">아래 내용으로 작업함에 요청을 넣어요. 베타에서는 실제로 입력·전송하지 않아요.</p><pre style="white-space:pre-wrap;background:#f4f6f3;border-radius:12px;padding:12px;font:inherit;font-size:13px">' + h(text) + '</pre><div class="row"><button class="bt-green" id="cjOk">요청하기</button></div>',
      function (d) { $("#cjOk", d).onclick = function () { ok(); save(); d.close(); route(); toast(title + " 요청을 넣었어요."); }; });
  }
  function stmtFlow(hx, u, merged, done) {
    var g = gnap(hx.gnap);
    if (hx.stmt === "site") {
      dlg("<h2>간납사 사이트에서 출력</h2><p>" + h(hx.name) + "은(는) 간납사 사이트 명세서를 써요. " + (g ? "<b>" + h(g.name) + "</b>" + (g.url ? ' (<a href="' + h(g.url) + '" target="_blank" rel="noopener">사이트 열기</a>)' : "") : "사이트") + "에서 출력해 주세요.</p>" +
        '<div class="row"><button class="bt-green" id="sOk">확인 (출력 안내 완료로 기록)</button></div>', function (d) { $("#sOk", d).onclick = function () { d.close(); done("간납 사이트"); }; });
    } else if (hx.stmt === "mail") {
      dlg('<h2>메일로 온 양식에 작성</h2><p>' + h(hx.name) + "은(는) 병원이 메일로 보낸 양식을 써요. 양식을 받으면 AI가 채우도록 요청할 수 있어요.</p>" +
        '<div class="row"><button class="bt-green" id="mOk">양식 작성 요청</button><button class="bt-line" id="mPdf">수멕스 기본 양식으로 PDF</button></div>', function (d) {
          $("#mOk", d).onclick = function () { addJob("stmt_mail", "메일 양식 거래명세서 작성", hx.name + " " + u.useDate, itemsText(u.items)); d.close(); done("메일 양식 요청"); };
          $("#mPdf", d).onclick = function () { d.close(); printStmt(hx, u, merged); done("수멕스 PDF"); };
        });
    } else {
      var both = hx.stmt === "site+ours";
      dlg("<h2>거래명세서 PDF</h2><p>" + (hx.stmt === "hform" ? "병원 양식은 받은 양식을 학습한 뒤 똑같이 만들어요. 지금은 수멕스 기본 양식으로 나와요." : both ? "보통은 간납사 사이트에서 출력하고, 필요할 때만 수멕스 명세서를 써요." : "수멕스 양식으로 만들어요.") +
        '</p><p class="note">인쇄 창에서 「PDF로 저장」을 고르면 파일로 저장돼요.</p><div class="row"><button class="bt-green" id="pOk">PDF 만들기</button>' + (both && g ? '<a class="btn bt-line" href="' + h(g.url) + '" target="_blank" rel="noopener">' + h(g.name) + " 열기</a>" : "") + "</div>",
        function (d) { $("#pOk", d).onclick = function () { d.close(); printStmt(hx, u, merged); done("수멕스 PDF"); }; });
    }
  }
  function printStmt(hx, u, merged) {
    var total = 0;
    var rows = merged.map(function (it, i) { var amt = (Number(it.price) || 0) * it.qty; total += amt; return "<tr><td>" + (i + 1) + "</td><td>" + h(it.name) + "</td><td>" + h(it.ref) + "</td><td>" + h(it.lot) + '</td><td class="n">' + it.qty + '</td><td class="n">' + (it.price ? won(it.price) : "") + '</td><td class="n">' + (amt ? won(amt) : "") + "</td></tr>"; }).join("");
    printDoc('<div class="doc"><h1>거 래 명 세 서</h1><div class="meta"><div><b>공급받는자</b><br>' + h(hx.name) + "<br>일자 " + ymd() + "<br>" + h(md(u.useDate)) + " 사용분" + (u.chart ? " · 차트 " + h(u.chart) : "") +
      "</div><div><b>공급자</b><br>" + h(D.company.name) + "<br>사업자등록번호 " + h(D.company.bizNo) + "<br>대표 " + h(D.company.ceo) + " · " + h(D.company.email) + '</div></div><table><thead><tr><th>No</th><th>품명</th><th>REF</th><th>LOT</th><th class="n">수량</th><th class="n">단가</th><th class="n">공급가액</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><td colspan="6">합계</td><td class="n">' + (total ? won(total) : "") + '</td></tr></tfoot></table><p style="margin-top:30px">인수자 확인: ____________________</p></div>');
  }

  // ---------- 간납사 ----------
  function ownerSites(owner) {
    var map = {};
    S.hospitals.filter(function (x) { return x.owner === owner && x.gnap; }).forEach(function (x) { (map[x.gnap] = map[x.gnap] || []).push(x); });
    return Object.keys(map).map(function (k) { return { g: gnap(k) || { id: k, name: k }, hs: map[k] }; });
  }
  function vGnap() {
    mount(header("간납사 사이트 매일 09:00 조회 · 담당자별") +
      '<div class="card"><div class="dl"><h2>담당자</h2><span class="note">마지막 조회 ' + (S.lastScan ? h(when(S.lastScan)) : "아직 없음") + "</span></div><div class=\"list\">" +
      D.staff.map(function (s) {
        var sites = ownerSites(s.id), hids = sites.reduce(function (a, x) { return a.concat(x.hs.map(function (y) { return y.id; })); }, []);
        var open = S.orders.filter(function (o) { return hids.indexOf(o.hid) >= 0 && !(o.steps && o.steps.done); }).length;
        return '<a class="item" href="#gnap/' + s.id + '"><div class="logo" style="width:38px;height:38px;border-radius:12px"><span style="width:28px;height:28px;font-size:12px">' + h(s.name.slice(-2)) + '</span></div><div class="grow"><b>' + h(s.name) + '</b><div class="note">' + h(s.role) + " · 사이트 " + sites.length + "곳</div></div>" + (open ? '<span class="badge b-wait">미처리 ' + open + "</span>" : '<span class="badge b-gray">' + (s.beta ? "0" : "정식 출시 후") + "</span>") + "</a>";
      }).join("") + "</div></div>" +
      '<div class="banner info">매일 오전 9시 데스크톱 AI가 각 간납사 사이트에 로그인해 새 발주·사용분을 가져와 여기에 올려요 (정식 버전 연결 후). 지금은 예시 2건이 들어 있어요.</div>');
  }
  function vGnapOwner(owner) {
    var st = D.staff.find(function (s) { return s.id === owner; }) || { name: owner };
    var sites = ownerSites(owner), hids = sites.reduce(function (a, x) { return a.concat(x.hs.map(function (y) { return y.id; })); }, []);
    var orders = S.orders.filter(function (o) { return hids.indexOf(o.hid) >= 0; }).sort(function (a, b) { return (a.steps.done ? 1 : 0) - (b.steps.done ? 1 : 0) || (a.date < b.date ? 1 : -1); });
    mount(header(st.name + " 간납사") +
      '<div class="card"><a href="#gnap" class="note">← 담당자</a><div class="dl"><h2>' + h(st.name) + ' 사이트</h2><button class="bt-peri" id="scan">지금 조회 요청</button></div><div class="tbl"><table><thead><tr><th>간납사</th><th>병원</th><th>계정</th></tr></thead><tbody>' +
      sites.map(function (x) {
        return "<tr><td><b>" + h(x.g.name) + "</b>" + (x.g.url ? '<br><a class="note" href="' + h(x.g.url) + '" target="_blank" rel="noopener">사이트 열기</a>' : "") + "</td><td>" + x.hs.map(function (y) { return h(y.name) + (y.udi ? ' <span class="tag t-uni">UDI</span>' : ""); }).join("<br>") +
          '</td><td><button class="bt-line" style="padding:6px 10px" data-acc="' + h(x.g.id) + '">계정 보기</button></td></tr>';
      }).join("") + "</tbody></table></div></div>" +
      '<div class="card"><div class="dl"><h2>발주·사용분 ' + orders.filter(function (o) { return !o.steps.done; }).length + '건</h2><div class="row"><button class="bt-green" id="addO">+ 직접 추가</button>' + (orders.some(function (o) { return o.demo; }) ? '<button class="bt-soft" id="clrDemo">예시 지우기</button>' : "") + "</div></div></div>" +
      orders.map(orderCard).join(""),
      function (r) {
        $("#scan", r).onclick = function () { addJob("gnap_scan", "간납사 조회", st.name + " 사이트 " + sites.length + "곳", sites.map(function (x) { return x.g.name; }).join(", ")); toast("조회를 요청했어요."); route(); };
        $$("[data-acc]", r).forEach(function (b) {
          b.onclick = function () {
            var g = gnap(b.dataset.acc) || {};
            dlg("<h2>" + h(g.name) + ' 계정</h2><p>베타에서는 아이디·비밀번호를 앱에 저장하지 않아요.</p><p>보관 위치: <b>Aside Vault</b> (사이트 이름으로 검색)</p>' + "<p class=\"note\">정식 버전: 본인이 다시 로그인하면 본인 담당 사이트 계정만 보여 주고, 누가 언제 봤는지 기록해요. 관리자(최은성)는 전체를 볼 수 있어요.</p>");
          };
        });
        $("#addO", r).onclick = function () { addOrderDlg(sites); };
        var cd = $("#clrDemo", r); if (cd) cd.onclick = function () { S.orders = S.orders.filter(function (o) { return !o.demo; }); save(); route(); };
        bindOrders(r);
      });
  }
  function orderCard(o) {
    var hx = hosp(o.hid), g = gnap(o.gnap) || {};
    var cols = hx.udi ? "<th>UDI(GTIN)</th><th>LOT</th><th>제조일</th><th>만료일</th>" : "";
    return '<div class="card" data-o="' + o.id + '"><div class="dl"><div><b style="font-size:16px">' + h(hx.name) + "</b> " + groupTag(hx.group) + (o.demo ? '<span class="tag">예시</span>' : "") + '<div class="note">' + h(g.name || "") + " · " + h(o.kind) + " · " + h(o.orderNo) + " · " + h(o.date) + "</div></div>" + progress(o.steps, ["ecount", "ship", "stmt", "done"]) + "</div>" +
      '<div class="tbl"><table><thead><tr><th>품명</th><th>코드</th><th class="n">수량</th>' + cols + "</tr></thead><tbody>" +
      o.items.map(function (it) { return "<tr><td>" + h(it.name) + "</td><td>" + h(it.code) + '</td><td class="n">' + h(it.qty) + "</td>" + (hx.udi ? "<td>" + h(it.udi || "-") + "</td><td>" + h(it.lot || "-") + "</td><td>" + h(it.mfg || "-") + "</td><td>" + h(it.exp || "-") + "</td>" : "") + "</tr>"; }).join("") + "</tbody></table></div>" +
      '<div class="actions">' +
      '<div class="act' + (o.steps.ecount ? " req" : "") + '"><span class="n">버튼 1</span>이카운트 주문서<div class="row" style="margin-top:4px"><select data-kind aria-label="주문서 구분">' + D.ecountKinds.map(function (k) { return "<option" + ((o.kind === "사용분" ? "사용분" : "판매") === k ? " selected" : "") + ">" + k + "</option>"; }).join("") + '</select><button class="bt-green" style="padding:7px 10px" data-ob="ecount">작성</button></div><small>' + (o.steps.ecount ? "요청됨 " + h(when(o.steps.ecount.at)) + " · " + h(o.steps.ecount.kind) : "판매·사용분·가납·교환·샘플") + "</small></div>" +
      '<button class="act' + (o.steps.ship ? " req" : "") + '" data-ob="ship"><span class="n">버튼 2</span>곽주임 출고요청<small>' + (o.steps.ship ? "요청됨 " + h(when(o.steps.ship.at)) : "재고 출고 요청") + "</small></button>" +
      (hx.udi ? '<button class="act' + (o.steps.udi ? " req" : "") + '" data-ob="udi"><span class="n">고대·세브란스</span>UDI 사진 등록<small>' + (o.steps.udi ? "등록 요청 " + h(when(o.steps.udi.at)) : "사진 → UDI·LOT·제조일·만료일") + "</small></button>" : "") +
      '<button class="act' + (o.steps.stmt ? " req" : "") + '" data-ob="stmt"><span class="n">버튼 3</span>간납사 명세서<small>' + (o.stmtFile ? "PDF 있음 · 열기/인쇄" : o.steps.stmt ? "받기 요청 " + h(when(o.steps.stmt.at)) : "PDF 받기 · 인쇄") + "</small></button>" +
      '<button class="act' + (o.steps.done ? " done" : "") + '" data-ob="done"><span class="n">버튼 4</span>납품완료<small>' + (o.steps.done ? "납품완료 " + h(when(o.steps.done.at)) : "누르면 날짜·시간 기록") + "</small></button></div></div>";
  }
  function bindOrders(r) {
    $$("[data-o]", r).forEach(function (card) {
      var o = S.orders.find(function (x) { return x.id === card.dataset.o; }); if (!o) return;
      var hx = hosp(o.hid), ref = hx.name + " " + o.orderNo;
      $$("[data-ob]", card).forEach(function (b) {
        b.onclick = function () {
          var k = b.dataset.ob;
          if (k === "ecount") {
            var kind = $("[data-kind]", card).value;
            var txt = "거래처: " + ((gnap(o.gnap) || {}).name || hx.name) + "\n병원명: " + hx.name + "\n구분: " + kind + "\n납품예정일: " + ymd() + "\n적요: " + o.orderNo + (o.kind === "사용분" ? " " + md(o.date) + " 사용분" : "") + "\n" + itemsText(o.items.map(function (i) { return { name: i.name, ref: i.code, qty: i.qty }; }));
            confirmJob("이카운트 " + kind + " 주문서 작성", txt, function () { o.steps.ecount = { at: nowIso(), kind: kind }; addJob("ecount", "이카운트 " + kind + " 주문서", ref, txt); });
          } else if (k === "ship") {
            var t2 = "[재고 출고 요청] " + hx.name + " " + o.orderNo + "\n" + itemsText(o.items.map(function (i) { return { name: i.name, ref: i.code, qty: i.qty }; }));
            confirmJob("곽주임 출고요청", t2, function () { o.steps.ship = { at: nowIso() }; addJob("ship", "곽주임 출고요청", ref, t2); });
          } else if (k === "udi") udiDlg(o);
          else if (k === "stmt") stmtOrderDlg(o);
          else if (k === "done") {
            if (o.steps.done) { toast("이미 " + when(o.steps.done.at) + "에 납품완료했어요."); return; }
            if (!confirm(ref + " 납품완료로 기록할까요?")) return;
            o.steps.done = { at: nowIso(), by: me().name }; save(); route(); toast("납품완료 " + when(o.steps.done.at));
          }
        };
      });
    });
  }
  function udiDlg(o) {
    dlg('<h2>UDI 사진 등록</h2><p class="note">제품 라벨의 2D 바코드를 찍으면 UDI·LOT·제조일·만료일을 읽어요. 안 읽히면 바코드 아래 글자를 그대로 붙여 넣어도 돼요.</p>' +
      '<label class="f">품목<select id="uItem">' + o.items.map(function (it, i) { return '<option value="' + i + '">' + h(it.name) + "</option>"; }).join("") + "</select></label>" +
      '<label class="drop" style="margin-top:10px"><input type="file" id="uPh" accept="image/*" hidden><b>라벨 사진 찍기/고르기</b></label>' +
      '<label class="f" style="margin-top:10px">바코드 글자 (예: (01)0761...(17)271231(10)AB12)<input id="uRaw"></label>' +
      '<div class="grid2" style="margin-top:10px"><label class="f">UDI(GTIN)<input id="uG"></label><label class="f">LOT<input id="uL"></label><label class="f">제조일<input id="uM" type="date"></label><label class="f">만료일<input id="uE" type="date"></label></div>' +
      '<p class="note" id="uMsg" role="status"></p><div class="row"><button class="bt-green" id="uSave">저장 + 제품등록 요청</button></div>',
      function (d) {
        function fill(p) { $("#uG", d).value = p.gtin; $("#uL", d).value = p.lot; $("#uM", d).value = p.mfg; $("#uE", d).value = p.exp; }
        function load() { var it = o.items[$("#uItem", d).value]; fill({ gtin: it.udi || "", lot: it.lot || "", mfg: it.mfg || "", exp: it.exp || "" }); }
        load(); $("#uItem", d).onchange = load;
        $("#uRaw", d).oninput = function () { var p = window.parseGS1(this.value); if (p.ok) { fill(p); $("#uMsg", d).textContent = "글자에서 읽었어요."; } };
        $("#uPh", d).onchange = function (e) {
          var f = e.target.files[0]; if (!f) return;
          $("#uMsg", d).textContent = "읽는 중...";
          detectCodes(f).then(function (codes) {
            var p = codes.map(window.parseGS1).find(function (x) { return x.ok; });
            if (p) { fill(p); $("#uMsg", d).textContent = "바코드에서 읽었어요. 값을 확인해 주세요."; }
            else $("#uMsg", d).textContent = "UDI 바코드를 찾지 못했어요. 글자를 붙여 넣거나 직접 입력해 주세요.";
          }).catch(function () { $("#uMsg", d).textContent = "이 브라우저는 바코드 읽기를 지원하지 않아요 (안드로이드 크롬 지원). 직접 입력해 주세요."; });
        };
        $("#uSave", d).onclick = function () {
          var it = o.items[$("#uItem", d).value];
          it.udi = $("#uG", d).value.trim(); it.lot = $("#uL", d).value.trim(); it.mfg = $("#uM", d).value; it.exp = $("#uE", d).value;
          if (!it.lot || !it.exp) { $("#uMsg", d).textContent = "LOT와 만료일은 꼭 넣어 주세요."; return; }
          o.steps.udi = { at: nowIso() };
          addJob("udi", "UDI 제품등록 (" + ((gnap(o.gnap) || {}).name || "간납사") + ")", hosp(o.hid).name + " " + o.orderNo, it.name + " / UDI " + it.udi + " / LOT " + it.lot + " / 제조 " + it.mfg + " / 만료 " + it.exp);
          save(); d.close(); route(); toast("UDI를 저장하고 제품등록을 요청했어요.");
        };
      });
  }
  function stmtOrderDlg(o) {
    var g = gnap(o.gnap) || {};
    dlg('<h2>간납사 명세서</h2><p>' + h(g.name || "간납사") + "에서 만든 명세서를 받아 보관하고 인쇄해요.</p>" +
      '<div class="row"><button class="bt-peri" id="sReq">PDF 받기 요청</button>' + (g.url ? '<a class="btn bt-line" href="' + h(g.url) + '" target="_blank" rel="noopener">사이트 열기</a>' : "") + "</div>" +
      '<label class="drop" style="margin-top:10px"><input type="file" id="sFile" accept="application/pdf,image/*" hidden><b>받은 PDF 올리기</b> (직접 받은 경우)</label>' +
      (o.stmtFile ? '<div class="row" style="margin-top:10px"><button class="bt-green" id="sOpen">PDF 열기 · 인쇄</button><span class="note">' + h(o.stmtFile.name) + "</span></div>" : ""),
      function (d) {
        $("#sReq", d).onclick = function () { o.steps.stmt = { at: nowIso() }; addJob("gnap_stmt", "간납사 명세서 PDF 받기", hosp(o.hid).name + " " + o.orderNo, g.name || ""); save(); d.close(); route(); toast("명세서 받기를 요청했어요."); };
        $("#sFile", d).onchange = function (e) {
          var f = e.target.files[0]; if (!f) return; var k = uid("f");
          idb.put(k, f).then(function () { o.stmtFile = { key: k, name: f.name }; o.steps.stmt = o.steps.stmt || { at: nowIso() }; save(); d.close(); route(); toast("명세서를 보관했어요."); });
        };
        var op = $("#sOpen", d); if (op) op.onclick = function () { idb.get(o.stmtFile.key).then(function (b) { if (b) window.open(URL.createObjectURL(b), "_blank"); }); };
      });
  }
  function addOrderDlg(sites) {
    var hs = sites.reduce(function (a, x) { return a.concat(x.hs); }, []);
    dlg('<h2>발주·사용분 직접 추가</h2><div class="grid2"><label class="f">병원<select id="aoH">' + hs.map(function (x) { return '<option value="' + x.id + '">' + h(x.name) + "</option>"; }).join("") + '</select></label>' +
      '<label class="f">구분<select id="aoK"><option>발주</option><option>사용분</option></select></label><label class="f">주문번호<input id="aoN"></label><label class="f">일자<input id="aoD" type="date" value="' + ymd() + '"></label></div>' +
      '<label class="f" style="margin-top:8px">품목 (한 줄에 하나: 품명 / 코드 / 수량)<textarea id="aoI" placeholder="FLYTE HOOD / 0408-800-100 / 2"></textarea></label><div class="row" style="margin-top:10px"><button class="bt-green" id="aoOk">추가</button></div>',
      function (d) {
        $("#aoOk", d).onclick = function () {
          var items = $("#aoI", d).value.split("\n").map(function (l) { var p = l.split("/").map(function (s) { return s.trim(); }); return p[0] ? { name: p[0], code: p[1] || "", qty: Number(p[2]) || 1 } : null; }).filter(Boolean);
          if (!items.length) { toast("품목을 한 줄 이상 넣어 주세요."); return; }
          var hid = $("#aoH", d).value;
          S.orders.unshift({ id: uid("o"), hid: hid, gnap: hosp(hid).gnap, orderNo: $("#aoN", d).value || "직접입력", date: $("#aoD", d).value, kind: $("#aoK", d).value, items: items, steps: {} });
          save(); d.close(); route();
        };
      });
  }

  // ---------- 견적 ----------
  var qTab = "search", qDraft = null;
  function parseCSV(text) {
    var delim = (text.split("\n")[0].match(/\t/g) || []).length > (text.split("\n")[0].match(/,/g) || []).length ? "\t" : ",";
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function importRows(text, kind, file) {
    var rows = parseCSV(text); if (rows.length < 2) return 0;
    var hi = rows.findIndex(function (r) { return r.some(function (c) { return /품목|품명/.test(c); }); }); if (hi < 0) hi = 0;
    var hd = rows[hi].map(function (c) { return c.trim(); });
    function col(re) { return hd.findIndex(function (c) { return re.test(c); }); }
    var ci = { date: col(/일자|날짜|작성일/), h: col(/거래처|병원|공급받는자/), code: col(/품목코드|코드|REF/i), name: col(/품목명|품명/), qty: col(/수량/), price: col(/단가/), amt: col(/공급가|금액/) };
    var n = 0;
    rows.slice(hi + 1).forEach(function (r) {
      var name = ci.name >= 0 ? r[ci.name] : ""; if (!name || /합계|소계/.test(name)) return;
      var num = function (i) { return i >= 0 ? Number(String(r[i] || "").replace(/[^\d.-]/g, "")) || 0 : 0; };
      var date = ci.date >= 0 ? String(r[ci.date]).slice(0, 10).replace(/[/.]/g, "-") : "";
      var hn = ci.h >= 0 ? r[ci.h].trim() : "";
      var qty = num(ci.qty), price = num(ci.price), amt = num(ci.amt);
      S.records.push({ id: uid("r"), kind: kind, date: date, hname: hn, hid: findHid(hn), code: ci.code >= 0 ? r[ci.code].trim() : "", name: name.trim(), qty: qty, price: price || (qty ? amt / qty : 0), amount: amt || price * qty, src: file });
      n++;
    });
    save(); return n;
  }
  function vQuote() {
    var tabs = [["search", "자료 검색"], ["make", "견적서 만들기"], ["saved", "저장된 견적 " + S.quotes.length]];
    var body = qTab === "make" ? quoteMake() : qTab === "saved" ? quoteSaved() : quoteSearch();
    mount(header("세금계산서 · 거래명세서 모아보기 · SUMEX 견적서") +
      '<div class="card"><div class="monthbar">' + tabs.map(function (t) { return '<button class="pill' + (qTab === t[0] ? " on" : "") + '" data-qt="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div></div>" + body.html,
      function (r) { $$("[data-qt]", r).forEach(function (b) { b.onclick = function () { qTab = b.dataset.qt; route(); }; }); body.bind(r); });
  }
  var qSearch = "", qGroup = "item";
  function quoteSearch() {
    var kw = qSearch.trim().toLowerCase();
    var list = S.records.filter(function (x) { return !kw || [x.name, x.code, x.hname, hosp(x.hid).name].join(" ").toLowerCase().indexOf(kw) >= 0; });
    var groups = {};
    list.forEach(function (x) { var k = qGroup === "item" ? (x.code || x.name) : (x.hid ? hosp(x.hid).name : x.hname || "(병원 미확인)"); (groups[k] = groups[k] || []).push(x); });
    var keys = Object.keys(groups).sort();
    return {
      html: '<div class="card"><h2>자료 가져오기</h2><p class="note">이카운트 판매현황, 거래명세서, 세금계산서 목록을 엑셀에서 CSV로 저장해 올리면 품목·병원별로 찾을 수 있어요. 원본 PDF도 같이 보관해요.</p>' +
        '<div class="row"><select id="rk" aria-label="자료 종류"><option>거래명세서</option><option>세금계산서</option><option>이카운트 판매</option></select><label class="btn bt-green">CSV 올리기<input type="file" id="rcsv" accept=".csv,.txt,text/csv" hidden></label><label class="btn bt-line">PDF·사진 보관<input type="file" id="rfile" accept="application/pdf,image/*" hidden></label></div></div>' +
        '<div class="card"><div class="row"><input id="qs" class="grow" placeholder="품목명, 코드, 병원 검색" value="' + h(qSearch) + '" aria-label="검색"><button class="pill' + (qGroup === "item" ? " on" : "") + '" data-g="item">품목별</button><button class="pill' + (qGroup === "hosp" ? " on" : "") + '" data-g="hosp">병원별</button></div>' +
        '<p class="note">' + list.length + "건 · " + keys.length + "그룹</p>" +
        (keys.length ? keys.slice(0, 60).map(function (k) {
          var rs = groups[k].sort(function (a, b) { return a.date < b.date ? 1 : -1; });
          return "<h3>" + h(k) + ' <span class="note">' + rs.length + '건</span></h3><div class="tbl"><table><thead><tr><th>일자</th><th>종류</th><th>' + (qGroup === "item" ? "병원" : "품목") + '</th><th class="n">수량</th><th class="n">단가</th><th></th></tr></thead><tbody>' +
            rs.slice(0, 30).map(function (x) { return "<tr><td>" + h(x.date) + "</td><td>" + h(x.kind) + "</td><td>" + h(qGroup === "item" ? (x.hid ? hosp(x.hid).name : x.hname) : x.name) + '</td><td class="n">' + (x.qty || "") + '</td><td class="n">' + (x.price ? won(x.price) : "") + "</td><td>" + (x.fileKey ? '<button class="bt-line" style="padding:5px 9px" data-dl="' + x.id + '">받기</button>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div>";
        }).join("") : '<p class="note">아직 자료가 없어요. 위에서 CSV나 PDF를 올려 주세요.</p>') + "</div>",
      bind: function (r) {
        $("#qs", r).onchange = function () { qSearch = this.value; route(); };
        $$("[data-g]", r).forEach(function (b) { b.onclick = function () { qGroup = b.dataset.g; route(); }; });
        $("#rcsv", r).onchange = function (e) {
          var f = e.target.files[0]; if (!f) return;
          f.arrayBuffer().then(function (buf) {
            var t = new TextDecoder("utf-8").decode(buf); if (t.indexOf("\uFFFD") >= 0) { try { t = new TextDecoder("euc-kr").decode(buf); } catch (x) { /* utf-8 유지 */ } }
            var n = importRows(t, $("#rk", r).value, f.name); toast(n + "줄을 가져왔어요."); route();
          });
        };
        $("#rfile", r).onchange = function (e) {
          var f = e.target.files[0]; if (!f) return;
          var hn = prompt("어느 병원 자료인가요?", "") || "", k = uid("f");
          idb.put(k, f).then(function () { S.records.push({ id: uid("r"), kind: $("#rk", r).value, date: ymd(), hname: hn, hid: findHid(hn), code: "", name: "(첨부) " + f.name, qty: 0, price: 0, fileKey: k, fileName: f.name }); save(); route(); toast("보관했어요."); });
        };
        $$("[data-dl]", r).forEach(function (b) {
          b.onclick = function () {
            var x = S.records.find(function (y) { return y.id === b.dataset.dl; });
            idb.get(x.fileKey).then(function (blob) { if (!blob) return; var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = x.fileName; a.click(); });
          };
        });
      },
    };
  }
  function newQuote() { return { id: uid("q"), hid: "", date: ymd(), valid: 30, memo: "", items: [{ name: "", code: "", price: 0, qty: 1 }], picks: [] }; }
  function compareFor(q) {
    var out = [];
    q.items.forEach(function (it) {
      var key = (it.code || "").trim().toLowerCase(), nm = (it.name || "").trim().toLowerCase();
      if (!key && !nm) return;
      S.records.filter(function (x) {
        if (x.hid && x.hid === q.hid) return false;
        return key ? (x.code || "").toLowerCase() === key : nm.length > 2 && (x.name || "").toLowerCase().indexOf(nm) >= 0;
      }).forEach(function (x) { out.push({ q: it, r: x }); });
    });
    return out.sort(function (a, b) { return a.r.date < b.r.date ? 1 : -1; });
  }
  function quoteMake() {
    var q = qDraft = qDraft || newQuote();
    var total = q.items.reduce(function (a, it) { return a + (Number(it.price) || 0) * (Number(it.qty) || 0); }, 0);
    var cmp = compareFor(q);
    return {
      html: '<div class="card"><div class="dl"><h2>SUMEX 견적서</h2><div class="row"><button class="bt-soft" id="qNew">새로</button><button class="bt-line" id="qLoad">이 병원 지난 실적 불러오기</button></div></div><div class="grid2" style="margin-top:8px">' +
        '<label class="f">병원<select id="qH"><option value="">고르기</option>' + S.hospitals.map(function (x) { return '<option value="' + x.id + '"' + (x.id === q.hid ? " selected" : "") + ">" + h(x.name) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f">견적일<input id="qD" type="date" value="' + h(q.date) + '"></label><label class="f">유효기간(일)<input id="qV" type="number" value="' + h(q.valid) + '"></label></div>' +
        '<div class="tbl"><table><thead><tr><th>품명</th><th>코드</th><th class="n">단가</th><th class="n">수량</th><th class="n">금액</th><th></th></tr></thead><tbody>' +
        q.items.map(function (it, i) { return '<tr><td><input data-qi="' + i + '" data-k="name" value="' + h(it.name) + '" aria-label="품명"></td><td><input data-qi="' + i + '" data-k="code" value="' + h(it.code) + '" aria-label="코드"></td><td class="n" style="width:110px"><input type="number" data-qi="' + i + '" data-k="price" value="' + h(it.price) + '" aria-label="단가"></td><td class="n" style="width:70px"><input type="number" data-qi="' + i + '" data-k="qty" value="' + h(it.qty) + '" aria-label="수량"></td><td class="n">' + won((Number(it.price) || 0) * (Number(it.qty) || 0)) + '</td><td><button class="bt-soft" style="padding:6px 9px" data-qdel="' + i + '" aria-label="줄 삭제">×</button></td></tr>'; }).join("") +
        '</tbody><tfoot><tr><td colspan="4">공급가 합계 / 부가세 / 합계</td><td class="n" colspan="2">' + won(total) + " / " + won(total * 0.1) + " / <b>" + won(total * 1.1) + "</b></td></tr></tfoot></table></div>" +
        '<div class="row" style="margin-top:8px"><button class="bt-soft" id="qAdd">+ 품목 줄</button></div><label class="f" style="margin-top:8px">비고<textarea id="qM">' + h(q.memo) + "</textarea></label>" +
        '<div class="row" style="margin-top:10px"><button class="bt-green" id="qSave">저장</button><button class="bt-peri" id="qPrint">견적서 PDF</button><button class="bt-line" id="qPrint2">타병원 실적표 PDF</button></div></div>' +
        '<div class="card"><h2>제출할 수 있는 타병원 실적</h2><p class="note">견적 품목과 코드(없으면 품명)가 같은 다른 병원 거래명세서·세금계산서·판매 자료예요. 체크한 것만 실적표에 들어가요.</p>' +
        (cmp.length ? '<div class="tbl"><table><thead><tr><th></th><th>품목</th><th>병원</th><th>일자</th><th>종류</th><th class="n">단가</th><th class="n">견적 단가 대비</th></tr></thead><tbody>' +
          cmp.slice(0, 80).map(function (c) {
            var diff = c.q.price && c.r.price ? Math.round((c.q.price - c.r.price) / c.r.price * 100) : null;
            return '<tr><td><input type="checkbox" data-pick="' + c.r.id + '"' + (q.picks.indexOf(c.r.id) >= 0 ? " checked" : "") + ' aria-label="실적표에 넣기" style="width:auto"></td><td>' + h(c.r.name) + "</td><td>" + h(c.r.hid ? hosp(c.r.hid).name : c.r.hname) + "</td><td>" + h(c.r.date) + "</td><td>" + h(c.r.kind) + '</td><td class="n">' + won(c.r.price) + '</td><td class="n">' + (diff == null ? "" : (diff > 0 ? "+" : "") + diff + "%") + "</td></tr>";
          }).join("") + "</tbody></table></div>" : '<p class="note">맞는 실적이 없어요. 「자료 검색」에서 거래명세서·세금계산서를 먼저 올려 주세요.</p>') + "</div>",
      bind: function (r) {
        function sync() { q.hid = $("#qH", r).value; q.date = $("#qD", r).value; q.valid = Number($("#qV", r).value) || 30; q.memo = $("#qM", r).value; }
        ["qH", "qD", "qV", "qM"].forEach(function (f) { $("#" + f, r).onchange = function () { sync(); if (f === "qH") route(); }; });
        $$("[data-qi]", r).forEach(function (inp) { inp.onchange = function () { var it = q.items[inp.dataset.qi]; it[inp.dataset.k] = inp.type === "number" ? Number(inp.value) : inp.value; route(); }; });
        $$("[data-qdel]", r).forEach(function (b) { b.onclick = function () { q.items.splice(Number(b.dataset.qdel), 1); if (!q.items.length) q.items.push({ name: "", code: "", price: 0, qty: 1 }); route(); }; });
        $$("[data-pick]", r).forEach(function (c) { c.onchange = function () { var i = q.picks.indexOf(c.dataset.pick); if (c.checked && i < 0) q.picks.push(c.dataset.pick); if (!c.checked && i >= 0) q.picks.splice(i, 1); }; });
        $("#qAdd", r).onclick = function () { q.items.push({ name: "", code: "", price: 0, qty: 1 }); route(); };
        $("#qNew", r).onclick = function () { qDraft = newQuote(); route(); };
        $("#qLoad", r).onclick = function () {
          sync(); if (!q.hid) { toast("병원을 먼저 골라 주세요."); return; }
          var seen = {}, rs = S.records.filter(function (x) { return x.hid === q.hid && x.name && !x.fileKey; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; })
            .filter(function (x) { var k = x.code || x.name; if (seen[k]) return false; seen[k] = 1; return true; });
          if (!rs.length) { toast("이 병원 실적 자료가 없어요."); return; }
          q.items = rs.slice(0, 30).map(function (x) { return { name: x.name, code: x.code, price: x.price, qty: 1 }; }); route(); toast(rs.length + "개 품목을 최근 단가로 불러왔어요.");
        };
        $("#qSave", r).onclick = function () {
          sync(); if (!q.hid) { toast("병원을 골라 주세요."); return; }
          var i = S.quotes.findIndex(function (x) { return x.id === q.id; }); var copy = JSON.parse(JSON.stringify(q));
          if (i >= 0) S.quotes[i] = copy; else S.quotes.unshift(copy); save(); toast("견적을 저장했어요.");
        };
        $("#qPrint", r).onclick = function () { sync(); printQuote(q); };
        $("#qPrint2", r).onclick = function () {
          sync(); var rs = S.records.filter(function (x) { return q.picks.indexOf(x.id) >= 0; });
          if (!rs.length) { toast("실적표에 넣을 줄을 체크해 주세요."); return; }
          printDoc('<div class="doc"><h1 style="letter-spacing:2px">납 품 실 적</h1><p>' + h(D.company.name) + " · 작성일 " + ymd() + '</p><table><thead><tr><th>No</th><th>납품처</th><th>일자</th><th>품명</th><th>코드</th><th class="n">수량</th><th class="n">단가</th></tr></thead><tbody>' +
            rs.map(function (x, i) { return "<tr><td>" + (i + 1) + "</td><td>" + h(x.hid ? hosp(x.hid).name : x.hname) + "</td><td>" + h(x.date) + "</td><td>" + h(x.name) + "</td><td>" + h(x.code) + '</td><td class="n">' + (x.qty || "") + '</td><td class="n">' + won(x.price) + "</td></tr>"; }).join("") + "</tbody></table></div>");
        };
      },
    };
  }
  function printQuote(q) {
    var hx = hosp(q.hid), total = 0;
    var rows = q.items.filter(function (it) { return it.name; }).map(function (it, i) { var a = (Number(it.price) || 0) * (Number(it.qty) || 0); total += a; return "<tr><td>" + (i + 1) + "</td><td>" + h(it.name) + "</td><td>" + h(it.code) + '</td><td class="n">' + h(it.qty) + '</td><td class="n">' + won(it.price) + '</td><td class="n">' + won(a) + "</td></tr>"; }).join("");
    printDoc('<div class="doc"><h1>견 적 서</h1><div class="meta"><div><b>수신</b><br>' + h(hx.name) + " 귀중<br>견적일 " + h(q.date) + "<br>유효기간 견적일로부터 " + h(q.valid) + "일</div><div><b>공급자</b><br>" + h(D.company.name) + "<br>사업자등록번호 " + h(D.company.bizNo) + "<br>대표 " + h(D.company.ceo) + " · " + h(D.company.email) + "</div></div>" +
      '<table><thead><tr><th>No</th><th>품명</th><th>코드</th><th class="n">수량</th><th class="n">단가</th><th class="n">공급가액</th></tr></thead><tbody>' + rows + '</tbody><tfoot><tr><td colspan="5">공급가액 합계</td><td class="n">' + won(total) + '</td></tr><tr><td colspan="5">부가세</td><td class="n">' + won(total * 0.1) + '</td></tr><tr><td colspan="5"><b>합계</b></td><td class="n"><b>' + won(total * 1.1) + "</b></td></tr></tfoot></table>" + (q.memo ? "<p>비고: " + h(q.memo) + "</p>" : "") + "</div>");
  }
  function quoteSaved() {
    return {
      html: '<div class="card"><h2>저장된 견적</h2>' + (S.quotes.length ? '<div class="list">' + S.quotes.map(function (q) {
        var t = q.items.reduce(function (a, it) { return a + (Number(it.price) || 0) * (Number(it.qty) || 0); }, 0);
        return '<div class="item"><div class="grow"><b>' + h(hosp(q.hid).name) + '</b><div class="note">' + h(q.date) + " · " + q.items.length + "품목 · 공급가 " + won(t) + '</div></div><button class="bt-line" data-open="' + q.id + '">열기</button><button class="bt-soft" data-qd="' + q.id + '">삭제</button></div>';
      }).join("") + "</div>" : '<p class="note">아직 저장한 견적이 없어요.</p>') + "</div>",
      bind: function (r) {
        $$("[data-open]", r).forEach(function (b) { b.onclick = function () { qDraft = JSON.parse(JSON.stringify(S.quotes.find(function (q) { return q.id === b.dataset.open; }))); qTab = "make"; route(); }; });
        $$("[data-qd]", r).forEach(function (b) { b.onclick = function () { if (!confirm("견적을 지울까요?")) return; S.quotes = S.quotes.filter(function (q) { return q.id !== b.dataset.qd; }); save(); route(); }; });
      },
    };
  }

  // ---------- 마감 ----------
  var cMonth = "";
  function nextMonth(m) { var y = Number(m.slice(0, 4)), mo = Number(m.slice(5)) + 1; if (mo > 12) { mo = 1; y++; } return y + "-" + pad(mo); }
  function deliveredRows(m) {
    var out = [];
    S.usages.forEach(function (u) { if (u.steps.done && monthOf(u.useDate) === m) mergeItems(u.items).forEach(function (it) { out.push({ hid: u.hid, date: u.useDate, code: it.ref, name: it.name, qty: Number(it.qty) || 0, at: u.steps.done.at, src: "사용분" }); }); });
    S.orders.forEach(function (o) { if (!o.demo && o.steps.done && monthOf(o.date) === m) o.items.forEach(function (it) { out.push({ hid: o.hid, date: o.date, code: it.code, name: it.name, qty: Number(it.qty) || 0, at: o.steps.done.at, src: o.kind }); }); });
    return out;
  }
  function closeData(m) {
    var ec = S.records.filter(function (x) { return x.kind === "이카운트 판매" && monthOf(x.date) === m; });
    var dv = deliveredRows(m), map = {};
    function key(hid, hname, code, name) { return (hid || norm(hname)) + "|" + String(code || name || "").trim().toLowerCase(); }
    ec.forEach(function (x) { var k = key(x.hid, x.hname, x.code, x.name); var e = map[k] = map[k] || { hid: x.hid, hname: x.hname, code: x.code, name: x.name, eq: 0, ea: 0, ed: [], dq: 0, dd: [] }; e.eq += x.qty; e.ea += x.amount; e.ed.push(x.date); });
    dv.forEach(function (x) { var k = key(x.hid, "", x.code, x.name); var e = map[k] = map[k] || { hid: x.hid, code: x.code, name: x.name, eq: 0, ea: 0, ed: [], dq: 0, dd: [] }; e.dq += x.qty; e.dd.push(when(x.at)); });
    var cmp = Object.keys(map).map(function (k) { var e = map[k]; e.key = k; e.status = e.eq === e.dq ? "일치" : !e.dq ? "주문만 있음 (미납품)" : !e.eq ? "납품만 있음 (이카운트 없음)" : "수량 다름"; return e; });
    var pend = [];
    S.usages.forEach(function (u) { if (!u.steps.done && monthOf(u.useDate) === m) pend.push({ key: "u:" + u.id, hid: u.hid, what: md(u.useDate) + " 사용분 " + mergeItems(u.items).map(function (i) { return i.name + "×" + i.qty; }).join(", ") }); });
    S.orders.forEach(function (o) { if (!o.demo && !o.steps.done && monthOf(o.date) === m) pend.push({ key: "o:" + o.id, hid: o.hid, what: o.orderNo + " " + o.items.map(function (i) { return i.name + "×" + i.qty; }).join(", ") }); });
    cmp.filter(function (e) { return e.status === "주문만 있음 (미납품)" || e.status === "수량 다름"; }).forEach(function (e) { pend.push({ key: "e:" + e.key, hid: e.hid, hname: e.hname, what: "이카운트 판매 " + e.name + " " + e.eq + "개 / 납품 " + e.dq + "개" }); });
    return { ec: ec, dv: dv, cmp: cmp, pend: pend };
  }
  function vClose() {
    var months = [], d = new Date(); d.setDate(1);
    for (var i = 0; i < 6; i++) { months.push(ymd(d).slice(0, 7)); d.setMonth(d.getMonth() - 1); }
    if (!cMonth) cMonth = new Date().getDate() <= 10 ? months[1] : months[0];
    var m = cMonth, c = S.closings[m] = S.closings[m] || { reasons: {} }, cd = closeData(m);
    var carryIn = (S.carry[m] || []);
    var useH = S.hospitals.filter(function (x) { return x.group === "사용분" && x.owner === me().id; });
    var mism = cd.cmp.filter(function (e) { return e.status !== "일치"; }).length;
    mount(header("월 마감 · 이카운트 대조 · 이월 리스트") +
      '<div class="card"><div class="dl"><h2>월별 마감</h2><span class="badge ' + (c.reportAt ? "b-done" : "b-wait") + '">' + (c.reportAt ? "보고 요청 " + h(when(c.reportAt)) : "마감 전") + '</span></div><div class="monthbar" style="margin-top:10px">' +
      months.map(function (x) { return '<button class="pill' + (x === m ? " on" : "") + '" data-cm="' + x + '">' + Number(x.slice(5)) + "월</button>"; }).join("") + "</div>" +
      '<div class="sum"><div class="tile"><b>' + cd.ec.length + '</b>이카운트 판매 줄</div><div class="tile g"><b>' + cd.dv.length + '</b>납품완료 줄</div><div class="tile ' + (mism ? "r" : "g") + '"><b>' + mism + '</b>불일치</div><div class="tile y"><b>' + cd.pend.length + "</b>미납품·이월 후보</div></div></div>" +
      (carryIn.length ? '<div class="card" style="border-color:#f3c3c0"><h2>지난달 이월 · 이번 달 반드시 납품</h2><div class="list">' + carryIn.map(function (x, i) { return '<div class="item"><span class="badge b-warn">' + h(x.reason) + '</span><div class="grow"><b>' + h(x.hname) + '</b><div class="note">' + h(x.what) + (x.memo ? " · " + h(x.memo) : "") + '</div></div><label class="note"><input type="checkbox" data-clr="' + i + '"' + (x.cleared ? " checked" : "") + ' style="width:auto"> 납품함</label></div>'; }).join("") + "</div></div>" : "") +
      '<div class="card"><h2>1) 사용분 병원 마감 주문서</h2><div class="tbl"><table><thead><tr><th>병원</th><th class="n">사용분</th><th class="n">납품완료</th><th class="n">미완료</th></tr></thead><tbody>' +
      useH.map(function (x) { var us = S.usages.filter(function (u) { return u.hid === x.id && monthOf(u.useDate) === m; }); var dn = us.filter(function (u) { return u.steps.done; }).length; return "<tr><td>" + h(x.name) + '</td><td class="n">' + us.length + '</td><td class="n">' + dn + '</td><td class="n">' + (us.length - dn) + "</td></tr>"; }).join("") +
      '</tbody></table></div><div class="row" style="margin-top:10px"><button class="bt-green" id="cOrd"' + (c.closeOrderAt ? " disabled" : "") + ">" + (c.closeOrderAt ? "요청됨 " + h(when(c.closeOrderAt)) : "이카운트 마감 주문서 작성 요청") + '</button><span class="note">마감 주문서는 ' + Number(m.slice(5)) + "월 말일 날짜로 들어가요.</span></div></div>" +
      '<div class="card"><div class="dl"><h2>2) 이카운트 판매 ↔ 납품완료 대조</h2><label class="btn bt-line">이카운트 판매현황 CSV<input type="file" id="cCsv" accept=".csv,.txt" hidden></label></div><p class="note">판매 병원 전체를 금액·품목·날짜로 맞춰 봐요. 이카운트 판매 조회는 오픈 API에 없어서, 정식 버전에서는 데스크톱 AI가 판매현황을 내려받아 넣어요.</p>' +
      (cd.cmp.length ? '<div class="tbl"><table><thead><tr><th>병원</th><th>품목</th><th class="n">이카운트 수량·금액</th><th>이카운트 일자</th><th class="n">납품 수량</th><th>납품완료</th><th>상태</th></tr></thead><tbody>' +
        cd.cmp.map(function (e) { return "<tr><td>" + h(e.hid ? hosp(e.hid).name : e.hname) + "</td><td>" + h(e.name) + (e.code ? '<div class="note">' + h(e.code) + "</div>" : "") + '</td><td class="n">' + e.eq + " · " + won(e.ea) + "</td><td>" + h(e.ed.join(", ")) + '</td><td class="n">' + e.dq + '</td><td class="note">' + h(e.dd.join(", ")) + '</td><td><span class="badge ' + (e.status === "일치" ? "b-done" : "b-warn") + '">' + h(e.status) + "</span></td></tr>"; }).join("") + "</tbody></table></div>" : '<p class="note">' + Number(m.slice(5)) + "월 이카운트 판매 자료나 납품완료 기록이 아직 없어요.</p>") + "</div>" +
      '<div class="card"><h2>3) 마감 제외 사유 → 이월 리스트</h2><p class="note">주문은 있는데 납품하지 않은 건은 사유를 고르면 ' + Number(nextMonth(m).slice(5)) + "월 이월 리스트로 넘어가요.</p>" +
      (cd.pend.length ? '<div class="tbl"><table><thead><tr><th>병원</th><th>내용</th><th>사유</th><th>메모</th></tr></thead><tbody>' + cd.pend.map(function (p) {
        var rr = c.reasons[p.key] || {};
        return "<tr><td>" + h(p.hid ? hosp(p.hid).name : p.hname) + "</td><td>" + h(p.what) + '</td><td><select data-rs="' + h(p.key) + '" aria-label="사유"><option value="">고르기</option>' + D.carryReasons.map(function (x) { return "<option" + (rr.reason === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select></td><td><input data-rm="' + h(p.key) + '" value="' + h(rr.memo || "") + '" aria-label="메모"></td></tr>';
      }).join("") + '</tbody></table></div><div class="row" style="margin-top:10px"><button class="bt-peri" id="cCarry">이월 리스트 만들기</button><span class="note">' + ((S.carry[nextMonth(m)] || []).length ? Number(nextMonth(m).slice(5)) + "월 이월 " + S.carry[nextMonth(m)].length + "건 만들어짐" : "") + "</span></div>" : '<p class="note">미납품 건이 없어요.</p>') + "</div>" +
      '<div class="card"><h2>4) 방혜진 대리 마감 검토 보고서</h2><p class="note">대조 결과, 불일치, 이월 리스트를 한 장으로 묶어 보내요. 보내기 전에 미리보기로 확인해요.</p><div class="row"><button class="bt-line" id="cPrev">미리보기·인쇄</button><button class="bt-green" id="cSend">보고서 보내기 요청</button></div></div>',
      function (r) {
        $$("[data-cm]", r).forEach(function (b) { b.onclick = function () { cMonth = b.dataset.cm; route(); }; });
        $$("[data-clr]", r).forEach(function (b) { b.onchange = function () { carryIn[b.dataset.clr].cleared = b.checked; save(); }; });
        $("#cOrd", r).onclick = function () {
          var lines = useH.map(function (x) { var us = S.usages.filter(function (u) { return u.hid === x.id && monthOf(u.useDate) === m && u.steps.done; }); return us.length ? x.name + ": " + us.length + "건 (" + us.map(function (u) { return md(u.useDate); }).join(", ") + ")" : ""; }).filter(Boolean);
          if (!lines.length) { toast(Number(m.slice(5)) + "월 납품완료 사용분이 없어요."); return; }
          confirmJob("이카운트 마감 주문서 작성", Number(m.slice(5)) + "월 마감 (말일자)\n" + lines.join("\n"), function () { c.closeOrderAt = nowIso(); addJob("close_order", "이카운트 마감 주문서", m, lines.join("\n")); });
        };
        $("#cCsv", r).onchange = function (e) {
          var f = e.target.files[0]; if (!f) return;
          f.arrayBuffer().then(function (buf) { var t = new TextDecoder("utf-8").decode(buf); if (t.indexOf("\uFFFD") >= 0) { try { t = new TextDecoder("euc-kr").decode(buf); } catch (x) { /* keep */ } } toast(importRows(t, "이카운트 판매", f.name) + "줄을 가져왔어요."); route(); });
        };
        $$("[data-rs]", r).forEach(function (s) { s.onchange = function () { (c.reasons[s.dataset.rs] = c.reasons[s.dataset.rs] || {}).reason = s.value; save(); }; });
        $$("[data-rm]", r).forEach(function (s) { s.onchange = function () { (c.reasons[s.dataset.rm] = c.reasons[s.dataset.rm] || {}).memo = s.value; save(); }; });
        var cc = $("#cCarry", r); if (cc) cc.onclick = function () {
          var miss = cd.pend.filter(function (p) { return !(c.reasons[p.key] || {}).reason; });
          if (miss.length) { toast("사유를 안 고른 건이 " + miss.length + "개 있어요."); return; }
          S.carry[nextMonth(m)] = cd.pend.map(function (p) { var rr = c.reasons[p.key]; return { key: p.key, hname: p.hid ? hosp(p.hid).name : p.hname, what: p.what, reason: rr.reason, memo: rr.memo || "", from: m }; });
          save(); route(); toast(Number(nextMonth(m).slice(5)) + "월 이월 리스트를 만들었어요.");
        };
        function report() {
          var carry = S.carry[nextMonth(m)] || [];
          return Number(m.slice(5)) + "월 마감 검토 보고 (" + me().name + ")\n- 이카운트 판매 " + cd.ec.length + "줄, 납품완료 " + cd.dv.length + "줄, 불일치 " + mism + "건\n" +
            cd.cmp.filter(function (e) { return e.status !== "일치"; }).map(function (e) { return "  · " + (e.hid ? hosp(e.hid).name : e.hname) + " " + e.name + ": 이카운트 " + e.eq + " / 납품 " + e.dq + " (" + e.status + ")"; }).join("\n") +
            "\n- 이월 " + carry.length + "건\n" + carry.map(function (x) { return "  · " + x.hname + " " + x.what + " → " + x.reason + (x.memo ? " (" + x.memo + ")" : ""); }).join("\n");
        }
        $("#cPrev", r).onclick = function () { printDoc('<div class="doc"><h1 style="letter-spacing:2px">마감 검토 보고서</h1><pre style="white-space:pre-wrap;font:inherit">' + h(report()) + "</pre></div>"); };
        $("#cSend", r).onclick = function () { var t = report(); confirmJob("방혜진 대리에게 마감 검토 보고서 보내기", t, function () { c.reportAt = nowIso(); addJob("report", "마감 검토 보고서 → 방혜진 대리", m, t); }); };
      });
  }

  // ---------- 거래처 ----------
  var cFilter = "전체";
  function vClients() {
    var groups = ["전체", "사용분", "판매", "대학병원"];
    var list = S.hospitals.filter(function (x) { return cFilter === "전체" || x.group === cFilter; });
    mount(header("거래처 정보 · 명세서 방식 · 간납사") +
      '<div class="card"><div class="dl"><h2>거래처 ' + S.hospitals.length + '곳</h2><button class="bt-green" id="hAdd">+ 거래처</button></div><div class="monthbar" style="margin-top:10px">' + groups.map(function (g) { return '<button class="pill' + (g === cFilter ? " on" : "") + '" data-cf="' + g + '">' + g + "</button>"; }).join("") + "</div>" +
      '<div class="tbl"><table><thead><tr><th>병원</th><th>구분</th><th>거래명세서</th><th>간납사</th><th>표시</th><th>담당</th><th></th></tr></thead><tbody>' +
      list.map(function (x) { var st = D.staff.find(function (s) { return s.id === x.owner; }); return "<tr><td><b>" + h(x.name) + "</b>" + (x.note ? '<div class="note">' + h(x.note) + "</div>" : "") + "</td><td>" + groupTag(x.group) + "</td><td>" + h(D.stmtLabel[x.stmt] || "") + "</td><td>" + h((gnap(x.gnap) || {}).name || "-") + "</td><td>" + (x.fax ? '<span class="tag t-fax">팩스</span>' : "") + (x.udi ? '<span class="tag t-uni">UDI</span>' : "") + "</td><td>" + h(st ? st.name : "미정") + '</td><td><button class="bt-line" style="padding:5px 9px" data-he="' + x.id + '">수정</button></td></tr>'; }).join("") +
      "</tbody></table></div></div>",
      function (r) {
        $$("[data-cf]", r).forEach(function (b) { b.onclick = function () { cFilter = b.dataset.cf; route(); }; });
        $("#hAdd", r).onclick = function () { editHosp(null); };
        $$("[data-he]", r).forEach(function (b) { b.onclick = function () { editHosp(hosp(b.dataset.he)); }; });
      });
  }
  function editHosp(x) {
    var isNew = !x; x = x || { id: uid("h"), name: "", group: "판매", stmt: "ours", gnap: null, fax: false, udi: false, owner: me().id };
    dlg("<h2>" + (isNew ? "거래처 추가" : "거래처 수정") + '</h2><div class="grid2"><label class="f">병원명<input id="eN" value="' + h(x.name) + '"></label>' +
      '<label class="f">구분<select id="eG">' + ["사용분", "판매", "대학병원", "기타"].map(function (g) { return "<option" + (x.group === g ? " selected" : "") + ">" + g + "</option>"; }).join("") + "</select></label>" +
      '<label class="f">거래명세서<select id="eS">' + Object.keys(D.stmtLabel).map(function (k) { return '<option value="' + k + '"' + (x.stmt === k ? " selected" : "") + ">" + D.stmtLabel[k] + "</option>"; }).join("") + "</select></label>" +
      '<label class="f">간납사<select id="eK"><option value="">없음</option>' + D.gnaps.map(function (g) { return '<option value="' + g.id + '"' + (x.gnap === g.id ? " selected" : "") + ">" + h(g.name) + "</option>"; }).join("") + "</select></label>" +
      '<label class="f">담당<select id="eO"><option value="">미정</option>' + D.staff.map(function (s) { return '<option value="' + s.id + '"' + (x.owner === s.id ? " selected" : "") + ">" + h(s.name) + "</option>"; }).join("") + "</select></label></div>" +
      '<div class="row" style="margin-top:10px"><label><input type="checkbox" id="eF"' + (x.fax ? " checked" : "") + ' style="width:auto"> 사용분 팩스 전송</label><label><input type="checkbox" id="eU"' + (x.udi ? " checked" : "") + ' style="width:auto"> UDI 등록 필요</label></div>' +
      '<label class="f" style="margin-top:8px">메모<input id="eM" value="' + h(x.note || "") + '"></label><div class="row" style="margin-top:12px"><button class="bt-green" id="eOk">저장</button></div>',
      function (d) {
        $("#eOk", d).onclick = function () {
          x.name = $("#eN", d).value.trim(); if (!x.name) { toast("병원명을 넣어 주세요."); return; }
          x.group = $("#eG", d).value; x.stmt = $("#eS", d).value; x.gnap = $("#eK", d).value || null; x.owner = $("#eO", d).value; x.fax = $("#eF", d).checked; x.udi = $("#eU", d).checked; x.note = $("#eM", d).value;
          if (isNew) S.hospitals.push(x); save(); d.close(); route();
        };
      });
  }

  // ---------- 설문 ----------
  function surveyRow(i) {
    return '<div class="card" style="background:#fbfcfa" data-sr="' + i + '"><div class="dl"><b>거래처 ' + (i + 1) + '</b><button type="button" class="bt-soft" style="padding:5px 9px" data-srdel="' + i + '">빼기</button></div><div class="grid2" style="margin-top:6px">' +
      '<label class="f">병원명<input name="h" required></label>' +
      '<label class="f">거래 형태<select name="g"><option>사용분 (쓰고 나서 채움)</option><option>판매 (발주 받고 납품)</option><option>대학병원 (간납사 경유)</option><option>기타</option></select></label>' +
      '<label class="f">주문·사용분을 받는 곳<select name="ch"><option>간납사 사이트</option><option>네이버웍스</option><option>카카오톡·문자</option><option>전화</option><option>메일</option><option>팩스</option><option>기타</option></select></label>' +
      '<label class="f">간납사·사이트 이름<input name="site" placeholder="예: 스마트엠케어, 이지메디컴, 없음"></label>' +
      '<label class="f">거래명세서<select name="st">' + Object.keys(D.stmtLabel).map(function (k) { return "<option>" + D.stmtLabel[k] + "</option>"; }).join("") + "<option>잘 모르겠음</option></select></label>" +
      '<label class="f">한 달 건수 (대략)<input name="n" type="number" min="0"></label></div>' +
      '<div class="row" style="margin-top:8px"><label><input type="checkbox" name="fax" style="width:auto"> 팩스로 보내야 함</label><label><input type="checkbox" name="udi" style="width:auto"> UDI·LOT·유효기간 등록 필요</label><label><input type="checkbox" name="mail" style="width:auto"> 병원 양식이 메일로 옴</label></div>' +
      '<label class="f" style="margin-top:8px">메모 (특이사항, 담당자 연락 방식 등)<input name="memo"></label></div>';
  }
  function vSurvey() {
    var auto = ["사용분 사진 판독(OCR)", "이카운트 주문서 입력", "출고요청 글 작성", "거래명세서 PDF", "팩스 전송", "간납사 사이트 매일 확인", "UDI·LOT 등록", "견적서 작성", "타병원 실적 찾기", "월 마감 대조", "이월 관리", "재고 확인"];
    mount(header("직원 거래처·업무 방식 설문 (배포 전 미리보기)") +
      '<form id="sv"><div class="card"><h2>수멕스 업무 웹앱 설문</h2><p class="note">각자 맡은 거래처와 일하는 방식을 알려 주세요. 앱에 거래처를 넣고 자동화할 순서를 정하는 데 써요. 아이디·비밀번호는 적지 마세요.</p>' +
      '<div class="grid2"><label class="f">이름<input name="name" required></label><label class="f">부서·직무<input name="dept" placeholder="예: 영업 1팀"></label><label class="f">회사 메일<input name="email" type="email" placeholder="@sumex.co.kr"></label></div></div>' +
      '<div id="svRows"></div><div class="row" style="margin-bottom:12px"><button type="button" class="bt-soft" id="svAdd">+ 거래처 더 적기</button></div>' +
      '<div class="card"><h3 style="margin-top:0">자동화하고 싶은 일 (여러 개)</h3><div class="row">' + auto.map(function (a) { return '<label class="tag" style="padding:6px 10px;font-size:13px"><input type="checkbox" name="auto" value="' + a + '" style="width:auto"> ' + a + "</label>"; }).join("") + "</div>" +
      '<label class="f" style="margin-top:10px">시간이 가장 많이 드는 일<textarea name="pain"></textarea></label>' +
      '<div class="grid2" style="margin-top:8px"><label class="f">주로 쓰는 기기<select name="dev"><option>PC와 휴대폰 둘 다</option><option>주로 PC</option><option>주로 휴대폰 (안드로이드)</option><option>주로 휴대폰 (아이폰)</option></select></label>' +
      '<label class="f">베타 테스트 참여<select name="beta"><option>참여할게요</option><option>정식 출시 후 쓸게요</option></select></label></div>' +
      '<label class="f" style="margin-top:8px">더 하고 싶은 말<textarea name="etc"></textarea></label>' +
      '<div class="row" style="margin-top:12px"><button class="bt-green" type="submit">제출</button><button class="bt-line" type="button" id="svJson">파일로 받기</button><span class="note" id="svMsg" role="status"></span></div>' +
      '<p class="note">제출하면 응답이 ces@sumex.co.kr 메일로 가요. 아직 직원들에게 배포하지 않은 미리보기예요.</p></div></form>',
      function (r) {
        var n = 0, box = $("#svRows", r);
        function add() { box.insertAdjacentHTML("beforeend", surveyRow(n++)); bindDel(); }
        function bindDel() { $$("[data-srdel]", box).forEach(function (b) { b.onclick = function () { if ($$("[data-sr]", box).length > 1) b.closest("[data-sr]").remove(); }; }); }
        add(); add();
        $("#svAdd", r).onclick = add;
        function collect() {
          var f = $("#sv", r);
          return {
            name: f.name.value, dept: f.dept.value, email: f.email.value, device: f.dev.value, beta: f.beta.value, pain: f.pain.value, etc: f.etc.value,
            automate: $$("[name=auto]:checked", f).map(function (c) { return c.value; }),
            clients: $$("[data-sr]", f).map(function (c) { return { hospital: $("[name=h]", c).value, type: $("[name=g]", c).value, channel: $("[name=ch]", c).value, site: $("[name=site]", c).value, statement: $("[name=st]", c).value, monthly: $("[name=n]", c).value, fax: $("[name=fax]", c).checked, udi: $("[name=udi]", c).checked, mailForm: $("[name=mail]", c).checked, memo: $("[name=memo]", c).value }; }).filter(function (x) { return x.hospital; }),
          };
        }
        $("#svJson", r).onclick = function () { var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(collect(), null, 2)], { type: "application/json" })); a.download = "수멕스설문_" + ($("#sv", r).name.value || "응답") + ".json"; a.click(); };
        $("#sv", r).onsubmit = function (e) {
          e.preventDefault(); var data = collect();
          if (!data.clients.length) { $("#svMsg", r).textContent = "거래처를 하나 이상 적어 주세요."; return; }
          var lines = data.clients.map(function (c, i) { return (i + 1) + ". " + c.hospital + " | " + c.type + " | " + c.channel + " | " + c.site + " | " + c.statement + " | 월 " + (c.monthly || "?") + "건" + (c.fax ? " | 팩스" : "") + (c.udi ? " | UDI" : "") + (c.mailForm ? " | 메일양식" : "") + (c.memo ? " | " + c.memo : ""); }).join("\n");
          $("#svMsg", r).textContent = "보내는 중...";
          fetch("https://formsubmit.co/ajax/ces@sumex.co.kr", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ _subject: "[수멕스 업무 웹앱 설문] " + data.name, _template: "table", 이름: data.name, 부서: data.dept, 메일: data.email, 기기: data.device, 베타: data.beta, 자동화희망: data.automate.join(", "), 시간많이드는일: data.pain, 거래처: lines, 기타: data.etc, 원본JSON: JSON.stringify(data) }) })
            .then(function (x) { return x.json(); }).then(function () { $("#svMsg", r).textContent = "제출했어요. 고마워요!"; })
            .catch(function () { $("#svMsg", r).textContent = "전송에 실패했어요. 「파일로 받기」로 저장해 전달해 주세요."; });
        };
      });
  }

  // ---------- 작업함 ----------
  function vJobs() {
    mount(header("작업함 · 데스크톱 AI가 가져갈 요청") +
      '<div class="card"><div class="dl"><h2>요청 ' + S.jobs.length + '건</h2><div class="row"><button class="bt-line" id="jExp">내보내기</button><button class="bt-soft" id="jClr">완료·취소 지우기</button></div></div>' +
      '<div class="banner info">정식 버전에서는 이 목록이 서버(Supabase)에 저장되고, 데스크톱 Aside가 몇 분마다 가져가 이카운트 입력·출고요청·팩스·메일을 처리한 뒤 결과를 여기에 적어요. 사내 메시지·메일은 지금 규칙대로 보내기 전 최은성 확인을 거쳐요.</div>' +
      (S.jobs.length ? '<div class="list">' + S.jobs.map(function (j) {
        return '<div class="item" style="align-items:flex-start"><span class="badge ' + (j.status === "완료" ? "b-done" : j.status === "취소" ? "b-gray" : "b-wait") + '">' + h(j.status) + '</span><div class="grow"><b>' + h(j.label) + '</b><div class="note">' + h(j.ref) + " · " + h(when(j.at)) + " · " + h(j.by) + '</div><details><summary class="note">내용</summary><pre style="white-space:pre-wrap;font:inherit;font-size:13px">' + h(j.detail) + "</pre></details></div>" +
          (j.status === "대기" ? '<div class="row"><button class="bt-soft" style="padding:5px 9px" data-js="완료" data-j="' + j.id + '">완료</button><button class="bt-soft" style="padding:5px 9px" data-js="취소" data-j="' + j.id + '">취소</button></div>' : "") + "</div>";
      }).join("") + "</div>" : '<p class="note">요청이 없어요.</p>') + "</div>",
      function (r) {
        $$("[data-j]", r).forEach(function (b) { b.onclick = function () { var j = S.jobs.find(function (x) { return x.id === b.dataset.j; }); j.status = b.dataset.js; j.doneAt = nowIso(); save(); route(); }; });
        $("#jClr", r).onclick = function () { S.jobs = S.jobs.filter(function (j) { return j.status === "대기"; }); save(); route(); };
        $("#jExp", r).onclick = function () { var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S.jobs, null, 2)], { type: "application/json" })); a.download = "sumex-works-jobs-" + ymd() + ".json"; a.click(); };
      });
  }

  // ---------- 시작 ----------
  window.addEventListener("hashchange", route);
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(function () {});
  gate().then(function () { seed(); route(); });
  window.__sw = { S: S, mergeItems: mergeItems, parseCSV: parseCSV, closeData: closeData, mask: mask };
})();
