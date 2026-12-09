// GS1 UDI 문자열 해석 (예: "(01)08801234567890(17)271231(10)LOT123(11)250101(21)SN9")
// 괄호형, FNC1(GS, \x1d) 구분형, 괄호 없는 연속형을 모두 받는다.
(function (root) {
  var FIXED = { "01": 14, "11": 6, "17": 6 };
  var VAR = { "10": 20, "21": 20 };
  var GS = String.fromCharCode(29);

  function yymmdd(s) {
    if (!/^\d{6}$/.test(s)) return "";
    var y = 2000 + Number(s.slice(0, 2)), m = s.slice(2, 4), d = s.slice(4, 6);
    if (d === "00") d = String(new Date(y, Number(m), 0).getDate()); // 일자 00 = 그 달 말일
    return y + "-" + m + "-" + (d.length < 2 ? "0" + d : d);
  }

  function parseGS1(raw) {
    var out = { gtin: "", lot: "", mfg: "", exp: "", serial: "", ok: false };
    if (!raw) return out;
    var s = String(raw).trim().replace(/^\]d2|^\]C1|^\]Q3/, "");
    if (s.indexOf("(") >= 0) {
      var re = /\((\d{2})\)([^(]*)/g, m;
      while ((m = re.exec(s))) put(out, m[1], m[2].replace(new RegExp(GS, "g"), "").trim());
    } else {
      var i = 0;
      while (i < s.length) {
        if (s[i] === GS) { i++; continue; }
        var ai = s.substr(i, 2); i += 2;
        if (FIXED[ai]) { put(out, ai, s.substr(i, FIXED[ai])); i += FIXED[ai]; }
        else if (VAR[ai]) {
          var end = s.indexOf(GS, i); if (end < 0) end = s.length;
          // 구분자 없이 이어 붙인 경우: 다음 AI(11/17/21)가 고정 길이로 맞아떨어지면 거기서 끊는다
          if (end === s.length) { var cut = findNextAI(s, i, VAR[ai]); if (cut > 0) end = cut; }
          put(out, ai, s.slice(i, end)); i = end;
        } else break;
      }
    }
    out.ok = !!(out.gtin || out.lot);
    return out;
  }

  function findNextAI(s, from, max) {
    for (var k = from + 1; k <= Math.min(s.length - 8, from + max); k++) {
      var ai = s.substr(k, 2);
      if ((ai === "11" || ai === "17") && /^\d{6}$/.test(s.substr(k + 2, 6)) && (k + 8 === s.length || /^(10|21|11|17)/.test(s.substr(k + 8, 2)))) return k;
    }
    return -1;
  }

  function put(o, ai, v) {
    if (ai === "01") o.gtin = v;
    else if (ai === "10") o.lot = v;
    else if (ai === "11") o.mfg = yymmdd(v);
    else if (ai === "17") o.exp = yymmdd(v);
    else if (ai === "21") o.serial = v;
  }

  root.parseGS1 = parseGS1;
  if (typeof module !== "undefined") module.exports = { parseGS1: parseGS1 };
})(typeof window !== "undefined" ? window : globalThis);
