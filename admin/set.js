'use strict';

/* =====================================================================
   หน้าครู ส่วนที่ 2 (4b): Season + ชุดข้อสอบ
   ใช้ตัวช่วยจาก app.js (h, btn, api, rpc, shell, mount, showDialog, showBusy, handleErr ...)
   - บันทึกชุดพร้อมรายการข้อผ่าน exam_admin_save_set (ทรานแซกชันเดียว)
   - ชุดที่มีคนสอบแล้ว: แก้รายการข้อ/เวลาสอบ/season ไม่ได้ (ฐานข้อมูลบังคับ หน้าเว็บแค่ปิดปุ่มและอธิบาย)
   ===================================================================== */

/* ---------- วันที่ (ใช้เวลาไทยเสมอ ไม่ขึ้นกับเครื่องที่เปิด) ---------- */
function fmtDT(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('th-TH', {
      timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  } catch (e) { return String(iso); }
}
function toLocalInput(iso) {            // สำหรับช่อง datetime-local: "YYYY-MM-DDTHH:mm" เวลาไทย
  if (!iso) return '';
  try {
    const p = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(new Date(iso));
    return p.replace(' ', 'T');
  } catch (e) { return ''; }
}
function fromLocalInput(v) {            // ตีความค่าในช่องเป็นเวลาไทย (+07:00)
  return v ? v + ':00+07:00' : null;
}

function seasonState(s) {
  const now = Date.now();
  if (s.locked) return { t: 'ล็อกผลแล้ว', c: 'gray' };
  if (now < new Date(s.starts_at).getTime()) return { t: 'ยังไม่เริ่ม', c: 'gray' };
  if (now >= new Date(s.ends_at).getTime()) return { t: 'จบแล้ว (รอล็อกผล)', c: 'mini' };
  return { t: 'กำลังเปิด', c: '' };
}

function formRow(label, control, hint) {
  return h('div', { class: 'field' }, h('label', { class: 'lb', text: label }), control,
    hint ? h('div', { class: 'hint', text: hint }) : null);
}
function numInput(value, min, max, step, onInput) {
  const i = h('input', { type: 'number', value: String(value === null || value === undefined ? '' : value),
    min: String(min), max: String(max), step: String(step || 1) });
  i.oninput = function () { onInput(i.value); };
  return i;
}
function dtInput(value, onInput) {
  const i = h('input', { type: 'datetime-local', value: value || '' });
  i.oninput = function () { onInput(i.value); };
  i.onchange = i.oninput;
  return i;
}

/* =====================================================================
   Season
   ===================================================================== */
let SS = null;   // state ของตัวแก้ไข season

async function showSeasons(msg) {
  SS = null; SE = null;
  showBusy('กำลังโหลด season...');
  let rows;
  try { rows = await api('GET', 'exam_seasons?select=*,exam_sets(count)&order=starts_at.desc'); }
  catch (e) { hideBusy(); handleErr(e, 'โหลด season ไม่สำเร็จ'); return; }
  hideBusy();

  const body = h('div', null,
    msg ? h('div', { class: 'msgbox ok', text: msg }) : null,
    h('div', { class: 'toolbar' }, h('span', { class: 'grow' }), btn('primary', '+ สร้าง season', function () { openSeasonEditor(null); })));
  if (!rows.length) {
    body.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px', text: 'ยังไม่มี season กด "+ สร้าง season" เพื่อเริ่ม (Season ใช้กับชุด Mini Test เท่านั้น)' }));
  }
  rows.forEach(function (s) {
    const st = seasonState(s);
    const nSets = s.exam_sets && s.exam_sets[0] ? s.exam_sets[0].count : 0;
    body.appendChild(h('div', { class: 'qitem' },
      h('div', { class: 'qid', text: '#' + s.id }),
      h('div', { class: 'qmain' },
        h('div', { class: 'qsnip', text: s.name }),
        h('div', { class: 'hint', text: fmtDT(s.starts_at) + '  ถึง  ' + fmtDT(s.ends_at) }),
        h('div', { class: 'qmeta' },
          h('span', { class: 'tag ' + st.c, text: st.t }),
          h('span', { class: 'tag gray', text: 'ป้ายกินเวลา: เกิน ' + s.slow_factor + ' เท่า' }),
          h('span', { class: 'tag gray', text: 'คนขั้นต่ำ ' + s.min_people + ' คน' }),
          h('span', { class: 'tag gray', text: nSets + ' ชุด' }))),
      h('div', { class: 'qact h' },
        btn('ghost small', s.locked ? 'ดู' : 'แก้ไข', function () { openSeasonEditor(s); }),
        btn('ghost small', 'คะแนนทั้งหมด', function () { showSeasonScores(s); }),
        s.locked ? (function () {
          const b = btn('ghost small', 'ผู้ชนะ', function () { showWinners(s); });
          b.setAttribute('data-winners-season', String(s.id));
          return b;
        })() : null,
        btn('ghost small', s.locked ? 'ปลดล็อกผล' : 'ล็อกผล', function () { confirmSeasonLock(s); }),
        s.locked ? null : btn('ghost small', 'ลบ', function () { confirmDeleteSeason(s, nSets); }))));
  });
  if (body.insertBefore && body.firstChild) body.insertBefore(miniSwitchCard(), body.firstChild);
  mount(shell('seasons', body));
  paintPending(document);
}

function confirmDeleteSeason(s, nSets) {
  showDialog({
    icon: '🗑️', title: 'ลบ season',
    message: 'ลบ season "' + s.name + '" ?' + (nSets ? '\n\nชุดข้อสอบ ' + nSets + ' ชุดในนี้จะกลับไปเป็น "ยังไม่ผูก season" (ไม่ถูกลบ และนักเรียนจะไม่เห็นจนกว่าจะเลือกเข้า season ใหม่)\nถ้ามีคนสอบใน season นี้แล้ว จะลบไม่ได้' : ''),
    buttons: [
      { text: 'ไม่ลบ', cls: 'ghost', focus: true },
      { text: 'ลบ', cls: 'danger', onClick: async function () {
        showBusy('กำลังลบ...');
        try { await rpc('exam_admin_delete_season', { p_season_id: s.id }); }
        catch (e) { hideBusy(); handleErr(e, 'ลบไม่สำเร็จ'); return; }
        hideBusy();
        showSeasons();
      } }
    ]
  });
}

// ช่วงเวลาที่ชุด Mini Test เปิดจริง: ส่วนที่ซ้อนกันระหว่างช่วงของชุดกับช่วงของ season
function miniWindow(x) {
  if (!x || !x.season_id || !x.season_starts_at || !x.season_ends_at) return null;
  const ss = new Date(x.season_starts_at).getTime(), se = new Date(x.season_ends_at).getTime();
  const o = Math.max(new Date(x.opens_at).getTime(), ss);
  const c = Math.min(x.closes_at ? new Date(x.closes_at).getTime() : se, se);
  return { opens: new Date(o).toISOString(), closes: new Date(c).toISOString() };
}

async function openSeasonEditor(s) {
  showBusy('กำลังโหลด...');
  let sets;
  try { sets = await rpc('exam_admin_list_sets', {}); }
  catch (e) { hideBusy(); handleErr(e, 'โหลดรายการชุดข้อสอบไม่สำเร็จ'); return; }
  hideBusy();
  // ชุด Mini Test ที่เลือกเข้า season นี้ได้: ยังไม่ผูก season ใด หรือผูกกับ season นี้อยู่แล้ว
  const pool = (sets || []).filter(function (x) {
    return x.mode === 'arena' && (x.season_id === null || (s && x.season_id === s.id));
  });
  const mine = s ? pool.filter(function (x) { return x.season_id === s.id; }) : [];
  const base = {
    pool: pool, setIds: mine.map(function (x) { return x.id; }),
    frozen: mine.some(function (x) { return x.n_attempts_all > 0; }),   // มีคนสอบแล้ว: เพิ่ม/เอาชุดออกไม่ได้
    rendered: false
  };
  // เวลาเปิด/ปิดของแต่ละชุด (ช่องว่าง = ตามช่วง season) แสดงค่าเฉพาะที่ตั้งเองไว้
  base.sched = {};
  mine.forEach(function (x) {
    const sMs = new Date(s.starts_at).getTime(), eMs = new Date(s.ends_at).getTime();
    const o = new Date(x.opens_at).getTime();
    const c = x.closes_at ? new Date(x.closes_at).getTime() : null;
    base.sched[x.id] = {
      opens: Math.abs(o - sMs) < 60000 ? '' : toLocalInput(x.opens_at),
      closes: (c === null || c >= eMs - 59999) ? '' : toLocalInput(x.closes_at)
    };
  });
  SS = Object.assign(base, s ? {
    id: s.id, locked: !!s.locked, name: s.name, starts: toLocalInput(s.starts_at), ends: toLocalInput(s.ends_at),
    slow: s.slow_factor, min: s.min_people, dirty: false
  } : {
    id: null, locked: false, name: '', starts: toLocalInput(new Date().toISOString()), ends: '', slow: 2, min: 5, dirty: false
  });
  renderSeasonEditor();
}

// กล่อง "ชุดข้อสอบที่ใช้ใน season นี้" (chips + ตัวเลือกเพิ่มชุด)
function seasonSetsBox() {
  const ss = SS;
  if (!ss.sched) ss.sched = {};
  const readOnly = ss.locked || ss.frozen;
  const byId = {};
  ss.pool.forEach(function (x) { byId[x.id] = x; });

  const chips = h('div', { style: 'display:flex;flex-direction:column;gap:10px;margin:6px 0 10px' });
  if (!ss.setIds.length) {
    chips.appendChild(h('div', { class: 'hint', text: 'ยังไม่ได้เลือกชุด นักเรียนจะยังไม่เห็นข้อสอบของ season นี้' }));
  }
  ss.setIds.forEach(function (id) {
    const x = byId[id];
    if (!x) return;
    if (!ss.sched[id]) ss.sched[id] = { opens: '', closes: '' };
    const sc = ss.sched[id];
    const hasAtt = x.n_attempts_all > 0;
    const rm = h('button', { type: 'button', 'aria-label': 'เอา ' + x.name + ' ออก', text: '×',
      style: 'border:0;background:transparent;font-size:18px;line-height:1;padding:0 2px;cursor:' + (readOnly ? 'default' : 'pointer') });
    rm.disabled = readOnly;
    rm.onclick = function () {
      ss.setIds = ss.setIds.filter(function (v) { return v !== id; });
      delete ss.sched[id];
      ss.dirty = true; renderSeasonEditor();
    };
    const opens = dtInput(sc.opens, function (v) { sc.opens = v; ss.dirty = true; });
    const closes = dtInput(sc.closes, function (v) { sc.closes = v; ss.dirty = true; });
    if (ss.locked) { opens.disabled = closes.disabled = true; }
    if (hasAtt) { opens.disabled = true; }
    chips.appendChild(h('div', { style: 'border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px' },
      h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' },
        h('b', { text: x.name }),
        h('span', { class: 'hint', text: x.duration_minutes + ' นาที · ' + x.n_questions + ' ข้อ' }), rm),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;align-items:center' },
        h('label', { class: 'hint', text: 'เปิด' }), opens,
        h('label', { class: 'hint', text: 'ปิด' }), closes),
      h('div', { class: 'hint', style: 'margin-top:4px', text: hasAtt
        ? 'มีคนสอบชุดนี้แล้ว: เลื่อนเวลาเปิดไม่ได้ และร่นเวลาปิดไม่ได้ (ขยายได้)'
        : 'เว้นว่าง = ตามช่วง season (เปิดตั้งแต่วันเริ่ม ปิดที่วันจบ) เวลาปิด = เวลาที่ทุกคนต้องทำเสร็จ' })));
  });

  const box = h('div', null, chips);
  if (!readOnly) {
    const free = ss.pool.filter(function (x) { return ss.setIds.indexOf(x.id) < 0; });
    const sel = h('select', { 'aria-label': 'เลือกชุดข้อสอบ' },
      [h('option', { value: '', text: free.length ? '(เลือกชุดที่จะเพิ่ม)' : '(ไม่มีชุด Mini Test ที่ว่างอยู่)' })].concat(
        free.map(function (x) {
          const o = h('option', { value: String(x.id),
            text: x.name + ' · ' + x.duration_minutes + ' นาที · ' + (x.n_questions ? x.n_questions + ' ข้อ' : 'ยังไม่มีข้อ') });
          if (!x.n_questions) o.disabled = true;
          return o;
        })));
    const add = btn('ghost small', '+ เพิ่มชุด', function () {
      if (!sel.value) return;
      ss.setIds.push(Number(sel.value));
      ss.sched[Number(sel.value)] = { opens: '', closes: '' };
      ss.dirty = true; renderSeasonEditor();
    });
    box.appendChild(h('div', { class: 'toolbar' }, sel, add));
  }
  return box;
}

function renderSeasonEditor() {
  const ss = SS;
  const dis = ss.locked;
  const name = h('input', { type: 'text', value: ss.name, placeholder: 'เช่น Season 1 (ธ.ค.)' });
  name.oninput = function () { ss.name = name.value; ss.dirty = true; };
  if (dis) { name.disabled = true; }
  const starts = dtInput(ss.starts, function (v) { ss.starts = v; ss.dirty = true; });
  const ends = dtInput(ss.ends, function (v) { ss.ends = v; ss.dirty = true; });
  const slow = numInput(ss.slow, 1.1, 20, 0.1, function (v) { ss.slow = v; ss.dirty = true; });
  const min = numInput(ss.min, 1, 1000, 1, function (v) { ss.min = v; ss.dirty = true; });
  if (dis) { starts.disabled = ends.disabled = slow.disabled = min.disabled = true; }

  const msg = h('div', { id: 'ssMsg' });
  const save = btn('primary', 'บันทึก', async function () {
    const err = validateSeason();
    if (err) { msg.className = 'msgbox err'; msg.textContent = err; return; }
    showBusy('กำลังบันทึก...');
    try {
      await rpc('exam_admin_save_season', {
        p_season_id: ss.id, p_name: ss.name.trim(), p_starts: fromLocalInput(ss.starts),
        p_ends: fromLocalInput(ss.ends), p_slow: Number(ss.slow), p_min: Number(ss.min),
        p_set_ids: ss.setIds,
        p_set_schedule: ss.setIds.map(function (id) {
          const sc = ss.sched[id] || { opens: '', closes: '' };
          return { id: id, opens_at: sc.opens ? fromLocalInput(sc.opens) : null, closes_at: sc.closes ? fromLocalInput(sc.closes) : null };
        })
      });
    } catch (e) {
      hideBusy();
      if (isAuthError(e)) { handleErr(e); return; }
      msg.className = 'msgbox err'; msg.textContent = 'บันทึกไม่สำเร็จ: ' + e.message;
      return;
    }
    hideBusy();
    ss.dirty = false;
    showSeasons();
  });

  const back = btn('ghost small', '‹ กลับรายการ season', function () {
    if (ss.dirty) {
      showDialog({ icon: '❓', title: 'ยังไม่ได้บันทึก', message: 'การแก้ไขที่ยังไม่บันทึกจะหายไป ต้องการออกไหม?',
        buttons: [{ text: 'อยู่ต่อ', cls: 'ghost', focus: true }, { text: 'ออก', cls: 'danger', onClick: function () { ss.dirty = false; showSeasons(); } }] });
    } else { showSeasons(); }
  });

  mount(h('div', { class: 'wrap' },
    h('div', { class: 'topbar' }, back, h('div', { class: 'who', text: 'เข้าสู่ระบบ: ' + (SESS ? SESS.user.email : '') })),
    h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { text: ss.id ? 'แก้ season #' + ss.id : 'สร้าง season ใหม่' }),
      dis ? h('div', { class: 'msgbox info', text: 'season นี้ล็อกผลแล้ว แก้ไขไม่ได้' }) : null,
      formRow('ชื่อ season', name),
      formRow('ชุดข้อสอบที่ใช้', seasonSetsBox(),
        ss.frozen ? 'มีคนสอบใน season นี้แล้ว เพิ่มหรือเอาชุดออกไม่ได้ (อันดับรวมต้องสอบครบทุกชุด)'
                  : 'นักเรียนเห็นชุดนี้เมื่อชุดอยู่ใน season แล้ว ตั้งวัน-เวลาเปิด/ปิดของแต่ละชุดแยกกันได้ (เช่น Test A วันพุธ, Test B วันพฤหัส) ชุดหนึ่งอยู่ได้ season เดียว'),
      formRow('วันเริ่ม (เวลาไทย)', starts, 'นักเรียนเริ่มสอบชุด Mini Test ของ season นี้ได้ตั้งแต่เวลานี้'),
      formRow('วันจบ (เวลาไทย)', ends, 'ระบบไม่ให้เริ่มสอบถ้าเวลาที่เหลือของ season น้อยกว่าเวลาสอบของชุด (ทุกรอบจบก่อน season จบ)'),
      formRow('ป้าย "ข้อนี้กินเวลานานเกิน X เท่า" ค่า X', slow, 'เทียบกับเวลาเฉลี่ยของคนที่ตอบถูกข้อนั้น (ค่าเริ่มต้น 2)'),
      formRow('จำนวนคนขั้นต่ำก่อนแสดงสถิติ', min, 'ต่ำกว่านี้จะไม่แสดงเวลาเฉลี่ย ป้ายกินเวลา และเปอร์เซ็นไทล์ (ค่าเริ่มต้น 5)'),
      ss.id ? h('div', { class: 'hint', style: 'margin-top:8px', text: 'ถ้ามีคนสอบใน season นี้แล้ว จะเปลี่ยนวันเริ่มหรือร่นวันจบไม่ได้ (ขยายวันจบออกไปได้) ส่วนเกณฑ์ป้ายกินเวลาและจำนวนคนขั้นต่ำเปลี่ยนได้ และมีผลกับการแสดงผลของรอบที่ผ่านมาด้วย' }) : null),
    msg,
    dis ? null : h('div', { class: 'savebar' }, save)), !!ss.rendered);
  ss.rendered = true;
}

function validateSeason() {
  const ss = SS;
  if (!ss.name.trim()) return 'กรุณาตั้งชื่อ season';
  if (!ss.starts || !ss.ends) return 'กรุณาระบุวันเริ่มและวันจบ';
  if (fromLocalInput(ss.ends) <= fromLocalInput(ss.starts)) return 'วันจบต้องหลังวันเริ่ม';
  const sMs = new Date(fromLocalInput(ss.starts)).getTime(), eMs = new Date(fromLocalInput(ss.ends)).getTime();
  for (let k = 0; k < ss.setIds.length; k++) {
    const x = ss.pool.filter(function (v) { return v.id === ss.setIds[k]; })[0];
    const sc = ss.sched[ss.setIds[k]] || { opens: '', closes: '' };
    if (!x) continue;
    const o = sc.opens ? new Date(fromLocalInput(sc.opens)).getTime() : sMs;
    const c = sc.closes ? new Date(fromLocalInput(sc.closes)).getTime() : eMs;
    if (o < sMs) return 'เวลาเปิดของ ' + x.name + ' ต้องไม่ก่อนวันเริ่ม season';
    if (c > eMs) return 'เวลาปิดของ ' + x.name + ' ต้องไม่เลยวันจบ season';
    if (c <= o) return 'เวลาปิดของ ' + x.name + ' ต้องหลังเวลาเปิด';
    if (c - o < x.duration_minutes * 60000) return 'ช่วงเวลาของ ' + x.name + ' สั้นกว่าเวลาสอบ (' + x.duration_minutes + ' นาที)';
  }
  const slow = Number(ss.slow), min = Number(ss.min);
  if (!(slow > 1) || slow > 20) return 'เกณฑ์ป้ายกินเวลาต้องมากกว่า 1 เท่า (และไม่เกิน 20)';
  if (!(min >= 1) || min > 1000 || Math.floor(min) !== min) return 'จำนวนคนขั้นต่ำต้องเป็นจำนวนเต็ม 1 ถึง 1000';
  return '';
}

/* =====================================================================
   ชุดข้อสอบ
   ===================================================================== */
let SE = null;   // state ของตัวแก้ไขชุด

let SETS_SUB = 'arena';   // แท็บในหน้าชุดข้อสอบ: 'arena' = Mini Test, 'practice' = ฝึก
let SETS_ROWS = [];

function segBtn(active, text, onclick) {
  return h('button', { type: 'button', role: 'tab', class: 'seg-b' + (active ? ' active' : ''), text: text, onclick: onclick });
}

function setCard(s, inGroup) {
  const isMini = s.mode === 'arena';
  return h('div', { class: 'qitem' },
    h('div', { class: 'qid', text: '#' + s.id }),
    h('div', { class: 'qmain' },
      h('div', { class: 'qsnip', text: s.name }),
      isMini
        ? h('div', { class: 'hint', text: s.season_id
            ? 'เปิด ' + fmtDT(miniWindow(s).opens) + '  ถึง  ' + fmtDT(miniWindow(s).closes)
            : 'ยังไม่ผูก season — นักเรียนยังไม่เห็นชุดนี้ (ไปเลือกชุดนี้ที่แท็บ Season)' })
        : h('div', { class: 'hint', text: 'เปิด ' + fmtDT(s.opens_at) + (s.closes_at ? '  ปิด ' + fmtDT(s.closes_at) : '  (ไม่กำหนดวันปิด)') }),
      h('div', { class: 'qmeta' },
        h('span', { class: 'tag gray', text: s.duration_minutes + ' นาที' }),
        h('span', { class: 'tag gray', text: s.n_questions + ' ข้อ' }),
        isMini && !s.season_id ? h('span', { class: 'tag mini', text: 'ยังไม่ผูก season' }) : null,
        isMini && !inGroup && s.season_name ? h('span', { class: 'tag gray', text: 'Season: ' + s.season_name }) : null,
        !isMini ? h('span', { class: 'tag gray', text: 'ฝึกได้ ' + s.practice_attempts_allowed + ' รอบ' }) : null,
        s.n_attempts_all > 0 ? h('span', { class: 'tag', text: 'มีคนสอบแล้ว ' + s.n_attempts + ' รอบ' }) : null,
        s.n_questions === 0 ? h('span', { class: 'tag mini', text: 'ยังไม่มีข้อ (นักเรียนเริ่มสอบไม่ได้)' }) : null)),
    h('div', { class: 'qact h' },
      btn('ghost small', 'แก้ไข', function () { openSetEditor(s.id); }),
      btn('ghost small', 'ผู้สอบ', function () { showAttempts(s); }),
      btn('ghost small', 'ทำสำเนา', function () { openSetEditor(null, null, s.id); }),
      btn('ghost small', 'ลบ', function () { confirmDeleteSet(s); })));
}

function drawSets() {
  const rows = SETS_ROWS;
  const nMini = rows.filter(function (r) { return r.mode === 'arena'; }).length;
  const nPrac = rows.length - nMini;
  const seg = h('div', { class: 'seg', role: 'tablist' },
    segBtn(SETS_SUB === 'arena', MINI_NAME + ' (' + nMini + ')', function () { SETS_SUB = 'arena'; drawSets(); }),
    segBtn(SETS_SUB === 'practice', 'ฝึก (' + nPrac + ')', function () { SETS_SUB = 'practice'; drawSets(); }));
  const body = h('div', null,
    h('div', { class: 'toolbar' }, seg, h('span', { class: 'grow' }),
      btn('primary', '+ สร้างชุดข้อสอบ', function () { openSetEditor(null, null, null, SETS_SUB); })));

  const list = rows.filter(function (r) { return r.mode === SETS_SUB; });
  if (!list.length) {
    body.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px',
      text: 'ยังไม่มีชุด' + (SETS_SUB === 'arena' ? ' ' + MINI_NAME : 'ฝึก') + ' กด \"+ สร้างชุดข้อสอบ\" เพื่อเริ่ม' }));
  } else if (SETS_SUB === 'arena') {
    // Mini Test: จัดกลุ่มตาม season
    const groups = [];
    const idx = {};
    list.forEach(function (r) {
      const k = r.season_id ? 's' + r.season_id : 'none';
      if (idx[k] === undefined) {
        idx[k] = groups.length;
        groups.push({ name: r.season_id ? 'Season: ' + r.season_name : 'ยังไม่ผูก season (นักเรียนยังไม่เห็น)', none: !r.season_id, rows: [] });
      }
      groups[idx[k]].rows.push(r);
    });
    groups.sort(function (a, b) { return (a.none ? 0 : 1) - (b.none ? 0 : 1); });   // กลุ่มที่ยังไม่ผูก season ขึ้นก่อน
    groups.forEach(function (g) {
      body.appendChild(h('div', { class: 'hint', style: 'margin:18px 4px 0;font-weight:700', text: g.name + '  •  ' + g.rows.length + ' ชุด' }));
      g.rows.forEach(function (r) { body.appendChild(setCard(r, true)); });
    });
  } else {
    list.forEach(function (r) { body.appendChild(setCard(r, false)); });
  }
  if (body.insertBefore && body.firstChild) body.insertBefore(miniSwitchCard(), body.firstChild);
  mount(shell('sets', body));
}

async function showSets() {
  SS = null; SE = null;
  showBusy('กำลังโหลดชุดข้อสอบ...');
  try { SETS_ROWS = await rpc('exam_admin_list_sets', {}); }
  catch (e) { hideBusy(); handleErr(e, 'โหลดชุดข้อสอบไม่สำเร็จ'); return; }
  hideBusy();
  drawSets();
}

function confirmDeleteSet(s) {
  showDialog({
    icon: '🗑️', title: 'ลบชุดข้อสอบ',
    message: 'ลบชุด "' + s.name + '" ?\n(ข้อสอบในคลังไม่ถูกลบ)' +
      (s.n_attempts_all > 0
        ? (s.mode === 'practice'
            ? '\n\nชุดนี้มี ' + s.n_attempts_all + ' รอบสอบ จะถูกลบถาวรพร้อมประวัติการสอบทั้งหมดของนักเรียน กู้คืนไม่ได้'
            : '\n\nชุดนี้มีคนสอบแล้ว ลบไม่ได้')
        : ''),
    buttons: [
      { text: 'ไม่ลบ', cls: 'ghost', focus: true },
      { text: 'ลบ', cls: 'danger', onClick: async function () {
        showBusy('กำลังลบ...');
        try { await rpc('exam_admin_delete_set', { p_set_id: s.id }); }
        catch (e) { hideBusy(); handleErr(e, 'ลบไม่สำเร็จ'); return; }
        hideBusy();
        showSets();
      } }
    ]
  });
}

function blankSet() {
  return {
    id: null, mode: 'practice', name: '', seasonId: null, duration: 35,
    opens: toLocalInput(new Date().toISOString()), closes: '', allowed: 3,
    items: [], nAttempts: 0, nAll: 0, seasons: [], dirty: false, msg: null, rendered: false
  };
}

async function openSetEditor(id, msg, copyFromId, newMode) {
  showBusy('กำลังโหลด...');
  const srcId = id || copyFromId || null;
  let setRows, listRows, vers = [];
  try {
    if (srcId) {
      setRows = await api('GET', 'exam_sets?id=eq.' + encodeURIComponent(srcId) +
        '&select=*,exam_set_questions(q_order,question_version_id,exam_question_versions(id,version_no,qtype,body,question_id))' +
        '&exam_set_questions.order=q_order');
      listRows = id ? await rpc('exam_admin_list_sets', {}) : [];
    }
  } catch (e) { hideBusy(); handleErr(e, 'โหลดไม่สำเร็จ'); return; }

  const se = blankSet();
  if (!srcId && newMode) se.mode = newMode;   // สร้างใหม่จากแท็บไหน ใช้โหมดของแท็บนั้นเป็นค่าเริ่มต้น
  if (srcId) {
    if (!setRows || !setRows.length) { hideBusy(); handleErr(new Error('ไม่พบชุดข้อสอบนี้'), 'โหลดไม่สำเร็จ'); return; }
    const r = setRows[0];
    se.mode = r.mode;
    se.name = r.name;
    se.seasonId = id ? r.season_id : null;    // ทำสำเนา = ชุดใหม่ ยังไม่ผูก season
    se.duration = r.duration_minutes;
    se.opens = toLocalInput(r.opens_at);
    se.closes = toLocalInput(r.closes_at);
    se.allowed = r.practice_attempts_allowed;
    se.items = (r.exam_set_questions || []).map(function (q) {
      const v = Array.isArray(q.exam_question_versions) ? q.exam_question_versions[0] : q.exam_question_versions;
      return { qv: q.question_version_id, qid: v ? v.question_id : null, vno: v ? v.version_no : 0,
               qtype: v ? v.qtype : '', body: v ? v.body : '', maxNo: v ? v.version_no : 0 };
    });
    if (id) {
      se.id = id;
      const info = (listRows || []).filter(function (x) { return x.id === id; })[0];
      if (info) {
        se.nAttempts = info.n_attempts; se.nAll = info.n_attempts_all;
        se.seasonName = info.season_name;
        const w = miniWindow(info);
        se.winOpens = w ? w.opens : null; se.winCloses = w ? w.closes : null;
      }
    } else {
      se.name = se.name + ' (สำเนา)';
      se.dirty = true;
    }
    // เวอร์ชันล่าสุดของแต่ละข้อ (เพื่อแจ้งเตือนว่ามีเวอร์ชันใหม่กว่า)
    const qids = se.items.map(function (i) { return i.qid; }).filter(function (x) { return x !== null; });
    if (qids.length) {
      try {
        vers = await api('GET', 'exam_question_versions?select=id,question_id,version_no&question_id=in.(' + qids.join(',') + ')');
      } catch (e) { vers = []; }
      se.items.forEach(function (it) {
        vers.forEach(function (v) {
          if (v.question_id === it.qid && v.version_no > it.maxNo) { it.maxNo = v.version_no; it.latestId = v.id; }
        });
      });
    }
  }
  hideBusy();
  se.msg = msg || null;
  SE = se;
  renderSetEditor();
}

function setMsgBox(text, cls) {
  const m = $('seMsg');
  if (!m) return;
  m.className = text ? 'msgbox ' + (cls || 'info') : '';
  m.textContent = text || '';
}

function renderSetEditor() {
  const se = SE;
  const isNew = se.id === null;
  const locked = se.nAll > 0;                       // มีรอบสอบแล้ว (รวมรอบที่ไม่นับ)
  const isMini = se.mode === 'arena';
  const dirty = function () { se.dirty = true; };

  // --- โหมด ---
  let modeBox;
  if (isNew) {
    const mk = function (val, title, sub) {
      const r = h('input', { type: 'radio', name: 'mode', value: val });
      r.checked = se.mode === val;
      r.onchange = function () {
        if (se.items.length && se.mode !== val) {
          showDialog({ icon: '⚠️', title: 'เปลี่ยนโหมดไม่ได้ขณะมีข้อในชุด',
            message: 'ข้อฝึกและข้อ ' + MINI_NAME + ' ปนกันไม่ได้ ต้องเอาข้อทั้งหมดออกจากชุดก่อนจึงจะเปลี่ยนโหมดได้',
            buttons: [{ text: 'ตกลง', cls: 'primary' }] });
          r.checked = false;
          renderSetEditor();
          return;
        }
        se.mode = val; dirty(); renderSetEditor();
      };
      return h('label', { class: 'pool-opt' }, r, h('span', null, title, h('small', { text: sub })));
    };
    modeBox = h('div', null,
      h('div', { class: 'pools' }, mk('practice', 'ชุดฝึก', 'ทำได้หลายรอบ ไม่มีอันดับ'),
        mk('arena', 'ชุด ' + MINI_NAME, 'สอบได้ 1 ครั้ง มีสถิติ (นักเรียนเห็นเมื่อถูกเลือกเข้า season)')),
      h('div', { class: 'hint', style: 'margin-top:6px', text: '⚠ เลือกแล้วเปลี่ยนทีหลังไม่ได้' }));
  } else {
    modeBox = h('div', null,
      h('span', { class: 'tag' + (isMini ? ' mini' : ''), text: isMini ? 'ชุด ' + MINI_NAME : 'ชุดฝึก' }),
      h('span', { class: 'hint', text: '  (เปลี่ยนไม่ได้)  ชุด #' + se.id }));
  }

  // --- ช่องกรอก ---
  const name = h('input', { type: 'text', value: se.name, placeholder: isMini ? 'เช่น Mini Test 1 (Module 2)' : 'เช่น ชุดฝึก Algebra 1' });
  name.oninput = function () { se.name = name.value; dirty(); };

  let seasonField = null;
  if (isMini) {
    seasonField = formRow('Season',
      h('div', null, se.seasonId
        ? h('span', { class: 'tag', text: se.seasonName || ('#' + se.seasonId) })
        : h('span', { class: 'tag mini', text: 'ยังไม่ผูก season' })),
      se.seasonId
        ? 'เปิด ' + fmtDT(se.winOpens) + '  ถึง  ' + fmtDT(se.winCloses) + ' (ตั้งวัน-เวลาของแต่ละชุดที่แท็บ Season)'
        : 'นักเรียนยังไม่เห็นชุดนี้ ไปที่แท็บ Season แล้วเลือกชุดนี้เข้า season ก่อน');
  }

  const duration = numInput(se.duration, 1, 600, 1, function (v) { se.duration = v; dirty(); });
  if (locked) duration.disabled = true;
  const opens = dtInput(se.opens, function (v) { se.opens = v; dirty(); });
  const closes = dtInput(se.closes, function (v) { se.closes = v; dirty(); });
  const allowed = isMini ? null : numInput(se.allowed, 0, 100, 1, function (v) { se.allowed = v; dirty(); });

  // --- รายการข้อ ---
  const itemsBox = h('div', null);
  if (!se.items.length) {
    itemsBox.appendChild(h('div', { class: 'hint', style: 'margin-top:8px', text: 'ยังไม่มีข้อในชุด กด "+ เพิ่มข้อจากคลัง"' }));
  }
  se.items.forEach(function (it, i) {
    const up = btn('ghost small', '↑', function () { moveItem(i, -1); });
    const down = btn('ghost small', '↓', function () { moveItem(i, 1); });
    up.disabled = locked || i === 0;
    down.disabled = locked || i === se.items.length - 1;
    const rm = btn('ghost small', 'เอาออก', function () { se.items.splice(i, 1); dirty(); renderSetEditor(); });
    rm.disabled = locked;
    const newer = !locked && it.maxNo > it.vno && it.latestId;
    itemsBox.appendChild(h('div', { class: 'crow' },
      h('div', { class: 'letter', text: String(i + 1) }),
      h('div', { class: 'cbody' },
        h('div', { class: 'qsnip', text: snippet(it.body, 110) }),
        h('div', { class: 'qmeta' },
          h('span', { class: 'tag gray', text: '#' + it.qid + ' v' + it.vno }),
          h('span', { class: 'tag gray', text: TYPE_LABEL[it.qtype] || it.qtype }),
          it.maxNo > it.vno ? h('span', { class: 'tag mini', text: 'มีเวอร์ชันใหม่กว่า v' + it.maxNo }) : null),
        newer ? h('div', { style: 'margin-top:6px' }, btn('ghost small', 'ใช้เวอร์ชันล่าสุด (v' + it.maxNo + ')', function () {
          it.qv = it.latestId; it.vno = it.maxNo; dirty(); renderSetEditor();
        })) : null),
      h('div', { class: 'qact' }, up, down, rm)));
  });
  const addBtn = btn('ghost', '+ เพิ่มข้อจากคลัง', openPicker);
  addBtn.disabled = locked;

  const save = btn('primary', 'บันทึกชุดข้อสอบ', saveSet);
  const back = btn('ghost small', '‹ กลับรายการชุด', function () {
    if (se.dirty) {
      showDialog({ icon: '❓', title: 'ยังไม่ได้บันทึก', message: 'การแก้ไขที่ยังไม่บันทึกจะหายไป ต้องการออกไหม?',
        buttons: [{ text: 'อยู่ต่อ', cls: 'ghost', focus: true }, { text: 'ออก', cls: 'danger', onClick: function () { se.dirty = false; showSets(); } }] });
    } else { showSets(); }
  });

  const root = h('div', { class: 'wrap' },
    h('div', { class: 'topbar' }, back, h('div', { class: 'who', text: 'เข้าสู่ระบบ: ' + (SESS ? SESS.user.email : '') })),
    h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { text: isNew ? 'สร้างชุดข้อสอบ' : 'แก้ชุด #' + se.id }),
      locked ? h('div', { class: 'msgbox info', text: 'ชุดนี้มีคนสอบแล้ว (' + se.nAttempts + ' รอบ) แก้รายการข้อและเวลาสอบไม่ได้ เพื่อให้คะแนนและอันดับเทียบกันได้ ถ้าต้องการเปลี่ยน ให้ "ทำสำเนา" เป็นชุดใหม่ ส่วนชื่อ' + (isMini ? '' : ' วันเปิด/ปิด และจำนวนรอบฝึก') + ' ยังแก้ได้' }) : null,
      formRow('โหมด', modeBox),
      formRow('ชื่อชุด', name),
      seasonField,
      formRow('เวลาสอบ (นาที)', duration, locked ? 'ชุดนี้มีคนสอบแล้ว เปลี่ยนเวลาสอบไม่ได้ (ถ้าต้องการ ให้ทำสำเนาเป็นชุดใหม่)' : 'Digital SAT Math แต่ละ module = 35 นาที'),
      isMini ? null : formRow('วันเปิด (เวลาไทย)', opens),
      isMini ? null : formRow('วันปิด (เวลาไทย, ไม่บังคับ)', closes, 'เว้นว่างไว้ = ไม่ปิด'),
      allowed ? formRow('จำนวนรอบฝึกที่ทำได้', allowed, 'ครูปลดล็อกเพิ่มรายคนได้ภายหลัง (ค่าเริ่มต้น 3)') : null),
    h('div', { class: 'card' },
      h('h3', { text: 'ข้อในชุด (' + se.items.length + ' ข้อ) — ' + (isMini ? 'เลือกได้เฉพาะข้อ ' + MINI_NAME : 'เลือกได้เฉพาะข้อฝึก') }),
      itemsBox,
      h('div', { style: 'margin-top:10px' }, addBtn)),
    h('div', { id: 'seMsg' }),
    h('div', { class: 'savebar' }, save));
  mount(root, !!se.rendered);
  se.rendered = true;
  if (se.msg) { setMsgBox(se.msg.text, se.msg.cls); se.msg = null; }
}

function moveItem(i, d) {
  const j = i + d;
  if (j < 0 || j >= SE.items.length) return;
  const t = SE.items[i]; SE.items[i] = SE.items[j]; SE.items[j] = t;
  SE.dirty = true;
  renderSetEditor();
}

function validateSet() {
  const se = SE;
  if (!se.name.trim()) return 'กรุณาตั้งชื่อชุด';
  const d = Number(se.duration);
  if (!(d >= 1) || d > 600 || Math.floor(d) !== d) return 'เวลาสอบต้องเป็นจำนวนเต็ม 1 ถึง 600 นาที';
  if (se.mode === 'practice') {
    if (!se.opens) return 'กรุณาระบุวันเปิด';
    if (se.closes && fromLocalInput(se.closes) <= fromLocalInput(se.opens)) return 'วันปิดต้องหลังวันเปิด';
    const a = Number(se.allowed);
    if (!(a >= 0) || a > 100 || Math.floor(a) !== a) return 'จำนวนรอบฝึกต้องเป็นจำนวนเต็ม 0 ถึง 100';
  }
  return '';
}

async function saveSet(forceEmpty) {
  const err = validateSet();
  if (err) { setMsgBox(err, 'err'); return; }
  if (!SE.items.length && forceEmpty !== true) {
    showDialog({ icon: '❓', title: 'ชุดนี้ยังไม่มีข้อ', message: 'นักเรียนจะเริ่มสอบชุดนี้ไม่ได้จนกว่าจะมีข้อ ต้องการบันทึกเลยไหม?',
      buttons: [{ text: 'กลับไปเพิ่มข้อ', cls: 'ghost', focus: true }, { text: 'บันทึกเลย', cls: 'primary', onClick: function () { saveSet(true); } }] });
    return;
  }
  setMsgBox('');
  showBusy('กำลังบันทึก...');
  const se = SE;
  let res;
  try {
    res = await rpc('exam_admin_save_set', {
      p_set_id: se.id, p_name: se.name.trim(), p_mode: se.id === null ? se.mode : null,
      p_season_id: null,    // ผูก season ทำที่หน้า Season เท่านั้น (ฝั่งฐานข้อมูลคงค่าเดิมไว้)
      p_duration: Number(se.duration),
      p_opens_at: se.mode === 'practice' ? fromLocalInput(se.opens) : null,
      p_closes_at: se.mode === 'practice' ? fromLocalInput(se.closes) : null,
      p_allowed: se.mode === 'practice' ? Number(se.allowed) : 0,
      p_version_ids: se.items.map(function (i) { return i.qv; })
    });
  } catch (e) {
    hideBusy();
    if (isAuthError(e)) { handleErr(e); return; }
    setMsgBox('บันทึกไม่สำเร็จ: ' + e.message, 'err');
    return;
  }
  hideBusy();
  se.dirty = false;
  if (se.id === null) se.id = res.set_id;    // ถ้าโหลดซ้ำไม่สำเร็จ การบันทึกครั้งต่อไปจะแก้ชุดเดิม ไม่สร้างซ้ำ
  openSetEditor(res.set_id, { text: 'บันทึกแล้ว', cls: 'ok' });
}

/* ---------- เลือกข้อจากคลังเข้าชุด ---------- */
async function openPicker() {
  const pool = SE.mode === 'arena' ? 'arena' : 'practice';
  showBusy('กำลังโหลดคลังข้อสอบ...');
  let rows;
  try {
    rows = await api('GET', 'exam_questions?pool=eq.' + pool +
      '&select=id,exam_question_versions(id,version_no,qtype,body,image_path)' +
      '&exam_question_versions.order=version_no.desc&order=id.desc&limit=500');
  } catch (e) { hideBusy(); handleErr(e, 'โหลดคลังข้อสอบไม่สำเร็จ'); return; }
  hideBusy();

  const have = {};                                   // ข้อที่อยู่ในชุดแล้ว (ใช้ได้ข้อละเวอร์ชันเดียว)
  SE.items.forEach(function (i) { have[i.qid] = true; });
  const picked = [];                                 // ข้อที่ติ๊กไว้ เรียงตามลำดับที่ติ๊ก
  const list = h('div', { class: 'plist' });
  const search = h('input', { type: 'search', placeholder: 'ค้นหาในโจทย์ หรือพิมพ์เลขข้อ' });
  const info = h('span', { class: 'hint' });
  const addBtn = btn('primary', 'เพิ่มที่เลือก (0)', null);
  let overlay = null;

  function close() { if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay); }
  function updateAdd() {
    addBtn.disabled = picked.length === 0;
    addBtn.textContent = 'เพิ่มที่เลือก (' + picked.length + ')';
  }
  function renderRows() {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    let shown = 0;
    (rows || []).forEach(function (r) {
      const v = (r.exam_question_versions || [])[0];   // เวอร์ชันล่าสุด
      if (!v) return;
      if (q && String(r.id) !== q && String(v.body).toLowerCase().indexOf(q) < 0) return;
      shown++;
      const used = !!have[r.id];
      const cb = h('input', { type: 'checkbox' });
      cb.checked = picked.some(function (p) { return p.qid === r.id; });
      cb.disabled = used;
      cb.onchange = function () {
        if (cb.checked) {
          picked.push({ qv: v.id, qid: r.id, vno: v.version_no, qtype: v.qtype, body: v.body, maxNo: v.version_no });
        } else {
          const k = picked.findIndex(function (p) { return p.qid === r.id; });
          if (k >= 0) picked.splice(k, 1);
        }
        updateAdd();
      };
      list.appendChild(h('label', { class: 'prow' + (used ? ' used' : '') },
        cb,
        h('div', { class: 'pmain' },
          h('div', { class: 'qsnip', text: snippet(v.body, 130) }),
          h('div', { class: 'qmeta' },
            h('span', { class: 'tag gray', text: '#' + r.id + ' v' + v.version_no }),
            h('span', { class: 'tag gray', text: TYPE_LABEL[v.qtype] || v.qtype }),
            v.image_path ? h('span', { class: 'tag gray', text: '🖼 มีรูป' }) : null,
            used ? h('span', { class: 'tag', text: 'อยู่ในชุดแล้ว' }) : null))));
    });
    if (!shown) {
      list.appendChild(h('div', { class: 'hint', style: 'padding:14px',
        text: (rows && rows.length) ? 'ไม่พบข้อที่ตรงกับคำค้น' : 'ยังไม่มีข้อกลุ่มนี้ในคลัง ไปเพิ่มที่แท็บ คลังข้อสอบ ก่อน' }));
    }
    info.textContent = 'แสดง ' + shown + ' ข้อ (เลือกเวอร์ชันล่าสุดของแต่ละข้อ)';
  }

  addBtn.onclick = function () {
    picked.forEach(function (it) { SE.items.push(it); });
    if (picked.length) SE.dirty = true;
    close();
    renderSetEditor();
  };
  search.oninput = renderRows;

  overlay = h('div', { class: 'picker' },
    h('div', { class: 'pbox' },
      h('div', { class: 'phead' },
        h('div', { class: 'title', style: 'margin:0;font-size:18px',
          text: 'เลือกข้อจากคลัง (' + (SE.mode === 'arena' ? 'ข้อ ' + MINI_NAME : 'ข้อฝึก') + ')' }),
        search, info),
      list,
      h('div', { class: 'pfoot' }, btn('ghost', 'ยกเลิก', close), addBtn)));
  addBtn.disabled = true;
  document.body.appendChild(overlay);
  renderRows();
  updateAdd();
}

window.addEventListener('beforeunload', function (e) {
  if ((SE && SE.dirty) || (SS && SS.dirty)) { e.preventDefault(); e.returnValue = ''; }
});


/* =====================================================================
   ผู้สอบของชุด + รีเซ็ตสิทธิ์ (ขั้น 5 ส่วนที่ 1)
   - ดูรอบสอบทั้งหมดของชุดหนึ่ง (ชื่อ สถานะ เวลา) ค้นหาด้วยชื่อหรือรหัสนักเรียนได้
   - "ยกเลิกรอบ" = รีเซ็ตสิทธิ์: รอบนั้นไม่นับและนักเรียนสอบใหม่ได้ ข้อมูลเดิมยังเก็บไว้
     ต้องระบุเหตุผลทุกครั้ง และระบบบันทึกว่าใครยกเลิกเมื่อไหร่ (ตาราง exam_attempt_resets)
   ===================================================================== */
const ATT_STATUS = {
  in_progress: { t: 'กำลังสอบ', c: 'mini' },
  submitted: { t: 'ส่งแล้ว', c: '' },
  timed_out: { t: 'หมดเวลา', c: 'gray' },
  voided: { t: 'ยกเลิก (ไม่นับ)', c: 'gray' }
};

async function showAttempts(s, msg) {
  SS = null; SE = null;
  showBusy('กำลังโหลดรายชื่อผู้สอบ...');
  let rows, allow = [];
  try {
    rows = await rpc('exam_admin_list_attempts', { p_set_id: s.id });
    if (s.mode === 'practice') allow = await rpc('exam_admin_list_allowances', { p_set_id: s.id });
  } catch (e) { hideBusy(); handleErr(e, 'โหลดรายชื่อผู้สอบไม่สำเร็จ'); return; }
  hideBusy();
  rows = rows || [];
  allow = allow || [];

  const count = { in_progress: 0, submitted: 0, timed_out: 0, voided: 0 };
  rows.forEach(function (a) { if (count[a.status] !== undefined) count[a.status]++; });

  const list = h('div', null);
  const search = h('input', { type: 'search', placeholder: 'ค้นหาชื่อหรือรหัสนักเรียน', 'aria-label': 'ค้นหา' });

  function draw() {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    let shown = 0;
    rows.forEach(function (a) {
      const label = (a.name || '(ไม่พบชื่อ)') + ' ' + a.student_id;
      if (q && label.toLowerCase().indexOf(q) < 0) return;
      shown++;
      const st = ATT_STATUS[a.status] || { t: a.status, c: 'gray' };
      const isVoid = a.status === 'voided';
      list.appendChild(h('div', { class: 'qitem' },
        h('div', { class: 'qid', text: '#' + a.attempt_id }),
        h('div', { class: 'qmain' },
          h('div', { class: 'qsnip', text: a.name || '(ไม่พบชื่อในระบบ)' }),
          h('div', { class: 'hint', text: 'รหัส ' + a.student_id + '  •  เริ่ม ' + fmtDT(a.started_at) +
            (a.submitted_at ? '  •  ส่ง ' + fmtDT(a.submitted_at) : '') }),
          h('div', { class: 'qmeta' },
            h('span', { class: 'tag ' + st.c, text: st.t }),
            h('span', { class: 'tag gray', text: 'รอบที่ ' + a.attempt_no })),
          isVoid && a.void_reason
            ? h('div', { class: 'hint', style: 'margin-top:6px',
                text: 'เหตุผลที่ยกเลิก: ' + a.void_reason + (a.void_by ? '  (โดย ' + a.void_by + ')' : '') +
                      (a.void_at ? '  ' + fmtDT(a.void_at) : '') })
            : null),
        h('div', { class: 'qact' },
          isVoid ? null : btn('ghost small', 'ยกเลิกรอบ', function () { askVoid(a, s); }))));
    });
    if (!shown) {
      list.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px',
        text: rows.length ? 'ไม่พบรายการที่ตรงกับคำค้น' : 'ยังไม่มีใครสอบชุดนี้' }));
    }
  }
  search.oninput = draw;
  draw();

  const back = btn('ghost small', '‹ กลับรายการชุด', function () { showSets(); });
  mount(h('div', { class: 'wrap' },
    h('div', { class: 'topbar' }, back, h('div', { class: 'who', text: 'เข้าสู่ระบบ: ' + (SESS ? SESS.user.email : '') })),
    h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { text: 'ผู้สอบ: ' + s.name }),
      h('div', { class: 'hint', text: 'ทั้งหมด ' + rows.length + ' รอบ  •  ส่งแล้ว ' + count.submitted +
        '  •  หมดเวลา ' + count.timed_out + '  •  กำลังสอบ ' + count.in_progress + '  •  ยกเลิก ' + count.voided }),
      h('div', { class: 'hint', style: 'margin-top:6px',
        text: '"ยกเลิกรอบ" ใช้เมื่อรอบนั้นเสียไปโดยไม่ใช่ความผิดนักเรียน เช่น เน็ตหลุดก่อนเริ่มทำ รอบจะไม่นับในคะแนนและสถิติ และนักเรียนเริ่มสอบใหม่ได้ (Mini Test ต้องยังอยู่ในช่วง season)' })),
    msg ? h('div', { class: 'msgbox ok', text: msg }) : null,
    s.mode === 'practice' ? allowanceCard(s, rows, allow) : null,
    h('div', { class: 'toolbar' }, search, h('span', { class: 'grow' }),
      btn('ghost small', '⬇ CSV สรุปรายคน', function () { exportSetCsv(s, 'summary'); }),
      btn('ghost small', '⬇ CSV รายข้อ', function () { exportSetCsv(s, 'detail'); })),
    list));
}

function askVoid(a, s) {
  const who = (a.name || a.student_id) + ' (รอบที่ ' + a.attempt_no + ')';
  const reason = h('input', {
    type: 'text', maxlength: '200', 'aria-label': 'เหตุผล',
    placeholder: 'เหตุผล เช่น เน็ตหลุดก่อนเริ่มข้อแรก',
    style: 'margin-top:12px;width:100%;padding:10px 12px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:15px'
  });
  showDialog({
    icon: '↩️', title: 'ยกเลิกรอบสอบ (รีเซ็ตสิทธิ์)',
    message: 'ยกเลิกรอบของ ' + who + ' ใช่ไหม?\nรอบนี้จะไม่นับในคะแนนและสถิติ และนักเรียนสอบใหม่ได้ ข้อมูลเดิมยังเก็บไว้ตรวจย้อนหลัง',
    buttons: [
      { text: 'ไม่ยกเลิก', cls: 'ghost', focus: true },
      { text: 'ยืนยันยกเลิกรอบ', cls: 'danger', onClick: function () {
        const text = reason.value.trim();
        if (text.length < 3) {
          showDialog({ icon: 'ℹ️', title: 'ต้องระบุเหตุผล', message: 'กรุณาพิมพ์เหตุผลอย่างน้อย 3 ตัวอักษร เพื่อใช้ตรวจย้อนหลัง',
            buttons: [{ text: 'ตกลง', cls: 'primary', onClick: function () { askVoid(a, s); } }] });
          return;
        }
        doVoid(a, s, text);
      } }
    ]
  });
  $('dlgBody').appendChild(reason);
}

async function doVoid(a, s, reason) {
  showBusy('กำลังยกเลิกรอบ...');
  try { await rpc('exam_admin_void_attempt', { p_attempt_id: a.attempt_id, p_reason: reason }); }
  catch (e) { hideBusy(); handleErr(e, 'ยกเลิกรอบไม่สำเร็จ'); return; }
  hideBusy();
  showAttempts(s, 'ยกเลิกรอบของ ' + (a.name || a.student_id) + ' แล้ว นักเรียนเริ่มสอบใหม่ได้');
}


/* =====================================================================
   ล็อก/ปลดล็อกผล season + สิทธิ์รอบฝึกรายคน (ขั้น 5 ส่วนที่ 2)
   ===================================================================== */
function confirmSeasonLock(s) {
  const lock = !s.locked;
  showDialog({
    icon: lock ? '🔒' : '🔓',
    title: lock ? 'ล็อกผล season' : 'ปลดล็อก season',
    message: lock
      ? 'ล็อกผล "' + s.name + '" ใช่ไหม?\nนักเรียนจะเริ่มสอบใหม่ใน season นี้ไม่ได้ และอันดับถือเป็นผลสุดท้าย ระบบปิดรอบที่เลยเวลาแล้วให้เอง ถ้ายังมีคนกำลังสอบอยู่จะล็อกไม่ได้ ต้องรอให้ครบเวลาก่อน\n\nดูคะแนนทุกคนก่อนล็อกได้ที่ปุ่ม "คะแนนทั้งหมด" ของ season นี้'
      : 'ปลดล็อก "' + s.name + '" ใช่ไหม?\nใช้เมื่อล็อกผิด จะแก้ไข season ได้อีก และถ้ายังไม่ถึงวันจบ นักเรียนจะเริ่มสอบได้อีก อันดับที่เห็นจะเป็นค่าชั่วคราว',
    buttons: [
      { text: 'ยกเลิก', cls: 'ghost', focus: true },
      { text: lock ? 'ล็อกผล' : 'ปลดล็อก', cls: lock ? 'danger' : 'primary', onClick: async function () {
        showBusy(lock ? 'กำลังล็อกผล...' : 'กำลังปลดล็อก...');
        let res;
        try { res = await rpc('exam_admin_set_season_lock', { p_season_id: s.id, p_locked: lock }); }
        catch (e) { hideBusy(); handleErr(e, lock ? 'ล็อกผลไม่สำเร็จ' : 'ปลดล็อกไม่สำเร็จ'); return; }
        hideBusy();
        const extra = lock && res && res.finalized ? ' (ปิดรอบที่เลยเวลาให้ ' + res.finalized + ' รอบ)' : '';
        showSeasons((lock ? 'ล็อกผล ' : 'ปลดล็อก ') + s.name + ' แล้ว' + extra);
      } }
    ]
  });
}

function allowanceCard(s, rows, allow) {
  const extraMap = {};
  allow.forEach(function (x) { extraMap[x.student_id] = x.extra; });
  const stu = {};
  rows.forEach(function (a) {
    if (!stu[a.student_id]) stu[a.student_id] = { id: a.student_id, name: a.name, used: 0 };
    if (a.status !== 'voided') stu[a.student_id].used++;
  });
  const ids = Object.keys(stu).sort(function (x, y) {
    return String(stu[x].name || x).localeCompare(String(stu[y].name || y), 'th');
  });

  const box = h('div', { class: 'card' },
    h('h3', { text: 'สิทธิ์รอบฝึกรายคน' }),
    h('div', { class: 'hint', text: 'ชุดนี้ให้ทำได้ ' + s.practice_attempts_allowed + ' รอบต่อคน กด "+1 รอบ" เมื่อนักเรียนใช้ครบแล้วและครูอนุญาตให้ทำเพิ่ม (รอบที่ยกเลิกไม่นับในโควตา)' }));
  if (!ids.length) {
    box.appendChild(h('div', { class: 'hint', style: 'margin-top:8px', text: 'ยังไม่มีนักเรียนที่เคยสอบชุดนี้' }));
    return box;
  }
  ids.forEach(function (id) {
    const x = stu[id];
    const extra = extraMap[id] || 0;
    const allowed = s.practice_attempts_allowed + extra;
    box.appendChild(h('div', { class: 'arow', style: 'justify-content:space-between;flex-wrap:wrap' },
      h('div', null,
        h('div', { class: 'qsnip', text: x.name || '(ไม่พบชื่อ) ' + id }),
        h('div', { class: 'hint', text: 'ทำแล้ว ' + x.used + ' / ' + allowed + ' รอบ' +
          (extra ? '  (ครูเพิ่มให้ ' + extra + ')' : '') + (x.used >= allowed ? '  • ครบโควตาแล้ว' : '') })),
      h('div', { class: 'qact', style: 'flex-direction:row' },
        btn('ghost small', '+1 รอบ', function () { changeAllowance(s, id, extra + 1, x); }),
        extra > 0 ? btn('ghost small', '−1', function () { changeAllowance(s, id, extra - 1, x); }) : null)));
  });
  return box;
}

async function changeAllowance(s, studentId, extra, x) {
  showBusy('กำลังบันทึก...');
  try { await rpc('exam_admin_set_allowance', { p_set_id: s.id, p_student_id: studentId, p_extra: extra }); }
  catch (e) { hideBusy(); handleErr(e, 'บันทึกสิทธิ์ไม่สำเร็จ'); return; }
  hideBusy();
  showAttempts(s, 'ปรับสิทธิ์รอบฝึกของ ' + (x.name || studentId) + ' แล้ว');
}

/* ---------- เปิดแท็บ "ชุดข้อสอบ" และ "Season" โดยไม่ต้องแก้ shell() ใน app.js ----------
   ห่อ shell() เดิม: สร้างหน้าตามปกติ แล้วเปลี่ยนปุ่มแท็บที่ 2 และ 3 (เดิมกดไม่ได้) ให้ใช้งานได้
   ถ้าภายหลังแก้ shell() ใน app.js ให้เปิดแท็บเองแล้ว ส่วนนี้ก็ยังทำงานได้ไม่ซ้ำซ้อน */
(function () {
  const origShell = window.shell;
  if (typeof origShell !== 'function') return;
  window.shell = function (active, children) {
    const root = origShell(active, children);
    const tabs = root.querySelectorAll('.tabs .tab');
    const defs = [null, ['sets', 'ชุดข้อสอบ', showSets], ['seasons', 'Season', showSeasons]];
    defs.forEach(function (d, i) {
      const b = tabs[i];
      if (!d || !b) return;
      b.disabled = false;
      b.textContent = d[1];
      b.setAttribute('data-key', d[0]);
      b.classList.toggle('active', active === d[0]);
      b.onclick = function () { d[2](); };
    });
    paintPending(root);                 // วาดจากค่าที่จำไว้ทันที ไม่ให้จุดแดงกะพริบหาย
    setTimeout(refreshPending, 0);      // แล้วโหลดค่าล่าสุดมาอัปเดต
    return root;
  };
})();

/* ---------- สวิตช์เปิด/ปิดโหมด Mini Test ----------
   - สถานะเก็บในฐานข้อมูล (exam_settings) ปิดแล้วนักเรียนเห็นการ์ด "ยังไม่เปิดให้ใช้งาน" และเริ่ม Mini Test ไม่ได้
   - คนที่กำลังสอบอยู่ทำต่อจนส่งได้ ข้อมูลไม่ถูกลบ season ยังจบ/ล็อก/คำนวณผู้ชนะตามเวลาเดิม
   - ถ้ายังไม่ได้รัน SQL ขั้นที่ 8 จะไม่แสดงสวิตช์ (ไม่รบกวนหน้าอื่น) */
function miniSwitchCard() {
  const box = h('div', { class: 'modesw' });
  box.style.display = 'none';

  function draw(on) {
    box.textContent = '';
    box.className = 'modesw ' + (on ? 'on' : 'off');
    box.style.display = '';
    box.appendChild(h('div', { class: 'ms-txt' },
      h('b', { text: 'โหมด ' + MINI_NAME + ': ' + (on ? 'เปิดให้นักเรียนใช้งาน' : 'ปิดอยู่ — นักเรียนยังเข้าไม่ได้') }),
      h('div', { class: 'hint', style: 'margin-top:2px',
        text: on ? 'ปิดได้ถ้ายังไม่พร้อม (คนที่กำลังสอบอยู่ทำต่อจนจบได้ ข้อมูลไม่หาย)'
                 : 'นักเรียนเห็นการ์ด "ยังไม่เปิดให้ใช้งาน" และเริ่ม ' + MINI_NAME + ' ไม่ได้ ผลและกระดานผู้ชนะเดิมถูกซ่อนไว้ชั่วคราว' })));
    box.appendChild(btn(on ? 'ghost small' : 'primary small', (on ? 'ปิดโหมด ' : 'เปิดโหมด ') + MINI_NAME,
      function () { confirmToggle(!on); }));
  }

  function confirmToggle(next) {
    showDialog({
      icon: next ? '🟢' : '⏸️', title: (next ? 'เปิดโหมด ' : 'ปิดโหมด ') + MINI_NAME,
      message: next
        ? 'นักเรียนจะเห็นชุด ' + MINI_NAME + ' ที่อยู่ใน season ที่เปิดอยู่ และเริ่มสอบได้ตามเวลาที่ตั้งไว้'
        : 'นักเรียนจะไม่เห็นและเริ่มสอบ ' + MINI_NAME + ' ไม่ได้ คนที่กำลังสอบอยู่ทำต่อจนส่งได้\nSeason ยังจบ ล็อก และคำนวณผู้ชนะตามเวลาเดิม ข้อมูลไม่ถูกลบ ส่วนผลและกระดานผู้ชนะเดิมจะถูกซ่อนจากนักเรียนระหว่างที่ปิด',
      buttons: [
        { text: 'ยกเลิก', cls: 'ghost', focus: true },
        { text: next ? 'เปิด' : 'ปิด', cls: next ? 'primary' : 'danger', onClick: async function () {
          showBusy('กำลังบันทึก...');
          try {
            const r = await rpc('exam_admin_set_arena_enabled', { p_enabled: next });
            hideBusy();
            draw(!(r && r.arena_enabled === false));
          } catch (e) { hideBusy(); handleErr(e, 'บันทึกไม่สำเร็จ'); }
        } }
      ]
    });
  }

  rpc('exam_admin_get_mode_settings', {})
    .then(function (r) { draw(!(r && r.arena_enabled === false)); })
    .catch(function () { /* ยังไม่ได้รัน SQL ขั้นที่ 8: ไม่แสดงสวิตช์ */ });
  return box;
}

/* ---------- จุดแดงแจ้งครู: มีข้อความผู้ชนะรอตรวจ ----------
   - จำนวนมาจาก exam_admin_pending_winners (นับข้อความสถานะ "รอครูตรวจ")
   - แสดงที่แท็บ Season (จำนวนรวม) และที่ปุ่ม "ผู้ชนะ" ของแต่ละ season
   - อัปเดตทุกครั้งที่เปลี่ยนหน้า และทุก 60 วินาทีขณะเปิดหน้าไว้ ถ้าโหลดไม่ได้จะไม่แสดงอะไร (ไม่รบกวนการใช้งาน) */
const PENDING = { total: 0, by: {} };

function paintPending(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('.pdot').forEach(function (el) { el.remove(); });
  function dot(n) { return h('span', { class: 'pdot', text: String(n), 'aria-label': 'มีข้อความรอตรวจ ' + n + ' รายการ' }); }
  const tab = root.querySelector('.tabs .tab[data-key="seasons"]');
  if (tab && PENDING.total > 0) tab.appendChild(dot(PENDING.total));
  root.querySelectorAll('[data-winners-season]').forEach(function (b) {
    const n = PENDING.by[b.getAttribute('data-winners-season')] || 0;
    if (n > 0) b.appendChild(dot(n));
  });
}

async function refreshPending() {
  if (!SESS) return;
  let r;
  try { r = await rpc('exam_admin_pending_winners', {}); } catch (e) { return; }
  if (!r) return;
  PENDING.total = r.total || 0;
  PENDING.by = {};
  (r.by_season || []).forEach(function (x) { PENDING.by[String(x.season_id)] = x.n; });
  paintPending(document);
}

setInterval(function () { if (SESS && !document.hidden) refreshPending(); }, 60000);


/* =====================================================================
   ผู้ชนะ season: ตรวจและอนุมัติข้อความประกาศ (ขั้น 5.5)
   ===================================================================== */
const WIN_STATUS = {
  invited:  { t: 'แสดงอันดับแล้ว (ยังไม่มีข้อความ)', c: 'gray' },
  pending:  { t: 'ข้อความรอครูตรวจ', c: 'mini' },
  approved: { t: 'แสดงอันดับ + ข้อความแล้ว', c: '' },
  rejected: { t: 'ข้อความไม่อนุมัติ (อันดับยังแสดง)', c: 'gray' },
  declined: { t: 'ซ่อนโดยครู', c: 'gray' }
};

function winLine(label, value, bold) {
  return h('div', { style: 'margin-top:4px;white-space:pre-wrap;overflow-wrap:anywhere' },
    h('span', { style: 'color:#64748b;font-size:13px', text: label + ': ' }),
    h('span', { style: bold ? 'font-weight:700' : '', text: value }));
}

function fmtSecs(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  return Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60);
}

/* =====================================================================
   คะแนนทั้งหมดของ season (ดูได้ทั้งก่อนและหลังล็อกผล)
   - ข้อมูลจาก exam_admin_season_scores (อ่านอย่างเดียว ใช้สูตรเดียวกับ exam_compute_winners_)
   - ก่อนล็อก = อันดับชั่วคราว  /  ไม่เปลี่ยนตรรกะการล็อกหรือการสร้างผู้ชนะเดิม
   ===================================================================== */
async function showSeasonScores(s) {
  SS = null; SE = null;
  showBusy('กำลังโหลดคะแนน...');
  let res;
  try { res = await rpc('exam_admin_season_scores', { p_season_id: s.id }); }
  catch (e) { hideBusy(); handleErr(e, 'โหลดคะแนนไม่สำเร็จ'); return; }
  hideBusy();
  const rows = (res && res.rows) || [];
  const minP = res && res.min_people !== undefined && res.min_people !== null ? res.min_people : s.min_people;
  const locked = !!(res && res.locked);

  const sets = [];
  const idx = {};
  rows.forEach(function (r) {
    if (idx[r.set_id] === undefined) { idx[r.set_id] = sets.length; sets.push({ id: r.set_id, name: r.set_name, rows: [] }); }
    sets[idx[r.set_id]].rows.push(r);
  });

  const search = h('input', { type: 'search', placeholder: 'ค้นหาชื่อหรือรหัสนักเรียน', 'aria-label': 'ค้นหา' });
  const list = h('div', null);

  function draw() {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    let shown = 0;
    sets.forEach(function (g) {
      const part = g.rows[0].participants;
      const vis = g.rows.filter(function (r) {
        return !q || ((r.name || '') + ' ' + r.student_id).toLowerCase().indexOf(q) >= 0;
      });
      if (!vis.length) return;
      list.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px 2px;font-weight:700', text: 'ชุด: ' + g.name + '  •  ผู้สอบ ' + part + ' คน' }));
      list.appendChild(h('div', { class: 'hint', style: 'margin:0 4px 6px',
        text: part >= minP
          ? 'ครบเกณฑ์ขั้นต่ำ ' + minP + ' คน  •  อันดับ 1-3 จะเป็นผู้ชนะของชุดนี้'
          : 'น้อยกว่าเกณฑ์ขั้นต่ำ ' + minP + ' คน  •  ชุดนี้จะไม่มีผู้ชนะ (นักเรียนยังดูผลของตัวเองได้)' }));
      vis.forEach(function (r) {
        shown++;
        const st = ATT_STATUS[r.status] || { t: r.status, c: 'gray' };
        list.appendChild(h('div', { class: 'qitem' },
          h('div', { class: 'qid', text: 'อันดับ ' + r.rank }),
          h('div', { class: 'qmain' },
            h('div', { class: 'qsnip', text: (r.name || '(ไม่พบชื่อในระบบ)') + '  (รหัส ' + r.student_id + ')' }),
            h('div', { class: 'hint', text: 'คะแนน ' + r.score + '/' + r.total + '  •  เวลารวม ' + fmtSecs(r.total_secs) +
              (r.submitted_at ? '  •  ส่ง ' + fmtDT(r.submitted_at) : '') }),
            h('div', { class: 'qmeta' },
              h('span', { class: 'tag ' + st.c, text: st.t }),
              r.is_top3 ? h('span', { class: 'tag', text: '🏆 Top 3' }) : null))));
      });
    });
    if (!shown) {
      list.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px',
        text: rows.length ? 'ไม่พบรายการที่ตรงกับคำค้น' : 'ยังไม่มีผู้ที่สอบเสร็จใน season นี้' }));
    }
  }
  search.oninput = draw;
  draw();

  const back = btn('ghost small', '‹ กลับรายการ season', function () { showSeasons(); });
  mount(h('div', { class: 'wrap' },
    h('div', { class: 'topbar' }, back, h('div', { class: 'who', text: 'เข้าสู่ระบบ: ' + (SESS ? SESS.user.email : '') })),
    h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { text: 'คะแนนทั้งหมด: ' + s.name }),
      h('div', { class: 'hint', text: locked
        ? 'ล็อกผลแล้ว: อันดับด้านล่างเป็นผลสุดท้าย (ผู้ชนะถูกสร้างแล้วในหน้า \"ผู้ชนะ\")'
        : 'ยังไม่ล็อกผล: อันดับด้านล่างเป็นค่าชั่วคราว ระบบจะสรุป Top 3 ของแต่ละชุดเมื่อกด \"ล็อกผล\"' }),
      h('div', { class: 'hint', style: 'margin-top:6px',
        text: 'เรียงตามเกณฑ์เดียวกับการหาผู้ชนะ (คะแนนมากสุด เสมอกันดูเวลารวมน้อยกว่า) แสดงเฉพาะรอบที่ส่งแล้วหรือหมดเวลา ไม่รวมคนที่กำลังสอบและรอบที่ถูกยกเลิก' })),
    h('div', { class: 'toolbar' }, search),
    list));
}

async function showWinners(s, msg) {
  SS = null; SE = null;
  showBusy('กำลังโหลดผู้ชนะ...');
  let rows;
  try { rows = await rpc('exam_admin_list_winners', { p_season_id: s.id }); }
  catch (e) { hideBusy(); handleErr(e, 'โหลดผู้ชนะไม่สำเร็จ'); return; }
  hideBusy();
  rows = rows || [];

  const pending = rows.filter(function (r) { return r.status === 'pending'; }).length;
  const list = h('div', null);
  if (!rows.length) {
    list.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px',
      text: 'season นี้ไม่มีผู้ชนะ (ไม่มีชุด Mini Test หรือมีผู้สอบเสร็จน้อยกว่าเกณฑ์ขั้นต่ำ ' + s.min_people + ' คน)' }));
  }
  let lastSet = null;
  rows.forEach(function (r) {
    if (r.set_name !== lastSet) {
      lastSet = r.set_name;
      list.appendChild(h('div', { class: 'hint', style: 'margin:16px 4px 4px;font-weight:700', text: 'ชุด: ' + r.set_name }));
    }
    const st = WIN_STATUS[r.status] || { t: r.status, c: 'gray' };
    const hasText = true;   // ชื่อที่แสดงมีเสมอ (ตั้งก่อนสอบ) จึงแสดงกล่องข้อมูลทุกแถว
    list.appendChild(h('div', { class: 'qitem' },
      h('div', { class: 'qid', text: 'อันดับ ' + r.rank }),
      h('div', { class: 'qmain' },
        h('div', { class: 'qsnip', text: (r.name || '(ไม่พบชื่อในระบบ)') + '  (รหัส ' + r.student_id + ')' }),
        h('div', { class: 'hint', text: 'คะแนน ' + r.score + '/' + r.total + '  •  เวลารวม ' + fmtSecs(r.total_secs) +
          (r.submitted_at ? '  •  ส่งข้อความ ' + fmtDT(r.submitted_at) : '') }),
        h('div', { class: 'qmeta' }, h('span', { class: 'tag ' + st.c, text: st.t })),
        hasText ? h('div', { style: 'margin-top:8px;padding:10px 12px;border-radius:10px;background:#f1f5f9' },
          winLine('ชื่อที่แสดง', r.nickname || '(ยังไม่ได้ตั้งชื่อ)', true),
          r.faculty ? winLine('คณะที่อยากเข้า', r.faculty) : null,
          r.message ? winLine('อยากบอกเพื่อนๆ / คำคม', r.message) : null) : null,
        r.status === 'rejected' && r.review_note
          ? h('div', { class: 'hint', style: 'margin-top:6px', text: 'เหตุผลที่ไม่อนุมัติ: ' + r.review_note }) : null),
      h('div', { class: 'qact' },
        r.status === 'pending' ? btn('primary small', 'อนุมัติ', function () { reviewWinner(s, r, 'approve', null); }) : null,
        r.status === 'pending' ? btn('ghost small', 'ไม่อนุมัติ', function () { askRejectWinner(s, r); }) : null,
        r.status === 'approved' ? btn('ghost small', 'ถอดข้อความ', function () { askRejectWinner(s, r); }) : null,
        r.status !== 'declined' ? btn('ghost small', 'ซ่อนจากกระดาน', function () { askHideWinner(s, r); }) : null,
        r.status === 'declined' ? btn('primary small', 'เอากลับมาแสดง', function () { reviewWinner(s, r, 'unhide', null); }) : null)));
  });

  const back = btn('ghost small', '‹ กลับรายการ season', function () { showSeasons(); });
  mount(h('div', { class: 'wrap' },
    h('div', { class: 'topbar' }, back, h('div', { class: 'who', text: 'เข้าสู่ระบบ: ' + (SESS ? SESS.user.email : '') })),
    h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { text: 'ผู้ชนะ: ' + s.name }),
      h('div', { class: 'hint', text: 'ข้อความรอครูตรวจ ' + pending + ' รายการ จากผู้ชนะทั้งหมด ' + rows.length + ' คน' }),
      h('div', { class: 'hint', style: 'margin-top:6px',
        text: 'อันดับ 1-3 ของแต่ละชุด Mini Test (คะแนนมากสุด เสมอกันดูเวลารวมน้อยกว่า) ระบบแสดงอันดับและ "ชื่อที่แสดง" (ที่นักเรียนตั้งก่อนสอบ) ทันทีเมื่อ season จบ ไม่ต้องรอครู ครูตรวจเฉพาะข้อความ (คณะ/คำคม) ที่ผู้ชนะเขียนทีหลัง กด "อนุมัติ" จึงจะแสดง ถ้าชื่อที่แสดงไม่เหมาะสม กด "ซ่อนจากกระดาน" ได้ (ผู้ชนะแก้เองไม่ได้) ผู้ชนะเขียนหรือแก้ข้อความได้ภายใน 3 วันหลัง season จบ (หลังจากนั้นระบบล็อกไม่ให้แก้ ข้อความที่อนุมัติแล้วยังแสดงอยู่) เมื่อมีข้อความใหม่หรือที่แก้แล้ว จะมีจุดแดงที่แท็บ Season และที่ปุ่ม "ผู้ชนะ" ผู้ที่ทำชุดเดียวกันจะดูคะแนน เวลารายข้อ และ "ย้อนดูการสอบ" ของผู้ชนะที่ไม่ถูกซ่อนได้ ปลดล็อก season จะซ่อนประกาศทั้งหมดชั่วคราว' })),
    msg ? h('div', { class: 'msgbox ok', text: msg }) : null,
    list));
}

function askRejectWinner(s, r) {
  const wasShown = r.status === 'approved';
  const note = h('input', {
    type: 'text', maxlength: '200', 'aria-label': 'เหตุผล',
    placeholder: 'เหตุผลที่นักเรียนจะเห็น เช่น ขอให้ตัดข้อมูลส่วนตัวออก (ไม่บังคับ)',
    style: 'margin-top:12px;width:100%;padding:10px 12px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:15px'
  });
  showDialog({
    icon: '🚫', title: wasShown ? 'ถอดข้อความออกจากประกาศ' : 'ไม่อนุมัติข้อความ',
    message: (wasShown ? 'ถอดข้อความของ ' : 'ไม่อนุมัติข้อความของ ') + (r.name || r.student_id) +
      ' ใช่ไหม?\nนักเรียนจะเห็นเหตุผลและแก้ไขส่งใหม่ได้',
    buttons: [
      { text: 'ยกเลิก', cls: 'ghost', focus: true },
      { text: 'ยืนยัน', cls: 'danger', onClick: function () { reviewWinner(s, r, 'reject', note.value.trim()); } }
    ]
  });
  $('dlgBody').appendChild(note);
}

function askHideWinner(s, r) {
  const note = h('input', {
    type: 'text', maxlength: '200', 'aria-label': 'เหตุผล',
    placeholder: 'เหตุผลที่ผู้ชนะจะเห็น เช่น ชื่อที่แสดงไม่เหมาะสม (ไม่บังคับ)',
    style: 'margin-top:12px;width:100%;padding:10px 12px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:15px'
  });
  showDialog({
    icon: '🙈', title: 'ซ่อนจากกระดาน',
    message: 'ซ่อนอันดับของ ' + (r.name || r.student_id) + ' ออกจากกระดานผู้ชนะและการย้อนดูการสอบ?\nผู้ชนะจะเห็นว่าถูกซ่อน แต่แก้เองไม่ได้ เอากลับมาแสดงได้ภายหลัง',
    buttons: [
      { text: 'ยกเลิก', cls: 'ghost', focus: true },
      { text: 'ซ่อน', cls: 'danger', onClick: function () { reviewWinner(s, r, 'hide', note.value.trim()); } }
    ]
  });
  $('dlgBody').appendChild(note);
}

async function reviewWinner(s, r, decision, note) {
  showBusy('กำลังบันทึก...');
  try { await rpc('exam_admin_review_winner', { p_winner_id: r.id, p_decision: decision, p_note: note || null }); }
  catch (e) { hideBusy(); handleErr(e, 'บันทึกไม่สำเร็จ'); return; }
  hideBusy();
  showWinners(s, decision === 'approve'
    ? 'อนุมัติแล้ว นักเรียนที่ล็อกอินจะเห็นข้อความนี้ในหน้ารายการข้อสอบ'
    : decision === 'hide' ? 'ซ่อนจากกระดานแล้ว'
    : decision === 'unhide' ? 'เอากลับมาแสดงแล้ว (ข้อความเดิมถูกล้าง ผู้ชนะเขียนใหม่ได้)'
    : 'บันทึกแล้ว นักเรียนจะเห็นเหตุผลและแก้ไขส่งใหม่ได้');
}

/* =====================================================================
   ส่งออก CSV ของชุดข้อสอบ (ครูเท่านั้น) — ใช้ได้ทั้งโหมดฝึกและ Mini Test
   - ข้อมูลจาก exam_admin_export_set (อ่านอย่างเดียว บันทึกลง exam_admin_log ทุกครั้ง)
   - 2 ไฟล์: "สรุปรายคน" (1 แถว = 1 รอบสอบ) และ "รายข้อ" (1 แถว = 1 รอบ x 1 ข้อ)
   - ไฟล์เป็น UTF-8 พร้อม BOM เพื่อให้ Excel อ่านภาษาไทยถูก
   - กัน CSV injection: ค่าที่ขึ้นต้นด้วย = + - @ (และไม่ใช่ตัวเลข) จะถูกใส่ ' นำหน้า
   ===================================================================== */
const CSV_NUM_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)(\/[+-]?\d+)?$/;

function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !CSV_NUM_RE.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function csvText(rows) {
  return '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
}

function csvDT(iso) {   // เวลาไทย "YYYY-MM-DD HH:mm:ss"
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).format(new Date(iso));
  } catch (e) { return String(iso); }
}

function csvFileName(kind, data) {
  const set = String((data.set && data.set.name) || 'set').replace(/[\\\/:*?"<>|\s]+/g, '_').slice(0, 60);
  const d = csvDT(new Date().toISOString()).slice(0, 10).replace(/-/g, '');
  return 'exam_' + (data.set && data.set.mode === 'arena' ? 'minitest' : 'practice') + '_' + set + '_' + kind + '_' + d + '.csv';
}

function csvBuildSummary(data) {
  const isMini = data.set.mode === 'arena';
  const head = ['ชุด', 'โหมด', 'season', 'รหัสนักเรียน', 'ชื่อ', 'รอบที่', 'สถานะ', 'เริ่มสอบ', 'ส่งเมื่อ',
    'คะแนน', 'จำนวนข้อ', 'คะแนน %', 'เวลารวม (วินาที)', 'อันดับ (Mini Test)', 'ข้อที่ไม่ได้ตอบ',
    'ข้ามก่อนแล้วกลับมาตอบ (ข้อ)', 'เปิดซ้ำ (ข้อ)', 'ออกจากหน้าจอ (ครั้ง)', 'เน็ตหลุด (ครั้ง)', 'เหตุผลที่ยกเลิก'];
  const rows = [head];
  (data.attempts || []).forEach(function (a) {
    const st = ATT_STATUS[a.status] ? ATT_STATUS[a.status].t : a.status;
    rows.push([
      data.set.name, isMini ? 'Mini Test' : 'ฝึก', data.set.season_name || '',
      a.student_id, a.name || '', a.attempt_no, st, csvDT(a.started_at), csvDT(a.submitted_at),
      a.score, a.total, a.total ? Math.round(a.score * 1000 / a.total) / 10 : '',
      a.total_secs, isMini ? (a.rank === null || a.rank === undefined ? '' : a.rank) : '',
      a.blank, a.skip_return, a.revisited, a.tab_hidden, a.offline, a.void_reason || ''
    ]);
  });
  return rows;
}

function csvBuildPerQuestion(data) {
  const isMini = data.set.mode === 'arena';
  const key = {};
  (data.questions || []).forEach(function (q) { key[q.q_order] = (q.correct || []).join(' | '); });
  const head = ['ชุด', 'โหมด', 'season', 'รหัสนักเรียน', 'ชื่อ', 'รอบที่', 'สถานะรอบ', 'ข้อที่',
    'คำตอบของนักเรียน', 'เฉลย', 'ผล', 'เวลาในข้อ (วินาที)', 'เปิดข้อนี้ (ครั้ง)', 'เปลี่ยนคำตอบ (ครั้ง)',
    'ข้ามก่อนแล้วกลับมาตอบ', 'ติดดาว'];
  const rows = [head];
  (data.attempts || []).forEach(function (a) {
    const st = ATT_STATUS[a.status] ? ATT_STATUS[a.status].t : a.status;
    (a.per_q || []).forEach(function (q) {
      const result = q.ok ? 'ถูก' : (q.ans ? 'ผิด' : 'ว่าง');
      rows.push([
        data.set.name, isMini ? 'Mini Test' : 'ฝึก', data.set.season_name || '',
        a.student_id, a.name || '', a.attempt_no, st, q.q_order,
        q.ans, key[q.q_order] || '', result, q.secs, q.visits, q.changes,
        q.skipped && q.ans ? 'ใช่' : 'ไม่', q.marked ? 'ใช่' : 'ไม่'
      ]);
    });
  });
  return rows;
}

function csvDownload(filename, rows) {
  const blob = new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}

async function exportSetCsv(s, kind) {   // kind: 'summary' | 'detail'
  showBusy('กำลังเตรียมไฟล์...');
  let data;
  try { data = await rpc('exam_admin_export_set', { p_set_id: s.id }); }
  catch (e) { hideBusy(); handleErr(e, 'ส่งออกไม่สำเร็จ'); return; }
  hideBusy();
  if (!data || !data.set) { handleErr(new Error('ไม่มีข้อมูล'), 'ส่งออกไม่สำเร็จ'); return; }
  if (!(data.attempts || []).length) {
    showDialog({ icon: 'ℹ️', title: 'ยังไม่มีข้อมูล', message: 'ยังไม่มีใครสอบชุดนี้ จึงไม่มีอะไรให้ส่งออก',
      buttons: [{ text: 'ตกลง', cls: 'primary' }] });
    return;
  }
  csvDownload(csvFileName(kind === 'summary' ? 'summary' : 'per_question', data),
    kind === 'summary' ? csvBuildSummary(data) : csvBuildPerQuestion(data));
}
