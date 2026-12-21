/**
 * qr.js — Minimal QR Code generator (manual, no dependency)
 * Supports: Byte mode, ECC Level M, versions 1-10 (enough for LAN URLs).
 * API: SimpleQR.draw(canvas, text, { size, margin, dark, light })
 */
(function (global) {
  'use strict';

  // GF(256) math for Reed-Solomon (primitive polynomial 0x11d)
  var EXP = new Array(512);
  var LOG = new Array(256);
  (function initGF() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 0x11d;
    }
    for (var i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (!a || !b) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function polyMul(p, q) {
    var out = new Array(p.length + q.length - 1).fill(0);
    for (var i = 0; i < p.length; i++) {
      for (var j = 0; j < q.length; j++) out[i + j] ^= gfMul(p[i], q[j]);
    }
    return out;
  }

  function rsGenPoly(nsym) {
    var g = [1];
    for (var i = 0; i < nsym; i++) g = polyMul(g, [1, EXP[i]]);
    return g;
  }

  function rsEncode(data, nsym) {
    var gen = rsGenPoly(nsym);
    var res = data.slice().concat(new Array(nsym).fill(0));
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
      }
    }
    return res.slice(data.length);
  }

  // Version table (1-10, ECC M)
  // tc: total codewords, ec: ecc codewords per block, groups: [n1,k1,n2,k2]
  var VT = {
    1:  { ec: 10, g: [1,16,0,0] },
    2:  { ec: 16, g: [1,28,0,0] },
    3:  { ec: 18, g: [1,44,0,0] },
    4:  { ec: 20, g: [2,32,0,0] },
    5:  { ec: 24, g: [2,43,0,0] },
    6:  { ec: 24, g: [4,27,0,0] },
    7:  { ec: 18, g: [4,31,0,0] },
    8:  { ec: 22, g: [2,38,2,39] },
    9:  { ec: 22, g: [3,36,2,37] },
    10: { ec: 26, g: [4,43,1,44] }
  };

  var ALIGN = {
    1: [], 2: [6,18], 3: [6,22], 4: [6,26], 5: [6,30],
    6: [6,34], 7: [6,22,38], 8: [6,24,42], 9: [6,26,46], 10: [6,28,50]
  };

  // Format info for ECC M (mask 0-7), BCH(15,5) XOR 0x5412
  var FORMAT_BITS = [0x5412,0x5125,0x5E7C,0x5B4B,0x45F9,0x40CE,0x4F97,0x4AA0];
  // Version info bits for 7-10
  var VERSION_BITS = { 7:0x07C94, 8:0x085BC, 9:0x09A99, 10:0x0A4D3 };

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    var out = [], i = 0, s = String(str);
    for (; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 128) out.push(c);
      else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63));
      else if (c >= 0xD800 && c <= 0xDBFF) {
        var c2 = s.charCodeAt(++i);
        var cp = ((c - 0xD800) << 10) + (c2 - 0xDC00) + 0x10000;
        out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63));
      } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    }
    return out;
  }

  function dataCap(ver) {
    var g = VT[ver].g;
    return g[0] * g[1] + g[2] * g[3];
  }

  function pickVersion(bytes) {
    for (var v = 1; v <= 10; v++) {
      var countBits = v <= 9 ? 8 : 16;
      var need = 4 + countBits + bytes.length * 8;
      if (need <= dataCap(v) * 8) return v;
    }
    throw new Error('Teks terlalu panjang untuk QR.');
  }

  function encodeData(bytes, ver) {
    var cap = dataCap(ver);
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); }
    var countBits = ver <= 9 ? 8 : 16;
    push(4, 4); // byte mode
    push(bytes.length, countBits);
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);
    var total = cap * 8;
    var term = Math.min(4, total - bits.length);
    push(0, term);
    while (bits.length % 8) bits.push(0);
    var pad = [0xEC, 0x11], pi = 0;
    while (bits.length < total) { push(pad[pi++ % 2], 8); }
    var out = [];
    for (var i = 0; i < total; i += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] || 0);
      out.push(b);
    }
    return out;
  }

  function makeCodewords(data, ver) {
    var info = VT[ver], g = info.g, blocks = [], off = 0;
    function add(n, k) {
      for (var i = 0; i < n; i++) {
        var d = data.slice(off, off + k); off += k;
        blocks.push({ d: d, e: rsEncode(d, info.ec) });
      }
    }
    add(g[0], g[1]); add(g[2], g[3]);

    var res = [], maxD = 0, i, b;
    for (i = 0; i < blocks.length; i++) if (blocks[i].d.length > maxD) maxD = blocks[i].d.length;
    for (i = 0; i < maxD; i++) for (b = 0; b < blocks.length; b++) if (i < blocks[b].d.length) res.push(blocks[b].d[i]);
    for (i = 0; i < info.ec; i++) for (b = 0; b < blocks.length; b++) res.push(blocks[b].e[i]);
    return res;
  }
  function makeMatrix(size) {
    var a = [];
    for (var r = 0; r < size; r++) {
      a[r] = [];
      for (var c = 0; c < size; c++) a[r][c] = -1; // -1 = empty
    }
    return a;
  }

  function setFunc(m, r, c, v) {
    if (r < 0 || c < 0 || r >= m.length || c >= m.length) return;
    m[r][c] = v ? 1 : 0;
    m._f[r][c] = 1;
  }

  function put(m, r, c, v) {
    if (r < 0 || c < 0 || r >= m.length || c >= m.length) return;
    m[r][c] = v ? 1 : 0;
  }

  function isFunc(m, r, c) { return m._f[r][c] === 1; }

  function placeFinder(m, row, col) {
    for (var r = -1; r <= 7; r++) {
      for (var c = -1; c <= 7; c++) {
        var rr = row + r, cc = col + c;
        if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
        if (r >= 0 && r <= 6 && c >= 0 && c <= 6) {
          var dark = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          setFunc(m, rr, cc, dark ? 1 : 0);
        } else {
          // separator
          setFunc(m, rr, cc, 0);
        }
      }
    }
  }

  function placeAlign(m, ver) {
    var pos = ALIGN[ver];
    if (!pos.length) return;
    var size = m.length;
    for (var i = 0; i < pos.length; i++) {
      for (var j = 0; j < pos.length; j++) {
        var r = pos[i], c = pos[j];
        // skip overlap with finders
        if (r <= 8 && c <= 8) continue;
        if (r <= 8 && c >= size - 8) continue;
        if (r >= size - 8 && c <= 8) continue;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var v = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)) ? 1 : 0;
            setFunc(m, r + dr, c + dc, v);
          }
        }
      }
    }
  }

  function placeTiming(m) {
    var size = m.length;
    for (var i = 8; i < size - 8; i++) {
      var v = (i % 2 === 0) ? 1 : 0;
      if (!isFunc(m, 6, i)) setFunc(m, 6, i, v);
      if (!isFunc(m, i, 6)) setFunc(m, i, 6, v);
    }
  }

  function reserveFormatArea(m) {
    var size = m.length;
    // format info around top-left finder
    for (var i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!isFunc(m, 8, i)) { m._f[8][i] = 1; m[8][i] = 0; }
        if (!isFunc(m, i, 8)) { m._f[i][8] = 1; m[i][8] = 0; }
      }
    }
    // format info top-right and bottom-left
    for (var i = 0; i < 8; i++) {
      if (!isFunc(m, 8, size - 1 - i)) { m._f[8][size - 1 - i] = 1; m[8][size - 1 - i] = 0; }
      if (!isFunc(m, size - 1 - i, 8)) { m._f[size - 1 - i][8] = 1; m[size - 1 - i][8] = 0; }
    }
    // dark module (always dark, reserved)
    m._f[size - 8][8] = 1;
    m[size - 8][8] = 1;
  }

  function reserveVersionArea(m, ver) {
    if (ver < 7) return;
    var size = m.length;
    for (var i = 0; i < 6; i++) {
      for (var j = 0; j < 3; j++) {
        setFunc(m, i, size - 11 + j, 0);
        setFunc(m, size - 11 + j, i, 0);
      }
    }
  }

  function placeData(m, codewords) {
    var size = m.length;
    var bits = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) bits.push((codewords[i] >> b) & 1);
    }
    var bi = 0, dir = -1, col = size - 1;
    while (col > 0) {
      if (col === 6) col--;
      for (var step = 0; step < size; step++) {
        var row = dir === -1 ? (size - 1 - step) : step;
        for (var k = 0; k < 2; k++) {
          var c = col - k;
          if (c < 0 || isFunc(m, row, c)) continue;
          m[row][c] = (bi < bits.length ? bits[bi] : 0) ? 1 : 0;
          bi++;
        }
      }
      col -= 2;
      dir = -dir;
    }
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return ((r + c) % 2) === 0;
      case 1: return (r % 2) === 0;
      case 2: return (c % 3) === 0;
      case 3: return ((r + c) % 3) === 0;
      case 4: return ((Math.floor(r / 2) + Math.floor(c / 3)) % 2) === 0;
      case 5: return (((r * c) % 2) + ((r * c) % 3)) === 0;
      case 6: return ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0;
      case 7: return ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0;
    }
    return false;
  }

  function applyMask(m, mask) {
    var size = m.length;
    for (var r = 0; r < size; r++) {
      for (var c = 0; c < size; c++) {
        if (isFunc(m, r, c)) continue;
        if (maskFn(mask, r, c)) m[r][c] ^= 1;
      }
    }
  }
  function placeFormat(m, mask) {
    var bits = FORMAT_BITS[mask];
    var size = m.length;
    // Format bits are placed MSB (bit 14) to LSB (bit 0).
    var posA = [
      [0,8],[1,8],[2,8],[3,8],[4,8],[5,8],[7,8],[8,8],[8,7],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0]
    ];
    for (var i = 0; i < 15; i++) {
      var bit = (bits >> (14 - i)) & 1;
      var p = posA[i];
      m[p[0]][p[1]] = bit;
    }
    // Second copy: same bit order (MSB->LSB)
    // bits 14..7 go down column 8 (bottom to up): rows size-1 .. size-7
    // bits 6..0 go left along row 8 (right to left): cols size-8 .. size-1? actually standard:
    // positions: (8,size-1)..(8,size-8) then (size-7,8)..(size-1,8)
    var posB = [];
    for (var c = size - 1; c >= size - 8; c--) posB.push([8, c]); // 8 positions
    for (var r = size - 7; r <= size - 1; r++) posB.push([r, 8]); // 7 positions
    for (var i = 0; i < 15; i++) {
      var bit = (bits >> (14 - i)) & 1;
      var p = posB[i];
      m[p[0]][p[1]] = bit;
    }
  }

  function placeVersion(m, ver) {
    if (ver < 7) return;
    var bits = VERSION_BITS[ver];
    var size = m.length;
    for (var i = 0; i < 18; i++) {
      var bit = (bits >> i) & 1;
      var a = Math.floor(i / 3);
      var b = i % 3;
      m[a][size - 11 + b] = bit;
      m[size - 11 + b][a] = bit;
    }
  }

  function penaltyScore(m) {
    var size = m.length, score = 0, r, c, run, prev;
    // rule 1 rows
    for (r = 0; r < size; r++) {
      run = 1; prev = m[r][0];
      for (c = 1; c < size; c++) {
        if (m[r][c] === prev) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else { run = 1; prev = m[r][c]; }
      }
    }
    // cols
    for (c = 0; c < size; c++) {
      run = 1; prev = m[0][c];
      for (r = 1; r < size; r++) {
        if (m[r][c] === prev) { run++; if (run === 5) score += 3; else if (run > 5) score++; }
        else { run = 1; prev = m[r][c]; }
      }
    }
    // rule 2
    for (r = 0; r < size - 1; r++) {
      for (c = 0; c < size - 1; c++) {
        var v = m[r][c];
        if (v === m[r][c+1] && v === m[r+1][c] && v === m[r+1][c+1]) score += 3;
      }
    }
    // rule 3
    function hasPat(row, col, dr, dc) {
      var p1 = [1,0,1,1,1,0,1,0,0,0,0];
      var p2 = [0,0,0,0,1,0,1,1,1,0,1];
      var ok1 = true, ok2 = true;
      for (var k = 0; k < 11; k++) {
        var rr = row + dr * k, cc = col + dc * k;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) return false;
        var v = m[rr][cc] ? 1 : 0;
        if (v !== p1[k]) ok1 = false;
        if (v !== p2[k]) ok2 = false;
      }
      return ok1 || ok2;
    }
    for (r = 0; r < size; r++) for (c = 0; c <= size - 11; c++) if (hasPat(r, c, 0, 1)) score += 40;
    for (c = 0; c < size; c++) for (r = 0; r <= size - 11; r++) if (hasPat(r, c, 1, 0)) score += 40;
    // rule 4
    var dark = 0;
    for (r = 0; r < size; r++) for (c = 0; c < size; c++) if (m[r][c]) dark++;
    var pct = (dark * 100) / (size * size);
    var k1 = Math.abs(Math.floor(pct / 5) * 5 - 50) / 5;
    var k2 = Math.abs(Math.ceil(pct / 5) * 5 - 50) / 5;
    score += Math.min(k1, k2) * 10;
    return score;
  }

  function build(ver, codewords, mask) {
    var size = ver * 4 + 17;
    var m = makeMatrix(size);
    m._f = makeMatrix(size); // function/reserved map
    // clear reserved map
    for (var r = 0; r < size; r++) for (var c = 0; c < size; c++) m._f[r][c] = 0;

    placeFinder(m, 0, 0);
    placeFinder(m, 0, size - 7);
    placeFinder(m, size - 7, 0);
    placeAlign(m, ver);
    placeTiming(m);
    reserveFormatArea(m);
    reserveVersionArea(m, ver);
    placeData(m, codewords);
    applyMask(m, mask);
    placeFormat(m, mask);
    placeVersion(m, ver);
    return m;
  }

  function generate(text) {
    var bytes = utf8Bytes(String(text || ''));
    var ver = pickVersion(bytes);
    var data = encodeData(bytes, ver);
    var cw = makeCodewords(data, ver);

    var best = null, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      // build on fresh copy each time
      var m = build(ver, cw, mask);
      var sc = penaltyScore(m);
      if (sc < bestScore) { bestScore = sc; best = m; }
    }
    best._ver = ver;
    return best;
  }

  function draw(canvas, text, opts) {
    opts = opts || {};
    var margin = (opts.margin == null) ? 4 : opts.margin;
    var dark = opts.dark || '#121212';
    var light = opts.light || '#f4f1e8';
    var target = opts.size || 220;

    var m;
    try { m = generate(text); }
    catch (e) {
      var c2 = canvas.getContext('2d');
      canvas.width = target; canvas.height = target;
      c2.fillStyle = light; c2.fillRect(0,0,target,target);
      c2.fillStyle = '#a00'; c2.font = '12px monospace';
      c2.fillText('QR error', 8, 20);
      return null;
    }

    var n = m.length;
    var total = n + margin * 2;
    var cell = Math.max(2, Math.floor(target / total));
    var px = total * cell;

    canvas.width = px; canvas.height = px;
    canvas.style.width = px + 'px';
    canvas.style.height = px + 'px';

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = dark;
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (m[r][c] === 1) {
          ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
        }
      }
    }
    return { version: m._ver, modules: n, px: px };
  }

  global.SimpleQR = { draw: draw, generate: generate };
})(typeof window !== 'undefined' ? window : this);
