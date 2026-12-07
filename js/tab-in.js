/**
 * QC System - Tab 4: XƯỞNG IN TAMPON – Kiểm tra hàng ngày (Giai đoạn 1 – Cơ bản)
 * Phiếu đang dùng: P4 QC đi kiểm (khung giờ cố định), OQC kiểm hàng xuất, Đổi mã hàng BM-IN-01 (in-doi-ma.js). P1 Pha mực, P3 Mẫu đầu, P5 Dừng máy đã bỏ 18/11/2026; P2 Cấp mực đã bỏ 02/12/2026.
 *
 * Dữ liệu Firebase: qc_in_store_v1/{YYYY-MM-DD}/{NGAY|DEM}/
 *   p1: (đã bỏ 18/11/2026 – xưởng dùng mực khách hàng pha sẵn, không pha mực; dữ liệu cũ vẫn giữ trên Firebase)
 *   p2: (đã bỏ 02/12/2026 – không còn theo dõi phiếu cấp mực riêng trên phần mềm; dữ liệu cũ vẫn giữ trên Firebase)
 *   p3: (đã bỏ 18/11/2026 – kiểm hàng đầu tiên làm ở phiếu Đổi mã hàng BM-IN-01; dữ liệu cũ vẫn giữ)
 *   p4: { rounds: { "08:00": { rows: {id: {...}} } } }      Phiếu QC đi kiểm – khung giờ cố định (IN_ROUNDS, đổi 19/11/2026)
 *   p5: (đã bỏ 18/11/2026 – không dùng phiếu dừng máy trên phần mềm; dữ liệu cũ vẫn giữ trên Firebase)
 *   oqc: { header: {nguoiKiem}, rows: {id: {gio, maHang, slKiem, slNg, nguoiKiem, ghiChu}} }   OQC kiểm hàng xuất (thêm 02/12/2026)
 * Mỗi ô nhập được ghi riêng theo đường dẫn (field-level) để nhiều người nhập cùng lúc không đè nhau.
 */

// ===================== TRẠNG THÁI =====================
let inData = {};              // dữ liệu ca đang xem
let inSub = 'tong';           // tab con đang mở
let inP4Round = null;         // vòng kiểm P4 đang mở
let inListenerPath = null;
let inPendingRender = false;
let inStarted = false;
let inP4Truoc = null, inP4TruocPath = null;   // P4 của ca liền trước (để so mã hàng vòng đầu ca)
let inAutoCaTimer = null;     // hẹn giờ tự kiểm tra đổi ca theo đồng hồ thực, để không bị kẹt ca cũ khi mở máy qua ca
let inLastAutoCa = null;      // {date, ca} hệ thống tự gán gần nhất – nếu người dùng tự tay đổi khác đi thì thôi không can thiệp nữa

const IN_RATIO_PVC = 1.2;     // nước = mực × 1,2 (nhựa PVC, nước T-11-3009)
const IN_HAN_PHUT = 240;      // hạn dùng cốc mực: 4 giờ
const IN_CHAM_TOI_DA = 3;     // châm tối đa 3 lần rồi thay mực
const IN_LECH_TOI_DA = 1;     // lệch ≤ 1 g
const IN_ROUNDS = { NGAY: ['08:00', '13:15', '16:00'], DEM: ['20:00', '01:15', '04:00'] };

const IN_P3_PREP = [
    'Phôi có tem OK, sạch',
    'Lau IPA 1 chiều, chờ khô 1 phút, đeo găng',
    'Bản in đúng mã, không xước',
    'Đầu silicone đúng loại, không nứt',
    'Cốc mực có nhãn, còn hạn',
    'Cài máy theo phiếu thông số'
];
const IN_P3_CRIT = ['Đúng vị trí', 'Đúng màu (so mẫu chuẩn)', 'Nét đủ, phủ kín', 'Không nhòe, không lem'];
const IN_P3_LYDO = ['Đầu ca', 'Đổi màu', 'Mực mới', 'Sau sửa máy', 'Sau lỗi'];   // Đổi mã hàng → phiếu BM-IN-01 (in-doi-ma.js), không lập P3
const IN_P4_COLS = [
    ['c1', 'Cốc mực còn hạn, có nhãn'],
    ['c2', 'Không có can nước tại máy'],
    ['c4', 'Nét in tốt (xem 5 sp)'],
    ['c5', 'Thử băng keo 1 sp (đã nguội)']
];
const IN_P5_PHATHIEN = ['Mẫu đầu', 'QC đi kiểm', 'Thợ in báo', 'Kiểm hàng xuất'];
const IN_P5_LOI = [['bangKeo', 'Băng keo bong'], ['saiMau', 'Sai màu'], ['lech', 'Lệch'], ['matNet', 'Mất nét / nhòe']];
const IN_P5_NN = [['muc', 'Mực (sai nước / quá hạn / châm nhiều)'], ['phoi', 'Phôi bẩn'], ['may', 'Máy (áp lực, đầu, bản)'], ['lo', 'Lò (nhiệt)']];

// ===================== TIỆN ÍCH =====================
function inEsc(s) { return (typeof escapeHtml === 'function') ? escapeHtml(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function inId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function inNowHM() { let d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function inToMin(hm) { if (!hm || !/^\d{1,2}:\d{2}/.test(hm)) return null; let [h, m] = hm.split(':').map(Number); return h * 60 + m; }
function inAddMin(hm, add) { let t = inToMin(hm); if (t == null) return ''; t = (t + add) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }
function inDiffMin(from, to) { let a = inToMin(from), b = inToMin(to); if (a == null || b == null) return null; let d = b - a; if (d < 0) d += 1440; return d; }
function inNum(v) { if (v === '' || v == null) return null; let n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; }
function inUser() { let e = (typeof currentUser !== 'undefined' && currentUser && currentUser.email) ? currentUser.email : 'QC'; return e.split('@')[0]; }
function inStamp() { return { by: inUser(), at: inNowHM() }; }
function inDate() { return document.getElementById('inDate')?.value || getTodayISO(); }
function inShift() { return document.getElementById('inShift')?.value || 'NGAY'; }
function inBase() { return `qc_in_store_v1/${inDate()}/${inShift()}`; }
function inDefaultShift() { let t = inToMin(inNowHM()); return (t >= 450 && t < 1170) ? 'NGAY' : 'DEM'; } // 07:30–19:30 = ca ngày
// Ngày + ca đúng theo giờ thực tế hiện tại, theo đúng quy ước ca đêm = tính theo ngày hôm NÓ BẮT ĐẦU
// (ca đêm 19:30 ngày X → 07:30 ngày X+1 vẫn ghi nhận là "ngày X", giống cách inCaTruoc() đang dùng).
function inNgayCaHienTai() {
    let now = new Date(), t = now.getHours() * 60 + now.getMinutes();
    let d = new Date(now);
    if (t < 450) d.setDate(d.getDate() - 1); // trước 07:30 -> vẫn là ca đêm của ngày hôm trước
    let date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { date, ca: (t >= 450 && t < 1170) ? 'NGAY' : 'DEM' };
}
// Mỗi phút kiểm tra: nếu ngày/ca đang chọn vẫn đúng bằng lần hệ thống tự gán gần nhất (tức người dùng
// chưa tự tay đổi khác đi) mà giờ thực tế đã sang ca khác, thì tự chuyển theo – tránh trường hợp mở máy
// để qua ca (vd. để qua đêm) mà QC không để ý đổi ca thủ công, dẫn đến ghi nhầm kết quả vào ca cũ.
function inKiemDoiCaTuDong() {
    if (!inStarted || !isEditMode) return;
    let dEl = document.getElementById('inDate'), sEl = document.getElementById('inShift');
    if (!dEl || !sEl || !inLastAutoCa) return;
    if (dEl.value !== inLastAutoCa.date || sEl.value !== inLastAutoCa.ca) return; // người dùng đã tự đổi -> không can thiệp
    let moi = inNgayCaHienTai();
    if (moi.date === dEl.value && moi.ca === sEl.value) return;
    dEl.value = moi.date; sEl.value = moi.ca;
    inLastAutoCa = moi;
    inListenerPath = null; // ép gắn lại đúng listener Firebase theo ngày/ca mới
    inSubscribe();
    inToast(`🔄 Đã tự chuyển sang ${moi.ca === 'NGAY' ? 'Ca Ngày' : 'Ca Đêm'} (${moi.date}) theo giờ hiện tại.`);
}
function inGet(path) { return path.split('/').reduce((o, k) => (o && o[k] !== undefined) ? o[k] : undefined, inData); }
function inSetLocal(path, value) {
    let keys = path.split('/'), o = inData;
    for (let i = 0; i < keys.length - 1; i++) { if (!o[keys[i]] || typeof o[keys[i]] !== 'object') o[keys[i]] = {}; o = o[keys[i]]; }
    if (value === null || value === undefined || value === '') delete o[keys[keys.length - 1]];
    else o[keys[keys.length - 1]] = value;
}
function inWrite(path, value) {
    if (value === '' || value === false) value = null;
    inSetLocal(path, value);
    if (typeof db !== 'undefined' && db && isConnected) {
        db.ref(`${inBase()}/${path}`).set(value === undefined ? null : value).catch(err => {
            console.error('Lỗi ghi xưởng in:', err);
            inToast('⚠️ Không lưu được lên Firebase: ' + (err && err.message ? err.message : err), true);
        });
    }
}
function inRows(obj) { return Object.entries(obj || {}).filter(([, v]) => v && typeof v === 'object').sort((a, b) => (a[1].t || 0) - (b[1].t || 0)); }
function inToast(msg, bad) {
    let el = document.getElementById('inToast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'in-toast show' + (bad ? ' bad' : '');
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'in-toast'; }, 3500);
}

// ===================== TÍNH TOÁN / QUY TẮC =====================
function inP1Calc(r) {
    let muc = inNum(r.gramMuc), da = inNum(r.gramNuoc);
    let nhua = r.nhua || 'PVC';
    let res = { phai: null, dung: null, han: r.gioPha ? inAddMin(r.gioPha, IN_HAN_PHUT) : '', khongTyLe: nhua !== 'PVC' };
    if (!res.khongTyLe && muc != null) res.phai = Math.round(muc * IN_RATIO_PVC * 10) / 10;
    if (res.phai != null && da != null) res.dung = Math.abs(da - res.phai) <= IN_LECH_TOI_DA;
    return res;
}
function inP3Calc(r) {
    let prepOk = IN_P3_PREP.every((_, i) => (r.a || {})[i] === 'OK');
    let prepNg = IN_P3_PREP.some((_, i) => (r.a || {})[i] === 'NG');
    let crit = IN_P3_CRIT.map((_, c) => {
        let vals = [0, 1, 2, 3, 4].map(s => ((r.b || {})[c] || {})[s]);
        if (vals.some(v => v === 'NG')) return 'NG';
        if (vals.every(v => v === 'OK')) return 'OK';
        return '';
    });
    let bOk = crit.every(v => v === 'OK');
    let bNg = crit.some(v => v === 'NG');
    let status, cls;
    if (r.bangKeo === 'BONG') { status = '🟥 BONG – DỪNG MÁY, giữ cả xe thẻ vàng (CB-05)'; cls = 'ng'; }
    else if (!r.qcKy) { status = bNg ? '🔧 Mẫu chưa đạt – tổ trưởng chỉnh máy, in lại 5 sp' : '⛔ Chưa có QC ký – CHƯA ĐƯỢC CHẠY LOẠT'; cls = bNg ? 'warn' : 'stop'; }
    else if (r.bangKeo !== 'KHONG_BONG') { status = '🟨 THẺ VÀNG – hàng chạy loạt chờ thử băng keo'; cls = 'yellow'; }
    else if (!r.goTheVang) { status = '🟨 Băng keo đạt – chờ QC gỡ thẻ vàng'; cls = 'yellow'; }
    else { status = '✅ Đạt – đã gỡ thẻ vàng, xe hàng đi tiếp (CB-04)'; cls = 'ok'; }
    let viPham = !!(r.gioChayLoat && !r.qcKy);
    return { prepOk, prepNg, crit, bOk, bNg, canSign: prepOk && bOk, status, cls, viPham };
}
function inP4Calc(r) {
    let vals = IN_P4_COLS.map(([k]) => r[k]);
    if (vals.some(v => v === 'NG')) return 'NG';
    if (vals.every(v => v === 'OK')) return 'OK';
    return '';
}
// Tỷ lệ NG (%) của 1 lượt kiểm OQC – null nếu chưa nhập số lượng kiểm tra.
function inOqcCalc(r) {
    let kiem = inNum(r.slKiem), ng = inNum(r.slNg) || 0;
    if (!(kiem > 0)) return null;
    return ng / kiem * 100;
}
function inP5Calc(r) {
    let decided = !!(r.qd && (r.qd.dung || r.qd.tay || r.qd.huy || r.qd.by));
    if (!r.goTheDo) return { status: '🟥 ĐANG DỪNG – thẻ đỏ (chỉ QC gỡ)', cls: 'ng', open: true, decided };
    if (!decided && inNum(r.slGiu) > 0) return { status: '🟢 Đã chạy lại – chờ Phòng CL quyết định hàng giữ (≤ 24h)', cls: 'yellow', open: false, decided };
    return { status: '✅ Đã xử lý xong', cls: 'ok', open: false, decided };
}

function inSummary() {
    let p1 = inRows(inData.p1?.rows), p2 = inRows(inData.p2?.rows), p3 = inRows(inData.p3), p5 = inRows(inData.p5);
    let s = {};
    s.p1Total = p1.length;
    s.p1Sai = p1.filter(([, r]) => inP1Calc(r).dung === false).length;
    s.p1KhongTyLe = p1.filter(([, r]) => inP1Calc(r).khongTyLe).length;
    s.p1Can = inData.p1?.header?.canOk || '';
    s.p1QcCheck = p1.some(([, r]) => r.qc);
    s.p1ThieuNhan = p1.filter(([, r]) => !r.nhan).length;
    s.p2Total = p2.length;
    s.p3Total = p3.length;
    let dm = typeof dmPhieu !== 'undefined' ? Object.values(dmPhieu || {}).filter(p => p && typeof p === 'object') : [];
    s.dmTotal = dm.length; s.dmDat = dm.filter(p => p.kl === 'DAT').length; s.dmCho = s.dmTotal - s.dmDat;
    s.p3ChuaKy = p3.filter(([, r]) => !r.qcKy).length;
    s.p3TheVang = p3.filter(([, r]) => r.qcKy && r.bangKeo !== 'BONG' && !r.goTheVang).map(([, r]) => r.may || '?');
    s.p3Bong = p3.filter(([, r]) => r.bangKeo === 'BONG').length;
    s.p3ViPham = p3.filter(([, r]) => inP3Calc(r).viPham).length;
    let rounds = IN_ROUNDS[inShift()];
    s.p4Done = rounds.filter(rd => inRows(inData.p4?.rounds?.[rd]?.rows).some(([, r]) => inP4Calc(r) !== '')).length;
    s.p4Rounds = rounds.length;
    let ng = [];
    rounds.forEach(rd => inRows(inData.p4?.rounds?.[rd]?.rows).forEach(([, r]) => { if (inP4Calc(r) === 'NG') ng.push({ rd, may: r.may || '?' }); }));
    s.p4Ng = ng;
    s.p4DoiMa = []; s.p4DoiMaOk = 0;
    rounds.forEach(rd => inRows(inData.p4?.rounds?.[rd]?.rows).forEach(([, r]) => {
        let dm = inP4DoiMa(rd, r);
        if (dm && dm.loai === 'vipham') s.p4DoiMa.push({ rd, may: r.may, ma: r.maHang, truoc: dm.truoc.ma, coPhieu: !!dm.phieu });
        if (dm && dm.loai === 'ok') s.p4DoiMaOk++;
    }));
    s.p4CanNuoc = rounds.reduce((n, rd) => n + inRows(inData.p4?.rounds?.[rd]?.rows).filter(([, r]) => r.c2 === 'NG').length, 0);
    s.p5Total = p5.length;
    s.p5Dang = p5.filter(([, r]) => inP5Calc(r).open).map(([, r]) => r.may || '?');
    s.p5ChoQd = p5.filter(([, r]) => !inP5Calc(r).open && !inP5Calc(r).decided && inNum(r.slGiu) > 0).length;
    let oqc = inRows(inData.oqc?.rows);
    s.oqcCount = oqc.length;
    s.oqcSlKiem = oqc.reduce((n, [, r]) => n + (inNum(r.slKiem) || 0), 0);
    s.oqcSlNg = oqc.reduce((n, [, r]) => n + (inNum(r.slNg) || 0), 0);
    s.oqcTyLe = s.oqcSlKiem > 0 ? (s.oqcSlNg / s.oqcSlKiem * 100) : null;
    return s;
}

// ===================== KHỞI ĐỘNG / LẮNG NGHE =====================
function inKhoiDong() {
    let dEl = document.getElementById('inDate'), sEl = document.getElementById('inShift');
    if (!inStarted) {
        let auto = inNgayCaHienTai();
        if (dEl && !dEl.value) dEl.value = auto.date;
        if (sEl) sEl.value = auto.ca;
        inLastAutoCa = { date: dEl ? dEl.value : auto.date, ca: sEl ? sEl.value : auto.ca };
    }
    inStarted = true;
    inSubscribe();
    if (!inAutoCaTimer) inAutoCaTimer = setInterval(inKiemDoiCaTuDong, 60000);
}
function inSubscribe() {
    if (typeof db === 'undefined' || !db || !isEditMode) { renderTabIn(); return; }
    let path = inBase();
    if (inListenerPath === path) { renderTabIn(); return; }
    if (inListenerPath) db.ref(inListenerPath).off();
    inListenerPath = path;
    inData = {};
    inP4Round = null;
    inTaiP4CaTruoc();
    renderTabIn();
    db.ref(path).on('value', snap => {
        if (inListenerPath !== path) return;
        inData = snap.val() || {};
        let ae = document.activeElement, root = document.getElementById('inRoot');
        if (root && ae && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && !/checkbox|radio/.test(ae.type)) { inPendingRender = true; return; }
        renderTabIn();
    });
}
// Ca liền trước: ca ngày → ca đêm hôm trước; ca đêm → ca ngày cùng ngày
function inCaTruoc() {
    if (inShift() === 'DEM') return { d: inDate(), ca: 'NGAY' };
    let x = new Date(inDate() + 'T00:00:00'); x.setDate(x.getDate() - 1);
    return { d: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, ca: 'DEM' };
}
function inTaiP4CaTruoc() {
    let t = inCaTruoc(), path = `qc_in_store_v1/${t.d}/${t.ca}/p4`;
    inP4Truoc = null; inP4TruocPath = path;
    if (typeof db === 'undefined' || !db) return;
    db.ref(path).once('value').then(sn => { if (inP4TruocPath === path) { inP4Truoc = sn.val() || {}; renderTabIn(); } }).catch(() => {});
}
// So mã hàng của 1 máy ở vòng rd với lần kiểm trước gần nhất (trong ca, rồi tới ca liền trước).
// Đổi sang mã mới → tra phiếu Đổi mã hàng BM-IN-01 của máy + mã đó.
function inP4DoiMa(rd, r) {
    if (typeof dmChuanMay !== 'function' || !r || !r.may || !r.maHang) return null;
    let may = dmChuanMay(r.may);
    let tim = (rounds, data, truocVong) => {
        for (let i = rounds.length - 1; i >= 0; i--) {
            if (truocVong && rounds[i] === truocVong) { truocVong = null; continue; }
            if (truocVong) continue;
            let rr = inRows(data?.rounds?.[rounds[i]]?.rows).find(([, x]) => x.maHang && dmChuanMay(x.may) === may);
            if (rr) return { rd: rounds[i], ma: rr[1].maHang };
        }
        return null;
    };
    let rounds = IN_ROUNDS[inShift()], idx = rounds.indexOf(rd);
    let truoc = tim(rounds.slice(0, idx), inData.p4, null);
    let caTruoc = false;
    if (!truoc && inP4Truoc) { truoc = tim(IN_ROUNDS[inCaTruoc().ca], inP4Truoc, null); caTruoc = !!truoc; }
    if (!truoc) return { loai: 'dau', text: 'Chưa có lần kiểm trước để so' };
    if (dmCungMa(truoc.ma, r.maHang)) return { loai: 'giu', truoc, caTruoc };
    let ph = dmTimPhieuDoiMa(r.may, r.maHang);
    if (ph && ph.p.kl === 'DAT') return { loai: 'ok', truoc, caTruoc, phieu: ph };
    return { loai: 'vipham', truoc, caTruoc, phieu: ph };
}
function inP4DoiMaHtml(dm) {
    if (!dm) return '—';
    if (dm.loai === 'dau') return '<span class="small opacity-75">Lần đầu – chưa có vòng trước</span>';
    let tr = `trước: <b>${inEsc(dm.truoc.ma)}</b> (${dm.caTruoc ? 'ca trước ' : ''}${inEsc(dm.truoc.rd)})`;
    if (dm.loai === 'giu') return '<span class="small opacity-75">Giữ mã</span>';
    if (dm.loai === 'ok') return `<span class="in-tag ok">🆕 ĐỔI MÃ ✓</span><div class="small">${tr}</div><div class="small">BM-IN-01 đạt ${inEsc(dm.phieu.p.klLuc || '')}${dm.phieu.d !== inDate() ? ' (hôm trước)' : ''}</div>`;
    return `<span class="in-tag ng">🆕 ĐỔI MÃ – VI PHẠM</span><div class="small">${tr}</div><div class="small text-danger fw-bold">${dm.phieu ? 'Phiếu BM-IN-01 CHƯA ĐẠT mà đã chạy' : 'KHÔNG có phiếu BM-IN-01 cho máy + mã này'}</div>`;
}
function inStop() {
    if (inListenerPath && typeof db !== 'undefined' && db) db.ref(inListenerPath).off();
    inListenerPath = null; inData = {}; inStarted = false;
    if (inAutoCaTimer) { clearInterval(inAutoCaTimer); inAutoCaTimer = null; }
    inLastAutoCa = null;
    if (typeof dmStop === 'function') dmStop();
    let root = document.getElementById('inRoot'); if (root) root.innerHTML = '';
}
function onInDateShiftChange() { inSubscribe(); }

// ===================== RENDER CHÍNH =====================
function renderTabIn() {
    let root = document.getElementById('inRoot');
    if (!root || !isEditMode) return;
    let ae = document.activeElement, focusP = null;
    if (ae && root.contains(ae)) ['data-p', 'data-dmp', 'data-dmf', 'data-dmcxn'].some(a => { let v = ae.getAttribute(a); if (v) focusP = [a, v]; return !!v; });
    let st = (ae && focusP && ae.selectionStart != null) ? ae.selectionStart : null;
    // Giữ nguyên vị trí cuộn trang: vẽ lại (vd. sau khi bấm nút OK/NG) không được làm trang nhảy lên đầu.
    let scrollX = window.scrollX, scrollY = window.scrollY;
    // Bảng rộng (vd. P4 QC đi kiểm) có vùng cuộn ngang riêng (.table-responsive) – vẽ lại cũng không được
    // làm nó nhảy về cột đầu khi đang xem các cột bên phải (vd. đang ở hàng cuối, cột "Thử băng keo").
    let tblScroll = Array.from(root.querySelectorAll('.table-responsive')).map(el => ({ left: el.scrollLeft, top: el.scrollTop }));
    inPendingRender = false;
    if (typeof dmSubscribe === 'function') dmSubscribe();
    let s = inSummary();
    let dmMoN = typeof dmSoPhieuMo === 'function' ? dmSoPhieuMo() : 0, dmCxnN = typeof dmSoCxnMo === 'function' ? dmSoCxnMo() : 0;
    if (['p1', 'p2', 'p3', 'p5'].includes(inSub)) inSub = 'tong'; // P1 Pha mực, P2 Cấp mực, P3 Mẫu đầu, P5 Dừng máy đã bỏ
    let subs = [
        ['tong', '📊 Tổng quan ca'],
        ['p4', `🚶 P4 QC đi kiểm <span class="badge in-cnt">${s.p4Done}/${s.p4Rounds}</span>`],
        ['oqc', `📦 OQC xưởng in <span class="badge in-cnt">${s.oqcCount}</span>`],
        ['dm', `🔁 Đổi mã hàng (BM-IN-01)${dmMoN ? `<span class="badge bg-warning text-dark ms-1">${dmMoN}</span>` : ''}`],
        ['deco', `📚 Danh mục deco${dmCxnN ? `<span class="badge bg-danger ms-1" title="Điểm cần xác nhận chưa xử lý">${dmCxnN}</span>` : ''}`],
        ['qt', '📖 Quy trình']
    ];
    let nav = `<div class="in-subnav">${subs.map(([k, l]) => `<button type="button" class="in-subbtn ${inSub === k ? 'active' : ''}" data-act="sub" data-v="${k}">${l}</button>`).join('')}</div>`;
    let body = '';
    try {
        body = ({ tong: inRenderTong, p4: inRenderP4, oqc: inRenderOqc, qt: inRenderQt,
            dm: typeof dmRender === 'function' ? dmRender : inRenderTong, deco: typeof dmRenderDeco === 'function' ? dmRenderDeco : inRenderTong }[inSub] || inRenderTong)(s);
    } catch (e) { console.error(e); body = `<div class="alert alert-danger">Lỗi hiển thị: ${inEsc(e.message)}</div>`; }
    root.innerHTML = nav + `<div class="in-body">${body}</div>`;
    if (inSub === 'oqc' && typeof inOqcDrawChart === 'function') inOqcDrawChart();
    root.querySelectorAll('.table-responsive').forEach((el, i) => { if (tblScroll[i]) { el.scrollLeft = tblScroll[i].left; el.scrollTop = tblScroll[i].top; } });
    if (focusP) {
        let el = root.querySelector(`[${focusP[0]}="${CSS.escape(focusP[1])}"]`);
        if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } try { if (st != null && el.setSelectionRange) el.setSelectionRange(st, st); } catch (e) { } }
    }
    if (scrollX !== window.scrollX || scrollY !== window.scrollY) window.scrollTo(scrollX, scrollY);
    // Một số trình duyệt di động tự cuộn về đầu trang ở khung hình kế tiếp (sau khi bàn phím ảo đóng) – ép lại vị trí cuộn 1 lần nữa cho chắc.
    requestAnimationFrame(() => { if (scrollX !== window.scrollX || scrollY !== window.scrollY) window.scrollTo(scrollX, scrollY); });
}

function inCyc(path, val, labels) {
    labels = labels || { OK: '✓', NG: '✗' };
    let cls = val === 'OK' ? 'ok' : val === 'NG' ? 'ng' : '';
    return `<button type="button" class="in-cyc ${cls}" data-act="cyc" data-path="${path}" title="Bấm để đổi: trống → ✓ → ✗">${val ? labels[val] : '·'}</button>`;
}
// Nút 2 trạng thái trống ↔ NG (không có trạng thái OK để bấm) – dùng cho P4 QC đi kiểm:
// máy đạt thì để trống, không cần bấm; chỉ bấm khi phát hiện lỗi. Lúc hoàn thành vòng,
// các ô còn trống sẽ được hệ thống tự đánh OK (xem case 'p4AllOk').
function inCycNg(path, val, locked) {
    // Ô có thể đã có sẵn 'OK' (dữ liệu cũ trước khi đổi sang nút NG-only này, hoặc do bấm
    // "Hoàn thành vòng kiểm" tự đánh OK) – phải hiện rõ là OK, không được hiện giống hệt ô
    // chưa làm gì (trống), nếu không QC tưởng chưa kiểm và phải làm lại từ đầu.
    let cls = val === 'NG' ? 'ng' : val === 'OK' ? 'ok' : '';
    let label = val === 'NG' ? 'NG' : val === 'OK' ? 'OK' : '·';
    if (locked) return `<button type="button" class="in-cyc ${cls}" disabled style="cursor:not-allowed;" title="Vòng đã khóa (quá khung giờ) – chỉ xem, không thể sửa.">${label}</button>`;
    return `<button type="button" class="in-cyc ${cls}" data-act="cycNg" data-path="${path}" title="Đạt thì để trống, không cần bấm (hệ thống tự đánh OK khi bấm Hoàn thành vòng kiểm). Phát hiện lỗi → bấm để báo NG. Bấm lại để bỏ.">${label}</button>`;
}
function inInput(path, val, opt) {
    opt = opt || {};
    let type = opt.type || 'text';
    return `<input type="${type}" class="form-control form-control-sm ${opt.cls || ''}" data-p="${path}" value="${inEsc(val)}" ${opt.ph ? `placeholder="${inEsc(opt.ph)}"` : ''} ${opt.attr || ''} ${opt.ro ? 'readonly title="Vòng đã khóa (quá khung giờ) – chỉ xem, không thể sửa."' : ''} ${type === 'number' ? 'inputmode="decimal" step="any" min="0"' : ''}>`;
}
function inSelect(path, val, options, opt) {
    opt = opt || {};
    return `<select class="form-select form-select-sm ${opt.cls || ''}" data-p="${path}">${opt.blank !== false ? '<option value="">—</option>' : ''}${options.map(o => {
        let [v, l] = Array.isArray(o) ? o : [o, o];
        return `<option value="${inEsc(v)}" ${String(val || '') === String(v) ? 'selected' : ''}>${inEsc(l)}</option>`;
    }).join('')}</select>`;
}
function inTimeBtn(path) { return `<button type="button" class="in-mini" data-act="now" data-path="${path}" title="Lấy giờ hiện tại">⏱</button>`; }
function inSign(stamp, act, path, enabled, label, why) {
    if (stamp && stamp.by) return `<span class="in-signed">✍️ ${inEsc(stamp.by)} · ${inEsc(stamp.at || '')} <button type="button" class="in-mini" data-act="unsign" data-path="${path}" title="Hủy chữ ký">✕</button></span>`;
    return `<button type="button" class="btn btn-sm ${enabled ? 'btn-3d-emerald' : 'btn-outline-secondary'} px-2" data-act="${act}" data-path="${path}" ${enabled ? '' : `disabled title="${inEsc(why || '')}"`}>${label}</button>`;
}
function inDel(path, what) { return `<button type="button" class="in-mini in-del" data-act="del" data-path="${path}" data-what="${inEsc(what || 'dòng')}" title="Xóa">🗑</button>`; }

// ---------- TỔNG QUAN ----------
function inRenderTong(s) {
    let kpi = (title, val, sub, tone) => `<div class="in-kpi ${tone || ''}"><div class="in-kpi-t">${title}</div><div class="in-kpi-v">${val}</div><div class="in-kpi-s">${sub || ''}</div></div>`;
    let tone = (bad, warn) => bad ? 'bad' : warn ? 'warn' : 'good';
    let rules = [
        ['1', 'Không tự đổ nước vào mực', s.p4CanNuoc === 0, `${s.p4CanNuoc} lần QC đi kiểm thấy can nước tại máy`],
        ['2', 'Đổi mã hàng: chỉ chạy đại trà khi phiếu BM-IN-01 đạt', s.dmCho === 0 && s.p4DoiMa.length === 0, [s.dmTotal ? `${s.dmDat}/${s.dmTotal} phiếu đổi mã đã đạt` : 'Chưa có phiếu đổi mã hôm nay', `QC đi kiểm phát hiện ${s.p4DoiMa.length + s.p4DoiMaOk} lần đổi mã: ${s.p4DoiMaOk} có phiếu đạt, ${s.p4DoiMa.length} VI PHẠM`].join(' · ')],
        ['3', 'Thấy lỗi là dừng máy', s.p4Ng.length === 0, s.p4Ng.length ? `${s.p4Ng.length} lần QC đi kiểm phát hiện NG – kiểm tra đã dừng máy, xử lý` : 'Không có lỗi trong ca'],
        ['4', 'Ghi phiếu đủ', s.p4Done >= s.p4Rounds, `P4 ${s.p4Done}/${s.p4Rounds} vòng`]
    ];
    let chips = (arr, cls) => arr.length ? arr.map(m => `<span class="in-chip ${cls}">Máy ${inEsc(m)}</span>`).join('') : '<span class="opacity-75 small">Không có</span>';
    return `
    <div class="in-kpis">
        ${kpi('Đổi mã hàng (BM-IN-01)', s.dmTotal, `${s.dmDat} đạt · ${s.dmCho} đang chờ (cả ngày)`, tone(false, s.dmCho > 0))}
        ${kpi('QC đi kiểm (P4)', `${s.p4Done}/${s.p4Rounds}`, `${s.p4Ng.length} lượt máy NG`, tone(s.p4Ng.length > 0, s.p4Done < s.p4Rounds))}
        ${kpi('OQC kiểm hàng xuất', s.oqcTyLe == null ? '—' : `${s.oqcTyLe.toFixed(2)}%`, `${s.oqcCount} lượt kiểm · ${s.oqcSlNg}/${s.oqcSlKiem} SP NG`, tone(s.oqcSlNg > 0, false))}
    </div>
    <div class="row g-3 mt-1">
        <div class="col-lg-7">
            <div class="in-panel">
                <div class="in-panel-h">✅ 4 VIỆC GỐC – GIAI ĐOẠN 1 (ca này)</div>
                ${rules.map(([n, t, ok, d]) => `<div class="in-rule ${ok ? 'ok' : 'bad'}"><span class="in-rule-n">${n}</span><div><div class="fw-bold">${t}</div><div class="small opacity-75">${d}</div></div><span class="ms-auto fw-bold">${ok ? '✓ ĐẠT' : '✗ CHƯA'}</span></div>`).join('')}
            </div>
        </div>
        <div class="col-lg-5">
            <div class="in-panel">
                <div class="in-panel-h">⚠️ MÁY CẦN CHÚ Ý</div>
                <div class="mb-2"><div class="small fw-bold mb-1">🆕 Đổi mã nhưng không có phiếu BM-IN-01 đạt</div>${s.p4DoiMa.length ? s.p4DoiMa.map(x => `<span class="in-chip red">Máy ${inEsc(x.may)} · ${x.rd} · ${inEsc(x.truoc)} → ${inEsc(x.ma)}${x.coPhieu ? ' (phiếu chưa đạt)' : ''}</span>`).join('') : '<span class="opacity-75 small">Không có</span>'}</div>
                <div><div class="small fw-bold mb-1">⚠️ Máy NG khi QC đi kiểm</div>${s.p4Ng.length ? s.p4Ng.map(x => `<span class="in-chip red">Máy ${inEsc(x.may)} · ${x.rd}</span>`).join('') : '<span class="opacity-75 small">Không có</span>'}</div>
            </div>
        </div>
    </div>`;
}

// ---------- P1 PHA MỰC ----------
function inRenderP1() {
    let h = inData.p1?.header || {};
    let rows = inRows(inData.p1?.rows);
    let canSai = h.canOk === 'SAI';
    let qcDone = rows.some(([, r]) => r.qc);
    let html = `
    <div class="in-note">Nhựa <b>PVC</b>: nước = mực × 1,2 (tự tính). <b>ABS, PP</b>: chưa có tỷ lệ → hỏi tổ trưởng, <b>KHÔNG pha</b>. Lệch quá 1 g → báo SAI → thêm cho đúng hoặc đổ can thu hồi, pha lại. Hạn dùng = giờ pha + 4 giờ.</div>
    <div class="in-head">
        <label>Thử cân đầu ca (đặt quả cân thử) ${inSelect('p1/header/canOk', h.canOk, [['DUNG', '✓ Cân đúng'], ['SAI', '✗ Cân sai – không pha']], { cls: 'in-w160 ' + (canSai ? 'in-bad' : h.canOk === 'DUNG' ? 'in-good' : '') })}</label>
        <label>Người pha ${inInput('p1/header/nguoiPha', h.nguoiPha, { cls: 'in-w140', ph: 'Họ tên' })}</label>
        <span class="in-pill ${qcDone ? 'good' : 'warn'}">QC cân lại 1 cốc / ca: ${qcDone ? '✅ Đã làm' : '⚠️ Chưa làm'}</span>
        <button type="button" class="btn btn-sm btn-3d-primary px-3 ms-auto" data-act="addP1" ${canSai ? 'disabled title="Cân sai – báo tổ trưởng, không pha"' : ''}>➕ Cốc mới</button>
    </div>
    ${canSai ? '<div class="in-alert">⛔ CÂN SAI – báo tổ trưởng, KHÔNG PHA cho đến khi cân thử đúng.</div>' : ''}
    ${!h.canOk ? '<div class="in-alert warn">⚠️ Chưa ghi kết quả thử cân đầu ca.</div>' : ''}
    <div class="table-responsive"><table class="table table-bordered align-middle text-center in-table" style="min-width:1180px">
    <thead><tr><th>#</th><th>Giờ pha</th><th>Mã hàng</th><th>Màu / mã mực</th><th>Nhựa</th><th>Can nước đúng màu nhãn?</th><th>Gram mực</th><th>Gram nước PHẢI rót (tự)</th><th>Gram nước ĐÃ rót</th><th>Đúng? (tự)</th><th>Hạn dùng (tự)</th><th>Đã dán nhãn cốc</th><th>Người pha</th><th>QC cân lại</th><th></th></tr></thead><tbody>`;
    if (!rows.length) html += `<tr><td colspan="15" class="opacity-75 py-3">Chưa có cốc mực nào trong ca. Bấm “➕ Cốc mới” mỗi lần pha.</td></tr>`;
    rows.forEach(([id, r], i) => {
        let c = inP1Calc(r), p = `p1/rows/${id}`;
        html += `<tr class="${c.dung === false || c.khongTyLe ? 'in-row-bad' : ''}">
            <td>${i + 1}</td>
            <td><div class="d-flex gap-1">${inInput(p + '/gioPha', r.gioPha, { type: 'time', cls: 'in-w95' })}</div></td>
            <td>${inInput(p + '/maHang', r.maHang, { cls: 'in-w110' })}</td>
            <td>${inInput(p + '/mau', r.mau, { cls: 'in-w120' })}</td>
            <td>${inSelect(p + '/nhua', r.nhua || 'PVC', ['PVC', 'ABS', 'PP'], { blank: false, cls: 'in-w80' })}</td>
            <td>${inCyc(p + '/canNuoc', r.canNuoc)}</td>
            <td>${inInput(p + '/gramMuc', r.gramMuc, { type: 'number', cls: 'in-w80' })}</td>
            <td class="fw-bold">${c.khongTyLe ? '<span class="text-danger small">⛔ Chưa có tỷ lệ<br>hỏi tổ trưởng</span>' : (c.phai != null ? c.phai + ' g' : '—')}</td>
            <td>${inInput(p + '/gramNuoc', r.gramNuoc, { type: 'number', cls: 'in-w80' })}</td>
            <td>${c.dung == null ? '—' : c.dung ? '<span class="in-tag ok">ĐÚNG</span>' : '<span class="in-tag ng">SAI</span>'}</td>
            <td class="fw-bold">${c.han || '—'}</td>
            <td>${inCyc(p + '/nhan', r.nhan)}</td>
            <td>${inInput(p + '/nguoi', r.nguoi || h.nguoiPha || '', { cls: 'in-w110' })}</td>
            <td>${r.qc ? `<span class="in-signed">✍️ ${inEsc(r.qc.by)} · ${inEsc(r.qc.at)} ${r.qcKq === 'SAI' ? '<b class="text-danger">SAI</b>' : '<b class="text-success">ĐÚNG</b>'} <button type="button" class="in-mini" data-act="unsign" data-path="${p}/qc">✕</button></span>`
                : `<div class="d-flex gap-1 justify-content-center"><button type="button" class="in-mini ok" data-act="qcP1" data-path="${p}" data-v="DUNG" title="QC cân lại: đúng">✓ Đúng</button><button type="button" class="in-mini ng" data-act="qcP1" data-path="${p}" data-v="SAI" title="QC cân lại: sai → đổ bỏ, pha lại">✗ Sai</button></div>`}</td>
            <td>${inDel(p, 'cốc mực')}</td></tr>`;
        if (r.qcKq === 'SAI') html += `<tr class="in-row-bad"><td colspan="15" class="text-start small">⛔ QC cân lại SAI → đổ bỏ cốc này, pha lại, nhắc người pha.</td></tr>`;
    });
    html += `</tbody></table></div>
    <details class="in-details"><summary>📋 Bảng tra – dán cạnh cân (PVC, nước T-11-3009)</summary>
    <table class="table table-bordered table-sm text-center in-table mt-2" style="max-width:420px"><thead><tr><th>Gram MỰC</th><th>Gram NƯỚC</th><th>Tổng cốc</th></tr></thead><tbody>
    ${[50, 100, 150, 200, 250, 300, 350, 400, 450, 500].map(m => `<tr><td>${m}</td><td>${m * 1.2}</td><td>${m * 2.2}</td></tr>`).join('')}</tbody></table></details>`;
    return html;
}

// ---------- P2 CẤP MỰC ----------
function inRenderP2() {
    let h = inData.p2?.header || {};
    let rows = inRows(inData.p2?.rows);
    let html = `
    <div class="in-note">Xưởng dùng <b>mực khách hàng pha sẵn</b> – không pha mực tại xưởng. Mỗi lượt cấp chỉ cần ghi giờ cấp, số máy, màu/mã mực, người cấp và ghi chú (nếu có).</div>
    <div class="in-head">
        <label>Người cấp ${inInput('p2/header/nguoiCap', h.nguoiCap, { cls: 'in-w140', ph: 'Họ tên' })}</label>
        <button type="button" class="btn btn-sm btn-3d-primary px-3 ms-auto" data-act="addP2">➕ Lượt cấp mới</button>
    </div>
    <div class="table-responsive"><table class="table table-bordered align-middle text-center in-table" style="min-width:720px">
    <thead><tr><th>#</th><th>Giờ cấp</th><th>Máy số</th><th>Màu / mã mực</th><th>Người cấp</th><th>Ghi chú</th><th></th></tr></thead><tbody>`;
    if (!rows.length) html += `<tr><td colspan="7" class="opacity-75 py-3">Chưa có lượt cấp mực nào trong ca.</td></tr>`;
    rows.forEach(([id, r], i) => {
        let p = `p2/rows/${id}`;
        html += `<tr>
            <td>${i + 1}</td>
            <td><div class="d-flex gap-1">${inInput(p + '/gioCap', r.gioCap, { type: 'time', cls: 'in-w95' })}</div></td>
            <td>${inInput(p + '/may', r.may, { cls: 'in-w60' })}</td>
            <td>${inInput(p + '/mau', r.mau, { cls: 'in-w120' })}</td>
            <td>${inInput(p + '/nguoiCap', r.nguoiCap || h.nguoiCap || '', { cls: 'in-w100' })}</td>
            <td>${inInput(p + '/ghiChu', r.ghiChu, { cls: 'in-w140' })}</td>
            <td>${inDel(p, 'lượt cấp')}</td></tr>`;
    });
    html += `</tbody></table></div>`;
    return html;
}

// ---------- P3 MẪU ĐẦU ----------
function inRenderP3() {
    let rows = inRows(inData.p3);
    let html = `
    <div class="in-note"><b>Đổi mã hàng: KHÔNG lập P3</b> – dùng phiếu <b>🔁 Đổi mã hàng (BM-IN-01)</b> (đã gồm kiểm 5 SP đầu và thử băng keo sau sấy). P3: 1 phiếu / máy / mỗi lần khởi động khác (đầu ca, đổi màu, mực mới, sau sửa máy, sau lỗi). <b>Chưa có chữ ký QC → chưa được chạy loạt.</b> Hàng chạy loạt để xe THẺ VÀNG đến khi 5 mẫu đầu sấy – nguội – thử băng keo không bong.</div>
    <div class="in-head"><button type="button" class="btn btn-sm btn-3d-primary px-3 ms-auto" data-act="addP3">➕ Phiếu mẫu đầu mới</button></div>`;
    if (!rows.length) html += `<div class="in-empty">Chưa có phiếu mẫu đầu nào trong ca.</div>`;
    rows.slice().reverse().forEach(([id, r]) => {
        let c = inP3Calc(r), p = `p3/${id}`;
        html += `<div class="in-card ${c.cls}">
        <div class="in-card-h">
            <div class="d-flex flex-wrap gap-2 align-items-center">
                <label>Máy số ${inInput(p + '/may', r.may, { cls: 'in-w60' })}</label>
                <label>Mã hàng ${inInput(p + '/maHang', r.maHang, { cls: 'in-w110' })}</label>
                <label>Màu ${inInput(p + '/mau', r.mau, { cls: 'in-w100' })}</label>
                <label>Nhựa ${inSelect(p + '/nhua', r.nhua, ['PVC', 'ABS', 'PP'], { cls: 'in-w80' })}</label>
                <label>Lý do ${inSelect(p + '/lyDo', r.lyDo, r.lyDo === 'Đổi mã' ? IN_P3_LYDO.concat(['Đổi mã']) : IN_P3_LYDO, { cls: 'in-w130' })}</label>
            </div>
            <div class="d-flex align-items-center gap-2"><span class="in-status ${c.cls}">${c.status}</span>${inDel(p, 'phiếu mẫu đầu')}</div>
        </div>
        ${c.viPham ? '<div class="in-alert">⛔ VI PHẠM: đã ghi giờ chạy loạt nhưng phiếu mẫu đầu CHƯA có QC ký.</div>' : ''}
        <div class="row g-3">
          <div class="col-xl-4 col-lg-5">
            <div class="in-sec">A. CHUẨN BỊ <span class="opacity-75">(thợ in đánh ✓)</span></div>
            ${IN_P3_PREP.map((t, i) => `<div class="in-check">${inCyc(`${p}/a/${i}`, (r.a || {})[i])}<span>${i + 1}. ${t}</span></div>`).join('')}
          </div>
          <div class="col-xl-8 col-lg-7">
            <div class="in-sec">B. XEM 5 SẢN PHẨM ĐẦU <span class="opacity-75">(tổ trưởng đánh ✓ / ✗, so mẫu chuẩn)</span></div>
            <table class="table table-bordered table-sm align-middle text-center in-table mb-2"><thead><tr><th class="text-start">Hạng mục</th><th>SP 1</th><th>SP 2</th><th>SP 3</th><th>SP 4</th><th>SP 5</th><th>Kết luận</th></tr></thead><tbody>
            ${IN_P3_CRIT.map((t, ci) => `<tr><td class="text-start">${ci + 1}. ${t}</td>${[0, 1, 2, 3, 4].map(si => `<td>${inCyc(`${p}/b/${ci}/${si}`, ((r.b || {})[ci] || {})[si])}</td>`).join('')}<td>${c.crit[ci] === 'OK' ? '<span class="in-tag ok">ĐẠT</span>' : c.crit[ci] === 'NG' ? '<span class="in-tag ng">KHÔNG</span>' : '—'}</td></tr>`).join('')}
            </tbody></table>
            <div class="d-flex flex-wrap gap-3 align-items-center">
                <button type="button" class="in-mini" data-act="allOk" data-path="${p}">✓ Đánh đạt cả 5 sp</button>
                <label>Tổ trưởng ký ${inInput(p + '/toTruong', r.toTruong, { cls: 'in-w120', ph: 'Họ tên' })}</label>
                <label>QC ký (cho phép chạy loạt) ${inSign(r.qcKy, 'signP3', p + '/qcKy', c.canSign, '✍️ QC ký cho chạy loạt', 'Cần đủ 6 mục chuẩn bị ✓ và cả 5 sp đạt 4 hạng mục')}</label>
            </div>
          </div>
        </div>
        <div class="in-sec mt-3">C. XE THẺ VÀNG & THỬ BĂNG KEO <span class="opacity-75">(QC)</span></div>
        <div class="d-flex flex-wrap gap-3 align-items-end">
            <label>Giờ bắt đầu chạy loạt ${inInput(p + '/gioChayLoat', r.gioChayLoat, { type: 'time', cls: 'in-w95' })}</label>
            <label>Xe số ${inInput(p + '/xeSo', r.xeSo, { cls: 'in-w60' })}</label>
            <label>Mẫu vào lò ${inInput(p + '/vaoLo', r.vaoLo, { type: 'time', cls: 'in-w95' })}</label>
            <label>Ra lò ${inInput(p + '/raLo', r.raLo, { type: 'time', cls: 'in-w95' })}</label>
            <label>Để nguội đến ${inInput(p + '/nguoiDen', r.nguoiDen, { type: 'time', cls: 'in-w95' })}</label>
            <label>Thử băng keo 5 mẫu ${inSelect(p + '/bangKeo', r.bangKeo, [['KHONG_BONG', '✓ KHÔNG BONG (đạt)'], ['BONG', '✗ BONG → DỪNG MÁY']], { cls: 'in-w180 ' + (r.bangKeo === 'BONG' ? 'in-bad' : r.bangKeo === 'KHONG_BONG' ? 'in-good' : '') })}</label>
            <label>Gỡ thẻ vàng ${inSign(r.goTheVang, 'goTheVang', p + '/goTheVang', r.qcKy && r.bangKeo === 'KHONG_BONG', '🟨 QC gỡ thẻ vàng', 'Cần QC ký mẫu đầu và băng keo không bong')}</label>
        </div>
        <div class="small opacity-75 mt-1">Cách thử: dán băng keo kín chỗ in, miết chặt, chờ 1 phút, giật mạnh. Soi băng keo: không dính mực là đạt.</div>
        ${r.bangKeo === 'BONG' ? `<div class="in-alert mt-2">🟥 BONG: DỪNG MÁY, giữ lại cả xe thẻ vàng → tìm nguyên nhân, làm lại mẫu đầu.</div>` : ''}
        </div>`;
    });
    return html;
}

// ---------- P4 QC ĐI KIỂM ----------
// Vòng "đến hạn" hiện tại: vòng gần nhất đã qua và còn trong vòng 120 phút kể từ giờ chuẩn của nó.
function inP4ExpectedRound(rounds) {
    rounds = rounds || IN_ROUNDS[inShift()];
    return rounds.slice().reverse().find(rd => { let d = inDiffMin(rd, inNowHM()); return d != null && d < 120; }) || rounds[0];
}
// Vòng P4 đã "khóa sửa" khi đã có kết quả VÀ không còn là vòng đến hạn hiện tại.
// Lưu ý: khóa chỉ chặn SỬA, không chặn XEM (xem inOnClick case 'round' và inOnChange).
function inP4RoundLocked(rd) {
    let rounds = IN_ROUNDS[inShift()];
    let rr = inRows(inData.p4?.rounds?.[rd]?.rows);
    let done = rr.some(([, r]) => inP4Calc(r) !== '');
    return done && rd !== inP4ExpectedRound(rounds);
}

function inRenderP4() {
    let rounds = IN_ROUNDS[inShift()];
    if (!inP4Round || !rounds.includes(inP4Round)) {
        let now = inToMin(inNowHM());
        inP4Round = inP4ExpectedRound(rounds);
        if (now == null) inP4Round = rounds[0];
    }
    let rd = inP4Round;
    let rows = inRows(inData.p4?.rounds?.[rd]?.rows);
    let hdr = inData.p4?.rounds?.[rd] || {};
    let expectedRound = inP4ExpectedRound(rounds);
    let locked = inP4RoundLocked(rd);
    let html = `
    <div class="in-note">QC đi kiểm theo khung giờ cố định mỗi ca (xem các nút giờ bên dưới). Máy số, mã hàng do người thao tác ghi. Các mục kiểm: máy <b>đạt thì để trống, không cần bấm</b> – chỉ <b>bấm NG</b> ở đúng mục khi phát hiện lỗi. Có 1 ô NG → KẾT QUẢ báo NG → <b>DỪNG MÁY</b> đó, ghi rõ lỗi vào cột Ghi chú. Kiểm xong cả vòng, bấm <b>✅ Hoàn thành vòng kiểm</b> ở cuối bảng để hệ thống tự đánh OK cho các máy còn để trống.<br>Cột <b>Đổi mã?</b> tự so mã hàng của từng máy với lần kiểm trước (cả ca liền trước). Máy đổi sang mã mới mà <b>không có phiếu Đổi mã hàng (BM-IN-01) đạt</b> cho đúng máy + mã → báo VI PHẠM. Ghi mã hàng đầy đủ, đúng như trên deco (chọn trong danh sách). Vòng đã có kết quả và không còn trong khung giờ hiện tại sẽ tự <b>khóa 🔒 (không sửa được nữa, nhưng vẫn xem được)</b>.</div>
    <div class="in-rounds">${rounds.map(x => {
        let rr = inRows(inData.p4?.rounds?.[x]?.rows);
        let done = rr.some(([, r]) => inP4Calc(r) !== ''), ng = rr.some(([, r]) => inP4Calc(r) === 'NG');
        let lk = done && x !== expectedRound;
        return `<button type="button" class="in-round ${x === rd ? 'active' : ''} ${ng ? 'ng' : done ? 'ok' : ''}" data-act="round" data-v="${x}" ${lk ? 'style="opacity:.7;" title="Đã quá khung giờ và đã có kết quả – khóa SỬA, bấm để XEM"' : ''}">⏰ ${x}${ng ? ' ✗' : done ? ' ✓' : ''}${lk ? ' 🔒' : ''}</button>`;
    }).join('')}</div>
    ${locked ? `<div class="in-note" style="background:#fff3cd;border-color:#ffe69c;">🔒 Đang XEM vòng ${rd} – vòng này đã quá khung giờ và đã có kết quả nên bị khóa SỬA. Dữ liệu bên dưới chỉ để xem, không thể sửa. Muốn nhập vòng đang đến hạn, bấm nút ⏰ ${expectedRound} ở trên.</div>` : ''}
    <div class="in-head">
        <label>QC vòng ${rd} ${inInput(`p4/rounds/${rd}/qc`, hdr.qc || '', { cls: 'in-w140', ph: inUser(), ro: locked })}</label>
        <label>Giờ đi kiểm thực tế ${inInput(`p4/rounds/${rd}/gio`, hdr.gio || '', { type: 'time', cls: 'in-w95', ro: locked })}</label>
        ${locked ? '' : `<div class="ms-auto d-flex gap-2 flex-wrap">
            <button type="button" class="btn btn-sm btn-outline-info rounded-pill px-3" data-act="p4Prev">📋 Lấy danh sách máy vòng trước</button>
            <button type="button" class="btn btn-sm btn-outline-info rounded-pill px-3" data-act="p4FromP3">🔁 Lấy máy từ phiếu đổi mã đạt</button>
            <button type="button" class="btn btn-sm btn-3d-primary px-3" data-act="addP4">➕ Thêm máy</button>
        </div>`}
    </div>
    <div class="table-responsive"><table class="table table-bordered align-middle text-center in-table" style="min-width:1080px">
    <thead><tr><th>Máy số</th><th>Mã hàng</th><th>Đổi mã? (so lần trước)</th>${IN_P4_COLS.map(([, t]) => `<th>${t}</th>`).join('')}<th>KẾT QUẢ (tự)</th><th>Ảnh lỗi</th><th>Ghi chú</th><th></th></tr></thead><tbody>`;
    if (!rows.length) html += `<tr><td colspan="${IN_P4_COLS.length + 7}" class="opacity-75 py-3">Chưa có máy nào trong vòng ${rd}. Thêm máy hoặc lấy danh sách từ vòng trước / phiếu đổi mã.</td></tr>`;
    rows.forEach(([id, r]) => {
        let p = `p4/rounds/${rd}/rows/${id}`, kq = inP4Calc(r), dm = inP4DoiMa(rd, r);
        html += `<tr class="${kq === 'NG' || (dm && dm.loai === 'vipham') ? 'in-row-bad' : ''}">
            <td>${inInput(p + '/may', r.may, { cls: 'in-w60', ro: locked })}</td>
            <td>${inInput(p + '/maHang', r.maHang, { cls: 'in-w140', attr: 'list="inMaHangList" autocomplete="off"', ro: locked })}</td>
            <td style="min-width:170px">${inP4DoiMaHtml(dm)}</td>
            ${IN_P4_COLS.map(([k]) => `<td>${inCycNg(p + '/' + k, r[k], locked)}</td>`).join('')}
            <td>${kq === 'OK' ? '<span class="in-tag ok">OK</span>' : kq === 'NG' ? `<span class="in-tag ng">NG</span><div class="small text-danger fw-bold mt-1">DỪNG MÁY</div>` : '—'}</td>
            <td style="min-width:110px">${inP4ImgCell(p, r, rd, locked)}</td>
            <td>${inInput(p + '/ghiChu', r.ghiChu, { cls: 'in-w160', ro: locked })}</td>
            <td>${locked ? '' : inDel(p, 'máy')}</td></tr>`;
    });
    let maList = (typeof dmDeco !== 'undefined' && dmDeco.sp) ? Object.values(dmDeco.sp).filter(Boolean).map(x => `<option value="${inEsc(x.ma_san_pham)}">${inEsc(x.ten_san_pham || '')}</option>`).join('') : '';
    html += `</tbody></table></div><datalist id="inMaHangList">${maList}</datalist>
    ${locked ? '' : `<div class="d-flex gap-2 mt-2"><button type="button" class="btn btn-sm btn-3d-emerald px-3" data-act="p4AllOk">✅ Hoàn thành vòng kiểm – tự đánh OK các máy còn để trống</button></div>`}`;
    return html;
}

// Ảnh lỗi NG cho P4 (QC đi kiểm) — tái dùng compressImage()/previewDefectImage() của image-service.js,
// ghi qua inWrite() để vào đúng nhánh p4/rounds/{rd}/rows/{id} của xưởng in.
function inP4ImgCell(p, r, rd, locked) {
    let imgUrl = r.img || '', driveUrl = r.driveUrl || '', driveFile = r.driveFile || '';
    let title = `Máy ${inEsc(r.may || '-')} (${inEsc(inDate())} ${inEsc(inShift())} - vòng ${inEsc(rd)}) - Mã: ${inEsc(r.maHang || '-')}`;
    if (imgUrl) {
        return `<div class="d-flex align-items-center justify-content-center gap-1">
            <img src="${inEsc(imgUrl)}" class="rounded border border-info shadow-sm" style="width:28px;height:28px;object-fit:cover;cursor:pointer;" onclick="previewDefectImage('${inEsc(imgUrl)}', '${title}')" title="Bấm để xem ảnh">
            ${locked ? '' : `<div class="btn-group btn-group-sm">
                <label class="btn btn-xs btn-outline-warning py-0 px-1 m-0" style="font-size:9px;cursor:pointer;" title="Đổi ảnh">
                    🔄<input type="file" accept="image/*" style="display:none;" onchange="handleInP4DefectImageUpload(this, '${p}', '${inEsc(r.may)}', '${inEsc(r.maHang)}')">
                </label>
                <button type="button" class="btn btn-xs btn-outline-danger py-0 px-1" style="font-size:9px;" onclick="removeInP4DefectImage('${p}')" title="Xóa ảnh">🗑️</button>
            </div>`}
        </div>`;
    } else if (driveUrl || driveFile) {
        let viewTarget = driveUrl || driveFile;
        return `<div class="d-flex align-items-center justify-content-center gap-1">
            <button type="button" class="btn btn-xs btn-3d-primary rounded-pill py-0 px-2 shadow-sm" style="font-size:9.5px;" onclick="previewDefectImage('${inEsc(viewTarget)}', '${title}')" title="Bấm để xem ảnh">🖼️ Xem</button>
            ${locked ? '' : `<label class="btn btn-xs btn-outline-warning py-0 px-1 m-0" style="font-size:9px;cursor:pointer;" title="Tải ảnh mới / Đổi ảnh">
                🔄<input type="file" accept="image/*" style="display:none;" onchange="handleInP4DefectImageUpload(this, '${p}', '${inEsc(r.may)}', '${inEsc(r.maHang)}')">
            </label>
            <button type="button" class="btn btn-xs btn-outline-danger py-0 px-1" style="font-size:9px;" onclick="removeInP4DefectImage('${p}')" title="Xóa ảnh lỗi">🗑️</button>`}
        </div>`;
    }
    if (locked) return `<span class="opacity-50 small">—</span>`;
    return `<label class="btn btn-xs btn-outline-info rounded-pill py-0 px-2 shadow-sm" style="font-size:10px;cursor:pointer;" title="Chụp / Tải ảnh lỗi NG">
        📸 Ảnh
        <input type="file" accept="image/*" style="display:none;" onchange="handleInP4DefectImageUpload(this, '${p}', '${inEsc(r.may)}', '${inEsc(r.maHang)}')">
    </label>`;
}

async function handleInP4DefectImageUpload(inputEl, path, may, maHang) {
    if (typeof checkAuthOrAlert === 'function' && !checkAuthOrAlert()) return;
    if (!inputEl.files || !inputEl.files[0]) return;
    const file = inputEl.files[0];
    try {
        const compressedBase64 = await compressImage(file);
        const sizeKB = Math.round((compressedBase64.length * 0.75) / 1024);
        let parts = path.split('/'); // p4/rounds/{rd}/rows/{id}
        let rd = parts[2] || '', id = parts[4] || '';
        let fileName = `QC_IN_P4_M${may || 'MAY'}_${maHang || 'MAHANG'}_${inDate()}_${inShift()}_${rd}_${id}.jpg`;

        inWrite(path + '/img', compressedBase64);
        inWrite(path + '/driveFile', fileName);

        if (typeof ZALO_WEBHOOK_URL !== 'undefined' && ZALO_WEBHOOK_URL && !ZALO_WEBHOOK_URL.includes('URL_GOOGLE_APPS_SCRIPT')) {
            try {
                fetch(ZALO_WEBHOOK_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({
                        action: 'upload_to_drive',
                        folderId: (typeof GOOGLE_DRIVE_FOLDER_ID !== 'undefined') ? GOOGLE_DRIVE_FOLDER_ID : undefined,
                        fileName: fileName,
                        fileData: compressedBase64.split(',')[1] || compressedBase64,
                        mimeType: 'image/jpeg',
                        sendToZalo: false,
                        date: inDate(),
                        machine: `M${may || ''}`,
                        moldId: maHang
                    })
                }).then(r => r.json()).then(resData => {
                    if (resData && resData.fileUrl) {
                        inWrite(path + '/driveUrl', resData.fileUrl);
                        renderTabIn();
                    }
                }).catch(() => { });
            } catch (e) { }
        }

        renderTabIn();
        inToast(`✅ Đã lưu ảnh lỗi (${sizeKB} KB)`);
    } catch (err) {
        inToast('⚠️ Lỗi tải ảnh: ' + (err && err.message ? err.message : err), true);
    }
}

function removeInP4DefectImage(path) {
    if (typeof checkAuthOrAlert === 'function' && !checkAuthOrAlert()) return;
    if (!confirm('Bạn có chắc chắn muốn xóa ảnh lỗi này?')) return;
    inWrite(path + '/img', null);
    inWrite(path + '/driveFile', null);
    inWrite(path + '/driveUrl', null);
    renderTabIn();
    inToast('🗑️ Đã xóa ảnh lỗi');
}

// ---------- OQC XƯỞNG IN (kiểm hàng xuất – thêm 02/12/2026) ----------
function inRenderOqc(s) {
    let h = inData.oqc?.header || {};
    let rows = inRows(inData.oqc?.rows);
    let maList = (typeof dmDeco !== 'undefined' && dmDeco.sp) ? Object.values(dmDeco.sp).filter(Boolean).map(x => `<option value="${inEsc(x.ma_san_pham)}">${inEsc(x.ten_san_pham || '')}</option>`).join('') : '';
    let kpi = (title, val, sub, tone) => `<div class="in-kpi ${tone || ''}"><div class="in-kpi-t">${title}</div><div class="in-kpi-v">${val}</div><div class="in-kpi-s">${sub || ''}</div></div>`;
    let html = `
    <div class="in-note">OQC (kiểm hàng xuất) xưởng in: mỗi lượt kiểm ghi <b>mã hàng</b>, <b>số lượng kiểm tra</b> và <b>số lượng NG</b> phát hiện được. Tỷ lệ NG từng lượt và cả ca được tính tự động. Biểu đồ bên dưới theo dõi tỷ lệ NG theo từng ngày (gộp cả ca ngày + ca đêm).</div>
    <div class="in-kpis">
        ${kpi('SL kiểm tra (ca)', s.oqcSlKiem, `${s.oqcCount} lượt kiểm`, '')}
        ${kpi('SL NG (ca)', s.oqcSlNg, 'Phát hiện khi kiểm hàng xuất', s.oqcSlNg > 0 ? 'bad' : 'good')}
        ${kpi('Tỷ lệ NG (ca)', s.oqcTyLe == null ? '—' : `${s.oqcTyLe.toFixed(2)}%`, 'Số liệu ca đang xem', s.oqcTyLe == null ? '' : (s.oqcTyLe > 0 ? 'bad' : 'good'))}
    </div>
    <div class="in-head">
        <label>Người kiểm mặc định ${inInput('oqc/header/nguoiKiem', h.nguoiKiem, { cls: 'in-w140', ph: 'Họ tên' })}</label>
        <button type="button" class="btn btn-sm btn-3d-primary px-3 ms-auto" data-act="addOqc">➕ Thêm lượt kiểm</button>
    </div>
    <div class="in-panel mb-2">
        <div class="in-panel-h">📷 Tải ảnh báo cáo OQC viết tay → AI tự đọc &amp; điền sẵn</div>
        <div class="d-flex flex-wrap align-items-center gap-2 mt-1 mb-1">
            <label class="btn btn-sm btn-3d-primary m-0 px-3" style="cursor:pointer;" title="Chụp hoặc chọn 1-6 ảnh tờ &quot;BÁO CÁO KIỂM OQC HÀNG NGÀY&quot; viết tay; AI đọc và điền sẵn các dòng bên dưới để đối chiếu trước khi nhập">
                📷 Chụp / chọn ảnh báo cáo
                <input type="file" accept="image/*" multiple style="display:none;" onchange="inOqcAiChonAnh(this)">
            </label>
            <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-2" onclick="if(typeof dkAiCaiDat==='function')dkAiCaiDat(); else alert('Chưa tải xong js/dk-mo-rong.js');" title="Cài khóa API cho AI đọc ảnh (dùng chung toàn hệ thống, cài 1 lần)">⚙️ Khóa AI</button>
            <span class="small fw-bold" id="inOqcAiTrangThai"></span>
        </div>
        <div class="small opacity-75">AI chỉ điền sẵn để đối chiếu, KHÔNG tự lưu. Nhớ chọn đúng <b>Ngày + Ca</b> ở trên (khớp "Ngày kiểm" trên tờ giấy) trước khi bấm "Nhập vào OQC" bên dưới.</div>
        ${(inOqcAiRows && inOqcAiRows.length) ? inOqcAiReviewHtml() : ''}
    </div>
    <div class="table-responsive"><table class="table table-bordered align-middle text-center in-table" style="min-width:780px">
    <thead><tr><th>#</th><th>Giờ kiểm</th><th>Mã hàng kiểm tra</th><th>SL kiểm tra</th><th>SL NG</th><th>Tỷ lệ NG</th><th>Người kiểm</th><th>Ghi chú</th><th></th></tr></thead><tbody>`;
    if (!rows.length) html += `<tr><td colspan="9" class="opacity-75 py-3">Chưa có lượt kiểm OQC nào trong ca.</td></tr>`;
    rows.forEach(([id, r], i) => {
        let p = `oqc/rows/${id}`, tl = inOqcCalc(r);
        html += `<tr class="${tl != null && tl > 0 ? 'in-row-bad' : ''}">
            <td>${i + 1}</td>
            <td>${inInput(p + '/gio', r.gio, { type: 'time', cls: 'in-w95' })}</td>
            <td>${inInput(p + '/maHang', r.maHang, { cls: 'in-w140', attr: 'list="inOqcMaHangList" autocomplete="off"' })}</td>
            <td>${inInput(p + '/slKiem', r.slKiem, { type: 'number', cls: 'in-w80' })}</td>
            <td>${inInput(p + '/slNg', r.slNg, { type: 'number', cls: 'in-w80' })}</td>
            <td>${tl == null ? '—' : `<span class="in-tag ${tl > 0 ? 'ng' : 'ok'}">${tl.toFixed(1)}%</span>`}</td>
            <td>${inInput(p + '/nguoiKiem', r.nguoiKiem || h.nguoiKiem || '', { cls: 'in-w120' })}</td>
            <td>${inInput(p + '/ghiChu', r.ghiChu, { cls: 'in-w160' })}</td>
            <td>${inDel(p, 'lượt kiểm')}</td></tr>`;
    });
    html += `</tbody></table></div><datalist id="inOqcMaHangList">${maList}</datalist>`;
    html += `
    <div class="in-panel mt-3">
        <div class="in-panel-h d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span id="inOqcChartTitle">📈 Tỷ lệ NG theo ngày (${inOqcChartDays} ngày gần nhất, gộp cả 2 ca)</span>
            <select class="form-select form-select-sm" style="width:auto;" onchange="inOqcSetChartDays(this.value)" title="Số ngày hiển thị trên biểu đồ">
                ${[7, 14, 30, 60, 90].map(n => `<option value="${n}" ${inOqcChartDays === n ? 'selected' : ''}>${n} ngày</option>`).join('')}
            </select>
        </div>
        <div style="position:relative;height:260px;width:100%;"><canvas id="inOqcChart"></canvas></div>
        <div class="small opacity-75 mt-1" id="inOqcChartNote">Tính theo ngày lịch (ca ngày + ca đêm cùng ngày), ${inOqcChartDays} ngày gần nhất tính đến ngày đang xem (${inDate()}).</div>
    </div>`;
    return html;
}
let inOqcChartInst = null;
let inOqcChartCacheByDate = {};   // date (YYYY-MM-DD) -> {kiem, ng} đã gộp cả ca ngày + ca đêm
let inOqcChartDays = (() => { let v = parseInt(localStorage.getItem('inOqcChartDays') || '14', 10); return [7, 14, 30, 60, 90].includes(v) ? v : 14; })();
function inOqcSetChartDays(v) {
    v = parseInt(v, 10) || 14;
    inOqcChartDays = v;
    try { localStorage.setItem('inOqcChartDays', String(v)); } catch (e) {}
    let t = document.getElementById('inOqcChartTitle'); if (t) t.textContent = `📈 Tỷ lệ NG theo ngày (${v} ngày gần nhất, gộp cả 2 ca)`;
    let n = document.getElementById('inOqcChartNote'); if (n) n.textContent = `Tính theo ngày lịch (ca ngày + ca đêm cùng ngày), ${v} ngày gần nhất tính đến ngày đang xem (${inDate()}).`;
    inOqcDrawChart();
}
function inOqcChartDates() {
    let end = new Date(inDate() + 'T00:00:00'), out = [];
    for (let i = inOqcChartDays - 1; i >= 0; i--) { let d = new Date(end); d.setDate(d.getDate() - i); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }
    return out;
}
// Vẽ biểu đồ tỷ lệ NG 14 ngày gần nhất. Dữ liệu từng ngày được lấy 1 lần (.once) và cache lại theo ngày,
// không dùng listener realtime vì biểu đồ không cần cập nhật tức thời như bảng nhập liệu.
function inOqcDrawChart() {
    if (typeof Chart === 'undefined' || typeof db === 'undefined' || !db) return;
    let dates = inOqcChartDates();
    let thieu = dates.filter(d => !inOqcChartCacheByDate[d]);
    if (thieu.length) {
        Promise.all(thieu.map(d => Promise.all([
            db.ref(`qc_in_store_v1/${d}/NGAY/oqc/rows`).once('value'),
            db.ref(`qc_in_store_v1/${d}/DEM/oqc/rows`).once('value')
        ]).then(([sNgay, sDem]) => {
            let gomKiem = snap => inRows(snap.val()).reduce((n, [, r]) => n + (inNum(r.slKiem) || 0), 0);
            let gomNg = snap => inRows(snap.val()).reduce((n, [, r]) => n + (inNum(r.slNg) || 0), 0);
            inOqcChartCacheByDate[d] = { kiem: gomKiem(sNgay) + gomKiem(sDem), ng: gomNg(sNgay) + gomNg(sDem) };
        }).catch(() => { inOqcChartCacheByDate[d] = { kiem: 0, ng: 0 }; })))
            .then(() => { if (inSub === 'oqc') inOqcDrawChart(); });
        return; // chờ tải xong rồi tự gọi lại để vẽ
    }
    let canvas = document.getElementById('inOqcChart');
    if (!canvas) return;
    if (inOqcChartInst) { inOqcChartInst.destroy(); inOqcChartInst = null; }
    let labels = dates.map(d => d.slice(5).split('-').reverse().join('/'));
    let tyLe = dates.map(d => { let c = inOqcChartCacheByDate[d]; return c.kiem > 0 ? +(c.ng / c.kiem * 100).toFixed(2) : null; });
    const isLightMode = (document.documentElement.getAttribute('data-theme') === 'light');
    let axisColor = isLightMode ? '#44403c' : '#cbd5e1', gridColor = isLightMode ? 'rgba(68,64,60,0.1)' : 'rgba(255,255,255,0.08)';
    inOqcChartInst = new Chart(canvas, {
        type: 'line',
        data: { labels, datasets: [{ label: 'Tỷ lệ NG (%)', data: tyLe, borderColor: '#f87171', backgroundColor: 'rgba(248,113,113,0.15)', spanGaps: true, tension: 0.3, fill: true }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, ticks: { color: axisColor, callback: v => v + '%' }, grid: { color: gridColor } },
                x: { ticks: { color: axisColor }, grid: { display: false } }
            },
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => { let d = dates[ctx.dataIndex], c = inOqcChartCacheByDate[d]; return c.kiem > 0 ? `NG ${c.ng}/${c.kiem} SP – ${ctx.parsed.y}%` : 'Chưa có lượt kiểm'; } } }
            }
        }
    });
}

// ===================== OQC: TẢI ẢNH BÁO CÁO VIẾT TAY -> AI TỰ ĐỌC & ĐIỀN SẴN =====================
// Dùng lại hạ tầng AI đọc ảnh chung của js/dk-mo-rong.js (dkAiCfg/dkAnhNen/dkAiGoi – khóa API Claude/Gemini
// lưu ở Firebase system_config/ai_doc_anh, dùng chung toàn hệ thống QC). AI chỉ ĐIỀN SẴN vào 1 bảng tạm
// (inOqcAiRows) để người dùng đối chiếu lại với tờ giấy gốc rồi mới bấm "Nhập vào OQC" – không tự lưu thẳng
// lên Firebase, tránh sai số do AI đọc nhầm mà không ai kiểm lại.
let inOqcAiRows = null;      // mảng dòng AI đọc được, CHƯA lưu Firebase: {gio, maHang, slKiem, ok, ng, ghiChu}
let inOqcAiMeta = null;      // {ngayKiem, boPhan, nguoiKiem, ghiChuChung}

// LƯU Ý: prompt này CHỈ yêu cầu AI chép lại nguyên văn từng ô (transcribe thuần tuý), KHÔNG yêu cầu
// AI tự suy luận/áp quy tắc nghiệp vụ (lặp giờ, lặp ghi chú "nt", tách tên/mã, đổi "OK" -> 0...).
// Các quy tắc đó được xử lý bằng code JS ở inOqcAiChonAnh bên dưới. Lý do: với ảnh OQC (1 bảng nhiều
// dòng, chữ viết tay), yêu cầu AI vừa đọc vừa suy luận nghiệp vụ trong 1 lượt khiến model xử lý rất lâu
// (có lúc treo không phản hồi), trong khi tính năng đọc màn hình máy (dkAiPrompt) không bị vì không yêu
// cầu suy luận nghiệp vụ nhiều dòng như vậy. Tách bước giúp AI trả lời nhanh hơn nhiều.
function inOqcAiPrompt() {
    return `Bạn đọc ảnh chụp 1 tờ "BÁO CÁO KIỂM OQC HÀNG NGÀY" viết tay của xưởng in (in tampon), tiếng Việt. Tờ giấy có các ô "Ngày kiểm", "Bộ Phận", "Người kiểm", và 1 bảng gồm các cột: STT, Giờ kiểm, Tên sản phẩm / Mã SP, Số lượng kiểm, OK, NG, Ghi chú.

CHỈ CHÉP LẠI NGUYÊN VĂN từng ô cho mỗi dòng trong bảng, KHÔNG suy luận, KHÔNG tự điền thay, KHÔNG bỏ qua dòng nào – ô nào bỏ trống trên giấy thì trả về chuỗi rỗng "":
- "gio": nguyên văn ô Giờ kiểm của dòng đó (để "" nếu dòng đó không ghi giờ riêng).
- "sp": nguyên văn CẢ ô "Tên sản phẩm / Mã SP" của dòng đó (giữ nguyên dấu "/" và mọi ký tự, kể cả hậu tố trong ngoặc như "(Tai)").
- "sl_kiem": nguyên văn ô Số lượng kiểm (có thể là số hoặc chữ).
- "ok": nguyên văn ô OK (có thể là số hoặc chữ như "OK"/"ok").
- "ng": nguyên văn ô NG (có thể là số hoặc chữ).
- "ghi_chu": nguyên văn ô Ghi chú (kể cả khi chỉ viết tắt "nt" hoặc dấu nháy ", cứ chép đúng như vậy, không tự suy luận lặp lại).

Chỉ chép lại chữ/số ĐỌC RÕ RÀNG trên ảnh. Nếu không chắc chắn thì để trống ("") thay vì đoán.

Trả về DUY NHẤT một đối tượng JSON, không kèm chữ nào khác:
{"ngay_kiem": "<như viết trên giấy, vd DD/MM/YY>", "bo_phan": "<như trên giấy>", "nguoi_kiem": "<như trên giấy, hoặc rỗng nếu chữ ký không đọc được>", "rows": [{"gio": "...", "sp": "...", "sl_kiem": "...", "ok": "...", "ng": "...", "ghi_chu": "..."}], "ghi_chu_chung": "<ghi chú chung nếu có, hoặc rỗng>"}`;
}

// Chuẩn hóa ngày viết tay kiểu DD/MM/YY hoặc DD-MM-YYYY... về YYYY-MM-DD; trả '' nếu không nhận dạng được
function inOqcNgayChuan(s) {
    s = String(s || '').trim();
    let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (!m) return '';
    let [, d, mo, y] = m;
    if (y.length === 2) y = (parseInt(y, 10) > 70 ? '19' : '20') + y;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function inOqcAiChonAnh(input) {
    let files = [...(input.files || [])].slice(0, 6);
    input.value = '';
    if (!files.length || !checkAuthOrAlert()) return;
    if (typeof dkAiCfg === 'undefined' || !dkAiCfg || !dkAiCfg.key) {
        alert('⚠️ Chưa cài khóa API cho AI đọc ảnh. Bấm "⚙️ Khóa AI" để cài (làm 1 lần, dùng chung toàn hệ thống).');
        if (typeof dkAiCaiDat === 'function') dkAiCaiDat();
        return;
    }
    let tt = document.getElementById('inOqcAiTrangThai');
    let bao = (t, mau) => { if (tt) { tt.textContent = t; tt.style.color = mau || ''; } };
    let t0 = Date.now(), dem = null;
    try {
        bao(`⏳ Đang chuẩn bị ${files.length} ảnh...`);
        let tinPhu = '';
        if (typeof dkAiBaoTien !== 'undefined') dkAiBaoTien = t => { tinPhu = t; };
        dem = setInterval(() => bao(`⏳ AI (${dkAiCfg.loai} · ${dkAiCfg.model || ''}) đang đọc ${files.length} ảnh... ${Math.round((Date.now() - t0) / 1000)} giây` + (tinPhu ? ' · ' + tinPhu : '')), 1000);
        let anh = await Promise.all(files.map(dkAnhNen));
        let kq = await dkAiGoi(anh, inOqcAiPrompt());
        clearInterval(dem);
        let raw = kq.raw || {};
        let rows = Array.isArray(raw.rows) ? raw.rows : [];
        if (!rows.length) { bao('⚠️ AI không đọc được dòng nào từ ảnh. Thử chụp lại gần, rõ và đủ ánh sáng hơn.', '#f59e0b'); return; }
        // Các quy tắc nghiệp vụ dưới đây TRƯỚC ĐÂY bắt AI tự suy luận trong lúc đọc ảnh (lặp giờ, lặp ghi
        // chú "nt", tách tên/mã, đổi "OK" -> 0) – nay AI chỉ chép nguyên văn, code tự áp quy tắc để AI
        // trả lời nhanh hơn (xem ghi chú tại inOqcAiPrompt).
        let laChu0 = v => typeof v === 'string' && /^(ok|đạt|dat)$/i.test(v.trim());
        let laLapLaiGhiChu = v => typeof v === 'string' && /^(nt|"+|″+)$/i.test(v.trim());
        inOqcAiMeta = {
            ngayKiem: inOqcNgayChuan(raw.ngay_kiem),
            boPhan: String(raw.bo_phan || '').trim(),
            nguoiKiem: String(raw.nguoi_kiem || '').trim(),
            ghiChuChung: String(raw.ghi_chu_chung || '').trim()
        };
        let gioLienTruoc = '', ghiChuLienTruoc = '';
        inOqcAiRows = rows.map(r => {
            let gio = String(r.gio || '').trim();
            if (gio) gioLienTruoc = gio; else gio = gioLienTruoc;
            let sp = String(r.sp || '').trim();
            let [ten, ma] = sp.includes('/') ? sp.split('/').map(s => s.trim()) : [sp, ''];
            let ok = laChu0(r.ok) ? 0 : r.ok, ng = laChu0(r.ng) ? 0 : r.ng;
            let ghiChu = String(r.ghi_chu || '').trim();
            if (laLapLaiGhiChu(ghiChu)) ghiChu = ghiChuLienTruoc;
            else if (ghiChu) ghiChuLienTruoc = ghiChu;
            return {
                gio,
                maHang: [ten, ma].filter(Boolean).join(' / '),
                slKiem: (r.sl_kiem === '' || r.sl_kiem == null) ? '' : r.sl_kiem,
                ok: (ok === '' || ok == null) ? '' : ok,
                ng: (ng === '' || ng == null) ? '' : ng,
                ghiChu
            };
        });
        let giay = Math.round((Date.now() - t0) / 1000);
        bao(`✅ AI đã đọc ${inOqcAiRows.length} dòng sau ${giay} giây – đối chiếu lại với tờ giấy rồi bấm "Nhập vào OQC" bên dưới.`, '#10b981');
        inScheduleRender();
    } catch (e) {
        clearInterval(dem);
        console.warn('AI đọc ảnh OQC lỗi:', e);
        bao('❌ AI đọc ảnh lỗi: ' + (e && e.message), '#ef4444');
    }
}

function inOqcAiEdit(i, field, val) {
    if (!inOqcAiRows || !inOqcAiRows[i]) return;
    inOqcAiRows[i][field] = val;
    inScheduleRender();
}
function inOqcAiXoaDong(i) {
    if (!inOqcAiRows) return;
    inOqcAiRows.splice(i, 1);
    inScheduleRender();
}
function inOqcAiThemDong() {
    if (!inOqcAiRows) inOqcAiRows = [];
    inOqcAiRows.push({ gio: '', maHang: '', slKiem: '', ok: '', ng: '', ghiChu: '' });
    inScheduleRender();
}
function inOqcAiHuy() {
    inOqcAiRows = null; inOqcAiMeta = null;
    inScheduleRender();
}
function inOqcAiXacNhan() {
    if (!checkAuthOrAlert() || !inOqcAiRows || !inOqcAiRows.length) return;
    let m = inOqcAiMeta || {};
    if (m.ngayKiem && m.ngayKiem !== inDate()) {
        if (!confirm(`⚠️ Ngày kiểm AI đọc được trên giấy (${m.ngayKiem}) khác với Ngày đang chọn ở trên (${inDate()}).\nVẫn nhập các dòng này vào ngày/ca đang chọn (${inDate()} – ${inShift() === 'NGAY' ? 'Ca Ngày' : 'Ca Đêm'})?`)) return;
    }
    let hdr = inData.oqc?.header || {};
    if (!hdr.nguoiKiem && m.nguoiKiem) inWrite('oqc/header/nguoiKiem', m.nguoiKiem);
    let n = 0;
    inOqcAiRows.forEach(r => {
        if (!String(r.maHang || '').trim() && !String(r.gio || '').trim() && inNum(r.slKiem) == null && inNum(r.ng) == null) return; // bỏ dòng rỗng hoàn toàn
        let id = inId();
        inWrite(`oqc/rows/${id}`, {
            t: Date.now(), gio: r.gio || '', maHang: r.maHang || '',
            slKiem: inNum(r.slKiem), slNg: inNum(r.ng), nguoiKiem: '', ghiChu: r.ghiChu || ''
        });
        n++;
    });
    inOqcAiRows = null; inOqcAiMeta = null;
    inToast(`✅ Đã nhập ${n} lượt kiểm OQC từ ảnh vào ${inDate()} – ${inShift() === 'NGAY' ? 'Ca Ngày' : 'Ca Đêm'}.`);
    inScheduleRender();
}

function inOqcAiReviewHtml() {
    let m = inOqcAiMeta || {};
    let mism = inDate() && m.ngayKiem && inDate() !== m.ngayKiem;
    let html = `<div class="in-note mt-2">🤖 AI đọc được: Ngày kiểm <b>${inEsc(m.ngayKiem || '(không đọc được)')}</b>${mism ? ` <span class="text-danger fw-bold">⚠️ khác với Ngày đang chọn ở trên (${inEsc(inDate())}) – kiểm tra lại!</span>` : ''} · Bộ phận <b>${inEsc(m.boPhan || '')}</b> · Người kiểm <b>${inEsc(m.nguoiKiem || '(không đọc được)')}</b>${m.ghiChuChung ? ` · Ghi chú: ${inEsc(m.ghiChuChung)}` : ''}</div>
    <div class="table-responsive"><table class="table table-bordered align-middle text-center in-table mt-1" style="min-width:820px">
    <thead><tr><th>Giờ kiểm</th><th>Mã hàng kiểm tra</th><th>SL kiểm tra</th><th>SL NG</th><th>Ghi chú</th><th></th></tr></thead><tbody>`;
    inOqcAiRows.forEach((r, i) => {
        let slNum = inNum(r.slKiem), okNum = inNum(r.ok), ngNum = inNum(r.ng);
        let mismatch = (okNum != null && ngNum != null && slNum != null && Math.abs((okNum + ngNum) - slNum) > 0.001);
        html += `<tr class="${mismatch ? 'in-row-bad' : ''}">
            <td><input type="text" class="form-control form-control-sm in-w95" value="${inEsc(r.gio)}" style="outline:2px solid #f59e0b;" onchange="inOqcAiEdit(${i},'gio',this.value)"></td>
            <td><input type="text" class="form-control form-control-sm in-w160" value="${inEsc(r.maHang)}" style="outline:2px solid #f59e0b;" onchange="inOqcAiEdit(${i},'maHang',this.value)"></td>
            <td><input type="number" min="0" class="form-control form-control-sm in-w80" value="${inEsc(r.slKiem)}" style="outline:2px solid #f59e0b;" onchange="inOqcAiEdit(${i},'slKiem',this.value)"></td>
            <td><input type="number" min="0" class="form-control form-control-sm in-w80" value="${inEsc(r.ng)}" style="outline:2px solid #f59e0b;" onchange="inOqcAiEdit(${i},'ng',this.value)">${mismatch ? `<div class="small text-danger fw-bold">AI đọc OK=${inEsc(r.ok)} – OK+NG≠SL?</div>` : ''}</td>
            <td><input type="text" class="form-control form-control-sm in-w160" value="${inEsc(r.ghiChu)}" style="outline:2px solid #f59e0b;" onchange="inOqcAiEdit(${i},'ghiChu',this.value)"></td>
            <td><button type="button" class="in-mini in-del" onclick="inOqcAiXoaDong(${i})" title="Bỏ dòng này">🗑</button></td>
        </tr>`;
    });
    html += `</tbody></table></div>
    <div class="d-flex gap-2 flex-wrap mt-1">
        <button type="button" class="btn btn-sm btn-3d-emerald px-3" onclick="inOqcAiXacNhan()">✅ Nhập ${inOqcAiRows.length} dòng vào OQC (ca đang chọn)</button>
        <button type="button" class="btn btn-sm btn-outline-info rounded-pill px-3" onclick="inOqcAiThemDong()">➕ Thêm dòng (nếu AI bỏ sót)</button>
        <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" onclick="inOqcAiHuy()">✖ Bỏ qua, không nhập</button>
    </div>`;
    return html;
}

// ---------- P5 DỪNG MÁY ----------
function inRenderP5() {
    let rows = inRows(inData.p5);
    let html = `
    <div class="in-note">Có lỗi là <b>DỪNG MÁY</b>, treo THẺ ĐỎ (QC dừng không cần xin phép; chỉ QC được gỡ thẻ đỏ). Gom riêng hàng in từ lần kiểm đạt gần nhất, dán tem đỏ. Chỉ chạy lại khi mẫu đầu đạt. Hàng giữ lại: <b>chỉ Phòng Chất lượng</b> quyết định trong 24 giờ.</div>
    <div class="in-head"><button type="button" class="btn btn-sm btn-3d-ruby px-3 ms-auto" data-act="addP5">🛑 Phiếu dừng máy mới</button></div>`;
    if (!rows.length) html += `<div class="in-empty">Ca này chưa có lần dừng máy nào.</div>`;
    rows.slice().reverse().forEach(([id, r]) => {
        let c = inP5Calc(r), p = `p5/${id}`;
        let chk = (sub, list) => list.map(([k, t]) => `<label class="in-cb"><input type="checkbox" data-p="${p}/${sub}/${k}" ${(r[sub] || {})[k] ? 'checked' : ''}> ${t}</label>`).join('');
        html += `<div class="in-card ${c.cls}">
        <div class="in-card-h">
            <div class="d-flex flex-wrap gap-2 align-items-center">
                <label>Giờ dừng ${inInput(p + '/gioDung', r.gioDung, { type: 'time', cls: 'in-w95' })}</label>
                <label>Máy số ${inInput(p + '/may', r.may, { cls: 'in-w60' })}</label>
                <label>Mã hàng ${inInput(p + '/maHang', r.maHang, { cls: 'in-w110' })}</label>
                <label>Màu ${inInput(p + '/mau', r.mau, { cls: 'in-w100' })}</label>
            </div>
            <div class="d-flex align-items-center gap-2"><span class="in-status ${c.cls}">${c.status}</span>
            <button type="button" class="in-mini" data-act="zaloP5" data-path="${p}" title="Gửi cảnh báo Zalo">💬 Báo Zalo${r.zalo ? ' ✓' : ''}</button>${inDel(p, 'phiếu dừng máy')}</div>
        </div>
        <div class="in-grid">
            <div class="in-k">Phát hiện khi</div><div>${inSelect(p + '/phatHien', r.phatHien, IN_P5_PHATHIEN, { cls: 'in-w160' })}</div>
            <div class="in-k">Lỗi gì</div><div class="d-flex flex-wrap gap-2 align-items-center">${chk('loi', IN_P5_LOI)} ${inInput(p + '/loiKhac', r.loiKhac, { cls: 'in-w160', ph: 'Khác…' })}</div>
            <div class="in-k">Hàng giữ lại<br><span class="small opacity-75">(từ lần kiểm đạt gần nhất)</span></div>
            <div class="d-flex flex-wrap gap-3 align-items-center"><label>Số lượng ${inInput(p + '/slGiu', r.slGiu, { type: 'number', cls: 'in-w80' })}</label><label>Để ở ${inInput(p + '/deO', r.deO, { cls: 'in-w140' })}</label><label class="in-cb"><input type="checkbox" data-p="${p}/temDo" ${r.temDo ? 'checked' : ''}> Đã dán tem đỏ</label></div>
            <div class="in-k">Nguyên nhân tìm được</div><div class="d-flex flex-wrap gap-2 align-items-center">${chk('nn', IN_P5_NN)} ${inInput(p + '/nnKhac', r.nnKhac, { cls: 'in-w160', ph: 'Khác…' })}</div>
            <div class="in-k">Đã sửa gì</div><div>${inInput(p + '/daSua', r.daSua, { cls: 'w-100' })}</div>
            <div class="in-k">Làm lại mẫu đầu (P3)</div><div class="d-flex flex-wrap gap-3 align-items-center"><label>Giờ ${inInput(p + '/p3Gio', r.p3Gio, { type: 'time', cls: 'in-w95' })}</label><label>Kết quả ${inSelect(p + '/p3Kq', r.p3Kq, [['DAT', '✓ Đạt'], ['CHUA', '✗ Chưa đạt']], { cls: 'in-w130 ' + (r.p3Kq === 'DAT' ? 'in-good' : r.p3Kq === 'CHUA' ? 'in-bad' : '') })}</label></div>
            <div class="in-k">QC gỡ thẻ đỏ</div><div>${inSign(r.goTheDo, 'goTheDo', p + '/goTheDo', r.p3Kq === 'DAT', '🟥 QC gỡ thẻ đỏ – cho máy chạy lại', 'Chỉ gỡ khi mẫu đầu làm lại ĐẠT')}</div>
            <div class="in-k">Phòng Chất lượng quyết định hàng giữ lại</div>
            <div class="d-flex flex-wrap gap-3 align-items-center"><label>Dùng được ${inInput(p + '/qd/dung', r.qd?.dung, { type: 'number', cls: 'in-w80' })}</label><label>Tẩy in lại ${inInput(p + '/qd/tay', r.qd?.tay, { type: 'number', cls: 'in-w80' })}</label><label>Hủy ${inInput(p + '/qd/huy', r.qd?.huy, { type: 'number', cls: 'in-w80' })}</label><label>Người quyết định ${inInput(p + '/qd/by', r.qd?.by, { cls: 'in-w140', ph: 'Phòng CL' })}</label>
            ${(() => { let g = inNum(r.slGiu), t = (inNum(r.qd?.dung) || 0) + (inNum(r.qd?.tay) || 0) + (inNum(r.qd?.huy) || 0); return g && t && g !== t ? `<span class="in-tag ng">Tổng ${t} ≠ SL giữ ${g}</span>` : ''; })()}</div>
        </div></div>`;
    });
    return html;
}

// ---------- QUY TRÌNH (tham chiếu) ----------
function inRenderQt() {
    let qt = [
        ['CB-01 Mực', 'Xưởng dùng MỰC KHÁCH HÀNG PHA SẴN – không pha mực tại xưởng. Cốc mực phải có nhãn: màu / mã mực, giờ pha, HẠN (+4 giờ). Hết hạn → không cấp, đổ can thu hồi.'],
        ['CB-02 Cấp mực & khi mực đặc', 'Thợ in không tự lấy / pha mực · chỉ cấp cốc còn hạn · mực cũ đổ can thu hồi RIÊNG, cấm đổ vào cốc mới · tại máy KHÔNG có can nước · mực đặc: tổ trưởng châm 1 lọ, gạch 1 vạch, tối đa 3 lần rồi thay cốc · in thử 3 sp sau mỗi lần châm.'],
        ['CB-03 Đổi mã hàng – kiểm hàng đầu tiên', 'Mỗi lần đổi mã: lập phiếu BM-IN-01 → ① kỹ thuật viên chuẩn bị, lắp đặt đủ từng bước in theo deco, đếm nét → ② tổ trưởng tự đếm lại nét → ③ QC kiểm 5 SP đầu, sấy – nguội – thử băng keo → ĐẠT mới chạy đại trà. Không đạt → trả kỹ thuật viên làm lại.'],
        ['CB-04 In loạt – sấy – QC đi kiểm', 'Đeo găng cả ca · 30 phút soi nét 1 lần · KHÔNG tự chỉnh áp lực, KHÔNG để can nước, KHÔNG chạm tay chỗ in · xếp khay 1 lớp, sấy: PVC dẻo 50–55 °C, PVC cứng / ABS 55–60 °C, 20–30 phút, nguội ≥ 30 phút · QC đi kiểm theo khung giờ cố định: ca ngày 08:00, 13:15, 16:00 · ca đêm 20:00, 01:15, 04:00 (P4).'],
        ['CB-06 Kiểm hàng & xuất', 'Chỉ hàng khô đủ 24 giờ và QC kiểm đạt (CS-IN-06) mới đóng gói, xuất · kho kiểm phiếu QC đạt, đủ 24 giờ, đúng số lượng (CS-IN-07).']
    ];
    return `<div class="in-note">Tóm tắt bộ quy trình Giai đoạn 1 – Cơ bản (GD1_Co_ban_xuong_in). Mục tiêu: cả xưởng làm đều 5 việc gốc trước khi chuyển Giai đoạn 2.</div>
    ${qt.map(([t, d]) => `<div class="in-panel mb-2"><div class="in-panel-h">${t}</div><div>${d}</div></div>`).join('')}`;
}

// ===================== SỰ KIỆN =====================
function inScheduleRender() { setTimeout(renderTabIn, 0); }

function inOnChange(e) {
    let el = e.target;
    if (el.dataset.pick) { // P2: chọn cốc từ P1
        let base = el.dataset.pick, cid = el.value;
        inWrite(base + '/cocId', cid || null);
        let cup = cid ? inData.p1?.rows?.[cid] : null;
        if (cup) { inWrite(base + '/mau', cup.mau || ''); inWrite(base + '/gioPha', cup.gioPha || ''); }
        inScheduleRender(); return;
    }
    let p = el.getAttribute('data-p');
    if (!p) return;
    // Khóa SỬA cho vòng P4 đã quá khung giờ (xem inP4RoundLocked) – input đã render readonly,
    // chặn thêm ở đây để không ghi đè nếu readonly bị qua mặt (vd. tự fill, kéo-thả).
    let r4 = p.match(/^p4\/rounds\/([^/]+)\//);
    if (r4 && inP4RoundLocked(r4[1])) {
        inToast(`🔒 Vòng ${r4[1]} đã quá khung giờ và đã có kết quả – khóa, không thể sửa.`, true);
        inScheduleRender();
        return;
    }
    let v = el.type === 'checkbox' ? el.checked : el.value.trim();
    inWrite(p, v);
    // Ghi nhận thời điểm QC ký mẫu đầu bị mất hiệu lực khi kết quả 5 sp thay đổi về NG
    inScheduleRender();
}

function inOnClick(e) {
    let b = e.target.closest('[data-act]');
    if (!b || !document.getElementById('inRoot').contains(b)) return;
    let act = b.dataset.act, path = b.dataset.path, v = b.dataset.v;
    if (!checkAuthOrAlert()) return;
    let t = Date.now();
    // Khóa SỬA cho vòng P4 đã quá khung giờ (nhưng luôn cho phép XEM – xem case 'round' bên dưới
    // và inP4RoundLocked()). Chặn trước mọi thao tác ghi dữ liệu vào đúng vòng đang khóa, dù thao
    // tác lấy path (ô máy trong bảng) hay dùng inP4Round hiện tại (nút đầu vòng / nút cuối bảng).
    {
        let p4EditActsWithPath = ['cyc', 'cycNg', 'now', 'clr', 'unsign', 'del'];
        let p4EditActsOnRound = ['addP4', 'p4Prev', 'p4FromP3', 'p4AllOk'];
        let lockedRd = null;
        if (p4EditActsOnRound.includes(act)) lockedRd = inP4Round;
        else if (path && p4EditActsWithPath.includes(act)) { let r4 = path.match(/^p4\/rounds\/([^/]+)\//); if (r4) lockedRd = r4[1]; }
        if (lockedRd && inP4RoundLocked(lockedRd)) {
            inToast(`🔒 Vòng ${lockedRd} đã quá khung giờ và đã có kết quả – khóa, không thể sửa. Chuyển sang vòng đang đến hạn để nhập.`, true);
            return;
        }
    }
    switch (act) {
        case 'sub': inSub = v; break;
        case 'round': inP4Round = v; break;
        case 'cyc': {
            let cur = inGet(path);
            inWrite(path, !cur ? 'OK' : cur === 'OK' ? 'NG' : null);
            let r4 = path.match(/^p4\/rounds\/([^/]+)\//);
            if (r4) { let R = inData.p4?.rounds?.[r4[1]] || {}; if (!R.qc) inWrite(`p4/rounds/${r4[1]}/qc`, inUser()); if (!R.gio) inWrite(`p4/rounds/${r4[1]}/gio`, inNowHM()); }
            // Mẫu đầu: nếu 5 sp / chuẩn bị đổi sang NG sau khi QC đã ký → hủy chữ ký
            let m = path.match(/^p3\/([^/]+)\/(a|b)\//);
            if (m && inGet(path) === 'NG' && inGet(`p3/${m[1]}/qcKy`)) { inWrite(`p3/${m[1]}/qcKy`, null); inToast('Mẫu đầu có mục ✗ – chữ ký QC đã bị hủy, phải ký lại.', true); }
            break;
        }
        case 'cycNg': {
            // P4 QC đi kiểm: chỉ 2 trạng thái trống ↔ NG. Máy đạt để trống, không cần bấm OK –
            // các ô còn trống sẽ được đánh OK tự động khi bấm "Hoàn thành vòng kiểm" (xem 'p4AllOk').
            let cur = inGet(path);
            inWrite(path, cur === 'NG' ? null : 'NG');
            let r4 = path.match(/^p4\/rounds\/([^/]+)\//);
            if (r4) { let R = inData.p4?.rounds?.[r4[1]] || {}; if (!R.qc) inWrite(`p4/rounds/${r4[1]}/qc`, inUser()); if (!R.gio) inWrite(`p4/rounds/${r4[1]}/gio`, inNowHM()); }
            break;
        }
        case 'now': inWrite(path, inNowHM()); break;
        case 'clr': inWrite(path, null); break;
        case 'unsign': if (confirm('Hủy chữ ký này?')) inWrite(path, null); break;
        case 'del': if (confirm(`Xóa ${b.dataset.what}?`)) inWrite(path, null); break;
        case 'addP1': inWrite(`p1/rows/${inId()}`, { t, gioPha: inNowHM(), nhua: 'PVC', nguoi: inData.p1?.header?.nguoiPha || '' }); break;
        case 'qcP1': inWrite(path + '/qc', inStamp()); inWrite(path + '/qcKq', v); if (v === 'SAI') inToast('QC cân lại SAI → đổ bỏ cốc, pha lại, nhắc người pha.', true); break;
        case 'addP2': inWrite(`p2/rows/${inId()}`, { t, gioCap: inNowHM(), nguoiCap: inData.p2?.header?.nguoiCap || '' }); break;
        case 'addOqc': inWrite(`oqc/rows/${inId()}`, { t, gio: inNowHM(), nguoiKiem: inData.oqc?.header?.nguoiKiem || '' }); break;
        case 'addP3': inWrite(`p3/${inId()}`, { t, lyDo: inRows(inData.p3).length ? '' : 'Đầu ca' }); break;
        case 'allOk': {
            let b0 = {}; IN_P3_CRIT.forEach((_, ci) => { b0[ci] = { 0: 'OK', 1: 'OK', 2: 'OK', 3: 'OK', 4: 'OK' }; });
            inWrite(path + '/b', b0); break;
        }
        case 'signP3': inWrite(path, inStamp()); inToast('✅ QC đã ký – cho phép chạy loạt. Hàng loạt vào xe THẺ VÀNG.'); break;
        case 'goTheVang': inWrite(path, inStamp()); break;
        case 'goTheDo': inWrite(path, inStamp()); inToast('✅ Đã gỡ thẻ đỏ – máy chạy lại.'); break;
        case 'p5FromP3': {
            let r = inGet(path) || {}, id = inId();
            inWrite(`p5/${id}`, { t, gioDung: inNowHM(), may: r.may || '', maHang: r.maHang || '', mau: r.mau || '', phatHien: 'Mẫu đầu', loi: { bangKeo: true }, p3Ref: path });
            inWrite(path + '/p5Id', id);
            inSub = 'p5'; inZaloP5(`p5/${id}`, true); break;
        }
        case 'addP4': inWrite(`p4/rounds/${inP4Round}/rows/${inId()}`, { t }); break;
        case 'p4Prev': {
            let rounds = IN_ROUNDS[inShift()], idx = rounds.indexOf(inP4Round);
            let src = null;
            for (let i = idx - 1; i >= 0 && !src; i--) { let rr = inRows(inData.p4?.rounds?.[rounds[i]]?.rows); if (rr.length) src = rr; }
            if (!src) { inToast('Không có vòng trước nào có danh sách máy.', true); break; }
            inP4AddMachines(src.map(([, r]) => ({ may: r.may, maHang: r.maHang })));
            break;
        }
        case 'p4FromP3': {
            let list = [], seen = {};
            if (typeof dmPhieu !== 'undefined') Object.values(dmPhieu || {}).forEach(p => { if (p && p.may && p.kl === 'DAT') seen[p.may] = { may: p.may, maHang: p.ma }; });
            Object.values(seen).forEach(x => list.push(x));
            if (!list.length) { inToast('Chưa có phiếu đổi mã đạt nào ghi máy in số.', true); break; }
            inP4AddMachines(list); break;
        }
        case 'p4AllOk': {
            let rd = inP4Round;
            inRows(inData.p4?.rounds?.[rd]?.rows).forEach(([id, r]) => IN_P4_COLS.forEach(([k]) => { if (!r[k]) inWrite(`p4/rounds/${rd}/rows/${id}/${k}`, 'OK'); }));
            let R = inData.p4?.rounds?.[rd] || {};
            if (!R.qc) inWrite(`p4/rounds/${rd}/qc`, inUser());
            if (!R.gio) inWrite(`p4/rounds/${rd}/gio`, inNowHM());
            inToast(`✅ Đã hoàn thành vòng ${rd} – các máy còn để trống đã được đánh OK.`);
            break;
        }
        case 'p5FromP4': {
            let r = inGet(path) || {}, id = inId();
            let loi = {}; if (r.c4 === 'NG') loi.matNet = true; if (r.c5 === 'NG') loi.bangKeo = true;
            let nn = {}; if (r.c1 === 'NG' || r.c2 === 'NG') nn.muc = true;
            let ng = IN_P4_COLS.filter(([k]) => r[k] === 'NG').map(([, t]) => t).join('; ');
            inWrite(`p5/${id}`, { t, gioDung: inNowHM(), may: r.may || '', maHang: r.maHang || '', phatHien: 'QC đi kiểm', loi, nn, loiKhac: (r.c1 === 'NG' || r.c2 === 'NG') ? ng : '' });
            inWrite(path + '/p5Id', id);
            inSub = 'p5'; inZaloP5(`p5/${id}`, true); break;
        }
        case 'addP5': inWrite(`p5/${inId()}`, { t, gioDung: inNowHM() }); break;
        case 'zaloP5': inZaloP5(path, false); break;
    }
    renderTabIn();
}

function inP4AddMachines(list) {
    let have = {}; inRows(inData.p4?.rounds?.[inP4Round]?.rows).forEach(([, r]) => { if (r.may) have[r.may] = 1; });
    let n = 0, t = Date.now();
    list.forEach((x, i) => { if (x.may && !have[x.may]) { inWrite(`p4/rounds/${inP4Round}/rows/${inId()}`, { t: t + i, may: x.may, maHang: x.maHang || '' }); n++; } });
    inToast(n ? `Đã thêm ${n} máy vào vòng ${inP4Round}.` : 'Các máy đã có sẵn trong vòng này.');
}

async function inZaloP5(path, auto) {
    let r = inGet(path) || {};
    let loi = IN_P5_LOI.filter(([k]) => (r.loi || {})[k]).map(([, t]) => t);
    if (r.loiKhac) loi.push(r.loiKhac);
    let msg = `🛑 XƯỞNG IN – DỪNG MÁY ${r.may || '?'}\n📅 ${inDate()} ${inShift() === 'NGAY' ? 'Ca Ngày' : 'Ca Đêm'} · ${r.gioDung || inNowHM()}\n📦 Mã hàng: ${r.maHang || '-'} · Màu: ${r.mau || '-'}\n🔎 Phát hiện: ${r.phatHien || '-'}\n❌ Lỗi: ${loi.join(', ') || '-'}\n👤 QC: ${inUser()}\n➡️ Treo thẻ đỏ, giữ hàng từ lần kiểm đạt gần nhất.`;
    if (typeof sendZaloAlert !== 'function') return;
    let ok = await sendZaloAlert(msg, inDate());
    if (ok) { inWrite(path + '/zalo', inNowHM()); inToast('💬 Đã gửi cảnh báo Zalo.'); if (!auto) renderTabIn(); }
    else if (!auto) inToast('Không gửi được Zalo (chưa cài webhook?).', true);
}

// ===================== XUẤT EXCEL =====================
function exportTabInExcel() {
    if (typeof XLSX === 'undefined') { alert('Chưa tải được thư viện Excel.'); return; }
    let wb = XLSX.utils.book_new();
    let ca = inShift() === 'NGAY' ? 'Ca Ngày' : 'Ca Đêm';
    let head = t => [[t], [`Ngày: ${inDate()} · ${ca}`], []];
    let add = (name, aoa) => { let ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = (aoa[3] || []).map(() => ({ wch: 16 })); XLSX.utils.book_append_sheet(wb, ws, name); };
    let yn = v => v === 'OK' ? '✓' : v === 'NG' ? '✗' : '';
    let dmTxt = (rd, r) => { let d = inP4DoiMa(rd, r); return !d ? '' : d.loai === 'dau' ? 'Lần đầu' : d.loai === 'giu' ? 'Giữ mã' : d.loai === 'ok' ? `Đổi mã (trước: ${d.truoc.ma}) – có BM-IN-01 đạt` : `VI PHẠM: đổi mã (trước: ${d.truoc.ma}) – ${d.phieu ? 'phiếu BM-IN-01 chưa đạt' : 'không có phiếu BM-IN-01'}`; };
    let p4 = [['Vòng', 'QC', 'Máy số', 'Mã hàng', 'Đổi mã? (so lần trước)', ...IN_P4_COLS.map(([, t]) => t), 'KẾT QUẢ', 'Ghi chú']];
    IN_ROUNDS[inShift()].forEach(rd => { let R = inData.p4?.rounds?.[rd] || {}; inRows(R.rows).forEach(([, r]) => p4.push([rd, R.qc || '', r.may || '', r.maHang || '', dmTxt(rd, r), ...IN_P4_COLS.map(([k]) => r[k] || ''), inP4Calc(r), r.ghiChu || ''])); });
    add('P4 QC di kiem', head('P4 · PHIẾU QC ĐI KIỂM THEO KHUNG GIỜ CỐ ĐỊNH').concat(p4));
    add('OQC', head('OQC · KIỂM HÀNG XUẤT').concat([['STT', 'Giờ kiểm', 'Mã hàng kiểm tra', 'SL kiểm tra', 'SL NG', 'Tỷ lệ NG (%)', 'Người kiểm', 'Ghi chú']],
        inRows(inData.oqc?.rows).map(([, r], i) => { let tl = inOqcCalc(r); return [i + 1, r.gio || '', r.maHang || '', r.slKiem || '', r.slNg || '', tl == null ? '' : +tl.toFixed(2), r.nguoiKiem || '', r.ghiChu || '']; })));
    XLSX.writeFile(wb, `Xuong_In_${inDate()}_${inShift()}.xlsx`);
}

// ===================== GẮN SỰ KIỆN =====================
document.addEventListener('DOMContentLoaded', () => {
    let root = document.getElementById('inRoot');
    if (!root) return;
    root.addEventListener('change', inOnChange);
    root.addEventListener('click', inOnClick);
    root.addEventListener('focusout', () => setTimeout(() => {
        let ae = document.activeElement;
        if (inPendingRender && !(ae && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName))) renderTabIn();
    }, 50));
});
