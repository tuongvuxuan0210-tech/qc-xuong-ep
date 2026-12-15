/**
 * QC System - Tab 9: OQC HÀNG ÉP XUẤT (kiểm lô theo AQL, quét tem)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Quy trình: QC quét QR trên tem lô (tem in sẵn từ hệ thống trạm cân) -> phần mềm tự tách
 * Mã hàng/Số lượng/Lot/Order (sửa tay được nếu quét sai). Số lượng có thể linh động: quét 1
 * túi/bao là đủ, hoặc quét NHIỀU túi/bao thuộc cùng 1 lô xuất — hệ thống tự CỘNG DỒN tổng số
 * lượng của tất cả các tem đã quét rồi mới tra bảng AQL theo tổng đó (xem oqcEpDangGom).
 * Tra cỡ mẫu theo bảng AQL (ANSI/ASQ Z1.4-2008, mức kiểm tra chung II, lấy mẫu 1 lần - kiểm
 * thường, theo file "HT-Z-WI-03 Phụ lục 1" công ty cung cấp ngày 2026-12-09) -> QC nhập số lỗi
 * đếm được theo 3 mức (An toàn CRI / Nặng MAJ / Nhẹ MIN) -> hệ thống tự so Ac/Re, kết luận
 * Đạt/Không đạt. Không đạt lần 1 hoặc 2 -> trả về sửa rồi kiểm lại (tối đa 3 lần); lần 3 vẫn
 * Không đạt -> chuyển trạng thái "Báo QA / Trưởng bộ phận", khoá không kiểm thêm trên phiếu đó.
 *
 * Mattel tại xưởng áp dụng: CRI (an toàn) Ac0/Re1; MAJ (lỗi nặng) AQL 0.65; MIN (lỗi nhẹ) AQL 1.5
 * (đúng theo ★ trong file gốc). Bảng đầy đủ chép lại ở OQC_AQL_BANG bên dưới — nếu khách hàng
 * khác áp dụng mức AQL khác, sửa lại các cột maj/min_ cho đúng cột AQL tương ứng trong file gốc.
 *
 * Nội dung mã vạch/QR trên tem đã được xác nhận đúng là "MãHàng|SốLượng||SốLô" (2026-12-14).
 *
 * Báo cáo kiểm OQC hàng ngày được lưu lại và xuất ra "hồ sơ điện tử" cùng cơ chế với các biểu
 * Mattel khác (js/export-chuan.js: tiêu đề song ngữ + mã biểu/ngày xuất/người xuất + tự lưu vào
 * D:\audit mattel\HoSoDienTu_HTZ\HT-Z-WI-03_OQC_AQL\) — xem oqcEpXuatExcel() bên dưới.
 *
 * Khi nhập kết quả lần kiểm, QC chụp/chọn được ảnh lỗi (nút "📷 Chụp / chọn ảnh lỗi" trong form
 * kiểm) — dùng chung compressImage() (js/image-service.js) để nén ảnh rồi tải lên Google Drive
 * qua webhook Apps Script sẵn có (giống Tab 7 FAI/Tab 5 Trả về), lưu link vào lanKiem[lan].anh.
 * Lịch sử các lần kiểm hiện nút xem ảnh (🖼️) qua previewDefectImage() dùng chung.
 *
 * Dữ liệu Firebase: qc_oqc_ep_v1/{ngày}/{id} = {
 *   tems: [ {raw,maHang,soLuong,lot,order,ca,may}, ... ]  (mọi tem/túi đã quét gộp vào lô này),
 *   raw, maHang, soLuong (= tổng số lượng tất cả tems), lot, order, ca, may, xuong,
 *   aql: { ma, nBase, cri:{n,ac,re}, maj:{n,ac,re}, min:{n,ac,re}, nLayMau, kiem100 },
 *   lanKiem: { 1: {ngCri,ngMaj,ngMin, ghiChu, nguoiKt, oqcKy, dat, anh:[{file,url}], at}, 2:{...}, 3:{...} },
 *   lanHienTai, trangThai: 'dang_kiem' | 'dat' | 'khong_dat_bao_qa',
 *   nguoiTao, at, updatedAt
 * }
 */

const OQC_PATH = 'qc_oqc_ep_v1';

// ===================== 1. BẢNG AQL (HT-Z-WI-03 Phụ lục 1, mức kiểm II, 2026-12-09) =====================
// Mỗi dòng: cỡ lô [min,max] | chữ mã | cỡ mẫu cơ bản n | MAJ (AQL 0.65): n/Ac/Re | MIN (AQL 1.5): n/Ac/Re
// CRI (an toàn) luôn Ac=0/Re=1, lấy đúng cỡ mẫu cơ bản n của dòng tương ứng (không có cột riêng trong file gốc).
const OQC_AQL_BANG = [
    { min: 2, max: 8, ma: 'A', n: 2, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 8, ac: 0, re: 1 } },
    { min: 9, max: 15, ma: 'B', n: 3, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 8, ac: 0, re: 1 } },
    { min: 16, max: 25, ma: 'C', n: 5, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 8, ac: 0, re: 1 } },
    { min: 26, max: 50, ma: 'D', n: 8, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 8, ac: 0, re: 1 } },
    { min: 51, max: 90, ma: 'E', n: 13, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 8, ac: 0, re: 1 } },
    { min: 91, max: 150, ma: 'F', n: 20, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 32, ac: 1, re: 2 } },
    { min: 151, max: 280, ma: 'G', n: 32, maj: { n: 20, ac: 0, re: 1 }, min_: { n: 32, ac: 1, re: 2 } },
    { min: 281, max: 500, ma: 'H', n: 50, maj: { n: 80, ac: 1, re: 2 }, min_: { n: 50, ac: 2, re: 3 } },
    { min: 501, max: 1200, ma: 'J', n: 80, maj: { n: 80, ac: 1, re: 2 }, min_: { n: 80, ac: 3, re: 4 } },
    { min: 1201, max: 3200, ma: 'K', n: 125, maj: { n: 125, ac: 2, re: 3 }, min_: { n: 125, ac: 5, re: 6 } },
    { min: 3201, max: 10000, ma: 'L', n: 200, maj: { n: 200, ac: 3, re: 4 }, min_: { n: 200, ac: 7, re: 8 } },
    { min: 10001, max: 35000, ma: 'M', n: 315, maj: { n: 315, ac: 5, re: 6 }, min_: { n: 315, ac: 10, re: 11 } },
    { min: 35001, max: 150000, ma: 'N', n: 500, maj: { n: 500, ac: 7, re: 8 }, min_: { n: 500, ac: 14, re: 15 } },
    { min: 150001, max: 500000, ma: 'P', n: 800, maj: { n: 800, ac: 10, re: 11 }, min_: { n: 800, ac: 21, re: 22 } },
    { min: 500001, max: Infinity, ma: 'Q', n: 1250, maj: { n: 1250, ac: 14, re: 15 }, min_: { n: 800, ac: 21, re: 22 } }
];

// Tra cỡ mẫu theo số lượng lô (sl, = tổng số lượng tất cả tem/túi đã quét gộp). Trả về null nếu sl <= 0.
function oqcEpTraAql(sl) {
    sl = parseInt(sl) || 0;
    if (sl <= 0) return null;
    let dong = OQC_AQL_BANG.find(r => sl >= r.min && sl <= r.max) || OQC_AQL_BANG[OQC_AQL_BANG.length - 1];
    let cri = { n: dong.n, ac: 0, re: 1 };
    let nLayMau = Math.max(cri.n, dong.maj.n, dong.min_.n);
    let kiem100 = nLayMau >= sl;
    if (kiem100) nLayMau = sl;
    return { ma: dong.ma, nBase: dong.n, cri, maj: dong.maj, min: dong.min_, nLayMau, kiem100, sl };
}

// So số lỗi đếm được với Ac/Re từng mức -> kết luận Đạt/Không đạt lần kiểm này
function oqcEpKetLuan(aql, ngCri, ngMaj, ngMin) {
    ngCri = parseInt(ngCri) || 0; ngMaj = parseInt(ngMaj) || 0; ngMin = parseInt(ngMin) || 0;
    let loiCri = ngCri >= aql.cri.re, loiMaj = ngMaj >= aql.maj.re, loiMin = ngMin >= aql.min.re;
    return { dat: !(loiCri || loiMaj || loiMin), loiCri, loiMaj, loiMin };
}

// ===================== 2. ĐỌC QR TRÊN TEM TỪ ẢNH CHỤP =====================
function oqcEpDocAnhThanhChuoi(file) {
    return new Promise((resolve, reject) => {
        if (typeof jsQR !== 'function') { reject(new Error('Thiếu thư viện đọc mã QR (jsQR) — kiểm tra lại mạng rồi tải lại trang.')); return; }
        let reader = new FileReader();
        reader.onerror = () => reject(new Error('Không đọc được file ảnh.'));
        reader.onload = e => {
            let img = new Image();
            img.onerror = () => reject(new Error('Không đọc được ảnh.'));
            img.onload = () => {
                try {
                    let maxW = 1400;
                    let scale = img.width > maxW ? maxW / img.width : 1;
                    let w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
                    let canvas = document.createElement('canvas');
                    canvas.width = w; canvas.height = h;
                    let ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, w, h);
                    let data = ctx.getImageData(0, 0, w, h);
                    let ma = jsQR(data.data, w, h);
                    resolve(ma ? ma.data : null);
                } catch (err) { reject(err); }
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

// Tách chuỗi quét được thành các trường — đã xác nhận đúng định dạng "MãHàng|SốLượng||SốLô" (2026-12-14)
function oqcEpPhanTichChuoi(raw) {
    let s = String(raw || '').trim();
    let kq = { raw: s, maHang: '', soLuong: '', lot: '', order: '', ca: '', may: '' };
    try {
        let j = JSON.parse(s);
        if (j && typeof j === 'object') {
            return Object.assign(kq, {
                maHang: j.maHang || j.ma_hang || j.mahang || '',
                soLuong: j.soLuong || j.sl || j.so_luong || '',
                lot: j.lot || j.lotNo || j.lot_no || '',
                order: j.order || '', ca: j.ca || '', may: j.may || j.maythuhoi || ''
            });
        }
    } catch (e) { /* không phải JSON, tách theo dấu | như mã vạch/QR trên tem */ }
    let p = s.split('|');
    if (p.length >= 2) {
        kq.maHang = (p[0] || '').trim();
        kq.soLuong = (p[1] || '').trim();
        kq.lot = (p[3] || p[2] || '').trim();
    } else if (s) {
        kq.maHang = s; // không nhận ra định dạng -> để QC tự điền phần còn lại
    }
    return kq;
}
// (Trước đây có oqcEpDoanXuongTuChuoi() đoán Xưởng từ chuỗi QR — bỏ, vì Xưởng giờ suy ra thẳng từ
// Máy đã chọn ở toolbar ngoài qua qcSoXuong(), không cần đoán từ QR/phân quyền tài khoản nữa.)

// ===================== 3. KHUNG TAB / NẠP DỮ LIỆU THEO KHOẢNG NGÀY =====================
let oqcEpStore = {};           // ngay -> { id: rec }
let oqcEpListenerRef = null;
let oqcEpListenerRange = '';
let oqcEpDangGom = null;       // { tems:[...] } — phiên quét đang gom nhiều tem/túi trước khi "Bắt đầu kiểm"

function oqcEpId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

// ===================== CA / MÁY ĐANG QUÉT (chọn 1 lần ở ngoài, áp dụng cho mọi tem quét sau đó) =====================
// Trước đây "Ca"/"Máy" là 2 ô gõ tay NẰM TRONG hộp thoại xác nhận sau khi quét — QC phải gõ lại mỗi lần quét 1
// tem mới rất mất công (và QR trên tem hầu như không có sẵn 2 trường này để tự điền). Theo yêu cầu người dùng
// (15/12/2026): chuyển ra NGOÀI, chọn 1 lần ở đầu trang, áp dụng cho mọi tem quét sau đó cho tới khi đổi lại.
function oqcEpCaMacDinh() { return (typeof inDefaultShift === 'function') ? inDefaultShift() : 'NGAY'; }
let oqcEpCaChon = localStorage.getItem('oqc_ep_ca_chon') || oqcEpCaMacDinh();
let oqcEpMayChon = localStorage.getItem('oqc_ep_may_chon') || '';
function oqcEpLuuLuaChonCaMay() {
    let selCa = document.getElementById('oqcEpCaChonSel'), selMay = document.getElementById('oqcEpMayChonSel');
    oqcEpCaChon = selCa ? selCa.value : oqcEpCaChon;
    oqcEpMayChon = selMay ? selMay.value : oqcEpMayChon;
    try { localStorage.setItem('oqc_ep_ca_chon', oqcEpCaChon); localStorage.setItem('oqc_ep_may_chon', oqcEpMayChon); } catch (e) {}
}
function oqcEpNhanCa() { return oqcEpCaChon === 'DEM' ? 'Ca Đêm' : 'Ca Ngày'; }

function oqcEpKhoiDong() {
    if (!isConnected || !db || !isEditMode) return;
    oqcEpDungKhung();
    oqcEpTaiKhoangNgay();
}
function oqcEpStop() {
    if (oqcEpListenerRef) { try { oqcEpListenerRef.off(); } catch (e) {} }
    oqcEpListenerRef = null; oqcEpListenerRange = '';
    oqcEpStore = {}; oqcEpDangGom = null; oqcEpAnhTam = [];
}
function oqcEpDungKhung() {
    let root = document.getElementById('oqcEpRoot');
    if (!root || root.dataset.ready === '1') return;
    root.dataset.ready = '1';
    let today = getTodayISO();
    root.innerHTML = `
    <div class="card">
        <div class="qc-sticky-toolbar d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
                <h5 class="fw-bold text-info m-0">🔍 OQC Hàng Ép Xuất (theo AQL)</h5>
                <small class="text-light opacity-75" style="font-size: 11px;">Chọn Ca + Máy đang kiểm → quét tem lô (in từ trạm cân) → quét 1 hoặc nhiều túi/bao cùng lô, hệ thống tự cộng dồn tổng SL → tự tra cỡ mẫu AQL → nhập kết quả kiểm, tối đa 3 lần/lô.</small>
            </div>
            <button type="button" class="btn btn-sm btn-outline-light rounded-pill px-3" onclick="oqcEpXuatExcel()">📑 Xuất Excel (hồ sơ điện tử)</button>
        </div>
        <div class="d-flex align-items-center gap-2 flex-wrap px-3 pt-2 pb-1" style="background:rgba(13,110,253,0.07);">
            <span class="small fw-bold text-info">Đang quét cho:</span>
            <select id="oqcEpCaChonSel" class="form-select form-select-sm fw-bold" style="width:125px;" onchange="oqcEpLuuLuaChonCaMay()">
                <option value="NGAY">🌞 Ca Ngày</option>
                <option value="DEM">🌙 Ca Đêm</option>
            </select>
            <select id="oqcEpMayChonSel" class="form-select form-select-sm fw-bold" style="width:180px;" onchange="oqcEpLuuLuaChonCaMay()">
                <option value="">— Chọn máy —</option>
                ${qcDsMay('ALL').map(m => `<option value="${m}">${escapeHtml(qcTenMayDu(m))}</option>`).join('')}
            </select>
            <label class="btn btn-sm btn-3d-primary rounded-pill px-3 mb-0">📷 Quét tem mới
                <input type="file" accept="image/*" capture="environment" style="display:none;" onchange="oqcEpQuetTemMoi(this)"></label>
            <span class="small opacity-75">Chọn xong Ca + Máy rồi mới quét tem — khỏi phải nhập lại Ca/Máy cho từng tem.</span>
        </div>
        <div class="card-body">
            <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                <span class="small fw-bold text-info">Từ:</span>
                <input type="date" id="oqcEpFromDate" class="form-control form-control-sm fw-bold text-center qc-date-input" style="width:135px;" value="${today}" onchange="oqcEpTaiKhoangNgay()">
                <span class="small fw-bold text-info">Đến:</span>
                <input type="date" id="oqcEpToDate" class="form-control form-control-sm fw-bold text-center qc-date-input" style="width:135px;" value="${today}" onchange="oqcEpTaiKhoangNgay()">
                <input type="text" id="oqcEpLocMaHang" class="form-control form-control-sm rounded-pill" style="width:160px;" placeholder="Lọc mã hàng..." oninput="oqcEpRender()">
            </div>
            <div class="table-responsive">
                <table class="table table-bordered table-sm align-middle text-center mb-0">
                    <thead><tr>
                        <th>Ngày</th><th>Mã hàng</th><th>Số túi</th><th>Tổng SL</th><th>Lot / Order</th><th>Ca / Máy</th>
                        <th>AQL</th><th>Lần</th><th>Kết quả</th><th>Người KT / OQC</th><th style="width:150px;"></th>
                    </tr></thead>
                    <tbody id="oqcEpTbody"></tbody>
                </table>
            </div>
        </div>
    </div>
    <div id="oqcEpToast" class="in-toast"></div>`;
    document.getElementById('oqcEpCaChonSel').value = oqcEpCaChon;
    document.getElementById('oqcEpMayChonSel').value = oqcEpMayChon;
}

function oqcEpRange() {
    let from = document.getElementById('oqcEpFromDate').value || getTodayISO();
    let to = document.getElementById('oqcEpToDate').value || from;
    if (from > to) { let t = from; from = to; to = t; }
    return { from, to };
}
function oqcEpTaiKhoangNgay() {
    if (!isEditMode) return;
    let { from, to } = oqcEpRange();
    let dates = getDatesInRange(from, to);
    if (!isConnected || !db) { oqcEpRender(); return; }
    let rangeKey = `${from}|${to}`;
    if (oqcEpListenerRange !== rangeKey) {
        if (oqcEpListenerRef) oqcEpListenerRef.off();
        oqcEpListenerRange = rangeKey;
        oqcEpListenerRef = db.ref(OQC_PATH).orderByKey().startAt(from).endAt(to);
        oqcEpListenerRef.on('value', snap => {
            let val = snap.val() || {};
            dates.forEach(d => { oqcEpStore[d] = val[d] || {}; });
            oqcEpRender();
        }, err => { console.warn('Không đọc được OQC ép:', err); oqcEpToast('⚠️ Không đọc được dữ liệu (kiểm tra Firebase Rules nhánh ' + OQC_PATH + ')', true); });
    }
    oqcEpRender();
}
function oqcEpThuThapTheoNgay(date) {
    let day = oqcEpStore[date] || {};
    return Object.keys(day).map(id => ({ date, id, rec: day[id] }));
}
function oqcEpBanGhi(date, id) { return ((oqcEpStore[date] || {})[id]) || null; }

// ===================== 4. HIỂN THỊ DANH SÁCH =====================
function oqcEpTenKetQua(rec) {
    if (rec.trangThai === 'dat') return '<span class="badge bg-success">✅ Đạt</span>';
    if (rec.trangThai === 'khong_dat_bao_qa') return '<span class="badge bg-danger">🚨 Không đạt – báo QA</span>';
    return `<span class="badge bg-warning text-dark">⏳ Đang kiểm (lần ${rec.lanHienTai || 1})</span>`;
}
function oqcEpDongHtml(x) {
    let r = x.rec;
    let aql = r.aql || {};
    let lanCuoi = (r.lanKiem || {})[r.lanHienTai] || {};
    return `<tr>
        <td class="text-nowrap">${escapeHtml(x.date)}</td>
        <td class="fw-bold text-start">${escapeHtml(r.maHang || '')}</td>
        <td>${(r.tems || []).length || 1}</td>
        <td>${escapeHtml(String(r.soLuong || ''))}</td>
        <td class="small">${escapeHtml(r.lot || '')}${r.order ? '<br>' + escapeHtml(r.order) : ''}</td>
        <td class="small">${escapeHtml(r.ca || '')}${r.may ? ' / ' + escapeHtml(r.may) : ''}</td>
        <td class="small">${escapeHtml(aql.ma || '?')} – n=${aql.nLayMau || '?'}${aql.kiem100 ? ' (100%)' : ''}</td>
        <td>${r.lanHienTai || 1}/3</td>
        <td>${oqcEpTenKetQua(r)}</td>
        <td class="small">${escapeHtml(lanCuoi.nguoiKt || '')}${lanCuoi.oqcKy ? ' / ' + escapeHtml(lanCuoi.oqcKy) : ''}</td>
        <td class="text-nowrap">
            <button type="button" class="btn btn-sm ${r.trangThai === 'dang_kiem' ? 'btn-3d-primary' : 'btn-outline-primary'} py-0 px-2" onclick="oqcEpMoXem('${x.date}','${x.id}')">${r.trangThai === 'dang_kiem' ? '▶️ Kiểm' : '👁️ Xem'}</button>
            <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="oqcEpXoa('${x.date}','${x.id}')">🗑️</button>
        </td>
    </tr>`;
}
function oqcEpRender() {
    if (!isEditMode) return;
    let tbody = document.getElementById('oqcEpTbody');
    if (!tbody) return;
    let { from, to } = oqcEpRange();
    let dates = getDatesInRange(from, to);
    let locMaHang = (document.getElementById('oqcEpLocMaHang').value || '').trim().toLowerCase();
    let all = [];
    dates.forEach(d => { all = all.concat(oqcEpThuThapTheoNgay(d)); });
    if (locMaHang) all = all.filter(x => String(x.rec.maHang || '').toLowerCase().includes(locMaHang));
    all.sort((a, b) => (b.rec.at || 0) - (a.rec.at || 0));
    tbody.innerHTML = all.length ? all.map(oqcEpDongHtml).join('')
        : '<tr><td colspan="11" class="opacity-75 py-3">Chưa có phiếu kiểm OQC nào trong khoảng ngày đã chọn.</td></tr>';
}

// ===================== 5. QUÉT TEM (GỘP NHIỀU TÚI/BAO) -> XÁC NHẬN THÔNG TIN LÔ =====================
async function oqcEpQuetTemMoi(input) {
    let file = (input.files || [])[0];
    input.value = '';
    if (!file || !checkAuthOrAlert()) return;
    if (!oqcEpMayChon) { alert('⚠️ Phải chọn Máy đang kiểm (góc trên) trước khi quét tem.'); return; }
    oqcEpDangGom = { tems: [] }; // bắt đầu 1 phiên gom tem mới
    await oqcEpQuetVaThem(file);
}
async function oqcEpQuetThemTem(input) {
    let file = (input.files || [])[0];
    input.value = '';
    if (!file) return;
    if (!oqcEpDangGom) oqcEpDangGom = { tems: [] };
    await oqcEpQuetVaThem(file);
}
async function oqcEpQuetVaThem(file) {
    oqcEpToast('🔍 Đang đọc mã trên tem...');
    try {
        let chuoi = await oqcEpDocAnhThanhChuoi(file);
        let tt = chuoi ? oqcEpPhanTichChuoi(chuoi) : { raw: '', maHang: '', soLuong: '', lot: '', order: '', ca: '', may: '' };
        if (!chuoi) alert('⚠️ Không tìm thấy mã QR trong ảnh này. Chụp lại rõ nét hơn — hoặc cứ tiếp tục, có thể sửa tay "Tổng SL" trong hộp thoại.');
        oqcEpDangGom.tems.push(tt);
        oqcEpVeFormXacNhan();
    } catch (e) { alert('⚠️ ' + e.message); }
}
function oqcEpXoaTemKhoiGom(idx) {
    if (!oqcEpDangGom) return;
    oqcEpDangGom.tems.splice(idx, 1);
    if (!oqcEpDangGom.tems.length) {
        oqcEpDangGom = null;
        let m = document.getElementById('oqcEpModal');
        if (m) { let i = bootstrap.Modal.getInstance(m); if (i) i.hide(); }
        return;
    }
    oqcEpVeFormXacNhan();
}
function oqcEpTongSlGom() {
    return ((oqcEpDangGom && oqcEpDangGom.tems) || []).reduce((s, t) => s + (parseInt(t.soLuong) || 0), 0);
}
function oqcEpVeFormXacNhan() {
    if (!oqcEpDangGom || !oqcEpDangGom.tems.length) return;
    let tems = oqcEpDangGom.tems;
    let dau = tems[0];
    let tongSl = oqcEpTongSlGom();
    let el = dkTaoModal('oqcEpModal', '📋 XÁC NHẬN THÔNG TIN LÔ (OQC)', '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Hủy</button>
         <button type="button" class="btn btn-sm btn-3d-primary rounded-pill px-3" onclick="oqcEpBatDauKiem()">▶️ Tra AQL &amp; bắt đầu kiểm</button>`);
    let dsTemHtml = tems.map((t, i) => `<tr>
        <td class="small text-start">${escapeHtml(t.maHang || '(không đọc được)')}</td>
        <td class="small">${escapeHtml(String(t.soLuong || ''))}</td>
        <td class="small">${escapeHtml(t.lot || '')}</td>
        <td><button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="oqcEpXoaTemKhoiGom(${i})">✕</button></td>
    </tr>`).join('');
    document.getElementById('oqcEpModalBody').innerHTML = `
        <div class="small fw-bold mb-1">Đã quét ${tems.length} túi/bao:</div>
        <div class="table-responsive mb-2"><table class="table table-sm table-bordered text-center align-middle mb-0">
            <thead><tr><th>Mã hàng</th><th>SL</th><th>Lot</th><th></th></tr></thead>
            <tbody>${dsTemHtml}</tbody>
        </table></div>
        <label class="btn btn-sm btn-outline-primary rounded-pill px-3 mb-2">📷 Quét thêm tem (cùng lô)
            <input type="file" accept="image/*" capture="environment" style="display:none;" onchange="oqcEpQuetThemTem(this)"></label>
        <div class="row g-2">
            <div class="col-6"><label class="form-label small fw-bold mb-1">Mã hàng</label><input type="text" class="form-control form-control-sm" id="oqcEpInMaHang" value="${escapeHtml(dau.maHang)}"></div>
            <div class="col-6"><label class="form-label small fw-bold mb-1">Tổng số lượng (SL)</label><input type="number" min="1" class="form-control form-control-sm fw-bold" id="oqcEpInSoLuong" value="${tongSl}"></div>
            <div class="col-6"><label class="form-label small fw-bold mb-1">Lot No</label><input type="text" class="form-control form-control-sm" id="oqcEpInLot" value="${escapeHtml(dau.lot)}"></div>
            <div class="col-6"><label class="form-label small fw-bold mb-1">Order</label><input type="text" class="form-control form-control-sm" id="oqcEpInOrder" value="${escapeHtml(dau.order)}"></div>
        </div>
        <div class="small mt-2 p-2 rounded" style="background:rgba(13,110,253,0.08);">
            📍 Ca / Máy (đã chọn ở ngoài): <b>${escapeHtml(oqcEpNhanCa())} · ${escapeHtml(qcTenMayDu(oqcEpMayChon))}</b>
            <span class="opacity-75">— sai thì đóng hộp thoại này, đổi lại ở góc trên rồi quét lại tem.</span>
        </div>
        <div class="small opacity-75 mt-1">💡 Nếu lô xuất gồm nhiều túi/bao, cứ bấm "📷 Quét thêm tem (cùng lô)" lần lượt — hệ thống tự cộng dồn Tổng SL rồi mới tra cỡ mẫu AQL.</div>`;
    bootstrap.Modal.getOrCreateInstance(el).show();
    el.addEventListener('hidden.bs.modal', () => { oqcEpDangGom = null; }, { once: true });
}
function oqcEpBatDauKiem() {
    let maHang = (document.getElementById('oqcEpInMaHang').value || '').trim();
    let soLuong = parseInt(document.getElementById('oqcEpInSoLuong').value) || 0;
    let lot = (document.getElementById('oqcEpInLot').value || '').trim();
    let order = (document.getElementById('oqcEpInOrder').value || '').trim();
    if (!oqcEpMayChon) { alert('⚠️ Phải chọn Máy đang kiểm (góc trên) trước khi bắt đầu kiểm.'); return; }
    let ca = oqcEpNhanCa();
    let may = qcTenMayDu(oqcEpMayChon);
    let xuong = qcSoXuong(oqcEpMayChon) === 1 ? 'X1' : 'X2';
    let tems = (oqcEpDangGom && oqcEpDangGom.tems) || [];
    if (!maHang) { alert('⚠️ Phải nhập Mã hàng.'); return; }
    if (!soLuong || soLuong <= 0) { alert('⚠️ Phải nhập Tổng số lượng (SL) lớn hơn 0 để tra bảng AQL.'); return; }
    if (typeof pqKiemMay === 'function') {
        let loi = pqKiemMay(oqcEpMayChon);
        if (loi) { alert(loi); return; }
    }
    let aql = oqcEpTraAql(soLuong);
    if (!aql) { alert('⚠️ Không tra được bảng AQL cho số lượng này.'); return; }
    let rec = {
        tems, raw: tems.map(t => t.raw).filter(Boolean).join('\n'),
        maHang, soLuong, lot, order, ca, may, xuong, aql,
        lanKiem: {}, lanHienTai: 1, trangThai: 'dang_kiem',
        nguoiTao: (typeof currentUser !== 'undefined' && currentUser && currentUser.email) || '',
        at: Date.now(), updatedAt: Date.now()
    };
    let today = getTodayISO();
    let id = oqcEpId();
    db.ref(`${OQC_PATH}/${today}/${id}`).set(rec)
        .then(() => {
            oqcEpDangGom = null;
            let modalEl = document.getElementById('oqcEpModal');
            if (modalEl) { let inst = bootstrap.Modal.getInstance(modalEl); if (inst) inst.hide(); }
            setTimeout(() => oqcEpMoXem(today, id), 250);
        })
        .catch(e => alert('❌ Không lưu được: ' + e.message));
}

// ===================== 6. MODAL KIỂM (NHẬP KẾT QUẢ TỪNG LẦN) =====================
let oqcEpAnhTam = []; // ảnh lỗi đang chụp/chọn cho lần kiểm hiện tại, chưa lưu — [{data(base64)}]
function oqcEpMoXem(date, id) {
    let r = oqcEpBanGhi(date, id);
    if (!r) { alert('⚠️ Không tìm thấy phiếu (có thể vừa bị xoá, hoặc chưa nạp xong dữ liệu — thử lại sau vài giây).'); return; }
    oqcEpAnhTam = [];
    let el = dkTaoModal('oqcEpKiemModal', `🔍 OQC – ${escapeHtml(r.maHang)} (SL ${escapeHtml(String(r.soLuong))})`, '',
        `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>`, true);
    oqcEpVeKiemModal(date, id);
    bootstrap.Modal.getOrCreateInstance(el).show();
}
function oqcEpVeKiemModal(date, id) {
    let r = oqcEpBanGhi(date, id);
    let body = document.getElementById('oqcEpKiemModalBody');
    if (!r || !body) return;
    let aql = r.aql || {};
    let lichSuHtml = Object.keys(r.lanKiem || {}).sort().map(lan => {
        let l = r.lanKiem[lan] || {};
        let anhHtml = (l.anh || []).map((a, i) => a.url
            ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-1 me-1 mb-1" onclick="previewDefectImage('${escapeHtml(a.url)}','Ảnh lỗi OQC – lần ${escapeHtml(lan)}')">🖼️${i + 1}</button>`
            : `<span class="badge bg-secondary me-1 mb-1" title="Ảnh đang chờ tải lên Drive">🖼️${i + 1} ⏳</span>`).join('');
        return `<tr>
            <td>${escapeHtml(lan)}</td><td>${l.ngCri || 0}</td><td>${l.ngMaj || 0}</td><td>${l.ngMin || 0}</td>
            <td>${l.dat ? '<span class="badge bg-success">Đạt</span>' : '<span class="badge bg-danger">Không đạt</span>'}</td>
            <td class="small text-start">${escapeHtml(l.ghiChu || '')}</td>
            <td class="small">${escapeHtml(l.nguoiKt || '')}</td><td class="small">${escapeHtml(l.oqcKy || '')}</td>
            <td class="small text-nowrap">${anhHtml || '<span class="opacity-50">—</span>'}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="9" class="opacity-75">Chưa có lần kiểm nào.</td></tr>';
    let dsTuiHtml = (r.tems || []).map(t => `${escapeHtml(t.maHang || '?')} (${escapeHtml(String(t.soLuong || '?'))})`).join('; ');

    let formHtml;
    if (r.trangThai === 'dang_kiem') {
        formHtml = `
        <hr>
        <div class="fw-bold mb-2">Nhập kết quả Lần ${r.lanHienTai || 1}</div>
        <div class="row g-2">
            <div class="col-4"><label class="form-label small mb-1">Số lỗi An toàn (CRI)<br><span class="opacity-75">Ac${aql.cri.ac}/Re${aql.cri.re}</span></label><input type="number" min="0" class="form-control form-control-sm" id="oqcEpNgCri" value="0"></div>
            <div class="col-4"><label class="form-label small mb-1">Số lỗi Nặng (MAJ)<br><span class="opacity-75">Ac${aql.maj.ac}/Re${aql.maj.re}</span></label><input type="number" min="0" class="form-control form-control-sm" id="oqcEpNgMaj" value="0"></div>
            <div class="col-4"><label class="form-label small mb-1">Số lỗi Nhẹ (MIN)<br><span class="opacity-75">Ac${aql.min.ac}/Re${aql.min.re}</span></label><input type="number" min="0" class="form-control form-control-sm" id="oqcEpNgMin" value="0"></div>
            <div class="col-12"><label class="form-label small mb-1">Ghi chú lỗi NG</label><input type="text" class="form-control form-control-sm" id="oqcEpGhiChu" placeholder="Mô tả lỗi nếu có..."></div>
            <div class="col-6"><label class="form-label small mb-1">Người KT ký</label><input type="text" class="form-control form-control-sm" id="oqcEpNguoiKt" value="${escapeHtml((typeof currentUser !== 'undefined' && currentUser && currentUser.email) || '')}"></div>
            <div class="col-6"><label class="form-label small mb-1">OQC ký</label><input type="text" class="form-control form-control-sm" id="oqcEpOqcKy"></div>
            <div class="col-12">
                <label class="form-label small mb-1">Ảnh lỗi (nếu NG)</label><br>
                <label class="btn btn-sm btn-outline-danger rounded-pill px-3 mb-1">📷 Chụp / chọn ảnh lỗi
                    <input type="file" accept="image/*" capture="environment" multiple style="display:none;" onchange="oqcEpChonAnh(this)"></label>
                <div id="oqcEpAnhBox" class="d-flex flex-wrap gap-2 mt-1"></div>
            </div>
        </div>
        <button type="button" class="btn btn-sm btn-3d-primary rounded-pill px-3 mt-2" onclick="oqcEpLuuLanKiem('${date}','${id}')">✅ Lưu kết quả lần ${r.lanHienTai || 1}</button>`;
    } else if (r.trangThai === 'khong_dat_bao_qa') {
        formHtml = `<div class="alert alert-danger small mt-2 mb-0">🚨 Đã kiểm đủ 3 lần, vẫn Không đạt — đã chuyển trạng thái <b>Báo QA / Trưởng bộ phận</b>. Không kiểm thêm được trên phiếu này.</div>`;
    } else {
        formHtml = `<div class="alert alert-success small mt-2 mb-0">✅ Đã Đạt tại lần ${r.lanHienTai || 1}.</div>`;
    }

    body.innerHTML = `
        <div class="row small g-2 mb-2">
            <div class="col-6 col-md-3"><b>Mã hàng:</b> ${escapeHtml(r.maHang)}</div>
            <div class="col-6 col-md-3"><b>Tổng SL:</b> ${escapeHtml(String(r.soLuong))} (${(r.tems || []).length || 1} túi)</div>
            <div class="col-6 col-md-3"><b>Lot:</b> ${escapeHtml(r.lot || '')}</div>
            <div class="col-6 col-md-3"><b>Order:</b> ${escapeHtml(r.order || '')}</div>
            <div class="col-6 col-md-3"><b>Ca/Máy:</b> ${escapeHtml(r.ca || '')} ${escapeHtml(r.may || '')}</div>
            <div class="col-6 col-md-3"><b>Xưởng:</b> ${r.xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2'}</div>
            <div class="col-12 col-md-6"><b>AQL:</b> Chữ mã ${escapeHtml(aql.ma)} — lấy mẫu n=${aql.nLayMau}${aql.kiem100 ? ' (kiểm 100%)' : ''} (CRI n=${aql.cri.n}, MAJ n=${aql.maj.n}, MIN n=${aql.min.n})</div>
            ${(r.tems || []).length > 1 ? `<div class="col-12 small opacity-75"><b>Các túi đã gộp:</b> ${dsTuiHtml}</div>` : ''}
        </div>
        <div class="table-responsive">
        <table class="table table-bordered table-sm text-center align-middle mb-0">
            <thead><tr><th>Lần</th><th>NG CRI</th><th>NG MAJ</th><th>NG MIN</th><th>Kết quả</th><th>Ghi chú</th><th>Người KT</th><th>OQC ký</th><th>Ảnh</th></tr></thead>
            <tbody>${lichSuHtml}</tbody>
        </table></div>
        ${formHtml}`;
    if (r.trangThai === 'dang_kiem') oqcEpVeAnh();
}
// Ảnh lỗi đang chọn cho lần kiểm hiện tại (chưa lưu) — nén ảnh bằng compressImage() dùng chung (js/image-service.js)
async function oqcEpChonAnh(input) {
    let files = [...(input.files || [])].slice(0, 6);
    input.value = '';
    for (let f of files) {
        try { oqcEpAnhTam.push({ data: await compressImage(f) }); } catch (e) { alert('⚠️ Không đọc được ảnh: ' + e.message); }
    }
    oqcEpVeAnh();
}
function oqcEpXoaAnhTam(i) { oqcEpAnhTam.splice(i, 1); oqcEpVeAnh(); }
function oqcEpVeAnh() {
    let box = document.getElementById('oqcEpAnhBox');
    if (!box) return;
    box.innerHTML = oqcEpAnhTam.map((a, i) => `<span class="position-relative d-inline-flex flex-column align-items-center">
        <img src="${a.data}" style="width:56px;height:56px;object-fit:cover;cursor:pointer;" class="rounded border border-danger" onclick="previewDefectImage(this.src,'Ảnh lỗi OQC – chưa lưu')">
        <button type="button" class="btn btn-sm btn-danger py-0 px-1 position-absolute top-0 start-100 translate-middle" style="font-size:9px;" onclick="oqcEpXoaAnhTam(${i})">×</button>
    </span>`).join('') || '<span class="small opacity-75">Chưa có ảnh.</span>';
}
// Tải ảnh lỗi đang chờ lên Google Drive qua webhook Apps Script dùng chung (giống Tab 7 FAI) — trả về [{file,url}]
async function oqcEpTaiAnhLen(r, date, id, lan) {
    let out = [];
    for (let i = 0; i < oqcEpAnhTam.length; i++) {
        let a = oqcEpAnhTam[i];
        let fileName = `QC_OQCEP_${String(r.maHang || 'HANG').replace(/[^\w-]+/g, '_')}_${date}_${id}_L${lan}_${Date.now()}_${i + 1}.jpg`;
        let item = { file: fileName, url: '' };
        if (typeof ZALO_WEBHOOK_URL !== 'undefined' && ZALO_WEBHOOK_URL && !ZALO_WEBHOOK_URL.includes('URL_GOOGLE_APPS_SCRIPT')) {
            try {
                let res = await fetch(ZALO_WEBHOOK_URL, {
                    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify({ action: 'upload_to_drive', folderId: GOOGLE_DRIVE_FOLDER_ID, fileName,
                        fileData: a.data.split(',')[1] || a.data, mimeType: 'image/jpeg', sendToZalo: false,
                        date, machine: r.may || '', moldId: r.maHang || '' })
                }).then(x => x.json());
                if (res && res.fileUrl) item.url = res.fileUrl;
            } catch (e) { console.warn('Không tải được ảnh lỗi OQC lên Drive:', e); }
        }
        out.push(item);
    }
    return out;
}
async function oqcEpLuuLanKiem(date, id) {
    let r = oqcEpBanGhi(date, id);
    if (!r || !checkAuthOrAlert()) return;
    let ngCri = parseInt(document.getElementById('oqcEpNgCri').value) || 0;
    let ngMaj = parseInt(document.getElementById('oqcEpNgMaj').value) || 0;
    let ngMin = parseInt(document.getElementById('oqcEpNgMin').value) || 0;
    let ghiChu = (document.getElementById('oqcEpGhiChu').value || '').trim();
    let nguoiKt = (document.getElementById('oqcEpNguoiKt').value || '').trim();
    let oqcKy = (document.getElementById('oqcEpOqcKy').value || '').trim();
    if (!nguoiKt) { alert('⚠️ Phải nhập Người KT ký.'); return; }
    let kl = oqcEpKetLuan(r.aql, ngCri, ngMaj, ngMin);
    let lan = r.lanHienTai || 1;
    if (oqcEpAnhTam.length) oqcEpToast('⏳ Đang tải ảnh lỗi lên Google Drive...');
    let anhLoi = await oqcEpTaiAnhLen(r, date, id, lan);
    let updates = {};
    updates[`lanKiem/${lan}`] = { ngCri, ngMaj, ngMin, ghiChu, nguoiKt, oqcKy, dat: kl.dat, anh: anhLoi, at: Date.now() };
    let thongBao;
    if (kl.dat) {
        updates['trangThai'] = 'dat';
        thongBao = '✅ Đã lưu — Đạt.';
    } else if (lan >= 3) {
        updates['trangThai'] = 'khong_dat_bao_qa';
        thongBao = '🚨 Đã lưu — Không đạt lần 3, chuyển Báo QA / Trưởng bộ phận.';
    } else {
        updates['trangThai'] = 'dang_kiem';
        updates['lanHienTai'] = lan + 1;
        thongBao = `⚠️ Đã lưu — Không đạt, trả về sửa rồi kiểm lại lần ${lan + 1}.`;
    }
    updates['updatedAt'] = Date.now();
    db.ref(`${OQC_PATH}/${date}/${id}`).update(updates)
        .then(() => { oqcEpAnhTam = []; oqcEpVeKiemModal(date, id); oqcEpToast(thongBao, !kl.dat); })
        .catch(e => alert('❌ Không lưu được: ' + e.message));
}
function oqcEpXoa(date, id) {
    if (!checkAuthOrAlert()) return;
    let r = oqcEpBanGhi(date, id);
    if (!r) return;
    if (!confirm(`Xoá phiếu OQC "${r.maHang}" (SL ${r.soLuong}, ${date})?`)) return;
    db.ref(`${OQC_PATH}/${date}/${id}`).remove().catch(e => alert('❌ ' + e.message));
}

// ===================== 7. THÔNG BÁO NHỎ (TOAST) =====================
function oqcEpToast(msg, bad) {
    let el = document.getElementById('oqcEpToast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'in-toast show' + (bad ? ' bad' : '');
    clearTimeout(oqcEpToast._t);
    oqcEpToast._t = setTimeout(() => { el.className = 'in-toast'; }, 3200);
}

// ===================== 8. XUẤT EXCEL — LƯU VÀO HỒ SƠ ĐIỆN TỬ (cùng cơ chế các biểu Mattel khác) =====================
// Tách riêng phần LẤY DỮ LIỆU (không hỏi khoảng ngày, không xuất file) để Tab "Xuất báo cáo" (js/xuat-bao-cao.js)
// gọi lại được với khoảng ngày tự chọn ở đó. oqcEpXuatExcel() dưới vẫn giữ nguyên hành vi cũ (hỏi qua modal).
async function oqcEpLayDuLieuXuat(tuNgay, denNgay) {
    let dates = getDatesInRange(tuNgay, denNgay);
    let rows = [];
    for (let d of dates) {
        try {
            let snap = await db.ref(`${OQC_PATH}/${d}`).once('value');
            let val = snap.val() || {};
            Object.keys(val).forEach(id => {
                let r = val[id], aql = r.aql || {};
                let soTui = (r.tems || []).length || 1;
                let ketQuaCuoi = r.trangThai === 'dat' ? 'Đạt' : (r.trangThai === 'khong_dat_bao_qa' ? 'Không đạt - đã báo QA' : 'Đang kiểm');
                let lanKeys = Object.keys(r.lanKiem || {}).sort();
                if (!lanKeys.length) {
                    rows.push({ ngay: d, maHang: r.maHang, soLuong: r.soLuong, soTui, lot: r.lot, order: r.order, ca: r.ca, may: r.may,
                        xuong: r.xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2', chuMa: aql.ma, coMau: aql.nLayMau, kiem100: aql.kiem100 ? 'Có' : '',
                        lan: '', ngCri: '', ngMaj: '', ngMin: '', ketQuaLan: '', ghiChu: '', nguoiKt: '', oqcKy: '', ketQuaCuoi });
                    return;
                }
                lanKeys.forEach(lan => {
                    let l = r.lanKiem[lan];
                    rows.push({ ngay: d, maHang: r.maHang, soLuong: r.soLuong, soTui, lot: r.lot, order: r.order, ca: r.ca, may: r.may,
                        xuong: r.xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2', chuMa: aql.ma, coMau: aql.nLayMau, kiem100: aql.kiem100 ? 'Có' : '',
                        lan, ngCri: l.ngCri || 0, ngMaj: l.ngMaj || 0, ngMin: l.ngMin || 0,
                        ketQuaLan: l.dat ? 'Đạt' : 'Không đạt', ghiChu: l.ghiChu || '', nguoiKt: l.nguoiKt || '', oqcKy: l.oqcKy || '', ketQuaCuoi });
                });
            });
        } catch (e) { console.warn('Không đọc được OQC ép ngày ' + d, e); }
    }
    let columns = [
        { key: 'ngay', label: 'Ngày', wch: 12 }, { key: 'maHang', label: 'Mã hàng', wch: 20 },
        { key: 'soLuong', label: 'Tổng SL', wch: 10 }, { key: 'soTui', label: 'Số túi/bao gộp', wch: 12 },
        { key: 'lot', label: 'Lot No', wch: 16 }, { key: 'order', label: 'Order', wch: 18 },
        { key: 'ca', label: 'Ca', wch: 10 }, { key: 'may', label: 'Máy', wch: 10 }, { key: 'xuong', label: 'Xưởng', wch: 10 },
        { key: 'chuMa', label: 'Chữ mã AQL', wch: 10 }, { key: 'coMau', label: 'Cỡ mẫu (n)', wch: 10 }, { key: 'kiem100', label: 'Kiểm 100%', wch: 10 },
        { key: 'lan', label: 'Lần kiểm', wch: 8 }, { key: 'ngCri', label: 'NG An toàn (CRI)', wch: 14 },
        { key: 'ngMaj', label: 'NG Nặng (MAJ)', wch: 14 }, { key: 'ngMin', label: 'NG Nhẹ (MIN)', wch: 14 },
        { key: 'ketQuaLan', label: 'Kết quả lần', wch: 12 }, { key: 'ghiChu', label: 'Ghi chú lỗi', wch: 28 },
        { key: 'nguoiKt', label: 'Người KT ký', wch: 16 }, { key: 'oqcKy', label: 'OQC ký', wch: 16 }, { key: 'ketQuaCuoi', label: 'Kết quả cuối', wch: 16 }
    ];
    return { columns, rows };
}
async function oqcEpXuatExcel() {
    if (!isConnected || !db) { alert('⚠️ Không kết nối được Firebase.'); return; }
    let chon = await mxHoiKhoangNgay({ tieuDe: '📑 Xuất Excel OQC Ép (lưu vào hồ sơ điện tử)', macDinhTu: getTodayISO() });
    if (!chon) return;
    let { tuNgay, denNgay } = chon;
    let data = await oqcEpLayDuLieuXuat(tuNgay, denNgay);
    if (!data.rows.length) { alert('Không có dữ liệu để xuất trong khoảng ngày đã chọn!'); return; }
    await mxDongGoiExcel(Object.assign({ maBieu: 'HT-Z-WI-03', sheetName: 'OQC_AQL', tuNgay, denNgay }, data));
}
