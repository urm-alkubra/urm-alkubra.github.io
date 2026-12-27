/**
 * حفظ فرق ملعب أورم الكبرى في Google Sheets.
 *
 * التركيب:
 * 1. أنشئ جدول Google Sheets جديداً على حساب الملعب، وأبقِه خاصاً (بلا مشاركة عامة).
 * 2. من الجدول: Extensions > Apps Script، والصق هذا الملف كاملاً.
 * 3. شغّل الدالة setup مرة واحدة ووافق على الأذونات.
 * 4. Deploy > New deployment > Web app، ثم Execute as: Me، وWho has access: Anyone.
 * 5. ضع الرابط الذي ينتهي بـ /exec في المتغير API داخل teams.html.
 *
 * الموافقة على فريق: غيّر خلية «الحالة» في ورقة «الفرق» إلى: موافق، أو: مرفوض.
 * حذف لاعب: احذف صفه من ورقة «اللاعبون».
 */
const SIZE = 7;
const POS = ["حارس", "دفاع", "وسط", "هجوم"];
const PENDING = "بانتظار الموافقة", APPROVED = "موافق", REJECTED = "مرفوض";
const MAX_PENDING = 40;

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  [["الفرق", ["المعرّف", "اسم الفريق", "الحالة", "المنشئ", "الهاتف", "التاريخ"]],
   ["اللاعبون", ["معرّف الفريق", "الاسم", "المركز", "الهاتف", "العمر", "التاريخ"]]].forEach(function (x) {
    if (ss.getSheetByName(x[0])) return;
    const sh = ss.insertSheet(x[0]);
    sh.appendRow(x[1]);
    sh.setFrozenRows(1);
  });
}

function rows(name) {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name).getDataRange().getValues().slice(1);
}

// لا يخرج من هنا إلى الموقع إلا الاسم والمركز. الهاتف والعمر يبقيان في الجدول.
function publicTeams() {
  const players = rows("اللاعبون");
  return rows("الفرق").filter(function (t) { return String(t[2]).trim() === APPROVED; }).map(function (t) {
    return {
      id: String(t[0]), name: String(t[1]),
      players: players.filter(function (p) { return String(p[0]) === String(t[0]); }).slice(0, SIZE)
        .map(function (p) { return { name: String(p[1]), pos: String(p[2]) }; })
    };
  });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function digits(v) {
  return String(v == null ? "" : v)
    .replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x660; })
    .replace(/[۰-۹]/g, function (c) { return c.charCodeAt(0) - 0x6f0; })
    .replace(/\D/g, "");
}
function txt(v) { return "'" + v; } // يُحفظ كنص، فلا يُفسَّر كمعادلة ولا يضيع الصفر الأول

function doGet() { return out({ teams: publicTeams() }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    return out(handle(JSON.parse(e.postData.contents)));
  } catch (x) {
    return out({ ok: false, error: "تعذّر الحفظ. حاول مرة أخرى." });
  } finally {
    lock.releaseLock();
  }
}

function handle(b) {
  const no = function (m) { return { ok: false, error: m }; };
  if (b.site) return no("تعذّر الحفظ.");
  const name = clean(b.name, 30), phone = digits(b.phone), age = Number(digits(b.age)), pos = clean(b.pos, 10);
  if (name.length < 2) return no("اكتب اسمك.");
  if (phone.length < 8 || phone.length > 15) return no("تأكد من رقم الهاتف.");
  if (!(age >= 6 && age <= 80)) return no("تأكد من العمر.");
  if (POS.indexOf(pos) < 0) return no("اختر مركزك.");
  const ss = SpreadsheetApp.getActiveSpreadsheet(), teams = rows("الفرق"), sheet = ss.getSheetByName("اللاعبون"), now = new Date();

  if (b.act === "join") {
    const t = teams.filter(function (x) { return String(x[0]) === String(b.id) && String(x[2]).trim() === APPROVED; })[0];
    if (!t) return no("هذا الفريق غير موجود.");
    const mine = rows("اللاعبون").filter(function (p) { return String(p[0]) === String(t[0]); });
    if (mine.length >= SIZE) return { ok: false, error: "اكتمل الفريق قبل قليل.", teams: publicTeams() };
    if (mine.some(function (p) { return digits(p[3]) === phone; })) return no("هذا الرقم مسجّل في الفريق.");
    sheet.appendRow([txt(t[0]), txt(name), txt(pos), txt(phone), age, now]);
    SpreadsheetApp.flush();
    return { ok: true, teams: publicTeams() };
  }

  if (b.act === "create") {
    const team = clean(b.team, 30);
    if (team.length < 2) return no("اكتب اسم الفريق.");
    if (teams.some(function (x) { return String(x[1]).trim() === team && String(x[2]).trim() !== REJECTED; })) return no("يوجد فريق بهذا الاسم.");
    if (teams.filter(function (x) { return String(x[2]).trim() === PENDING; }).length >= MAX_PENDING) return no("الطلبات كثيرة الآن. حاول لاحقاً.");
    const id = "t" + Utilities.getUuid().replace(/-/g, "").slice(0, 10);
    ss.getSheetByName("الفرق").appendRow([txt(id), txt(team), PENDING, txt(name), txt(phone), now]);
    sheet.appendRow([txt(id), txt(name), txt(pos), txt(phone), age, now]);
    (Array.isArray(b.mates) ? b.mates : []).map(function (m) { return clean(m, 30); }).filter(Boolean).slice(0, SIZE - 1)
      .forEach(function (m) { sheet.appendRow([txt(id), txt(m), "", "", "", now]); });
    SpreadsheetApp.flush();
    return { ok: true, teams: publicTeams() };
  }
  return no("طلب غير معروف.");
}
