/**
 * QC System - Tab 10: XUẤT BÁO CÁO (gom tất cả biểu chuẩn Mattel về 1 chỗ, kiểu thẻ)
 * Xưởng Ép Nhựa Hải Tân
 *
 * User yêu cầu (2026-12-14): "phần MixControl đã được thực hiện xuất file theo đúng định dạng của Mattel,
 * tôi muốn các mục chất lượng mình đã làm cũng hãy làm theo kiểu định dạng tiêu chuẩn này" — tức đổi từ "mỗi
 * tab tự có nút xuất riêng, mỗi cái một kiểu hỏi" sang 1 trang riêng liệt kê THẺ (card) cho từng biểu, mỗi thẻ có
 * Từ ngày/Đến ngày + 1 ô lọc (nếu biểu đó có) + 3 nút: 👁️ Xem trước / 📊 Xuất Excel / 🖨️ In-lưu PDF — giống hệt
 * cách MixControl đang làm (ảnh người dùng gửi: card HT-Z-QR-26/HT-Z-QR-29/BM-QC-06).
 *
 * Tab này KHÔNG tự lấy dữ liệu — mỗi thẻ gọi lại đúng hàm "layDuLieuXuat" đã có sẵn trong module của biểu đó
 * (tách riêng khỏi hàm "xuất Excel" cũ trong lần sửa này, xem ghi chú trong từng file), rồi đưa kết quả
 * {columns,rows} hoặc {sheets:[...]} cho 3 hàm dùng chung trong js/export-chuan.js: mxXemTruoc / mxDongGoiExcel /
 * mxDongGoiPdf. Nút xuất CŨ trong từng tab (Tab 2/3/5/6/7/9) vẫn giữ nguyên, không bị thay thế — Tab 10 chỉ là
 * một nơi TẬP TRUNG thêm, tiện khi cần xuất nhiều biểu cùng lúc mà không phải vào từng tab.
 *
 * KHÔNG đưa vào đây: "Sao lưu hàng tháng" (exportBackupJson) vì đó là file backup JSON toàn bộ dữ liệu, không phải
 * báo cáo dạng bảng nên không hợp với kiểu thẻ Xem trước/Excel/PDF; "Chi phí chất lượng" (Tab 8, cplXuatExcel) vì
 * đây là biểu nội bộ tự đặt ra, không phải 1 trong các mã biểu Mattel yêu cầu ở HT-Z-QP-15 mục 6.
 *
 * Khác với bản MixControl mẫu, các thẻ ở đây KHÔNG có ô lọc "Xưởng" — vì các biểu QC xưởng ép hiện tại vốn đã
 * gộp chung Xưởng 1+2 trong 1 báo cáo theo đúng thiết kế ban đầu (không phải do thiếu sót khi làm Tab 10 này).
 */

// Mỗi card: { maBieu, ten, coMaHang, nhanMaHang, layDuLieu(tuNgay,denNgay,maHangLoc) => Promise<{columns,rows}|{sheets}> }
const XBC_CARDS = [
    {
        maBieu: 'HT-Z-QR-08', ten: 'Điều kiện hình thành máy ép nhựa', coMaHang: true, nhanMaHang: 'Lọc mã khuôn / mã SP',
        layDuLieu: (tu, den, loc) => dkLayDuLieuXuat(tu, den, loc), theoMay: true,
        // form khách hàng (lưới biểu giấy gốc) dựng lại riêng cho từng máy
        dungForm: rows => dkXayAoaBieuChuan(rows)
    },
    {
        maBieu: 'BM-QC-02', ten: 'Kiểm hàng đầu tiên (kiện đầu)', coMaHang: true, nhanMaHang: 'Lọc mã hàng / tên SP / mã đơn',
        layDuLieu: (tu, den, loc) => faiLayDuLieuXuat(tu, den, loc, ''), theoMay: true,
        inMau: (tu, den, may, loc) => faiInTheoKhoang(tu, den, may, loc)
    },
    {
        maBieu: 'BM-QC-03', ten: 'Kiểm tra sản phẩm định kỳ (2 giờ / lần)', coMaHang: true, nhanMaHang: 'Lọc mã khuôn',
        layDuLieu: (tu, den, loc) => tab2LayDuLieuXuat(tu, den, loc), theoMay: true
    },
    {
        maBieu: 'BM-QC-05', ten: 'Phân tích lỗi 4M (Đối sách + Lỗi trả về)', coMaHang: true, nhanMaHang: 'Lọc mã khuôn / mã hàng',
        layDuLieu: async (tu, den, loc) => {
            let a = await tab3LayDuLieuXuat(tu, den, loc);
            let b = await rvLayDuLieuXuat(tu, den, loc, '');
            return { sheets: [
                { sheetName: 'DoiSach4M', columns: a.columns, rows: a.rows },
                { sheetName: 'LoiTraVe', columns: b.columns, rows: b.rows }
            ] };
        }
    },
    {
        maBieu: 'HT-Z-WI-03', ten: 'OQC hàng ép xuất theo AQL', coMaHang: false, nhanMaHang: '',
        layDuLieu: (tu, den) => oqcEpLayDuLieuXuat(tu, den)
    },
    {
        maBieu: 'NHATKY', ten: 'Nhật ký sửa đổi dữ liệu', coMaHang: false, nhanMaHang: '',
        layDuLieu: (tu, den) => nkLayDuLieuXuat(tu, den)
    }
];

function xbcKhoiDong() { xbcDungKhung(); }
function xbcStop() { /* không giữ listener/dữ liệu nhạy cảm nào ở tab này — mỗi lần Xem trước/Xuất chỉ đọc tạm rồi thôi */ }

function xbcDungKhung() {
    let root = document.getElementById('xbcRoot');
    if (!root || root.dataset.ready === '1') return;
    root.dataset.ready = '1';
    let today = getTodayISO();
    let theHtml = XBC_CARDS.map((c, i) => {
        let td = (typeof MX_TIEU_DE !== 'undefined' && MX_TIEU_DE[c.maBieu]) || { vi: c.ten, cn: '' };
        return `
        <div class="xbc-card mb-3 p-3 rounded-4" style="background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.09);">
            <div class="mb-2">
                <div class="fw-bold">📋 ${escapeHtml(c.maBieu)} · ${escapeHtml(c.ten)}</div>
                ${td.cn ? `<div class="small opacity-75">${escapeHtml(td.cn)}</div>` : ''}
            </div>
            <div class="row g-2 align-items-end mb-2">
                <div class="col-auto">
                    <label class="form-label small mb-1">Từ ngày</label>
                    <input type="date" class="form-control form-control-sm qc-date-input" id="xbcTu_${i}" value="${today}">
                </div>
                <div class="col-auto">
                    <label class="form-label small mb-1">Đến ngày</label>
                    <input type="date" class="form-control form-control-sm qc-date-input" id="xbcDen_${i}" value="${today}">
                </div>
                ${c.theoMay ? `
                <div class="col-auto">
                    <label class="form-label small mb-1">Máy</label>
                    <select class="form-select form-select-sm" id="xbcMay_${i}">
                        <option value="">Tất cả máy</option>
                        ${['X2', 'X1'].map(x => `<optgroup label="${x === 'X2' ? 'Xưởng 2' : 'Xưởng 1'}">` + QC_THU_TU_MAY.filter(m => m <= TOTAL_MACHINES && (x === 'X2' ? m <= 10 : m >= 11))
                            .map(m => `<option value="${m}">${qcTenMayGon(m)}</option>`).join('') + '</optgroup>').join('')}
                    </select>
                </div>
                <div class="col-auto">
                    <div class="form-check mb-1">
                        <input type="checkbox" class="form-check-input" id="xbcTach_${i}" checked>
                        <label class="form-check-label small" for="xbcTach_${i}">Mỗi máy 1 sheet${c.dungForm ? ' (theo form khách hàng)' : ''}</label>
                    </div>
                </div>` : ''}
                ${c.coMaHang ? `
                <div class="col-auto" style="min-width:200px;">
                    <label class="form-label small mb-1">${escapeHtml(c.nhanMaHang || 'Mã hàng / khuôn')}</label>
                    <input type="text" class="form-control form-control-sm" id="xbcLoc_${i}" placeholder="Để trống nếu lấy tất cả">
                </div>` : ''}
            </div>
            <div class="d-flex gap-2 flex-wrap">
                <button type="button" class="btn btn-sm btn-outline-light rounded-pill px-3" onclick="xbcXemTruoc(${i})">👁️ Xem trước</button>
                <button type="button" class="btn btn-sm btn-3d-primary rounded-pill px-3" onclick="xbcXuatExcel(${i})">📊 Xuất Excel</button>
                <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-3" onclick="xbcXuatPdf(${i})">🖨️ In / lưu PDF</button>
                ${c.inMau ? `<button type="button" class="btn btn-sm btn-3d-amber rounded-pill px-3" onclick="xbcInMau(${i})" title="In từng phiếu đúng mẫu giấy khách hàng (A5), có con dấu IQC kiểm tra + Chủ quản QC/SX phê duyệt">🧾 In phiếu theo mẫu (A5)</button>` : ''}
            </div>
            <div id="xbcMsg_${i}" class="small mt-2"></div>
        </div>`;
    }).join('');
    root.innerHTML = `
    <div class="card">
        <div class="card-body">
            <h5 class="fw-bold text-info mb-1">📑 Xuất Báo Cáo (chuẩn Mattel)</h5>
            <small class="text-light opacity-75 d-block mb-3" style="font-size:11px;">Mỗi biểu dưới đây xuất đúng định dạng kiểm toán Mattel: tiêu đề song ngữ Việt–Trung + mã biểu/ngày xuất/người xuất, Excel/PDF đều tự lưu vào hồ sơ điện tử (D:\\audit mattel\\HoSoDienTu_HTZ). Chọn khoảng ngày (và ô lọc nếu có) rồi bấm 1 trong 3 nút.</small>
            ${theHtml}
        </div>
    </div>`;
}

async function xbcLayCfg(i) {
    let c = XBC_CARDS[i];
    let tuEl = document.getElementById(`xbcTu_${i}`), denEl = document.getElementById(`xbcDen_${i}`);
    let tu = tuEl.value, den = denEl.value || tu;
    let msgEl = document.getElementById(`xbcMsg_${i}`);
    if (!tu) { alert('⚠️ Chọn "Từ ngày".'); return null; }
    if (tu > den) [tu, den] = [den, tu];
    let maHangLoc = c.coMaHang ? (document.getElementById(`xbcLoc_${i}`).value || '').trim() : '';
    msgEl.textContent = '⏳ Đang lấy dữ liệu...'; msgEl.className = 'small mt-2 text-info';
    try {
        let data = await c.layDuLieu(tu, den, maHangLoc);
        msgEl.textContent = '';
        let cfg = Object.assign({ maBieu: c.maBieu, tuNgay: tu, denNgay: den }, data);
        if (c.theoMay) cfg = xbcTheoMay(c, cfg, parseInt((document.getElementById(`xbcMay_${i}`) || {}).value) || 0, !!(document.getElementById(`xbcTach_${i}`) || {}).checked);
        return cfg;
    } catch (e) {
        console.warn('Lỗi lấy dữ liệu xuất báo cáo', c.maBieu, e);
        msgEl.textContent = '⚠️ Lỗi lấy dữ liệu: ' + e.message; msgEl.className = 'small mt-2 text-danger';
        return null;
    }
}
async function xbcXemTruoc(i) { let cfg = await xbcLayCfg(i); if (cfg) mxXemTruoc(cfg); }
// mxDamBaoQuyenThuMuc() PHẢI gọi TRƯỚC xbcLayCfg() (không phải sau) — xbcLayCfg() đọc Firebase nhiều lượt (có thể
// mất vài giây), lúc đó cử chỉ bấm nút vừa rồi đã hết hạn nên xin quyền thư mục lúc đó sẽ không có tác dụng
// (xem ghi chú đầy đủ tại mxDamBaoQuyenThuMuc() trong js/export-chuan.js — lỗi thực tế người dùng báo 15/12/2026).
async function xbcXuatExcel(i) { await mxDamBaoQuyenThuMuc(); let cfg = await xbcLayCfg(i); if (cfg) await mxDongGoiExcel(cfg); }
async function xbcXuatPdf(i) { await mxDamBaoQuyenThuMuc(); let cfg = await xbcLayCfg(i); if (cfg) await mxDongGoiPdf(cfg); }

// ===================== 17/12: XUẤT THEO TỪNG MÁY (Mattel) =====================
// Lọc 1 máy và/hoặc tách mỗi máy 1 sheet. Dòng dữ liệu mang trường ẩn _m (mã nội bộ máy) do hàm layDuLieuXuat gắn.
function xbcLocDong(rows, hyperlinks, loc) {
    let giu = [], map = {};
    (rows || []).forEach((r, i) => { if (loc(r)) { map[i] = giu.length; giu.push(r); } });
    let hl = (hyperlinks || []).filter(h => map[h.r] !== undefined).map(h => Object.assign({}, h, { r: map[h.r] }));
    return { rows: giu, hyperlinks: hl };
}
function xbcTheoMay(card, cfg, mayLoc, tach) {
    let dsSheet = cfg.sheets && cfg.sheets.length ? cfg.sheets
        : [{ sheetName: cfg.sheetName || cfg.maBieu, columns: cfg.columns, rows: cfg.rows, ghiChuThem: cfg.ghiChuThem, hyperlinks: cfg.hyperlinks }];
    let rowsGoc = (dsSheet.find(s => s.rows) || {}).rows || [];
    let dsMay = [...new Set(rowsGoc.map(r => r._m).filter(Boolean))]
        .filter(m => !mayLoc || m === mayLoc)
        .sort((a, b) => (a <= 10 ? 0 : 1) - (b <= 10 ? 0 : 1) || a - b);   // Xưởng 2 trước, rồi Xưởng 1
    let tenSheet = m => qcTenMayGon(m).replace(/[\\\/\?\*\[\]:]/g, '-').substring(0, 28);
    let out = [];
    dsSheet.forEach(s => {
        if (!s.rows) return;   // sheet lưới thô (form) dựng lại bên dưới
        if (tach && !card.dungForm) {
            dsMay.forEach(m => { let x = xbcLocDong(s.rows, s.hyperlinks, r => r._m === m);
                if (x.rows.length) out.push(Object.assign({}, s, { sheetName: tenSheet(m), rows: x.rows, hyperlinks: x.hyperlinks })); });
        } else {
            let x = xbcLocDong(s.rows, s.hyperlinks, r => !mayLoc || r._m === mayLoc);
            out.push(Object.assign({}, s, x));
        }
    });
    if (card.dungForm) {
        let nhom = tach ? dsMay.map(m => [m, rowsGoc.filter(r => r._m === m)]) : [[mayLoc, rowsGoc.filter(r => !mayLoc || r._m === mayLoc)]];
        nhom.forEach(([m, rows]) => {
            if (!rows.length) return;
            let f = card.dungForm(rows);
            out.push({ sheetName: m ? 'Form ' + tenSheet(m) : 'BieuMauGoc', aoa: f.aoa, merges: f.merges, cols: f.cols, cellStyles: f.cellStyles });
        });
    }
    let kq = Object.assign({}, cfg, { sheets: out });
    delete kq.columns; delete kq.rows; delete kq.hyperlinks;
    if (mayLoc) kq.hauToTenFile = qcTenMayGon(mayLoc);
    else if (tach) kq.hauToTenFile = 'TheoMay';
    return kq;
}
async function xbcInMau(i) {
    let c = XBC_CARDS[i];
    let tu = document.getElementById(`xbcTu_${i}`).value, den = document.getElementById(`xbcDen_${i}`).value || tu;
    if (!tu) { alert('⚠️ Chọn "Từ ngày".'); return; }
    if (tu > den) [tu, den] = [den, tu];
    let may = parseInt((document.getElementById(`xbcMay_${i}`) || {}).value) || 0;
    let loc = (document.getElementById(`xbcLoc_${i}`) || {}).value || '';
    let msg = document.getElementById(`xbcMsg_${i}`);
    msg.textContent = '⏳ Đang dựng phiếu…'; msg.className = 'small mt-2 text-info';
    try { let n = await c.inMau(tu, den, may, loc.trim()); msg.textContent = n ? `✅ Đã mở ${n} phiếu để in / lưu PDF (mỗi phiếu 1 trang A5).` : ''; msg.className = 'small mt-2 text-success'; }
    catch (e) { msg.textContent = '⚠️ ' + e.message; msg.className = 'small mt-2 text-danger'; }
}
