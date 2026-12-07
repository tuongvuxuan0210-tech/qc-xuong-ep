/**
 * QC System - Tab 8: CHI PHÍ CHẤT LƯỢNG (Cost of Quality)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Mục đích: tính chi phí hàng lỗi CẦN SỬA (phát hiện nội bộ – Tab 1/2/4) và chi phí hàng
 * TRẢ VỀ phải sửa (Tab 5), DÙNG CHUNG CHO TẤT CẢ BỘ PHẬN (xưởng ép, xưởng in, lắp ráp...),
 * không nằm trong tab riêng của bộ phận nào.
 *
 * Dữ liệu Firebase:
 *   qc_chi_phi_v1/dongia/{maHangKey}   = { maHang, donGia, ghiChu, capNhatLuc, capNhatBoi }   (đơn giá sửa 1 sp, theo mã hàng – để tự điền)
 *   qc_chi_phi_v1/records/{ngày}/{id}  = { ngay, boPhan, loai, nguon, maHang, tenSP, soLuong,
 *                                           donGia, thanhTien, ghiChu, lienKetTraVe,
 *                                           nguoiNhap, t, capNhatLuc, capNhatBoi }
 *
 * Ghi chú thiết kế: chi phí được nhập TAY theo từng vụ việc (số lượng cần sửa x đơn giá sửa/sp).
 * Đơn giá có thể tra theo danh mục (quản lý ở nút "Đơn giá sửa") để tự điền, QC vẫn sửa tay được.
 * "➕ Lấy từ Lỗi trả về" giúp không phải gõ lại thông tin đã có ở Tab 5.
 */

const CPL_PATH = 'qc_chi_phi_v1';
const CPL_BO_PHAN = {
    XUONG1: '🏭 Xưởng 1 (ép)', XUONG2: '🏭 Xưởng 2 (ép)', XUONG_IN: '🖨️ Xưởng in',
    LAP_RAP: '🔧 Lắp ráp / CĐ sau', KHAC: '❓ Khác'
};
const CPL_LOAI = {
    NOI_BO: { ten: 'Hàng lỗi cần sửa (nội bộ)', icon: '🔧', cls: 'bg-warning text-dark' },
    TRA_VE: { ten: 'Hàng trả về phải sửa', icon: '📦', cls: 'bg-danger' }
};
const CPL_NGUON = ['Tab 1 - Máy ép & khuôn', 'Tab 2 - SP định kỳ', 'Tab 4 - P4 xưởng in', 'Tab 4 - OQC xưởng in', 'Tab 5 - Lỗi trả về', 'Khác'];

let cplStore = {};              // ngay -> { id: rec }
let cplDonGia = {};              // maHangKey -> { maHang, donGia, ghiChu }
let cplDonGiaBound = false;
let cplListenerRef = null;
let cplListenerRange = '';
let cplLastList = [];
let cplEditing = null;           // { date, id } khi sửa
let cplChartInst = null;
let cplTraVeCho = null;          // danh sách lỗi trả về CHƯA liên kết, hiển thị trong modal chọn nhanh
let cplPendingLienKet = null;     // '{date}_{id}' của lỗi trả về đang dùng để điền sẵn form thêm chi phí, chờ lưu

// ===================== TIỆN ÍCH =====================
function cplNum(v) { let n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function cplMaKey(ma) { return String(ma || '').trim().toUpperCase().replace(/[.#$\[\]\/]/g, '_'); }
function cplTien(v) { return (cplNum(v)).toLocaleString('vi-VN') + ' đ'; }
function cplId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

// ===================== KHỞI ĐỘNG / KHUNG (TAB 8) =====================
function cplKhoiDong() {
    if (!isConnected || !db || !isEditMode) return;
    cplDungKhung();
    if (!cplDonGiaBound) {
        cplDonGiaBound = true;
        db.ref(`${CPL_PATH}/dongia`).on('value', s => { cplDonGia = s.val() || {}; cplRender(); },
            err => console.warn('Không đọc được đơn giá sửa:', err));
    }
    cplTaiKhoangNgay();
}
function cplStop() {
    if (cplListenerRef) { try { cplListenerRef.off(); } catch (e) {} }
    if (db) { try { db.ref(`${CPL_PATH}/dongia`).off(); } catch (e) {} }
    cplListenerRef = null; cplListenerRange = ''; cplDonGiaBound = false;
    cplStore = {}; cplDonGia = {}; cplLastList = [];
}
function cplDungKhung() {
    let root = document.getElementById('cplRoot');
    if (!root || root.dataset.ready === '1') return;
    root.dataset.ready = '1';
    let today = getTodayISO();
    root.innerHTML = `
    <div class="card">
        <div class="qc-sticky-toolbar d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
                <h5 class="fw-bold text-info m-0">💰 Chi Phí Chất Lượng – Hàng Lỗi Cần Sửa &amp; Hàng Trả Về Phải Sửa</h5>
                <small class="text-light opacity-75" style="font-size: 11px;">Dùng chung cho tất cả bộ phận. Nhập số lượng cần sửa x đơn giá sửa/sp để theo dõi chi phí liên quan đến chất lượng theo thời gian.</small>
            </div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="small fw-bold text-info">Từ:</span>
                <input type="date" id="cplFromDate" class="form-control form-control-sm fw-bold text-center qc-date-input" style="width: 135px;" onchange="cplTaiKhoangNgay()">
                <span class="small fw-bold text-info">Đến:</span>
                <input type="date" id="cplToDate" class="form-control form-control-sm fw-bold text-center qc-date-input" style="width: 135px;" onchange="cplTaiKhoangNgay()">
                <select id="cplFilterBoPhan" class="form-select form-select-sm fw-bold qc-select-source" style="width: 165px;" onchange="cplRender()">
                    <option value="ALL">Bộ phận: Tất cả</option>
                    ${Object.keys(CPL_BO_PHAN).map(k => `<option value="${k}">${CPL_BO_PHAN[k]}</option>`).join('')}
                </select>
                <select id="cplFilterLoai" class="form-select form-select-sm fw-bold qc-select-source" style="width: 175px;" onchange="cplRender()">
                    <option value="ALL">Loại: Tất cả</option>
                    <option value="NOI_BO">🔧 Hàng lỗi cần sửa</option>
                    <option value="TRA_VE">📦 Hàng trả về phải sửa</option>
                </select>
                <input type="search" id="cplSearch" class="form-control form-control-sm qc-date-input" style="width: 160px;" placeholder="🔍 Mã hàng, ghi chú…" oninput="cplRender()">
                <button class="btn btn-sm btn-outline-secondary fw-bold rounded-pill px-3" onclick="cplMoBangDonGia()">⚙️ Đơn giá sửa</button>
                <button class="btn btn-sm btn-outline-info fw-bold rounded-pill px-3" onclick="cplXuatExcel()">📊 Excel</button>
                <button class="btn btn-sm btn-3d-amber px-3" onclick="cplMoChonTraVe()">↩️ Lấy từ Lỗi trả về</button>
                <button class="btn btn-sm btn-3d-ruby px-3" onclick="cplMoForm()">➕ Thêm chi phí</button>
            </div>
        </div>

        <div class="row g-2 mb-3">
            <div class="col-md col-6"><div class="kpi-card kpi-card-red"><div class="kpi-card-title small">💰 Tổng Chi Phí (kỳ xem)</div><div class="kpi-num text-danger" id="cplKpiTong" style="font-size: 20px;">0 đ</div></div></div>
            <div class="col-md col-6"><div class="kpi-card kpi-card-amber"><div class="kpi-card-title small">🔧 Hàng Lỗi Cần Sửa (nội bộ)</div><div class="kpi-num text-warning" id="cplKpiNoiBo" style="font-size: 20px;">0 đ</div></div></div>
            <div class="col-md col-6"><div class="kpi-card kpi-card-blue"><div class="kpi-card-title small">📦 Hàng Trả Về Phải Sửa</div><div class="kpi-num text-info" id="cplKpiTraVe" style="font-size: 20px;">0 đ</div></div></div>
            <div class="col-md col-6"><div class="kpi-card kpi-card-purple"><div class="kpi-card-title small">🔢 Số Vụ / SL Cần Sửa</div><div class="kpi-num" id="cplKpiSoVu">0</div><div class="small opacity-75" id="cplKpiSoLuong"></div></div></div>
        </div>

        <div class="card chart-3d-card mb-3 p-3">
            <div class="fw-bold text-info mb-2">📊 Chi Phí Theo Bộ Phận (kỳ đang xem)</div>
            <div style="position:relative;height:240px;width:100%;"><canvas id="cplChart"></canvas></div>
        </div>

        <div class="table-responsive">
            <table class="table table-bordered align-middle text-center" style="min-width: 920px;">
                <thead><tr>
                    <th style="width: 40px;">STT</th>
                    <th style="width: 90px;">Ngày</th>
                    <th style="width: 110px;">Bộ phận</th>
                    <th style="width: 120px;">Loại / Nguồn</th>
                    <th style="width: 150px;">Mã hàng / Tên SP</th>
                    <th style="width: 70px;">SL cần sửa</th>
                    <th style="width: 90px;">Đơn giá</th>
                    <th style="width: 100px; background: linear-gradient(180deg, #e11d48 0%, #be123c 100%) !important;">Thành tiền</th>
                    <th style="width: 140px;">Ghi chú</th>
                    <th style="width: 110px;">Thao tác</th>
                </tr></thead>
                <tbody id="cplTbody"><tr><td colspan="10" class="text-center text-info py-4 fw-bold">⌛ Đang tải dữ liệu chi phí chất lượng...</td></tr></tbody>
            </table>
        </div>
    </div>
    <div id="cplToast" class="in-toast"></div>`;
}

// ===================== TẢI DỮ LIỆU THEO KHOẢNG NGÀY =====================
function cplRange() {
    let f = document.getElementById('cplFromDate'), t = document.getElementById('cplToDate');
    let today = getTodayISO();
    if (f && !f.value) f.value = (function (iso, n) { let [y, m, d] = iso.split('-').map(Number); let x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; })(today, -29);
    if (t && !t.value) t.value = today;
    let from = f ? f.value : today, to = t ? t.value : today;
    if (from > to) [from, to] = [to, from];
    return { from, to };
}
function cplTaiKhoangNgay() {
    if (!isEditMode) return;
    let { from, to } = cplRange();
    let dates = getDatesInRange(from, to);
    if (!isConnected || !db) { cplRender(); return; }
    let rangeKey = `${from}|${to}`;
    if (cplListenerRange !== rangeKey) {
        if (cplListenerRef) cplListenerRef.off();
        cplListenerRange = rangeKey;
        cplListenerRef = db.ref(`${CPL_PATH}/records`).orderByKey().startAt(from).endAt(to);
        cplListenerRef.on('value', snap => {
            let val = snap.val() || {};
            dates.forEach(d => { cplStore[d] = val[d] || {}; });
            cplRender();
        }, err => { console.warn('Không đọc được chi phí chất lượng:', err); cplToast('⚠️ Không đọc được dữ liệu (kiểm tra Firebase Rules nhánh ' + CPL_PATH + ')', true); });
    }
    cplRender();
}
function cplThuThapTheoNgay(date) {
    let day = cplStore[date] || {};
    return Object.keys(day).map(id => ({ date, id, rec: day[id] }));
}

// ===================== HIỂN THỊ =====================
function cplRender() {
    if (!isEditMode) return;
    let tbody = document.getElementById('cplTbody');
    if (!tbody) return;
    let { from, to } = cplRange();
    let dates = getDatesInRange(from, to);
    let fBoPhan = document.getElementById('cplFilterBoPhan')?.value || 'ALL';
    let fLoai = document.getElementById('cplFilterLoai')?.value || 'ALL';
    let q = (document.getElementById('cplSearch')?.value || '').trim().toLowerCase();

    let all = [];
    dates.forEach(d => all.push(...cplThuThapTheoNgay(d)));

    let list = all.filter(it => {
        let r = it.rec;
        if (fBoPhan !== 'ALL' && r.boPhan !== fBoPhan) return false;
        if (fLoai !== 'ALL' && r.loai !== fLoai) return false;
        if (q) {
            let hay = [r.maHang, r.tenSP, r.ghiChu, r.nguon].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    }).sort((a, b) => (b.date + (b.rec.t || 0)).localeCompare(a.date + (a.rec.t || 0)));
    cplLastList = list;

    // KPI
    let tong = list.reduce((s, it) => s + cplNum(it.rec.thanhTien), 0);
    let noiBo = list.filter(it => it.rec.loai === 'NOI_BO').reduce((s, it) => s + cplNum(it.rec.thanhTien), 0);
    let traVe = list.filter(it => it.rec.loai === 'TRA_VE').reduce((s, it) => s + cplNum(it.rec.thanhTien), 0);
    let soLuong = list.reduce((s, it) => s + cplNum(it.rec.soLuong), 0);
    let set = (id, v) => { let el = document.getElementById(id); if (el) el.textContent = v; };
    set('cplKpiTong', cplTien(tong));
    set('cplKpiNoiBo', cplTien(noiBo));
    set('cplKpiTraVe', cplTien(traVe));
    set('cplKpiSoVu', list.length);
    set('cplKpiSoLuong', `${soLuong.toLocaleString('vi-VN')} sp cần sửa`);

    cplVeChart(list);

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="10" class="text-center py-4 text-success fw-bold">🎉 Không có chi phí chất lượng nào từ ${qcNgayNgan(from)} đến ${qcNgayNgan(to)}${fBoPhan !== 'ALL' || fLoai !== 'ALL' || q ? ' (theo bộ lọc đang chọn)' : ''}.</td></tr>`;
        return;
    }
    tbody.innerHTML = list.map((it, idx) => {
        let r = it.rec, lo = CPL_LOAI[r.loai] || CPL_LOAI.NOI_BO;
        return `<tr>
            <td class="fw-bold">${idx + 1}</td>
            <td class="fw-bold text-info small">${escapeHtml(qcNgayNgan(it.date))}</td>
            <td class="small fw-bold">${escapeHtml(CPL_BO_PHAN[r.boPhan] || r.boPhan || '—')}</td>
            <td class="small"><span class="badge ${lo.cls}">${lo.icon} ${lo.ten}</span><div class="opacity-75 mt-1">${escapeHtml(r.nguon || '')}</div></td>
            <td class="text-start small"><div class="fw-bold">${escapeHtml(r.maHang || '—')}</div><div>${escapeHtml(r.tenSP || '')}</div></td>
            <td class="fw-bold">${cplNum(r.soLuong).toLocaleString('vi-VN')}</td>
            <td class="small">${cplNum(r.donGia).toLocaleString('vi-VN')} đ</td>
            <td class="fw-bold text-danger fs-6">${cplNum(r.thanhTien).toLocaleString('vi-VN')} đ</td>
            <td class="text-start small">${escapeHtml(r.ghiChu || '')}</td>
            <td class="text-nowrap">
                <button type="button" class="btn btn-sm btn-outline-info py-0 px-2" onclick="cplMoForm('${it.date}','${it.id}')">✏️ Sửa</button>
                <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2 mt-1" onclick="cplXoa('${it.date}','${it.id}')">🗑️</button>
            </td>
        </tr>`;
    }).join('');
}

function cplVeChart(list) {
    if (typeof Chart === 'undefined') return;
    let canvas = document.getElementById('cplChart');
    if (!canvas) return;
    if (cplChartInst) { cplChartInst.destroy(); cplChartInst = null; }
    let keys = Object.keys(CPL_BO_PHAN);
    let noiBo = keys.map(k => list.filter(it => it.rec.boPhan === k && it.rec.loai === 'NOI_BO').reduce((s, it) => s + cplNum(it.rec.thanhTien), 0));
    let traVe = keys.map(k => list.filter(it => it.rec.boPhan === k && it.rec.loai === 'TRA_VE').reduce((s, it) => s + cplNum(it.rec.thanhTien), 0));
    const isLightMode = (document.documentElement.getAttribute('data-theme') === 'light');
    let axisColor = isLightMode ? '#44403c' : '#cbd5e1', gridColor = isLightMode ? 'rgba(68,64,60,0.1)' : 'rgba(255,255,255,0.08)';
    cplChartInst = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: keys.map(k => CPL_BO_PHAN[k]),
            datasets: [
                { label: 'Hàng lỗi cần sửa', data: noiBo, backgroundColor: '#f59e0b' },
                { label: 'Hàng trả về phải sửa', data: traVe, backgroundColor: '#f87171' }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, stacked: true, ticks: { color: axisColor, callback: v => v.toLocaleString('vi-VN') }, grid: { color: gridColor } },
                x: { stacked: true, ticks: { color: axisColor }, grid: { display: false } }
            },
            plugins: {
                legend: { labels: { color: axisColor } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y.toLocaleString('vi-VN')} đ` } }
            }
        }
    });
}

// ===================== THÊM / SỬA CHI PHÍ =====================
function cplMoForm(date, id) {
    if (!checkAuthOrAlert()) return;
    cplEditing = (date && id) ? { date, id } : null;
    let r = cplEditing ? ((cplStore[date] || {})[id] || {}) : {};
    if (!cplEditing) cplPendingLienKet = null;
    // dkTaoModal chỉ TẠO khung modal 1 lần (lần gọi sau chỉ trả về modal có sẵn, không ghi lại tiêu đề/footer) –
    // nên tiêu đề và nút Xóa (chỉ hiện khi đang sửa) phải cập nhật lại sau khi tạo, mỗi lần mở.
    let el = dkTaoModal('cplModal', '', '',
        `<button type="button" class="btn btn-sm btn-secondary rounded-pill px-3" data-bs-dismiss="modal">Hủy</button>
         <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-3 me-auto d-none" id="cplBtnXoa" onclick="cplXoa(cplEditing && cplEditing.date, cplEditing && cplEditing.id, true)">🗑️ Xóa</button>
         <button type="button" class="btn btn-sm btn-3d-emerald px-4" onclick="cplLuu()">✅ Lưu</button>`, false);
    document.getElementById('cplModalTitle').textContent = cplEditing ? '✏️ Sửa Chi Phí Chất Lượng' : '➕ Thêm Chi Phí Chất Lượng';
    document.getElementById('cplBtnXoa').classList.toggle('d-none', !cplEditing);
    document.getElementById('cplModalBody').innerHTML = `
        <div class="row g-2">
            <div class="col-md-4"><label class="small fw-bold">Ngày phát sinh <span class="text-danger">*</span></label>
                <input type="date" class="form-control form-control-sm fw-bold" id="cplNgay" value="${r.ngay || date || getTodayISO()}"></div>
            <div class="col-md-4"><label class="small fw-bold">Bộ phận <span class="text-danger">*</span></label>
                <select class="form-select form-select-sm fw-bold" id="cplBoPhan">${Object.keys(CPL_BO_PHAN).map(k => `<option value="${k}" ${r.boPhan === k ? 'selected' : ''}>${CPL_BO_PHAN[k]}</option>`).join('')}</select></div>
            <div class="col-md-4"><label class="small fw-bold">Loại chi phí <span class="text-danger">*</span></label>
                <select class="form-select form-select-sm fw-bold" id="cplLoai" onchange="cplGoiYNguon()">
                    <option value="NOI_BO" ${r.loai !== 'TRA_VE' ? 'selected' : ''}>🔧 Hàng lỗi cần sửa (nội bộ)</option>
                    <option value="TRA_VE" ${r.loai === 'TRA_VE' ? 'selected' : ''}>📦 Hàng trả về phải sửa</option>
                </select></div>
            <div class="col-md-4"><label class="small fw-bold">Nguồn phát hiện</label>
                <select class="form-select form-select-sm" id="cplNguon">${CPL_NGUON.map(n => `<option ${r.nguon === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
            <div class="col-md-4"><label class="small fw-bold">Mã hàng <span class="text-danger">*</span></label>
                <input class="form-control form-control-sm" id="cplMaHang" value="${escapeHtml(r.maHang || '')}" onchange="cplTraCuuDonGia()" placeholder="VD: PKW4930"></div>
            <div class="col-md-4"><label class="small fw-bold">Tên sản phẩm</label>
                <input class="form-control form-control-sm" id="cplTenSP" value="${escapeHtml(r.tenSP || '')}"></div>
            <div class="col-md-4"><label class="small fw-bold">Số lượng cần sửa <span class="text-danger">*</span></label>
                <input type="number" min="0" class="form-control form-control-sm fw-bold" id="cplSoLuong" value="${r.soLuong ?? ''}" oninput="cplTinhThanhTien()"></div>
            <div class="col-md-4"><label class="small fw-bold">Đơn giá sửa / sp (đ) <span class="text-danger">*</span></label>
                <input type="number" min="0" class="form-control form-control-sm fw-bold" id="cplDonGia" value="${r.donGia ?? ''}" oninput="cplTinhThanhTien()"></div>
            <div class="col-md-4"><label class="small fw-bold">Thành tiền</label>
                <input type="text" class="form-control form-control-sm fw-bold text-danger" id="cplThanhTienHienThi" value="${cplNum(r.thanhTien).toLocaleString('vi-VN')} đ" readonly></div>
            <div class="col-12"><label class="small fw-bold">Ghi chú</label>
                <textarea class="form-control form-control-sm" id="cplGhiChu" rows="2">${escapeHtml(r.ghiChu || '')}</textarea></div>
        </div>
        <div class="small opacity-75 mt-2" id="cplGoiYDonGia"></div>`;
    cplTraCuuDonGia(true);
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function cplGoiYNguon() {
    let loai = document.getElementById('cplLoai')?.value;
    let nguonSel = document.getElementById('cplNguon');
    if (nguonSel && loai === 'TRA_VE') nguonSel.value = 'Tab 5 - Lỗi trả về';
}
function cplTraCuuDonGia(giuNguyen) {
    let ma = document.getElementById('cplMaHang')?.value || '';
    let dg = cplDonGia[cplMaKey(ma)];
    let goi = document.getElementById('cplGoiYDonGia');
    if (dg && dg.donGia) {
        if (goi) goi.innerHTML = `💡 Đơn giá đã lưu cho <b>${escapeHtml(dg.maHang)}</b>: ${cplNum(dg.donGia).toLocaleString('vi-VN')} đ/sp${dg.ghiChu ? ' – ' + escapeHtml(dg.ghiChu) : ''}`;
        let dgInput = document.getElementById('cplDonGia');
        if (dgInput && (!giuNguyen || !dgInput.value)) { dgInput.value = dg.donGia; cplTinhThanhTien(); }
    } else if (goi) {
        goi.innerHTML = ma ? `ℹ️ Chưa có đơn giá lưu sẵn cho mã này – vào "⚙️ Đơn giá sửa" để thêm, lần sau tự điền.` : '';
    }
}
function cplTinhThanhTien() {
    let sl = cplNum(document.getElementById('cplSoLuong')?.value);
    let dg = cplNum(document.getElementById('cplDonGia')?.value);
    let el = document.getElementById('cplThanhTienHienThi');
    if (el) el.value = (sl * dg).toLocaleString('vi-VN') + ' đ';
}
async function cplLuu() {
    if (!checkAuthOrAlert()) return;
    let g = id => (document.getElementById(id)?.value || '').trim();
    let ngay = g('cplNgay');
    let soLuong = cplNum(g('cplSoLuong')), donGia = cplNum(g('cplDonGia'));
    let rec = {
        ngay, boPhan: g('cplBoPhan'), loai: g('cplLoai'), nguon: g('cplNguon'),
        maHang: g('cplMaHang'), tenSP: g('cplTenSP'),
        soLuong, donGia, thanhTien: soLuong * donGia,
        ghiChu: g('cplGhiChu'),
        capNhatLuc: new Date().toLocaleString('vi-VN'), capNhatBoi: (currentUser && currentUser.email) || ''
    };
    let thieu = [];
    if (!ngay) thieu.push('Ngày phát sinh');
    if (!rec.maHang) thieu.push('Mã hàng');
    if (!(soLuong > 0)) thieu.push('Số lượng cần sửa');
    if (!(donGia > 0)) thieu.push('Đơn giá sửa/sp');
    if (thieu.length) { alert('⚠️ Còn thiếu: ' + thieu.join(', ')); return; }
    if (!isConnected || !db) { alert('⚠️ Chưa kết nối Firebase!'); return; }

    let isNew = !cplEditing;
    let id = cplEditing ? cplEditing.id : cplId();
    let cu = cplEditing ? ((cplStore[cplEditing.date] || {})[cplEditing.id] || {}) : {};
    rec.t = cu.t || Date.now();
    rec.nguoiNhap = cu.nguoiNhap || ((currentUser && currentUser.email) || '').split('@')[0];
    if (cu.lienKetTraVe) rec.lienKetTraVe = cu.lienKetTraVe;
    else if (isNew && cplPendingLienKet) rec.lienKetTraVe = cplPendingLienKet;

    let updates = {};
    if (cplEditing && cplEditing.date !== ngay) updates[`${CPL_PATH}/records/${cplEditing.date}/${id}`] = null;
    updates[`${CPL_PATH}/records/${ngay}/${id}`] = rec;
    try {
        await db.ref().update(updates);
        bootstrap.Modal.getInstance(document.getElementById('cplModal'))?.hide();
        cplToast(isNew ? '✅ Đã thêm chi phí chất lượng' : '✅ Đã lưu thay đổi');
        cplEditing = null; cplPendingLienKet = null;
    } catch (err) {
        alert('⚠️ Lỗi lưu: ' + err.message + '\n(Nếu báo PERMISSION_DENIED: cần mở quyền ghi nhánh "' + CPL_PATH + '" trong Firebase Rules)');
    }
}
function cplXoa(date, id, dongModal) {
    if (!checkAuthOrAlert()) return;
    if (!confirm('Xóa bản ghi chi phí chất lượng này? Không thể hoàn tác.')) return;
    db.ref(`${CPL_PATH}/records/${date}/${id}`).remove()
        .then(() => { if (dongModal) bootstrap.Modal.getInstance(document.getElementById('cplModal'))?.hide(); cplToast('🗑️ Đã xóa'); })
        .catch(err => alert('⚠️ Lỗi xóa: ' + err.message));
}

// ===================== ĐƠN GIÁ SỬA THEO MÃ HÀNG (DANH MỤC) =====================
function cplMoBangDonGia() {
    if (!checkAuthOrAlert()) return;
    let el = dkTaoModal('cplDonGiaModal', '⚙️ Đơn Giá Sửa Theo Mã Hàng', '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>`, true);
    cplVeBangDonGia();
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function cplVeBangDonGia() {
    let body = document.getElementById('cplDonGiaModalBody');
    if (!body) return;
    let ds = Object.keys(cplDonGia).map(k => Object.assign({ k }, cplDonGia[k])).sort((a, b) => String(a.maHang).localeCompare(String(b.maHang)));
    let dong = ds.map(d => {
        let maEsc = escapeHtml(d.maHang).replace(/'/g, "\\'");
        return `<tr>
            <td class="fw-bold text-start">${escapeHtml(d.maHang)}</td>
            <td><input type="number" min="0" class="form-control form-control-sm fw-bold text-center" id="cplGia_${d.k}" value="${d.donGia || ''}" onchange="cplLuuDonGia('${d.k}', '${maEsc}', this.value, document.getElementById('cplGc_${d.k}').value)"></td>
            <td><input type="text" class="form-control form-control-sm" id="cplGc_${d.k}" value="${escapeHtml(d.ghiChu || '')}" onchange="cplLuuDonGia('${d.k}', '${maEsc}', document.getElementById('cplGia_${d.k}').value, this.value)"></td>
            <td><button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="cplXoaDonGia('${d.k}')">🗑️</button></td>
        </tr>`;
    }).join('');
    body.innerHTML = `
        <div class="small opacity-75 mb-2">Đơn giá sửa 1 sản phẩm theo mã hàng – dùng để TỰ ĐIỀN khi thêm chi phí chất lượng (vẫn sửa tay được mỗi lần nhập).</div>
        <div class="row g-2 mb-3">
            <div class="col-5"><input type="text" class="form-control form-control-sm fw-bold" id="cplMaMoi" placeholder="Mã hàng mới"></div>
            <div class="col-3"><input type="number" min="0" class="form-control form-control-sm" id="cplGiaMoi" placeholder="Đơn giá (đ)"></div>
            <div class="col-4"><button type="button" class="btn btn-sm btn-3d-emerald w-100" onclick="cplThemDonGiaMoi()">➕ Thêm</button></div>
        </div>
        <div class="table-responsive"><table class="table table-bordered table-sm align-middle text-center mb-0">
            <thead><tr><th>Mã hàng</th><th style="width:140px;">Đơn giá (đ)</th><th>Ghi chú</th><th style="width:60px;"></th></tr></thead>
            <tbody>${dong || '<tr><td colspan="4" class="opacity-75">Chưa có đơn giá nào</td></tr>'}</tbody>
        </table></div>`;
}
function cplThemDonGiaMoi() {
    let ma = (document.getElementById('cplMaMoi')?.value || '').trim();
    let gia = cplNum(document.getElementById('cplGiaMoi')?.value);
    if (!ma) { alert('⚠️ Nhập mã hàng.'); return; }
    if (!(gia > 0)) { alert('⚠️ Nhập đơn giá hợp lệ.'); return; }
    cplLuuDonGia(cplMaKey(ma), ma, gia, '');
    document.getElementById('cplMaMoi').value = ''; document.getElementById('cplGiaMoi').value = '';
}
function cplLuuDonGia(key, maHang, gia, ghiChu) {
    if (!checkAuthOrAlert() || !db) return;
    db.ref(`${CPL_PATH}/dongia/${key}`).set({
        maHang, donGia: cplNum(gia), ghiChu: ghiChu || '',
        capNhatLuc: new Date().toLocaleString('vi-VN'), capNhatBoi: (currentUser && currentUser.email) || ''
    }).then(() => cplToast('✅ Đã lưu đơn giá')).catch(e => alert('⚠️ ' + e.message));
}
function cplXoaDonGia(key) {
    if (!checkAuthOrAlert() || !db) return;
    if (!confirm('Xóa đơn giá này?')) return;
    db.ref(`${CPL_PATH}/dongia/${key}`).remove().catch(e => alert('⚠️ ' + e.message));
}

// ===================== LẤY NHANH TỪ TAB 5 (LỖI TRẢ VỀ) =====================
function cplMoChonTraVe() {
    if (!checkAuthOrAlert()) return;
    let { from, to } = cplRange();
    let el = dkTaoModal('cplTraVeModal', '↩️ Lấy Chi Phí Từ Lỗi Trả Về', '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>`, true);
    document.getElementById('cplTraVeModalBody').innerHTML = `<div class="text-center text-info py-3 fw-bold">⌛ Đang tải lỗi trả về từ ${qcNgayNgan(from)} đến ${qcNgayNgan(to)}...</div>`;
    bootstrap.Modal.getOrCreateInstance(el).show();
    if (!isConnected || !db) { document.getElementById('cplTraVeModalBody').innerHTML = `<div class="text-center text-danger py-3">⚠️ Chưa kết nối Firebase.</div>`; return; }
    db.ref(typeof RV_PATH !== 'undefined' ? RV_PATH : 'qc_return_store_v1').orderByKey().startAt(from).endAt(to).once('value').then(snap => {
        let val = snap.val() || {};
        let list = [];
        Object.keys(val).forEach(date => {
            let day = val[date] || {};
            Object.keys(day).forEach(id => {
                let r = day[id] || {};
                let daLienKet = cplThuThapTheoNgay(date).some(it => it.rec.lienKetTraVe === `${date}_${id}`);
                list.push({ date, id, r, daLienKet });
            });
        });
        list.sort((a, b) => b.date.localeCompare(a.date));
        cplTraVeCho = list;
        cplVeDanhSachTraVe();
    }).catch(err => { document.getElementById('cplTraVeModalBody').innerHTML = `<div class="text-center text-danger py-3">⚠️ Lỗi tải: ${escapeHtml(err.message)}</div>`; });
}
function cplVeDanhSachTraVe() {
    let body = document.getElementById('cplTraVeModalBody');
    if (!body) return;
    if (!cplTraVeCho || !cplTraVeCho.length) { body.innerHTML = `<div class="text-center text-success py-3 fw-bold">🎉 Không có lỗi trả về nào trong khoảng ngày đang xem.</div>`; return; }
    body.innerHTML = `<div class="table-responsive"><table class="table table-bordered table-sm align-middle text-center mb-0">
        <thead><tr><th>Ngày nhận</th><th>Mã hàng / SP</th><th>SL trả về</th><th>SL hủy</th><th>Xử lý</th><th style="width:140px;"></th></tr></thead>
        <tbody>${cplTraVeCho.map((it, i) => `<tr>
            <td class="small fw-bold">${escapeHtml(qcNgayNgan(it.date))}</td>
            <td class="text-start small"><div class="fw-bold">${escapeHtml(it.r.maHang || '—')}</div><div>${escapeHtml(it.r.tenSP || '')}</div></td>
            <td class="fw-bold text-danger">${cplNum(it.r.slTra)}</td>
            <td>${cplNum(it.r.slHuy) || '—'}</td>
            <td class="small text-start">${escapeHtml(it.r.xuLy || '—')}</td>
            <td>${it.daLienKet ? '<span class="badge bg-success">✅ Đã lấy</span>' : `<button type="button" class="btn btn-sm btn-3d-amber py-1 px-2" onclick="cplDungTraVe(${i})">➕ Dùng dòng này</button>`}</td>
        </tr>`).join('')}</tbody>
    </table></div>`;
}
function cplDungTraVe(i) {
    let it = cplTraVeCho[i];
    if (!it) return;
    bootstrap.Modal.getInstance(document.getElementById('cplTraVeModal'))?.hide();
    let slCanSua = Math.max(0, cplNum(it.r.slTra) - cplNum(it.r.slHuy));
    cplMoForm();
    cplPendingLienKet = `${it.date}_${it.id}`;   // ghi dấu để cplLuu() lưu liên kết, tránh lấy trùng lần sau
    let setv = (id, v) => { let el = document.getElementById(id); if (el && v !== undefined && v !== '') el.value = v; };
    document.getElementById('cplLoai').value = 'TRA_VE';
    document.getElementById('cplNguon').value = 'Tab 5 - Lỗi trả về';
    setv('cplNgay', it.date);
    setv('cplMaHang', it.r.maHang); setv('cplTenSP', it.r.tenSP);
    setv('cplSoLuong', slCanSua || it.r.slTra);
    setv('cplGhiChu', `Lấy từ Lỗi trả về ngày ${qcNgayNgan(it.date)}${it.r.xuLy ? ' – xử lý: ' + it.r.xuLy : ''}`);
    document.getElementById('cplBoPhan').value = (it.r.benTra === 'Xưởng in') ? 'XUONG_IN' : 'LAP_RAP';
    cplTraCuuDonGia();
    cplTinhThanhTien();
}

// ===================== XUẤT EXCEL =====================
function cplXuatExcel() {
    if (!cplLastList.length) { alert('Không có dữ liệu chi phí chất lượng để xuất!'); return; }
    let { from, to } = cplRange();
    let rows = cplLastList.map((it, i) => {
        let r = it.rec, lo = CPL_LOAI[r.loai] || CPL_LOAI.NOI_BO;
        return {
            'STT': i + 1, 'Ngày': it.date, 'Bộ Phận': CPL_BO_PHAN[r.boPhan] || r.boPhan || '',
            'Loại Chi Phí': lo.ten, 'Nguồn Phát Hiện': r.nguon || '',
            'Mã Hàng': r.maHang || '', 'Tên SP': r.tenSP || '',
            'SL Cần Sửa': r.soLuong || 0, 'Đơn Giá (đ)': r.donGia || 0, 'Thành Tiền (đ)': r.thanhTien || 0,
            'Ghi Chú': r.ghiChu || '', 'Người Nhập': r.nguoiNhap || ''
        };
    });
    let ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
    ws['!cols'] = Object.keys(rows[0]).map(k => ({ wch: /Ghi Chú|Tên SP/.test(k) ? 32 : 14 }));
    XLSX.utils.book_append_sheet(wb, ws, 'ChiPhiChatLuong');
    XLSX.writeFile(wb, `QC_ChiPhiChatLuong_${from}_den_${to}.xlsx`);
}

function cplToast(msg, bad) {
    let el = document.getElementById('cplToast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'in-toast show' + (bad ? ' bad' : '');
    clearTimeout(cplToast._t);
    cplToast._t = setTimeout(() => { el.className = 'in-toast'; }, 3200);
}
