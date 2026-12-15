/**
 * QC System - Tab 5: LỖI TRẢ VỀ (Công đoạn sau trả về & Khách hàng trả về)
 * Xưởng Ép Nhựa Hải Tân
 *
 * Dữ liệu Firebase: qc_return_store_v1/{ngày nhận YYYY-MM-DD}/{id} = { ...thông tin lỗi trả về }
 * Nguyên nhân & đối sách 4M dùng chung phiếu đối sách của Tab 3 (qc_tab3_actions_v1/{ngày}/RV_{id}_4m),
 * nên lỗi trả về cũng được nhận diện LẦN ĐẦU / LẶP LẠI cùng với lỗi Tab 1, Tab 2.
 */

const RV_PATH = 'qc_return_store_v1';
let traVeStore = {};                // ngày -> { id: bản ghi }
let rvListenerRef = null;
let rvListenerRange = '';
let rvModalInstance = null;
let rvEditing = null;               // { date, id } khi sửa
let rvLastList = [];
let rvAnhCho = [];                  // ảnh mới chọn trong phiếu, chưa tải: { id, loai, data (base64 nén) }
let rvAnhXoa = [];                  // id ảnh cũ bị bỏ khi sửa phiếu
const RV_LOAI_ANH = { HANG: '📦 Hàng lỗi', TEM: '🏷️ Tem lô', KHAC: '🖼️ Khác' };

const RV_NGUON = {
    CDS: { ten: 'Công đoạn sau', icon: '↩️', cls: 'bg-warning text-dark' },
    KH: { ten: 'Khách hàng', icon: '🚚', cls: 'bg-danger' }
};
const RV_BEN_TRA_CDS = ['Xưởng in', 'Phun sơn', 'Lắp ráp', 'Đóng gói', 'Kho', 'QC cuối (OQC)'];
const RV_XU_LY = ['Tuyển lại (chọn hàng đạt)', 'Sửa lại (gọt bavia / cắt gate…)', 'Hủy', 'Ép bù', 'Đổi hàng cho khách', 'Khác'];
const RV_TT_HANG = ['Chờ xử lý', 'Đang xử lý', 'Đã xử lý xong'];
const RV_KQ_KIEM_LAI = ['Đạt toàn bộ', 'Đạt một phần (còn sót lỗi)', 'Không đạt – trả lại sửa tiếp'];

// ===================== TIỆN ÍCH =====================
function rvDateAdd(iso, n) {
    let [y, m, d] = iso.split('-').map(Number);
    let t = new Date(y, m - 1, d + n);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
function rvNum(v) { let n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function rvMachineNum(m) { return parseInt(String(m || '').replace(/\D/g, '')) || 0; }
function rvWsLabel(m) { let n = rvMachineNum(m); return !n ? '' : (n <= 10 ? 'Xưởng 2' : 'Xưởng 1'); }
function rvKey(id) { return `RV_${id}`; }
function rvNguonInfo(n) { return RV_NGUON[n] || RV_NGUON.CDS; }

// Danh sách lỗi trả về của 1 ngày, theo định dạng chung của Tab 3 / bộ nhớ lỗi
function rvThuThapTheoNgay(date) {
    let day = traVeStore[date] || {};
    let actions = tab3ActionNotesStore[date] || {};
    let list = [];
    Object.keys(day).forEach(id => {
        let r = day[id];
        if (!r || typeof r !== 'object') return;
        let key = rvKey(id), mNum = rvMachineNum(r.may), nv = rvNguonInfo(r.nguon);
        let ben = r.benTra ? ` (${r.benTra})` : '';
        let moTa = [r.moTa, r.tenSP ? `SP: ${r.tenSP}` : '', r.maHang ? `Mã hàng: ${r.maHang}` : ''].filter(Boolean).join(' · ');
        list.push({
            date, source: 'TRAVE', nguon: r.nguon || 'CDS', key, rvId: id,
            machine: r.may || '—', ws: mNum ? (mNum <= 10 ? 'XUONG1' : 'XUONG2') : 'ALL',
            isDay: !String(r.ca || '').includes('Đêm'),
            shiftTime: `${r.ca || '—'}${r.ngaySX ? ' · SX ' + qcNgayNgan(r.ngaySX) : ''}`,
            inspector: r.nguoiNhap || '', moldId: r.moldId || r.maHang || '',
            category: `${nv.icon} ${nv.ten} trả về${ben}`, defectQty: rvNum(r.slTra),
            description: moTa || qcTenLoaiLoi(r.loaiLoi) || 'Lỗi trả về',
            savedAction: typeof actions[key] === 'string' ? actions[key] : '',
            doiSach: actions[`${key}_4m`] || null,
            order: qcThuTuThoiGian(date, r.ca, '12:00'),
            rec: r
        });
    });
    list.forEach(it => {
        it.loaiLoiTuDong = it.rec.loaiLoi || qcNhanDienLoaiLoi(it.rec.moTa, '', 'TRAVE');
        it.loaiLoi = (it.doiSach && it.doiSach.loaiLoi) ? it.doiSach.loaiLoi : it.loaiLoiTuDong;
    });
    return list;
}

// ===================== TẢI DỮ LIỆU =====================
function rvRange() {
    let f = document.getElementById('rvFromDate'), t = document.getElementById('rvToDate');
    let today = getTodayISO();
    if (f && !f.value) f.value = rvDateAdd(today, -29);
    if (t && !t.value) t.value = today;
    let from = f ? f.value : today, to = t ? t.value : today;
    if (from > to) [from, to] = [to, from];
    return { from, to };
}

// Tải lỗi trả về của các ngày (dùng cho Tab 3 và quét bộ nhớ)
function rvLoadDates(dates) {
    if (!isConnected || !db) return Promise.resolve();
    return Promise.all(dates.filter(d => !traVeStore[d]).map(d =>
        db.ref(`${RV_PATH}/${d}`).once('value').then(s => { traVeStore[d] = s.val() || {}; }).catch(() => { traVeStore[d] = {}; })
    ));
}

async function loadAndRenderTraVe() {
    if (!isEditMode) return;
    let { from, to } = rvRange();
    let dates = getDatesInRange(from, to);
    let tbody = document.getElementById('rvTbody');
    if (tbody && !tbody.children.length) tbody.innerHTML = `<tr><td colspan="14" class="text-center text-info py-4 fw-bold">⌛ Đang tải dữ liệu lỗi trả về...</td></tr>`;
    if (isConnected && db) {
        let rangeKey = `${from}|${to}`;
        if (rvListenerRange !== rangeKey) {
            if (rvListenerRef) rvListenerRef.off();
            rvListenerRange = rangeKey;
            rvListenerRef = db.ref(RV_PATH).orderByKey().startAt(from).endAt(to);
            rvListenerRef.on('value', snap => {
                let val = snap.val() || {};
                dates.forEach(d => { traVeStore[d] = val[d] || {}; });
                renderTraVe();
                if (typeof debouncedRenderTab3 === 'function') debouncedRenderTab3();
            }, err => { console.warn('Không đọc được lỗi trả về:', err); rvToast('⚠️ Không đọc được dữ liệu lỗi trả về (kiểm tra Firebase Rules nhánh ' + RV_PATH + ')', true); });
        }
        await Promise.all([
            ...dates.filter(d => !tab3ActionNotesStore[d]).map(d => db.ref(`qc_tab3_actions_v1/${d}`).once('value').then(s => tab3ActionNotesStore[d] = s.val() || {})),
            qcEnsureDefectMemory()
        ]);
    }
    renderTraVe();
}

function rvStop() {
    if (rvListenerRef) { try { rvListenerRef.off(); } catch (e) { } }
    rvListenerRef = null; rvListenerRange = ''; traVeStore = {}; rvLastList = [];
    let tb = document.getElementById('rvTbody'); if (tb) tb.innerHTML = '';
}

// ===================== HIỂN THỊ =====================
function renderTraVe() {
    if (!isEditMode) return;
    let tbody = document.getElementById('rvTbody');
    if (!tbody) return;
    let { from, to } = rvRange();
    let dates = getDatesInRange(from, to);
    let fNguon = document.getElementById('rvFilterNguon')?.value || 'ALL';
    let fTT = document.getElementById('rvFilterTT')?.value || 'ALL';
    let q = (document.getElementById('rvSearch')?.value || '').trim().toLowerCase();

    let all = [];
    dates.forEach(d => all.push(...rvThuThapTheoNgay(d)));
    let pool = (typeof qcPoolHienTai === 'function') ? qcPoolHienTai() : {};
    all.forEach(it => { pool[qcMemoryId(it.date, it.key)] = qcTaoBanGhiBoNho(it); });

    let list = all.filter(it => {
        if (fNguon !== 'ALL' && it.nguon !== fNguon) return false;
        let ds = it.doiSach;
        if (fTT === 'CHUA' && ds && qcDu4M(ds)) return false;
        if (fTT === 'DANG' && !(ds && qcDu4M(ds) && ds.trangThai !== 'Đã xác nhận hiệu quả')) return false;
        if (fTT === 'XONG' && !(ds && ds.trangThai === 'Đã xác nhận hiệu quả')) return false;
        if (q) {
            let r = it.rec, hay = [r.maHang, r.tenSP, r.moldId, r.may, r.order, r.benTra, r.moTa, r.nguoiBao].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    }).sort((a, b) => (b.date + (b.rec.t || 0)).localeCompare(a.date + (a.rec.t || 0)));
    rvLastList = list;

    // KPI
    let sumTra = list.reduce((s, it) => s + it.defectQty, 0);
    let nCDS = list.filter(it => it.nguon === 'CDS'), nKH = list.filter(it => it.nguon === 'KH');
    let chuaDS = list.filter(it => !(it.doiSach && qcDu4M(it.doiSach))).length;
    let lapLai = list.filter(it => qcPhanTichLapLai(it, pool).lapLai).length;
    let set = (id, v) => { let el = document.getElementById(id); if (el) el.textContent = v; };
    set('rvKpiTotal', list.length);
    set('rvKpiQty', sumTra.toLocaleString('vi-VN'));
    set('rvKpiSplit', `${nCDS.length} / ${nKH.length}`);
    set('rvKpiSplitQty', `${nCDS.reduce((s, it) => s + it.defectQty, 0).toLocaleString('vi-VN')} / ${nKH.reduce((s, it) => s + it.defectQty, 0).toLocaleString('vi-VN')} sp`);
    set('rvKpiNo4M', chuaDS);
    set('rvKpiRepeat', lapLai);

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="14" class="text-center py-4 text-success fw-bold">🎉 Không có lỗi trả về nào từ ${qcNgayNgan(from)} đến ${qcNgayNgan(to)}${fNguon !== 'ALL' || fTT !== 'ALL' || q ? ' (theo bộ lọc đang chọn)' : ''}.</td></tr>`;
        return;
    }
    tbody.innerHTML = list.map((it, idx) => {
        let r = it.rec, nv = rvNguonInfo(it.nguon);
        let pt = qcPhanTichLapLai(it, pool);
        let tyLe = rvNum(r.slLo) > 0 ? ` <span class="small opacity-75">(${(rvNum(r.slTra) / rvNum(r.slLo) * 100).toFixed(1)}%)</span>` : '';
        let ttHang = r.ttHang || 'Chờ xử lý';
        let ttCls = ttHang === 'Đã xử lý xong' ? 'bg-success' : ttHang === 'Đang xử lý' ? 'bg-primary' : 'bg-secondary';
        let klCls = r.ketQuaKiemLai === 'Đạt toàn bộ' ? 'bg-success' : r.ketQuaKiemLai === 'Không đạt – trả lại sửa tiếp' ? 'bg-danger' : r.ketQuaKiemLai ? 'bg-warning text-dark' : 'bg-secondary';
        let klHtml = r.ketQuaKiemLai
            ? `<div class="mt-1"><span class="badge ${klCls}">🔎 ${escapeHtml(r.ketQuaKiemLai)}</span><div class="opacity-75">${r.nguoiKiemLai ? escapeHtml(r.nguoiKiemLai) + ' · ' : ''}${r.ngayKiemLai ? escapeHtml(qcNgayNgan(r.ngayKiemLai)) : ''}${r.slKiemLai ? ' · SL ' + rvNum(r.slKiemLai) : ''}</div>${r.ghiChuKiemLai ? `<div class="opacity-75">${escapeHtml(r.ghiChuKiemLai)}</div>` : ''}</div>`
            : `<div class="mt-1"><span class="badge bg-secondary">🔎 Chưa kiểm tra lại</span></div>`;
        let imgHtml = rvHtmlAnhDong(it, idx);
        return `<tr class="${pt.lapLai ? 'qc-row-lap-lai' : ''}">
            <td class="fw-bold sticky-col">${idx + 1}</td>
            <td class="fw-bold text-info small">${escapeHtml(qcNgayNgan(it.date))}<div class="small opacity-75">${escapeHtml(r.nguoiBao || '')}</div></td>
            <td><span class="badge ${nv.cls} fw-bold">${nv.icon} ${nv.ten}</span><div class="small fw-semibold mt-1">${escapeHtml(r.benTra || '')}</div></td>
            <td class="text-start small"><div class="fw-bold">${escapeHtml(r.maHang || '—')}</div><div>${escapeHtml(r.tenSP || '')}</div>${r.order ? `<div class="opacity-75">📄 ${escapeHtml(r.order)}</div>` : ''}</td>
            <td class="fw-bold text-warning small">${escapeHtml(r.moldId || '—')}</td>
            <td class="small"><b class="text-info">${escapeHtml(qcTenMay(r.may) || '—')}</b>${rvWsLabel(r.may) ? `<div class="opacity-75">${rvWsLabel(r.may)}</div>` : ''}<div>${escapeHtml(r.ca || '')}</div>${r.ngaySX ? `<div class="opacity-75">SX ${escapeHtml(qcNgayNgan(r.ngaySX))}</div>` : ''}</td>
            <td class="fw-bold">${r.slLo ? rvNum(r.slLo).toLocaleString('vi-VN') : '—'}</td>
            <td class="fw-bold text-danger fs-6">${rvNum(r.slTra).toLocaleString('vi-VN')}${tyLe}</td>
            <td class="text-start small"><div class="fw-bold text-danger">${escapeHtml(qcTenLoaiLoi(it.loaiLoi))}</div><div>${escapeHtml(r.moTa || '')}</div><div class="mt-1">${imgHtml}</div></td>
            <td class="text-start small"><div>${escapeHtml(r.xuLy || '—')}</div>${r.slDat || r.slHuy ? `<div class="opacity-75">Đạt ${rvNum(r.slDat)} · Hủy ${rvNum(r.slHuy)}</div>` : ''}<span class="badge ${ttCls} mt-1">${escapeHtml(ttHang)}</span>${klHtml}</td>
            <td class="qc-lap-cell">${qcHtmlLapLai(it, pt)}</td>
            <td class="qc-4m-cell">${rvHtmlDoiSach(it, pt, idx)}</td>
            <td><div class="d-flex flex-column gap-1">
                <button type="button" class="btn btn-xs btn-outline-info py-0 px-2" style="font-size:11px;" onclick="rvMoForm(${idx})">✏️ Sửa</button>
                <button type="button" class="btn btn-xs btn-outline-danger py-0 px-2" style="font-size:11px;" onclick="rvXoa(${idx})">🗑️ Xóa</button>
            </div></td>
        </tr>`;
    }).join('');
}

// Ô đối sách: dùng lại hiển thị của Tab 3 nhưng nút mở phiếu theo danh sách Tab 5
function rvHtmlDoiSach(it, pt, idx) {
    return qcHtmlDoiSach(it, pt, idx).replace(/qcMoPhieuDoiSach\(\d+\)/g, `rvMoDoiSach(${idx})`);
}

function rvMoDoiSach(idx) {
    let it = rvLastList[idx];
    if (!it) return;
    qcMoPhieuDoiSachItem(it);
}

// ===================== ẢNH (lưu trên Google Drive, Firebase chỉ giữ link) =====================
function rvDsAnh(r) {
    return Object.entries((r && r.anh) || {}).filter(([, a]) => a && typeof a === 'object').sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
}

function rvHtmlAnhDong(it, idx) {
    let r = it.rec, ds = rvDsAnh(r);
    let title = `Trả về: ${r.maHang || ''} ${r.tenSP || ''} - ${qcTenMayDu(it.machine)}`;
    // Ảnh cũ (trước khi có nhiều ảnh) lưu ở phiếu Tab 3
    let act = tab3ActionNotesStore[it.date] || {};
    let thumbs = ds.map(([aid, a]) => {
        let src = a.url ? getGoogleDriveThumbnailUrl(a.url) : (rvAnhTam[aid] || '');
        let ttl = `${title} – ${RV_LOAI_ANH[a.loai] || ''}`;
        if (!src) return `<span class="rv-thumb rv-thumb-wait" title="Đang chờ Google Drive trả link">⏳</span>`;
        return `<img src="${escapeHtml(src)}" class="rv-thumb" loading="lazy" title="${escapeHtml(ttl)}" onclick="previewDefectImage('${escapeHtml(a.url || src)}', '${escapeHtml(ttl)}')" onerror="this.classList.add('rv-thumb-err')">`;
    }).join('');
    if (!ds.length && (act[`${it.key}_drive_url`] || act[`${it.key}_img`])) {
        let v = act[`${it.key}_drive_url`] || act[`${it.key}_img`];
        thumbs = `<img src="${escapeHtml(getGoogleDriveThumbnailUrl(v) || v)}" class="rv-thumb" onclick="previewDefectImage('${escapeHtml(v)}', '${escapeHtml(title)}')">`;
    }
    return `<div class="rv-thumbs">${thumbs}<label class="rv-thumb rv-thumb-add" title="Thêm ảnh">＋<input type="file" accept="image/*" multiple style="display:none;" onchange="rvThemAnhNhanh(this, ${idx})"></label></div>`;
}

let rvAnhTam = {};   // id ảnh -> base64 xem tạm trong phiên khi Drive chưa trả link

// Tải 1 ảnh lên Google Drive qua webhook Apps Script, trả về link (hoặc '' nếu không nhận được)
async function rvTaiAnhLenDrive(data, fileName, rec) {
    if (!ZALO_WEBHOOK_URL || ZALO_WEBHOOK_URL.includes('URL_GOOGLE_APPS_SCRIPT')) return '';
    try {
        let res = await fetch(ZALO_WEBHOOK_URL, {
            method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: 'upload_to_drive', folderId: GOOGLE_DRIVE_FOLDER_ID, fileName,
                fileData: data.split(',')[1] || data, mimeType: 'image/jpeg', sendToZalo: false,
                date: rec.date, machine: rec.may || '', moldId: rec.moldId || rec.maHang || ''
            })
        });
        let j = await res.json();
        return (j && j.fileUrl) || '';
    } catch (e) { console.warn('Tải ảnh lên Drive lỗi:', e); return ''; }
}

// Lưu danh sách ảnh chờ của 1 bản ghi: ghi mục ảnh lên Firebase, rồi tải ảnh lên Drive và cập nhật link
async function rvLuuAnh(ngay, id, rec, dsAnh) {
    if (!dsAnh.length) return;
    let key = rvKey(id), n = 0, loi = 0;
    for (let a of dsAnh) {
        n++;
        rvToast(`⏳ Đang tải ảnh ${n}/${dsAnh.length} lên Google Drive…`);
        let fileName = `QC_TRAVE_${rec.may || 'MAY'}_${(rec.maHang || 'HANG').replace(/[^\w-]/g, '')}_${ngay}_${id}_${a.loai}_${n}.jpg`;
        let base = `${RV_PATH}/${ngay}/${id}/anh/${a.id}`;
        rvAnhTam[a.id] = a.data;
        await db.ref(base).set({ loai: a.loai, ten: fileName, t: Date.now() + n });
        let url = await rvTaiAnhLenDrive(a.data, fileName, { ...rec, date: ngay });
        if (url) {
            await db.ref(`${base}/url`).set(url);
            // Ảnh đầu tiên cũng hiện ở Tab 3
            let act = tab3ActionNotesStore[ngay] || (tab3ActionNotesStore[ngay] = {});
            if (!act[`${key}_drive_url`]) { act[`${key}_drive_url`] = url; await db.ref(`qc_tab3_actions_v1/${ngay}/${key}_drive_url`).set(url); }
        } else loi++;
    }
    rvToast(loi ? `⚠️ ${loi}/${dsAnh.length} ảnh chưa nhận được link Drive (xem tạm được trong phiên này).` : `✅ Đã lưu ${dsAnh.length} ảnh lên Google Drive.`, !!loi);
}

async function rvNenAnh(files, loai) {
    let out = [];
    for (let f of Array.from(files || [])) {
        try { out.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), loai, data: await compressImage(f) }); }
        catch (e) { alert('⚠️ Không đọc được ảnh: ' + e.message); }
    }
    return out;
}

async function rvThemAnhNhanh(inputEl, idx) {
    if (!checkAuthOrAlert()) return;
    let it = rvLastList[idx]; if (!it) return;
    let ds = await rvNenAnh(inputEl.files, 'KHAC');
    inputEl.value = '';
    await rvLuuAnh(it.date, it.rvId, it.rec, ds);
}

// Trong phiếu nhập
async function rvChonAnh(inputEl, loai) {
    let ds = await rvNenAnh(inputEl.files, loai);
    inputEl.value = '';
    rvAnhCho.push(...ds);
    rvVeAnhForm();
}
function rvBoAnhCho(aid) { rvAnhCho = rvAnhCho.filter(a => a.id !== aid); rvVeAnhForm(); }
function rvBoAnhCu(aid) { rvAnhXoa.push(aid); rvVeAnhForm(); }

function rvVeAnhForm() {
    let box = document.getElementById('rvAnhBox'); if (!box) return;
    let cu = [];
    if (rvEditing) {
        let r = (traVeStore[rvEditing.date] || {})[rvEditing.id] || {};
        cu = rvDsAnh(r).filter(([aid]) => !rvAnhXoa.includes(aid));
    }
    let html = cu.map(([aid, a]) => {
        let src = a.url ? getGoogleDriveThumbnailUrl(a.url) : (rvAnhTam[aid] || '');
        return `<div class="rv-anh-item">${src ? `<img src="${escapeHtml(src)}">` : '<span>⏳</span>'}<div class="rv-anh-cap">${RV_LOAI_ANH[a.loai] || ''}</div><button type="button" class="rv-anh-x" onclick="rvBoAnhCu('${aid}')" title="Bỏ ảnh">✕</button></div>`;
    }).join('') + rvAnhCho.map(a => `<div class="rv-anh-item rv-anh-moi"><img src="${a.data}"><div class="rv-anh-cap">${RV_LOAI_ANH[a.loai]} · mới</div><button type="button" class="rv-anh-x" onclick="rvBoAnhCho('${a.id}')" title="Bỏ ảnh">✕</button></div>`).join('');
    box.innerHTML = html || '<div class="small text-muted">Chưa có ảnh. Nên chụp ảnh hàng lỗi và ảnh tem lô hàng.</div>';
}

// ===================== FORM NHẬP / SỬA =====================
function rvTaoModal() {
    if (document.getElementById('rvModal')) return;
    let loaiOpts = QC_LOAI_LOI_CHUAN.filter(l => !['KHUON_MAY', 'KQ_SP_NG'].includes(l.ma)).map(l => `<option value="${l.ma}">${escapeHtml(l.ten)}</option>`).join('');
    let mayOpts = qcDsMay('ALL').map(n => `<option value="M${n}">${qcTenMay(n)} – Xưởng ${qcSoXuong(n)}</option>`).join('');
    let div = document.createElement('div');
    div.innerHTML = `
    <div class="modal fade" id="rvModal" tabindex="-1" aria-hidden="true" data-bs-backdrop="static">
      <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
        <div class="modal-content rounded-4">
          <div class="modal-header py-2" style="background: linear-gradient(90deg, #b45309, #be123c);">
            <h6 class="modal-title fw-bold m-0 text-white" id="rvModalTitle">📦 NHẬP LỖI TRẢ VỀ</h6>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body p-3 rv-form">
            <div class="rv-sec">1. NGUỒN TRẢ VỀ</div>
            <div class="row g-2 mb-2">
              <div class="col-md-5">
                <div class="btn-group w-100" role="group">
                  <input type="radio" class="btn-check" name="rvNguon" id="rvNguonCDS" value="CDS" checked onchange="rvDoiNguon()">
                  <label class="btn btn-outline-warning fw-bold" for="rvNguonCDS">↩️ Công đoạn sau</label>
                  <input type="radio" class="btn-check" name="rvNguon" id="rvNguonKH" value="KH" onchange="rvDoiNguon()">
                  <label class="btn btn-outline-danger fw-bold" for="rvNguonKH">🚚 Khách hàng</label>
                </div>
              </div>
              <div class="col-md-4"><label class="small fw-bold" id="rvBenTraLbl" for="rvBenTra">Bộ phận trả về</label>
                <input class="form-control form-control-sm" id="rvBenTra" list="rvBenTraList" maxlength="80"><datalist id="rvBenTraList"></datalist></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvNgayNhan">Ngày nhận hàng trả <span class="text-danger">*</span></label>
                <input type="date" class="form-control form-control-sm" id="rvNgayNhan"></div>
              <div class="col-md-5"><label class="small fw-bold" for="rvNguoiBao">Người báo / liên hệ</label>
                <input class="form-control form-control-sm" id="rvNguoiBao" maxlength="80" placeholder="VD: Hải Tân-Dung"></div>
            </div>
            <div class="rv-sec">2. SẢN PHẨM & TRUY XUẤT (theo tem lô hàng)</div>
            <div class="row g-2 mb-2">
              <div class="col-md-4"><label class="small fw-bold" for="rvMaHang">Mã hàng <span class="text-danger">*</span></label>
                <input class="form-control form-control-sm" id="rvMaHang" maxlength="60" placeholder="VD: JZ004526-11038"></div>
              <div class="col-md-4"><label class="small fw-bold" for="rvTenSP">Tên sản phẩm / vế</label>
                <input class="form-control form-control-sm" id="rvTenSP" maxlength="80" placeholder="VD: Chân trái"></div>
              <div class="col-md-4"><label class="small fw-bold" for="rvOrder">Order / Lot No.</label>
                <input class="form-control form-control-sm" id="rvOrder" maxlength="60" placeholder="VD: DH-M14-3750"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvMay">Máy ép</label>
                <select class="form-select form-select-sm" id="rvMay" onchange="rvGoiYKhuon()"><option value="">— chọn —</option>${mayOpts}</select></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvCa">Ca sản xuất</label>
                <select class="form-select form-select-sm" id="rvCa" onchange="rvGoiYKhuon()"><option value="">—</option><option>Ca Ngày</option><option>Ca Đêm</option></select></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvNgaySX">Ngày sản xuất</label>
                <input type="date" class="form-control form-control-sm" id="rvNgaySX" onchange="rvGoiYKhuon()"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvMoldId">Mã khuôn</label>
                <input class="form-control form-control-sm" id="rvMoldId" list="moldOptionsList" maxlength="60" oninput="this.dataset.tay='1'">
                <div class="small text-muted" id="rvMoldHint"></div></div>
            </div>
            <div class="rv-sec">3. LỖI</div>
            <div class="row g-2 mb-2">
              <div class="col-md-3"><label class="small fw-bold" for="rvSlLo">SL lô hàng</label>
                <input type="number" min="0" class="form-control form-control-sm" id="rvSlLo" oninput="rvTyLe()" placeholder="VD: 950"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvSlTra">SL trả về (lỗi) <span class="text-danger">*</span></label>
                <input type="number" min="0" class="form-control form-control-sm" id="rvSlTra" oninput="rvTyLe()" placeholder="VD: 410"></div>
              <div class="col-md-6"><label class="small fw-bold" for="rvLoaiLoi">Loại lỗi <span class="text-danger">*</span></label>
                <select class="form-select form-select-sm fw-bold" id="rvLoaiLoi"><option value="">— chọn loại lỗi —</option>${loaiOpts}</select></div>
              <div class="col-12"><label class="small fw-bold" for="rvMoTa">Mô tả lỗi</label>
                <textarea class="form-control form-control-sm" id="rvMoTa" rows="2" maxlength="500" placeholder="VD: Bavia cao ở mép chân, sờ thấy sắc tay"></textarea>
                <div class="small fw-bold mt-1" id="rvTyLeTxt"></div></div>
            </div>
            <div class="rv-sec">4. XỬ LÝ HÀNG TRẢ VỀ (tạm thời)</div>
            <div class="row g-2 mb-2">
              <div class="col-md-5"><label class="small fw-bold" for="rvXuLy">Phương án xử lý</label>
                <select class="form-select form-select-sm" id="rvXuLy"><option value="">— chọn —</option>${RV_XU_LY.map(x => `<option>${x}</option>`).join('')}</select></div>
              <div class="col-md-2"><label class="small fw-bold" for="rvSlDat">SL đạt sau XL</label>
                <input type="number" min="0" class="form-control form-control-sm" id="rvSlDat"></div>
              <div class="col-md-2"><label class="small fw-bold" for="rvSlHuy">SL hủy</label>
                <input type="number" min="0" class="form-control form-control-sm" id="rvSlHuy"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvTtHang">Trạng thái hàng</label>
                <select class="form-select form-select-sm" id="rvTtHang">${RV_TT_HANG.map(x => `<option>${x}</option>`).join('')}</select></div>
              <div class="col-12"><input class="form-control form-control-sm" id="rvXuLyNote" maxlength="300" placeholder="Ghi chú xử lý (ai làm, khi nào giao lại…)"></div>
            </div>
            <div class="rv-sec">5. KẾT QUẢ HÀNG SỬA &amp; KIỂM TRA LẠI (điền sau khi hàng đã được sửa / tuyển xong và QC kiểm tra lại)</div>
            <div class="row g-2 mb-2">
              <div class="col-md-3"><label class="small fw-bold" for="rvNguoiKiemLai">Người kiểm tra lại</label>
                <input class="form-control form-control-sm" id="rvNguoiKiemLai" maxlength="60" placeholder="Tên QC tái kiểm"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvNgayKiemLai">Ngày kiểm tra lại</label>
                <input type="date" class="form-control form-control-sm" id="rvNgayKiemLai"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvSlKiemLai">SL đã kiểm tra lại</label>
                <input type="number" min="0" class="form-control form-control-sm" id="rvSlKiemLai"></div>
              <div class="col-md-3"><label class="small fw-bold" for="rvKetQuaKiemLai">Kết quả kiểm tra lại</label>
                <select class="form-select form-select-sm fw-bold" id="rvKetQuaKiemLai"><option value="">— chưa kiểm tra lại —</option>${RV_KQ_KIEM_LAI.map(x => `<option>${x}</option>`).join('')}</select></div>
              <div class="col-12"><input class="form-control form-control-sm" id="rvGhiChuKiemLai" maxlength="300" placeholder="Ghi chú kiểm tra lại (lỗi còn sót, hướng xử lý tiếp…)"></div>
            </div>
            <div class="rv-sec">6. HÌNH ẢNH (lưu trên Google Drive)</div>
            <div class="d-flex flex-wrap gap-2 mb-2">
              <label class="btn btn-sm btn-outline-info fw-bold m-0">📦 Chụp ảnh hàng lỗi<input type="file" accept="image/*" capture="environment" multiple style="display:none;" onchange="rvChonAnh(this, 'HANG')"></label>
              <label class="btn btn-sm btn-outline-info fw-bold m-0">🏷️ Chụp ảnh tem lô<input type="file" accept="image/*" capture="environment" style="display:none;" onchange="rvChonAnh(this, 'TEM')"></label>
              <label class="btn btn-sm btn-outline-secondary fw-bold m-0">🖼️ Chọn ảnh có sẵn<input type="file" accept="image/*" multiple style="display:none;" onchange="rvChonAnh(this, 'KHAC')"></label>
            </div>
            <div id="rvAnhBox" class="rv-anh-box mb-2"></div>
            <div class="rv-note">🛠️ <b>Nguyên nhân & đối sách 4M</b> lập sau khi lưu: bấm <b>“💾 Lưu & lập đối sách 4M”</b>, hoặc bấm nút đối sách trong danh sách. Phần mềm tự báo nếu lỗi này đã từng xảy ra trên cùng khuôn.</div>
          </div>
          <div class="modal-footer py-2">
            <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Đóng</button>
            <button type="button" class="btn btn-sm btn-3d-primary px-3" onclick="rvLuu(false)">💾 Lưu</button>
            <button type="button" class="btn btn-sm btn-3d-emerald px-3" onclick="rvLuu(true)">💾 Lưu & lập đối sách 4M</button>
          </div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(div.firstElementChild);
}

function rvNguonDangChon() { return document.getElementById('rvNguonKH')?.checked ? 'KH' : 'CDS'; }

function rvDoiNguon() {
    let kh = rvNguonDangChon() === 'KH';
    document.getElementById('rvBenTraLbl').textContent = kh ? 'Tên khách hàng' : 'Bộ phận trả về';
    document.getElementById('rvBenTra').placeholder = kh ? 'VD: tên khách hàng' : 'VD: Xưởng in';
    let opts = kh ? Array.from(new Set(Object.values(traVeStore).flatMap(d => Object.values(d || {})).filter(r => r && r.nguon === 'KH' && r.benTra).map(r => r.benTra))) : RV_BEN_TRA_CDS;
    document.getElementById('rvBenTraList').innerHTML = opts.map(o => `<option value="${escapeHtml(o)}">`).join('');
}

function rvGoiYKhuon() {
    let may = document.getElementById('rvMay').value, ca = document.getElementById('rvCa').value, ngay = document.getElementById('rvNgaySX').value;
    let el = document.getElementById('rvMoldId'), hint = document.getElementById('rvMoldHint');
    hint.textContent = '';
    if (!may || !ca || !ngay || typeof qcResolveMold !== 'function') return;
    let src = qcResolveMold(ngay, rvMachineNum(may), ca, '');
    if (src && src.mold) {
        if (!el.value || !el.dataset.tay) { el.value = src.mold; el.dataset.tay = ''; }
        hint.textContent = `Theo PM ép nhựa: ${src.mold}${src.inherited ? ' (kế thừa ' + qcNgayNgan(src.fromDate) + ')' : ''}`;
    } else hint.textContent = 'Chưa có dữ liệu khuôn từ PM ép nhựa – nhập tay.';
}

function rvTyLe() {
    let lo = rvNum(document.getElementById('rvSlLo').value), tra = rvNum(document.getElementById('rvSlTra').value);
    let el = document.getElementById('rvTyLeTxt');
    if (lo > 0 && tra > 0) {
        let p = tra / lo * 100;
        el.innerHTML = `Tỷ lệ trả về: <span class="${p >= 20 ? 'text-danger' : 'text-warning'}">${p.toFixed(1)}%</span>${tra > lo ? ' <span class="text-danger">– SL trả lớn hơn SL lô?</span>' : ''}`;
    } else el.textContent = '';
}

function rvMoForm(idx) {
    if (!checkAuthOrAlert()) return;
    rvTaoModal();
    let it = (idx !== undefined && idx !== null) ? rvLastList[idx] : null;
    let r = it ? it.rec : {};
    rvEditing = it ? { date: it.date, id: it.rvId } : null;
    document.getElementById('rvModalTitle').textContent = it ? '✏️ SỬA LỖI TRẢ VỀ' : '📦 NHẬP LỖI TRẢ VỀ';
    document.getElementById(r.nguon === 'KH' ? 'rvNguonKH' : 'rvNguonCDS').checked = true;
    let setv = (id, v) => { let el = document.getElementById(id); if (el) el.value = v ?? ''; };
    setv('rvNgayNhan', it ? it.date : getTodayISO());
    setv('rvBenTra', r.benTra); setv('rvNguoiBao', r.nguoiBao);
    setv('rvMaHang', r.maHang); setv('rvTenSP', r.tenSP); setv('rvOrder', r.order);
    setv('rvMay', r.may); setv('rvCa', r.ca); setv('rvNgaySX', r.ngaySX); setv('rvMoldId', r.moldId);
    document.getElementById('rvMoldId').dataset.tay = r.moldId ? '1' : '';
    document.getElementById('rvMoldHint').textContent = '';
    setv('rvSlLo', r.slLo); setv('rvSlTra', r.slTra); setv('rvLoaiLoi', r.loaiLoi); setv('rvMoTa', r.moTa);
    setv('rvXuLy', r.xuLy); setv('rvSlDat', r.slDat); setv('rvSlHuy', r.slHuy); setv('rvTtHang', r.ttHang || 'Chờ xử lý'); setv('rvXuLyNote', r.xuLyNote);
    setv('rvNguoiKiemLai', r.nguoiKiemLai); setv('rvNgayKiemLai', r.ngayKiemLai); setv('rvSlKiemLai', r.slKiemLai); setv('rvKetQuaKiemLai', r.ketQuaKiemLai); setv('rvGhiChuKiemLai', r.ghiChuKiemLai);
    rvAnhCho = []; rvAnhXoa = [];
    rvDoiNguon(); rvTyLe(); rvVeAnhForm();
    if (!rvModalInstance) rvModalInstance = new bootstrap.Modal(document.getElementById('rvModal'));
    rvModalInstance.show();
}

async function rvLuu(moDoiSach) {
    if (!checkAuthOrAlert()) return;
    let g = id => (document.getElementById(id)?.value || '').trim();
    let ngay = g('rvNgayNhan');
    let rec = {
        nguon: rvNguonDangChon(), benTra: g('rvBenTra'), nguoiBao: g('rvNguoiBao'),
        maHang: g('rvMaHang'), tenSP: g('rvTenSP'), order: g('rvOrder'),
        may: g('rvMay'), ca: g('rvCa'), ngaySX: g('rvNgaySX'), moldId: g('rvMoldId'),
        slLo: g('rvSlLo') ? rvNum(g('rvSlLo')) : '', slTra: rvNum(g('rvSlTra')),
        loaiLoi: g('rvLoaiLoi'), moTa: g('rvMoTa'),
        xuLy: g('rvXuLy'), slDat: g('rvSlDat') ? rvNum(g('rvSlDat')) : '', slHuy: g('rvSlHuy') ? rvNum(g('rvSlHuy')) : '',
        ttHang: g('rvTtHang'), xuLyNote: g('rvXuLyNote'),
        nguoiKiemLai: g('rvNguoiKiemLai'), ngayKiemLai: g('rvNgayKiemLai'),
        slKiemLai: g('rvSlKiemLai') ? rvNum(g('rvSlKiemLai')) : '', ketQuaKiemLai: g('rvKetQuaKiemLai'), ghiChuKiemLai: g('rvGhiChuKiemLai'),
        capNhatLuc: new Date().toLocaleString('vi-VN'), capNhatBoi: (currentUser && currentUser.email) || ''
    };
    let thieu = [];
    if (!ngay) thieu.push('Ngày nhận');
    if (!rec.maHang) thieu.push('Mã hàng');
    if (!(rec.slTra > 0)) thieu.push('SL trả về');
    if (!rec.loaiLoi) thieu.push('Loại lỗi');
    if (thieu.length) { alert('⚠️ Còn thiếu: ' + thieu.join(', ')); return; }
    if (!isConnected || !db) { alert('⚠️ Chưa kết nối Firebase!'); return; }

    let isNew = !rvEditing;
    let id = rvEditing ? rvEditing.id : (Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    let cu = rvEditing ? ((traVeStore[rvEditing.date] || {})[rvEditing.id] || {}) : {};
    rec.t = cu.t || Date.now();
    rec.nguoiNhap = cu.nguoiNhap || ((currentUser && currentUser.email) || '').split('@')[0];
    let anhGiu = {};
    rvDsAnh(cu).forEach(([aid, a]) => { if (!rvAnhXoa.includes(aid)) anhGiu[aid] = a; });
    if (Object.keys(anhGiu).length) rec.anh = anhGiu;
    let anhMoi = rvAnhCho.slice();
    Object.keys(rec).forEach(k => { if (rec[k] === '') delete rec[k]; });

    try {
        let updates = {};
        if (rvEditing && rvEditing.date !== ngay) {
            // Đổi ngày nhận: chuyển bản ghi + đối sách sang ngày mới
            updates[`${RV_PATH}/${rvEditing.date}/${id}`] = null;
            let act = tab3ActionNotesStore[rvEditing.date] || {};
            let key = rvKey(id);
            Object.keys(act).filter(k => k === key || k.startsWith(key + '_')).forEach(k => {
                updates[`qc_tab3_actions_v1/${ngay}/${k}`] = act[k];
                updates[`qc_tab3_actions_v1/${rvEditing.date}/${k}`] = null;
            });
        }
        updates[`${RV_PATH}/${ngay}/${id}`] = rec;
        await db.ref().update(updates);
        if (rvEditing && rvEditing.date !== ngay && traVeStore[rvEditing.date]) delete traVeStore[rvEditing.date][id];
        if (!traVeStore[ngay]) traVeStore[ngay] = {};
        traVeStore[ngay][id] = rec;
        if (!tab3ActionNotesStore[ngay] && db) tab3ActionNotesStore[ngay] = (await db.ref(`qc_tab3_actions_v1/${ngay}`).once('value')).val() || {};
    } catch (err) {
        alert('⚠️ Lỗi lưu: ' + err.message + '\n(Nếu báo PERMISSION_DENIED: cần mở quyền ghi nhánh "' + RV_PATH + '" trong Firebase Rules)');
        return;
    }
    if (rvModalInstance) rvModalInstance.hide();
    rvAnhCho = []; rvAnhXoa = [];
    rvToast(isNew ? '✅ Đã lưu lỗi trả về.' : '✅ Đã cập nhật.');
    if (anhMoi.length) rvLuuAnh(ngay, id, rec, anhMoi).then(() => renderTraVe());
    if (isNew && rec.nguon === 'KH' && typeof sendZaloAlert === 'function') {
        sendZaloAlert(`🚚 KHÁCH HÀNG TRẢ VỀ\n📅 Nhận: ${ngay}${rec.benTra ? ' · KH: ' + rec.benTra : ''}\n📦 ${rec.maHang}${rec.tenSP ? ' – ' + rec.tenSP : ''}${rec.order ? ' · ' + rec.order : ''}\n🏭 ${qcTenMayDu(rec.may) || '-'} ${rec.ca || ''}${rec.ngaySX ? ' · SX ' + rec.ngaySX : ''}\n❌ ${qcTenLoaiLoi(rec.loaiLoi)}: ${rec.slTra}${rec.slLo ? '/' + rec.slLo : ''} sp${rec.moTa ? '\n📝 ' + rec.moTa : ''}\n👤 ${rec.nguoiNhap}`, ngay);
    }
    // Ngày nhận ngoài khoảng đang xem -> nới khoảng để thấy bản ghi vừa lưu
    let { from, to } = rvRange();
    if (ngay < from) document.getElementById('rvFromDate').value = ngay;
    if (ngay > to) document.getElementById('rvToDate').value = ngay;
    await loadAndRenderTraVe();
    if (moDoiSach) {
        let it = rvThuThapTheoNgay(ngay).find(x => x.rvId === id);
        if (it) setTimeout(() => qcMoPhieuDoiSachItem(it), 350);
    }
}

async function rvXoa(idx) {
    if (!checkAuthOrAlert()) return;
    let it = rvLastList[idx];
    if (!it) return;
    if (!confirm(`Xóa lỗi trả về ${it.rec.maHang || ''} (${it.defectQty} sp, ngày ${it.date})?\nĐối sách 4M kèm theo cũng bị xóa.`)) return;
    let updates = {};
    updates[`${RV_PATH}/${it.date}/${it.rvId}`] = null;
    let act = tab3ActionNotesStore[it.date] || {};
    Object.keys(act).filter(k => k === it.key || k.startsWith(it.key + '_')).forEach(k => { updates[`qc_tab3_actions_v1/${it.date}/${k}`] = null; delete act[k]; });
    updates[`${QC_MEMORY_PATH}/${qcMemoryId(it.date, it.key)}`] = null;
    try {
        await db.ref().update(updates);
        if (traVeStore[it.date]) delete traVeStore[it.date][it.rvId];
        if (qcDefectMemory) delete qcDefectMemory[qcMemoryId(it.date, it.key)];
        renderTraVe();
        rvToast('🗑️ Đã xóa.');
    } catch (err) { alert('⚠️ Lỗi xóa: ' + err.message); }
}

// ===================== XUẤT EXCEL (hồ sơ chuẩn Mattel — BM-QC-05, xem js/export-chuan.js) =====================
// Tách riêng phần LẤY DỮ LIỆU (tự tải Firebase cho khoảng ngày được truyền vào, không phụ thuộc rvLastList — tức
// không cần Tab 5 đang mở đúng khoảng ngày đó từ trước) để Tab "Xuất báo cáo" (js/xuat-bao-cao.js) gọi lại được
// với khoảng ngày tự chọn ở đó. rvXuatExcel() dưới vẫn giữ nguyên hành vi cũ (lấy khoảng ngày từ ô Tab 5).
async function rvLayDuLieuXuat(tuNgay, denNgay, maHangLocRaw, loLocRaw) {
    let maHangLoc = (maHangLocRaw || '').toLowerCase();
    let loLoc = (loLocRaw || '').toLowerCase();
    let dates = getDatesInRange(tuNgay, denNgay);
    if (isConnected && db) {
        await Promise.all([
            ...dates.filter(d => !traVeStore[d]).map(d => db.ref(`${RV_PATH}/${d}`).once('value').then(s => { traVeStore[d] = s.val() || {}; }).catch(() => { traVeStore[d] = {}; })),
            ...dates.filter(d => !tab3ActionNotesStore[d]).map(d => db.ref(`qc_tab3_actions_v1/${d}`).once('value').then(s => tab3ActionNotesStore[d] = s.val() || {})),
            qcEnsureDefectMemory()
        ]);
    }
    let all = [];
    dates.forEach(d => all.push(...rvThuThapTheoNgay(d)));
    let pool = (typeof qcPoolHienTai === 'function') ? qcPoolHienTai() : {};
    all.forEach(it => { pool[qcMemoryId(it.date, it.key)] = qcTaoBanGhiBoNho(it); });
    let danhSach = all.filter(it => {
        let r = it.rec;
        if (maHangLoc && !String(r.maHang || '').toLowerCase().includes(maHangLoc)) return false;
        if (loLoc && !String(r.order || '').toLowerCase().includes(loLoc)) return false;
        return true;
    });
    let rows = danhSach.map((it, i) => {
        let r = it.rec, ds = it.doiSach || {}, pt = qcPhanTichLapLai(it, pool);
        return {
            STT: i + 1, NgayNhan: it.date, Nguon: rvNguonInfo(it.nguon).ten, BenTra: r.benTra || '', NguoiBao: r.nguoiBao || '',
            MaHang: r.maHang || '', TenSP: r.tenSP || '', Order: r.order || '', MaKhuon: r.moldId || '',
            May: qcTenMay(r.may), Xuong: rvWsLabel(r.may), CaSX: r.ca || '', NgaySX: r.ngaySX || '',
            SLLo: r.slLo || '', SLTra: r.slTra || 0, TyLe: rvNum(r.slLo) > 0 ? +(rvNum(r.slTra) / rvNum(r.slLo) * 100).toFixed(1) : '',
            LoaiLoi: qcTenLoaiLoi(it.loaiLoi), MoTa: r.moTa || '',
            XuLy: r.xuLy || '', SLDatSauXL: r.slDat || '', SLHuy: r.slHuy || '', TTHang: r.ttHang || '', GhiChuXL: r.xuLyNote || '',
            NguoiKiemLai: r.nguoiKiemLai || '', NgayKiemLai: r.ngayKiemLai || '', SLKiemLai: r.slKiemLai || '', KetQuaKiemLai: r.ketQuaKiemLai || 'Chưa kiểm tra lại', GhiChuKiemLai: r.ghiChuKiemLai || '',
            LanDau: pt.lapLai ? `Lặp lại – lần ${pt.lanThu}` : 'Lần đầu',
            NguyenNhanGoc: ds.nguyenNhan || '',
            M_ConNguoi: ds.man || '', M_ThietBi: ds.machine || '', M_VatTu: ds.material || '', M_ThaoTac: ds.method || '',
            DanhGiaLapLai: ds.danhGiaLapLai || '', PhuTrach: ds.phuTrach || '', Han: ds.hanXuLy || '',
            TrangThaiDoiSach: it.doiSach ? (ds.trangThai || '') : 'Chưa lập đối sách',
            LinkAnh: rvDsAnh(r).map(([, a]) => a.url).filter(Boolean).join(' \n')
        };
    });
    let columns = [
        { key: 'STT', label: 'STT', wch: 6 }, { key: 'NgayNhan', label: 'Ngày nhận', wch: 11 }, { key: 'Nguon', label: 'Nguồn', wch: 14 },
        { key: 'BenTra', label: 'Bên trả / Khách hàng', wch: 20 }, { key: 'NguoiBao', label: 'Người báo', wch: 14 },
        { key: 'MaHang', label: 'Mã hàng', wch: 14 }, { key: 'TenSP', label: 'Tên SP', wch: 20 }, { key: 'Order', label: 'Order / Lot', wch: 14 }, { key: 'MaKhuon', label: 'Mã khuôn', wch: 14 },
        { key: 'May', label: 'Máy', wch: 10 }, { key: 'Xuong', label: 'Xưởng', wch: 10 }, { key: 'CaSX', label: 'Ca SX', wch: 9 }, { key: 'NgaySX', label: 'Ngày SX', wch: 11 },
        { key: 'SLLo', label: 'SL lô', wch: 9 }, { key: 'SLTra', label: 'SL trả về', wch: 9 }, { key: 'TyLe', label: 'Tỷ lệ %', wch: 9 },
        { key: 'LoaiLoi', label: 'Loại lỗi', wch: 16 }, { key: 'MoTa', label: 'Mô tả', wch: 34 },
        { key: 'XuLy', label: 'Xử lý hàng', wch: 20 }, { key: 'SLDatSauXL', label: 'SL đạt sau XL', wch: 12 }, { key: 'SLHuy', label: 'SL hủy', wch: 9 }, { key: 'TTHang', label: 'Trạng thái hàng', wch: 16 }, { key: 'GhiChuXL', label: 'Ghi chú XL', wch: 26 },
        { key: 'NguoiKiemLai', label: 'Người kiểm tra lại', wch: 16 }, { key: 'NgayKiemLai', label: 'Ngày kiểm tra lại', wch: 14 }, { key: 'SLKiemLai', label: 'SL kiểm tra lại', wch: 12 }, { key: 'KetQuaKiemLai', label: 'Kết quả kiểm tra lại', wch: 18 }, { key: 'GhiChuKiemLai', label: 'Ghi chú kiểm tra lại', wch: 26 },
        { key: 'LanDau', label: 'Lần đầu / Lặp lại', wch: 16 }, { key: 'NguyenNhanGoc', label: 'Nguyên nhân gốc', wch: 28 },
        { key: 'M_ConNguoi', label: '4M - Con người', wch: 24 }, { key: 'M_ThietBi', label: '4M - Thiết bị', wch: 24 }, { key: 'M_VatTu', label: '4M - Vật tư', wch: 24 }, { key: 'M_ThaoTac', label: '4M - Thao tác', wch: 24 },
        { key: 'DanhGiaLapLai', label: 'Đánh giá lặp lại', wch: 18 }, { key: 'PhuTrach', label: 'Người phụ trách', wch: 16 }, { key: 'Han', label: 'Hạn', wch: 11 },
        { key: 'TrangThaiDoiSach', label: 'Trạng thái đối sách', wch: 20 }, { key: 'LinkAnh', label: 'Link ảnh', wch: 30 }
    ];
    return { columns, rows };
}
async function rvXuatExcel() {
    if (!rvLastList.length) { alert('Không có dữ liệu lỗi trả về để xuất!'); return; }
    let { from, to } = rvRange();
    let maHangLoc = (prompt('Lọc theo mã hàng (để trống nếu lấy tất cả):', '') || '').trim();
    let loLoc = (prompt('Lọc theo Order / Lot (để trống nếu lấy tất cả):', '') || '').trim();
    await mxDamBaoQuyenThuMuc(); // xin lại quyền thư mục ngay lúc này (xem ghi chú ở hàm, js/export-chuan.js)
    let data = await rvLayDuLieuXuat(from, to, maHangLoc, loLoc);
    if (!data.rows.length) { alert('Không có dòng nào khớp bộ lọc mã hàng / lô!'); return; }
    await mxDongGoiExcel(Object.assign({ maBieu: 'BM-QC-05', sheetName: 'LoiTraVe', tuNgay: from, denNgay: to }, data));
}

function rvToast(msg, bad) {
    let el = document.getElementById('rvToast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'in-toast show' + (bad ? ' bad' : '');
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'in-toast'; }, 3500);
}
