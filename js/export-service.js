/**
 * QC System - Excel Export & JSON Database Backup/Restore
 * Xưởng Ép Nhựa Hải Tân
 */

        function exportTab3Excel() {
            // Xuất kèm đối sách 4M + tình trạng lần đầu / lặp lại
            qcXuatExcelDoiSach();
        }


        function exportTab1Excel() {
            let date = document.getElementById('tab1Date').value, dayData = tab1Store[date];
            if (!dayData) { alert("Chưa có dữ liệu Tab 1!"); return; }
            let rows = [];
            for (let m of qcDsMay('ALL')) {
                ['Ca Ngày', 'Ca Đêm'].forEach(shift => {
                    let shiftInspector = getShiftInspector(dayData, shift, m);
                    let k = `M${m}_${shift}`;
                    let r = dayData[k] || dayData[`${k}_Đầu ca`] || dayData[`${k}_Cuối ca`] || {};
                    let xFactor = m <= 10 ? 'Xưởng 2' : 'Xưởng 1';
                    rows.push({
                        "Phân Xưởng": xFactor,
                        "Máy": qcTenMay(m),
                        "Ca": shift,
                        "QC Ca": shiftInspector,
                        "Mã Khuôn": r.moldId || '',
                        "KT Khuôn": r.moldCheckOverall || 'OK',
                        "Loại Nhựa": r.resinType || 'PP',
                        "Màu Nhựa": r.resinColor || 'Trắng',
                        "Chu Kỳ Deco (s)": r.decoCycle || 30,
                        "Chu Kỳ Máy (s)": r.machineCycle || 30,
                        "KQ": r.result || 'OK',
                        "Ghi Chú Lỗi": r.note || ''
                    });
                });
            }
            let ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Tab1"); XLSX.writeFile(wb, `MES_QC_Tab1_${date}.xlsx`);
        }


        // Tách riêng phần LẤY DỮ LIỆU của BM-QC-03 (không hỏi khoảng ngày, không xuất file) để Tab "Xuất báo cáo"
        // (js/xuat-bao-cao.js) gọi lại được với khoảng ngày tự chọn ở đó. exportTab2Excel() dưới vẫn giữ nguyên
        // hành vi cũ (hỏi qua modal mxHoiKhoangNgay, lấy mặc định từ ngày đang xem ở Tab 2).
        async function tab2LayDuLieuXuat(tuNgay, denNgay, maKhuonLocRaw) {
            let maKhuonLoc = (maKhuonLocRaw || '').toLowerCase();
            let rows = [];
            let d = new Date(tuNgay + 'T00:00:00'), end = new Date(denNgay + 'T00:00:00'), dem = 0;
            while (d <= end && dem < 93) {
                let date = d.toISOString().substring(0, 10);
                let dayData = tab2Store[date];
                if (!dayData && isConnected && db) {
                    try { let snap = await db.ref(`qc_tab2_store_v1/${date}`).once('value'); dayData = snap.val() || {}; }
                    catch (e) { dayData = {}; }
                }
                dayData = dayData || {};
                // Mattel 17/12: chữ ký Chủ quản QC / SX xem xét biểu 2h theo ca + xưởng (chỉ xưởng áp dụng phê duyệt)
                let kyCa = {};
                if (isConnected && db && typeof PD_PATH !== 'undefined') {
                    try { kyCa = (await db.ref(`${PD_PATH}/bm03/${date}`).once('value')).val() || {}; } catch (e) { kyCa = {}; }
                }
                for (let m of qcDsMay('ALL')) {
                    ['Ca Ngày', 'Ca Đêm'].forEach(shift => {
                        let shiftInspector = getShiftInspector(dayData, shift, m);
                        let allSlots = shift === 'Ca Ngày' ? QC_SLOTS_DAY : QC_SLOTS_NIGHT;
                        allSlots.forEach(slot => {
                            let k = `M${m}_${shift}_${slot}`;
                            let r = dayData[k];
                            if (!r) return; // bỏ ô chưa từng nhập khi xuất hồ sơ lưu trữ
                            if (maKhuonLoc && !String(r.moldId || '').toLowerCase().includes(maKhuonLoc)) return;
                            let xFactor = m <= 10 ? 'Xưởng 2' : 'Xưởng 1';
                            // 19/12: từ 17/12 chữ ký BM-QC-03 lưu theo TỪNG LƯỢT kiểm 2 giờ: {Ngay|Dem}_{X1|X2}_{HHMM} (vd Ngay_X2_0930).
                            // Bản cũ chỉ đọc khóa theo cả ca {Ngay|Dem}_{X1|X2} nên cột Chủ quản QC / SX luôn trống. Đọc khóa theo lượt trước,
                            // không có mới lấy khóa cả ca (chữ ký cũ trước 17/12).
                            let caK = shift.includes('Đêm') ? 'Dem' : 'Ngay', xK = m <= 10 ? 'X2' : 'X1';
                            let ky = kyCa[`${caK}_${xK}_${String(slot).replace(':', '')}`] || kyCa[`${caK}_${xK}`] || {};
                            let kyT = k => (k && typeof pdKyText === 'function') ? pdKyText(k) : '';
                            rows.push({
                                _m: m, CQ_QC: kyT(ky.QC), CQ_SX: kyT(ky.SX), _ky: (ky.QC || ky.SX) ? ky : null,
                                Ngay: date, PhanXuong: xFactor, May: qcTenMay(m), Ca: shift,
                                KhungGio: `${slot} (${getSlotRangeText(slot)})`, QC: shiftInspector, MaKhuon: r.moldId || '',
                                MauSac: r.colorCheck || 'OK', NgoaiQuan: r.visual || 'OK', KichThuoc: r.dimension || 'OK', LapRap: r.mechanical || 'OK',
                                SLKiem: r.totalCheck !== undefined ? r.totalCheck : 0, SLLoi: r.defectCheck !== undefined ? r.defectCheck : 0,
                                SLDat: r.goodCheck !== undefined ? r.goodCheck : 0, DanhGia: r.overall || 'OK', GhiChu: r.note || ''
                            });
                        });
                    });
                }
                d.setDate(d.getDate() + 1); dem++;
            }
            let columns = [
                { key: 'Ngay', label: 'Ngày', wch: 11 }, { key: 'PhanXuong', label: 'Phân xưởng', wch: 10 }, { key: 'May', label: 'Máy', wch: 10 },
                { key: 'Ca', label: 'Ca', wch: 9 }, { key: 'KhungGio', label: 'Khung giờ', wch: 16 }, { key: 'QC', label: 'QC ca', wch: 14 },
                { key: 'MaKhuon', label: 'Mã khuôn', wch: 14 }, { key: 'MauSac', label: 'Màu sắc', wch: 9 }, { key: 'NgoaiQuan', label: 'Ngoại quan', wch: 10 },
                { key: 'KichThuoc', label: 'Kích thước', wch: 10 }, { key: 'LapRap', label: 'Lắp ráp', wch: 9 }, { key: 'SLKiem', label: 'SL kiểm', wch: 9 },
                { key: 'SLLoi', label: 'SL lỗi', wch: 9 }, { key: 'SLDat', label: 'SL đạt', wch: 9 }, { key: 'DanhGia', label: 'Đánh giá', wch: 9 }, { key: 'GhiChu', label: 'Ghi chú', wch: 28 },
                { key: 'CQ_QC', label: 'Chủ quản QC xem xét', wch: 24 }, { key: 'CQ_SX', label: 'Chủ quản SX xem xét', wch: 24 }
            ];
            return { columns, rows };
        }
        // Xuất hồ sơ BM-QC-03 chuẩn Mattel: hỏi khoảng ngày + lọc mã khuôn, tiêu đề song ngữ,
        // mã biểu/ngày xuất/người xuất, tên file chuẩn, tự lưu vào BM-QC-03_TuanKiem2h (xem js/export-chuan.js)
        async function exportTab2Excel() {
            let dateMacDinh = document.getElementById('tab2Date').value || getTodayISO();
            let chon = await mxHoiKhoangNgay({
                tieuDe: '📑 Xuất BM-QC-03 (Tuần kiểm 2h)', macDinhTu: dateMacDinh, macDinhDen: dateMacDinh,
                locs: [{ id: 'maKhuon', label: 'Lọc mã khuôn', placeholder: 'Để trống nếu lấy tất cả' }]
            });
            if (!chon) return;
            let { tuNgay, denNgay, locs } = chon;
            let data = await tab2LayDuLieuXuat(tuNgay, denNgay, locs.maKhuon);
            await mxDongGoiExcel(Object.assign({ maBieu: 'BM-QC-03', sheetName: 'TuanKiem2h', tuNgay, denNgay }, data));
        }


        // Toàn bộ nhánh Firebase cần có trong 1 bản sao lưu đầy đủ (HT-Z-QP-15 mục 6, phần SAO LƯU).
        // Không gồm qc_nhac_v1 (hàng đợi Zalo, dữ liệu tạm) và mold_prod/mold_catalog MES (bản sao từ MES, tái tạo được).
        const MX_SAOLUU_NHANH = [
            'qc_tab1_store_v1', 'qc_tab2_store_v1', 'qc_tab3_actions_v1', 'qc_mold_resin_store_v1', 'hmi_mold_preset_store_v1',
            'qc_dk_ep_chuan_v1', 'qc_dk_ep_check_v1', 'qc_khuon_tay_v1', 'qc_dk_dung_may_v1',
            'qc_defect_memory_v1', 'qc_fai_v1', 'qc_fai_mau_v1', 'qc_fai_cfg_v1', 'qc_phan_quyen_v1',
            'qc_in_deco_v1', 'qc_in_doima_v1', 'qc_return_store_v1', 'qc_chi_phi_v1', 'qc_in_store_v1', 'qc_nhatky_suadoi_v1'
        ];

        // tuDong=true khi được gọi tự động (không hỏi xác nhận đăng nhập, không alert nếu lỗi — xem mxKiemTraSaoLuuTuDong)
        async function exportBackupJson(tuDong) {
            if (!tuDong && !checkAuthOrAlert()) return;
            if (!isConnected || !db) { if (!tuDong) alert("⚠️ Không thể kết nối tới Firebase Database."); return; }
            // Xin lại quyền thư mục NGAY lúc còn cử chỉ bấm nút (chỉ khi bấm tay — tự động sao lưu ban đêm không có
            // cử chỉ nào để xin) — trước khi đọc xong ~19 nhánh Firebase bên dưới làm mất cử chỉ bấm (xem ghi chú
            // đầy đủ tại mxDamBaoQuyenThuMuc() trong js/export-chuan.js).
            if (!tuDong) await mxDamBaoQuyenThuMuc();
            try {
                let duLieu = {};
                await Promise.all(MX_SAOLUU_NHANH.map(async nhanh => {
                    try { let s = await db.ref(nhanh).once('value'); duLieu[nhanh] = cleanPayloadForFirebase(s.val() || {}); }
                    catch (e) { duLieu[nhanh] = { _loiDoc: 'Không đọc được nhánh này: ' + e.message }; }
                }));
                // Ưu tiên dữ liệu đang có trên máy (chưa kịp đồng bộ) cho các store có bộ nhớ cục bộ tương ứng
                duLieu.qc_tab1_store_v1 = { ...duLieu.qc_tab1_store_v1, ...tab1Store };
                duLieu.qc_tab2_store_v1 = { ...duLieu.qc_tab2_store_v1, ...tab2Store };
                duLieu.qc_tab3_actions_v1 = { ...duLieu.qc_tab3_actions_v1, ...tab3ActionNotesStore };
                duLieu.qc_mold_resin_store_v1 = { ...duLieu.qc_mold_resin_store_v1, ...moldResinStore };
                duLieu.hmi_mold_preset_store_v1 = { ...duLieu.hmi_mold_preset_store_v1, ...hmiMoldPresetStore };

                let backupData = {
                    version: "2.0", app: "QC_HAITHIEN_SYSTEM",
                    exportedAt: new Date().toISOString(),
                    exportedBy: currentUser ? currentUser.email : "QC User",
                    tuDong: !!tuDong,
                    ...duLieu
                };

                let jsonStr = JSON.stringify(backupData, null, 2);
                let blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
                let thang = new Date().toISOString().substring(0, 7), nam = thang.substring(0, 4);
                let tenFile = `QC_SaoLuu_${thang}.json`;
                let ketQua = await mxLuuVaoThuMuc('SAOLUU', tenFile, blob, [nam]);
                localStorage.setItem('qc_saoluu_thang_cuoi', thang);
                if (!tuDong) {
                    if (ketQua.daLuuVaoThuMuc) alert(`✅ Đã sao lưu TOÀN BỘ dữ liệu (đủ ${MX_SAOLUU_NHANH.length} nhánh)!\n\nĐã tự lưu vào: ${ketQua.duongDan}`);
                    else alert(`✅ Đã sao lưu toàn bộ dữ liệu (tải về Downloads).\n${ketQua.goiY || ''}\n\n💡 Bấm "🔑 Cấp quyền thư mục hồ sơ" để lần sau tự lưu đúng chỗ và tự động hàng tháng.`);
                } else {
                    console.log(`✅ Tự động sao lưu hàng tháng thành công: ${ketQua.duongDan || tenFile}`);
                }
                return ketQua;
            } catch (err) {
                if (!tuDong) alert("⚠️ Lỗi xuất file sao lưu: " + err.message);
                else console.warn('⚠️ Tự động sao lưu hàng tháng thất bại:', err);
            }
        }

        // Gọi mỗi khi đăng nhập thành công (xem js/auth.js setAppMode). Chỉ TỰ ĐỘNG chạy im lặng nếu QC đã từng
        // bấm "🔑 Cấp quyền thư mục hồ sơ" (xem js/export-chuan.js) — nếu chưa cấp quyền thì KHÔNG tự tải file JSON
        // xuống Downloads mỗi tháng (sẽ gây phiền), chỉ cần QC tự bấm nút "💾 Sao lưu toàn bộ" khi cần.
        async function mxKiemTraSaoLuuTuDong() {
            try {
                if (typeof mxLayTayThuMucDaLuu !== 'function') return;
                let thangHienTai = new Date().toISOString().substring(0, 7);
                if (localStorage.getItem('qc_saoluu_thang_cuoi') === thangHienTai) return;
                let handle = await mxLayTayThuMucDaLuu();
                if (!handle) return;
                let quyen = await handle.queryPermission({ mode: 'readwrite' });
                if (quyen !== 'granted') return;
                await exportBackupJson(true);
            } catch (e) { console.warn('Lỗi kiểm tra sao lưu tự động:', e); }
        }


        async function importBackupJson(inputEl) {
            if (!checkAuthOrAlert()) return;
            if (!inputEl.files || !inputEl.files[0]) return;
            let file = inputEl.files[0];

            if (!confirm(`Bạn có chắc chắn muốn KHÔI PHỤC dữ liệu từ file "${file.name}"?\n\nDữ liệu trong file sẽ được đồng bộ và cập nhật vào hệ thống và Firebase Cloud.`)) {
                inputEl.value = '';
                return;
            }

            let reader = new FileReader();
            reader.onload = async function(e) {
                try {
                    let imported = JSON.parse(e.target.result);
                    if (!imported || typeof imported !== 'object') {
                        throw new Error("Cấu trúc file JSON không hợp lệ.");
                    }

                    let t1 = imported.qc_tab1_store_v1 || imported.tab1Store || {};
                    let t2 = imported.qc_tab2_store_v1 || imported.tab2Store || {};
                    let t3 = imported.qc_tab3_actions_v1 || imported.tab3ActionNotesStore || {};
                    let mr = imported.qc_mold_resin_store_v1 || imported.moldResinStore || {};
                    let hmi = imported.hmi_mold_preset_store_v1 || imported.hmiMoldPresetStore || {};

                    // Hợp nhất vào bộ nhớ máy
                    Object.keys(t1).forEach(d => { tab1Store[d] = { ...(tab1Store[d] || {}), ...t1[d] }; });
                    Object.keys(t2).forEach(d => { tab2Store[d] = { ...(tab2Store[d] || {}), ...t2[d] }; });
                    Object.keys(t3).forEach(d => { tab3ActionNotesStore[d] = { ...(tab3ActionNotesStore[d] || {}), ...t3[d] }; });
                    Object.keys(mr).forEach(k => { moldResinStore[k] = { ...(moldResinStore[k] || {}), ...mr[k] }; });
                    Object.keys(hmi).forEach(k => { hmiMoldPresetStore[k] = { ...(hmiMoldPresetStore[k] || {}), ...hmi[k] }; });

                    localStorage.setItem('qc_mold_resin_store_v1', JSON.stringify(moldResinStore));
                    localStorage.setItem('hmi_mold_preset_store_v1', JSON.stringify(hmiMoldPresetStore));

                    // Đồng bộ lên Firebase Cloud an toàn
                    if (isConnected && db) {
                        let promises = [];
                        Object.keys(t1).forEach(d => promises.push(db.ref(`qc_tab1_store_v1/${d}`).set(cleanPayloadForFirebase(tab1Store[d]))));
                        Object.keys(t2).forEach(d => promises.push(db.ref(`qc_tab2_store_v1/${d}`).set(cleanPayloadForFirebase(tab2Store[d]))));
                        Object.keys(t3).forEach(d => promises.push(db.ref(`qc_tab3_actions_v1/${d}`).update(cleanPayloadForFirebase(tab3ActionNotesStore[d]))));
                        Object.keys(mr).forEach(k => {
                            let safeK = getSafeFirebaseKey(k);
                            if (safeK) promises.push(db.ref(`qc_mold_resin_store_v1/${safeK}`).set(moldResinStore[k]));
                        });
                        Object.keys(hmi).forEach(k => {
                            let safeK = getSafeFirebaseKey(k);
                            if (safeK) promises.push(db.ref(`hmi_mold_preset_store_v1/${safeK}`).set(cleanPayloadForFirebase(hmiMoldPresetStore[k])));
                        });
                        await Promise.all(promises);
                    }

                    // Tải lại giao diện
                    renderTab1();
                    renderTab2();
                    debouncedRenderTab3();

                    alert(`🎉 Khôi phục dữ liệu thành công từ file "${file.name}"!\n\n• Ngày xuất: ${imported.exportedAt || 'Không rõ'}\n• Đã đồng bộ đầy đủ Tab 1, Tab 2, Tab 3, Nhựa-Màu và HMI.`);
                } catch (err) {
                    alert("❌ Lỗi khi đọc và khôi phục file JSON: " + err.message);
                } finally {
                    inputEl.value = '';
                }
            };
            reader.readAsText(file, "UTF-8");
        }
