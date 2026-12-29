/**
 * QC System - Tab 6 mở rộng
 * 1) Thông tin khuôn (mã SP, tên SP, nhựa, màu, cavity, chu kỳ) tự lấy từ danh mục khuôn của PM ép nhựa (MES).
 * 2) Chụp ảnh màn hình máy ép -> AI đọc số trong ảnh -> tự điền vào ô nhập (bản chuẩn và phiếu QC kiểm).
 *    Khóa API (Claude hoặc Gemini) lưu ở Firebase: system_config/ai_doc_anh - dùng chung cho các tài khoản QC.
 */
const DK_AI_PATH = 'system_config/ai_doc_anh';
const DK_AI_MODEL = { claude: 'claude-sonnet-5-5', gemini: 'gemini-3.8-flash' };
let dkAiCfg = null, dkAiBound = false;
// Model Gemini dự phòng khi model chính quá tải (tên "-latest" là bí danh Google tự trỏ tới bản Flash mới nhất)
const DK_AI_GEMINI_DU_PHONG = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
let dkAiBaoTien = () => {};   // hàm báo tiến trình, gán trong dkAiChonAnh

// ===================== 1. ĐỒNG BỘ THÔNG TIN KHUÔN TỪ MES =====================
function dkThongTinMes(moldId) {
    if (!moldId || !moldCatalog) return {};
    let target = String(moldId).trim().toLowerCase();
    let list = Array.isArray(moldCatalog) ? moldCatalog : Object.values(moldCatalog);
    let f = list.find(m => m && String(m.id || m.moldId || '').trim().toLowerCase() === target);
    if (!f) return {};
    let parts = Array.isArray(f.parts) ? f.parts : (f.parts && typeof f.parts === 'object' ? Object.values(f.parts) : []);
    parts = parts.filter(p => p && typeof p === 'object');
    let o = {};
    let ma = parts.map(p => String(p.code || '').trim()).filter(Boolean).join(', ');
    let ten = parts.map(p => String(p.name || '').trim()).filter(Boolean).join(', ') || String(f.name || '').trim();
    let cav = parts.map(p => p.cavity).filter(c => c !== undefined && c !== null && String(c).trim() !== '');
    if (ma) o.maSP = ma;
    if (ten) o.tenSP = ten;
    if (String(f.resinType || '').trim()) o.nhua = String(f.resinType).trim();
    if (String(f.colorCode || f.resinColor || '').trim()) o.mau = String(f.colorCode || f.resinColor).trim();
    if (cav.length) o.cavity = cav.join(' + ');
    else if (f.cavity) o.cavity = String(f.cavity);
    let ck = parseFloat(f.cycle);
    if (!isNaN(ck) && ck > 0) o.chuKy = ck;
    return o;
}

// Điền các ô thông tin trong form bản chuẩn theo MES (ô nào MES có dữ liệu thì khóa, không cho sửa tay)
function dkDongBoMes() {
    let body = document.getElementById('dkChuanModalBody');
    let moldEl = document.getElementById('dkCMold');
    if (!body || !moldEl) return;
    let mes = dkThongTinMes(moldEl.value);
    body.querySelectorAll('.dk-info').forEach(i => {
        let v = mes[i.dataset.info];
        if (v) {
            i.value = v; i.readOnly = true; i.tabIndex = -1;
            i.title = 'Lấy tự động từ danh mục khuôn PM ép nhựa';
            i.style.opacity = '.85';
        } else if (i.readOnly) {
            i.readOnly = false; i.tabIndex = 0; i.title = ''; i.style.opacity = '';
            i.value = '';
        }
    });
    let ck = body.querySelector('.dk-c[data-pid="ck_chuky"]');
    // 25/12: chuẩn chu kỳ luôn là chu kỳ deco của PM ép nhựa -> khóa ô, muốn đổi thì sửa chu kỳ khuôn bên PM ép nhựa
    if (ck) {
        if (mes.chuKy) {
            ck.value = mes.chuKy; ck.readOnly = true; ck.style.opacity = '.85';
            ck.title = 'Chu kỳ deco lấy tự động từ PM ép nhựa (máy chạy chậm hơn deco là NG)';
        } else if (ck.readOnly) { ck.readOnly = false; ck.style.opacity = ''; ck.title = ''; ck.value = ''; }
    }
    let ghi = document.getElementById('dkMesGhiChu');
    if (ghi) ghi.textContent = Object.keys(mes).length
        ? '🔗 Mã SP, tên SP, nhựa, màu, cavity, chu kỳ lấy tự động từ PM ép nhựa.'
        : 'Khuôn này chưa có trong danh mục PM ép nhựa – nhập tay thông tin.';
}

// ===================== 2. AI ĐỌC ẢNH MÀN HÌNH MÁY =====================
function dkAiNghe() {
    if (dkAiBound || !db) return;
    dkAiBound = true;
    db.ref(DK_AI_PATH).on('value', s => { dkAiCfg = s.val() || null; }, () => { dkAiBound = false; });
}

function dkAiThanh(cheDo) {
    return `
    <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
        <label class="btn btn-sm btn-3d-primary m-0 px-3" style="cursor:pointer;" title="Chụp hoặc chọn 1 đến 6 ảnh màn hình máy ép; AI đọc số và điền vào các ô bên dưới">
            📷 Chụp ảnh màn hình máy → tự điền
            <input type="file" accept="image/*" multiple style="display:none;" onchange="dkAiChonAnh(this, '${cheDo}')">
        </label>
        <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-2" onclick="dkAiCaiDat()" title="Cài khóa API cho AI đọc ảnh">⚙️ Khóa AI</button>
        <span class="small fw-bold" id="dkAiTrangThai_${cheDo}"></span>
    </div>
    ${cheDo === 'chuan' ? '<div class="small opacity-75 mb-2" id="dkMesGhiChu"></div>' : ''}`;
}

function dkAiCaiDat() {
    if (!checkAuthOrAlert() || !db) return;
    let hienTai = dkAiCfg && dkAiCfg.key ? `Đang dùng: ${dkAiCfg.loai} (${dkAiCfg.model}), khóa …${String(dkAiCfg.key).slice(-4)}.\n` : 'Chưa có khóa.\n';
    let key = prompt('🔑 KHÓA API CHO AI ĐỌC ẢNH\n' + hienTai +
        'Dán khóa API Claude (bắt đầu bằng sk-ant-) hoặc Gemini (bắt đầu bằng AIza).\n' +
        'Khóa lưu trên Firebase và dùng chung cho mọi tài khoản QC đã đăng nhập. Để trống = giữ nguyên.', '');
    if (key === null || !key.trim()) return;
    key = key.trim();
    let loai = key.startsWith('sk-ant') ? 'claude' : 'gemini';
    let model = prompt(`Tên model ${loai === 'claude' ? 'Claude' : 'Gemini'} dùng để đọc ảnh:`, (dkAiCfg && dkAiCfg.loai === loai && dkAiCfg.model) || DK_AI_MODEL[loai]);
    if (model === null) return;
    db.ref(DK_AI_PATH).set({ key, loai, model: model.trim() || DK_AI_MODEL[loai], by: (currentUser && currentUser.email) || '', at: new Date().toISOString() })
        .then(() => alert('🟢 Đã lưu khóa AI đọc ảnh.'))
        .catch(e => alert('❌ Không lưu được khóa: ' + e.message));
}

// Thu nhỏ ảnh (cạnh dài tối đa 1600px) -> JPEG base64
function dkAnhNen(file) {
    return new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('Xử lý ảnh quá 20 giây – thử chụp lại hoặc chọn ảnh JPG/PNG')), 20000);
        let url = URL.createObjectURL(file), img = new Image();
        img.onload = () => {
            let tl = Math.min(1, 1600 / Math.max(img.width, img.height));
            let cv = document.createElement('canvas');
            cv.width = Math.round(img.width * tl); cv.height = Math.round(img.height * tl);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            URL.revokeObjectURL(url);
            resolve(cv.toDataURL('image/jpeg', 0.85).split(',')[1]);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được tệp ảnh ' + file.name)); };
        img.src = url;
    });
}

function dkAiPrompt(cheDo, pids) {
    let dong = [];
    DK_NHOM.forEach(g => g.ds.forEach(p => { if (pids.has(p.id)) dong.push(`${p.id} | ${g.ten} | ${p.ten} | ${p.dv}`); }));
    let cachLay = cheDo === 'chuan'
        ? 'Lấy GIÁ TRỊ CÀI ĐẶT (set value) của từng thông số.'
        : 'Nhiệt độ: lấy GIÁ TRỊ THỰC TẾ (actual / PV) nếu màn hình hiện cả cài đặt và thực tế. Thời gian bắn keo, đệm keo, chu kỳ, thời gian lấy nhựa: lấy giá trị thực tế máy đo được (trang giám sát / monitor). Áp suất, tốc độ, vị trí: lấy giá trị cài đặt.';
    return `Bạn đọc ảnh chụp màn hình điều khiển (HMI) của máy ép nhựa Haitian. Có thể có nhiều ảnh là nhiều trang khác nhau: nhiệt độ, bắn keo (Injection), bảo áp (Holding), lấy nhựa (Charge), đóng/mở khuôn (Clamp), đẩy (Ejector), giám sát (Monitor). Màn hình có thể bằng tiếng Việt, tiếng Anh hoặc tiếng Trung.

Hãy trích các thông số trong danh sách dưới đây (mỗi dòng: id | nhóm | tên thông số | đơn vị):
${dong.join('\n')}

Quy tắc:
- Chỉ trả về số đọc được RÕ RÀNG trên ảnh. Không đoán, không suy ra. Thông số nào không thấy hoặc không chắc thì bỏ qua.
- ${cachLay}
- Vùng nhiệt: "Vòi phun" là vùng sát đầu phun (Nozzle); Vùng 1, 2, 3, 4 lần lượt đi từ phía vòi phun về phía phễu.
- Bắn keo cấp 1 đến 4 theo thứ tự máy thực hiện (cấp 1 là cấp bắn đầu tiên). Bảo áp 1, 2 và Lấy 1, 2 cũng theo thứ tự thực hiện.
- Màn hình Haitian thường KHÔNG ghi đơn vị: khi đó coi số đọc được là đúng đơn vị trong danh sách. Chỉ bỏ qua khi màn hình ghi rõ một đơn vị khác (nêu trong "ghi_chu").
- Cấp/cột có giá trị 0 hoặc 0.0 ở mọi hàng là cấp KHÔNG dùng: bỏ qua, không trả về số 0.

CÁCH ĐỌC TRANG "Cài nhanh" (Quick set) CỦA HAITIAN – mỗi khối nhận diện bằng biểu tượng và tiêu đề cột; tên hàng viết tắt:
"Vịtrí" = vị trí (mm), "ÁpL." = áp lực (bar), "Tđộ" = tốc độ (%), "Tgian" = thời gian (s), "L.Áp" = lưng áp / áp suất lưng (bar).
- Khối trên cùng bên trái, cột "#1 #2 #3 ÁpT. ÁpC." = ĐÓNG KHUÔN: #1→dk_*1, #2→dk_*2, #3→dk_*3, ÁpT.(thấp áp)→dk_*t, ÁpC.(cao áp)→dk_*c.
- Khối trên cùng bên phải, cột "#5 #4 #3 #2 #1" (đánh số TỪ PHẢI SANG TRÁI) = MỞ KHUÔN: #1→mk_*1, #2→mk_*2, #3→mk_*3, #4→mk_*4, #5→mk_*c.
- Khối hàng 2 bên trái (biểu tượng trục vít tiến), cột "#6 … #1" (từ phải sang trái), hàng Vịtrí/ÁpL./Tđộ = BẮN KEO: #1→bk_*1, #2→bk_*2, #3→bk_*3, #4→bk_*4.
  CHÚ Ý: cột #1 là cột NGOÀI CÙNG BÊN PHẢI của khối này (KHÔNG phải cột đầu tiên bên trái). Ví dụ hàng ÁpL. đọc trái→phải "0 0 0 0 95 105" với tiêu đề "#6 #5 #4 #3 #2 #1" thì bk_ap1=105, bk_ap2=95.
  KHÔNG BAO GIỜ lấy số của khối trên cùng (ĐÓNG KHUÔN, cột "#1 #2 #3 ÁpT. ÁpC.") hay khối mở khuôn cho bắn keo.
- Khối hàng 3 bên trái, cột "#6 … #1" (từ phải sang trái), hàng ÁpL./Tđộ/Tgian = BẢO ÁP: #1→ba_*1, #2→ba_*2 (Tgian→ba_tg*).
- Khối dưới cùng bên trái, cột "#1 … #5" (từ trái sang phải), hàng Vịtrí/ÁpL./Tđộ/L.Áp = LẤY NHỰA: ÁpL.→ln_al*, L.Áp→ln_ap*, Tđộ→ln_td*, Vịtrí→ln_vt*.
  Cấp lấy nhựa đang dùng đầu tiên (số # nhỏ nhất có giá trị khác 0) → Lấy 1 (hậu tố 1), cấp dùng kế tiếp → Lấy 2 (hậu tố 2).
- Khối giữa bên phải, cột "T.1 T.2" = ĐẨY TIẾN: T.1→ds_*1, T.2→ds_*2. Khối "Lùi2 Lùi1" = ĐẨY LÙI: Lùi1→ds_*l, Lùi2→ds_*l2.
- Khối nhỏ dưới bên phải (1 cột, hàng Vịtrí/ÁpL./Tđộ, biểu tượng trục vít lùi) = HÚT LÙI: Vịtrí→hl_vt, ÁpL.→hl_ap, Tđộ→hl_td.
- "CàiNhiệt" = dãy nhiệt độ nòng cài đặt, đọc từ trái sang phải, từ trên xuống dưới: số thứ 1→nh_voi (vòi phun), thứ 2→nh_v1, thứ 3→nh_v2, thứ 4→nh_v3, thứ 5→nh_v4. Cổ phễu và dầu chỉ lấy khi có nhãn rõ.
- Dòng "MIN: … MAX: …" ở cuối là giới hạn của ô đang chọn – bỏ qua.
- Ở trang này "dk_*1" nghĩa là dk_ap1 (ÁpL.), dk_td1 (Tđộ), dk_vt1 (Vịtrí); áp dụng tương tự cho mọi khối.
- "model_may": CHỈ model MÁY ÉP (dòng máy Haitian, ví dụ "MA1200GIII", "MA2500/1000", "JU5500") nếu màn hình ghi rõ. KHÔNG được lấy tên khuôn / tên chương trình khuôn (vd "4930-T02-01", "JAZ-…", "Q58701-…") cho trường này; không thấy model máy thì để chuỗi rỗng.
- "ten_khuon": tên khuôn / tên chương trình khuôn (mould data, thường ở thanh tiêu đề hoặc ô "Khuôn"/"Mould"/"模具") đang mở trên màn hình, chép NGUYÊN VĂN; không thấy thì chuỗi rỗng.

Trả về DUY NHẤT một đối tượng JSON, không kèm chữ nào khác:
{"gia_tri": {"<id>": <số>, ...}, "model_may": "<model máy ép nếu thấy, hoặc chuỗi rỗng>", "ten_khuon": "<tên khuôn/chương trình trên màn hình, hoặc chuỗi rỗng>", "ghi_chu": "<ghi chú ngắn nếu có, hoặc chuỗi rỗng>"}`;
}

const DK_AI_HAN_GIAY = 150; // quá hạn 1 lượt gọi (nới từ 120 lên 150 – ảnh nhiều trang/prompt dài có thể cần hơn)
async function dkAiGoiMotLuot(anh, cauHoi, modelGhiDe) {
    let ctl = new AbortController(), hen = setTimeout(() => ctl.abort(), DK_AI_HAN_GIAY * 1000);
    try { return await dkAiGoiCore(anh, cauHoi, ctl.signal, modelGhiDe); }
    catch (e) {
        if (e && e.name === 'AbortError') throw new Error(`AI không phản hồi sau ${DK_AI_HAN_GIAY} giây (mạng chậm hoặc dịch vụ AI quá tải)`);
        if (e instanceof TypeError) throw new Error('Không kết nối được dịch vụ AI (mất mạng hoặc bị chặn) – ' + e.message);
        throw e;
    } finally { clearTimeout(hen); }
}
// Gọi AI đọc ảnh – TỰ ĐỘNG THỬ LẠI 1 LẦN nếu lượt đầu bị timeout/mất mạng (hay gặp khi mạng chậm
// hoặc dịch vụ AI quá tải thoáng qua), để người dùng không phải tự bấm lại ngay khi gặp lỗi tạm thời.
// Quan trọng: nếu lượt đầu bị TREO (hết 150 giây mà không có phản hồi, khác với lỗi 429/500/503 trả
// về nhanh), lặp lại ĐÚNG model đó rất có thể sẽ treo tiếp y hệt - nên với Gemini, lượt thử lại chuyển
// thẳng sang model dự phòng đầu tiên thay vì thử lại model chính đã treo.
async function dkAiGoi(anh, cauHoi) {
    try {
        return await dkAiGoiMotLuot(anh, cauHoi);
    } catch (e) {
        if (!/không phản hồi sau|Không kết nối được/.test((e && e.message) || '')) throw e;
        let modelThuLai = (dkAiCfg && dkAiCfg.loai === 'gemini') ? DK_AI_GEMINI_DU_PHONG[0] : undefined;
        dkAiBaoTien(modelThuLai ? `⏳ Model chính không phản hồi – thử lại bằng ${modelThuLai}...` : '⏳ Lượt đầu không phản hồi kịp – đang tự thử lại...');
        try { return await dkAiGoiMotLuot(anh, cauHoi, modelThuLai); }
        catch (e2) { throw new Error((e2 && e2.message) + ' (đã tự thử lại 1 lần, vẫn lỗi) – thử lại sau ít phút'); }
    }
}

async function dkAiGoiCore(anh, cauHoi, signal, modelGhiDe) {
    let cfg = dkAiCfg, text = '';
    if (cfg.loai === 'claude') {
        // Claude quá tải (429/500/529 "overloaded_error"/503) -> chờ rồi thử lại, như nhánh Gemini bên dưới
        let loiCuoi = null;
        for (let lan = 0; lan < 2 && !text; lan++) {
            if (lan > 0) { dkAiBaoTien('Claude quá tải – thử lại...'); await new Promise(res => setTimeout(res, 3000)); }
            let r = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST', signal,
                headers: {
                    'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01',
                    'anthropic-dangerous-direct-browser-access': 'true'
                },
                body: JSON.stringify({
                    model: cfg.model || DK_AI_MODEL.claude, max_tokens: 2500, temperature: 0,   // 29/12: cố định kết quả
                    messages: [{ role: 'user', content: anh.map(d => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d } })).concat([{ type: 'text', text: cauHoi }]) }]
                })
            });
            let j = await r.json().catch(() => ({}));
            if (r.ok) { text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join(''); break; }
            loiCuoi = new Error((j.error && j.error.message) || ('Claude API lỗi ' + r.status));
            if (![429, 500, 529, 503].includes(r.status)) throw loiCuoi;   // lỗi khóa/quyền/khác -> báo ngay, không thử lại
        }
        if (!text) throw loiCuoi || new Error('Claude không phản hồi');
    } else {
        // Model chính bị quá tải (503/429/500) -> chờ rồi thử lại, sau đó chuyển sang model dự phòng.
        // modelGhiDe (do dkAiGoi truyền vào khi thử lại sau 1 lượt bị TREO) đứng đầu danh sách thay cho model chính.
        let dsModel = [String(modelGhiDe || cfg.model || DK_AI_MODEL.gemini)];
        DK_AI_GEMINI_DU_PHONG.forEach(x => { if (!dsModel.includes(x)) dsModel.push(x); });
        let loiCuoi = null;
        // Gọi generateContent 1 lượt với 1 genCfg cho trước – tách hàm để có thể gọi lại khi cần bỏ thinkingConfig.
        let goiGemini = async (mg, genCfg) => {
            let r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mg)}:generateContent`, {
                method: 'POST', signal,
                headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
                body: JSON.stringify({
                    contents: [{ parts: anh.map(d => ({ inline_data: { mime_type: 'image/jpeg', data: d } })).concat([{ text: cauHoi }]) }],
                    generationConfig: genCfg
                })
            });
            let j = await r.json().catch(() => ({}));
            return { r, j };
        };
        for (let mi = 0; mi < dsModel.length && !text; mi++) {
            let mg = dsModel[mi];
            for (let lan = 0; lan < (mi === 0 ? 2 : 1) && !text; lan++) {
                if (lan > 0) { dkAiBaoTien(`Model ${mg} quá tải – thử lại...`); await new Promise(r => setTimeout(r, 3000)); }
                if (mi > 0 && lan === 0) dkAiBaoTien(`Model chính quá tải – chuyển sang ${mg}...`);
                // 29/12: KHÔNG đặt temperature trước đây -> mặc định 1.0, cùng 1 ảnh mỗi lần đọc ra số khác nhau.
                // Đặt temperature 0 + seed cố định (Gemini 3 trở lên Google khuyên giữ temperature mặc định -> chỉ đặt seed).
                let coDinh = /^gemini-[3-9]/.test(mg) ? { seed: 7 } : { temperature: 0, seed: 7 };
                let genCfg = Object.assign({ responseMimeType: 'application/json' }, coDinh);
                // Tắt/giảm chế độ "suy nghĩ" của Gemini – đọc ảnh không cần, mà làm chậm nhiều.
                // Áp dụng cho model "flash" thường (không áp dụng cho model "lite" – các bản lite đã test thực tế
                // KHÔNG hỗ trợ trường thinkingConfig, gửi vào sẽ bị Google trả lỗi 400 "invalid argument").
                if (/lite/i.test(mg)) { /* bỏ qua, không set thinkingConfig cho model lite */ }
                else if (/^gemini-(2\.5-flash|flash)/.test(mg)) genCfg.thinkingConfig = { thinkingBudget: 0 };
                else if (/^gemini-[3-9]/.test(mg)) genCfg.thinkingConfig = { thinkingLevel: 'low' };
                let { r, j } = await goiGemini(mg, genCfg);
                // Phòng hờ: nếu model nào đó (ngoài các model "lite" đã biết) cũng không chấp nhận
                // thinkingConfig và trả lỗi 400 -> thử lại NGAY model này 1 lần nữa nhưng bỏ thinkingConfig,
                // trước khi coi là lỗi thật/chuyển model khác.
                if (!r.ok && r.status === 400 && genCfg.thinkingConfig) {
                    ({ r, j } = await goiGemini(mg, Object.assign({ responseMimeType: 'application/json' }, coDinh)));
                }
                if (r.ok) {
                    text = (((j.candidates || [])[0] || {}).content || { parts: [] }).parts.map(p => p.text || '').join('');
                    if (!text) loiCuoi = new Error('Gemini (' + mg + ') không trả về nội dung');
                    break;
                }
                // Ghép thêm status/details của Google (khi có) vào message để hiện thẳng lên màn hình cho
                // người dùng đọc được luôn, không cần mở DevTools mới biết lỗi cụ thể là gì.
                let errObj = j.error || {};
                let chiTietThem = [errObj.status, errObj.details ? JSON.stringify(errObj.details) : ''].filter(Boolean).join(' – ');
                loiCuoi = new Error((errObj.message || ('Gemini API lỗi ' + r.status)) + (chiTietThem ? ' [' + chiTietThem + ']' : ''));
                console.warn('Gemini', mg, r.status, j);
                // 401/403 = khóa API sai/hết quyền -> lỗi này giống nhau ở MỌI model, thử model khác cũng vô ích -> báo ngay.
                // Mọi lỗi khác (404 model không tồn tại/đã ngừng hỗ trợ, 400 invalid argument, 429/500/503 quá tải...)
                // đều CHUYỂN SANG MODEL DỰ PHÒNG TIẾP THEO thay vì báo lỗi ngay – để phòng trường hợp Google âm thầm
                // ngừng hỗ trợ 1 model (như gemini-2.5-flash bị rút ngày 2026-12-10, trả về lỗi 404 hoặc 400 tuỳ lúc,
                // không rõ ràng để lọc theo status/message) mà vẫn còn model dự phòng dùng được.
                if (![429, 500, 503].includes(r.status) && r.status !== 401 && r.status !== 403) break;   // không phải quá tải -> thử model khác luôn, không lặp lại model này
                if (r.status === 401 || r.status === 403) throw loiCuoi;                                  // khóa API sai/hết quyền -> báo ngay, đổi model không ích gì
            }
        }
        if (!text) throw new Error((loiCuoi ? loiCuoi.message : 'Gemini không phản hồi') + ' (đã thử: ' + dsModel.join(', ') + ')');
    }
    let m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('AI không trả về dữ liệu đọc được.');
    let kq = JSON.parse(m[0]);
    // "raw" giữ nguyên đối tượng JSON gốc AI trả về – dùng cho những nơi gọi dkAiGoi() với một
    // prompt có cấu trúc trả về KHÁC với {gia_tri, model_may, ghi_chu} của trang đọc màn hình máy ép
    // (vd. OQC xưởng in đọc tờ báo cáo viết tay, trả về {ngay_kiem, rows: [...], ...} – xem js/tab-in.js).
    let tenKhuon = String((kq && kq.ten_khuon) || '').trim(), model = String((kq && kq.model_may) || '').trim();
    if (!dkLaModelMay(model, tenKhuon)) model = '';   // 28/12: AI từng lấy tên chương trình khuôn "4930-T02-01" làm model máy
    return { giaTri: (kq && kq.gia_tri) || {}, model, tenKhuon, ghiChu: (kq && kq.ghi_chu) || '', raw: kq };
}

// 17/12: soát kết quả AI trước khi điền (sửa trực tiếp giaTri). Trả về danh sách cảnh báo cho QC.
//  1) Bắn keo đọc NGƯỢC thứ tự cấp (cấp 1 = 0, cấp sau có số) -> tự đảo lại.
//  2) Chế độ kiểm: số "Bắn keo" trùng hàng ĐÓNG KHUÔN của bản chuẩn (ÁpL #1 #2 #3 ÁpT.) -> AI đọc nhầm khối,
//     bỏ toàn bộ số bắn keo AI đọc để QC nhập tay (sự cố M10 X2 · JAZ-PKW4930-T02-01 sáng 17/12).
// Model máy ép hợp lệ: bắt đầu bằng chữ (MA…, JU…, ZE…), có số, không giống mã khuôn (-T02-, Q58701-…), không trùng tên khuôn trên màn hình
function dkLaModelMay(model, tenKhuon) {
    let g = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!model || model.length > 30) return false;
    if (!/^[A-Za-z]{2,}/.test(model) || !/\d/.test(model)) return false;
    if (/-T\d{2}\b|^Q\d{4}|^JAZ|^H\d{2}-/i.test(model)) return false;
    if (tenKhuon && g(model) === g(tenKhuon)) return false;
    return true;
}
// Tên chương trình khuôn trên màn hình có khớp mã khuôn đang làm không (so theo cụm chữ số ≥ 3 ký tự)
function dkTenKhuonKhop(tenKhuon, mold) {
    let g = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let a = g(tenKhuon), b = g(mold);
    if (!a || !b) return true;   // không đọc được -> không cảnh báo
    if (a.includes(b) || b.includes(a)) return true;
    let cum = s => String(s || '').toUpperCase().split(/[^A-Z0-9]+/).filter(x => x.length >= 3 && /\d/.test(x));
    let cb = cum(mold);
    return cum(tenKhuon).some(x => cb.some(y => y === x || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))));
}
function dkMaKhuonDangMo(cheDo) {
    if (cheDo === 'kiem') return (typeof dkDangKiem !== 'undefined' && dkDangKiem && dkDangKiem.mold) || '';
    let tay = document.getElementById('dkCMold'), chon = document.getElementById('dkCMoldChon');
    return (tay && !tay.classList.contains('d-none') && tay.value.trim()) || (chon && chon.value && !/^__/.test(chon.value) ? chon.value : '')
        || (typeof dkDangSua !== 'undefined' && dkDangSua && dkDangSua.moldId) || '';
}
function dkAiKiemLai(gt, cheDo) {
    let cb = [];
    if (!gt || typeof gt !== 'object') return cb;
    // 29/12: AI chép số BẮN KEO sang BẢO ÁP (bản chuẩn M2/S0016N lưu bảo áp 1 = 115 / 11.9 = đúng số bắn keo #1; màn hình là 40 / 5.0)
    let baAp = dkSo(gt.ba_ap1), baTd = dkSo(gt.ba_td1);
    if (!isNaN(baAp) && !isNaN(baTd) && [1, 2, 3, 4].some(i => dkSo(gt['bk_ap' + i]) === baAp && dkSo(gt['bk_td' + i]) === baTd)) {
        Object.keys(gt).forEach(k => { if (/^ba_/.test(k)) delete gt[k]; });
        cb.push('AI chép số BẮN KEO sang BẢO ÁP (áp suất + tốc độ bảo áp 1 trùng y hệt 1 cấp bắn keo) → đã bỏ các số bảo áp AI đọc. ' +
            'Bảo áp là khối hàng 3 bên trái (hàng ÁpL./Tđộ/Tgian, cột #1 ngoài cùng bên phải) – nhập tay.');
    }
    let coBk = Object.keys(gt).some(k => /^bk_/.test(k));
    if (!coBk) return cb;
    // 28-29/12: AI lấy NHẦM số của khối ĐÓNG KHUÔN / MỞ KHUÔN (hàng trên cùng màn hình) cho BẮN KEO.
    // Nhận biết: phần lớn số bắn keo AI trả về trùng các số đóng/mở khuôn (đọc cùng lượt, hoặc trong bản chuẩn) mà lại khác chuẩn bắn keo.
    let ts = (cheDo === 'kiem' && typeof dkDangKiem !== 'undefined' && dkDangKiem && dkDangKiem.ck) ? (dkDangKiem.ck.std.ts || {}) : {};
    let c = id => dkSo(ts[id] && (typeof ts[id] === 'object' ? ts[id].c : ts[id]));
    let soKhuon = new Set();
    Object.keys(gt).forEach(k => { if (/^(dk|mk)_/.test(k)) { let v = dkSo(gt[k]); if (!isNaN(v) && v !== 0) soKhuon.add(v); } });
    Object.keys(ts).forEach(k => { if (/^(dk|mk)_/.test(k)) { let v = c(k); if (!isNaN(v) && v !== 0) soKhuon.add(v); } });
    let bkKeys = Object.keys(gt).filter(k => /^bk_(ap|td|vt)\d$/.test(k) && !isNaN(dkSo(gt[k])) && dkSo(gt[k]) !== 0);
    let trung = bkKeys.filter(k => soKhuon.has(dkSo(gt[k])) && dkSo(gt[k]) !== c(k)).length;
    if (bkKeys.length >= 3 && trung >= Math.max(3, Math.ceil(bkKeys.length * 0.6))) {
        Object.keys(gt).forEach(k => { if (/^bk_/.test(k)) delete gt[k]; });
        cb.boBk = true;
        cb.push('AI đã đọc NHẦM khối "ĐÓNG KHUÔN / MỞ KHUÔN" (hàng trên cùng màn hình) thành BẮN KEO → đã bỏ các số bắn keo AI đọc. ' +
            'QC nhập tay Bắn keo theo khối hàng 2 bên trái (cột "#6 … #1", cấp 1 = cột #1 ngoài cùng bên phải).');
        return cb;
    }
    if (dkBkBiDao(gt)) {
        let truoc = [1, 2, 3, 4].map(i => dkBkGiaTri(gt, 'ap', i));
        let moi = dkBkDaoLai(gt);
        Object.keys(gt).forEach(k => { if (/^bk_/.test(k)) delete gt[k]; });
        Object.assign(gt, moi);
        cb.push(`AI đọc Bắn keo NGƯỢC thứ tự cấp (áp suất cấp 1→4: ${truoc.map(v => isNaN(v) ? '–' : v).join('/')}) → đã tự sắp lại cho cấp 1 = cột #1. Đối chiếu lại màn hình máy.`);
    }
    return cb;
}

// Gộp 2 lượt đọc: giữ ô 2 lượt cùng số; ô chỉ 1 lượt có hoặc 2 lượt khác số -> bỏ (trả về trong lech)
function dkAiGop(g1, g2) {
    let gt = {}, lech = [];
    new Set(Object.keys(g1 || {}).concat(Object.keys(g2 || {}))).forEach(k => {
        let a = dkSo((g1 || {})[k]), b = dkSo((g2 || {})[k]);
        if (!isNaN(a) && !isNaN(b) && Math.abs(a - b) < 1e-9) gt[k] = a;
        else if (!isNaN(a) || !isNaN(b)) lech.push(k);
    });
    return { gt, lech };
}
async function dkAiChonAnh(input, cheDo) {
    let files = [...(input.files || [])].slice(0, 6);
    input.value = '';
    if (!files.length || !checkAuthOrAlert()) return;
    if (!dkAiCfg || !dkAiCfg.key) { alert('⚠️ Chưa cài khóa API cho AI đọc ảnh. Bấm "⚙️ Khóa AI" để cài (làm 1 lần).'); dkAiCaiDat(); return; }
    let tt = document.getElementById('dkAiTrangThai_' + cheDo);
    let bao = (t, mau) => { if (tt) { tt.textContent = t; tt.style.color = mau || ''; } };
    let oNhap = [...document.querySelectorAll(cheDo === 'chuan' ? '#dkChuanModalBody .dk-c' : '#dkKiemModalBody .dk-v')];
    let pids = new Set(oNhap.map(i => i.dataset.pid));
    let t0 = Date.now(), dem = null;
    try {
        bao(`⏳ Đang chuẩn bị ${files.length} ảnh...`);
        let tinPhu = '';
        dkAiBaoTien = t => { tinPhu = t; };
        dem = setInterval(() => bao(`⏳ AI (${dkAiCfg.loai} · ${dkAiCfg.model || ''}) đang đọc ${files.length} ảnh... ${Math.round((Date.now() - t0) / 1000)} giây` + (tinPhu ? ' · ' + tinPhu : '')), 1000);
        let anh = await Promise.all(files.map(dkAnhNen));
        if (cheDo === 'kiem' && typeof dkGiuAnhKiem === 'function') dkGiuAnhKiem(anh);   // 26/12: giữ ảnh để lưu cùng phiếu
        // 29/12: đọc 2 lượt song song, chỉ điền ô mà 2 lượt ra CÙNG số; ô lệch để trống cho QC nhập tay
        let cauHoi = dkAiPrompt(cheDo, pids);
        let [l1, l2] = await Promise.allSettled([dkAiGoi(anh, cauHoi), dkAiGoi(anh, cauHoi)]);
        if (l1.status !== 'fulfilled' && l2.status !== 'fulfilled') throw l1.reason || l2.reason;
        let kq, canhBao = [];
        if (l1.status === 'fulfilled' && l2.status === 'fulfilled') {
            let cb1 = dkAiKiemLai(l1.value.giaTri, cheDo), cb2 = dkAiKiemLai(l2.value.giaTri, cheDo);
            let gop = dkAiGop(l1.value.giaTri, l2.value.giaTri);
            kq = Object.assign({}, l1.value, { giaTri: gop.gt, model: l1.value.model === l2.value.model ? l1.value.model : '' });
            canhBao = cb1.concat(cb2.filter(x => !cb1.includes(x)));
            canhBao.boBk = cb1.boBk && cb2.boBk && !Object.keys(gop.gt).some(k => /^bk_/.test(k));
            if (gop.lech.length) canhBao.push(`AI đọc 2 lượt ra số KHÁC NHAU ở ${gop.lech.length} ô (${gop.lech.slice(0, 8).map(id => (dkThongSo(id) || {}).ten || id).join(', ')}${gop.lech.length > 8 ? '…' : ''}) → để trống, QC nhập tay theo màn hình máy (hoặc chụp lại rõ hơn).`);
        } else {
            kq = l1.status === 'fulfilled' ? l1.value : l2.value;
            canhBao = dkAiKiemLai(kq.giaTri, cheDo);
            canhBao.push('Chỉ đọc được 1 lượt (lượt còn lại lỗi mạng / quá tải) – không đối chiếu chéo được, soát kỹ từng ô.');
        }
        clearInterval(dem);
        let giay = Math.round((Date.now() - t0) / 1000);
        // 28/12: AI lấy nhầm khối ĐÓNG KHUÔN làm BẮN KEO -> tự đọc lại 1 lượt CHỈ khối bắn keo (thay vì bắt QC gõ tay ngay)
        if (canhBao.boBk) {
            let bkPids = new Set([...pids].filter(x => /^bk_/.test(x)));
            if (bkPids.size) {
                bao('⏳ AI lấy nhầm khối Đóng khuôn – đang đọc lại riêng khối Bắn keo…', '#f59e0b');
                try {
                    let kq2 = await dkAiGoi(anh, dkAiPrompt(cheDo, bkPids) + `

LƯỢT ĐỌC LẠI: lượt trước đã lấy NHẦM số của khối ĐÓNG KHUÔN (khối trên cùng bên trái, cột "#1 #2 #3 ÁpT. ÁpC.") cho bắn keo.
Lần này CHỈ đọc khối BẮN KEO = khối HÀNG THỨ 2 bên trái (biểu tượng trục vít tiến), tiêu đề cột "#6 #5 #4 #3 #2 #1" đánh số TỪ PHẢI SANG TRÁI.
Bỏ qua hoàn toàn khối trên cùng. Không chắc thì để trống, không trả về số.`);
                    let gt2 = {};
                    Object.keys(kq2.giaTri || {}).forEach(k => { if (/^bk_/.test(k)) gt2[k] = kq2.giaTri[k]; });
                    let cb2 = Object.keys(gt2).length ? dkAiKiemLai(gt2, cheDo) : [];
                    if (Object.keys(gt2).length && !cb2.boBk) {
                        Object.assign(kq.giaTri, gt2);
                        canhBao = canhBao.filter(x => !/NHẦM khối "ĐÓNG KHUÔN"/.test(x)).concat(cb2,
                            ['AI đã đọc lại riêng khối BẮN KEO (lượt đầu lấy nhầm khối Đóng khuôn) – đối chiếu kỹ các ô Bắn keo với màn hình máy.']);
                    }
                } catch (e) { console.warn('Đọc lại bắn keo lỗi:', e); }
            }
        }
        // 28/12: màn hình máy đang mở chương trình của KHUÔN KHÁC -> số đọc được là của khuôn đó, không dùng làm chuẩn / kiểm được
        let moldMo = dkMaKhuonDangMo(cheDo);
        let nhacTen = '';
        if (kq.tenKhuon && moldMo && !dkTenKhuonKhop(kq.tenKhuon, moldMo)) {
            nhacTen = (`Màn hình máy đang mở chương trình khuôn "${kq.tenKhuon}", KHÁC mã khuôn đang làm "${moldMo}". ` +
                `Các số AI đọc có thể là cài đặt của khuôn khác: báo kỹ thuật gọi đúng chương trình (hoặc đổi tên chương trình) rồi chụp lại. ` +
                (cheDo === 'chuan' ? 'Nếu xưởng vẫn dùng chung tên chương trình này cho khuôn đang làm thì bỏ qua.' : 'Đối chiếu kỹ trước khi lưu.'));
        }
        let n = 0;
        oNhap.forEach(i => {
            let v = dkSo(kq.giaTri[i.dataset.pid]);
            if (isNaN(v)) return;
            i.value = v; n++;
            i.style.outline = '2px solid #f59e0b';
            i.title = 'AI đọc từ ảnh – hãy đối chiếu lại';
            i.dataset.ai = '1';
            let nhom = i.closest('details'); if (nhom) nhom.open = true;
            if (cheDo === 'kiem') dkCapNhatDong(i);
        });
        // Model máy (chỉ ở bản chuẩn, ô còn trống và không bị khóa bởi MES)
        let oModel = cheDo === 'chuan' ? document.querySelector('#dkChuanModalBody .dk-info[data-info="model"]') : null;
        if (oModel && kq.model && !oModel.readOnly && !oModel.value.trim()) {
            oModel.value = kq.model; n++;
            oModel.style.outline = '2px solid #f59e0b'; oModel.title = 'AI đọc từ ảnh – hãy đối chiếu lại';
        }
        bao(n ? `✅ AI đã điền ${n} thông số sau ${giay} giây (ô viền vàng) – đối chiếu lại với màn hình máy trước khi lưu.` + (kq.ghiChu ? ' Ghi chú: ' + kq.ghiChu : '')
              : '⚠️ AI không đọc được thông số nào từ ảnh. ' + (kq.ghiChu || 'Chụp lại gần và rõ hơn.'), n ? '#10b981' : '#f59e0b');
        if (nhacTen) console.info("AI đọc tên chương trình (không cảnh báo – máy hay dùng lại tên chương trình cũ):", nhacTen);
        if (canhBao.length) {
            if (tt) tt.innerHTML += '<br><span style="color:#f59e0b">' + canhBao.map(x => '⚠️ ' + escapeHtml(x)).join('<br>') + '</span>';
            alert(canhBao.map(x => '⚠️ ' + x).join('\n\n'));
        }
    } catch (e) {
        clearInterval(dem);
        console.warn('AI đọc ảnh lỗi:', e);
        bao('❌ AI đọc ảnh lỗi: ' + (e && e.message), '#ef4444');
    }
}
