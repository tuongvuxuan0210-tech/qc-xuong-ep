/**
 * QC System - PHÊ DUYỆT TRƯỞNG QC + TRƯỞNG SẢN XUẤT (yêu cầu audit Mattel 16/12/2026)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Các biểu cần 2 chữ ký duyệt sau khi QC kiểm trên phần mềm:
 *   - BM-QC-02  Kiểm hàng đầu tiên (Tab 1)       – duyệt theo từng phiếu, CỔNG SẢN XUẤT
 *   - HT-Z-QR-08 Điều kiện ép (Tab 4)            – duyệt theo từng lần QC xác nhận (máy + ca + khuôn), CỔNG SẢN XUẤT
 *   - BM-QC-03  SP ép định kỳ 2h (Tab 2)         – Chủ quản QC + Chủ quản SX ký xem xét theo ca + xưởng (không phải cổng)
 *   (BM-QC-06 Trộn liệu thuộc phần mềm MixControl, không nằm trong app này.)
 *
 * Luồng: QC lưu phiếu → app xếp tin Zalo "chờ duyệt" (gọi tên người duyệt của xưởng) → Chủ quản QC / Chủ quản SX
 * mở "✍️ Phê duyệt" trên bất kỳ máy nào, chọn tên + nhập MÃ PIN CÁ NHÂN → Duyệt / Từ chối.
 * Đủ 2 duyệt → Zalo "🟢 ĐƯỢC SẢN XUẤT". Nếu Admin bật "Bắt buộc duyệt trước SX": máy chưa đủ duyệt thì
 * Tab 2 (kiểm 2h) bị khóa giống như chưa kiểm hàng đầu tiên, và bảng trạng thái hiện 🔴 CHƯA ĐƯỢC SX.
 * QC kiểm lại / sửa phiếu → các chữ ký cũ mất hiệu lực, phải duyệt lại.
 *
 * Vì tài khoản đăng nhập dùng chung theo xưởng (QCX1/QCX2), người duyệt được xác thực bằng PIN cá nhân
 * (lưu dạng băm SHA-256, không lưu PIN gốc).
 *
 * Firebase:
 *   qc_phe_duyet_v1/nguoi/{id}   = { ten, vaiTro: 'QC'|'SX', xuong: 'ALL'|'X1'|'X2', pin (băm), ngung, taoLuc }
 *   qc_phe_duyet_v1/cfg          = { batBuoc: bool, batDau: 'YYYY-MM-DD', capNhatBoi, capNhatLuc }
 *   qc_phe_duyet_v1/bm03/{date}/{Ngay|Dem}_{X1|X2}/{QC|SX} = chữ ký
 *   qc_fai_v1/{date}/{id}/duyet/{QC|SX}                      = chữ ký (BM-QC-02)
 *   qc_dk_ep_check_v1/{date}/M{m}_{ca}/{khuôn}/duyet/{QC|SX} = chữ ký (HT-Z-QR-08)
 *   Chữ ký = { ketQua: 'duyet'|'tu_choi', ten, nguoiId, vaiTro, luc, yKien, email }
 */

const PD_PATH = 'qc_phe_duyet_v1';
const PD_VAI_TRO = { QC: 'Chủ quản QC', SX: 'Chủ quản sản xuất', KT: 'IQC kiểm tra' };
// KT = nhân viên QC/IQC kiểm tra: KHÔNG ký duyệt, chỉ khai báo họ tên đầy đủ để con dấu "Đã kiểm" hiện đúng tên
// (QC gõ tên ngắn "Hà" khi lưu phiếu -> hiện "Nguyễn Thị Hà"). Ô đầu tiên của mẫu chữ ký.
const PD_LOAI = {
    FAI: { ma: 'BM-QC-02', ten: 'Kiểm hàng đầu tiên', cong: true },
    DK: { ma: 'HT-Z-QR-08', ten: 'Điều kiện ép', cong: true },
    H2: { ma: 'BM-QC-03', ten: 'SP ép định kỳ 2h', cong: false }
};
const PD_NHAC_PHUT = 30;
// 17/12 anh Tưởng: TẠM THỜI chỉ áp dụng phê duyệt cho XƯỞNG 2 (QC Hà đang kiểm). Xưởng 1 giữ như cũ
// (chưa đủ năng lực vận hành theo hệ thống). Muốn mở cho X1: Admin bật trong "Người duyệt & cài đặt"
// (lưu ở qc_phe_duyet_v1/cfg.xuongApDung = ['X1','X2']) – không cần sửa code.
const PD_XUONG_MAC_DINH = ['X2'];
function pdXuongApDung() { let x = pdCfg && pdCfg.xuongApDung; return Array.isArray(x) && x.length ? x : PD_XUONG_MAC_DINH; }
function pdApDungXuong(xuong) { return pdXuongApDung().includes(xuong); }
function pdApDungMay(m) { return pdApDungXuong(pdXuongMay(m)); }   // chờ duyệt quá 30 phút -> nhắc lại 1 lần

let pdNguoi = {};
let pdCfg = { batBuoc: false };
let pdBound = false;
let pdNgay = {};          // date -> { fai: {...}, dk: {...}, bm03: {...} } (realtime)
let pdNgheNgay = {};
let pdDangDuyet = null;
let pdTimer = null, pdBusy = false;

function pdNguoiDs() { return Object.keys(pdNguoi || {}).map(id => Object.assign({ id }, pdNguoi[id])).filter(n => n && n.ten && !n.ngung); }
function pdXuongMay(m) { return (parseInt(m) || 0) >= 11 ? 'X1' : 'X2'; }
// Tên đầy đủ của người kiểm: khớp tên gõ (vd "Hà") với tên ngắn / họ tên của người khai báo vai trò KT
function pdTenDayDu(ten) {
    let t = String(ten || '').trim(), k = t.toLowerCase();
    if (!t) return '';
    let n = pdNguoiDs().find(x => x.vaiTro === 'KT' && (String(x.tenNgan || '').trim().toLowerCase() === k || String(x.ten).trim().toLowerCase() === k));
    return n ? n.ten : t;
}
function pdNguoiCua(vaiTro, xuong) { return pdNguoiDs().filter(n => n.vaiTro === vaiTro && (n.xuong === 'ALL' || !n.xuong || n.xuong === xuong)); }
function pdCaKey(ca) { return String(ca).includes('Đêm') ? 'Dem' : 'Ngay'; }
function pdEmail() { return (typeof currentUser !== 'undefined' && currentUser && currentUser.email) || ''; }
function pdLaAdmin() { return typeof pqLaAdmin === 'function' ? (pqLaAdmin() || !pqCoAdmin()) : true; }
async function pdBam(id, pin) {
    let buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`haitan-qc|${id}|${String(pin).trim()}`));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function pdDuDuyet(duyet) { return !!(duyet && duyet.QC && duyet.QC.ketQua === 'duyet' && duyet.SX && duyet.SX.ketQua === 'duyet'); }
function pdCoTuChoi(duyet) { return !!(duyet && ((duyet.QC && duyet.QC.ketQua === 'tu_choi') || (duyet.SX && duyet.SX.ketQua === 'tu_choi'))); }

// ===================== KHỞI ĐỘNG / NGHE DỮ LIỆU =====================
function pdKhoiDong() {
    if (typeof db === 'undefined' || !db) return;
    pdVeThanh();
    if (pdBound) { pdNgheCaHienTai(); return; }
    pdBound = true;
    db.ref(`${PD_PATH}/nguoi`).on('value', s => { pdNguoi = s.val() || {}; pdVeLai(); });
    db.ref(`${PD_PATH}/cfg`).on('value', s => { pdCfg = s.val() || { batBuoc: false }; pdVeLai(); });
    pdNgheCaHienTai();
    if (!pdTimer) pdTimer = setInterval(() => { pdNgheCaHienTai(); pdNhacTick(); pdVeThanh(); }, 120000);
}
function pdStop() {
    if (typeof db !== 'undefined' && db) {
        try { db.ref(`${PD_PATH}/nguoi`).off(); db.ref(`${PD_PATH}/cfg`).off(); } catch (e) {}
        Object.keys(pdNgheNgay).forEach(d => { try { pdNgheNgay[d].forEach(r => r.off()); } catch (e) {} });
    }
    pdNgheNgay = {}; pdNgay = {}; pdBound = false;
    if (pdTimer) { clearInterval(pdTimer); pdTimer = null; }
    let t = document.getElementById('pdThanh'); if (t) t.remove();
}
// Nghe ngày làm việc hiện tại + ngày trước (ca đêm hôm qua chưa duyệt vẫn hiện)
function pdNgheCaHienTai() {
    let ht = dkCaHienTai(), d0 = new Date(ht.batDau); d0.setDate(d0.getDate() - 1);
    [ht.date, dkISO(d0)].forEach(pdNghe);
}
function pdNghe(date) {
    if (!date || pdNgheNgay[date] || !db) return;
    pdNgay[date] = pdNgay[date] || { fai: null, dk: null, bm03: null };
    let refs = [
        [db.ref(`${FAI_PATH}/${date}`), 'fai'], [db.ref(`${DK_PATH_CHECK}/${date}`), 'dk'], [db.ref(`${PD_PATH}/bm03/${date}`), 'bm03']
    ];
    refs.forEach(([r, k]) => r.on('value', s => { pdNgay[date][k] = s.val() || {}; pdVeLai(); }, e => console.warn('pd nghe', k, e)));
    pdNgheNgay[date] = refs.map(x => x[0]);
}
let pdVeHen = null;
function pdVeLai() {
    clearTimeout(pdVeHen);
    pdVeHen = setTimeout(() => {
        pdVeThanh();
        if (document.getElementById('pdModal') && document.getElementById('pdModal').classList.contains('show')) pdVeBang();
        if (typeof faiRender === 'function') try { faiRender(); } catch (e) {}
        if (typeof dkRender === 'function') try { dkRender(); } catch (e) {}
        if (typeof debouncedRenderTab2 === 'function') try { debouncedRenderTab2(); } catch (e) {}
    }, 300);
}

// ===================== DANH SÁCH VIỆC CHỜ DUYỆT =====================
function pdDsViec() {
    let ds = [];
    Object.keys(pdNgay).sort().reverse().forEach(date => {
        let o = pdNgay[date] || {};
        Object.keys(o.fai || {}).forEach(id => {
            let r = o.fai[id];
            if (!r || r.daXoa || r.trangThai !== 'dat' || !r.may) return;
            ds.push({ loai: 'FAI', date, id, ca: r.ca, m: parseInt(r.may), mold: r.moldId || '', duyet: r.duyet || {},
                qc: (r.qc && r.qc.nguoiKiem) || '', luc: (r.qc && r.qc.kiemLuc) || r.taoLuc || 0, kq: 'ĐẠT',
                moTa: `${r.soPhieu || ''} · ${(r.sx && (r.sx.tenSP || r.sx.maSP)) || ''}` });
        });
        Object.keys(o.dk || {}).forEach(k => {
            let grp = o.dk[k] || {};
            Object.keys(grp).forEach(mk => {
                let r = grp[mk];
                if (!r || !r.may) return;
                ds.push({ loai: 'DK', date, khoa: k, moldKey: mk, ca: r.ca, m: parseInt(r.may), mold: r.moldId || mk, duyet: r.duyet || {},
                    qc: r.by || '', luc: r.at ? new Date(r.at).getTime() : 0, kq: r.kq || '',
                    moTa: `${r.loai === 'doi_khuon' ? 'Đổi khuôn' : 'Đầu ca'}${(r.ng || []).length ? ' · ' + r.ng.length + ' thông số NG' : ''}${r.note ? ' · ' + r.note : ''}` });
            });
        });
    });
    // BM-QC-03: mỗi ca đã bắt đầu × mỗi xưởng (chỉ ca hiện tại + 1 ca trước)
    let ht = dkCaHienTai(), caTruoc = dkCaHienTai(new Date(ht.batDau - 60000));
    [caTruoc, ht].forEach(c => ['X1', 'X2'].forEach(x => {
        let k = `${pdCaKey(c.ca)}_${x}`;
        let duyet = ((pdNgay[c.date] || {}).bm03 || {})[k] || {};
        ds.push({ loai: 'H2', date: c.date, ca: c.ca, xuong: x, khoa: k, duyet, m: 0, mold: '', qc: '', luc: c.batDau, kq: '',
            moTa: `Biểu kiểm 2 giờ ${c.ca} – ${x === 'X1' ? 'Xưởng 1' : 'Xưởng 2'}`, dangChay: c === ht });
    }));
    return ds.filter(v => pdApDungXuong(v.loai === 'H2' ? v.xuong : pdXuongMay(v.m)));
}
function pdChoDuyet(v) { return !pdDuDuyet(v.duyet) && !(v.loai === 'H2' && v.dangChay); }

// ===================== CỔNG SẢN XUẤT =====================
// Lý do máy CHƯA ĐƯỢC SẢN XUẤT (chuỗi rỗng = được). Chỉ chặn khi Admin bật bắt buộc và từ ngày bắt đầu.
function pdLyDoChuaDuocSX(date, m, ca, mold) {
    if (!pdCfg || !pdCfg.batBuoc || !mold || !date || !pdApDungMay(m)) return '';
    if (pdCfg.batDau && date < pdCfg.batDau) return '';
    let tt = pdTrangThaiSX(date, m, ca, mold);
    return tt.duoc ? '' : '✍️ Chưa đủ phê duyệt: ' + tt.thieu.join(' · ');
}
// { duoc, thieu: [...] } – dùng cả cho bảng trạng thái
function pdTrangThaiSX(date, m, ca, mold) {
    let thieu = [];
    // BM-QC-02: chỉ khi có phiếu hàng đầu tiên cho khuôn này trong ca (lên khuôn / đổi màu / chạy lại)
    let p = typeof faiPhieuMoiNhat === 'function' ? faiPhieuMoiNhat(date, m, ca, mold) : null;
    if (!p && pdNgay[date] && pdNgay[date].fai) {
        let ds = Object.keys(pdNgay[date].fai).map(id => Object.assign({ id }, pdNgay[date].fai[id]))
            .filter(r => r && !r.daXoa && parseInt(r.may) === parseInt(m) && r.ca === ca && String(r.moldId || '') === String(mold));
        ds.sort((a, b) => (b.taoLuc || 0) - (a.taoLuc || 0)); p = ds[0] || null;
    }
    if (p && !(p.trangThai === 'cho' && p.chuaChay)) {
        if (p.trangThai !== 'dat') thieu.push('Hàng đầu tiên chưa ĐẠT');
        else thieu.push(...pdThieuKy(p.duyet, 'Hàng đầu tiên'));
    }
    // HT-Z-QR-08: khuôn có bản chuẩn thì phải có QC xác nhận + 2 duyệt
    let coChuan = typeof dkChuanKiem === 'function' && dkChuanKiem(mold, m);
    if (coChuan) {
        let k = `M${parseInt(m)}_${ca}`, mk = getSafeFirebaseKey(mold);
        let chk = (((pdNgay[date] || {}).dk || {})[k] || {})[mk] || (typeof dkLayCheck === 'function' ? dkLayCheck(date, m, ca, mold) : null);
        if (!chk) thieu.push('Điều kiện ép chưa QC xác nhận');
        else thieu.push(...pdThieuKy(chk.duyet, 'Điều kiện ép'));
    }
    return { duoc: !thieu.length, thieu };
}
function pdThieuKy(duyet, ten) {
    let out = [];
    ['QC', 'SX'].forEach(v => {
        let k = duyet && duyet[v];
        if (!k) out.push(`${ten}: chờ ${PD_VAI_TRO[v]}`);
        else if (k.ketQua === 'tu_choi') out.push(`${ten}: ${PD_VAI_TRO[v]} TỪ CHỐI`);
    });
    return out;
}

// ===================== MẪU CHỮ KÝ PHÊ DUYỆT (con dấu tròn đỏ + tên + ngày, 17/12) =====================
// Dạng bảng 2 ô như phiếu duyệt điện tử: tiêu đề vai trò / con dấu tròn "Duyệt" / họ tên / ngày ký.
function pdNgayKy(ms, coGio) {
    if (!ms) return '';
    let d = new Date(ms), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}` + (coGio ? ` ${p(d.getHours())}:${p(d.getMinutes())}` : '');
}
function pdConDauSvg(ky, px) {
    px = px || 52;
    let chu, mau, net = '';
    if (!ky) { chu = 'Chờ'; mau = '#9ca3af'; net = 'stroke-dasharray="4 3"'; }
    else if (ky.ketQua === 'tu_choi') { chu = 'Từ chối'; mau = '#b91c1c'; }
    else if (ky.ketQua === 'kiem') { chu = 'Đã kiểm'; mau = '#dc2626'; }
    else { chu = 'Duyệt'; mau = '#dc2626'; }
    let co = chu.length > 5 ? 10.5 : 13;
    return `<svg width="${px}" height="${px}" viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg" style="display:block;margin:0 auto;">
        <circle cx="30" cy="30" r="27" fill="none" stroke="${mau}" stroke-width="3.2" ${net}/>
        ${ky ? `<circle cx="30" cy="30" r="24" fill="none" stroke="${mau}" stroke-width="0.9"/>` : ''}
        <text x="30" y="${30 + co * 0.36}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="${co}" fill="${mau}">${chu}</text>
    </svg>`;
}
// Khối 2 chữ ký. opts.nho: bản thu nhỏ dùng trong bảng / danh sách
// opts.kiem = { ten, luc }: thêm ô đầu "IQC kiểm tra" (con dấu "Đã kiểm" tự hiện khi QC lưu phiếu)
function pdKhoiChuKy(duyet, opts) {
    opts = opts || {};
    let nho = !!opts.nho, w = nho ? 96 : 160, px = nho ? 34 : 56;
    let coKiem = opts.kiem !== undefined;
    let kiem = coKiem && opts.kiem && opts.kiem.ten ? { ketQua: 'kiem', ten: pdTenDayDu(opts.kiem.ten), luc: opts.kiem.luc } : null;
    duyet = Object.assign({}, duyet || {}, kiem ? { KT: kiem } : {});
    let o = v => {
        let k = duyet && duyet[v];
        return `<td style="border:1px solid #9ca3af;padding:${nho ? 2 : 6}px;width:${w}px;max-width:${w}px;text-align:center;vertical-align:middle;" title="${k ? escapeHtml((k.ten || '') + ' · ' + pdNgayKy(k.luc, true) + (k.yKien ? ' · ' + k.yKien : '')) : 'Chưa ký'}">
            ${pdConDauSvg(k, px)}
            <div style="font-weight:bold;font-size:${nho ? 10 : 13}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${k ? escapeHtml(k.ten || '') : '&nbsp;'}</div></td>`;
    };
    let ngay = v => { let k = duyet && duyet[v]; return `<td style="border:1px solid #9ca3af;padding:${nho ? 1 : 4}px;text-align:center;white-space:nowrap;font-size:${nho ? 10 : 12}px;">${k ? pdNgayKy(k.luc, !nho) : '—'}</td>`; };
    let th = (vi, zh) => `<th style="border:1px solid #9ca3af;padding:${nho ? 1 : 4}px;text-align:center;white-space:nowrap;font-size:${nho ? 10 : 13}px;font-weight:600;">${vi}${nho ? '' : `<br><span style="font-weight:normal;font-size:11px;">${zh}</span>`}</th>`;
    return `<table style="border-collapse:collapse;table-layout:fixed;width:${(coKiem ? 3 : 2) * w}px;font-family:Arial,sans-serif;margin:${nho ? '4px auto 0' : '0 auto'};background:#fff;color:#111;">
        <tr>${coKiem ? th(nho ? 'IQC' : 'IQC kiểm tra', '检验员') : ''}${th(nho ? 'CQ QC' : 'Chủ quản QC', '品质主管')}${th(nho ? 'CQ SX' : 'Chủ quản SX', '生产主管')}</tr>
        <tr>${coKiem ? o('KT') : ''}${o('QC')}${o('SX')}</tr>
        <tr>${coKiem ? ngay('KT') : ''}${ngay('QC')}${ngay('SX')}</tr></table>`;
}
// Chữ ký dạng chữ cho Excel
function pdKyText(k) {
    if (!k) return '';
    return `${k.ketQua === 'tu_choi' ? 'TỪ CHỐI' : 'Đã duyệt'} – ${k.ten || ''} – ${pdNgayKy(k.luc, true)}` + (k.yKien ? ` (${k.yKien})` : '');
}
// Con dấu cho phiếu in A5 (BM-QC-02)
function pdConDauIn(k) {
    if (!k) return '';
    return `<div style="text-align:center;margin-top:1mm;">${pdConDauSvg(k, 38)}<div style="font-weight:bold;font-size:8pt;">${escapeHtml(k.ten || '')}</div><div style="font-size:7.4pt;">${pdNgayKy(k.luc, true)}</div></div>`;
}

// ===================== HUY HIỆU TRẠNG THÁI (dùng ở Tab 1, Tab 4) =====================
function pdHuyHieu(duyet, loai, x) {
    if (x && x.m && !pdApDungMay(x.m)) return '';
    let du = pdDuDuyet(duyet);
    return pdKhoiChuKy(duyet, { nho: true, kiem: x && x.kiem ? x.kiem : null }) +
        (du ? `<div class="small fw-bold text-success">🟢 Đủ duyệt</div>`
            : `<button type="button" class="btn btn-sm btn-outline-warning py-0 px-2 mt-1" style="font-size:11px;" onclick='pdMoDuyet(${JSON.stringify(Object.assign({ loai }, x, { kiem: undefined })).replace(/'/g, '&#39;')})'>✍️ Duyệt</button>`);
}

// ===================== THANH TRÊN CÙNG =====================
function pdVeThanh() {
    let tabs = document.getElementById('qcTabs');
    if (!tabs || typeof isEditMode === 'undefined' || !isEditMode) return;
    let el = document.getElementById('pdThanh');
    if (!el) {
        el = document.createElement('div');
        el.id = 'pdThanh';
        el.className = 'd-flex flex-wrap align-items-center gap-2 mb-2 p-2 rounded-3';
        el.style.cssText = 'border:2px solid #f59e0b; background:rgba(245,158,11,.10); cursor:pointer;';
        el.onclick = () => pdMoBang();
        tabs.parentNode.insertBefore(el, tabs);
    }
    let ds = pdDsViec().filter(pdChoDuyet);
    let dem = l => ds.filter(v => v.loai === l).length;
    let tuChoi = ds.filter(v => pdCoTuChoi(v.duyet)).length;
    let chuaSX = pdBangSX().filter(r => !r.duoc).length;
    el.innerHTML = `<span class="fw-bold">✍️ PHÊ DUYỆT CHỦ QUẢN QC &amp; CHỦ QUẢN SX</span>
        <span class="badge bg-info text-dark px-2 py-2">Áp dụng: ${pdXuongApDung().map(x => x === 'X1' ? 'Xưởng 1' : 'Xưởng 2').join(' + ')}</span>
        <span class="badge ${ds.length ? 'bg-warning text-dark' : 'bg-success'} px-2 py-2">${ds.length ? `Chờ duyệt: ${ds.length}` : '✔ Không có việc chờ duyệt'}</span>
        ${ds.length ? `<span class="small">BM-QC-02: <b>${dem('FAI')}</b> · HT-Z-QR-08: <b>${dem('DK')}</b> · BM-QC-03: <b>${dem('H2')}</b></span>` : ''}
        ${tuChoi ? `<span class="badge bg-danger px-2 py-2">✖ Bị từ chối: ${tuChoi}</span>` : ''}
        ${pdCfg.batBuoc ? `<span class="badge ${chuaSX ? 'bg-danger' : 'bg-success'} px-2 py-2">${chuaSX ? `🔴 ${chuaSX} máy CHƯA ĐƯỢC SX` : '🟢 Tất cả máy đủ duyệt'}</span>`
            : '<span class="badge bg-secondary px-2 py-2">Chưa bật bắt buộc duyệt trước SX</span>'}
        <span class="ms-auto small fw-bold text-info">Bấm để mở bảng ›</span>`;
}

// Bảng trạng thái SX: các máy đang chạy ca hiện tại
function pdBangSX() {
    let ht = dkCaHienTai(), out = [];
    if (typeof dkKhuonDangChay !== 'function') return out;
    (typeof DK_THU_TU_MAY !== 'undefined' ? DK_THU_TU_MAY : []).filter(m => m <= TOTAL_MACHINES).forEach(m => {
        if (!pdApDungMay(m)) return;
        let mold = dkKhuonDangChay(ht.date, m, ht.ca);
        if (!mold) return;
        if (typeof faiDangChoChay === 'function' && faiDangChoChay(ht.date, m, ht.ca, mold)) return;
        let tt = pdTrangThaiSX(ht.date, m, ht.ca, mold);
        out.push({ m, mold, date: ht.date, ca: ht.ca, duoc: tt.duoc, thieu: tt.thieu });
    });
    return out;
}

// ===================== BẢNG PHÊ DUYỆT =====================
let pdXem = { loc: 'CHO', xuong: 'ALL' };
function pdMoBang() {
    if (!checkAuthOrAlert()) return;
    let el = dkTaoModal('pdModal', '✍️ PHÊ DUYỆT CHỦ QUẢN QC & CHỦ QUẢN SẢN XUẤT (Mattel)', '',
        `<button type="button" class="btn btn-sm btn-outline-warning rounded-pill px-3 me-auto d-none" id="pdBtnQuanLy" onclick="pdMoQuanLy()">👑 Người duyệt &amp; cài đặt</button>
         <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>`, true);
    pdVeBang();
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function pdVeBang() {
    let body = document.getElementById('pdModalBody');
    if (!body) return;
    let nut = document.getElementById('pdBtnQuanLy');
    if (nut) nut.classList.toggle('d-none', !pdLaAdmin());
    let ds = pdDsViec().filter(v => (pdXem.xuong === 'ALL' || (v.loai === 'H2' ? v.xuong : pdXuongMay(v.m)) === pdXem.xuong))
        .filter(v => pdXem.loc === 'ALL' ? true : pdChoDuyet(v));
    ds.sort((a, b) => (b.date.localeCompare(a.date)) || (b.luc || 0) - (a.luc || 0));
    let coNguoi = pdNguoiDs().length > 0;
    let kyCot = v => pdKhoiChuKy(v.duyet, { nho: true, kiem: v.loai === 'H2' ? undefined : { ten: v.qc, luc: v.luc } }) +
        ['QC', 'SX'].map(vt => v.duyet && v.duyet[vt] && v.duyet[vt].yKien ? `<div class="small fst-italic opacity-75">${vt === 'QC' ? 'CQ QC' : 'CQ SX'}: ${escapeHtml(v.duyet[vt].yKien)}</div>` : '').join('');
    let dong = ds.map(v => {
        let x = v.loai === 'H2' ? { date: v.date, ca: v.ca, xuong: v.xuong, khoa: v.khoa }
            : v.loai === 'FAI' ? { date: v.date, id: v.id, ca: v.ca, m: v.m, mold: v.mold }
            : { date: v.date, ca: v.ca, m: v.m, mold: v.mold };
        let arg = JSON.stringify(Object.assign({ loai: v.loai }, x)).replace(/'/g, '&#39;');
        let xem = v.loai === 'FAI' ? `<button type="button" class="btn btn-sm btn-outline-info py-0 px-2" onclick="pdXemPhieu('FAI','${v.date}','${v.id}')">👁️</button>`
            : v.loai === 'DK' ? `<button type="button" class="btn btn-sm btn-outline-info py-0 px-2" onclick="pdXemPhieu('DK','${v.date}','${escapeHtml(v.ca)}',${v.m})">👁️</button>` : '';
        let kqHtml = v.loai === 'H2' ? (v.dangChay ? '<span class="small opacity-75">ca đang chạy</span>' : '')
            : `<span class="badge ${v.kq === 'NG' ? 'bg-danger' : 'bg-success'}">${v.kq === 'NG' ? '❌ NG' : '✅ ' + escapeHtml(v.kq || 'OK')}</span>`;
        return `<tr class="${pdCoTuChoi(v.duyet) ? 'table-danger' : ''}">
            <td class="small fw-bold text-nowrap">${PD_LOAI[v.loai].ma}<br><span class="fw-normal opacity-75">${PD_LOAI[v.loai].ten}</span></td>
            <td class="small text-nowrap">${dkNgayNgan(v.date)}<br>${escapeHtml(v.ca || '')}</td>
            <td class="fw-bold">${v.m ? qcOMay(v.m) : (v.xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2')}</td>
            <td class="text-start small"><div class="fw-bold text-warning">${escapeHtml(v.mold || '')}</div><div class="opacity-75">${escapeHtml(v.moTa || '')}</div>${v.qc ? `<div>👤 QC: ${escapeHtml(v.qc)} ${v.luc ? dkGio(v.luc) : ''}</div>` : ''}</td>
            <td>${kqHtml}</td>
            <td colspan="2">${kyCot(v)}</td>
            <td class="text-nowrap">${xem} ${pdDuDuyet(v.duyet) ? '' : `<button type="button" class="btn btn-sm btn-3d-amber py-0 px-2" onclick='pdMoDuyet(${arg})'>✍️ Duyệt</button>`}</td></tr>`;
    }).join('');
    let sx = pdBangSX().filter(r => pdXem.xuong === 'ALL' || pdXuongMay(r.m) === pdXem.xuong);
    body.innerHTML = `
        ${!coNguoi ? `<div class="alert alert-warning py-2 small fw-bold">⚠️ Chưa khai báo người phê duyệt. Admin bấm "👑 Người duyệt &amp; cài đặt" để thêm Chủ quản QC, Chủ quản SX (tên + mã PIN cá nhân).</div>` : ''}
        <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
            <select class="form-select form-select-sm fw-bold" style="width:170px;" onchange="pdXem.xuong=this.value; pdVeBang()">
                ${[['ALL', 'Tất cả xưởng'], ['X1', 'Xưởng 1 (M1–M11)'], ['X2', 'Xưởng 2 (M1–M10)']].map(o => `<option value="${o[0]}" ${pdXem.xuong === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}
            </select>
            <select class="form-select form-select-sm fw-bold" style="width:170px;" onchange="pdXem.loc=this.value; pdVeBang()">
                <option value="CHO" ${pdXem.loc === 'CHO' ? 'selected' : ''}>Chỉ việc chờ duyệt</option>
                <option value="ALL" ${pdXem.loc === 'ALL' ? 'selected' : ''}>Tất cả (cả đã duyệt)</option>
            </select>
            <span class="small opacity-75">Hôm nay + hôm qua · QC kiểm lại thì chữ ký cũ mất hiệu lực</span>
        </div>
        <h6 class="fw-bold text-info mt-2">🏭 Trạng thái được sản xuất – ${escapeHtml(dkCaHienTai().ca)} ${dkNgayNgan(dkCaHienTai().date)}
            ${pdCfg.batBuoc ? '<span class="badge bg-danger">BẮT BUỘC từ ' + dkNgayNgan(pdCfg.batDau || '') + '</span>' : '<span class="badge bg-secondary">chưa bật bắt buộc – chỉ hiển thị</span>'}</h6>
        <div class="d-flex flex-wrap gap-2 mb-3">${sx.length ? sx.map(r => `
            <div class="p-2 rounded-3 small" style="min-width:170px; border:2px solid ${r.duoc ? '#10b981' : '#ef4444'};">
                <div class="fw-bold">${qcTenMayGon(r.m)} ${r.duoc ? '🟢 ĐƯỢC SX' : '🔴 CHƯA ĐƯỢC SX'}</div>
                <div class="text-warning">${escapeHtml(r.mold)}</div>
                ${r.thieu.map(t => `<div class="opacity-75">• ${escapeHtml(t)}</div>`).join('')}
            </div>`).join('') : '<span class="small fst-italic opacity-75">Không có máy đang chạy trong ca.</span>'}</div>
        <h6 class="fw-bold text-info">📝 Biểu cần phê duyệt</h6>
        <div class="table-responsive"><table class="table table-bordered table-sm align-middle text-center mb-0">
            <thead><tr><th>Biểu</th><th>Ngày/ca</th><th>Máy</th><th>Khuôn / nội dung</th><th>KQ QC</th><th colspan="2">Kiểm tra &amp; phê duyệt</th><th></th></tr></thead>
            <tbody>${dong || '<tr><td colspan="8" class="small fst-italic">Không có biểu nào chờ duyệt.</td></tr>'}</tbody>
        </table></div>`;
}
function pdXemPhieu(loai, date, a, b) {
    if (loai === 'FAI') { if (typeof faiNghe === 'function') faiNghe(date); setTimeout(() => faiMoPhieu(date, a), 300); }
    else if (loai === 'DK') {
        if (typeof dkXem !== 'undefined') { dkXem.date = date; dkXem.ca = a; }
        if (typeof dkNgheCheck === 'function') dkNgheCheck();
        setTimeout(() => dkMoKiemTra(date, a, b), 500);
    }
}

// ===================== HỘP DUYỆT (chọn người + PIN) =====================
function pdMoDuyet(x) {
    if (!checkAuthOrAlert()) return;
    let xuong = x.loai === 'H2' ? x.xuong : pdXuongMay(x.m);
    let ds = pdNguoiDs().filter(n => (n.vaiTro === 'QC' || n.vaiTro === 'SX') && (n.xuong === 'ALL' || !n.xuong || n.xuong === xuong));
    if (!ds.length) { alert('⚠️ Chưa có người phê duyệt cho xưởng này. Admin vào "✍️ Phê duyệt" → "👑 Người duyệt & cài đặt" để thêm.'); return; }
    pdDangDuyet = x;
    let v = pdDsViec().find(o => o.loai === x.loai && o.date === x.date && (x.loai === 'H2' ? o.khoa === x.khoa : x.loai === 'FAI' ? o.id === x.id : (o.m === parseInt(x.m) && o.ca === x.ca && getSafeFirebaseKey(o.mold) === getSafeFirebaseKey(x.mold))));
    let el = dkTaoModal('pdDuyetModal', '✍️ KÝ PHÊ DUYỆT', '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3 me-auto" data-bs-dismiss="modal">Đóng</button>
         <button type="button" class="btn btn-sm btn-outline-danger px-3" onclick="pdKy('tu_choi')">✖ Từ chối</button>
         <button type="button" class="btn btn-sm btn-3d-emerald px-4" onclick="pdKy('duyet')">✔ Duyệt</button>`);
    document.getElementById('pdDuyetModalBody').innerHTML = `
        <div class="p-2 mb-2 rounded-3" style="border:1px solid #0284c7;">
            <div class="fw-bold">${PD_LOAI[x.loai].ma} · ${PD_LOAI[x.loai].ten}</div>
            <div class="small">${dkNgayNgan(x.date)} · ${escapeHtml(x.ca || '')} · ${x.m ? escapeHtml(qcTenMayDu(x.m)) : (xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2')}${x.mold ? ' · Khuôn <b>' + escapeHtml(x.mold) + '</b>' : ''}</div>
            ${v ? `<div class="small opacity-75">${escapeHtml(v.moTa || '')}${v.qc ? ' · QC: ' + escapeHtml(v.qc) : ''}${v.kq ? ' · KQ: ' + escapeHtml(v.kq) : ''}</div>` : ''}
        </div>
        <div class="mb-2" style="overflow-x:auto;">${pdKhoiChuKy(v ? v.duyet : {}, { kiem: v && v.loai !== 'H2' ? { ten: v.qc, luc: v.luc } : undefined })}</div>
        <label class="small fw-bold">Người phê duyệt</label>
        <select class="form-select form-select-sm fw-bold mb-2" id="pdDNguoi">
            ${ds.map(n => `<option value="${n.id}" ${localStorage.getItem('qc_pd_nguoi') === n.id ? 'selected' : ''}>${PD_VAI_TRO[n.vaiTro] || n.vaiTro} – ${escapeHtml(n.ten)}${n.pin ? '' : ' (chưa có PIN)'}</option>`).join('')}
        </select>
        <label class="small fw-bold">Mã PIN cá nhân</label>
        <input type="password" inputmode="numeric" autocomplete="off" class="form-control form-control-sm fw-bold mb-2" id="pdDPin" placeholder="PIN do Admin cấp">
        <label class="small fw-bold">Ý kiến ${v && v.kq === 'NG' ? '<span class="text-danger">(bắt buộc – kết quả QC có NG)</span>' : '(bắt buộc khi từ chối)'}</label>
        <textarea class="form-control form-control-sm" id="pdDYKien" rows="2"></textarea>`;
    pdDangDuyet.kqQC = v ? v.kq : '';
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function pdDuongDanKy(x) {
    if (x.loai === 'FAI') return `${FAI_PATH}/${x.date}/${x.id}/duyet`;
    if (x.loai === 'DK') return `${DK_PATH_CHECK}/${x.date}/M${parseInt(x.m)}_${x.ca}/${getSafeFirebaseKey(x.mold)}/duyet`;
    return `${PD_PATH}/bm03/${x.date}/${x.khoa}`;
}
async function pdKy(ketQua) {
    let x = pdDangDuyet;
    if (!x || !db) return;
    let id = document.getElementById('pdDNguoi').value, pin = document.getElementById('pdDPin').value;
    let yKien = document.getElementById('pdDYKien').value.trim();
    let n = pdNguoi[id];
    if (!n) { alert('Chọn người phê duyệt.'); return; }
    if (!n.pin) { alert(`⚠️ ${n.ten} chưa có mã PIN. Admin vào "👑 Người duyệt & cài đặt" → "🔑 Đổi PIN" để đặt.`); return; }
    if (!pin.trim()) { alert('⚠️ Nhập mã PIN.'); return; }
    if ((await pdBam(id, pin)) !== n.pin) { alert('❌ Sai mã PIN.'); return; }
    if (ketQua === 'tu_choi' && !yKien) { alert('⚠️ Ghi lý do từ chối.'); return; }
    if (ketQua === 'duyet' && x.kqQC === 'NG' && !yKien) { alert('⚠️ Kết quả QC có NG – ghi ý kiến chấp nhận / điều kiện.'); return; }
    let base = pdDuongDanKy(x);
    // Bản ghi QC phải còn tồn tại (tránh ghi chữ ký vào phiếu đã bị kiểm lại / xóa)
    if (x.loai !== 'H2') {
        let cha = (await db.ref(base.replace(/\/duyet$/, '')).once('value')).val();
        if (!cha) { alert('❌ Không tìm thấy bản ghi QC (có thể vừa được kiểm lại). Mở lại bảng phê duyệt.'); return; }
    }
    let ky = { ketQua, ten: n.ten, nguoiId: id, vaiTro: n.vaiTro, luc: Date.now(), yKien, email: pdEmail() };
    try { await db.ref(`${base}/${n.vaiTro}`).set(ky); }
    catch (e) { alert('❌ Không lưu được chữ ký: ' + e.message); return; }
    try { localStorage.setItem('qc_pd_nguoi', id); } catch (e) {}
    bootstrap.Modal.getOrCreateInstance(document.getElementById('pdDuyetModal')).hide();
    // Nhật ký (Mattel: lưu vết)
    db.ref(`${PD_PATH}/nhatky/${x.date}`).push(Object.assign({ loai: x.loai, duongDan: base }, ky)).catch(() => {});
    // Thông báo Zalo
    let duyet = (await db.ref(base).once('value')).val() || {};
    let xuong = x.loai === 'H2' ? x.xuong : pdXuongMay(x.m);
    let dau = `${PD_LOAI[x.loai].ma} ${PD_LOAI[x.loai].ten}\n📅 ${dkNgayNgan(x.date)} · ${x.ca || ''}${x.m ? ' · ' + qcTenMay(x.m) : ''}${x.mold ? ' · Khuôn ' + x.mold : ''}`;
    if (ketQua === 'tu_choi')
        pdZalo(xuong, `❌ [PHÊ DUYỆT – TỪ CHỐI]\n${dau}\n✍️ ${PD_VAI_TRO[n.vaiTro]} ${n.ten}: ${yKien}` + (PD_LOAI[x.loai].cong ? `\n🔴 CHƯA ĐƯỢC SẢN XUẤT – QC/kỹ thuật xử lý rồi kiểm lại.` : ''));
    else if (pdDuDuyet(duyet)) {
        let sx = x.m ? pdTrangThaiSX(x.date, x.m, x.ca, x.mold) : null;
        pdZalo(xuong, `✅ [ĐỦ PHÊ DUYỆT]\n${dau}\n✍️ Chủ quản QC: ${duyet.QC.ten} · Chủ quản SX: ${duyet.SX.ten}` +
            (sx ? (sx.duoc ? `\n🟢 ${qcTenMay(x.m)} ĐƯỢC SẢN XUẤT` : `\n⏳ ${qcTenMay(x.m)} còn thiếu: ${sx.thieu.join(' · ')}`) : ''));
    }
    pdVeLai();
}
function pdZalo(xuong, text) {
    if (typeof dkXepTinZalo !== 'function') return;
    dkXepTinZalo(xuong, text).catch(e => console.warn('Không xếp được tin Zalo phê duyệt:', e));
}
function pdTenGoi(xuong) {
    let t = v => pdNguoiCua(v, xuong).map(n => '@' + (n.zalo || n.ten)).join(' ');
    return `${PD_VAI_TRO.QC}: ${t('QC') || '(chưa khai báo)'}\n${PD_VAI_TRO.SX}: ${t('SX') || '(chưa khai báo)'}`;
}

// Gọi từ Tab 1 / Tab 4 ngay sau khi QC lưu
function pdBaoChoDuyet(loai, x) {
    let xuong = pdXuongMay(x.m);
    if (!pdApDungXuong(xuong)) return;
    let ndung = loai === 'FAI'
        ? `📄 Phiếu ${x.soPhieu || ''} · ${x.tenSP || ''} · QC ${x.qc || ''}: ĐẠT`
        : `👤 QC ${x.qc || ''}: ${x.kq === 'NG' ? `NG ${x.soNG} thông số` : 'ĐẠT'}`;
    pdZalo(xuong, `✍️ [CHỜ PHÊ DUYỆT – ${PD_LOAI[loai].ma} ${PD_LOAI[loai].ten}]\n📅 ${dkNgayNgan(x.date)} · ${x.ca} · ${qcTenMay(x.m)} · Khuôn ${x.mold}\n${ndung}\n` +
        `${pdTenGoi(xuong)}\n👉 Vào phần mềm QC → "✍️ Phê duyệt" để ký.` + (pdCfg.batBuoc ? `\n🔴 Chưa đủ duyệt thì ${qcTenMay(x.m)} CHƯA ĐƯỢC SẢN XUẤT.` : ''));
    pdVeLai();
}

// Nhắc lại 1 lần khi chờ duyệt quá 30 phút (dùng chung cơ chế giữ chỗ của bộ nhắc Tab 4: nhiều máy mở cũng chỉ gửi 1 lần)
async function pdNhacTick() {
    if (pdBusy || !db || typeof dkNhacGiuCho !== 'function' || typeof dkNhacBat !== 'function' || !dkNhacBat() || !currentUser) return;
    pdBusy = true;
    try {
        let now = Date.now(), ht = dkCaHienTai();
        let ds = pdDsViec().filter(v => v.loai !== 'H2' && v.date === ht.date && v.ca === ht.ca && pdChoDuyet(v) && !pdCoTuChoi(v.duyet) && v.luc && now - v.luc > PD_NHAC_PHUT * 60000);
        for (let v of ds) {
            let id = `PD_${v.loai}_${v.m}_${v.ca}_${v.mold}_${v.luc}`;
            if (!(await dkNhacGiuCho(ht.date, id, now))) continue;
            let xuong = pdXuongMay(v.m);
            pdZalo(xuong, `⏰ [QUÁ ${PD_NHAC_PHUT} PHÚT CHƯA PHÊ DUYỆT – ${PD_LOAI[v.loai].ma}]\n📅 ${dkNgayNgan(v.date)} · ${v.ca} · ${qcTenMay(v.m)} · Khuôn ${v.mold}\n` +
                pdThieuKy(v.duyet, PD_LOAI[v.loai].ten).join('\n') + `\n${pdTenGoi(xuong)}`);
        }
    } catch (e) { console.warn('pdNhacTick', e); }
    finally { pdBusy = false; }
}

// ===================== QUẢN LÝ NGƯỜI DUYỆT (ADMIN) =====================
function pdMoQuanLy() {
    if (!pdLaAdmin()) { alert('🔒 Chỉ Admin.'); return; }
    let el = dkTaoModal('pdQLModal', '👑 NGƯỜI PHÊ DUYỆT & CÀI ĐẶT', '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>`, true);
    pdVeQuanLy();
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function pdVeQuanLy() {
    let body = document.getElementById('pdQLModalBody');
    if (!body) return;
    let ds = Object.keys(pdNguoi).map(id => Object.assign({ id }, pdNguoi[id])).sort((a, b) => String(a.vaiTro).localeCompare(b.vaiTro) || String(a.ten).localeCompare(b.ten));
    let tx = x => x === 'X1' ? 'Xưởng 1' : x === 'X2' ? 'Xưởng 2' : 'Cả 2 xưởng';
    body.innerHTML = `
        <div class="p-2 mb-3 rounded-3" style="border:2px solid ${pdCfg.batBuoc ? '#ef4444' : '#64748b'};">
            <div class="fw-bold">🔒 Bắt buộc đủ 2 phê duyệt trước khi sản xuất: ${pdCfg.batBuoc ? '<span class="text-danger">BẬT</span> (từ ' + dkNgayNgan(pdCfg.batDau || '') + ')' : 'TẮT'}</div>
            <div class="small opacity-75 mb-2">BẬT: máy có phiếu hàng đầu tiên / điều kiện ép chưa đủ chữ ký Chủ quản QC + Chủ quản SX thì Tab 2 (kiểm 2 giờ) bị khóa và hiện 🔴 CHƯA ĐƯỢC SX. Nên khai báo đủ người duyệt cho cả 2 xưởng trước khi bật.</div>
            <button type="button" class="btn btn-sm ${pdCfg.batBuoc ? 'btn-outline-secondary' : 'btn-3d-amber'} px-3" onclick="pdDoiBatBuoc()">${pdCfg.batBuoc ? 'Tắt bắt buộc' : 'Bật bắt buộc từ hôm nay'}</button>
        </div>
        <div class="p-2 mb-3 rounded-3" style="border:1px solid #0284c7;">
            <div class="fw-bold">🏭 Xưởng áp dụng phê duyệt: ${pdXuongApDung().map(x => x === 'X1' ? 'Xưởng 1' : 'Xưởng 2').join(' + ')}</div>
            <div class="small opacity-75 mb-2">Hiện chỉ Xưởng 2. Xưởng 1 giữ quy trình cũ (không chờ duyệt, không khóa, không gửi Zalo duyệt) cho tới khi sẵn sàng.</div>
            <button type="button" class="btn btn-sm btn-outline-info px-3" onclick="pdDoiXuongX1()">${pdApDungXuong('X1') ? 'Bỏ Xưởng 1 (chỉ Xưởng 2)' : 'Áp dụng thêm Xưởng 1'}</button>
        </div>
        <table class="table table-bordered table-sm align-middle text-center">
            <thead><tr><th>Vai trò</th><th>Họ tên</th><th>Xưởng</th><th>Tên Zalo (để gọi tên)</th><th></th></tr></thead>
            <tbody>${ds.map(n => `<tr class="${n.ngung ? 'opacity-50' : ''}">
                <td class="fw-bold">${PD_VAI_TRO[n.vaiTro] || escapeHtml(n.vaiTro || '')}</td><td>${escapeHtml(n.ten || '')}${n.tenNgan ? ` <small class="opacity-75">(gõ: ${escapeHtml(n.tenNgan)})</small>` : ''}${n.pin || n.vaiTro === 'KT' ? '' : ' <span class="badge bg-danger">chưa có PIN</span>'}</td><td>${tx(n.xuong)}</td><td>${escapeHtml(n.zalo || '')}</td>
                <td class="text-nowrap"><button type="button" class="btn btn-sm btn-outline-info py-0 px-2" onclick="pdDoiPin('${n.id}')">🔑 Đổi PIN</button>
                    <button type="button" class="btn btn-sm btn-outline-${n.ngung ? 'success' : 'danger'} py-0 px-2" onclick="pdDoiNgung('${n.id}')">${n.ngung ? 'Dùng lại' : 'Ngưng'}</button></td></tr>`).join('')
                || '<tr><td colspan="5" class="small fst-italic">Chưa có người phê duyệt.</td></tr>'}</tbody>
        </table>
        <div class="fw-bold mb-1">➕ Thêm người phê duyệt</div>
        <div class="row g-2 align-items-end">
            <div class="col-6 col-md-3"><label class="small">Vai trò</label><select class="form-select form-select-sm" id="pdQVai"><option value="QC">Chủ quản QC</option><option value="SX">Chủ quản sản xuất</option><option value="KT">IQC kiểm tra (không ký duyệt)</option></select></div>
            <div class="col-6 col-md-3"><label class="small">Họ tên</label><input class="form-control form-control-sm" id="pdQTen"></div>
            <div class="col-6 col-md-2"><label class="small">Xưởng</label><select class="form-select form-select-sm" id="pdQXuong"><option value="ALL">Cả 2</option><option value="X1">Xưởng 1</option><option value="X2" selected>Xưởng 2</option></select></div>
            <div class="col-6 col-md-2"><label class="small">Tên Zalo</label><input class="form-control form-control-sm" id="pdQZalo"></div>
            <div class="col-6 col-md-2"><label class="small">PIN (4–8 số)</label><input type="password" inputmode="numeric" autocomplete="new-password" class="form-control form-control-sm" id="pdQPin"></div>
            <div class="col-6 col-md-12"><button type="button" class="btn btn-sm btn-3d-emerald px-3" onclick="pdThemNguoi()">➕ Thêm</button></div>
        </div>
        <div class="small opacity-75 mt-2">PIN chỉ lưu dạng mã băm. Mỗi người tự giữ PIN của mình – chữ ký duyệt ghi tên người đó, giờ ký và tài khoản thiết bị đã dùng.</div>`;
}
function pdPinHopLe(p) { return /^\d{4,8}$/.test(String(p || '').trim()); }
async function pdThemNguoi() {
    let ten = document.getElementById('pdQTen').value.trim(), pin = document.getElementById('pdQPin').value.trim();
    if (!ten) { alert('Nhập họ tên.'); return; }
    let vai = document.getElementById('pdQVai').value;
    if (vai !== 'KT' && !pdPinHopLe(pin)) { alert('PIN phải là 4–8 chữ số.'); return; }
    let ref = db.ref(`${PD_PATH}/nguoi`).push();
    let rec = { ten, vaiTro: document.getElementById('pdQVai').value, xuong: document.getElementById('pdQXuong').value,
        zalo: document.getElementById('pdQZalo').value.trim(), pin: pin ? await pdBam(ref.key, pin) : null,
        tenNgan: vai === 'KT' ? (ten.split(/\s+/).pop() || '') : null, taoLuc: Date.now(), taoBoi: pdEmail() };
    try { await ref.set(rec); } catch (e) { alert('❌ ' + e.message); return; }
    setTimeout(pdVeQuanLy, 300);
}
async function pdDoiPin(id) {
    let pin = prompt(`PIN mới cho ${(pdNguoi[id] || {}).ten} (4–8 số):`);
    if (pin === null) return;
    if (!pdPinHopLe(pin)) { alert('PIN phải là 4–8 chữ số.'); return; }
    await db.ref(`${PD_PATH}/nguoi/${id}`).update({ pin: await pdBam(id, pin), doiPinLuc: Date.now(), doiPinBoi: pdEmail() });
    alert('✅ Đã đổi PIN.');
}
function pdDoiNgung(id) {
    db.ref(`${PD_PATH}/nguoi/${id}`).update({ ngung: !(pdNguoi[id] || {}).ngung }).then(() => setTimeout(pdVeQuanLy, 300));
}
function pdDoiBatBuoc() {
    let bat = !pdCfg.batBuoc;
    if (bat && pdXuongApDung().some(x => !pdNguoiCua('QC', x).length || !pdNguoiCua('SX', x).length)
        && !confirm('⚠️ Chưa đủ Chủ quản QC + Chủ quản SX cho xưởng đang áp dụng. Bật bắt buộc lúc này có thể làm máy không có người duyệt bị khóa Tab 2. Vẫn bật?')) return;
    db.ref(`${PD_PATH}/cfg`).set({ batBuoc: bat, xuongApDung: pdXuongApDung(), batDau: bat ? dkCaHienTai().date : (pdCfg.batDau || ''), capNhatBoi: pdEmail(), capNhatLuc: Date.now() })
        .then(() => setTimeout(pdVeQuanLy, 300));
}

function pdDoiXuongX1() {
    let co = pdApDungXuong('X1');
    if (!co && !confirm('Áp dụng phê duyệt cho cả Xưởng 1? (cần khai báo Chủ quản QC + Chủ quản SX cho Xưởng 1 trước)')) return;
    db.ref(`${PD_PATH}/cfg`).update({ xuongApDung: co ? ['X2'] : ['X1', 'X2'], capNhatBoi: pdEmail(), capNhatLuc: Date.now() })
        .then(() => setTimeout(pdVeQuanLy, 300));
}

// Con dấu "Đã kiểm" của nhân viên QC cho phiếu in A5
function pdConDauKiemIn(ten, luc) { return ten ? pdConDauIn({ ketQua: 'kiem', ten: pdTenDayDu(ten), luc }) : ''; }
