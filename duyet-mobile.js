/**
 * QC System - APP PHÊ DUYỆT TRÊN ĐIỆN THOẠI (duyet.html, 18/12/2026)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Cho Chủ quản QC / Chủ quản SX ký duyệt khi đi xa công ty, không có máy tính.
 * Mở trên điện thoại rồi "Thêm vào màn hình chính" -> dùng như 1 app.
 *
 * KHÔNG có logic duyệt riêng: trang này nạp lại đúng js/phe-duyet.js (+ dieu-kien-ep.js, kiem-dau-lo.js để có
 * danh mục thông số / mục kiểm), nên danh sách việc chờ duyệt, hộp ký (chọn tên + PIN cá nhân), đường dẫn
 * Firebase, nhật ký và tin Zalo giống hệt bản trên máy tính. File này chỉ:
 *   - đăng nhập Firebase (tài khoản QC như trên máy tính),
 *   - vẽ danh sách dạng thẻ cho màn hình nhỏ (thay cho bảng của pdVeBang),
 *   - ghi đè vài hàm giao diện của phe-duyet.js không dùng được trên trang này (pdVeThanh, pdVeLai, checkAuthOrAlert).
 */

let dmXem = { loc: 'CHO', xuong: 'ALL', loai: 'ALL' };
let dmDsHien = [];
let dmMo = new Set();          // thẻ đang mở "Nội dung kiểm" (giữ nguyên khi dữ liệu cập nhật)
let dmChuanRef = null;

try { let s = JSON.parse(localStorage.getItem('qc_dm_xem') || 'null'); if (s) dmXem = Object.assign(dmXem, s); } catch (e) {}

// ===================== GHI ĐÈ GIAO DIỆN CỦA phe-duyet.js =====================
function pdVeThanh() { /* không có thanh trên cùng ở trang điện thoại */ }
let dmVeHen = null;
function pdVeLai() {
    clearTimeout(dmVeHen);
    dmVeHen = setTimeout(dmVe, 250);
}
function checkAuthOrAlert() {
    if (!currentUser) { alert('🔒 Hãy đăng nhập tài khoản QC trước.'); dmHienDangNhap(); return false; }
    return true;
}

// ===================== ĐĂNG NHẬP =====================
function dmHienDangNhap() {
    document.getElementById('dmLogin').classList.remove('d-none');
    document.getElementById('dmApp').classList.add('d-none');
    document.getElementById('dmBtnThoat').classList.add('d-none');
    document.getElementById('dmDem').classList.add('d-none');
    document.getElementById('dmTk').textContent = 'Hải Tân';
    try {
        let e = localStorage.getItem('qc_saved_email');
        if (e && !document.getElementById('dmEmail').value) document.getElementById('dmEmail').value = typeof pqTenNgan === 'function' ? pqTenNgan(e) : e;
    } catch (er) {}
}
async function dmDangNhap() {
    let nhap = document.getElementById('dmEmail').value.trim(), pwd = document.getElementById('dmPwd').value;
    // Bàn phím điện thoại hay tự thêm dấu cách cuối khi gợi ý / dán mật khẩu
    if (pwd.trim() !== pwd && pwd.trim()) pwd = pwd.trim();
    let email = typeof qcEmailTuTen === 'function' ? qcEmailTuTen(nhap) : nhap;
    let loi = document.getElementById('dmLoi'), nut = document.getElementById('dmBtnVao');
    loi.classList.add('d-none');
    if (!email || !pwd) { loi.textContent = '⚠️ Nhập đủ tài khoản và mật khẩu.'; loi.classList.remove('d-none'); return; }
    nut.disabled = true; nut.textContent = '⏳ Đang đăng nhập...';
    try {
        await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
        await firebase.auth().signInWithEmailAndPassword(email, pwd);
        try { localStorage.setItem('qc_saved_email', email); } catch (e) {}
        document.getElementById('dmPwd').value = '';
    } catch (e) {
        // Hiện đúng lý do + mã lỗi Firebase (trước chỉ báo chung "sai mật khẩu" nên không biết lỗi thật)
        let ma = (e && e.code) || '', ly = {
            'auth/invalid-login-credentials': 'Tài khoản hoặc mật khẩu không đúng.',
            'auth/invalid-credential': 'Tài khoản hoặc mật khẩu không đúng.',
            'auth/wrong-password': 'Mật khẩu không đúng.',
            'auth/user-not-found': 'Không có tài khoản ' + email,
            'auth/invalid-email': 'Tài khoản không hợp lệ: ' + email,
            'auth/user-disabled': 'Tài khoản đã bị khóa.',
            'auth/too-many-requests': 'Nhập sai nhiều lần, Firebase tạm khóa. Đợi vài phút rồi thử lại.',
            'auth/network-request-failed': 'Không kết nối được máy chủ đăng nhập (mạng / trình duyệt chặn).',
            'auth/operation-not-allowed': 'Firebase chưa bật đăng nhập bằng email/mật khẩu.'
        }[ma];
        if (navigator.onLine === false) ly = 'Điện thoại đang mất mạng.';
        loi.textContent = '⚠️ ' + (ly || 'Không đăng nhập được: ' + ((e && e.message) || e)) + (ma ? ` [${ma}]` : '');
        console.warn('Đăng nhập lỗi', email, e);
        loi.classList.remove('d-none');
    } finally { nut.disabled = false; nut.textContent = 'Đăng nhập'; }
}
function dmDangXuat() {
    if (!confirm('Đăng xuất tài khoản QC trên điện thoại này?')) return;
    firebase.auth().signOut();
}

function dmKhoiDong() {
    try {
        firebase.initializeApp(firebaseConfig);
        db = firebase.database();
        isConnected = true;
    } catch (e) {
        document.getElementById('dmDs').innerHTML = '<div class="dm-trong text-danger">❌ Không kết nối được Firebase: ' + escapeHtml(e.message) + '</div>';
        return;
    }
    firebase.auth().onAuthStateChanged(user => {
        if (user) {
            currentUser = user; isEditMode = true;
            document.getElementById('dmLogin').classList.add('d-none');
            document.getElementById('dmApp').classList.remove('d-none');
            document.getElementById('dmBtnThoat').classList.remove('d-none');
            document.getElementById('dmTk').textContent = typeof pqTenNgan === 'function' ? pqTenNgan(user.email) : user.email;
            // Bản chuẩn điều kiện ép: để cột "Chuẩn" trong nội dung kiểm HT-Z-QR-08 hiện đúng
            if (!dmChuanRef) {
                dmChuanRef = db.ref(DK_PATH_CHUAN);
                dmChuanRef.on('value', s => { dkChuan = s.val() || {}; dmVeLaiNoiDungMo(); }, e => console.warn('dkChuan', e));
            }
            pdKhoiDong();
            dmVe();
        } else {
            currentUser = null; isEditMode = false;
            if (dmChuanRef) { try { dmChuanRef.off(); } catch (e) {} dmChuanRef = null; }
            pdStop();
            dmMo.clear();
            dmHienDangNhap();
        }
    });
    // Mở lại app sau khi để nền lâu (điện thoại tạm dừng trang): nghe ngày làm việc mới + vẽ lại
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && currentUser) { try { pdNgheCaHienTai(); } catch (e) {} pdVeLai(); }
    });
}

// ===================== DANH SÁCH DẠNG THẺ =====================
function dmXuongCua(v) { return v.loai === 'H2' ? v.xuong : pdXuongMay(v.m); }
function dmKhoa(v) { return [v.loai, v.date, v.id || '', v.khoa || '', v.moldKey || '', v.m || ''].join('|'); }
function dmArg(v) {
    let x = v.loai === 'H2' ? { date: v.date, ca: v.ca, xuong: v.xuong, khoa: v.khoa, sl: v.sl }
        : v.loai === 'FAI' ? { date: v.date, id: v.id, ca: v.ca, m: v.m, mold: v.mold }
        : { date: v.date, ca: v.ca, m: v.m, mold: v.mold };
    return Object.assign({ loai: v.loai }, x);
}
function dmDatLoc(k, val) {
    dmXem[k] = val;
    try { localStorage.setItem('qc_dm_xem', JSON.stringify(dmXem)); } catch (e) {}
    dmVe();
}

function dmVe() {
    let khung = document.getElementById('dmDs');
    if (!khung || !currentUser) return;
    let tatCa = pdDsViec();
    let cho = tatCa.filter(pdChoDuyet);
    // Số việc chờ: trên đầu trang + biểu tượng app (Android / iPhone có hỗ trợ)
    let dem = document.getElementById('dmDem');
    dem.textContent = cho.length ? `Chờ: ${cho.length}` : '✔ Hết việc';
    dem.className = 'badge ' + (cho.length ? 'bg-light text-danger' : 'bg-success');
    document.title = (cho.length ? `(${cho.length}) ` : '') + 'QC Duyệt – Hải Tân';
    try { if (navigator.setAppBadge) cho.length ? navigator.setAppBadge(cho.length) : navigator.clearAppBadge(); } catch (e) {}

    // Nút lọc
    document.querySelectorAll('#dmLoc [data-loc]').forEach(b => {
        let on = b.dataset.loc === dmXem.loc;
        b.className = 'btn btn-sm ' + (on ? 'btn-warning' : 'btn-outline-secondary');
    });
    document.getElementById('dmXuong').value = dmXem.xuong;
    let theoXuong = (dmXem.loc === 'ALL' ? tatCa : cho).filter(v => dmXem.xuong === 'ALL' || dmXuongCua(v) === dmXem.xuong);
    let chip = [['ALL', 'Tất cả'], ['FAI', 'Hàng đầu tiên'], ['DK', 'Điều kiện ép'], ['H2', 'Kiểm 2h']].map(([k, t]) => {
        let n = k === 'ALL' ? theoXuong.length : theoXuong.filter(v => v.loai === k).length;
        let on = dmXem.loai === k;
        return `<button type="button" class="btn btn-sm rounded-pill ${on ? 'btn-dark' : 'btn-outline-dark'} py-0 px-2" onclick="dmDatLoc('loai','${k}')">${t} <b>${n}</b></button>`;
    }).join('');
    document.getElementById('dmLoai').innerHTML = chip;

    let canh = [];
    if (!pdNguoiDs().some(n => n.vaiTro === 'QC' || n.vaiTro === 'SX'))
        canh.push('⚠️ Chưa khai báo người phê duyệt. Admin vào phần mềm QC trên máy tính → "✍️ Phê duyệt" → "👑 Người duyệt &amp; cài đặt".');
    canh.push(`Áp dụng phê duyệt: <b>${pdXuongApDung().map(x => x === 'X1' ? 'Xưởng 1' : 'Xưởng 2').join(' + ')}</b>`);
    document.getElementById('dmCanhBao').innerHTML = `<div class="small text-muted px-3 pb-2">${canh.join('<br>')}</div>`;

    let ds = theoXuong.filter(v => dmXem.loai === 'ALL' || v.loai === dmXem.loai);
    ds.sort((a, b) => b.date.localeCompare(a.date) || (b.luc || 0) - (a.luc || 0));
    dmDsHien = ds;
    if (!ds.length) {
        khung.innerHTML = `<div class="dm-trong"><div style="font-size:40px;">✅</div>${dmXem.loc === 'CHO' ? 'Không có biểu nào chờ duyệt.' : 'Chưa có biểu nào.'}</div>`;
        return;
    }
    khung.innerHTML = ds.map((v, i) => dmThe(v, i)).join('');
    // Mở lại phần nội dung đang xem trước khi cập nhật
    ds.forEach((v, i) => { if (dmMo.has(dmKhoa(v))) dmNapNoiDung(i); });
}

function dmThe(v, i) {
    let L = PD_LOAI[v.loai], du = pdDuDuyet(v.duyet), tc = pdCoTuChoi(v.duyet);
    let xuong = dmXuongCua(v);
    let noi = v.m ? `${qcTenMay(v.m)} · ${xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2'}` : (xuong === 'X1' ? 'Xưởng 1' : 'Xưởng 2');
    let kq = v.loai === 'H2' && !v.kq ? '' : `<span class="badge ${v.kq === 'NG' ? 'bg-danger' : 'bg-success'}">${v.kq === 'NG' ? '❌ NG' : '✅ ' + escapeHtml(v.kq || 'OK')}</span>`;
    let soAnh = v.loai === 'FAI' ? ((v.rec && v.rec.qc && v.rec.qc.anh) || []).length : 0;
    let yKien = ['QC', 'SX'].map(vt => v.duyet && v.duyet[vt] && v.duyet[vt].yKien
        ? `<div class="small fst-italic text-muted px-3">${vt === 'QC' ? 'CQ QC' : 'CQ SX'}: ${escapeHtml(v.duyet[vt].yKien)}</div>` : '').join('');
    let mo = dmMo.has(dmKhoa(v));
    return `<div class="dm-card ${du ? 'du' : ''} ${tc ? 'tc' : ''}">
        <div class="dm-head">
            <div class="d-flex justify-content-between align-items-start gap-2">
                <div class="dm-ma">${L.ma} · ${L.ten}</div>${kq}
            </div>
            <div class="fw-bold">${dkNgayNgan(v.date)} · ${escapeHtml(v.ca || '')}${v.sl ? ` · ⏰ ${v.sl}` : ''} · ${noi}</div>
            ${v.mold ? `<div class="fw-bold text-warning">${escapeHtml(v.mold)}</div>` : ''}
            <div class="small text-muted">${escapeHtml(v.moTa || '')}</div>
            ${v.qc ? `<div class="small">👤 QC: ${escapeHtml(v.qc)} ${v.luc ? dkGio(v.luc) : ''}</div>` : ''}
            ${tc ? '<div class="small fw-bold text-danger">✖ Có người TỪ CHỐI</div>' : ''}
        </div>
        <div class="dm-ky">${pdKhoiChuKy(v.duyet, { nho: true, kiem: v.caCu ? undefined : { ten: v.qc, luc: v.luc } })}</div>
        ${yKien}
        <div class="dm-nut">
            <button type="button" class="btn btn-outline-primary" onclick="dmBatNoiDung(${i})">${mo ? '▲ Ẩn phiếu' : '📋 Xem phiếu'}${soAnh ? ` · 📷${soAnh}` : ''}</button>
            ${du ? '<span class="btn btn-success disabled">🟢 Đủ phê duyệt</span>'
                : v.caCu ? '' : `<button type="button" class="btn btn-3d-amber" onclick="dmKy(${i})">✍️ KÝ DUYỆT</button>`}
        </div>
        <div class="dm-nd ${mo ? '' : 'd-none'}" id="dmND_${i}"></div>
    </div>`;
}

function dmBatNoiDung(i) {
    let v = dmDsHien[i];
    if (!v) return;
    let k = dmKhoa(v);
    if (dmMo.has(k)) dmMo.delete(k); else dmMo.add(k);
    dmVe();
}
function dmNapNoiDung(i) {
    let v = dmDsHien[i], el = document.getElementById('dmND_' + i);
    if (!v || !el) return;
    if (v.loai === 'H2') { if (v.sl) pdNapNoiDungH2(v, 'dmND_' + i); else el.innerHTML = '<div class="small">Biểu ký theo cả ca (cách cũ) – xem trên máy tính.</div>'; }
    else {
        el.innerHTML = pdNoiDungKiem(v);
        // 19/12: chưa có dữ liệu MixControl -> nạp rồi vẽ lại để hiện tỷ lệ trộn phế
        if (v.loai === 'FAI' && typeof pdNapMix === 'function' && typeof faiMixData !== 'undefined' && !faiMixData)
            pdNapMix().then(() => { let e = document.getElementById('dmND_' + i); if (e && dmDsHien[i] === v) e.innerHTML = pdNoiDungKiem(v); });
    }
}
function dmVeLaiNoiDungMo() { dmDsHien.forEach((v, i) => { if (dmMo.has(dmKhoa(v))) dmNapNoiDung(i); }); }

// Ký: dùng nguyên hộp ký của phe-duyet.js (xem nội dung + tích "đã xem" + chọn tên + PIN + ý kiến)
function dmKy(i) {
    let v = dmDsHien[i];
    if (!v) return;
    pdMoDuyet(dmArg(v));
}

// ===================== KHỞI ĐỘNG =====================
document.addEventListener('DOMContentLoaded', () => {
    // Chiều cao thanh trên cùng -> thanh lọc dính ngay bên dưới
    let datCao = () => document.documentElement.style.setProperty('--dm-top-h', document.getElementById('dmTop').offsetHeight + 'px');
    datCao(); window.addEventListener('resize', datCao);
    if (typeof firebase === 'undefined') {
        document.getElementById('dmApp').classList.remove('d-none');
        document.getElementById('dmDs').innerHTML = '<div class="dm-trong text-danger">❌ Không tải được thư viện Firebase – kiểm tra mạng rồi mở lại.</div>';
        return;
    }
    dmKhoiDong();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw-duyet.js', { scope: './duyet.html' }).catch(e => console.warn('SW', e));
});
