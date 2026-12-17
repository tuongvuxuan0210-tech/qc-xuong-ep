/**
 * QC System - Xuất file chuẩn hóa phục vụ đánh giá Mattel (HT-Z-QP-15 mục 6)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Hạ tầng dùng chung cho mọi biểu: tiêu đề song ngữ Việt-Trung + mã biểu +
 * ngày xuất + người xuất, tên file chuẩn, và tự lưu vào đúng thư mục con
 * trong D:\audit mattel\HoSoDienTu_HTZ (qua File System Access API, nếu
 * trình duyệt hỗ trợ và đã được QC cấp quyền 1 lần) — nếu không, tự động
 * tải file thường (rơi vào thư mục Downloads) và nhắc QC tự chuyển vào đúng chỗ.
 *
 * LƯU Ý: các câu tiêu đề tiếng Trung trong MX_TIEU_DE/MX_CONG_TY ĐÃ được cập
 * nhật theo đúng chữ trên form giấy gốc HT-Z-QR-08 (ảnh chụp biểu giấy công
 * ty cung cấp ngày 2026-12-10) cho riêng biểu đó; các mã biểu khác (BM-QC-02/
 * 03/05, NHẬT KÝ, SAO LƯU, HT-Z-WI-03) vẫn là bản dịch của Claude, CHƯA đối
 * chiếu với form giấy gốc — nhờ người phụ trách xác nhận lại trước khi dùng
 * chính thức. Riêng HT-Z-WI-03 không phải mã biểu Mattel chính thức — chỉ là
 * mã nội bộ đặt theo tên file tiêu chuẩn AQL công ty cung cấp, dùng để có 1
 * thư mục/tiêu đề riêng cho báo cáo OQC ép xuất trong hồ sơ điện tử.
 * Sửa trực tiếp trong object MX_TIEU_DE / MX_CONG_TY bên dưới nếu cần.
 */

// ===================== 1. CẤU HÌNH MÃ BIỂU =====================
const MX_GOC_TEN = 'HoSoDienTu_HTZ'; // tên thư mục gốc, để đối chiếu khi QC chọn thư mục
const MX_THU_MUC = {
    'HT-Z-QR-08': 'HT-Z-QR-08_DieuKienEp',
    'BM-QC-02': 'BM-QC-02_KienDau',
    'BM-QC-03': 'BM-QC-03_TuanKiem2h',
    'BM-QC-05': 'BM-QC-05_4M',
    'NHATKY': 'NhatKy_SuaDoi',
    'SAOLUU': 'SaoLuu_HangThang',
    'HT-Z-WI-03': 'HT-Z-WI-03_OQC_AQL'
};
// Dòng đầu tiên trên mọi file xuất — tên xưởng/công ty song ngữ, lấy theo đúng
// chữ trên form giấy gốc HT-Z-QR-08 (dùng chung cho mọi biểu vì cùng 1 xưởng)
const MX_CONG_TY = { vi: 'XƯỞNG ÉP NHỰA HẢI TÂN', cn: '海天注塑车间' };
const MX_TIEU_DE = {
    'HT-Z-QR-08': { vi: 'BIỂU ĐIỀU KIỆN HÌNH THÀNH MÁY ÉP NHỰA (HAITIAN)', cn: '注塑机成型条件表' },
    // Tiêu đề BM-QC-02/03/05 dưới đây đã đối chiếu & sửa khớp CHÍNH XÁC theo file mẫu gốc khách hàng
    // "BM-QC-01 đến 05 Bộ biểu mẫu QC - Xưởng Hải Tân.xlsx" (2026-12-14) — trước đó là tự đặt gần đúng nghĩa,
    // không khớp chữ với bản gốc.
    'BM-QC-02': { vi: 'BÁO CÁO KIỂM TRA KIỆN HÀNG ĐẦU TIÊN', cn: '首件检查报告' },
    'BM-QC-03': { vi: 'BIỂU TUẦN KIỂM QC (2 GIỜ / LẦN)', cn: '巡检记录表' },
    'BM-QC-05': { vi: 'PHIẾU ĐỐI SÁCH 4M', cn: '4M 纠正措施报告' },
    'NHATKY': { vi: 'NHẬT KÝ SỬA ĐỔI DỮ LIỆU', cn: '数据修改日志' },
    'SAOLUU': { vi: 'SAO LƯU DỮ LIỆU HÀNG THÁNG', cn: '月度数据备份' },
    'HT-Z-WI-03': { vi: 'PHIẾU KIỂM OQC HÀNG ÉP XUẤT THEO AQL', cn: '' }
};

// ===================== 2. GHI NHỚ QUYỀN THƯ MỤC (IndexedDB) =====================
function mxCoHoTroFS() {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function mxMoDb() {
    return new Promise((resolve, reject) => {
        let req = indexedDB.open('qc_mattel_export_v1', 1);
        req.onupgradeneeded = () => { req.result.createObjectStore('handles'); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function mxLuuTayThuMuc(handle) {
    try {
        let db = await mxMoDb();
        await new Promise((res, rej) => {
            let tx = db.transaction('handles', 'readwrite');
            tx.objectStore('handles').put(handle, 'root');
            tx.oncomplete = res; tx.onerror = () => rej(tx.error);
        });
    } catch (e) { console.warn('Không lưu được tay thư mục vào IndexedDB:', e); }
}
async function mxLayTayThuMucDaLuu() {
    try {
        let db = await mxMoDb();
        return await new Promise((res, rej) => {
            let tx = db.transaction('handles', 'readonly');
            let r = tx.objectStore('handles').get('root');
            r.onsuccess = () => res(r.result || null);
            r.onerror = () => rej(r.error);
        });
    } catch (e) { return null; }
}

// Xin QC cấp quyền 1 lần cho thư mục HoSoDienTu_HTZ (bấm nút "🔑 Cấp quyền thư mục hồ sơ")
async function mxXinQuyenThuMuc() {
    if (!mxCoHoTroFS()) {
        alert('⚠️ Trình duyệt này không hỗ trợ cấp quyền thư mục trực tiếp (chỉ Chrome/Edge mới có).\nFile xuất sẽ tự tải về thư mục Downloads như bình thường, anh/chị tự chuyển vào đúng thư mục con.');
        return false;
    }
    try {
        let handle = await window.showDirectoryPicker({ id: 'qc-mattel-hoso', mode: 'readwrite' });
        if (handle.name !== MX_GOC_TEN) {
            if (!confirm(`⚠️ Thư mục anh/chị vừa chọn tên là "${handle.name}", không phải "${MX_GOC_TEN}".\nVẫn dùng thư mục này để lưu hồ sơ?`)) return false;
        }
        await mxLuuTayThuMuc(handle);
        alert(`✅ Đã cấp quyền. Từ giờ các file xuất sẽ tự lưu vào đúng thư mục con trong "${handle.name}".`);
        return true;
    } catch (e) {
        if (e.name !== 'AbortError') alert('⚠️ Không cấp được quyền: ' + e.message);
        return false;
    }
}

// Xin LẠI quyền ghi (nếu cần) NGAY trong lúc còn "cử chỉ bấm" của người dùng (nút "Xác nhận" ở modal chọn
// khoảng ngày — xem mxHoiKhoangNgay() bên dưới) — chứ KHÔNG đợi đến cuối (như mxLuuVaoThuMuc() vẫn làm).
// Lý do: handle.requestPermission() chỉ thực sự hiện hộp thoại / có tác dụng khi gọi trong lúc trình duyệt còn
// tính là "người dùng vừa thao tác" (user activation) — khoảng thời gian này RẤT ngắn (dưới 1 giây). Luồng xuất
// cũ gọi requestPermission() ở bước CUỐI CÙNG, sau khi đã đọc xong dữ liệu Firebase (nhiều lượt gọi mạng, có thể
// mất vài giây) — lúc đó cử chỉ bấm ban đầu đã hết hạn, trình duyệt âm thầm từ chối (không hiện hộp thoại gì),
// khiến quyền trông như "mất" dù QC bấm "🔑 Cấp quyền thư mục hồ sơ" và thấy "✅ Đã cấp quyền" trước đó — file vẫn
// rơi về tải Downloads. Lỗi thực tế người dùng báo 15/12/2026, xuất hiện sau khi tải code mới (git push) rồi tải
// lại trang — khớp với hành vi Chrome không giữ quyền FileSystemAccess qua các lần mở trang/phiên mới, phải xin
// lại qua requestPermission() mỗi phiên. Gọi hàm này ngay khi còn cử chỉ bấm giúp quyền được xác nhận lại kịp lúc;
// mxLuuVaoThuMuc() ở bước cuối chỉ cần queryPermission() (không cần cử chỉ bấm) nên vẫn thấy đúng "granted".
async function mxDamBaoQuyenThuMuc() {
    if (!mxCoHoTroFS()) return;
    try {
        let handle = await mxLayTayThuMucDaLuu();
        if (!handle) return; // chưa từng cấp quyền lần nào -> không có gì để xin lại, cứ để rơi về Downloads như cũ
        let quyen = await handle.queryPermission({ mode: 'readwrite' });
        if (quyen !== 'granted') await handle.requestPermission({ mode: 'readwrite' });
    } catch (e) { console.warn('Không xin lại được quyền thư mục (nếu vẫn chưa có quyền, file xuất sẽ tự rơi về tải Downloads):', e); }
}

function mxNutCapQuyenHtml() {
    return `<button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-2" onclick="mxXinQuyenThuMuc()" title="Chỉ cần bấm 1 lần — sau đó file xuất tự lưu đúng thư mục, không cần tải về rồi tự chuyển nữa">🔑 Cấp quyền thư mục hồ sơ</button>`;
}

// ===================== 3. LƯU FILE (tự vào đúng thư mục, hoặc tải về nếu không có quyền) =====================
// extraSegments: mảng thư mục con thêm vào SAU thư mục chính (vd ['2026'] cho sao lưu theo năm)
async function mxLuuVaoThuMuc(maBieuOrSpecial, tenFile, blob, extraSegments) {
    let segments = [MX_THU_MUC[maBieuOrSpecial] || maBieuOrSpecial].concat(extraSegments || []);
    if (mxCoHoTroFS()) {
        try {
            let handle = await mxLayTayThuMucDaLuu();
            if (handle) {
                let quyen = await handle.queryPermission({ mode: 'readwrite' });
                if (quyen !== 'granted') quyen = await handle.requestPermission({ mode: 'readwrite' });
                if (quyen === 'granted') {
                    let dirHandle = handle;
                    for (let seg of segments) dirHandle = await dirHandle.getDirectoryHandle(seg, { create: true });
                    let fileHandle = await dirHandle.getFileHandle(tenFile, { create: true });
                    let writable = await fileHandle.createWritable();
                    await writable.write(blob);
                    await writable.close();
                    return { daLuuVaoThuMuc: true, duongDan: `${handle.name}\\${segments.join('\\')}\\${tenFile}` };
                }
            }
        } catch (e) {
            console.warn('Lỗi ghi trực tiếp vào thư mục, chuyển sang tải về:', e);
        }
    }
    // Phương án dự phòng: tải về Downloads
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url; a.download = tenFile;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { daLuuVaoThuMuc: false, duongDan: `Downloads\\${tenFile}`, goiY: `Nhớ chuyển file vào: D:\\audit mattel\\${MX_GOC_TEN}\\${segments.join('\\')}\\` };
}

// ===================== 4. TÊN FILE CHUẨN =====================
function mxTenFile(maBieu, tuNgay, denNgay) {
    denNgay = denNgay || tuNgay;
    if (maBieu === 'NHATKY') return `NhatKy_SuaDoi_${denNgay.substring(0, 4)}.xlsx`; // theo đúng quy ước trong _GHI CHU.txt
    if (tuNgay === denNgay) return `${maBieu}_${denNgay}.xlsx`;
    return `${maBieu}_${denNgay.substring(0, 7)}.xlsx`; // YYYY-MM của ngày cuối khoảng
}

function mxNguoiXuat() {
    return (typeof currentUser !== 'undefined' && currentUser && currentUser.email) || 'QC User';
}

// ===================== 5. ĐÓNG GÓI EXCEL CÓ TIÊU ĐỀ SONG NGỮ + MÃ BIỂU + STAMP =====================
// cfg dạng 1 sheet (như cũ): { maBieu, sheetName, columns:[{key,label,wch}], rows:[obj], tuNgay, denNgay, ghiChuThem }
// cfg dạng nhiều sheet: { maBieu, tuNgay, denNgay, sheets:[{sheetName, columns, rows, ghiChuThem}, ...] }
//   — sheet đầu tiên là sheet chính (Excel sẽ mở ra ngay sheet này), các sheet sau là chi tiết bổ sung.
//   Mỗi sheet đều có đủ dòng tiêu đề công ty + tên biểu + stamp, để in/xem riêng từng sheet vẫn rõ nguồn gốc.
// Sheet "lưới thô" (aoa): dùng khi cần dựng đúng layout bảng/ô gộp của biểu giấy gốc (vd HT-Z-QR-08 §6 —
// xem dkXayAoaBieuChuan() trong js/dieu-kien-ep.js) thay vì bảng 1-dòng-tiêu-đề + N-dòng-dữ-liệu thông thường.
// sheetConf dạng này: { sheetName, aoa:[[...]], merges:[{s,e}], cols:[{wch}], cellStyles:[{pos:{r,c}, s}] }
// — KHÔNG có columns/rows; nơi gọi tự dựng toàn bộ nội dung (kể cả dòng tiêu đề nếu muốn).
function mxXayDungSheetTho(sheetConf) {
    let ws = XLSX.utils.aoa_to_sheet(sheetConf.aoa);
    if (sheetConf.merges) ws['!merges'] = sheetConf.merges;
    if (sheetConf.cols) ws['!cols'] = sheetConf.cols;
    if (sheetConf.rowHeights) ws['!rows'] = sheetConf.rowHeights;
    (sheetConf.cellStyles || []).forEach(cs => {
        let cell = ws[XLSX.utils.encode_cell(cs.pos)];
        if (cell) cell.s = cs.s;
    });
    return ws;
}
function mxXayDungSheet(maBieu, td, sheetConf, tuNgay, denNgay) {
    if (sheetConf.aoa) return mxXayDungSheetTho(sheetConf);
    let { columns, rows, ghiChuThem } = sheetConf;
    let soCot = columns.length;
    let aoa = [];
    aoa.push([`${MX_CONG_TY.vi} / ${MX_CONG_TY.cn}`]);
    aoa.push([`${td.vi} / ${td.cn}`]);
    aoa.push([`Mã biểu: ${maBieu}    |    Ngày xuất: ${getTodayISO ? getTodayISO() : new Date().toISOString().substring(0, 10)}    |    Người xuất: ${mxNguoiXuat()}    |    Khoảng ngày: ${tuNgay || ''} → ${denNgay || tuNgay || ''}`]);
    if (ghiChuThem) aoa.push([ghiChuThem]);
    aoa.push([]);
    let headerRowIdx = aoa.length;
    aoa.push(columns.map(c => c.label));
    rows.forEach(r => aoa.push(columns.map(c => (r[c.key] !== undefined && r[c.key] !== null) ? r[c.key] : '')));

    let ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: soCot - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: soCot - 1 } },
        { s: { r: 2, c: 0 }, e: { r: 2, c: soCot - 1 } }
    ];
    if (ghiChuThem) ws['!merges'].push({ s: { r: 3, c: 0 }, e: { r: 3, c: soCot - 1 } });
    let congTyCell = ws[XLSX.utils.encode_cell({ r: 0, c: 0 })];
    if (congTyCell) congTyCell.s = { font: { bold: true, sz: 11, color: { rgb: '0369A1' } }, alignment: { horizontal: 'center' } };
    let titleCell = ws[XLSX.utils.encode_cell({ r: 1, c: 0 })];
    if (titleCell) titleCell.s = { font: { bold: true, sz: 13 }, alignment: { horizontal: 'center' } };
    let metaCell = ws[XLSX.utils.encode_cell({ r: 2, c: 0 })];
    if (metaCell) metaCell.s = { font: { italic: true, sz: 9, color: { rgb: '555555' } } };
    columns.forEach((c, i) => {
        let cell = ws[XLSX.utils.encode_cell({ r: headerRowIdx, c: i })];
        if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '0369A1' } }, alignment: { horizontal: 'center', wrapText: true } };
    });
    // Hyperlink thật trong ô (vd cột "Ảnh N") — sheetConf.hyperlinks: [{r: chỉ số dòng dữ liệu (0-based, không tính header), c: chỉ số cột (0-based), url, tooltip}]
    // SheetJS Community không nhúng được ảnh thật vào ô, nhưng gán .l (hyperlink) thì mở được link gốc (vd ảnh trên Google Drive) chỉ bằng 1 click.
    (sheetConf.hyperlinks || []).forEach(h => {
        if (!h || !h.url) return;
        let ref = XLSX.utils.encode_cell({ r: headerRowIdx + 1 + h.r, c: h.c });
        let cell = ws[ref];
        if (!cell) return;
        cell.l = { Target: h.url, Tooltip: h.tooltip || 'Xem ảnh' };
        cell.s = Object.assign({}, cell.s, { font: Object.assign({}, (cell.s || {}).font, { color: { rgb: '0563C1' }, underline: true } ) });
    });
    ws['!cols'] = columns.map(c => ({ wch: c.wch || 14 }));
    ws['!rows'] = [{ hpt: 22 }];
    return ws;
}

// Đọc lại file ĐÃ CÓ SẴN trong đúng thư mục (nếu có quyền + file tồn tại) để GỘP sheet thay vì ghi đè mất.
// Cần thiết vì vài mã biểu (vd BM-QC-05) được xuất từ NHIỀU tab khác nhau (Tab 3 + Tab 5) nhưng CÙNG 1 tên file —
// nếu không đọc lại, tab xuất sau sẽ xoá mất sheet tab xuất trước đã lưu (lỗi đã gặp thực tế ngày 2026-12-10).
async function mxDocFileHienCo(maBieuOrSpecial, tenFile, extraSegments) {
    if (!mxCoHoTroFS()) return null;   // không đọc được file đã tải về Downloads trước đó -> bỏ qua, chỉ ghi sheet mới
    try {
        let handle = await mxLayTayThuMucDaLuu();
        if (!handle) return null;
        let quyen = await handle.queryPermission({ mode: 'readwrite' });
        if (quyen !== 'granted') quyen = await handle.requestPermission({ mode: 'readwrite' });
        if (quyen !== 'granted') return null;
        let segments = [MX_THU_MUC[maBieuOrSpecial] || maBieuOrSpecial].concat(extraSegments || []);
        let dirHandle = handle;
        for (let seg of segments) dirHandle = await dirHandle.getDirectoryHandle(seg, { create: true });
        let fileHandle;
        try { fileHandle = await dirHandle.getFileHandle(tenFile, { create: false }); }
        catch (e) { return null; } // chưa có file từ trước -> không có gì để gộp
        let file = await fileHandle.getFile();
        let buf = await file.arrayBuffer();
        if (!buf.byteLength) return null;
        return XLSX.read(buf, { type: 'array' });
    } catch (e) {
        console.warn('Không đọc được file cũ để gộp sheet (sẽ chỉ ghi sheet mới, có thể mất sheet cũ):', e);
        return null;
    }
}

async function mxDongGoiExcel(cfg) {
    if (typeof XLSX === 'undefined') { alert('⚠️ Chưa tải được thư viện Excel.'); return null; }
    let { maBieu, tuNgay, denNgay } = cfg;
    let danhSachSheet = cfg.sheets && cfg.sheets.length
        ? cfg.sheets
        : [{ sheetName: cfg.sheetName || maBieu, columns: cfg.columns, rows: cfg.rows, ghiChuThem: cfg.ghiChuThem, hyperlinks: cfg.hyperlinks }];
    let coND = s => (s.rows && s.rows.length) || (s.aoa && s.aoa.length);
    let coDuLieu = danhSachSheet.some(coND);
    if (!coDuLieu) { alert('Không có dữ liệu để xuất trong khoảng đã chọn!'); return null; }
    let td = MX_TIEU_DE[maBieu] || { vi: maBieu, cn: '' };
    let tenFile = mxTenFile(maBieu, tuNgay || denNgay, denNgay || tuNgay);
    if (cfg.hauToTenFile) tenFile = tenFile.replace(/\.xlsx$/, `_${cfg.hauToTenFile}.xlsx`);   // 17/12: xuất riêng theo máy -> không gộp/ghi đè file tất cả máy

    let wbCu = await mxDocFileHienCo(maBieu, tenFile, cfg.extraSegments);
    let tenSheetMoi = new Set(danhSachSheet.map(s => s.sheetName || maBieu));
    let wb = XLSX.utils.book_new();
    if (wbCu) {
        (wbCu.SheetNames || []).forEach(ten => {
            if (tenSheetMoi.has(ten)) return; // sheet này sắp được ghi đè bằng dữ liệu mới bên dưới -> bỏ qua bản cũ
            XLSX.utils.book_append_sheet(wb, wbCu.Sheets[ten], ten);
        });
    }
    danhSachSheet.forEach(sheetConf => {
        if (!coND(sheetConf)) return; // bỏ qua sheet rỗng, không chèn sheet trống vào file
        let ws = mxXayDungSheet(maBieu, td, sheetConf, tuNgay, denNgay);
        XLSX.utils.book_append_sheet(wb, ws, sheetConf.sheetName || maBieu);
    });
    let arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    let blob = new Blob([arrayBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    let ketQua = await mxLuuVaoThuMuc(maBieu, tenFile, blob, cfg.extraSegments);
    if (ketQua.daLuuVaoThuMuc) {
        alert(`✅ Đã xuất "${tenFile}"\nĐã tự lưu vào: ${ketQua.duongDan}`);
    } else {
        alert(`✅ Đã xuất "${tenFile}" (tải về thư mục Downloads).\n${ketQua.goiY || ''}\n\n💡 Bấm nút "🔑 Cấp quyền thư mục hồ sơ" để lần sau tự lưu đúng chỗ, khỏi phải tự chuyển.`);
    }
    return ketQua;
}

// ===================== 6. BỘ LỌC MÃ HÀNG / SỐ LÔ DÙNG CHUNG =====================
// Lọc 1 mảng rows theo mã hàng (khớp gần đúng, không phân biệt hoa-thường) và/hoặc số lô (khớp đúng)
function mxLocMaHangLo(rows, maHangKey, loKey, maHangNhap, loNhap) {
    let out = rows;
    if (maHangNhap && maHangNhap.trim()) {
        let kw = maHangNhap.trim().toLowerCase();
        out = out.filter(r => String(r[maHangKey] || '').toLowerCase().includes(kw));
    }
    if (loNhap && loNhap.trim() && loKey) {
        let kw = loNhap.trim().toLowerCase();
        out = out.filter(r => String(r[loKey] || '').toLowerCase().includes(kw));
    }
    return out;
}

function mxBoLocHtml(prefix) {
    return `<input type="text" id="${prefix}MaHang" class="form-control form-control-sm d-inline-block rounded-pill" style="width:140px;" placeholder="Lọc mã hàng...">
            <input type="text" id="${prefix}Lo" class="form-control form-control-sm d-inline-block rounded-pill" style="width:120px;" placeholder="Lọc số lô/đơn...">`;
}

// ===================== 7. HỘP THOẠI CHỌN KHOẢNG NGÀY + BỘ LỌC (thay cho nhiều prompt() nối tiếp) =====================
function mxTaoModalLoc() {
    let id = 'mxModalLoc';
    let el = document.getElementById(id);
    if (el) return el;
    let div = document.createElement('div');
    div.innerHTML = `
    <div class="modal fade" id="${id}" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content qc-modal-content rounded-4">
                <div class="modal-header py-2" style="background: linear-gradient(90deg, #0284c7, #0369a1);">
                    <h6 class="modal-title fw-bold m-0 text-white" id="${id}Title">Xuất Excel</h6>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                </div>
                <div class="modal-body p-3" id="${id}Body"></div>
                <div class="modal-footer py-2">
                    <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Hủy</button>
                    <button type="button" class="btn btn-sm btn-3d-primary rounded-pill px-3" id="${id}BtnOk">✅ Xuất</button>
                </div>
            </div>
        </div>
    </div>`;
    el = div.firstElementChild;
    document.body.appendChild(el);
    return el;
}

// cfg: { tieuDe, macDinhTu, macDinhDen, locs:[{id,label,placeholder}] }
// Trả về Promise<null | { tuNgay, denNgay, locs:{id:value} }>
function mxHoiKhoangNgay(cfg) {
    return new Promise(resolve => {
        let el = mxTaoModalLoc();
        document.getElementById('mxModalLocTitle').textContent = cfg.tieuDe || 'Xuất Excel';
        let locsHtml = (cfg.locs || []).map(l => `
            <div class="mb-2">
                <label class="form-label small fw-bold mb-1">${l.label}</label>
                <input type="text" class="form-control form-control-sm" id="mxLoc_${l.id}" placeholder="${l.placeholder || 'Để trống nếu lấy tất cả'}">
            </div>`).join('');
        document.getElementById('mxModalLocBody').innerHTML = `
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small fw-bold mb-1">Từ ngày</label>
                    <input type="date" class="form-control form-control-sm qc-date-input" id="mxTuNgay" value="${cfg.macDinhTu || ''}">
                </div>
                <div class="col-6">
                    <label class="form-label small fw-bold mb-1">Đến ngày</label>
                    <input type="date" class="form-control form-control-sm qc-date-input" id="mxDenNgay" value="${cfg.macDinhDen || cfg.macDinhTu || ''}">
                </div>
            </div>
            ${locsHtml}`;
        let modal = bootstrap.Modal.getOrCreateInstance(el);
        let daXong = false;
        let btnOk = document.getElementById('mxModalLocBtnOk');
        btnOk.onclick = async () => {
            let tuNgay = document.getElementById('mxTuNgay').value;
            let denNgay = document.getElementById('mxDenNgay').value || tuNgay;
            if (!tuNgay) { alert('⚠️ Phải chọn ít nhất "Từ ngày".'); return; }
            if (tuNgay > denNgay) [tuNgay, denNgay] = [denNgay, tuNgay];
            let locs = {};
            (cfg.locs || []).forEach(l => { locs[l.id] = (document.getElementById(`mxLoc_${l.id}`).value || '').trim(); });
            await mxDamBaoQuyenThuMuc(); // xin lại quyền thư mục NGAY lúc còn cử chỉ bấm này — xem ghi chú ở hàm
            daXong = true;
            modal.hide();
            resolve({ tuNgay, denNgay, locs });
        };
        el.addEventListener('hidden.bs.modal', () => { if (!daXong) resolve(null); }, { once: true });
        modal.show();
    });
}

// ===================== 8. XUẤT NHẬT KÝ SỬA (dùng chung mọi biểu ghi vào qc_nhatky_suadoi_v1) =====================
// Tách riêng phần LẤY DỮ LIỆU (không hỏi khoảng ngày, không xuất file) để Tab "Xuất báo cáo" (js/xuat-bao-cao.js)
// gọi lại được với khoảng ngày do người dùng tự chọn ở đó — nkXuatExcel() dưới vẫn giữ nguyên hành vi cũ (hỏi qua modal).
async function nkLayDuLieuXuat(tuNgay, denNgay) {
    let rows = [];
    let d = new Date(tuNgay + 'T00:00:00'), end = new Date(denNgay + 'T00:00:00'), dem = 0;
    while (d <= end && dem < 400) {
        let ngay = d.toISOString().substring(0, 10);
        try {
            let snap = await db.ref(`qc_nhatky_suadoi_v1/${ngay}`).once('value');
            let obj = snap.val() || {};
            Object.values(obj).forEach(r => rows.push({
                Ngay: ngay, MaBieu: r.bieu || '', Khoa: r.khoa || '', Truong: r.truong || '',
                GiaTriCu: r.giaTriCu !== undefined ? r.giaTriCu : '', GiaTriMoi: r.giaTriMoi !== undefined ? r.giaTriMoi : '',
                NguoiSua: r.nguoiSua || '', Email: r.email || '', LyDo: r.lyDo || '', ThoiGian: r.thoiGian || ''
            }));
        } catch (e) { console.warn('Lỗi đọc nhật ký ngày', ngay, e); }
        d.setDate(d.getDate() + 1); dem++;
    }
    let columns = [
        { key: 'Ngay', label: 'Ngày', wch: 12 }, { key: 'MaBieu', label: 'Mã biểu', wch: 12 }, { key: 'Khoa', label: 'Mục / Khóa', wch: 22 },
        { key: 'Truong', label: 'Trường sửa', wch: 14 }, { key: 'GiaTriCu', label: 'Giá trị cũ', wch: 16 }, { key: 'GiaTriMoi', label: 'Giá trị mới', wch: 16 },
        { key: 'NguoiSua', label: 'Người sửa', wch: 16 }, { key: 'Email', label: 'Tài khoản', wch: 22 }, { key: 'LyDo', label: 'Lý do', wch: 36 }, { key: 'ThoiGian', label: 'Thời gian', wch: 20 }
    ];
    return { columns, rows };
}
async function nkXuatExcel() {
    if (!isConnected || !db) { alert('⚠️ Không kết nối được Firebase.'); return; }
    let chon = await mxHoiKhoangNgay({ tieuDe: '📋 Xuất nhật ký sửa', macDinhTu: getTodayISO ? getTodayISO() : '' });
    if (!chon) return;
    let { tuNgay, denNgay } = chon;
    let data = await nkLayDuLieuXuat(tuNgay, denNgay);
    if (!data.rows.length) { alert('Không có nhật ký sửa nào trong khoảng ngày đã chọn.'); return; }
    await mxDongGoiExcel(Object.assign({ maBieu: 'NHATKY', sheetName: 'NhatKySuaDoi', tuNgay, denNgay }, data));
}

// ===================== 9. XUẤT PDF (cùng bố cục tiêu đề song ngữ + mã biểu/ngày xuất/người xuất như Excel) =====================
// Dùng jsPDF + jspdf-autotable (tự host trong js/vendor/, xem index.html) + font Roboto gộp sẵn dấu tiếng Việt
// (js/vendor-pdf-font.js — font mặc định của jsPDF KHÔNG có dấu tiếng Việt). Dòng tiêu đề tiếng Trung (nếu biểu có,
// xem MX_PDF_CN_IMG) được chèn bằng ảnH PNG dựng sẵn, không vẽ chữ, để khỏi phải nhúng cả bộ font CJK rất nặng.
// cfg: CÙNG DẠNG với mxDongGoiExcel ở trên — 1 sheet {maBieu,sheetName,columns,rows,tuNgay,denNgay,ghiChuThem}
// hoặc nhiều sheet {maBieu,tuNgay,denNgay,sheets:[{sheetName,columns,rows,ghiChuThem},...]}.
function mxNapFontPdf(doc) {
    if (typeof MX_PDF_FONT_REGULAR_B64 === 'undefined') return false;
    doc.addFileToVFS('RobotoVI-Regular.ttf', MX_PDF_FONT_REGULAR_B64);
    doc.addFont('RobotoVI-Regular.ttf', 'RobotoVI', 'normal');
    doc.addFileToVFS('RobotoVI-Bold.ttf', MX_PDF_FONT_BOLD_B64);
    doc.addFont('RobotoVI-Bold.ttf', 'RobotoVI', 'bold');
    doc.setFont('RobotoVI', 'normal');
    return true;
}
async function mxDongGoiPdf(cfg) {
    if (typeof window.jspdf === 'undefined') { alert('⚠️ Chưa tải được thư viện PDF (jsPDF). Kiểm tra lại index.html / mạng rồi tải lại trang.'); return null; }
    let { maBieu, tuNgay, denNgay } = cfg;
    let danhSachSheet = cfg.sheets && cfg.sheets.length
        ? cfg.sheets
        : [{ sheetName: cfg.sheetName || maBieu, columns: cfg.columns, rows: cfg.rows, ghiChuThem: cfg.ghiChuThem }];
    danhSachSheet = danhSachSheet.filter(s => s.rows && s.rows.length);
    if (!danhSachSheet.length) { alert('Không có dữ liệu để xuất trong khoảng đã chọn!'); return null; }
    let td = MX_TIEU_DE[maBieu] || { vi: maBieu, cn: '' };
    let tenFile = mxTenFile(maBieu, tuNgay || denNgay, denNgay || tuNgay).replace(/\.xlsx$/, cfg.hauToTenFile ? `_${cfg.hauToTenFile}.pdf` : '.pdf');

    let { jsPDF } = window.jspdf;
    let doc = new jsPDF({ unit: 'mm', format: 'a4' });
    let coFontVi = mxNapFontPdf(doc);
    let fontTen = coFontVi ? 'RobotoVI' : 'helvetica';
    let pageW = doc.internal.pageSize.getWidth();
    let coAnhCn = typeof MX_PDF_CN_IMG !== 'undefined';

    function veAnhGiua(key, y, cao) {
        if (!coAnhCn || !MX_PDF_CN_IMG[key]) return y;
        let ti = MX_PDF_CN_IMG_RATIO[key] || 4, rong = cao * ti;
        try { doc.addImage(MX_PDF_CN_IMG[key], 'PNG', pageW / 2 - rong / 2, y, rong, cao); } catch (e) { console.warn('Không chèn được ảnh tiêu đề Trung:', e); }
        return y + cao + 1.3;
    }
    function veTieuDe(ghiChuPhu) {
        let y = 13;
        doc.setFont(fontTen, 'bold'); doc.setFontSize(12);
        doc.text(MX_CONG_TY.vi, pageW / 2, y, { align: 'center' }); y += 3;
        y = veAnhGiua('congty', y, 3.4);
        doc.setFont(fontTen, 'bold'); doc.setFontSize(10.5);
        doc.text(td.vi, pageW / 2, y, { align: 'center' }); y += 3;
        y = veAnhGiua(maBieu, y, 3);
        if (ghiChuPhu) { doc.setFont(fontTen, 'normal'); doc.setFontSize(8.5); doc.text(ghiChuPhu, pageW / 2, y, { align: 'center' }); y += 3.6; }
        doc.setFont(fontTen, 'normal'); doc.setFontSize(7.8);
        doc.text(`Mã biểu: ${maBieu}    Ngày xuất: ${getTodayISO ? getTodayISO() : ''}    Người xuất: ${mxNguoiXuat()}    Khoảng ngày: ${tuNgay || ''} → ${denNgay || tuNgay || ''}`,
            pageW / 2, y, { align: 'center' });
        return y + 3.5;
    }

    danhSachSheet.forEach((sheetConf, idx) => {
        if (idx > 0) doc.addPage();
        let ghiChuPhu = danhSachSheet.length > 1 ? `Phần ${idx + 1}: ${sheetConf.sheetName}${sheetConf.ghiChuThem ? ' — ' + sheetConf.ghiChuThem : ''}` : (sheetConf.ghiChuThem || '');
        let startY = veTieuDe(ghiChuPhu);
        doc.autoTable({
            startY,
            styles: { font: fontTen, fontSize: 7.3, cellPadding: 1.1, overflow: 'linebreak', lineColor: [210, 214, 220], lineWidth: 0.1 },
            headStyles: { font: fontTen, fontStyle: 'bold', fillColor: [3, 105, 161], textColor: 255 },
            alternateRowStyles: { fillColor: [244, 247, 250] },
            head: [sheetConf.columns.map(c => c.label)],
            body: sheetConf.rows.map(r => sheetConf.columns.map(c => (r[c.key] !== undefined && r[c.key] !== null) ? String(r[c.key]) : '')),
            margin: { top: 15, left: 7, right: 7, bottom: 10 },
            didDrawPage: function (data) {
                if (data.pageNumber > 1) {
                    doc.setFont(fontTen, 'bold'); doc.setFontSize(8);
                    doc.text(`${MX_CONG_TY.vi} – ${maBieu} (trang ${data.pageNumber})`, pageW / 2, 9, { align: 'center' });
                }
            }
        });
    });

    let blob = doc.output('blob');
    let ketQua = await mxLuuVaoThuMuc(maBieu, tenFile, blob, cfg.extraSegments);
    if (ketQua.daLuuVaoThuMuc) alert(`✅ Đã xuất "${tenFile}"\nĐã tự lưu vào: ${ketQua.duongDan}`);
    else alert(`✅ Đã xuất "${tenFile}" (tải về thư mục Downloads).\n${ketQua.goiY || ''}`);
    return ketQua;
}

// ===================== 10. XEM TRƯỚC (hiện đúng bảng/tiêu đề sẽ xuất, không lưu file gì cả) =====================
function mxXemTruoc(cfg) {
    let { maBieu, tuNgay, denNgay } = cfg;
    let danhSachSheet = cfg.sheets && cfg.sheets.length
        ? cfg.sheets
        : [{ sheetName: cfg.sheetName || maBieu, columns: cfg.columns, rows: cfg.rows, ghiChuThem: cfg.ghiChuThem }];
    danhSachSheet = danhSachSheet.filter(s => s.rows && s.rows.length);
    if (!danhSachSheet.length) { alert('Không có dữ liệu để xem trước trong khoảng đã chọn!'); return; }
    let td = MX_TIEU_DE[maBieu] || { vi: maBieu, cn: '' };
    let id = 'mxXemTruocModal';
    let el = document.getElementById(id);
    if (!el) {
        let div = document.createElement('div');
        div.innerHTML = `<div class="modal fade" id="${id}" tabindex="-1" aria-hidden="true">
          <div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable">
            <div class="modal-content qc-modal-content rounded-4">
              <div class="modal-header py-2" style="background: linear-gradient(90deg, #0284c7, #0369a1);">
                <h6 class="modal-title fw-bold m-0 text-white" id="${id}Title">Xem trước</h6>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
              </div>
              <div class="modal-body p-3" id="${id}Body"></div>
            </div>
          </div>
        </div>`;
        el = div.firstElementChild;
        document.body.appendChild(el);
    }
    document.getElementById(id + 'Title').textContent = `👁️ Xem trước — ${maBieu}`;
    let html = danhSachSheet.map(s => `
        <div class="text-center mb-2">
            <div class="fw-bold">${escapeHtml(MX_CONG_TY.vi)}${MX_CONG_TY.cn ? ' / ' + escapeHtml(MX_CONG_TY.cn) : ''}</div>
            <div class="fw-bold" style="font-size:1.05em;">${escapeHtml(td.vi)}${td.cn ? ' / ' + escapeHtml(td.cn) : ''}</div>
            <div class="small text-muted">Mã biểu: ${escapeHtml(maBieu)} · Ngày xuất: ${escapeHtml(getTodayISO ? getTodayISO() : '')} · Người xuất: ${escapeHtml(mxNguoiXuat())} · Khoảng ngày: ${escapeHtml(tuNgay || '')} → ${escapeHtml(denNgay || tuNgay || '')}</div>
            ${danhSachSheet.length > 1 ? `<div class="small fw-bold mt-1">Phần: ${escapeHtml(s.sheetName)}</div>` : ''}
            ${s.ghiChuThem ? `<div class="small text-muted fst-italic">${escapeHtml(s.ghiChuThem)}</div>` : ''}
        </div>
        <div class="table-responsive mb-4" style="max-height:360px;">
        <table class="table table-bordered table-sm">
            <thead><tr>${s.columns.map(c => `<th class="text-nowrap">${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
            <tbody>${s.rows.slice(0, 200).map(r => `<tr>${s.columns.map(c => `<td>${escapeHtml((r[c.key] !== undefined && r[c.key] !== null) ? String(r[c.key]) : '')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
        ${s.rows.length > 200 ? `<div class="small text-muted">… và ${s.rows.length - 200} dòng nữa (chỉ xem trước 200 dòng đầu — file Excel/PDF xuất ra vẫn có đủ toàn bộ).</div>` : ''}
        </div>`).join('<hr>');
    document.getElementById(id + 'Body').innerHTML = html;
    bootstrap.Modal.getOrCreateInstance(el).show();
}
